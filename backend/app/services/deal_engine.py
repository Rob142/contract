"""Stage 1 Core Transaction Engine service (A2 / B2 / R1-R11).

Projects immutable ScopeVersions, Obligations, ChangeProposals, deterministic
BillingEntitlement eligibility, parallel derived states, and split Work/Settlement
closure on top of the existing Project / Invoice / ClientService models.
"""

from __future__ import annotations

import re
from datetime import date, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import func, select, text, update
from sqlalchemy.orm import Session

from app.core.clock import now_utc, today
from app.core.errors import AppError, conflict
from app.db.models import (
    BillingAllocation,
    BillingEntitlement,
    ChangeProposal,
    ClientDelivery,
    ClientDeliveryVersion,
    ClientExtraAcceptance,
    ClientProjectLink,
    ClientProjectMember,
    ClientQuoteVersion,
    ClientReviewEvent,
    ContractVersion,
    ExtraQuote,
    Invoice,
    InvoiceItem,
    PaymentTerm,
    ProfessionalRecord,
    Project,
    ProjectObligation,
    ScopeVersion,
    Task,
    User,
    WorkspaceMember,
)
from app.services.client_service import can_manage_project, project_grant
from app.services.invoices import (
    allocated_by_extra_quote,
    allocated_by_term,
    current_successor,
    issued_by_project_term,
    payment_basis,
    project_terms,
    require_billing_open,
    to_won,
)

ZERO = Decimal(0)
OBLIGATION_STATUS_LABELS = {
    "requested": "요청됨",
    "pending": "대기 중",
    "submitted": "제출됨",
    "needs_more": "보완 필요",
    "sufficient": "자료 충분",
    "changes_requested": "수정 요청됨",
    "approved": "승인 완료",
    "waived": "면제됨",
    "recheck_required": "재검수 필요",
    "verified": "사실 확인됨",
}


def _next_seq(db: Session, model: type[Any], project_id: UUID) -> int:
    last = db.scalar(select(func.max(model.seq)).where(model.project_id == project_id))
    return int(last or 0) + 1


def _parse_ratio_splits(payment_text: str) -> list[int]:
    """Parse ratio text like '40/30/30' or '50 : 50' if ratios sum to 100."""
    nums = [int(n) for n in re.findall(r"\d+", payment_text or "")]
    if 2 <= len(nums) <= 5 and sum(nums) == 100 and all(n > 0 for n in nums):
        return nums
    return []


def _parse_amount_splits(payment_text: str, total: Decimal) -> list[tuple[str, Decimal]]:
    """Read explicit won amounts only when every part adds up to the accepted quote."""
    parts = [
        (match.group(1).strip(" ,;/·"), Decimal(match.group(2).replace(",", "")))
        for match in re.finditer(r"([^,;/·]+?)\s+(\d[\d,]*)\s*원", payment_text)
    ]
    if 2 <= len(parts) <= 5 and all(amount > ZERO for _, amount in parts):
        if sum((amount for _, amount in parts), ZERO) == total:
            return parts
    return []


def active_scope(db: Session, project_id: UUID, *, lock: bool = False) -> ScopeVersion | None:
    stmt = (
        select(ScopeVersion)
        .where(ScopeVersion.project_id == project_id, ScopeVersion.status == "active")
        .order_by(ScopeVersion.seq.desc())
        .limit(1)
    )
    if lock:
        stmt = stmt.with_for_update()
    return db.scalar(stmt)


def ensure_baseline_scope(db: Session, project: Project, actor_id: UUID | None = None) -> ScopeVersion:
    """Return active ScopeVersion or lazily initialize an unverified manual baseline."""
    existing = active_scope(db, project.id)
    if existing is not None:
        return existing
    sv = ScopeVersion(
        project_id=project.id,
        seq=_next_seq(db, ScopeVersion, project.id),
        source_kind="manual_baseline",
        status="active",
        total_amount=project.contract_amount or ZERO,
        included_revisions=project.included_revisions,
        due_date=project.due_date,
        scope_summary=project.name,
        rate_plan={},
        accepted_by=None,
        accepted_at=None,
    )
    db.add(sv)
    db.flush()
    return sv


def project_initial_scope_from_quote(
    db: Session,
    project: Project,
    quote: ClientQuoteVersion,
    accepted_by: UUID,
    material_task: Task | None = None,
    delivery_task: Task | None = None,
) -> ScopeVersion:
    """R1: Project immutable ScopeVersion, Obligations, and BillingEntitlements from an accepted quote."""
    payload = quote.payload or {}
    amount = to_won(Decimal(str(payload.get("amount", project.contract_amount or 0))))
    due = date.fromisoformat(payload["due_date"]) if payload.get("due_date") else project.due_date
    client_due = date.fromisoformat(payload["client_due_date"]) if payload.get("client_due_date") else None
    payment_text = str(payload.get("payment", "")).strip()

    sv = ScopeVersion(
        project_id=project.id,
        seq=_next_seq(db, ScopeVersion, project.id),
        source_kind="quote_acceptance",
        source_id=quote.id,
        status="active",
        total_amount=amount,
        included_revisions=payload.get("revisions"),
        due_date=due,
        client_due_date=client_due,
        scope_summary=str(payload.get("scope", "")),
        exclusions=str(payload.get("exclusions", "")),
        payment_summary=payment_text,
        rate_plan={},
        accepted_by=accepted_by,
        accepted_at=now_utc(),
    )
    db.add(sv)
    db.flush()

    # 1) Material obligation (R2)
    mat_ob = ProjectObligation(
        project_id=project.id,
        scope_version_id=sv.id,
        seq=1,
        kind="material",
        title="클라이언트 사전 자료 제공",
        acceptance_criteria="작업 착수에 필요한 기초 자료 제출 및 프리랜서 충분성 확인",
        due_date=client_due,
        status="requested",
    )
    db.add(mat_ob)
    db.flush()
    if material_task is not None:
        material_task.obligation_id = mat_ob.id

    # 2) Deliverable obligations parsed from quote.deliverables lines
    raw_lines = [
        ln.strip(" -•*0123456789.)")
        for ln in str(payload.get("deliverables", "")).splitlines()
        if ln.strip()
    ]
    deliverable_titles = raw_lines[:6] if raw_lines else ["계약 결과물 납품"]
    deliverable_obs: list[ProjectObligation] = []
    for idx, title in enumerate(deliverable_titles, start=2):
        ob = ProjectObligation(
            project_id=project.id,
            scope_version_id=sv.id,
            seq=idx,
            kind="deliverable",
            title=title[:200],
            acceptance_criteria=str(payload.get("scope", ""))[:500],
            due_date=due,
            status="pending",
        )
        db.add(ob)
        db.flush()
        deliverable_obs.append(ob)
    if delivery_task is not None and deliverable_obs:
        delivery_task.obligation_id = deliverable_obs[0].id

    # 3) Billing entitlements projected from payment split (deposit vs milestone_approval)
    splits = _parse_ratio_splits(payment_text)
    amount_splits = _parse_amount_splits(payment_text, amount) if not splits else []
    if amount > ZERO:
        if splits or amount_splits:
            allocated = ZERO
            for idx in range(1, len(splits or amount_splits) + 1):
                pct = splits[idx - 1] if splits else None
                if pct is not None:
                    part = (
                        amount - allocated
                        if idx == len(splits)
                        else to_won(amount * Decimal(pct) / Decimal(100))
                    )
                    allocated += part
                else:
                    part = amount_splits[idx - 1][1]
                is_deposit = idx == 1
                label = (
                    (
                        f"선금 ({pct}%)"
                        if is_deposit
                        else (f"잔금 ({pct}%)" if idx == len(splits) else f"{idx - 1}차 중도금 ({pct}%)")
                    )
                    if pct is not None
                    else (amount_splits[idx - 1][0] or ("선금" if is_deposit else "잔금"))
                )
                target_ob = (
                    None
                    if is_deposit
                    else deliverable_obs[min(idx - 2, len(deliverable_obs) - 1)]
                )
                db.add(
                    BillingEntitlement(
                        project_id=project.id,
                        scope_version_id=sv.id,
                        obligation_id=target_ob.id if target_ob else None,
                        seq=idx,
                        kind="deposit" if is_deposit else "milestone_approval",
                        label=label,
                        amount=part,
                        due_date=client_due if is_deposit else due,
                    )
                )
        else:
            db.add(
                BillingEntitlement(
                    project_id=project.id,
                    scope_version_id=sv.id,
                    obligation_id=deliverable_obs[0].id if deliverable_obs else None,
                    seq=1,
                    kind="milestone_approval",
                    label=payment_text[:60] or "계약 대금",
                    amount=amount,
                    due_date=due,
                )
            )
    db.flush()
    return sv


def _contract_entitlement_kind(term: PaymentTerm) -> str:
    if term.stage == "deposit":
        return "deposit"
    return "milestone_approval" if payment_basis(term) else "manual"


def project_initial_scope_from_contract(
    db: Session,
    project: Project,
    version: ContractVersion,
    payment_terms: list[PaymentTerm],
    tasks: list[Task],
    user_id: UUID,
) -> ScopeVersion:
    """R1: Project ScopeVersion, Obligations, and BillingEntitlements from a confirmed contract PDF."""
    prev = active_scope(db, project.id)
    if prev is not None:
        prev.status = "superseded"

    sv = ScopeVersion(
        project_id=project.id,
        seq=_next_seq(db, ScopeVersion, project.id),
        source_kind="contract_pdf",
        source_id=version.id,
        status="active",
        total_amount=project.contract_amount or ZERO,
        included_revisions=project.included_revisions,
        due_date=project.due_date,
        scope_summary=project.name,
        payment_summary=" / ".join(f"{t.label} {t.amount:,}원" for t in payment_terms),
        rate_plan={},
        accepted_by=user_id,
        accepted_at=now_utc(),
    )
    db.add(sv)
    db.flush()

    base_ob_seq = _next_seq(db, ProjectObligation, project.id)
    deliverable_obs: list[ProjectObligation] = []
    if tasks:
        for offset, t in enumerate(tasks[:8]):
            ob = ProjectObligation(
                project_id=project.id,
                scope_version_id=sv.id,
                seq=base_ob_seq + offset,
                kind="deliverable",
                title=t.title[:200],
                due_date=t.due_date,
                status="pending",
            )
            db.add(ob)
            db.flush()
            t.obligation_id = ob.id
            deliverable_obs.append(ob)
    else:
        ob = ProjectObligation(
            project_id=project.id,
            scope_version_id=sv.id,
            seq=base_ob_seq,
            kind="deliverable",
            title=f"{project.name} 최종 결과물",
            due_date=project.due_date,
            status="pending",
        )
        db.add(ob)
        db.flush()
        deliverable_obs.append(ob)

    base_ent_seq = _next_seq(db, BillingEntitlement, project.id)
    for offset, term in enumerate(payment_terms):
        kind = _contract_entitlement_kind(term)
        linked_ob = None
        if kind == "milestone_approval" and deliverable_obs:
            linked_ob = deliverable_obs[min(offset, len(deliverable_obs) - 1)]
        db.add(
            BillingEntitlement(
                project_id=project.id,
                scope_version_id=sv.id,
                obligation_id=linked_ob.id if linked_ob else None,
                payment_term_id=term.id,
                seq=base_ent_seq + offset,
                kind=kind,
                label=term.label,
                amount=term.amount,
                due_date=term.due_date,
            )
        )
    db.flush()
    return sv


def project_revised_contract_scope(
    db: Session,
    project: Project,
    version: ContractVersion,
    terms: list[PaymentTerm],
    actor_id: UUID,
) -> None:
    previous = active_scope(db, project.id, lock=True)
    if previous is None:
        project_initial_scope_from_contract(db, project, version, terms, [], actor_id)
        return

    previous.status = "superseded"
    scope = ScopeVersion(
        project_id=project.id,
        seq=_next_seq(db, ScopeVersion, project.id),
        source_kind="contract_pdf",
        source_id=version.id,
        status="active",
        total_amount=project.contract_amount,
        included_revisions=project.included_revisions,
        due_date=project.due_date,
        client_due_date=previous.client_due_date,
        scope_summary=previous.scope_summary,
        exclusions=previous.exclusions,
        payment_summary=" / ".join(f"{t.label} {t.amount:,}원" for t in terms),
        rate_plan=dict(previous.rate_plan),
        accepted_by=actor_id,
        accepted_at=now_utc(),
    )
    db.add(scope)
    db.flush()

    carried: dict[UUID, list[BillingEntitlement]] = {}
    for entitlement in db.scalars(
        select(BillingEntitlement)
        .outerjoin(ScopeVersion, ScopeVersion.id == BillingEntitlement.scope_version_id)
        .where(BillingEntitlement.project_id == project.id, BillingEntitlement.payment_term_id.is_not(None))
        .order_by(ScopeVersion.seq.desc().nulls_last(), BillingEntitlement.seq)
    ):
        if entitlement.payment_term_id is not None:
            successor = current_successor(db, entitlement.payment_term_id, version.id)
            if successor is not None:
                carried.setdefault(successor, []).append(entitlement)

    has_stage_allocation = (
        select(BillingAllocation.id)
        .where(
            BillingAllocation.invoice_item_id == InvoiceItem.id,
            BillingAllocation.payment_term_id.is_not(None),
        )
        .exists()
    )
    obligation = db.scalar(
        select(ProjectObligation.id)
        .where(ProjectObligation.project_id == project.id, ProjectObligation.kind == "deliverable")
        .order_by(ProjectObligation.seq.desc())
        .limit(1)
    )
    seq = _next_seq(db, BillingEntitlement, project.id)
    for term in terms:
        candidates = carried.get(term.id, [])
        if candidates:
            entitlement = candidates[0]
        else:
            entitlement = BillingEntitlement(project_id=project.id, seq=seq)
            seq += 1
            db.add(entitlement)
        # Old invoice items without allocations use the entitlement as their original stage reference.
        legacy_item = candidates and db.scalar(
            select(InvoiceItem.id)
            .where(InvoiceItem.entitlement_id == entitlement.id, ~has_stage_allocation)
            .limit(1)
        )
        entitlement.scope_version_id = scope.id
        if not legacy_item:
            entitlement.payment_term_id = term.id
        entitlement.kind = _contract_entitlement_kind(term)
        entitlement.obligation_id = (
            (entitlement.obligation_id or obligation) if entitlement.kind == "milestone_approval" else None
        )
        entitlement.label = term.label
        entitlement.amount = term.amount
        entitlement.due_date = term.due_date
        for alias in candidates[1:]:
            if alias.conflict_status == "blocked_external_conflict":
                entitlement.conflict_status = alias.conflict_status
                entitlement.conflict_note = alias.conflict_note
                entitlement.external_conflict_amount = alias.external_conflict_amount
            db.execute(
                update(InvoiceItem)
                .where(
                    InvoiceItem.entitlement_id == alias.id,
                    InvoiceItem.invoice_id.in_(
                        select(Invoice.id).where(Invoice.project_id == project.id, Invoice.status == "draft")
                    ),
                )
                .values(entitlement_id=entitlement.id)
            )
    db.flush()


def allocated_by_entitlement(
    db: Session,
    entitlement_ids: list[UUID],
    statuses: tuple[str, ...],
    *,
    quote_amounts: dict[UUID, Decimal] | None = None,
) -> dict[UUID, Decimal]:
    if not entitlement_ids:
        return {}
    rows = db.execute(
        select(InvoiceItem.entitlement_id, func.coalesce(func.sum(InvoiceItem.amount), 0))
        .join(Invoice, Invoice.id == InvoiceItem.invoice_id)
        .where(InvoiceItem.entitlement_id.in_(entitlement_ids), Invoice.status.in_(statuses))
        .group_by(InvoiceItem.entitlement_id)
    ).all()
    amounts = {eid: Decimal(total) for eid, total in rows if eid is not None}
    linked_quotes = {
        eid: quote_id
        for eid, quote_id in db.execute(
            select(BillingEntitlement.id, BillingEntitlement.extra_quote_id).where(
                BillingEntitlement.id.in_(entitlement_ids), BillingEntitlement.extra_quote_id.is_not(None)
            )
        )
        if quote_id is not None
    }
    if quote_amounts is None:
        quote_amounts = allocated_by_extra_quote(db, list(linked_quotes.values()), statuses)
    for eid, quote_id in linked_quotes.items():
        amounts[eid] = quote_amounts.get(quote_id, ZERO)
    return amounts


def projected_record_amounts(record: ProfessionalRecord) -> tuple[Decimal, Decimal]:
    payload = record.payload
    match record.kind:
        case "interpreter_session":
            return Decimal(payload.get("within_cap_amount") or payload.get("extra_amount") or "0"), Decimal(
                payload.get("over_cap_amount") or "0"
            )
        case "delivery_log":
            return Decimal(payload.get("extra_amount") or "0"), ZERO
        case "advisory" if payload.get("entry_type") == "extra":
            return ZERO, Decimal(payload.get("amount") or "0")
        case _:
            return ZERO, ZERO


def professional_record_is_confirmed(record: ProfessionalRecord | None) -> bool:
    if record is None or record.state not in ("verified", "accepted"):
        return False
    confirmed = record.history[-1] if record.history else {}
    return (
        confirmed.get("revision") == record.revision
        and confirmed.get("state") == record.state
        and confirmed.get("payload") == record.payload
    )


def compute_entitlement_eligibility(
    db: Session,
    project: Project,
    ent: BillingEntitlement,
    *,
    ent_issued: dict[UUID, Decimal] | None = None,
    ent_drafted: dict[UUID, Decimal] | None = None,
) -> dict[str, Any]:
    """R9: Deterministic server rule computing eligibility and actionable block reasons."""
    limit = ent.amount
    reasons: list[dict[str, Any]] = []
    term_id = None
    term = None
    if ent.payment_term_id is not None:
        term_id = current_successor(db, ent.payment_term_id, project.contract_version_id)
        if term_id is not None and term_id != ent.payment_term_id:
            current_projection = db.scalars(
                select(BillingEntitlement)
                .join(ScopeVersion, ScopeVersion.id == BillingEntitlement.scope_version_id)
                .where(
                    BillingEntitlement.project_id == project.id,
                    BillingEntitlement.payment_term_id.is_not(None),
                    ScopeVersion.source_kind == "contract_pdf",
                    ScopeVersion.source_id == project.contract_version_id,
                )
            )
            if any(
                other.id != ent.id and other.payment_term_id is not None
                and current_successor(db, other.payment_term_id, project.contract_version_id) == term_id
                for other in current_projection
            ):
                term_id = None
    if term_id is not None:
        terms = project_terms(db, project)
        term = next(t for t in terms if t.id == term_id)
        limit = min(limit, term.amount)
        billed = issued_by_project_term(db, project, terms).get(term_id, ZERO)
        drafted = allocated_by_term(db, [term_id], ("draft",)).get(term_id, ZERO)
    else:
        if ent_issued is None:
            ent_issued = allocated_by_entitlement(db, [ent.id], ("issued",))
        if ent_drafted is None:
            ent_drafted = allocated_by_entitlement(db, [ent.id], ("draft",))
        billed = ent_issued.get(ent.id, ZERO)
        drafted = ent_drafted.get(ent.id, ZERO)
        if ent.payment_term_id is not None:
            reasons.append(
                dict(
                    code="stale_payment_term",
                    message="이전 계약의 지급 단계입니다. 현재 계약에서 청구해 주세요.",
                    actor_side="freelancer",
                    target_id=ent.payment_term_id,
                )
            )
    remaining = max(limit - billed, ZERO) if not reasons else ZERO

    if remaining <= ZERO and not reasons:
        return dict(
            id=ent.id,
            seq=ent.seq,
            kind=ent.kind,
            label=ent.label,
            amount=ent.amount,
            due_date=ent.due_date,
            obligation_id=ent.obligation_id,
            payment_term_id=term_id or ent.payment_term_id,
            extra_quote_id=ent.extra_quote_id,
            change_proposal_id=ent.change_proposal_id,
            professional_record_id=ent.professional_record_id,
            conflict_status=ent.conflict_status,
            conflict_note=ent.conflict_note,
            external_conflict_amount=ent.external_conflict_amount,
            billed_amount=billed,
            drafted_amount=drafted,
            remaining_amount=ZERO,
            eligibility_status="exhausted",
            block_reasons=[],
            created_at=ent.created_at,
        )

    scope = db.get(ScopeVersion, ent.scope_version_id) if ent.scope_version_id else None
    if (
        project.contract_version_id is not None
        and scope is not None
        and scope.source_kind == "quote_acceptance"
        and scope.status == "superseded"
    ):
        remaining = ZERO
        reasons.append(
            dict(
                code="quote_replaced_by_contract",
                message=(
                    "계약서를 연결하면서 이전 견적의 청구 조건이 바뀌었어요. "
                    "새 계약의 지급 단계로 청구해 주세요."
                ),
                actor_side="freelancer",
                target_id=ent.id,
            )
        )

    # 1) External PO/PDF conflict blocks ONLY the conflicting entitlement
    if ent.conflict_status == "blocked_external_conflict":
        reasons.append(
            dict(
                code="external_conflict",
                message=(
                    f"외부 발주서/계약과 금액이 충돌합니다 "
                    f"(합의 {ent.amount:,}원 vs 외부 {ent.external_conflict_amount or 0:,}원). "
                    f"양측 확인 후 해결해 주세요."
                ),
                actor_side="both",
                target_id=ent.id,
            )
        )

    if ent.professional_record_id is not None:
        record = db.get(ProfessionalRecord, ent.professional_record_id)
        expected = ZERO
        if record is not None:
            within, over = projected_record_amounts(record)
            expected = over if ent.change_proposal_id is not None else within
        if not professional_record_is_confirmed(record) or ent.amount != expected:
            reasons.append(
                dict(
                    code="performance_not_verified",
                    message="최신 수행·실시 기록의 사실 확인이 완료되어야 청구할 수 있습니다.",
                    actor_side="client",
                    target_id=ent.professional_record_id,
                )
            )

    # Older PDF projections assigned an approval right even to unconditional payment stages.
    unconditional_contract_stage = (
        scope is not None
        and scope.source_kind == "contract_pdf"
        and term is not None
        and not payment_basis(term)
    )
    # 2) Kind-specific evidence checks
    if ent.kind == "deposit":
        # Deposit does NOT require delivery approval (B-T07)
        pass
    elif ent.kind == "milestone_approval" and not unconditional_contract_stage:
        if ent.obligation_id is not None:
            ob = db.get(ProjectObligation, ent.obligation_id)
            if ob is not None and ob.status != "approved":
                side = "client" if ob.status in ("submitted", "recheck_required") else "freelancer"
                status_label = OBLIGATION_STATUS_LABELS.get(ob.status, "확인 필요")
                reasons.append(
                    dict(
                        code="obligation_not_approved",
                        message=(
                            f"연결된 산출물 의무 '{ob.title}'의 고객 승인이 필요합니다 "
                            f"(현재: {status_label})."
                        ),
                        actor_side=side,
                        target_id=ob.id,
                    )
                )
    elif ent.kind == "extra_change":
        accepted = False
        if ent.change_proposal_id is not None:
            cp = db.get(ChangeProposal, ent.change_proposal_id)
            accepted = cp is not None and cp.status == "accepted"
        if not accepted and ent.extra_quote_id is not None:
            accepted = bool(
                db.scalar(
                    select(ClientExtraAcceptance.id).where(
                        ClientExtraAcceptance.quote_id == ent.extra_quote_id
                    )
                )
            )
        if not accepted:
            reasons.append(
                dict(
                    code="extra_change_unaccepted",
                    message="추가 범위·비용에 대한 고객 조건 합의(수락)가 완료되어야 청구할 수 있습니다.",
                    actor_side="client",
                    target_id=ent.change_proposal_id or ent.extra_quote_id,
                )
            )
    elif ent.kind == "overtime_verified":
        if ent.change_proposal_id is not None:
            cp = db.get(ChangeProposal, ent.change_proposal_id)
            if cp is None or cp.status != "accepted":
                reasons.append(
                    dict(
                        code="overtime_cap_unapproved",
                        message="사전 합의 상한을 초과한 연장 비용에 대해 고객 비용 동의가 필요합니다.",
                        actor_side="client",
                        target_id=ent.change_proposal_id,
                    )
                )

    status: str
    if reasons:
        status = "blocked"
    elif billed > ZERO:
        status = "partially_billed"
    else:
        status = "eligible"

    return dict(
        id=ent.id,
        seq=ent.seq,
        kind=ent.kind,
        label=ent.label,
        amount=ent.amount,
        due_date=ent.due_date,
        obligation_id=ent.obligation_id,
        payment_term_id=term_id or ent.payment_term_id,
        extra_quote_id=ent.extra_quote_id,
        change_proposal_id=ent.change_proposal_id,
        professional_record_id=ent.professional_record_id,
        conflict_status=ent.conflict_status,
        conflict_note=ent.conflict_note,
        external_conflict_amount=ent.external_conflict_amount,
        billed_amount=billed,
        drafted_amount=drafted,
        remaining_amount=remaining,
        eligibility_status=status,
        block_reasons=reasons,
        created_at=ent.created_at,
    )


def has_project_permission(
    db: Session,
    link: ClientProjectLink,
    user_id: UUID,
    perm: str,
) -> bool:
    """Check 4-permission split: comment / review / terms / finance with approver fallback."""
    wm = db.scalar(
        select(WorkspaceMember).where(
            WorkspaceMember.workspace_id == link.workspace_id,
            WorkspaceMember.user_id == user_id,
        )
    )
    if wm is None or wm.role == "viewer":
        return False
    grant = project_grant(db, link.id, user_id)
    if grant is None:
        return False
    is_approver = link.approver_id == user_id
    if perm == "comment":
        return True
    if perm == "review":
        return bool(grant.can_review or is_approver)
    if perm == "terms":
        return bool(grant.can_terms or is_approver)
    if perm == "finance":
        return bool(grant.can_finance)
    if perm == "manage":
        return can_manage_project(db, link, user_id)
    return False


def require_work_open(project: Project) -> None:
    if project.work_closed_at is not None:
        raise conflict("work_closed", "업무를 다시 연 뒤 작업이나 합의 범위를 추가할 수 있습니다.")


def checked_project_amount(amount: Decimal) -> Decimal:
    if not amount.is_finite() or amount < ZERO or amount >= Decimal("100000000000000"):
        raise AppError(422, "invalid_project_amount", "프로젝트 금액은 0원 이상이어야 합니다.")
    return amount


def require_unused_change_source(db: Session, project_id: UUID, kind: str, source_id: UUID) -> None:
    if db.scalar(
        select(ChangeProposal.id)
        .where(
            ChangeProposal.project_id == project_id,
            ChangeProposal.source_kind == kind,
            ChangeProposal.source_id == source_id,
            ChangeProposal.status.in_(("proposed", "accepted")),
        )
        .limit(1)
    ) or (kind == "revision_request" and db.scalar(
        select(ExtraQuote.id)
        .where(ExtraQuote.project_id == project_id, ExtraQuote.revision_request_id == source_id)
        .limit(1)
    )):
        raise conflict(
            "change_source_already_used", "이미 이 요청과 연결된 변경 제안이나 추가 견적이 있습니다."
        )


def apply_change_proposal_acceptance(
    db: Session,
    project: Project,
    proposal: ChangeProposal,
    decider: User,
    expected_base_scope_id: UUID | None = None,
) -> ScopeVersion:
    """R5: Atomically apply an accepted ChangeProposal once to scope, project, and entitlement."""
    # Idempotent retry if already accepted and applied
    if proposal.status == "accepted" and proposal.applied_scope_version_id is not None:
        applied = db.get(ScopeVersion, proposal.applied_scope_version_id)
        if applied is not None:
            return applied
    if proposal.status != "proposed":
        raise conflict("change_already_decided", "이미 처리된 변경 제안입니다.")

    professional_record = None
    if proposal.source_kind in ("interpreter_overtime", "advisory_overage") and proposal.source_id:
        professional_record = db.get(ProfessionalRecord, proposal.source_id)
        if (
            professional_record is None or professional_record.project_id != project.id
            or not professional_record_is_confirmed(professional_record)
            or projected_record_amounts(professional_record)[1] != proposal.amount_delta
        ):
            raise conflict("performance_not_verified", "최신 수행 기록을 먼저 확인해 주세요.")

    cur_scope = active_scope(db, project.id, lock=True)
    if cur_scope is None:
        cur_scope = ensure_baseline_scope(db, project, decider.id)

    require_work_open(project)
    if proposal.amount_delta:
        require_billing_open(project)
    check_base = proposal.base_scope_version_id
    if cur_scope.id != check_base or (
        expected_base_scope_id is not None and expected_base_scope_id != check_base
    ):
        raise conflict(
            "scope_version_conflict",
            "이전 합의 범위가 이미 변경되었습니다. 최신 범위를 기준으로 다시 비교해 주세요.",
            {"active_scope_version_id": cur_scope.id, "proposal_base_scope_version_id": check_base},
        )

    cur_scope.status = "superseded"
    new_total = checked_project_amount(cur_scope.total_amount + proposal.amount_delta)
    new_due = (
        cur_scope.due_date + timedelta(days=proposal.due_date_delta_days)
        if cur_scope.due_date is not None and proposal.due_date_delta_days != 0
        else cur_scope.due_date
    )

    new_scope = ScopeVersion(
        project_id=project.id,
        seq=_next_seq(db, ScopeVersion, project.id),
        source_kind="change_proposal",
        source_id=proposal.id,
        status="active",
        total_amount=new_total,
        included_revisions=cur_scope.included_revisions,
        due_date=new_due,
        client_due_date=cur_scope.client_due_date,
        scope_summary=(
            cur_scope.scope_summary
            if proposal.source_kind == "advisory_overage"
            else proposal.after_scope or cur_scope.scope_summary
        ),
        exclusions=cur_scope.exclusions,
        payment_summary=cur_scope.payment_summary,
        rate_plan=dict(cur_scope.rate_plan or {}),
        accepted_by=decider.id,
        accepted_at=now_utc(),
    )
    db.add(new_scope)
    db.flush()

    project.contract_amount = new_total
    if new_due is not None:
        project.due_date = new_due

    # Create or link ExtraQuote + ClientExtraAcceptance + BillingEntitlement for positive amount_delta
    if proposal.amount_delta > ZERO:
        eq = db.get(ExtraQuote, proposal.extra_quote_id) if proposal.extra_quote_id else None
        if eq is None:
            eq = ExtraQuote(
                owner_id=project.owner_id,
                project_id=project.id,
                title=proposal.title[:120],
                description=proposal.after_scope[:500] or proposal.reason[:500] or None,
                amount=to_won(proposal.amount_delta),
            )
            db.add(eq)
            db.flush()
            proposal.extra_quote_id = eq.id

        existing_acc = db.scalar(
            select(ClientExtraAcceptance.id).where(ClientExtraAcceptance.quote_id == eq.id)
        )
        if existing_acc is None:
            db.add(
                ClientExtraAcceptance(
                    quote_id=eq.id,
                    actor_id=decider.id,
                    payload={
                        "title": eq.title,
                        "amount": str(eq.amount),
                        "change_proposal_id": str(proposal.id),
                        "scope_version_seq": new_scope.seq,
                    },
                )
            )

        existing_ent = db.scalar(
            select(BillingEntitlement).where(BillingEntitlement.change_proposal_id == proposal.id)
        )
        if existing_ent is None:
            db.add(
                BillingEntitlement(
                    project_id=project.id,
                    scope_version_id=new_scope.id,
                    extra_quote_id=eq.id,
                    change_proposal_id=proposal.id,
                    professional_record_id=professional_record.id if professional_record else None,
                    seq=_next_seq(db, BillingEntitlement, project.id),
                    kind="extra_change",
                    label=f"변경 합의 #{proposal.seq}: {proposal.title[:60]}",
                    amount=to_won(proposal.amount_delta),
                    due_date=new_due,
                )
            )

        else:
            existing_ent.extra_quote_id = eq.id

    # Create a scoped task when change is not purely overtime cost adjustment
    if proposal.source_kind != "interpreter_overtime":
        ob = ProjectObligation(
            project_id=project.id,
            scope_version_id=new_scope.id,
            seq=_next_seq(db, ProjectObligation, project.id),
            kind="deliverable",
            title=f"[변경 #{proposal.seq}] {proposal.title[:160]}",
            acceptance_criteria=proposal.after_scope[:500],
            due_date=new_due,
            status="pending",
        )
        db.add(ob)
        db.flush()
        db.add(
            Task(
                project_id=project.id,
                obligation_id=ob.id,
                title=f"[변경 #{proposal.seq}] {proposal.title[:160]}",
                label="변경 합의",
                due_date=new_due,
                client_visible=proposal.source_kind != "advisory_overage",
                source="contract",
                source_note=proposal.reason[:200] or None,
            )
        )

    proposal.status = "accepted"
    proposal.decided_by = decider.id
    proposal.decided_at = now_utc()
    proposal.applied_scope_version_id = new_scope.id
    proposal.applied_at = now_utc()
    db.flush()
    return new_scope


def compute_parallel_states(
    db: Session,
    project: Project,
    obligations: list[ProjectObligation],
    entitlement_rows: list[dict[str, Any]],
    proposals: list[ChangeProposal],
) -> dict[str, Any]:
    """R11: Compute parallel derived states, money pipeline summary, and split Work/Settlement closure."""
    inv_rows = list(
        db.execute(
            text(
                "SELECT status, total, paid_amount, balance FROM v_invoice_balances "
                "WHERE project_id = :pid AND status = 'issued'"
            ),
            {"pid": project.id},
        ).mappings()
    )
    paid_total = sum((Decimal(r["paid_amount"] or 0) for r in inv_rows), ZERO)
    receivable_total = sum((Decimal(r["balance"] or 0) for r in inv_rows), ZERO)
    issued_total = sum((Decimal(r["total"] or 0) for r in inv_rows), ZERO)

    eligible_total = sum(
        (
            Decimal(e["remaining_amount"])
            for e in entitlement_rows
            if e["eligibility_status"] in ("eligible", "partially_billed")
        ),
        ZERO,
    )
    blocked_total = sum(
        (Decimal(e["remaining_amount"]) for e in entitlement_rows if e["eligibility_status"] == "blocked"),
        ZERO,
    )
    contract_total = max(project.contract_amount or ZERO, issued_total + eligible_total + blocked_total)

    today_date = today()
    materials_missing = any(
        o.kind == "material" and o.status in ("requested", "submitted", "needs_more") for o in obligations
    )
    awaiting_review = any(
        o.kind in ("deliverable", "handover", "session") and o.status in ("submitted", "recheck_required")
        for o in obligations
    )
    overdue_review = False
    deliveries = list(
        db.scalars(select(ClientDelivery).where(ClientDelivery.project_id == project.id))
    )
    for d in deliveries:
        latest_v = db.scalar(
            select(ClientDeliveryVersion)
            .where(ClientDeliveryVersion.delivery_id == d.id)
            .order_by(ClientDeliveryVersion.seq.desc())
            .limit(1)
        )
        if latest_v is None:
            continue
        events = list(
            db.scalars(select(ClientReviewEvent).where(ClientReviewEvent.version_id == latest_v.id))
        )
        decided = any(e.kind in ("approved", "changes") for e in events)
        if not decided:
            awaiting_review = True
            if latest_v.due_date is not None and latest_v.due_date < today_date:
                overdue_review = True

    pending_changes = any(p.status == "proposed" for p in proposals)
    external_conflict = any(e["conflict_status"] == "blocked_external_conflict" for e in entitlement_rows)
    unbilled = eligible_total > ZERO or blocked_total > ZERO
    receivable_outstanding = receivable_total > ZERO
    has_drafts = db.scalar(
        select(Invoice.id).where(Invoice.project_id == project.id, Invoice.status == "draft").limit(1)
    ) is not None
    can_close_settlement = not (receivable_outstanding or unbilled or has_drafts)

    # Lifecycle status (non-linear)
    if project.closure_reason == "cancelled":
        lifecycle = "terminated"
    elif project.closure_reason == "disputed":
        lifecycle = "suspended"
    elif project.work_closed_at is not None and (
        project.settlement_closed_at is not None or can_close_settlement
    ):
        lifecycle = "closed"
    elif project.work_closed_at is not None:
        lifecycle = "work_closed"
    elif materials_missing and not any(
        o.kind == "deliverable" and o.status in ("submitted", "approved") for o in obligations
    ):
        lifecycle = "preparing"
    else:
        lifecycle = "active"

    open_obligations = [
        o for o in obligations if o.kind in ("deliverable", "handover") and o.status != "approved"
    ]
    open_sessions = [o for o in obligations if o.kind == "session" and o.status != "verified"]
    blockers: list[str] = []
    if open_obligations:
        blockers.append(f"미승인 산출물·인수 의무 {len(open_obligations)}건")
    if open_sessions:
        blockers.append(f"미확인 수행 회차 {len(open_sessions)}건")
    if pending_changes:
        blockers.append("미결정 변경 제안 있음")
    if external_conflict:
        blockers.append("외부 계약/발주서 충돌 미해결")

    return dict(
        lifecycle=lifecycle,
        work_closed_at=project.work_closed_at,
        settlement_closed_at=project.settlement_closed_at,
        closure_reason=project.closure_reason,
        closure_note=project.closure_note,
        derived_flags=dict(
            materials_missing=materials_missing,
            awaiting_review=awaiting_review,
            overdue_review=overdue_review,
            pending_changes=pending_changes,
            external_conflict=external_conflict,
            unbilled=unbilled,
            receivable_outstanding=receivable_outstanding,
        ),
        money_summary=dict(
            contract_total=str(contract_total),
            paid_total=str(paid_total),
            receivable_total=str(receivable_total),
            eligible_to_bill_total=str(eligible_total),
            blocked_total=str(blocked_total),
        ),
        closure_readiness=dict(
            can_close_work=len(blockers) == 0,
            can_close_settlement=can_close_settlement,
            open_obligations_count=len(open_obligations) + len(open_sessions),
            pending_changes_count=sum(1 for p in proposals if p.status == "proposed"),
            unbilled_amount=str(eligible_total + blocked_total),
            receivable_amount=str(receivable_total),
            blockers=blockers,
        ),
    )


def engine_summary_out(db: Session, project: Project, viewer: User) -> dict[str, Any]:
    """Build complete real-time transaction engine view for both freelancer and authorized client."""
    is_owner = project.owner_id == viewer.id
    link = db.scalar(select(ClientProjectLink).where(ClientProjectLink.project_id == project.id))
    can_manage = (not is_owner) and (
        link is not None and has_project_permission(db, link, viewer.id, "manage")
    )
    can_finance = is_owner or (link is not None and has_project_permission(db, link, viewer.id, "finance"))
    can_review = (not is_owner) and (
        link is not None and has_project_permission(db, link, viewer.id, "review")
    )
    can_terms = (not is_owner) and (
        link is not None and has_project_permission(db, link, viewer.id, "terms")
    )

    scopes = list(
        db.scalars(
            select(ScopeVersion)
            .where(ScopeVersion.project_id == project.id)
            .order_by(ScopeVersion.seq.desc())
        )
    )
    obligations = list(
        db.scalars(
            select(ProjectObligation)
            .where(ProjectObligation.project_id == project.id)
            .order_by(ProjectObligation.seq)
        )
    )
    proposals = list(
        db.scalars(
            select(ChangeProposal)
            .where(ChangeProposal.project_id == project.id)
            .order_by(ChangeProposal.seq.desc())
        )
    )
    private_advisory_ids = {
        p.id for p in proposals if not can_finance and p.source_kind == "advisory_overage"
    }
    private_advisory_summaries = sorted(
        {
            fragment for p in proposals if p.id in private_advisory_ids
            for fragment in (p.after_scope, p.title, p.reason) if fragment
        },
        key=len,
        reverse=True,
    )

    def public_scope(value: str) -> str:
        for private in private_advisory_summaries:
            value = value.replace(private, "")
        return value.strip()
    private_advisory_scopes = {
        p.applied_scope_version_id
        for p in proposals
        if p.id in private_advisory_ids and p.applied_scope_version_id is not None
    }
    obligations = [o for o in obligations if o.scope_version_id not in private_advisory_scopes]
    proposals = [p for p in proposals if p.id not in private_advisory_ids]
    entitlements = list(
        db.scalars(
            select(BillingEntitlement)
            .where(BillingEntitlement.project_id == project.id)
            .order_by(BillingEntitlement.seq)
        )
    )
    ent_ids = [e.id for e in entitlements]
    ent_issued = allocated_by_entitlement(db, ent_ids, ("issued",))
    ent_drafted = allocated_by_entitlement(db, ent_ids, ("draft",))
    entitlement_rows = [
        compute_entitlement_eligibility(db, project, e, ent_issued=ent_issued, ent_drafted=ent_drafted)
        for e in entitlements
    ]
    states = compute_parallel_states(db, project, obligations, entitlement_rows, proposals)
    if not can_finance:
        states["money_summary"] = None
        states["closure_readiness"].update(unbilled_amount=None, receivable_amount=None)

    # 4-permission matrix
    members_out: list[dict[str, Any]] = []
    if link is not None:
        grants = list(
            db.scalars(select(ClientProjectMember).where(ClientProjectMember.link_id == link.id))
        )
        for g in grants:
            u = db.get(User, g.user_id)
            wm = db.scalar(
                select(WorkspaceMember).where(
                    WorkspaceMember.workspace_id == link.workspace_id,
                    WorkspaceMember.user_id == g.user_id,
                )
            )
            if u is None or wm is None:
                continue
            members_out.append(
                dict(
                    user_id=u.id,
                    name=u.name,
                    email=u.email,
                    workspace_role=wm.role,
                    approver=link.approver_id == u.id,
                    can_comment=wm.role != "viewer",
                    can_review=bool(g.can_review or link.approver_id == u.id) and wm.role != "viewer",
                    can_terms=bool(g.can_terms or link.approver_id == u.id) and wm.role != "viewer",
                    can_finance=bool(g.can_finance),
                )
            )

    advisory_ledger: dict[str, Any] | None = None
    if can_finance and project.job_type == "consulting":
        rp = scopes[0].rate_plan if scopes else {}
        allowance_sessions = int(rp.get("included_sessions") or 0)
        allowance_minutes = int(rp.get("included_minutes") or 0)
        adv_recs = list(
            db.scalars(
                select(ProfessionalRecord).where(
                    ProfessionalRecord.project_id == project.id,
                    ProfessionalRecord.kind == "advisory",
                    ProfessionalRecord.state.in_(("verified", "accepted", "recorded", "submitted")),
                )
            )
        )
        used_sessions = 0
        used_minutes = 0
        overage_sessions = 0
        for rec in adv_recs:
            p = rec.payload or {}
            try:
                sess = max(int(p.get("sessions") or 1), 1)
            except (TypeError, ValueError):
                sess = 1
            try:
                mins = int(p.get("minutes") or p.get("duration_minutes") or 0)
            except (TypeError, ValueError):
                mins = 0
            etype = p.get("entry_type")
            if etype == "allowance":
                allowance_sessions += sess
                allowance_minutes += mins
            elif etype == "extra" or p.get("included") is False:
                overage_sessions += sess
                used_minutes += mins
            else:
                used_sessions += sess
                used_minutes += mins
        advisory_ledger = dict(
            allowance_sessions=allowance_sessions,
            used_sessions=used_sessions,
            remaining_sessions=max(allowance_sessions - used_sessions, 0),
            overage_sessions=overage_sessions,
            allowance_minutes=allowance_minutes,
            used_minutes=used_minutes,
            remaining_minutes=max(allowance_minutes - used_minutes, 0),
        )

    return dict(
        project_id=project.id,
        project_name=project.name,
        job_type=project.job_type,
        specialty=project.specialty,
        advisory_ledger=advisory_ledger,
        viewer_permissions=dict(
            is_owner=is_owner,
            can_manage=can_manage,
            can_review=can_review,
            can_terms=can_terms,
            can_finance=can_finance,
        ),
        active_scope_version_id=scopes[0].id if scopes else None,
        scope_versions=[
            dict(
                id=s.id,
                seq=s.seq,
                source_kind=s.source_kind,
                source_id=s.source_id if s.source_id not in private_advisory_ids else None,
                status=s.status,
                total_amount=str(s.total_amount) if can_finance else None,
                included_revisions=s.included_revisions,
                due_date=s.due_date,
                client_due_date=s.client_due_date,
                scope_summary=public_scope(s.scope_summary),
                exclusions=s.exclusions,
                payment_summary=s.payment_summary if can_finance else "",
                rate_plan=s.rate_plan if can_finance else {},
                external_source_ref=s.external_source_ref,
                accepted_by=s.accepted_by,
                accepted_at=s.accepted_at,
                created_at=s.created_at,
            )
            for s in scopes
        ],
        obligations=[
            dict(
                id=o.id,
                seq=o.seq,
                kind=o.kind,
                title=o.title,
                acceptance_criteria=o.acceptance_criteria,
                due_date=o.due_date,
                status=o.status,
                material_note=o.material_note,
                submitted_at=o.submitted_at,
                decided_at=o.decided_at,
                approved_delivery_version_id=o.approved_delivery_version_id,
            )
            for o in obligations
        ],
        change_proposals=[
            dict(
                id=p.id,
                seq=p.seq,
                base_scope_version_id=p.base_scope_version_id,
                title=p.title,
                reason=p.reason if can_finance or p.source_kind != "photo_overage" else "",
                before_scope=public_scope(p.before_scope),
                after_scope=public_scope(p.after_scope),
                amount_delta=str(p.amount_delta) if can_finance else None,
                has_amount_change=bool(p.amount_delta and Decimal(p.amount_delta) != 0),
                due_date_delta_days=p.due_date_delta_days,
                counts_as_revision=p.counts_as_revision,
                work_started_before_agreement=p.work_started_before_agreement,
                source_kind=p.source_kind,
                source_id=p.source_id,
                extra_quote_id=p.extra_quote_id,
                status=p.status,
                proposed_by=p.proposed_by,
                decided_by=p.decided_by,
                decided_at=p.decided_at,
                applied_scope_version_id=p.applied_scope_version_id,
                applied_at=p.applied_at,
                created_at=p.created_at,
            )
            for p in proposals
        ],
        entitlements=[
            {
                **row,
                "amount": str(row["amount"]),
                "billed_amount": str(row["billed_amount"]),
                "drafted_amount": str(row["drafted_amount"]),
                "remaining_amount": str(row["remaining_amount"]),
                "external_conflict_amount": (
                    str(row["external_conflict_amount"])
                    if row["external_conflict_amount"] is not None
                    else None
                ),
            }
            for row in entitlement_rows
        ]
        if can_finance
        else [],
        states=states,
        members=members_out,
    )


def sync_obligation_on_delivery_submit(
    db: Session,
    delivery: ClientDelivery,
) -> None:
    """R7: Submitting a new delivery version preserves past approvals & flags unbilled obligation."""
    if delivery.obligation_id is None:
        return
    ob = db.get(ProjectObligation, delivery.obligation_id)
    if ob is None:
        return
    if ob.status == "approved":
        ob.status = "recheck_required"
    else:
        ob.status = "submitted"
    ob.submitted_at = now_utc()


def sync_obligation_on_review_decision(
    db: Session,
    delivery: ClientDelivery,
    version: ClientDeliveryVersion,
    kind: str,
    decider_id: UUID,
) -> None:
    """R6: Sync obligation state when a reviewer approves or requests changes on a delivery version."""
    if delivery.obligation_id is None:
        return
    ob = db.get(ProjectObligation, delivery.obligation_id)
    if ob is None:
        return
    if kind == "approved":
        ob.status = "approved"
        ob.approved_delivery_version_id = version.id
        ob.decided_by = decider_id
        ob.decided_at = now_utc()
    elif kind == "changes":
        ob.status = "changes_requested"
        ob.decided_by = decider_id
        ob.decided_at = now_utc()


def validate_entitlement_for_invoice(
    db: Session,
    project: Project,
    entitlement_id: UUID,
    requested_amount: Decimal,
    *,
    lock: bool = False,
    check_requirements: bool = True,
) -> BillingEntitlement:
    """R9/R10: Verify entitlement belongs to project, is eligible, and won't be over-billed."""
    stmt = select(BillingEntitlement).where(
        BillingEntitlement.id == entitlement_id,
        BillingEntitlement.project_id == project.id,
    )
    if lock:
        stmt = stmt.with_for_update()
    ent = db.scalar(stmt)
    if ent is None:
        raise AppError(422, "invalid_entitlement", "the billing entitlement does not belong to this project")
    check = compute_entitlement_eligibility(db, project, ent)
    if check["eligibility_status"] == "blocked" and (
        check_requirements or any(r["code"] == "quote_replaced_by_contract" for r in check["block_reasons"])
    ):
        raise conflict(
            "entitlement_blocked",
            check["block_reasons"][0]["message"]
            if check["block_reasons"]
            else "청구 요건이 충족되지 않아 발행할 수 없습니다.",
            {"entitlement_id": ent.id, "block_reasons": check["block_reasons"]},
        )
    if check["eligibility_status"] == "exhausted" or requested_amount > Decimal(check["remaining_amount"]):
        raise conflict(
            "over_billed",
            "this would bill a billing entitlement beyond its remaining amount",
            {
                "entitlement": ent.label,
                "limit": str(ent.amount),
                "already_billed": str(check["billed_amount"]),
                "requested": str(requested_amount),
            },
        )
    return ent
