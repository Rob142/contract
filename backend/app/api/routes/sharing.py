"""프리랜서용: 공유 링크 관리, 피드백, 확인 기록, 수정 요청 카운터, 단계 템플릿."""

from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.routes.attachments import stream_file
from app.core.audit import record_audit
from app.core.clock import now_utc
from app.core.errors import AppError, not_found
from app.core.storage import FileStorage, get_storage
from app.db.models import ExtraQuote, ImagePin, Project, RevisionRequest, TaskFeedback, User, ViewEvent
from app.db.session import get_db
from app.schemas.sharing import (
    DraftBoard,
    ExtraQuoteIn,
    ExtraQuoteOut,
    FeedbackIn,
    FeedbackOut,
    JobTemplateOut,
    PhotoCatalogIn,
    PhotoCatalogOut,
    PinOut,
    PinUpdate,
    RevisionExcludeIn,
    RevisionGroupIn,
    RevisionState,
    SelectionState,
    ShareLinkOut,
    ShareLinkState,
    ShareLinkUpdate,
    ViewEventOut,
)
from app.services.deal_engine import require_unused_change_source, require_work_open
from app.services.drafts import draft_board
from app.services.invoices import require_billing_open
from app.services.photo import (
    attach_preview_files,
    catalog_files,
    get_preview_file,
    save_catalog,
    selection_state,
)
from app.services.projects import get_owned_project, get_owned_task
from app.services.sharing import (
    active_link,
    add_revision_request,
    create_link,
    link_out,
    recompute_over_limit,
    revision_state,
)
from app.services.templates import JOB_TEMPLATES

router = APIRouter(tags=["sharing"])


@router.get("/job-templates", response_model=list[JobTemplateOut])
def job_templates(user: User = Depends(get_current_user)) -> list[JobTemplateOut]:
    return [JobTemplateOut(job_type=k, steps=v) for k, v in JOB_TEMPLATES.items()]  # type: ignore[arg-type]


# ---------------------------------------------------------------- 공유 링크
@router.get("/projects/{project_id}/share-link", response_model=ShareLinkState)
def read_share_link(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> ShareLinkState:
    get_owned_project(db, user.id, project_id)
    link = active_link(db, project_id)
    return ShareLinkState(link=link_out(link) if link else None)


@router.post("/projects/{project_id}/share-link", status_code=201, response_model=ShareLinkOut)
def create_share_link(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> ShareLinkOut:
    """토큰 원문은 이 응답에서만 볼 수 있다. 이미 링크가 있으면 재발급을 써야 한다."""
    project = get_owned_project(db, user.id, project_id, lock=True)
    if active_link(db, project.id) is not None:
        raise AppError(409, "share_link_exists", "a share link already exists; regenerate it instead")
    link, token = create_link(db, user.id, project.id)
    record_audit(
        db, actor_id=user.id, action="share_link.create", target_type="project", target_id=project.id
    )
    db.commit()
    db.refresh(link)
    return link_out(link, token)


@router.post("/projects/{project_id}/share-link/regenerate", status_code=201, response_model=ShareLinkOut)
def regenerate_share_link(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> ShareLinkOut:
    project = get_owned_project(db, user.id, project_id, lock=True)
    old = active_link(db, project.id)
    show_invoices, allow_feedback = (old.show_invoices, old.allow_feedback) if old else (False, True)
    if old is not None:
        old.revoked_at = now_utc()
        db.flush()
    link, token = create_link(db, user.id, project.id)
    link.show_invoices, link.allow_feedback = show_invoices, allow_feedback
    record_audit(
        db, actor_id=user.id, action="share_link.regenerate", target_type="project", target_id=project.id
    )
    db.commit()
    db.refresh(link)
    return link_out(link, token)


@router.patch("/projects/{project_id}/share-link", response_model=ShareLinkOut)
def update_share_link(
    project_id: UUID,
    body: ShareLinkUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ShareLinkOut:
    get_owned_project(db, user.id, project_id, lock=True)
    link = active_link(db, project_id)
    if link is None:
        raise not_found("share link")
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(link, field, value)
    db.commit()
    db.refresh(link)
    return link_out(link)


@router.delete("/projects/{project_id}/share-link", status_code=204, response_class=Response)
def revoke_share_link(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> None:
    get_owned_project(db, user.id, project_id, lock=True)
    link = active_link(db, project_id)
    if link is None:
        raise not_found("share link")
    link.revoked_at = now_utc()
    record_audit(
        db, actor_id=user.id, action="share_link.revoke", target_type="project", target_id=project_id
    )
    db.commit()


# ---------------------------------------------------------------- 피드백·확인 기록
@router.get("/projects/{project_id}/feedback", response_model=list[FeedbackOut])
def list_feedback(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[TaskFeedback]:
    get_owned_project(db, user.id, project_id)
    return list(
        db.execute(
            select(TaskFeedback)
            .where(TaskFeedback.project_id == project_id)
            .order_by(TaskFeedback.created_at)
        ).scalars()
    )


@router.post("/tasks/{task_id}/feedback", status_code=201, response_model=FeedbackOut)
def add_feedback(
    task_id: UUID, body: FeedbackIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> TaskFeedback:
    task = get_owned_task(db, user.id, task_id)
    row = TaskFeedback(
        project_id=task.project_id,
        task_id=task.id,
        author_role="freelancer",
        author_name=user.issuer_name or user.name,
        body=body.body.strip(),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.post(
    "/projects/{project_id}/feedback/{feedback_id}/to-revision",
    status_code=201,
    response_model=RevisionState,
)
def convert_feedback_to_revision(
    project_id: UUID,
    feedback_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RevisionState:
    """클라이언트 피드백을 미분류 수정 의견으로 등록한다."""
    project = get_owned_project(db, user.id, project_id)
    fb = db.execute(
        select(TaskFeedback).where(
            TaskFeedback.id == feedback_id,
            TaskFeedback.project_id == project.id,
            TaskFeedback.author_role == "client",
        )
    ).scalar_one_or_none()
    if fb is None:
        raise not_found("feedback")
    add_revision_request(db, project.id, fb.body, fb.author_name, fb.task_id)
    record_audit(
        db,
        actor_id=user.id,
        action="feedback.to_revision",
        target_type="task_feedback",
        target_id=fb.id,
        project_id=str(project.id),
    )
    db.commit()
    return revision_state(db, project)


@router.get("/projects/{project_id}/view-events", response_model=list[ViewEventOut])
def list_view_events(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[ViewEvent]:
    get_owned_project(db, user.id, project_id)
    return list(
        db.execute(
            select(ViewEvent)
            .where(ViewEvent.project_id == project_id)
            .order_by(ViewEvent.created_at.desc())
            .limit(200)
        ).scalars()
    )


# ---------------------------------------------------------------- 시안 보드·핀 피드백
@router.get("/projects/{project_id}/drafts", response_model=DraftBoard)
def read_drafts(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> DraftBoard:
    """시안 목록(핀 포함)과 고객의 시안 선택 (가장 최근 것 + 이전 기록)."""
    project = get_owned_project(db, user.id, project_id)
    return draft_board(db, project.id, with_history=True)


@router.patch("/pins/{pin_id}", response_model=PinOut)
def update_pin(
    pin_id: UUID, body: PinUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> PinOut:
    """핀을 "반영 완료"로 표시하거나 되돌린다."""
    pin = db.execute(
        select(ImagePin)
        .join(Project, Project.id == ImagePin.project_id)
        .where(ImagePin.id == pin_id, Project.owner_id == user.id)
    ).scalar_one_or_none()
    if pin is None:
        raise not_found("pin")
    pin.resolved_at = now_utc() if body.resolved else None
    db.commit()
    board = draft_board(db, pin.project_id, with_history=False)
    return next(p for d in board.drafts for p in d.pins if p.id == pin.id)


# ---------------------------------------------------------------- 사진 셀렉
@router.get("/projects/{project_id}/photo-sources", response_model=PhotoCatalogOut)
def read_photo_sources(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> dict:
    get_owned_project(db, user.id, project_id)
    return {"files": catalog_files(db, project_id)}


@router.put("/projects/{project_id}/photo-sources", response_model=PhotoCatalogOut)
def update_photo_sources(
    project_id: UUID,
    body: PhotoCatalogIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = get_owned_project(db, user.id, project_id, lock=True)
    files = save_catalog(db, project, body.raw)
    db.commit()
    return {"files": files}


@router.post("/projects/{project_id}/photo-sources/previews", status_code=201, response_model=PhotoCatalogOut)
def upload_photo_previews(
    project_id: UUID,
    files: list[UploadFile] = File(...),
    source: str = Form(default="원본", max_length=120),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    storage: FileStorage = Depends(get_storage),
) -> dict:
    """셀렉용 경량 미리보기 이미지를 올려 원본 카탈로그에 연결한다."""
    project = get_owned_project(db, user.id, project_id, lock=True)
    try:
        updated, replaced_keys = attach_preview_files(db, project, user.id, source, files, storage)
        db.commit()
    except Exception:
        db.rollback()
        raise
    for key in replaced_keys:
        storage.delete(key)
    return {"files": updated}


@router.get("/projects/{project_id}/photo-sources/{source_id}/preview", response_class=StreamingResponse)
def read_photo_preview(
    project_id: UUID,
    source_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    storage: FileStorage = Depends(get_storage),
) -> StreamingResponse:
    get_owned_project(db, user.id, project_id)
    stored = get_preview_file(db, project_id, source_id)
    return stream_file(stored, storage, download=False)


@router.get("/projects/{project_id}/selection", response_model=SelectionState)
def read_selection(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> SelectionState:
    """고객이 보낸 셀렉 번호 (가장 최근 것 + 이전 기록)."""
    return selection_state(db, get_owned_project(db, user.id, project_id), with_history=True)


# ---------------------------------------------------------------- 수정 요청 카운터
@router.get("/projects/{project_id}/revisions", response_model=RevisionState)
def read_revisions(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> RevisionState:
    return revision_state(db, get_owned_project(db, user.id, project_id))


def _owned_request(db: Session, owner_id: UUID, request_id: UUID) -> RevisionRequest:

    req = db.execute(
        select(RevisionRequest)
        .join(Project, Project.id == RevisionRequest.project_id)
        .where(RevisionRequest.id == request_id, Project.owner_id == owner_id)
    ).scalar_one_or_none()
    if req is None:
        raise not_found("revision request")
    return req


@router.post("/revision-requests/{request_id}/exclude", response_model=RevisionState)
def exclude_request(
    request_id: UUID,
    body: RevisionExcludeIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RevisionState:
    """카운트에서 뺀다(사유 필수). 요청 기록 자체는 남는다."""
    req = _owned_request(db, user.id, request_id)
    project = get_owned_project(db, user.id, req.project_id)
    if req.excluded_at is None:
        req.excluded_at = now_utc()
        req.excluded_reason = body.reason.strip()
        recompute_over_limit(db, project)
        record_audit(
            db,
            actor_id=user.id,
            action="revision_request.exclude",
            target_type="revision_request",
            target_id=req.id,
        )
        db.commit()
    return revision_state(db, project)


@router.post("/projects/{project_id}/revision-rounds", response_model=RevisionState)
def group_revision_round(
    project_id: UUID,
    body: RevisionGroupIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RevisionState:
    """Count selected pending opinions as one agreed revision round."""
    project = get_owned_project(db, user.id, project_id, lock=True)
    request_ids = set(body.request_ids)
    if len(request_ids) != len(body.request_ids):
        raise AppError(422, "duplicate_requests", "같은 의견을 두 번 선택할 수 없습니다")
    requests = list(db.scalars(
        select(RevisionRequest).where(
            RevisionRequest.project_id == project_id,
            RevisionRequest.id.in_(request_ids),
        ).with_for_update()
    ))
    if len(requests) != len(request_ids):
        raise not_found("revision request")
    if any(req.excluded_at is not None or req.round_no is not None for req in requests):
        raise AppError(409, "revision_already_classified", "이미 정리한 의견이 포함되어 있습니다")
    next_round = (db.scalar(
        select(func.max(RevisionRequest.round_no)).where(RevisionRequest.project_id == project_id)
    ) or 0) + 1
    for req in requests:
        req.round_no = next_round
    recompute_over_limit(db, project)
    record_audit(
        db, actor_id=user.id, action="revision_round.group",
        target_type="project", target_id=project_id,
        round_no=next_round, request_ids=[str(request_id) for request_id in body.request_ids],
    )
    db.commit()
    return revision_state(db, project)


@router.post("/projects/{project_id}/extra-quotes", status_code=201, response_model=ExtraQuoteOut)
def create_extra_quote(
    project_id: UUID,
    body: ExtraQuoteIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExtraQuote:
    project = get_owned_project(db, user.id, project_id, lock=True)
    require_work_open(project)
    require_billing_open(project)
    if body.revision_request_id is not None:
        if _owned_request(db, user.id, body.revision_request_id).project_id != project_id:
            raise not_found("revision request")
        require_unused_change_source(db, project_id, "revision_request", body.revision_request_id)
    quote = ExtraQuote(
        owner_id=user.id,
        project_id=project_id,
        revision_request_id=body.revision_request_id,
        title=body.title.strip(),
        description=(body.description or "").strip() or None,
        amount=body.amount,
    )
    db.add(quote)
    db.commit()
    db.refresh(quote)
    return quote
