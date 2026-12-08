"""Stage 1 Core Transaction Engine routes (/api/v1/projects/{pid}/engine/...)."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.audit import record_audit
from app.core.clock import now_utc, today
from app.core.errors import AppError, conflict, not_found
from app.db.models import (
    BillingAllocation,
    BillingEntitlement,
    ChangeProposal,
    ClientDelivery,
    ClientDeliveryVersion,
    ClientProjectLink,
    ClientProjectMember,
    ClientReviewEvent,
    Invoice,
    InvoiceItem,
    PhotoSelection,
    Project,
    ProjectObligation,
    RevisionRequest,
    Task,
    User,
)
from app.db.session import get_db
from app.schemas.deal_engine import (
    ChangeDecisionIn,
    ChangeProposalIn,
    CloseSettlementIn,
    CloseWorkIn,
    ConflictResolveIn,
    DraftEntitlementInvoiceIn,
    EngineSummaryOut,
    ExternalConflictIn,
    MaterialConfirmIn,
    MaterialSubmitIn,
    MemberPermissionsIn,
    ObligationCreateIn,
    PhotoOverageIn,
    ReviewClassifyIn,
    RevisionChangeIn,
    ScopeRatePlanIn,
)
from app.services.client_service import lock_project_access, project_access, require_manager
from app.services.deal_engine import (
    active_scope,
    apply_change_proposal_acceptance,
    checked_project_amount,
    compute_entitlement_eligibility,
    compute_parallel_states,
    engine_summary_out,
    ensure_baseline_scope,
    has_project_permission,
    require_unused_change_source,
    require_work_open,
)
from app.services.invoices import (
    build_detail,
    checked_invoice_amount,
    current_successor,
    invoice_total,
    lock_project_billing,
    require_billing_open,
    to_won,
)

router = APIRouter(prefix="/projects", tags=["deal-engine"])
Db = Session


def _next_seq(db: Db, model: type[Any], project_id: UUID) -> int:
    last = db.scalar(select(func.max(model.seq)).where(model.project_id == project_id))
    return int(last or 0) + 1


def _require_material_or_change_access(db: Db, link: ClientProjectLink | None, user_id: UUID) -> None:
    if link is None or not (
        has_project_permission(db, link, user_id, "manage")
        or has_project_permission(db, link, user_id, "terms")
    ):
        raise AppError(403, "terms_permission_required", "자료 제출이나 변경 제안 권한이 필요합니다.")


def _change_amount(amount: Decimal) -> Decimal:
    if amount != amount.to_integral_value():
        raise AppError(422, "fractional_won", "변경 금액은 원 단위로 입력해 주세요.")
    return amount


@router.get("/{pid}/engine", response_model=EngineSummaryOut)
def read_engine(
    pid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, Any]:
    p, _, _ = project_access(db, pid, user.id)
    return engine_summary_out(db, p, user)


@router.put("/{pid}/engine/rate-plan")
def update_rate_plan(
    pid: UUID,
    body: ScopeRatePlanIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    p, _, _ = project_access(db, pid, user.id, write=True)
    if p.owner_id != user.id:
        raise not_found("project")
    sv = ensure_baseline_scope(db, p, user.id)
    merged = dict(sv.rate_plan or {})
    merged.update(body.rate_plan)
    sv.rate_plan = merged
    db.commit()
    return engine_summary_out(db, p, user)


@router.post("/{pid}/engine/obligations", status_code=201)
def create_obligation(
    pid: UUID,
    body: ObligationCreateIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    db.scalar(select(Project.id).where(Project.id == pid).with_for_update())
    p, _, _ = project_access(db, pid, user.id, write=True)
    if p.owner_id != user.id:
        raise not_found("project")
    require_work_open(p)
    if body.create_entitlement_amount is not None:
        require_billing_open(p)
    sv = ensure_baseline_scope(db, p, user.id)
    ob = ProjectObligation(
        project_id=p.id,
        scope_version_id=sv.id,
        seq=_next_seq(db, ProjectObligation, p.id),
        kind=body.kind,
        title=body.title,
        acceptance_criteria=body.acceptance_criteria,
        due_date=body.due_date,
        status="requested" if body.kind == "material" else "pending",
    )
    db.add(ob)
    db.flush()
    if body.kind in ("deliverable", "material", "handover"):
        task_label = (
            "고객 자료"
            if body.kind == "material"
            else ("인수인계" if body.kind == "handover" else None)
        )
        db.add(
            Task(
                project_id=p.id,
                obligation_id=ob.id,
                title=body.title,
                label=task_label,
                due_date=body.due_date,
                client_visible=True,
                source="manual",
            )
        )
    if body.create_entitlement_amount is not None and body.create_entitlement_amount > 0:
        db.add(
            BillingEntitlement(
                project_id=p.id,
                scope_version_id=sv.id,
                obligation_id=ob.id,
                seq=_next_seq(db, BillingEntitlement, p.id),
                kind=body.entitlement_kind,
                label=body.title[:80],
                amount=to_won(body.create_entitlement_amount),
                due_date=body.due_date,
            )
        )
    db.commit()
    return engine_summary_out(db, p, user)


@router.post("/{pid}/engine/obligations/{oid}/submit-material")
def submit_material(
    pid: UUID,
    oid: UUID,
    body: MaterialSubmitIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """R2: Client submits requested material; does NOT mark sufficiency automatically."""
    p, link, _ = lock_project_access(db, pid, user.id)
    if p.owner_id == user.id:
        raise AppError(403, "client_only", "고객 참여자가 자료를 제출하는 단계입니다.")
    _require_material_or_change_access(db, link, user.id)
    ob = db.scalar(
        select(ProjectObligation)
        .where(ProjectObligation.id == oid, ProjectObligation.project_id == p.id)
        .with_for_update()
    )
    if ob is None or ob.kind != "material":
        raise not_found("obligation")
    ob.status = "submitted"
    ob.material_note = body.note
    ob.submitted_by = user.id
    ob.submitted_at = now_utc()
    db.commit()
    return engine_summary_out(db, p, user)


@router.post("/{pid}/engine/obligations/{oid}/confirm-material")
def confirm_material(
    pid: UUID,
    oid: UUID,
    body: MaterialConfirmIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """R2: Freelancer explicitly judges submitted material as sufficient or needs_more."""
    p, _, _ = project_access(db, pid, user.id, write=True)
    if p.owner_id != user.id:
        raise not_found("project")
    ob = db.scalar(
        select(ProjectObligation)
        .where(ProjectObligation.id == oid, ProjectObligation.project_id == p.id)
        .with_for_update()
    )
    if ob is None or ob.kind != "material":
        raise not_found("obligation")
    decision_prefix = "판정: "
    decision_separator = f" | {decision_prefix}"
    client_note = ob.material_note
    if ob.status in ("sufficient", "needs_more"):
        client_note = (
            "" if client_note.startswith(decision_prefix) else client_note.partition(decision_separator)[0]
        )
    ob.material_note = client_note
    if body.note:
        ob.material_note = (
            f"{client_note}{decision_separator}{body.note}"
            if client_note
            else f"{decision_prefix}{body.note}"
        )
    ob.status = body.decision
    ob.decided_by = user.id
    ob.decided_at = now_utc()
    db.commit()
    return engine_summary_out(db, p, user)


@router.post("/{pid}/engine/external-conflicts", status_code=201)
def record_external_conflict(
    pid: UUID,
    body: ExternalConflictIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """A2: Record external PO/PDF mismatch blocking ONLY the conflicting entitlement."""
    db.scalar(select(Project.id).where(Project.id == pid).with_for_update())
    p, link, _ = project_access(db, pid, user.id, write=True)
    is_owner = p.owner_id == user.id
    if not is_owner and (link is None or not has_project_permission(db, link, user.id, "terms")):
        raise AppError(403, "terms_permission_required", "조건·비용 합의 권한이 필요합니다.")
    if not is_owner and (link is None or not has_project_permission(db, link, user.id, "finance")):
        raise AppError(403, "finance_permission_required", "비용 합의 권한이 필요합니다.")
    require_billing_open(p)
    ent = db.scalar(
        select(BillingEntitlement)
        .where(BillingEntitlement.id == body.entitlement_id, BillingEntitlement.project_id == p.id)
        .with_for_update()
    )
    if ent is None:
        raise not_found("entitlement")
    sv = ensure_baseline_scope(db, p, user.id)
    sv.external_source_ref = body.external_source_ref
    ent.conflict_status = "blocked_external_conflict"
    ent.external_conflict_amount = to_won(body.external_amount)
    ent.conflict_note = body.note or f"{body.external_source_ref} 금액 불일치"
    record_audit(
        db,
        actor_id=user.id,
        action="external_conflict_recorded",
        target_type="billing_entitlement",
        target_id=ent.id,
        external_source_ref=body.external_source_ref,
        current_amount=str(ent.amount),
        external_amount=str(ent.external_conflict_amount),
    )
    db.commit()
    return engine_summary_out(db, p, user)


@router.post("/{pid}/engine/entitlements/{eid}/resolve-conflict")
def resolve_external_conflict(
    pid: UUID,
    eid: UUID,
    body: ConflictResolveIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """A2: Resolve an external PO conflict by keeping current amount or adopting external amount."""
    db.scalar(select(Project.id).where(Project.id == pid).with_for_update())
    p, link, _ = project_access(db, pid, user.id, write=True)
    is_owner = p.owner_id == user.id
    if not is_owner and (link is None or not has_project_permission(db, link, user.id, "terms")):
        raise AppError(403, "terms_permission_required", "조건·비용 합의 권한이 필요합니다.")
    if not is_owner and (link is None or not has_project_permission(db, link, user.id, "finance")):
        raise AppError(403, "finance_permission_required", "비용 합의 권한이 필요합니다.")
    require_billing_open(p)
    ent = db.scalar(
        select(BillingEntitlement)
        .where(BillingEntitlement.id == eid, BillingEntitlement.project_id == p.id)
        .with_for_update()
    )
    if ent is None:
        raise not_found("entitlement")
    if ent.conflict_status != "blocked_external_conflict":
        return engine_summary_out(db, p, user)
    if body.resolution == "adopt_external" and ent.external_conflict_amount is not None:
        delta = ent.external_conflict_amount - ent.amount
        ent.amount = ent.external_conflict_amount
        p.contract_amount = checked_project_amount(p.contract_amount + delta)
        sv = active_scope(db, p.id, lock=True)
        if sv is not None:
            sv.total_amount = checked_project_amount(sv.total_amount + delta)
    ent.conflict_status = "resolved"
    if body.note:
        ent.conflict_note = body.note
    record_audit(
        db,
        actor_id=user.id,
        action="external_conflict_resolved",
        target_type="billing_entitlement",
        target_id=ent.id,
        resolution=body.resolution,
        amount=str(ent.amount),
    )
    db.commit()
    return engine_summary_out(db, p, user)


@router.post("/{pid}/engine/change-proposals", status_code=201)
def create_change_proposal(
    pid: UUID,
    body: ChangeProposalIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """R5: Create a unified Change Order anchored to the current active ScopeVersion."""
    p, link, _ = lock_project_access(db, pid, user.id)
    if p.owner_id != user.id:
        _require_material_or_change_access(db, link, user.id)
    require_work_open(p)
    if body.amount_delta or body.source_kind == "advisory_overage":
        if p.owner_id != user.id and (
            link is None or not has_project_permission(db, link, user.id, "finance")
        ):
            raise AppError(403, "finance_permission_required", "비용 합의 권한이 필요합니다.")
        require_billing_open(p)
    if body.source_id is not None and body.source_kind in ("revision_request", "photo_overage"):
        source: RevisionRequest | PhotoSelection | None = (
            db.get(RevisionRequest, body.source_id) if body.source_kind == "revision_request"
            else db.get(PhotoSelection, body.source_id)
        )
        if source is None or source.project_id != p.id:
            raise not_found("change source")
        require_unused_change_source(db, p.id, body.source_kind, body.source_id)
    sv = ensure_baseline_scope(db, p, user.id)
    checked_project_amount(sv.total_amount + _change_amount(body.amount_delta))
    base_id = body.base_scope_version_id or sv.id
    if base_id != sv.id:
        raise conflict(
            "scope_version_conflict",
            "현재 활성 합의 버전과 다릅니다. 최신 조건을 기준으로 다시 제안해 주세요.",
            {"active_scope_version_id": sv.id},
        )
    cp = ChangeProposal(
        project_id=p.id,
        seq=_next_seq(db, ChangeProposal, p.id),
        base_scope_version_id=sv.id,
        title=body.title,
        reason=body.reason,
        before_scope=body.before_scope or sv.scope_summary,
        after_scope=body.after_scope,
        amount_delta=_change_amount(body.amount_delta),
        due_date_delta_days=body.due_date_delta_days,
        counts_as_revision=body.counts_as_revision,
        work_started_before_agreement=body.work_started_before_agreement,
        source_kind=body.source_kind,
        source_id=body.source_id,
        status="proposed",
        proposed_by=user.id,
    )
    db.add(cp)
    db.commit()
    return engine_summary_out(db, p, user)


@router.post("/{pid}/engine/change-proposals/{cpid}/decide")
def decide_change_proposal(
    pid: UUID,
    cpid: UUID,
    body: ChangeDecisionIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """R5: Decide on a ChangeProposal. Acceptance requires client `terms` permission (never self-accept)."""
    p, link, _ = lock_project_access(db, pid, user.id)
    cp = db.scalar(
        select(ChangeProposal)
        .where(ChangeProposal.id == cpid, ChangeProposal.project_id == p.id)
        .with_for_update()
    )
    if cp is None or (
        cp.source_kind == "advisory_overage"
        and p.owner_id != user.id
        and (link is None or not has_project_permission(db, link, user.id, "finance"))
    ):
        raise not_found("change_proposal")

    if body.decision == "withdrawn":
        if cp.proposed_by != user.id and p.owner_id != user.id:
            raise AppError(403, "withdraw_forbidden", "제안자만 변경 제안을 철회할 수 있습니다.")
        if cp.status != "proposed":
            raise conflict("change_already_decided", "이미 처리된 변경 제안입니다.")
        cp.status = "withdrawn"
        cp.decided_by = user.id
        cp.decided_at = now_utc()
        db.commit()
        return engine_summary_out(db, p, user)

    if link is not None and body.decision == "accepted" and cp.proposed_by == user.id:
        raise AppError(403, "self_approval", "본인이 제안한 변경은 직접 수락할 수 없습니다.")

    # Accepted / Rejected require client terms authority (or owner on standalone non-linked project)
    if link is not None:
        if p.owner_id == user.id:
            raise AppError(
                403,
                "client_terms_required",
                "프리랜서는 고객의 비용·조건 합의를 대신 수락할 수 없습니다.",
            )
        if not has_project_permission(db, link, user.id, "terms"):
            raise AppError(
                403,
                "terms_permission_required",
                "조건·비용 합의 권한(terms)이 있는 담당자만 결정할 수 있습니다.",
            )
    elif p.owner_id != user.id:
        raise not_found("project")

    if cp.amount_delta and p.owner_id != user.id and (
        link is None or not has_project_permission(db, link, user.id, "finance")
    ):
        raise AppError(403, "finance_permission_required", "비용 합의 권한이 필요합니다.")

    if body.decision == "rejected":
        if cp.status != "proposed":
            raise conflict("change_already_decided", "이미 처리된 변경 제안입니다.")
        cp.status = "rejected"
        cp.decided_by = user.id
        cp.decided_at = now_utc()
        db.commit()
        return engine_summary_out(db, p, user)

    apply_change_proposal_acceptance(
        db,
        p,
        cp,
        user,
        expected_base_scope_id=body.base_scope_version_id,
    )
    record_audit(
        db,
        actor_id=user.id,
        action="change_proposal_accepted",
        target_type="change_proposal",
        target_id=cp.id,
        amount_delta=str(cp.amount_delta),
        due_date_delta_days=cp.due_date_delta_days,
    )
    db.commit()
    return engine_summary_out(db, p, user)


@router.post("/{pid}/engine/entitlements/{eid}/draft-invoice", status_code=201)
def draft_invoice_from_entitlement(
    pid: UUID,
    eid: UUID,
    body: DraftEntitlementInvoiceIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> Any:
    """R9: Create a draft invoice directly from an eligible BillingEntitlement in 1 click."""
    p, _, _ = project_access(db, pid, user.id, write=True)
    if p.owner_id != user.id:
        raise not_found("project")
    lock_project_billing(db, p)
    require_billing_open(p)
    ent = db.scalar(
        select(BillingEntitlement)
        .where(BillingEntitlement.id == eid, BillingEntitlement.project_id == p.id)
        .with_for_update()
    )
    if ent is None:
        raise not_found("entitlement")
    check = compute_entitlement_eligibility(db, p, ent)
    if check["eligibility_status"] == "blocked":
        raise conflict(
            "entitlement_blocked",
            check["block_reasons"][0]["message"],
            {"entitlement_id": ent.id, "block_reasons": check["block_reasons"]},
        )
    remaining = Decimal(check["remaining_amount"]) - Decimal(check["drafted_amount"])
    if remaining <= 0:
        raise conflict("over_billed", "this entitlement has no unreserved balance")
    checked_invoice_amount(remaining)
    total = invoice_total(remaining, body.tax_amount, body.withholding_amount)
    term_id = (
        current_successor(db, ent.payment_term_id, p.contract_version_id)
        if ent.payment_term_id is not None
        else None
    )
    item = InvoiceItem(
        position=0,
        kind="extra",
        allocations=[BillingAllocation(payment_term_id=term_id, amount=remaining)] if term_id else [],
        description=ent.label,
        quantity=Decimal(1),
        unit_price=remaining,
        amount=remaining,
        extra_quote_id=ent.extra_quote_id,
        entitlement_id=ent.id,
        basis_note=f"청구 권리 #{ent.seq} ({ent.kind})",
        basis_confirmed_at=now_utc(),
    )
    due = body.due_date or ent.due_date or (today() + timedelta(days=14))
    inv = Invoice(
        owner_id=user.id,
        project_id=p.id,
        title=f"{p.name} — {ent.label}",
        issue_date=today(),
        due_date=due,
        tax_amount=body.tax_amount,
        withholding_amount=body.withholding_amount,
        subtotal=remaining,
        total=total,
        adjustment_note=body.notes or None,
        status="draft",
        items=[item],
    )
    db.add(inv)
    db.commit()
    return build_detail(db, user.id, inv.id)


@router.post("/{pid}/engine/close-work")
def close_work(
    pid: UUID,
    body: CloseWorkIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """R11: Close project work independently of settlement (normal closure checks all blockers)."""
    db.scalar(select(Project.id).where(Project.id == pid).with_for_update())
    p, _, _ = project_access(db, pid, user.id, write=True)
    if p.owner_id != user.id:
        raise not_found("project")


    obligations = list(db.scalars(select(ProjectObligation).where(ProjectObligation.project_id == p.id)))
    proposals = list(db.scalars(select(ChangeProposal).where(ChangeProposal.project_id == p.id)))
    entitlements = list(db.scalars(select(BillingEntitlement).where(BillingEntitlement.project_id == p.id)))
    ent_rows = [compute_entitlement_eligibility(db, p, e) for e in entitlements]
    states = compute_parallel_states(db, p, obligations, ent_rows, proposals)

    if body.reason == "normal" and not states["closure_readiness"]["can_close_work"]:
        raise conflict(
            "work_closure_blocked",
            "아직 완료되지 않은 의무·검수·변경이 있어 정상 업무 종료를 진행할 수 없습니다.",
            {"blockers": states["closure_readiness"]["blockers"]},
        )

    p.work_closed_at = now_utc()
    p.work_closed_by = user.id
    p.closure_reason = body.reason
    p.closure_note = body.note or None
    if states["closure_readiness"]["can_close_settlement"] and body.reason == "normal":
        p.settlement_closed_at = now_utc()
        p.status = "completed"
    record_audit(
        db,
        actor_id=user.id,
        action="project_work_closed",
        target_type="project",
        target_id=p.id,
        reason=body.reason,
        receivable_amount=states["closure_readiness"]["receivable_amount"],
    )
    db.commit()
    return engine_summary_out(db, p, user)


@router.post("/{pid}/engine/close-settlement")
def close_settlement(
    pid: UUID,
    body: CloseSettlementIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """R11: Close settlement once receivable balance is zero (or explicitly cancelled/disputed)."""
    db.scalar(select(Project.id).where(Project.id == pid).with_for_update())
    p, _, _ = project_access(db, pid, user.id, write=True)
    if p.owner_id != user.id:
        raise not_found("project")

    obligations = list(db.scalars(select(ProjectObligation).where(ProjectObligation.project_id == p.id)))
    proposals = list(db.scalars(select(ChangeProposal).where(ChangeProposal.project_id == p.id)))
    entitlements = list(db.scalars(select(BillingEntitlement).where(BillingEntitlement.project_id == p.id)))
    ent_rows = [compute_entitlement_eligibility(db, p, e) for e in entitlements]
    states = compute_parallel_states(db, p, obligations, ent_rows, proposals)

    if body.reason == "normal" and not states["closure_readiness"]["can_close_settlement"]:
        raise conflict(
            "settlement_closure_blocked",
            "미수금, 미청구 금액 또는 청구서 초안이 남아 있습니다.",
            {"receivable_amount": states["closure_readiness"]["receivable_amount"]},
        )
    p.settlement_closed_at = now_utc()
    if p.work_closed_at is not None and body.reason == "normal":
        p.status = "completed"
    if body.note:
        p.closure_note = body.note
    record_audit(
        db,
        actor_id=user.id,
        action="project_settlement_closed",
        target_type="project",
        target_id=p.id,
        reason=body.reason,
    )
    db.commit()
    return engine_summary_out(db, p, user)


@router.post("/{pid}/engine/reviews/{event_id}/classify", status_code=201)
def classify_review_event(
    pid: UUID,
    event_id: UUID,
    body: ReviewClassifyIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """Stage 2 (Dev R4/R5): Turn a delivery bug/comment into an in-scope Task or ChangeProposal."""
    db.scalar(select(Project.id).where(Project.id == pid).with_for_update())
    p, _, _ = project_access(db, pid, user.id, write=True)
    if p.owner_id != user.id:
        raise not_found("project")
    require_work_open(p)
    ev = db.get(ClientReviewEvent, event_id)
    ver = db.get(ClientDeliveryVersion, ev.version_id) if ev else None
    deliv = db.get(ClientDelivery, ver.delivery_id) if ver else None
    if ev is None or ver is None or deliv is None or deliv.project_id != p.id:
        raise not_found("review_event")

    if body.classification == "out_of_scope_change" and body.amount_delta:
        require_billing_open(p)
    sv = ensure_baseline_scope(db, p, user.id)
    context_note = " / ".join(
        part
        for part in (
            f"v{ver.seq}",
            ev.target_screen or "",
            ev.device or "",
            ev.browser or "",
            ev.body[:200],
        )
        if part
    )
    if body.classification == "in_scope_bug":
        task = Task(
            project_id=p.id,
            obligation_id=deliv.obligation_id,
            title=body.title,
            label="버그 수정",
            client_visible=True,
            source="manual",
            source_note=context_note[:200] or None,
        )
        db.add(task)
        db.commit()
        return {
            "classification": "in_scope_bug",
            "task_id": task.id,
            "engine": engine_summary_out(db, p, user),
        }

    cp = ChangeProposal(
        project_id=p.id,
        seq=_next_seq(db, ChangeProposal, p.id),
        base_scope_version_id=sv.id,
        title=body.title,
        reason=body.reason or context_note,
        before_scope=sv.scope_summary,
        after_scope=f"{sv.scope_summary}\n+ {body.title} ({ev.body[:300]})".strip(),
        amount_delta=_change_amount(body.amount_delta),
        due_date_delta_days=body.due_date_delta_days,
        source_kind="delivery_review",
        source_id=ev.id,
        status="proposed",
        proposed_by=user.id,
    )
    db.add(cp)
    db.commit()
    return {
        "classification": "out_of_scope_change",
        "change_proposal_id": cp.id,
        "engine": engine_summary_out(db, p, user),
    }


@router.post("/{pid}/engine/revisions/{rev_id}/propose-change", status_code=201)
def propose_change_from_revision(
    pid: UUID,
    rev_id: UUID,
    body: RevisionChangeIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """Stage 3 (Design): Convert a consolidated RevisionRequest / ImagePin batch into a ChangeProposal."""
    db.scalar(select(Project.id).where(Project.id == pid).with_for_update())
    p, _, _ = project_access(db, pid, user.id, write=True)
    if p.owner_id != user.id:
        raise not_found("project")
    require_work_open(p)
    rr = db.get(RevisionRequest, rev_id)
    if rr is None or rr.project_id != p.id:
        raise not_found("revision_request")
    require_unused_change_source(db, p.id, "revision_request", rr.id)
    if body.amount_delta:
        require_billing_open(p)
    sv = ensure_baseline_scope(db, p, user.id)
    cp = ChangeProposal(
        project_id=p.id,
        seq=_next_seq(db, ChangeProposal, p.id),
        base_scope_version_id=sv.id,
        title=body.title,
        reason=body.reason or f"수정 요청 #{rr.seq} 범위 초과/추가 합의",
        before_scope=sv.scope_summary,
        after_scope=f"{sv.scope_summary}\n+ {body.title}: {rr.body[:300]}".strip(),
        amount_delta=_change_amount(body.amount_delta),
        due_date_delta_days=body.due_date_delta_days,
        counts_as_revision=rr.excluded_at is None,
        source_kind="revision_request",
        source_id=rr.id,
        status="proposed",
        proposed_by=user.id,
    )
    db.add(cp)
    db.commit()
    return {"change_proposal_id": cp.id, "engine": engine_summary_out(db, p, user)}


@router.post("/{pid}/engine/photo-selections/{sel_id}/propose-overage", status_code=201)
def propose_photo_overage(
    pid: UUID,
    sel_id: UUID,
    body: PhotoOverageIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """Stage 3 (Photo): Convert over-limit PhotoSelection into a ChangeProposal using agreed unit price."""
    db.scalar(select(Project.id).where(Project.id == pid).with_for_update())
    p, _, _ = project_access(db, pid, user.id, write=True)
    if p.owner_id != user.id:
        raise not_found("project")
    require_work_open(p)
    sel = db.get(PhotoSelection, sel_id)
    if sel is None or sel.project_id != p.id:
        raise not_found("photo_selection")
    require_unused_change_source(db, p.id, "photo_overage", sel.id)
    require_billing_open(p)
    sv = ensure_baseline_scope(db, p, user.id)
    selected_count = len(sel.files) if sel.files else len(sel.numbers or [])
    included = p.included_shots or 0
    overage_cuts = max(0, selected_count - included)
    if overage_cuts <= 0:
        raise conflict("no_photo_overage", "계약 포함 컷 수 이내의 셀렉입니다.")
    rp = sv.rate_plan if isinstance(sv.rate_plan, dict) else {}
    raw_unit = body.unit_price if body.unit_price is not None else rp.get("extra_shot_unit_price")
    if raw_unit is None:
        raise AppError(422, "unit_price_required", "추가 컷 단가를 입력하거나 단가표에 저장해 주세요.")
    try:
        unit_price = Decimal(str(raw_unit))
    except InvalidOperation as exc:
        raise AppError(422, "invalid_unit_price", "추가 컷 단가는 양의 원 단위 금액이어야 합니다.") from exc
    if (
        not unit_price.is_finite()
        or not 0 < unit_price < Decimal("100000000000000")
        or unit_price != unit_price.to_integral_value()
    ):
        raise AppError(422, "invalid_unit_price", "추가 컷 단가는 양의 원 단위 금액이어야 합니다.")
    amount_delta = checked_project_amount(unit_price * overage_cuts)
    checked_project_amount(sv.total_amount + amount_delta)
    cp = ChangeProposal(
        project_id=p.id,
        seq=_next_seq(db, ChangeProposal, p.id),
        base_scope_version_id=sv.id,
        title=f"초과 사진 보정 {overage_cuts}컷 추가 합의",
        reason=body.reason or f"포함 {included}컷 대비 {selected_count}컷 선택 (+{overage_cuts}컷)",
        before_scope=f"보정 포함 {included}컷",
        after_scope=f"총 {selected_count}컷 보정 (+{overage_cuts}컷 추가)",
        amount_delta=amount_delta,
        due_date_delta_days=body.due_date_delta_days,
        source_kind="photo_overage",
        source_id=sel.id,
        status="proposed",
        proposed_by=user.id,
    )
    db.add(cp)
    db.commit()
    return {
        "change_proposal_id": cp.id,
        "overage_cuts": overage_cuts,
        "amount_delta": str(amount_delta),
        "engine": engine_summary_out(db, p, user),
    }


@router.patch("/{pid}/engine/members/{uid}/permissions")
def update_member_permissions(
    pid: UUID,
    uid: UUID,
    body: MemberPermissionsIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """B2/C2: Update 4-permission split (review / terms / finance / approver) on a project member."""
    # Serialize with project member grants and approval decisions.
    db.scalar(select(Project).where(Project.id == pid).with_for_update())
    link = require_manager(db, pid, user.id)
    grant = db.scalar(
        select(ClientProjectMember)
        .where(ClientProjectMember.link_id == link.id, ClientProjectMember.user_id == uid)
        .with_for_update()
    )
    if grant is None:
        raise not_found("member")
    if link.approver_id == uid and (not body.can_review or not body.can_terms):
        raise conflict(
            "approver_permission_locked",
            "최종 승인자는 검수·조건 합의 권한을 해제할 수 없습니다. "
            "먼저 다른 담당자로 최종 승인자를 변경하세요.",
        )
    grant.can_finance = body.can_finance
    grant.can_review = body.can_review or body.approver
    grant.can_terms = body.can_terms or body.approver
    if body.approver:
        link.approver_id = uid
    record_audit(
        db,
        actor_id=user.id,
        action="project_member_permissions_updated",
        target_type="client_project_member",
        target_id=grant.id,
        **body.model_dump(mode="json"),
    )
    db.commit()
    p = db.get(Project, pid)
    if p is None:
        raise not_found("project")
    return engine_summary_out(db, p, user)
