"""Stage 3: Event-driven HITL AI routes (/api/v1/projects/{pid}/ai/...)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from functools import lru_cache
from typing import Annotated, Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Request, UploadFile
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.errors import AppError, conflict, not_found
from app.core.rate_limit import SlidingWindowLimiter
from app.core.upload_limit import MAX_BRIEF_BYTES
from app.db.models import AiDraft, Client, Project, Task, User
from app.db.session import get_db
from app.schemas.common import JobType, Won
from app.services.ai_assist import (
    AiProjectDraftOut,
    apply_ai_draft,
    draft_out,
    extract_brief_text,
    generate_event_draft,
    generate_project_draft_from_brief,
)
from app.services.ai_chat import answer_manager_question
from app.services.ai_credits import get_credit_summary
from app.services.client_service import project_access
from app.services.contracts import latest_text_version
from app.services.projects import get_owned_client, get_owned_project

router = APIRouter(prefix="/projects", tags=["ai-assist"])
ai_router = APIRouter(prefix="/ai", tags=["ai-assist"])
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

_BRIEF_EXTENSIONS = (".pdf", ".docx", ".txt", ".md")
_BRIEF_EXTRACT_FAILED = "파일에서 글자를 읽지 못했어요. 다른 파일이나 텍스트로 시도해 주세요."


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


class AiProjectDraftApplyTaskIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]
    due_date: date | None = None
    memo: str | None = Field(default=None, max_length=1000)


class AiProjectDraftApplyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    client_id: UUID | None = None
    client_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=100)] | None = None
    job_type: JobType | None = None
    due_date: date | None = None
    contract_amount: Won = Field(default=Decimal(0))
    tasks: list[AiProjectDraftApplyTaskIn] = Field(default_factory=list, max_length=30)


class AiProjectDraftApplyOut(BaseModel):
    project_id: UUID
    project_name: str
    client_name: str
    created_task_ids: list[UUID]
    dated_task_count: int
    href: str


@router.get("/{pid}/ai/drafts")
def list_ai_drafts(
    pid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, Any]:
    p, _, _ = project_access(db, pid, user.id)
    is_owner = p.owner_id == user.id
    # Suggestions can contain private inputs, generated text, and manually edited content.
    # The explicit apply action publishes messages through the project conversation.
    visible = [AiDraft.project_id == p.id, AiDraft.created_by == user.id]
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
    p = get_owned_project(db, user.id, pid)
    draft = generate_event_draft(db, p, user, body.event_kind, source_text=body.source_text)
    db.commit()
    return draft_out(db, draft)


@router.post("/{pid}/ai/extract-brief", status_code=201)
def extract_brief_to_draft(
    pid: UUID,
    file: UploadFile | None = File(default=None),
    source_text: str | None = Form(default=None),
    from_contract: bool = Form(default=False),
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """요구서·기획서 파일(PDF/DOCX/TXT/MD)이나 텍스트에서 칸반·달력 작업 초안을 추출한다."""
    p = get_owned_project(db, user.id, pid)
    if from_contract:
        if file is not None or (source_text and source_text.strip()):
            raise AppError(422, "brief_source_conflict", "계약서와 별도 요구서는 각각 가져와 주세요.")
        contract_text = latest_text_version(db, p.contract_version_id) if p.contract_version_id else None
        if contract_text is None:
            raise conflict("contract_not_reviewable", "연결된 계약서의 원문을 읽을 수 없어요.")
        draft = generate_event_draft(db, p, user, "requirements_to_tasks", contract_text=contract_text)
        db.commit()
        return draft_out(db, draft)
    parts: list[str] = []
    if extracted := _read_brief_file(file):
        parts.append(extracted)
    if source_text and source_text.strip():
        parts.append(source_text.strip())
    combined = "\n".join(parts).strip()
    if not combined:
        raise AppError(422, "brief_empty", "분석할 요구서 파일이나 내용을 입력해 주세요.")
    draft = generate_event_draft(db, p, user, "requirements_to_tasks", source_text=combined[:12000])
    db.commit()
    return draft_out(db, draft)


def _read_brief_file(file: UploadFile | None, *, project_draft: bool = False) -> str:
    if file is None or not file.filename:
        return ""
    raw = file.file.read(MAX_BRIEF_BYTES + 1)
    if len(raw) > MAX_BRIEF_BYTES:
        raise AppError(413, "file_too_large", "요구서 파일은 10MB 이하로 올려 주세요.")
    if project_draft and not file.filename.lower().endswith(_BRIEF_EXTENSIONS):
        raise AppError(
            422, "unsupported_file_type",
            "지원하지 않는 파일 형식입니다. PDF, DOCX, TXT, MD 파일만 올릴 수 있어요.",
        )
    try:
        return extract_brief_text(file.filename, raw)
    except Exception as exc:
        if not project_draft and isinstance(exc, ValueError):
            raise AppError(422, "unsupported_file_type", str(exc)) from exc
        raise AppError(422, "brief_extract_failed", _BRIEF_EXTRACT_FAILED) from exc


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


class AiCreditLedgerItemOut(BaseModel):
    id: str
    delta: int
    balance_after: int
    action_kind: str
    label: str
    project_id: str | None = None
    note: str
    created_at: str


class AiCreditSummaryOut(BaseModel):
    balance: int
    initial_grant: int
    costs: dict[str, int]
    has_server_ai: bool
    active_model: str | None = None
    using_personal_key: bool
    ledger: list[AiCreditLedgerItemOut]


class AiChatHistoryItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: str = Field(..., min_length=1, max_length=2000)


class AiChatIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message: str = Field(..., min_length=1, max_length=2000)
    project_id: UUID | None = None
    history: list[AiChatHistoryItem] = Field(default_factory=list, max_length=12)


class AiChatLinkOut(BaseModel):
    label: str
    href: str


class AiChatActionOut(BaseModel):
    type: Literal["create_calendar_event", "create_task"]
    id: str
    title: str
    date: str | None = None
    time: str | None = None
    memo: str | None = None
    project_id: str | None = None
    href: str
    created: bool


class AiChatOut(BaseModel):
    reply: str
    mode: Literal["llm", "rule_fallback"]
    model_id: str
    credits_used: int
    credits_remaining: int
    links: list[AiChatLinkOut]
    executed_actions: list[AiChatActionOut] = Field(default_factory=list)


@ai_router.get("/credits", response_model=AiCreditSummaryOut)
def read_ai_credits(
    user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> AiCreditSummaryOut:
    return AiCreditSummaryOut.model_validate(get_credit_summary(db, user))


@ai_router.post("/project-draft", response_model=AiProjectDraftOut)
def create_project_draft(
    request: Request,
    file: UploadFile | None = File(default=None),
    source_text: str | None = Form(default=None),
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> AiProjectDraftOut:
    _claim_chat_request(request, user)
    file_text = _read_brief_file(file, project_draft=True)
    if not file_text.strip():
        if file is not None and file.filename:
            raise AppError(422, "brief_extract_failed", _BRIEF_EXTRACT_FAILED)
        if not (source_text and source_text.strip()):
            raise AppError(422, "brief_empty", "분석할 요구서 파일이나 내용을 입력해 주세요.")
    return generate_project_draft_from_brief(
        db, user, source_text=source_text, file_text=file_text,
        filename=(file.filename or None) if file else None,
    )


@ai_router.post("/project-draft/apply", status_code=201, response_model=AiProjectDraftApplyOut)
def apply_project_draft(
    body: AiProjectDraftApplyIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> AiProjectDraftApplyOut:
    _claim_chat_request(request, user)
    if body.client_id is not None:
        client = get_owned_client(db, user.id, body.client_id)
    else:
        # Serialize draft applies for this owner so simultaneous applies reuse the same client.
        db.execute(select(User.id).where(User.id == user.id).with_for_update())
        client_suffix = " 클라이언트"
        client_name = body.client_name or f"{body.name[:100 - len(client_suffix)].rstrip()}{client_suffix}"
        existing_client = db.scalar(
            select(Client).where(Client.owner_id == user.id, Client.name == client_name)
            .order_by(Client.created_at, Client.id).limit(1)
        )
        if existing_client is None:
            client = Client(owner_id=user.id, name=client_name)
            db.add(client)
            db.flush()
        else:
            client = existing_client

    project = Project(
        owner_id=user.id, client_id=client.id, name=body.name,
        job_type=body.job_type or user.job_type or "other", due_date=body.due_date,
        contract_amount=body.contract_amount, status="active",
    )
    db.add(project)
    db.flush()
    tasks = [
        Task(
            project_id=project.id, title=item.title, status="todo", position=number * 1000,
            due_date=item.due_date, memo=item.memo, source="manual", source_note="공자 AI 요구서 생성",
        )
        for number, item in enumerate(body.tasks, start=1)
    ]
    db.add_all(tasks)
    db.flush()
    result = AiProjectDraftApplyOut(
        project_id=project.id, project_name=project.name, client_name=client.name,
        created_task_ids=[task.id for task in tasks],
        dated_task_count=sum(task.due_date is not None for task in tasks),
        href=f"/projects/{project.id}",
    )
    db.commit()
    return result


@ai_router.post("/chat", response_model=AiChatOut)
def chat_with_ai_manager(
    body: AiChatIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> AiChatOut:
    _claim_chat_request(request, user)
    result = answer_manager_question(
        db,
        user,
        message=body.message,
        project_id=body.project_id,
        history=[item.model_dump() for item in body.history],
    )
    db.commit()
    return AiChatOut.model_validate(result)


def _claim_chat_request(request: Request, user: User) -> None:
    settings = get_settings()
    client_ip = request.client.host if request.client else "unknown"
    if get_chat_limiter().claim(
        (f"user:{user.id}", settings.ai_chat_user_max_attempts),
        (f"ip:{client_ip}", settings.ai_chat_ip_max_attempts),
    ) is None:
        raise AppError(429, "too_many_requests", "AI 질문이 너무 많아요. 잠시 후 다시 시도해 주세요.")


@lru_cache
def get_chat_limiter() -> SlidingWindowLimiter:
    return SlidingWindowLimiter(get_settings().ai_chat_user_max_attempts, 60)
