"""Stage 3: Event-driven HITL AI Assist with consent, budget, citations, and deterministic fallback.

Rules (docs 2nd & 3rd):
- AI ONLY generates editable drafts with explicit source citations.
- AI NEVER confirms money, permissions, approvals, or state transitions automatically.
- Per-project consent (`ai_external_enabled`) and call budget (`ai_call_budget`) are strictly enforced.
- When consent is OFF, budget is exhausted, or no LLM key is set, falls back cleanly to deterministic
  rule-based structured drafts so manual completion works 100% of the time.
- Drafts whose `source_scope_version_id` no longer matches active `ScopeVersion` are flagged `stale`
  and blocked from blind application.
"""

from __future__ import annotations

import uuid
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import now_utc
from app.core.errors import conflict
from app.db.models import (
    AiDraft,
    BillingEntitlement,
    ChangeProposal,
    ClientDelivery,
    ClientDeliveryVersion,
    ClientInquiry,
    ClientReviewEvent,
    Project,
    ProjectMessage,
    ProjectObligation,
    RevisionRequest,
    Task,
    User,
)
from app.services.deal_engine import (
    active_scope,
    allocated_by_entitlement,
    compute_entitlement_eligibility,
    compute_parallel_states,
    ensure_baseline_scope,
)

OUT_OF_SCOPE_HINTS = ("추가", "신규", "연동", "간편결제", "소셜 로그인", "다국어", "관리자 페이지")


def draft_is_stale(db: Session, project_id: UUID, draft: AiDraft) -> bool:
    if draft.status in ("applied", "dismissed"):
        return False
    cur = active_scope(db, project_id)
    if (
        draft.source_scope_version_id is not None
        and cur is not None
        and cur.id != draft.source_scope_version_id
    ):
        return True
    return False


def draft_out(db: Session, draft: AiDraft) -> dict[str, Any]:
    stale = draft_is_stale(db, draft.project_id, draft)
    effective_status = "stale" if stale else draft.status
    return dict(
        id=draft.id,
        project_id=draft.project_id,
        event_kind=draft.event_kind,
        source_scope_version_id=draft.source_scope_version_id,
        source_delivery_version_id=draft.source_delivery_version_id,
        status=effective_status,
        mode=draft.mode,
        summary=draft.summary,
        items=draft.items,
        citations=draft.citations,
        created_by=draft.created_by,
        applied_by=draft.applied_by,
        applied_at=draft.applied_at,
        created_at=draft.created_at,
    )


def generate_event_draft(
    db: Session,
    project: Project,
    user: User,
    event_kind: str,
) -> AiDraft:
    """Create a permission-scoped, source-cited HITL draft for a specific workflow event."""
    sv = active_scope(db, project.id)
    obligations = list(
        db.scalars(
            select(ProjectObligation)
            .where(ProjectObligation.project_id == project.id)
            .order_by(ProjectObligation.seq)
        )
    )
    proposals = list(
        db.scalars(select(ChangeProposal).where(ChangeProposal.project_id == project.id))
    )
    entitlements = list(
        db.scalars(
            select(BillingEntitlement)
            .where(BillingEntitlement.project_id == project.id)
            .order_by(BillingEntitlement.seq)
        )
    )

    # Check external consent + budget (external LLM call only when opted-in AND under budget)
    use_external = bool(
        project.ai_external_enabled
        and project.ai_calls_used < project.ai_call_budget
        and (user.commercial_llm_api_key or user.local_llm_model)
    )
    mode = "llm" if use_external else "rule_fallback"
    if use_external:
        project.ai_calls_used += 1

    items: list[dict[str, Any]] = []
    citations: list[dict[str, Any]] = []
    latest_dv_id: UUID | None = None

    if sv is not None:
        citations.append(
            dict(
                source_type="scope_version",
                source_id=str(sv.id),
                label=f"합의 범위 v{sv.seq} ({sv.source_kind})",
                excerpt=(sv.scope_summary or project.name)[:180],
            )
        )

    if event_kind == "feedback_scope_triage":
        # A-05 / A-06: Gather latest delivery comments & revision requests, classify vs ScopeVersion
        deliveries = list(
            db.scalars(select(ClientDelivery).where(ClientDelivery.project_id == project.id))
        )
        review_texts: list[tuple[str, str, str]] = []
        seen_bodies: set[str] = set()
        for d in deliveries:
            lv = db.scalar(
                select(ClientDeliveryVersion)
                .where(ClientDeliveryVersion.delivery_id == d.id)
                .order_by(ClientDeliveryVersion.seq.desc())
                .limit(1)
            )
            if lv is None:
                continue
            latest_dv_id = lv.id
            for ev in db.scalars(
                select(ClientReviewEvent)
                .where(
                    ClientReviewEvent.version_id == lv.id,
                    ClientReviewEvent.kind.in_(("comment", "changes")),
                )
                .order_by(ClientReviewEvent.created_at)
            ):
                txt = ev.body.strip()
                if txt and txt not in seen_bodies:
                    seen_bodies.add(txt)
                    review_texts.append((str(ev.id), f"{d.title} v{lv.seq}", txt))
        for rr in db.scalars(
            select(RevisionRequest)
            .where(RevisionRequest.project_id == project.id)
            .order_by(RevisionRequest.created_at.desc())
            .limit(5)
        ):
            txt = rr.body.strip()
            if txt and txt not in seen_bodies:
                seen_bodies.add(txt)
                review_texts.append((str(rr.id), f"수정 요청 #{rr.seq}", txt))

        scope_text = (sv.scope_summary if sv else "") + " " + (sv.exclusions if sv else "")
        for src_id, src_label, body in review_texts:
            is_oos = any(hint in body for hint in OUT_OF_SCOPE_HINTS) and body not in scope_text
            cls = "out_of_scope_change" if is_oos else "in_scope_task"
            citations.append(
                dict(source_type="feedback", source_id=src_id, label=src_label, excerpt=body[:160])
            )
            items.append(
                dict(
                    id=str(uuid.uuid4()),
                    title=body[:80],
                    classification=cls,
                    rationale=(
                        "합의 범위 원문과 비교 시 신규 기능/추가 범위 후보입니다. "
                        "가격·납기는 사람이 확정 후 고객 합의를 받아야 합니다."
                        if is_oos
                        else "기존 합의 범위 내 수정/보완 후보입니다."
                    ),
                    source_ref=src_label,
                    selected=True,
                )
            )
        summary = (
            f"피드백 {len(items)}건을 분류했습니다 "
            f"(범위 내 작업 {sum(1 for x in items if x['classification'] == 'in_scope_task')}건 · "
            f"추가 협의 후보 {sum(1 for x in items if x['classification'] == 'out_of_scope_change')}건)."
            if items
            else "현재 분류할 피드백이나 수정 요청이 없습니다."
        )

    elif event_kind == "inquiry_questions":
        # A-01: Identify missing scope/material/acceptance details and generate clarification questions
        inq = db.scalar(select(ClientInquiry).where(ClientInquiry.project_id == project.id))
        if inq is not None:
            citations.append(
                dict(
                    source_type="inquiry",
                    source_id=str(inq.id),
                    label=f"의뢰서: {inq.payload.get('title', '')}",
                    excerpt=str(inq.payload.get("scope", ""))[:160],
                )
            )
        missing_checks = [
            (
                not any(o.kind == "material" for o in obligations),
                "사전 자료 목록 및 제공 기한 확인",
                "착수에 필요한 브랜드 자산·계정·문서의 제공 기한을 명확히 해 주세요.",
            ),
            (
                sv is None or not sv.exclusions.strip(),
                "제외 범위 및 추가 비용 기준 확인",
                "포함되지 않는 작업(외부 심사·추가 페이지 등)과 추가 단가 기준을 확인해 주세요.",
            ),
            (
                project.included_revisions is None,
                "포함 수정 횟수 및 1회 수정 기준 확인",
                "수정 라운드 포함 횟수와 묶음 제출 기준을 합의해 주세요.",
            ),
        ]
        for is_missing, q_title, q_body in missing_checks:
            if is_missing:
                items.append(
                    dict(
                        id=str(uuid.uuid4()),
                        title=q_title,
                        classification="question",
                        rationale=q_body,
                        source_ref=f"프로젝트 {project.name}",
                        selected=True,
                    )
                )
        summary = (
            f"착수·견적 전 확인이 필요한 누락 항목 {len(items)}건을 찾았습니다."
            if items
            else "핵심 범위·자료·수정 기준이 모두 기록되어 있습니다."
        )

    elif event_kind == "schedule_status_report":
        # A-04 / A-07: Draft a client-facing progress & blocker report from verified records
        ent_ids = [e.id for e in entitlements]
        ent_rows = [
            compute_entitlement_eligibility(
                db,
                project,
                e,
                ent_issued=allocated_by_entitlement(db, ent_ids, ("issued",)),
                ent_drafted=allocated_by_entitlement(db, ent_ids, ("draft",)),
            )
            for e in entitlements
        ]
        states = compute_parallel_states(db, project, obligations, ent_rows, proposals)
        done_obs = [o.title for o in obligations if o.status in ("approved", "sufficient", "verified")]
        open_obs = [o.title for o in obligations if o.status not in ("approved", "sufficient", "verified")]
        report_lines = [
            f"[{project.name} 진행 현황 요약]",
            f"- 완료/확인된 의무: {', '.join(done_obs) if done_obs else '진행 중'}",
            f"- 남은 의무: {', '.join(open_obs) if open_obs else '없음'}",
        ]
        if states["derived_flags"]["materials_missing"]:
            report_lines.append("- 요청 사항: 착수/진행을 위해 사전 자료 제출 또는 보완 확인이 필요합니다.")
        if states["derived_flags"]["awaiting_review"]:
            report_lines.append("- 고객 확인 대기: 제출된 납품 버전 검수를 부탁드립니다.")
        items.append(
            dict(
                id=str(uuid.uuid4()),
                title="클라이언트 진행 상황 보고 초안",
                classification="status_report",
                rationale="\n".join(report_lines),
                source_ref=f"lifecycle={states['lifecycle']}",
                selected=True,
            )
        )
        summary = "프로젝트 의무·검수·자료 상태를 기반으로 진행 보고 초안을 작성했습니다."

    else:
        # A-08: Explain billing eligibility & blocked reasons cleanly
        ent_ids = [e.id for e in entitlements]
        issued_map = allocated_by_entitlement(db, ent_ids, ("issued",))
        drafted_map = allocated_by_entitlement(db, ent_ids, ("draft",))
        for e in entitlements:
            res = compute_entitlement_eligibility(
                db, project, e, ent_issued=issued_map, ent_drafted=drafted_map
            )
            if res["eligibility_status"] == "blocked":
                msg = res["block_reasons"][0]["message"] if res["block_reasons"] else "요건 미충족"
                citations.append(
                    dict(
                        source_type="billing_entitlement",
                        source_id=str(e.id),
                        label=e.label,
                        excerpt=msg,
                    )
                )
                items.append(
                    dict(
                        id=str(uuid.uuid4()),
                        title=f"차단됨 · {e.label} ({int(res['remaining_amount']):,}원)",
                        classification="billing_note",
                        rationale=msg,
                        source_ref=f"ent#{e.seq}",
                        selected=True,
                    )
                )
        summary = (
            f"현재 청구가 막힌 항목 {len(items)}건의 근거와 필요한 후속 행동을 정리했습니다."
            if items
            else "차단된 청구 항목이 없습니다."
        )

    draft = AiDraft(
        project_id=project.id,
        event_kind=event_kind,
        source_scope_version_id=sv.id if sv else None,
        source_delivery_version_id=latest_dv_id,
        status="suggested",
        mode=mode,
        summary=summary,
        items=items,
        citations=citations,
        created_by=user.id,
    )
    db.add(draft)
    db.flush()
    return draft


def apply_ai_draft(
    db: Session,
    project: Project,
    draft: AiDraft,
    user: User,
    selected_item_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Explicit HITL apply: creates ONLY user-selected tasks, proposed changes, or messages."""
    if draft.status in ("applied", "dismissed"):
        raise conflict("ai_draft_closed", "이미 반영되거나 닫힌 초안입니다.")
    if draft_is_stale(db, project.id, draft):
        draft.status = "stale"
        db.flush()
        raise conflict(
            "ai_draft_stale",
            "초안 생성 이후 합의 범위 버전이 변경되었습니다. 최신 기준으로 초안을 다시 생성해 주세요.",
        )

    selected_set = set(selected_item_ids) if selected_item_ids is not None else None
    chosen = [
        item
        for item in (draft.items or [])
        if (selected_set is None and item.get("selected", True))
        or (selected_set is not None and item.get("id") in selected_set)
    ]
    created_tasks: list[str] = []
    created_proposals: list[str] = []
    posted_messages: list[str] = []

    sv = ensure_baseline_scope(db, project, user.id)
    for item in chosen:
        cls = item.get("classification")
        title = str(item.get("title", "")).strip()[:180] or "AI 초안 항목"
        rationale = str(item.get("rationale", "")).strip()
        if cls == "in_scope_task":
            t = Task(
                project_id=project.id,
                title=title,
                label="수정 반영",
                client_visible=True,
                source="manual",
                source_note=f"AI 초안 채택 ({item.get('source_ref', '')})"[:200],
            )
            db.add(t)
            db.flush()
            created_tasks.append(str(t.id))
        elif cls == "out_of_scope_change":
            # NEVER auto-accepted: created as 'proposed' with amount_delta=0 for human pricing & consent
            from sqlalchemy import func

            next_seq = (
                int(
                    db.scalar(
                        select(func.max(ChangeProposal.seq)).where(ChangeProposal.project_id == project.id)
                    )
                    or 0
                )
                + 1
            )
            cp = ChangeProposal(
                project_id=project.id,
                seq=next_seq,
                base_scope_version_id=sv.id,
                title=title,
                reason=rationale[:1800],
                before_scope=sv.scope_summary,
                after_scope=f"{sv.scope_summary}\n+ {title}".strip(),
                amount_delta=Decimal(0),
                due_date_delta_days=0,
                source_kind="delivery_review",
                source_id=draft.id,
                status="proposed",
                proposed_by=user.id,
            )
            db.add(cp)
            db.flush()
            created_proposals.append(str(cp.id))
        elif cls in ("status_report", "question"):
            msg = ProjectMessage(
                project_id=project.id,
                actor_id=user.id,
                actor_name=user.name,
                actor_side="freelancer" if project.owner_id == user.id else "client",
                body=rationale or title,
            )
            db.add(msg)
            db.flush()
            posted_messages.append(str(msg.id))

    draft.status = "applied"
    draft.applied_by = user.id
    draft.applied_at = now_utc()
    db.flush()
    return dict(
        draft=draft_out(db, draft),
        created_task_ids=created_tasks,
        created_change_proposal_ids=created_proposals,
        posted_message_ids=posted_messages,
    )
