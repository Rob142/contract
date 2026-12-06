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

import json
import logging
import re
import uuid
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.analysis.llm import (
    LlmOutputError,
    LlmProvider,
    LlmTransientError,
    LlmUnavailableError,
    get_provider,
    provider_status,
)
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

logger = logging.getLogger(__name__)

OUT_OF_SCOPE_HINTS = ("추가", "신규", "연동", "간편결제", "소셜 로그인", "다국어", "관리자 페이지")

_RE_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_RE_PHONE = re.compile(r"\b(?:01[016789]|02|0[3-6][1-5])[-.\s]?\d{3,4}[-.\s]?\d{4}\b")
_RE_RRN = re.compile(r"\b\d{6}[-\s]?\d{7}\b")
_RE_BIZ_NO = re.compile(r"\b\d{3}-\d{2}-\d{5}\b")
_RE_ACCOUNT = re.compile(r"\b\d{3,4}-\d{2,6}-\d{2,6}(?:-\d{1,3})?\b")

_ALLOWED_CLASSES: dict[str, tuple[str, ...]] = {
    "feedback_scope_triage": ("in_scope_task", "out_of_scope_change"),
    "inquiry_questions": ("question",),
    "schedule_status_report": ("status_report",),
    "billing_readiness_explain": ("billing_note",),
}

_EVENT_SYSTEM_PROMPTS: dict[str, str] = {
    "feedback_scope_triage": (
        "당신은 프리랜서-클라이언트 계약·납품 관리 보조 AI입니다. "
        "주어진 합의 범위(ScopeVersion)와 고객 피드백/수정 요청을 비교해 각 항목을 "
        "'in_scope_task'(기존 합의 범위 내 수정·보완) 또는 "
        "'out_of_scope_change'(신규 기능·범위 외 추가 협의 후보)로 분류하세요. "
        "금액이나 납기를 임의로 확정하지 말고, 근거를 한국어로 간결하게 작성하세요."
    ),
    "inquiry_questions": (
        "당신은 프리랜서 착수 전 의뢰 검토 보조 AI입니다. "
        "주어진 의뢰 내용·합의 범위·사전 자료·수정 기준에서 누락되었거나 모호한 항목을 찾아 "
        "클라이언트에게 보낼 정중하고 구체적인 확인 질문 초안(classification='question')을 작성하세요."
    ),
    "schedule_status_report": (
        "당신은 프리랜서 프로젝트 진행 보고 작성 보조 AI입니다. "
        "주어진 완료/남은 의무, 사전 자료 상태, 검수 대기 현황을 바탕으로 "
        "클라이언트에게 전달할 명확하고 정중한 한국어 진행 보고 초안"
        "(classification='status_report')을 작성하세요. "
        "사실에 없는 완료나 합의를 지어내지 마세요."
    ),
    "billing_readiness_explain": (
        "당신은 프리랜서 정산·청구 요건 안내 보조 AI입니다. "
        "현재 청구가 차단된 항목과 차단 사유를 바탕으로, 프리랜서가 어떤 선행 단계를 완료해야 "
        "청구 가능 상태가 되는지 알기 쉽게 정리한 초안(classification='billing_note')을 작성하세요."
    ),
}


def mask_pii(text: str) -> str:
    """외부 LLM 전송 전 이메일·전화번호·식별번호·계좌번호를 마스킹한다."""
    masked = _RE_EMAIL.sub("[이메일]", text)
    masked = _RE_RRN.sub("[식별번호]", masked)
    masked = _RE_BIZ_NO.sub("[사업자번호]", masked)
    masked = _RE_PHONE.sub("[연락처]", masked)
    masked = _RE_ACCOUNT.sub("[계좌번호]", masked)
    return masked


def _draft_json_schema(allowed_classes: tuple[str, ...]) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "summary": {"type": "string"},
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "title": {"type": "string"},
                        "classification": {"type": "string", "enum": list(allowed_classes)},
                        "rationale": {"type": "string"},
                        "source_ref": {"type": "string"},
                    },
                    "required": ["title", "classification", "rationale", "source_ref"],
                },
            },
        },
        "required": ["summary", "items"],
    }


def _resolve_ai_provider(user: User) -> LlmProvider | None:
    """사용자/서버 설정에서 실제 호출 가능한 LLM 공급자를 찾는다(fake 제외)."""
    status = provider_status(user)
    try:
        if status["commercial"]["available"] and status["commercial"]["provider"] != "fake":
            return get_provider("commercial", user)
        if status["local"]["available"] and status["local"]["provider"] != "fake":
            return get_provider("local", user)
    except LlmUnavailableError:
        return None
    return None


def _try_llm_draft(
    project: Project,
    user: User,
    event_kind: str,
    context_payload: dict[str, Any],
) -> tuple[str, list[dict[str, Any]]] | None:
    """외부 AI 동의·예산·공급자가 모두 충족될 때만 실제 LLM을 호출하고 결과를 검증한다."""
    if not (project.ai_external_enabled and project.ai_calls_used < project.ai_call_budget):
        return None
    provider = _resolve_ai_provider(user)
    if provider is None:
        return None

    allowed = _ALLOWED_CLASSES.get(event_kind, ("billing_note",))
    system = _EVENT_SYSTEM_PROMPTS.get(event_kind, _EVENT_SYSTEM_PROMPTS["billing_readiness_explain"])
    user_prompt = mask_pii(json.dumps(context_payload, ensure_ascii=False, indent=2))
    schema = _draft_json_schema(allowed)

    try:
        res = provider.generate_json(
            system=system,
            user=f"아래 프로젝트 기록만 근거로 한국어 초안을 JSON으로 작성하세요.\n\n{user_prompt}",
            schema=schema,
            max_output_tokens=1600,
        )
    except (LlmUnavailableError, LlmTransientError, LlmOutputError) as exc:
        logger.warning(
            "ai_assist llm fallback: event=%s project=%s error=%s",
            event_kind,
            project.id,
            type(exc).__name__,
        )
        return None
    except Exception as exc:  # pragma: no cover - defensive fallback for provider SDK errors
        logger.warning(
            "ai_assist unexpected llm fallback: event=%s project=%s error=%s",
            event_kind,
            project.id,
            type(exc).__name__,
        )
        return None

    raw_summary = str(res.data.get("summary") or "").strip()
    raw_items = res.data.get("items")
    if not raw_summary or not isinstance(raw_items, list):
        return None

    sanitized_items: list[dict[str, Any]] = []
    for entry in raw_items[:20]:
        if not isinstance(entry, dict):
            continue
        title = str(entry.get("title") or "").strip()[:180]
        rationale = str(entry.get("rationale") or "").strip()[:2000]
        cls = str(entry.get("classification") or "").strip()
        source_ref = str(entry.get("source_ref") or "").strip()[:120]
        if not title or cls not in allowed:
            continue
        sanitized_items.append(
            dict(
                id=str(uuid.uuid4()),
                title=title,
                classification=cls,
                rationale=rationale or title,
                source_ref=source_ref or project.name[:80],
                selected=True,
            )
        )

    if not sanitized_items:
        return None

    project.ai_calls_used += 1
    logger.info(
        "ai_assist llm draft generated: event=%s project=%s model=%s in_tokens=%s out_tokens=%s",
        event_kind,
        project.id,
        res.model_id,
        res.input_tokens,
        res.output_tokens,
    )
    return raw_summary[:2000], sanitized_items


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

    # Deterministic rule-based baseline + citations (always computed as safe fallback & citation anchor)
    mode = "rule_fallback"
    items: list[dict[str, Any]] = []
    citations: list[dict[str, Any]] = []
    latest_dv_id: UUID | None = None
    llm_context: dict[str, Any] | None = None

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
        if review_texts:
            llm_context = dict(
                project_name=project.name,
                scope_summary=sv.scope_summary if sv else "",
                scope_exclusions=sv.exclusions if sv else "",
                feedback_items=[
                    dict(source_ref=lbl, body=body[:500]) for _, lbl, body in review_texts[:15]
                ],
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
        if items or inq is not None:
            llm_context = dict(
                project_name=project.name,
                inquiry_title=inq.payload.get("title", "") if inq else "",
                inquiry_scope=str(inq.payload.get("scope", ""))[:1000] if inq else "",
                scope_summary=sv.scope_summary if sv else "",
                scope_exclusions=sv.exclusions if sv else "",
                included_revisions=project.included_revisions,
                has_material_obligation=any(o.kind == "material" for o in obligations),
                rule_detected_gaps=[x["title"] for x in items],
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
        llm_context = dict(
            project_name=project.name,
            lifecycle=states["lifecycle"],
            completed_obligations=done_obs,
            remaining_obligations=open_obs,
            materials_missing=bool(states["derived_flags"]["materials_missing"]),
            awaiting_review=bool(states["derived_flags"]["awaiting_review"]),
            receivable_outstanding=bool(states["derived_flags"]["receivable_outstanding"]),
        )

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
        if items:
            llm_context = dict(
                project_name=project.name,
                blocked_entitlements=[
                    dict(source_ref=x["source_ref"], title=x["title"], reason=x["rationale"])
                    for x in items
                ],
            )

    if llm_context is not None:
        llm_result = _try_llm_draft(project, user, event_kind, llm_context)
        if llm_result is not None:
            summary, items = llm_result
            mode = "llm"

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
