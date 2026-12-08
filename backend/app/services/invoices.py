"""청구 계산과 인보이스 조회 (설계서 6장).

- 금액은 Decimal로만 계산하고 원 단위로 반올림한다(ROUND_HALF_UP). 클라이언트 합계는 믿지 않는다.
- 고정금액 계약은 지급 단계(선금·잔금 등)를 기준으로 청구한다. 완료율로 금액을 나누지 않는다.
- 시간제는 확인된 시간 × 단가. 추가 작업은 사용자가 합의 사실을 확인한 항목만.
- 중복·초과 청구는 발행 시 지급 단계 행을 잠그고 검사한다. DB 트리거가 한 번 더 막는다.
"""

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import Integer, cast, func, select, text
from sqlalchemy.orm import Session

from app.core.clock import now_utc
from app.core.errors import AppError, conflict, not_found
from app.db.models import (
    BillingAllocation,
    BillingEntitlement,
    Client,
    ClientDelivery,
    ClientDeliveryVersion,
    ClientExtraAcceptance,
    ClientProjectLink,
    ClientReviewEvent,
    Contract,
    ContractVersion,
    ExtraQuote,
    Invoice,
    InvoiceItem,
    Payment,
    PaymentTerm,
    Project,
    ScopeVersion,
    Task,
    User,
)
from app.schemas.invoices import (
    BillingCandidates,
    EntitlementCandidate,
    ExtraQuoteCandidate,
    InvoiceDetail,
    InvoiceIn,
    InvoiceItemOut,
    InvoiceSummary,
    PaymentOut,
    TaskCandidate,
    TermCandidate,
)
from app.services.lineage import TERM_BILLING_ITEMS_CTE

WON = Decimal(1)
MAX_INVOICE_AMOUNT = Decimal("99999999999999")


def to_won(value: Decimal) -> Decimal:
    return value.quantize(WON, rounding=ROUND_HALF_UP)


def checked_invoice_amount(amount: Decimal) -> Decimal:
    if not 0 <= amount <= MAX_INVOICE_AMOUNT:
        raise AppError(422, "invoice_amount_out_of_range", "invoice amounts must fit in 14 won digits")
    return amount


def invoice_total(subtotal: Decimal, tax: Decimal, withholding: Decimal) -> Decimal:
    for amount in (subtotal, tax, withholding):
        checked_invoice_amount(amount)
    total = subtotal + tax - withholding
    if total < 0:
        raise AppError(422, "negative_total", "withholding cannot exceed the subtotal plus tax")
    return checked_invoice_amount(total)


def invoice_issue_version(invoice: Invoice) -> int:
    return (invoice.updated_at - datetime(1970, 1, 1, tzinfo=UTC)) // timedelta(microseconds=1)


def payment_basis(term: PaymentTerm | None) -> str:
    return (term.requirement or "").strip() if term is not None else ""


# ---------------------------------------------------------------- 배분 합계
def allocated_by_term(
    db: Session, term_ids: Sequence[UUID], statuses: tuple[str, ...], *, carried_only: bool = False
) -> dict[UUID, Decimal]:
    """Count direct allocations and legacy entitlement-only items across each term's lineage."""
    if not term_ids:
        return {}
    rows = db.execute(
        text(
            TERM_BILLING_ITEMS_CTE  # noqa: S608 - static SQL
            + """
            SELECT a.root_id, sum(a.amount)
              FROM item_amounts a
              JOIN invoice_items ii ON ii.id = a.invoice_item_id
              JOIN invoices i ON i.id = ii.invoice_id
             WHERE i.status = ANY(:statuses) AND (NOT :carried_only OR a.term_id <> a.root_id)
             GROUP BY a.root_id
            """
        ),
        {"ids": list(term_ids), "statuses": list(statuses), "carried_only": carried_only},
    ).all()
    return {term_id: total for term_id, total in rows}


def current_successor(db: Session, term_id: UUID, current_version_id: UUID | None) -> UUID | None:
    """옛 단계를 승계를 따라 현재 계약 버전의 단계로 바꾼다. 이어진 곳이 없으면 None."""
    seen: set[UUID] = set()
    tid: UUID | None = term_id
    while tid is not None and tid not in seen:
        seen.add(tid)
        version = db.execute(
            select(PaymentTerm.contract_version_id).where(PaymentTerm.id == tid)
        ).scalar_one_or_none()
        if version is not None and version == current_version_id:
            return tid
        tid = db.execute(
            text("SELECT successor_term_id FROM payment_term_successions WHERE predecessor_term_id = :t"),
            {"t": tid},
        ).scalar_one_or_none()
    return None


def allocated_by_task(db: Session, task_ids: Sequence[UUID]) -> dict[UUID, Decimal]:
    if not task_ids:
        return {}
    rows = db.execute(
        select(BillingAllocation.task_id, func.sum(BillingAllocation.amount))
        .join(InvoiceItem, InvoiceItem.id == BillingAllocation.invoice_item_id)
        .join(Invoice, Invoice.id == InvoiceItem.invoice_id)
        .where(BillingAllocation.task_id.in_(task_ids), Invoice.status == "issued")
        .group_by(BillingAllocation.task_id)
    ).all()
    return {task_id: total for task_id, total in rows}


def _extra_quote_totals(
    db: Session, quote_ids: Sequence[UUID], statuses: tuple[str, ...]
) -> dict[tuple[UUID, str], Decimal]:
    if not quote_ids:
        return {}
    # Both invoice entry points charge the same quote, once per line even when both IDs are stored.
    quote_id = func.coalesce(BillingEntitlement.extra_quote_id, InvoiceItem.extra_quote_id)
    rows = db.execute(
        select(quote_id, Invoice.status, func.sum(InvoiceItem.amount))
        .join(Invoice, Invoice.id == InvoiceItem.invoice_id)
        .outerjoin(BillingEntitlement, BillingEntitlement.id == InvoiceItem.entitlement_id)
        .join(ExtraQuote, (ExtraQuote.id == quote_id) & (ExtraQuote.project_id == Invoice.project_id))
        .where(quote_id.in_(quote_ids), Invoice.status.in_(statuses))
        .group_by(quote_id, Invoice.status)
    ).all()
    return {(qid, status): total for qid, status, total in rows}


def allocated_by_extra_quote(
    db: Session, quote_ids: Sequence[UUID], statuses: tuple[str, ...] = ("issued",)
) -> dict[UUID, Decimal]:
    amounts: dict[UUID, Decimal] = {}
    for (quote_id, _), total in _extra_quote_totals(db, quote_ids, statuses).items():
        amounts[quote_id] = amounts.get(quote_id, Decimal(0)) + total
    return amounts


def _extra_quote_limits(db: Session, project_id: UUID, quote_ids: Sequence[UUID]) -> dict[UUID, Decimal]:
    if not quote_ids:
        return {}
    # A linked entitlement can reflect a later decision about an external amount conflict.
    rows = db.execute(
        select(BillingEntitlement.extra_quote_id, func.min(BillingEntitlement.amount))
        .where(BillingEntitlement.project_id == project_id, BillingEntitlement.extra_quote_id.in_(quote_ids))
        .group_by(BillingEntitlement.extra_quote_id)
    )
    return {qid: limit for qid, limit in rows if qid is not None}


def _invoice_entitlements(
    db: Session, project_id: UUID, entitlement_ids: set[UUID]
) -> dict[UUID, BillingEntitlement]:
    if not entitlement_ids:
        return {}
    entitlements = {
        ent.id: ent
        for ent in db.scalars(
            select(BillingEntitlement).where(
                BillingEntitlement.project_id == project_id, BillingEntitlement.id.in_(entitlement_ids)
            )
        )
    }
    if len(entitlements) != len(entitlement_ids):
        raise AppError(422, "invalid_entitlement", "the billing entitlement does not belong to this project")
    return entitlements


def _item_extra_quote_id(explicit_quote_id: UUID | None, linked_quote_id: UUID | None) -> UUID | None:
    if explicit_quote_id is not None and linked_quote_id is not None and explicit_quote_id != linked_quote_id:
        raise AppError(422, "invalid_extra_quote", "the extra quote does not match the billing entitlement")
    return linked_quote_id or explicit_quote_id


def project_terms(db: Session, project: Project, *, lock: bool = False) -> list[PaymentTerm]:
    if project.contract_version_id is None:
        return []
    stmt = (
        select(PaymentTerm)
        .where(PaymentTerm.contract_version_id == project.contract_version_id)
        .order_by(PaymentTerm.seq)
    )
    if lock:
        stmt = stmt.with_for_update()
    return list(db.execute(stmt).scalars())


def issued_quote_base_items(db: Session, project: Project) -> list[tuple[Decimal, UUID]]:
    """Issued base work with no payment-term allocation cannot be added to the contract lineage."""
    term_allocation = (
        select(BillingAllocation.id)
        .where(
            BillingAllocation.invoice_item_id == InvoiceItem.id,
            BillingAllocation.payment_term_id.is_not(None),
        )
        .exists()
    )
    rows = db.execute(
        select(InvoiceItem.amount, Invoice.id)
        .join(Invoice, Invoice.id == InvoiceItem.invoice_id)
        .join(BillingEntitlement, BillingEntitlement.id == InvoiceItem.entitlement_id)
        .join(ScopeVersion, ScopeVersion.id == BillingEntitlement.scope_version_id)
        .where(
            Invoice.project_id == project.id,
            Invoice.status == "issued",
            BillingEntitlement.kind.in_(("deposit", "milestone_approval")),
            BillingEntitlement.payment_term_id.is_(None),
            ScopeVersion.source_kind == "quote_acceptance",
            InvoiceItem.extra_quote_id.is_(None),
            BillingEntitlement.extra_quote_id.is_(None),
            ~term_allocation,
        )
        .order_by(Invoice.created_at, Invoice.id, InvoiceItem.position)
    ).all()
    return [(amount, invoice_id) for amount, invoice_id in rows]


def prior_quote_credit_by_term(
    db: Session, project: Project, terms: Sequence[PaymentTerm]
) -> dict[UUID, tuple[Decimal, UUID]]:
    """Credit unallocated quote invoices in contract stage order."""
    if not terms:
        return {}
    rows = issued_quote_base_items(db, project)
    if not rows:
        return {}
    issued = allocated_by_term(db, [term.id for term in terms], ("issued",))
    result: dict[UUID, tuple[Decimal, UUID]] = {}
    for amount, invoice_id in rows:
        remaining = amount
        for term in terms:
            used, _ = result.get(term.id, (Decimal(0), invoice_id))
            available = max(term.amount - issued.get(term.id, Decimal(0)) - used, Decimal(0))
            credit = min(remaining, available)
            if credit > 0:
                result[term.id] = (used + credit, invoice_id)
                remaining -= credit
            if remaining <= 0:
                break
    return result


def lock_project_billing(db: Session, project: Project) -> None:
    # Re-read the contract link under the same project lock used by contract revisions.
    db.refresh(project, with_for_update={"key_share": True})


def issued_by_project_term(
    db: Session, project: Project, terms: Sequence[PaymentTerm]
) -> dict[UUID, Decimal]:
    issued = allocated_by_term(db, [term.id for term in terms], ("issued",))
    for term_id, (amount, _) in prior_quote_credit_by_term(db, project, terms).items():
        issued[term_id] = issued.get(term_id, Decimal(0)) + amount
    return issued


def _check_term_limits(
    db: Session, project: Project, terms: dict[UUID, PaymentTerm], requested: dict[UUID, Decimal]
) -> None:
    if not requested:
        return
    if requested.keys() - terms.keys():
        raise conflict(
            "stale_payment_term",
            "this draft points to a payment stage of a previous contract; edit the draft",
        )
    issued = issued_by_project_term(db, project, list(terms.values()))
    over = [
        {
            "payment_term": terms[tid].label,
            "limit": str(terms[tid].amount),
            "already_billed": str(issued.get(tid, Decimal(0))),
            "requested": str(amount),
        }
        for tid, amount in requested.items()
        if issued.get(tid, Decimal(0)) + amount > terms[tid].amount
    ]
    if over:
        raise conflict("over_billed", "this would bill a payment stage beyond its amount", over)


def billing_candidates(db: Session, project: Project) -> BillingCandidates:
    terms = project_terms(db, project)
    issued = allocated_by_term(db, [t.id for t in terms], ("issued",))
    prior_credit = prior_quote_credit_by_term(db, project, terms)
    for term_id, (amount, _) in prior_credit.items():
        issued[term_id] = issued.get(term_id, Decimal(0)) + amount
    drafted = allocated_by_term(db, [t.id for t in terms], ("draft",))
    carried = allocated_by_term(db, [t.id for t in terms], ("issued",), carried_only=True)
    for term_id, (amount, _) in prior_credit.items():
        carried[term_id] = carried.get(term_id, Decimal(0)) + amount
    tasks = list(
        db.execute(
            select(Task).where(Task.project_id == project.id).order_by(Task.status.desc(), Task.position)
        ).scalars()
    )
    task_billed = allocated_by_task(db, [t.id for t in tasks])
    quotes = list(
        db.execute(
            select(ExtraQuote)
            .where(ExtraQuote.project_id == project.id)
            .order_by(ExtraQuote.created_at.desc())
        ).scalars()
    )
    quote_ids = [q.id for q in quotes]
    quote_totals = _extra_quote_totals(db, quote_ids, ("draft", "issued"))
    quote_limits = _extra_quote_limits(db, project.id, quote_ids)
    accepted_quote_ids = (
        set(
            db.execute(
                select(ClientExtraAcceptance.quote_id).where(ClientExtraAcceptance.quote_id.in_(quote_ids))
            ).scalars()
        )
        if quote_ids
        else set()
    )
    from app.services.deal_engine import allocated_by_entitlement, compute_entitlement_eligibility

    entitlements = list(
        db.execute(
            select(BillingEntitlement)
            .where(BillingEntitlement.project_id == project.id)
            .order_by(BillingEntitlement.seq)
        ).scalars()
    )
    ent_ids = [e.id for e in entitlements]
    ent_issued = allocated_by_entitlement(
        db, ent_ids, ("issued",),
        quote_amounts={qid: amount for (qid, status), amount in quote_totals.items() if status == "issued"},
    )
    ent_drafted = allocated_by_entitlement(
        db, ent_ids, ("draft",),
        quote_amounts={qid: amount for (qid, status), amount in quote_totals.items() if status == "draft"},
    )
    ent_candidates = []
    for e in entitlements:
        c = compute_entitlement_eligibility(db, project, e, ent_issued=ent_issued, ent_drafted=ent_drafted)
        ent_candidates.append(
            EntitlementCandidate(
                entitlement_id=e.id,
                seq=e.seq,
                kind=e.kind,
                label=e.label,
                amount=e.amount,
                billed_amount=c["billed_amount"],
                drafted_amount=c["drafted_amount"],
                remaining_amount=c["remaining_amount"],
                eligibility_status=c["eligibility_status"],
                block_reasons=c["block_reasons"],
            )
        )
    zero = Decimal(0)
    return BillingCandidates(
        project_id=project.id,
        contract_version_id=project.contract_version_id,
        project_contract_amount=project.contract_amount,
        payment_terms=[
            TermCandidate(
                payment_term_id=t.id,
                seq=t.seq,
                stage=t.stage,
                label=t.label,
                amount=t.amount,
                requirement=t.requirement,
                billed_amount=issued.get(t.id, zero),
                drafted_amount=drafted.get(t.id, zero),
                carried_amount=carried.get(t.id, zero),
                remaining_amount=max(t.amount - issued.get(t.id, zero), zero),
            )
            for t in terms
        ],
        tasks=[
            TaskCandidate(
                task_id=t.id,
                title=t.title,
                status=t.status,
                completed_at=t.completed_at,
                hours=t.hours,
                hourly_rate=t.hourly_rate,
                billed_amount=task_billed.get(t.id, zero),
            )
            for t in tasks
        ],
        extra_quotes=[
            ExtraQuoteCandidate(
                extra_quote_id=q.id,
                title=q.title,
                description=q.description,
                amount=quote_limits.get(q.id, q.amount),
                billed_amount=quote_totals.get((q.id, "issued"), zero),
                drafted_amount=quote_totals.get((q.id, "draft"), zero),
                accepted=q.id in accepted_quote_ids,
                created_at=q.created_at,
            )
            for q in quotes
        ],
        entitlements=ent_candidates,
    )


# ---------------------------------------------------------------- 초안 항목 만들기
def require_billing_open(project: Project) -> None:
    if project.settlement_closed_at is not None:
        raise conflict("billing_closed", "정산을 다시 연 뒤 청구할 수 있습니다.")


def _check_task_limits(db: Session, project: Project, requested_tasks: dict[UUID, Decimal]) -> None:
    if requested_tasks:
        locked_tasks = list(
            db.execute(
                select(Task)
                .where(Task.project_id == project.id, Task.id.in_(requested_tasks))
                .order_by(Task.id)
                .with_for_update()
            ).scalars()
        )
        task_billed = allocated_by_task(db, [t.id for t in locked_tasks])
        over_tasks: list[dict[str, str]] = []
        for t in locked_tasks:
            if t.hours is None or t.hourly_rate is None:
                continue
            cap = to_won(t.hours * t.hourly_rate)
            already = task_billed.get(t.id, Decimal(0))
            req = requested_tasks[t.id]
            if already + req > cap:
                over_tasks.append(
                    {
                        "task": t.title,
                        "limit": str(cap),
                        "already_billed": str(already),
                        "requested": str(req),
                    }
                )
        if over_tasks:
            raise conflict("over_billed", "this would bill a task beyond its confirmed amount", over_tasks)

def build_items(db: Session, project: Project, body: InvoiceIn) -> tuple[list[InvoiceItem], Decimal, Decimal]:
    """프로젝트를 잠근 상태에서 요청 항목을 검증하고 금액을 다시 계산한다."""
    require_billing_open(project)
    terms = {t.id: t for t in project_terms(db, project)}
    task_ids = {i.task_id for i in body.items if i.task_id}
    tasks = (
        {
            t.id: t
            for t in db.execute(
                select(Task).where(Task.id.in_(task_ids), Task.project_id == project.id)
            ).scalars()
        }
        if task_ids
        else {}
    )
    entitlements_by_id = _invoice_entitlements(
        db, project.id, {i.entitlement_id for i in body.items if i.entitlement_id is not None}
    )
    now = now_utc()
    items: list[InvoiceItem] = []
    requested_quotes: dict[UUID, Decimal] = {}
    requested_terms: dict[UUID, Decimal] = {}
    requested_tasks: dict[UUID, Decimal] = {}
    requested_entitlements: dict[UUID, Decimal] = {}
    for position, item in enumerate(body.items):
        if item.approval_version_id:
            approval_evidence(db, project.id, item.approval_version_id, current=True)
        quantity = item.quantity
        unit_price = item.unit_price
        allocations: list[BillingAllocation] = []
        term_id = item.payment_term_id if item.kind == "payment_stage" else None
        entitlement = entitlements_by_id.get(item.entitlement_id) if item.entitlement_id else None

        if item.kind == "payment_stage":
            term = terms.get(item.payment_term_id)  # type: ignore[arg-type]
            if term is None:
                raise AppError(
                    422, "invalid_payment_term", "the payment term does not belong to this project"
                )
        elif item.kind in ("task", "hourly"):
            task = tasks.get(item.task_id)  # type: ignore[arg-type]
            if task is None:
                raise AppError(422, "invalid_task", "the task does not belong to this project")
            if item.kind == "hourly":
                # 시간제: 확인된 작업 시간과 단가로만 계산한다
                if task.hours is None or task.hourly_rate is None:
                    raise AppError(
                        422, "task_hours_missing", "record confirmed hours and rate on the task first"
                    )
                quantity, unit_price = task.hours, task.hourly_rate
        checked_invoice_amount(unit_price)
        amount = checked_invoice_amount(to_won(quantity * unit_price))
        if entitlement is not None and entitlement.payment_term_id is not None:
            successor = current_successor(db, entitlement.payment_term_id, project.contract_version_id)
            if successor is None:
                raise conflict("stale_payment_term", "this billing entitlement no longer has a payment stage")
            if term_id is not None and term_id != successor:
                raise AppError(
                    422, "invalid_payment_term", "the payment stage does not match the entitlement"
                )
            term_id = successor
        if term_id is not None:
            term_amount = unit_price if item.kind == "payment_stage" else amount
            allocations.append(BillingAllocation(payment_term_id=term_id, amount=term_amount))
            requested_terms[term_id] = requested_terms.get(term_id, Decimal(0)) + term_amount
        quote_id = _item_extra_quote_id(
            item.extra_quote_id, entitlement.extra_quote_id if entitlement else None
        )
        if quote_id is not None:
            requested_quotes[quote_id] = requested_quotes.get(quote_id, Decimal(0)) + amount
        if entitlement is not None:
            requested_entitlements[entitlement.id] = (
                requested_entitlements.get(entitlement.id, Decimal(0)) + amount
            )
        if item.kind in ("task", "hourly") and item.task_id is not None:
            allocations.append(BillingAllocation(task_id=item.task_id, amount=amount))
            requested_tasks[item.task_id] = requested_tasks.get(item.task_id, Decimal(0)) + amount

        items.append(
            InvoiceItem(
                position=position,
                kind=item.kind,
                description=item.description.strip(),
                detail=(item.detail or "").strip() or None,
                quantity=quantity,
                unit_price=unit_price,
                amount=amount,
                basis_note=(item.basis_note or "").strip() or None,
                basis_confirmed_at=now if item.basis_confirmed else None,
                extra_quote_id=item.extra_quote_id,
                approval_version_id=item.approval_version_id,
                entitlement_id=item.entitlement_id,
                external_exception_reason=(item.external_exception_reason or "").strip() or None,
                allocations=allocations,
            )
        )

    _check_term_limits(db, project, terms, requested_terms)
    _check_task_limits(db, project, requested_tasks)

    from app.services.deal_engine import validate_entitlement_for_invoice

    for eid, amount in requested_entitlements.items():
        validate_entitlement_for_invoice(db, project, eid, amount, check_requirements=False)

    if requested_quotes:
        quote_ids = list(requested_quotes)
        extra_quotes = {
            q.id: q
            for q in db.scalars(
                select(ExtraQuote).where(ExtraQuote.id.in_(quote_ids), ExtraQuote.project_id == project.id)
            )
        }
        if len(extra_quotes) != len(quote_ids):
            raise AppError(422, "invalid_extra_quote", "the extra quote does not belong to this project")
        quote_billed = allocated_by_extra_quote(db, quote_ids)
        quote_limits = _extra_quote_limits(db, project.id, quote_ids)
        limits = {qid: quote_limits.get(qid, q.amount) for qid, q in extra_quotes.items()}
        over_quotes = [
            {
                "extra_quote": extra_quotes[qid].title,
                "limit": str(limits[qid]),
                "already_billed": str(quote_billed.get(qid, Decimal(0))),
                "requested": str(req),
            }
            for qid, req in requested_quotes.items()
            if quote_billed.get(qid, Decimal(0)) + req > limits[qid]
        ]
        if over_quotes:
            raise conflict("over_billed", "this would bill an extra quote beyond its amount", over_quotes)

    subtotal = sum((i.amount for i in items), Decimal(0))
    return items, subtotal, invoice_total(subtotal, body.tax_amount, body.withholding_amount)


# ---------------------------------------------------------------- 발행 검증
def check_issuable(db: Session, invoice: Invoice, project: Project) -> None:
    """프로젝트를 잠근 상태에서 지급 단계 행을 잠그고 발행 한도를 검사한다."""
    require_billing_open(project)
    if invoice.due_date is None:
        raise AppError(422, "due_date_required", "set a payment due date before issuing")
    if invoice.total <= 0 or not any(item.amount > 0 for item in invoice.items):
        raise AppError(422, "zero_amount_invoice", "invoice must have a positive billable amount")
    terms = {t.id: t for t in project_terms(db, project, lock=True)}

    requested: dict[UUID, Decimal] = {}
    legacy_term_items: list[tuple[InvoiceItem, UUID]] = []
    requested_tasks: dict[UUID, Decimal] = {}
    requested_quotes: dict[UUID, Decimal] = {}
    requested_entitlements: dict[UUID, Decimal] = {}
    quote_exception_reasons: dict[UUID, str | None] = {}
    entitlements_by_id = _invoice_entitlements(
        db, project.id, {i.entitlement_id for i in invoice.items if i.entitlement_id is not None}
    )
    for item in invoice.items:
        if item.approval_version_id:
            approval_evidence(db, project.id, item.approval_version_id, current=True)
        for alloc in item.allocations:
            if alloc.amount < 0:
                raise AppError(422, "negative_allocation", "billing allocations must be nonnegative")
            if alloc.payment_term_id:
                requested[alloc.payment_term_id] = (
                    requested.get(alloc.payment_term_id, Decimal(0)) + alloc.amount
                )
            elif alloc.task_id:
                requested_tasks[alloc.task_id] = (
                    requested_tasks.get(alloc.task_id, Decimal(0)) + alloc.amount
                )
        entitlement = entitlements_by_id.get(item.entitlement_id) if item.entitlement_id else None
        successor = None
        if entitlement is not None and entitlement.payment_term_id is not None:
            successor = current_successor(db, entitlement.payment_term_id, project.contract_version_id)
            if successor is None:
                raise conflict("stale_payment_term", "this billing entitlement no longer has a payment stage")
            if any(a.payment_term_id not in (None, successor) for a in item.allocations):
                raise AppError(
                    422, "invalid_payment_term", "the payment stage does not match the entitlement"
                )
            if not any(a.payment_term_id == successor for a in item.allocations):
                requested[successor] = requested.get(successor, Decimal(0)) + item.amount
                legacy_term_items.append((item, successor))
        quote_id = _item_extra_quote_id(
            item.extra_quote_id, entitlement.extra_quote_id if entitlement else None
        )
        if quote_id is not None:
            requested_quotes[quote_id] = requested_quotes.get(quote_id, Decimal(0)) + item.amount
            quote_exception_reasons[quote_id] = item.external_exception_reason
        if item.entitlement_id is not None:
            requested_entitlements[item.entitlement_id] = (
                requested_entitlements.get(item.entitlement_id, Decimal(0)) + item.amount
            )
        if item.basis_confirmed_at is None:
            term_ids = {a.payment_term_id for a in item.allocations if a.payment_term_id is not None}
            if successor is not None:
                term_ids.add(successor)
            for term_id in term_ids:
                term = terms.get(term_id)
                if term is not None and payment_basis(term):
                    raise AppError(
                        422,
                        "requirement_unconfirmed",
                        "confirm the payment requirement before issuing",
                        {"payment_term": term.label, "requirement": term.requirement},
                    )

    _check_term_limits(db, project, terms, requested)
    if requested:
        term_entitlements: dict[UUID, UUID] = {}
        for ent in db.scalars(
            select(BillingEntitlement)
            .outerjoin(ScopeVersion, ScopeVersion.id == BillingEntitlement.scope_version_id)
            .where(
                BillingEntitlement.project_id == project.id,
                BillingEntitlement.payment_term_id.is_not(None),
            )
            .order_by(ScopeVersion.seq.desc().nulls_last(), BillingEntitlement.seq)
        ):
            if ent.payment_term_id is not None:
                current_id = current_successor(db, ent.payment_term_id, project.contract_version_id)
                if current_id is not None and current_id in requested:
                    term_entitlements.setdefault(current_id, ent.id)
        for term_id, eid in term_entitlements.items():
            # Direct and entitlement-based items already contribute to the same allocation total.
            requested_entitlements[eid] = requested[term_id]

    engine_billing = db.scalar(
        select(BillingEntitlement.id).where(BillingEntitlement.project_id == project.id).limit(1)
    ) is not None

    _check_task_limits(db, project, requested_tasks)

    if requested_quotes:
        # NO KEY UPDATE serializes issuing while allowing FK checks from concurrent draft creation.
        locked_quotes = list(
            db.execute(
                select(ExtraQuote)
                .where(ExtraQuote.id.in_(requested_quotes), ExtraQuote.project_id == project.id)
                .order_by(ExtraQuote.id)
                .with_for_update(key_share=True)
            ).scalars()
        )
        if len(locked_quotes) != len(requested_quotes):
            raise AppError(422, "invalid_extra_quote", "the extra quote does not belong to this project")
        linked_quotes: set[UUID] = set()
        for eid, qid in db.execute(
            select(BillingEntitlement.id, BillingEntitlement.extra_quote_id).where(
                BillingEntitlement.project_id == project.id,
                BillingEntitlement.extra_quote_id.in_(requested_quotes),
            )
        ):
            if qid is not None:
                linked_quotes.add(qid)
                requested_entitlements[eid] = requested_quotes[qid]

        standalone_quotes = [q for q in locked_quotes if q.id not in linked_quotes]
        quote_billed = allocated_by_extra_quote(db, [q.id for q in standalone_quotes])
        over_quotes = [
            {
                "extra_quote": q.title,
                "limit": str(q.amount),
                "already_billed": str(quote_billed.get(q.id, Decimal(0))),
                "requested": str(requested_quotes[q.id]),
            }
            for q in standalone_quotes
            if quote_billed.get(q.id, Decimal(0)) + requested_quotes[q.id] > q.amount
        ]
        if over_quotes:
            raise conflict("over_billed", "this would bill an extra quote beyond its amount", over_quotes)
        # The linked entitlement applies the DealEngine approval rules below.
        has_client_link = bool(standalone_quotes) and bool(
            db.scalar(select(ClientProjectLink.id).where(ClientProjectLink.project_id == project.id))
        )
        if standalone_quotes and (has_client_link or engine_billing):
            accepted_ids = set(
                db.execute(
                    select(ClientExtraAcceptance.quote_id).where(
                        ClientExtraAcceptance.quote_id.in_([q.id for q in standalone_quotes])
                    )
                ).scalars()
            )
            unaccepted = [
                {"extra_quote_id": str(q.id), "title": q.title, "amount": str(q.amount)}
                for q in standalone_quotes
                if q.id not in accepted_ids and (engine_billing or not quote_exception_reasons.get(q.id))
            ]
            if unaccepted:
                raise conflict(
                    "extra_quote_unaccepted",
                    "고객이 수락하지 않은 추가 견적은 발행할 수 없습니다.",
                    unaccepted,
                )

    from app.services.deal_engine import validate_entitlement_for_invoice

    if engine_billing and any(
        item.kind == "extra"
        and item.amount > 0
        and item.entitlement_id is None
        and item.extra_quote_id is None
        for item in invoice.items
    ):
        raise conflict("over_billed", "추가 비용은 승인된 추가 견적이나 청구 권리에 연결해 주세요.")

    if requested_entitlements:
        for eid in sorted(requested_entitlements):
            validate_entitlement_for_invoice(
                db, project, eid, requested_entitlements[eid], lock=True
            )

    # Preserve the allocation for future contract revisions and the database issue guard.
    for item, term_id in legacy_term_items:
        item.allocations.append(BillingAllocation(payment_term_id=term_id, amount=item.amount))
    if legacy_term_items:
        db.flush()


def next_invoice_no(db: Session, owner_id: UUID, year: int) -> str:
    """사용자별 연도 일련번호 (INV-2026-011). 사용자 행을 잠가 동시 발행에도 겹치지 않게 한다."""
    db.execute(select(User.id).where(User.id == owner_id).with_for_update(key_share=True))
    prefix = f"INV-{year}-"
    suffix = func.substr(Invoice.invoice_no, len(prefix) + 1)
    last = db.execute(
        select(func.max(cast(suffix, Integer))).where(
            Invoice.owner_id == owner_id,
            Invoice.invoice_no.like(f"{prefix}%"),
            suffix.op("~")(r"^\d+$"),
        )
    ).scalar_one()
    return f"{prefix}{(last or 0) + 1:03d}"


def build_snapshot(db: Session, invoice: Invoice, project: Project, user: User) -> dict[str, Any]:
    """발행 시점의 거래처·발행자·조건·항목을 고정한다. 이후 원본이 바뀌어도 문서는 그대로다."""
    client = db.get(Client, project.client_id)
    contract: dict[str, Any] | None = None
    if project.contract_version_id:
        version = db.get(ContractVersion, project.contract_version_id)
        contract_row = db.get(Contract, version.contract_id) if version else None
        if version and contract_row:
            contract = {"title": contract_row.title, "version_no": version.version_no}
    terms = {t.id: t for t in project_terms(db, project)}
    return {
        "issuer": {
            "name": user.issuer_name or user.name,
            "display_name": user.issuer_display_name,
            "contact": user.issuer_email or user.issuer_phone or user.issuer_contact or user.email,
            "email": user.issuer_email,
            "phone": user.issuer_phone,
            "bank_name": user.bank_name,
            "bank_account": user.bank_account,
            "bank_account_holder": user.bank_account_holder,
        },
        "client": {
            "name": client.name if client else "",
            "contact_name": client.contact_name if client else None,
            "contact_email": client.contact_email if client else None,
        },
        "project": {"id": str(project.id), "name": project.name},
        "contract": contract,
        "items": [
            {
                "description": i.description,
                "detail": i.detail,
                "kind": i.kind,
                "quantity": str(i.quantity),
                "unit_price": str(i.unit_price),
                "amount": str(i.amount),
                "approval_evidence": approval_evidence(db, project.id, i.approval_version_id)
                if i.approval_version_id
                else None,
                "basis_note": i.basis_note,
                "basis_confirmed_at": i.basis_confirmed_at.isoformat() if i.basis_confirmed_at else None,
                "payment_term": (
                    {
                        "label": terms[a.payment_term_id].label,
                        "requirement": terms[a.payment_term_id].requirement,
                    }
                    if (a := next((x for x in i.allocations if x.payment_term_id), None))
                    and a.payment_term_id in terms
                    else None
                ),
            }
            for i in invoice.items
        ],
        "subtotal": str(invoice.subtotal),
        "tax_amount": str(invoice.tax_amount),
        "withholding_amount": str(invoice.withholding_amount),
        "adjustment_note": invoice.adjustment_note,
        "total": str(invoice.total),
        "currency": invoice.currency,
    }


# ---------------------------------------------------------------- 조회
SUMMARY_SQL = """
SELECT i.id, i.invoice_no, i.title, i.status, i.project_id, p.name AS project_name,
       COALESCE(i.snapshot->'client'->>'name', c.name) AS client_name,
       i.total, b.paid_amount, b.balance, b.payment_status, b.is_overdue,
       i.issue_date, i.due_date, i.created_at
  FROM invoices i
  JOIN v_invoice_balances b ON b.invoice_id = i.id
  JOIN projects p ON p.id = i.project_id
  JOIN clients c ON c.id = p.client_id
 WHERE i.owner_id = :owner
"""


def summary_rows(
    db: Session, owner_id: UUID, where: str = "", params: dict[str, Any] | None = None
) -> list[Any]:
    sql = SUMMARY_SQL + where + " ORDER BY COALESCE(i.issue_date, i.created_at::date) DESC, i.created_at DESC"
    return list(db.execute(text(sql), {"owner": owner_id, **(params or {})}).mappings())


def to_summary(row: Any) -> InvoiceSummary:
    return InvoiceSummary(
        id=row["id"],
        invoice_no=row["invoice_no"],
        title=row["title"],
        status=row["status"],
        project_id=row["project_id"],
        project_name=row["project_name"],
        client_name=row["client_name"],
        total=row["total"],
        paid_amount=row["paid_amount"],
        balance=row["balance"] if row["status"] == "issued" else Decimal(0),
        payment_status=row["payment_status"],
        is_overdue=bool(row["is_overdue"]),
        issue_date=row["issue_date"],
        due_date=row["due_date"],
        created_at=row["created_at"],
    )


def get_owned_invoice(db: Session, owner_id: UUID, invoice_id: UUID, *, lock: bool = False) -> Invoice:
    stmt = select(Invoice).where(Invoice.id == invoice_id, Invoice.owner_id == owner_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    invoice = db.execute(stmt).scalar_one_or_none()
    if invoice is None:
        raise not_found("invoice")
    return invoice


def build_detail(db: Session, owner_id: UUID, invoice_id: UUID) -> InvoiceDetail:
    invoice = get_owned_invoice(db, owner_id, invoice_id)
    rows = summary_rows(db, owner_id, " AND i.id = :id", {"id": invoice_id})
    summary = to_summary(rows[0])
    payments = list(
        db.execute(
            select(Payment).where(Payment.invoice_id == invoice.id).order_by(Payment.created_at)
        ).scalars()
    )
    replaced_by = db.execute(
        select(Invoice.id).where(Invoice.replaces_invoice_id == invoice.id).limit(1)
    ).scalar_one_or_none()
    item_term_ids = {
        i.id: {a.payment_term_id for a in i.allocations if a.payment_term_id is not None}
        for i in invoice.items
    }
    empty_linked_items = [
        i for i in invoice.items if not item_term_ids[i.id] and i.entitlement_id is not None
    ]
    if empty_linked_items:
        project = db.get_one(Project, invoice.project_id)
        entitlements = _invoice_entitlements(
            db, project.id, {i.entitlement_id for i in empty_linked_items if i.entitlement_id is not None}
        )
        for i in empty_linked_items:
            ent = entitlements.get(i.entitlement_id) if i.entitlement_id is not None else None
            if ent is not None and ent.payment_term_id is not None:
                tid = current_successor(db, ent.payment_term_id, project.contract_version_id)
                if tid is not None:
                    item_term_ids[i.id].add(tid)
    term_ids = {term_id for linked_terms in item_term_ids.values() for term_id in linked_terms}
    required_terms = (
        {
            term.id
            for term in db.scalars(select(PaymentTerm).where(PaymentTerm.id.in_(term_ids)))
            if payment_basis(term)
        }
        if term_ids
        else set()
    )
    return InvoiceDetail(
        **summary.model_dump(),
        subtotal=invoice.subtotal,
        tax_amount=invoice.tax_amount,
        withholding_amount=invoice.withholding_amount,
        adjustment_note=invoice.adjustment_note,
        items=[
            InvoiceItemOut(
                id=i.id,
                position=i.position,
                kind=i.kind,  # type: ignore[arg-type]
                description=i.description,
                detail=i.detail,
                quantity=i.quantity,
                unit_price=i.unit_price,
                amount=i.amount,
                payment_term_id=(
                    next((a.payment_term_id for a in i.allocations if a.payment_term_id), None)
                    if i.kind == "payment_stage"
                    else None
                ),
                task_id=next((a.task_id for a in i.allocations if a.task_id), None),
                extra_quote_id=i.extra_quote_id,
                basis_note=i.basis_note,
                basis_confirmed_at=i.basis_confirmed_at,
                basis_confirmation_required=bool(item_term_ids[i.id] & required_terms),
                approval_version_id=i.approval_version_id,
                entitlement_id=i.entitlement_id,
                external_exception_reason=i.external_exception_reason,
            )
            for i in invoice.items
        ],
        payments=[PaymentOut.model_validate(p) for p in payments],
        snapshot=invoice.snapshot,
        replaces_invoice_id=invoice.replaces_invoice_id,
        replaced_by_invoice_id=replaced_by,
        cancelled_at=invoice.cancelled_at,
        cancel_reason=invoice.cancel_reason,
        version=invoice.updated_at,
        issue_version=invoice_issue_version(invoice),
    )


def approval_evidence(
    db: Session, project_id: UUID, version_id: UUID, current: bool = False
) -> dict[str, Any]:
    row = db.execute(
        select(ClientDeliveryVersion, ClientDelivery, ClientReviewEvent)
        .join(ClientDelivery, ClientDelivery.id == ClientDeliveryVersion.delivery_id)
        .join(ClientReviewEvent, ClientReviewEvent.version_id == ClientDeliveryVersion.id)
        .where(
            ClientDeliveryVersion.id == version_id,
            ClientDelivery.project_id == project_id,
            ClientReviewEvent.kind == "approved",
        )
    ).first()
    if row is None:
        raise AppError(422, "approval_required", "이 프로젝트의 승인된 결과물 버전을 선택하세요")
    version, delivery, event = row
    if current:
        latest = db.scalar(
            select(func.max(ClientDeliveryVersion.seq)).where(
                ClientDeliveryVersion.delivery_id == delivery.id
            )
        )
        if version.seq != latest:
            raise AppError(422, "approval_outdated", "새 버전이 제출되었습니다. 최신 승인 기록을 확인하세요")
    return dict(
        version_id=str(version.id),
        approval_event_id=str(event.id),
        title=delivery.title,
        seq=version.seq,
        actor=event.actor_name,
        workspace=event.workspace_name,
        approved_at=event.created_at.isoformat(),
    )
