"""Stage 3: Unified 'My Turn' Action Queue across inquiries, obligations, reviews, changes, and billing."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import literal, select
from sqlalchemy.orm import Session

from app.core.clock import today
from app.db.models import (
    BillingEntitlement,
    ChangeProposal,
    ClientDelivery,
    ClientDeliveryVersion,
    ClientInquiry,
    ClientProjectLink,
    ClientProjectMember,
    ClientQuotePreparation,
    ClientQuoteVersion,
    ClientReviewEvent,
    ProfessionalRecord,
    Project,
    ProjectManagerRecoveryRequest,
    ProjectObligation,
    User,
    Workspace,
    WorkspaceMember,
)
from app.services.deal_engine import (
    allocated_by_entitlement,
    compute_entitlement_eligibility,
    has_project_permission,
)
from app.services.invoices import current_successor


def build_action_queue(db: Session, user: User) -> list[dict[str, Any]]:
    """Derive a single deduplicated, prioritized action queue for the authenticated user.

    Reading an item never marks it complete; completing the underlying server transition
    automatically clears it from the queue.
    """
    items: list[dict[str, Any]] = []
    today_date = today()

    # 1) Inquiry job-type preparations (D0-a)
    for inq in db.scalars(
        select(ClientInquiry).where(ClientInquiry.freelancer_id == user.id, ClientInquiry.status == "quoted")
    ):
        lq = db.scalar(
            select(ClientQuoteVersion)
            .where(ClientQuoteVersion.inquiry_id == inq.id)
            .order_by(ClientQuoteVersion.seq.desc())
            .limit(1)
        )
        if lq is None or lq.accepted_at is not None:
            continue
        prep = db.get(ClientQuotePreparation, lq.id)
        if prep and prep.requested_at and user.job_type is None:
            ws = db.get(Workspace, inq.workspace_id)
            items.append(
                dict(
                    key=f"inquiry-jobtype:{lq.id}",
                    side="freelancer",
                    category="inquiry_preparation",
                    priority=95,
                    project_id=None,
                    project_name=inq.payload.get("title", "의뢰"),
                    counterparty_name=ws.name if ws else "",
                    title="기본 업무 종류 보완 요청",
                    detail=f"견적 v{lq.seq} 수락 전 기본 직군 확인이 필요합니다.",
                    target_id=lq.id,
                    version_ref=f"v{lq.seq}",
                    required_action="기본 직군 확인",
                    is_overdue=False,
                    href=f"/client-requests?inquiry={inq.id}&quote={lq.id}&action=job-type",
                )
            )

    for inq in db.scalars(
        select(ClientInquiry).where(ClientInquiry.creator_id == user.id, ClientInquiry.status == "quoted")
    ):
        if inq.freelancer_id == user.id:
            continue
        wm = db.scalar(
            select(WorkspaceMember).where(
                WorkspaceMember.workspace_id == inq.workspace_id,
                WorkspaceMember.user_id == user.id,
            )
        )
        if wm is None or wm.role not in ("owner", "admin"):
            continue
        lq = db.scalar(
            select(ClientQuoteVersion)
            .where(ClientQuoteVersion.inquiry_id == inq.id)
            .order_by(ClientQuoteVersion.seq.desc())
            .limit(1)
        )
        if lq is None or lq.accepted_at is not None:
            continue
        prep = db.get(ClientQuotePreparation, lq.id)
        provider = db.get(User, inq.freelancer_id)
        if prep and prep.requested_at and provider and provider.job_type is not None:
            items.append(
                dict(
                    key=f"inquiry-reaccept:{lq.id}",
                    side="client",
                    category="inquiry_preparation",
                    priority=90,
                    project_id=None,
                    project_name=inq.payload.get("title", "의뢰"),
                    counterparty_name=provider.name,
                    title="견적 재확인 및 수락 가능",
                    detail=f"전문가가 직군을 보완했습니다. 견적 v{lq.seq}을 다시 확인해 주세요.",
                    target_id=lq.id,
                    version_ref=f"v{lq.seq}",
                    required_action="견적 수락",
                    is_overdue=False,
                    href=f"/client/inquiries?workspace={inq.workspace_id}&inquiry={inq.id}&quote={lq.id}",
                )
            )

    # 2) Freelancer-owned projects
    owned_projects = list(
        db.scalars(
            select(Project).where(Project.owner_id == user.id, Project.status != "archived")
        )
    )
    for p in owned_projects:
        work_open = p.work_closed_at is None and p.closure_reason != "cancelled"
        # 2a) Submitted client materials waiting for freelancer sufficiency judgment (R2)
        for ob in db.scalars(
            select(ProjectObligation).where(
                literal(work_open),
                ProjectObligation.project_id == p.id,
                ProjectObligation.kind == "material",
                ProjectObligation.status == "submitted",
            )
        ):
            items.append(
                dict(
                    key=f"material-confirm:{ob.id}",
                    side="freelancer",
                    category="material_sufficiency",
                    priority=85,
                    project_id=p.id,
                    project_name=p.name,
                    counterparty_name="",
                    title=f"자료 충분성 확인: {ob.title}",
                    detail="고객이 자료를 제출했습니다. 착수 가능 여부를 확인해 주세요.",
                    target_id=ob.id,
                    version_ref=f"ob#{ob.seq}",
                    required_action="충분성 확인",
                    is_overdue=bool(ob.due_date and ob.due_date < today_date),
                    href=f"/projects/{p.id}?engine=obligations",
                )
            )

        # 2b) External PO conflicts & eligible unbilled entitlements (R9)
        ents = list(
            db.scalars(
                select(BillingEntitlement).where(
                    BillingEntitlement.project_id == p.id, literal(p.closure_reason != "cancelled")
                )
            )
        )
        if ents:
            ent_ids = [e.id for e in ents]
            issued_map = allocated_by_entitlement(db, ent_ids, ("issued",))
            drafted_map = allocated_by_entitlement(db, ent_ids, ("draft",))
            for e in ents:
                res = compute_entitlement_eligibility(
                    db, p, e, ent_issued=issued_map, ent_drafted=drafted_map
                )
                unreserved = res["remaining_amount"] - res["drafted_amount"]
                if e.conflict_status == "blocked_external_conflict":
                    items.append(
                        dict(
                            key=f"po-conflict:{e.id}",
                            side="freelancer",
                            category="external_conflict",
                            priority=92,
                            project_id=p.id,
                            project_name=p.name,
                            counterparty_name="",
                            title=f"외부 발주서 금액 충돌: {e.label}",
                            detail=res["block_reasons"][0]["message"] if res["block_reasons"] else "",
                            target_id=e.id,
                            version_ref=f"ent#{e.seq}",
                            required_action="충돌 확인·해결",
                            is_overdue=False,
                            href=f"/projects/{p.id}?engine=entitlements",
                        )
                    )
                elif res["eligibility_status"] in ("eligible", "partially_billed") and unreserved > 0:
                    rem = int(unreserved)
                    term_id = (
                        current_successor(db, e.payment_term_id, p.contract_version_id)
                        if e.payment_term_id is not None
                        else None
                    )
                    items.append(
                        dict(
                            key=f"bill-eligible:{e.id}",
                            side="freelancer",
                            category="billing_eligible",
                            priority=75,
                            project_id=p.id,
                            project_name=p.name,
                            counterparty_name="",
                            title=f"청구 가능: {e.label} ({rem:,}원)",
                            detail="모든 지급 요건이 충족되었습니다. 인보이스 초안을 만들 수 있습니다.",
                            target_id=e.id,
                            payment_term_id=term_id,
                            version_ref=f"ent#{e.seq}",
                            required_action="인보이스 작성",
                            is_overdue=bool(e.due_date and e.due_date < today_date),
                            href=f"/projects/{p.id}?engine=entitlements",
                        )
                    )

        # 2c) Overdue client reviews (reminder only, never auto-approved!)
        for d in db.scalars(
            select(ClientDelivery).where(ClientDelivery.project_id == p.id, literal(work_open))
        ):
            lv = db.scalar(
                select(ClientDeliveryVersion)
                .where(ClientDeliveryVersion.delivery_id == d.id)
                .order_by(ClientDeliveryVersion.seq.desc())
                .limit(1)
            )
            if lv is None or lv.due_date is None or lv.due_date >= today_date:
                continue
            decided = db.scalar(
                select(ClientReviewEvent.id).where(
                    ClientReviewEvent.version_id == lv.id,
                    ClientReviewEvent.kind.in_(("approved", "changes")),
                )
            )
            if decided is None:
                items.append(
                    dict(
                        key=f"overdue-review-f:{lv.id}",
                        side="freelancer",
                        category="overdue_review",
                        priority=80,
                        project_id=p.id,
                        project_name=p.name,
                        counterparty_name="",
                        title=f"고객 검수 기한 경과: {d.title} v{lv.seq}",
                        detail=(
                            f"기한({lv.due_date})이 지났습니다. "
                            "자동 승인되지 않으므로 리마인드를 보내세요."
                        ),
                        target_id=lv.id,
                        version_ref=f"v{lv.seq}",
                        required_action="검수 알림 확인",
                        is_overdue=True,
                        href=f"/projects/{p.id}",
                    )
                )

        # 2d) Pending vacant manager recovery requests from client workspace (D1)
        for rec_req in db.scalars(
            select(ProjectManagerRecoveryRequest).where(
                ProjectManagerRecoveryRequest.project_id == p.id,
                ProjectManagerRecoveryRequest.status == "pending",
            )
        ):
            prop_user = db.get(User, rec_req.proposed_manager_id)
            items.append(
                dict(
                    key=f"manager-recovery:{rec_req.id}",
                    side="freelancer",
                    category="manager_recovery",
                    priority=91,
                    project_id=p.id,
                    project_name=p.name,
                    counterparty_name="",
                    title=f"새 담당자 확인 요청: {prop_user.name if prop_user else '후임 담당자'}",
                    detail=rec_req.reason or "고객사에서 후임 담당자 지정을 요청했습니다.",
                    target_id=rec_req.id,
                    version_ref="recovery",
                    required_action="복구 승인·거절",
                    is_overdue=False,
                    href=f"/projects/{p.id}?engine=governance",
                )
            )

    # 3) Client-participating projects
    client_links = list(
        db.scalars(
            select(ClientProjectLink)
            .join(ClientProjectMember, ClientProjectMember.link_id == ClientProjectLink.id)
            .join(
                WorkspaceMember,
                (WorkspaceMember.workspace_id == ClientProjectLink.workspace_id)
                & (WorkspaceMember.user_id == ClientProjectMember.user_id),
            )
            .where(ClientProjectMember.user_id == user.id, WorkspaceMember.role != "viewer")
        )
    )
    seen_projects: set[UUID] = set()
    for link in client_links:
        if link.project_id in seen_projects:
            continue
        seen_projects.add(link.project_id)
        p_client = db.get(Project, link.project_id)
        if (
            p_client is None
            or p_client.owner_id == user.id
            or p_client.status == "archived"
            or p_client.work_closed_at is not None
            or p_client.closure_reason == "cancelled"
        ):
            continue
        can_review = has_project_permission(db, link, user.id, "review")
        can_terms = has_project_permission(db, link, user.id, "terms")
        can_finance = has_project_permission(db, link, user.id, "finance")
        base_href = f"/client/projects/{p_client.id}?workspace={link.workspace_id}"

        # 3a) Requested materials waiting for client upload (R2)
        if can_terms or has_project_permission(db, link, user.id, "manage"):
            for ob in db.scalars(
                select(ProjectObligation).where(
                    ProjectObligation.project_id == p_client.id,
                    ProjectObligation.kind == "material",
                    ProjectObligation.status.in_(("requested", "needs_more")),
                )
            ):
                items.append(
                    dict(
                        key=f"material-submit:{ob.id}",
                        side="client",
                        category="material_request",
                        priority=86,
                        project_id=p_client.id,
                        project_name=p_client.name,
                        counterparty_name="",
                        title=f"자료 제출 필요: {ob.title}",
                        detail=ob.material_note or "작업 착수에 필요한 자료를 제출해 주세요.",
                        target_id=ob.id,
                        version_ref=f"ob#{ob.seq}",
                        required_action="자료 제출",
                        is_overdue=bool(ob.due_date and ob.due_date < today_date),
                        href=f"{base_href}&engine=obligations",
                    )
                )

        # 3b) Pending delivery versions awaiting review (can_review)
        if can_review:
            for d in db.scalars(select(ClientDelivery).where(ClientDelivery.project_id == p_client.id)):
                lv = db.scalar(
                    select(ClientDeliveryVersion)
                    .where(ClientDeliveryVersion.delivery_id == d.id)
                    .order_by(ClientDeliveryVersion.seq.desc())
                    .limit(1)
                )
                if lv is None:
                    continue
                decided = db.scalar(
                    select(ClientReviewEvent.id).where(
                        ClientReviewEvent.version_id == lv.id,
                        ClientReviewEvent.kind.in_(("approved", "changes")),
                    )
                )
                if decided is None:
                    is_late = bool(lv.due_date and lv.due_date < today_date)
                    items.append(
                        dict(
                            key=f"delivery-review:{lv.id}",
                            side="client",
                            category="delivery_review",
                            priority=96 if is_late else 88,
                            project_id=p_client.id,
                            project_name=p_client.name,
                            counterparty_name="",
                            title=f"납품 검수 대기: {d.title} v{lv.seq}",
                            detail="결과물을 확인하고 승인 또는 수정 요청을 결정해 주세요.",
                            target_id=lv.id,
                            version_ref=f"v{lv.seq}",
                            required_action="검수 결정",
                            is_overdue=is_late,
                            href=base_href,
                        )
                    )

            # 3c) Submitted professional records waiting for fact verification (R8)
            for rec in db.scalars(
                select(ProfessionalRecord).where(
                    ProfessionalRecord.project_id == p_client.id,
                    ProfessionalRecord.state == "submitted",
                    ProfessionalRecord.kind.in_(
                        ("interpreter_session", "delivery_log", "advisory", "handover")
                        if can_finance
                        else ("interpreter_session", "delivery_log", "handover")
                    ),
                )
            ):
                items.append(
                    dict(
                        key=f"record-verify:{rec.id}",
                        side="client",
                        category="fact_verification",
                        priority=87,
                        project_id=p_client.id,
                        project_name=p_client.name,
                        counterparty_name="",
                        title=f"사실 확인 대기: {rec.title}",
                        detail="수행 시간·실시 기록 또는 인수인계 내용을 확인해 주세요.",
                        target_id=rec.id,
                        version_ref=f"r{rec.revision}",
                        required_action="사실 확인",
                        is_overdue=False,
                        href=base_href,
                    )
                )

        # 3d) Proposed ChangeProposals awaiting client `terms` decision (R5)
        if can_terms:
            for cp in db.scalars(
                select(ChangeProposal).where(
                    ChangeProposal.project_id == p_client.id,
                    ChangeProposal.status == "proposed",
                )
            ):
                if not can_finance and cp.source_kind == "advisory_overage":
                    continue
                items.append(
                    dict(
                        key=f"change-decide:{cp.id}",
                        side="client",
                        category="change_proposal",
                        priority=93,
                        project_id=p_client.id,
                        project_name=p_client.name,
                        counterparty_name="",
                        title=f"변경 합의 대기: {cp.title}",
                        detail=(
                            f"금액 변화 {int(cp.amount_delta):+,}원 · " if can_finance else ""
                        ) + f"납기 {cp.due_date_delta_days:+d}일",
                        target_id=cp.id,
                        version_ref=f"cp#{cp.seq}",
                        required_action="조건·비용 합의" if can_finance else "조건 합의",
                        is_overdue=False,
                        href=f"{base_href}&engine=changes",
                    )
                )

    items.sort(key=lambda x: (not x["is_overdue"], -int(x["priority"])))
    return items
