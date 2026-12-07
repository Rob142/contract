"""Stage 3: Event-driven HITL AI routes (/api/v1/projects/{pid}/ai/...)."""

from __future__ import annotations

from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, UploadFile
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.errors import AppError, conflict, not_found
from app.db.models import AiDraft, User
from app.db.session import get_db
from app.services.ai_assist import (
    PRIVATE_EVENT_KINDS,
    apply_ai_draft,
    draft_out,
    extract_brief_text,
    generate_event_draft,
)
from app.services.client_service import project_access
from app.services.projects import get_owned_project

router = APIRouter(prefix="/projects", tags=["ai-assist"])
Db = Session

EventKind = Literal[
    "inquiry_questions",
    "feedback_scope_triage",
    "schedule_status_report",
    "billing_readiness_explain",
    "material_gap_check",
    "quote_draft",
    "meeting_notes_summary",
    "requirements_to_tasks",
]

MAX_BRIEF_BYTES = 10 * 1024 * 1024


class AiSettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ai_external_enabled: bool
    ai_call_budget: int = Field(default=20, ge=0, le=500)


class AiGenerateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event_kind: EventKind
    source_text: str | None = Field(default=None, max_length=12000)


class AiDraftUpdateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["edited", "dismissed"] | None = None
    summary: str | None = Field(default=None, max_length=2000)
    items: list[dict[str, Any]] | None = None


class AiDraftApplyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    selected_item_ids: list[str] | None = None


@router.get("/{pid}/ai/drafts")
def list_ai_drafts(
    pid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, Any]:
    p, _, _ = project_access(db, pid, user.id)
    is_owner = p.owner_id == user.id
    visible = [AiDraft.project_id == p.id]
    if not is_owner:
        visible.append(AiDraft.event_kind.not_in(PRIVATE_EVENT_KINDS))
    drafts = select(AiDraft).where(*visible).order_by(AiDraft.created_at.desc()).limit(30)
    # Count provider responses even when output validation required a rule-based draft.
    has_llm_usage = (AiDraft.mode == "llm") | AiDraft.model_id.not_in(("", "rule_fallback"))
    total, llm_calls, input_tokens, output_tokens, cost = db.execute(
        select(
            func.count(),
            func.count().filter(has_llm_usage),
            func.sum(AiDraft.input_tokens),
            func.sum(AiDraft.output_tokens),
            func.sum(AiDraft.estimated_cost_krw),
        ).where(*visible)
    ).one()
    return dict(
        ai_external_enabled=p.ai_external_enabled,
        ai_call_budget=p.ai_call_budget,
        ai_calls_used=p.ai_calls_used if is_owner else llm_calls,
        drafts=[draft_out(db, d) for d in db.scalars(drafts)],
        usage_summary=dict(
            total_drafts=total,
            llm_calls=llm_calls,
            fallback_calls=total - llm_calls,
            total_input_tokens=input_tokens or 0,
            total_output_tokens=output_tokens or 0,
            total_estimated_cost_krw=str(cost if cost is not None else Decimal("0")),
        ),
    )


@router.put("/{pid}/ai/settings")
def update_ai_settings(
    pid: UUID,
    body: AiSettingsIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    p, _, _ = project_access(db, pid, user.id, write=True)
    if p.owner_id != user.id:
        raise not_found("project")
    p.ai_external_enabled = body.ai_external_enabled
    p.ai_call_budget = body.ai_call_budget
    db.commit()
    return dict(
        ai_external_enabled=p.ai_external_enabled,
        ai_call_budget=p.ai_call_budget,
        ai_calls_used=p.ai_calls_used,
    )


@router.post("/{pid}/ai/drafts/generate", status_code=201)
def generate_draft(
    pid: UUID,
    body: AiGenerateIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    # Serialize generation against concurrent budget checks on the same project.
    p = get_owned_project(db, user.id, pid, lock=True)
    draft = generate_event_draft(db, p, user, body.event_kind, source_text=body.source_text)
    db.commit()
    return draft_out(db, draft)


@router.post("/{pid}/ai/extract-brief", status_code=201)
async def extract_brief_to_draft(
    pid: UUID,
    file: UploadFile | None = File(default=None),
    source_text: str | None = Form(default=None),
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """요구서·기획서 파일(PDF/DOCX/TXT/MD)이나 텍스트에서 칸반·달력 작업 초안을 추출한다."""
    parts: list[str] = []
    if file is not None and file.filename:
        raw = await file.read(MAX_BRIEF_BYTES + 1)
        if len(raw) > MAX_BRIEF_BYTES:
            raise AppError(413, "file_too_large", "요구서 파일은 10MB 이하로 올려 주세요.")
        try:
            extracted = extract_brief_text(file.filename, raw)
        except ValueError as exc:
            raise AppError(422, "unsupported_file_type", str(exc)) from exc
        except Exception as exc:
            raise AppError(
                422,
                "brief_extract_failed",
                "파일에서 글자를 읽지 못했어요. 다른 파일이나 텍스트로 시도해 주세요.",
            ) from exc
        if extracted:
            parts.append(extracted)
    if source_text and source_text.strip():
        parts.append(source_text.strip())
    combined = "\n".join(parts).strip()
    if not combined:
        raise AppError(422, "brief_empty", "분석할 요구서 파일이나 내용을 입력해 주세요.")
    p = get_owned_project(db, user.id, pid, lock=True)
    draft = generate_event_draft(db, p, user, "requirements_to_tasks", source_text=combined[:12000])
    db.commit()
    return draft_out(db, draft)


@router.patch("/{pid}/ai/drafts/{did}")
def update_draft(
    pid: UUID,
    did: UUID,
    body: AiDraftUpdateIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    p, _, _ = project_access(db, pid, user.id, write=True)
    if p.owner_id != user.id:
        raise not_found("project")
    d = db.scalar(select(AiDraft).where(AiDraft.id == did, AiDraft.project_id == p.id).with_for_update())
    if d is None:
        raise not_found("ai_draft")
    if d.status in ("applied", "dismissed"):
        raise conflict("ai_draft_closed", "이미 반영되거나 닫힌 초안입니다.")
    if body.summary is not None:
        d.summary = body.summary
    if body.items is not None:
        d.items = body.items
    if body.status is not None:
        d.status = body.status
    db.commit()
    return draft_out(db, d)


@router.post("/{pid}/ai/drafts/{did}/apply")
def apply_draft_endpoint(
    pid: UUID,
    did: UUID,
    body: AiDraftApplyIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    # Scope changes take the project lock before updating the active version.
    p = get_owned_project(db, user.id, pid, lock=True)
    d = db.scalar(select(AiDraft).where(AiDraft.id == did, AiDraft.project_id == p.id).with_for_update())
    if d is None:
        raise not_found("ai_draft")
    res = apply_ai_draft(db, p, d, user, body.selected_item_ids)
    db.commit()
    return res
