"""Stage 3: Event-driven HITL AI routes (/api/v1/projects/{pid}/ai/...)."""

from __future__ import annotations

from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.errors import not_found
from app.db.models import AiDraft, User
from app.db.session import get_db
from app.services.ai_assist import apply_ai_draft, draft_out, generate_event_draft
from app.services.client_service import project_access

router = APIRouter(prefix="/projects", tags=["ai-assist"])
Db = Session

EventKind = Literal[
    "inquiry_questions",
    "feedback_scope_triage",
    "schedule_status_report",
    "billing_readiness_explain",
]


class AiSettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ai_external_enabled: bool
    ai_call_budget: int = Field(default=20, ge=0, le=500)


class AiGenerateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    event_kind: EventKind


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
    drafts = list(
        db.scalars(
            select(AiDraft).where(AiDraft.project_id == p.id).order_by(AiDraft.created_at.desc()).limit(30)
        )
    )
    return dict(
        ai_external_enabled=p.ai_external_enabled,
        ai_call_budget=p.ai_call_budget,
        ai_calls_used=p.ai_calls_used,
        drafts=[draft_out(db, d) for d in drafts],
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
    p, _, _ = project_access(db, pid, user.id, write=True)
    if p.owner_id != user.id:
        raise not_found("project")
    draft = generate_event_draft(db, p, user, body.event_kind)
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
    d = db.get(AiDraft, did)
    if d is None or d.project_id != p.id:
        raise not_found("ai_draft")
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
    p, _, _ = project_access(db, pid, user.id, write=True)
    if p.owner_id != user.id:
        raise not_found("project")
    d = db.get(AiDraft, did)
    if d is None or d.project_id != p.id:
        raise not_found("ai_draft")
    res = apply_ai_draft(db, p, d, user, body.selected_item_ids)
    db.commit()
    return res
