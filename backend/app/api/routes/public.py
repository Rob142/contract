"""가입 없는 클라이언트용 공개 API. 인증 의존성을 쓰지 않고 공유 링크 토큰만으로 접근한다.

응답은 services.sharing의 허용 목록 스키마만 쓴다. 토큰이 없거나 폐기·만료되면 모두 404다.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.routes.attachments import stream_file
from app.core.errors import AppError, not_found
from app.core.rate_limit import SlidingWindowLimiter
from app.core.storage import FileStorage, get_storage
from app.db.models import Attachment, Invoice, Project, ShareLink, StoredFile, Task, TaskFeedback
from app.db.session import get_db
from app.schemas.sharing import (
    AckIn,
    DraftChoiceOut,
    DraftChooseIn,
    FeedbackIn,
    FeedbackOut,
    PhotoCatalogOut,
    PinsIn,
    PublicProject,
    RevisionRequestIn,
    RevisionRequestOut,
    SelectionIn,
    SelectionPreview,
    SelectionState,
)
from app.services.deal_engine import require_work_open
from app.services.documents import invoice_pdf
from app.services.drafts import (
    IMAGE_TYPES,
    choose_draft,
    pin_summary,
    pin_target,
    save_pins,
)
from app.services.photo import (
    add_selection,
    catalog_files,
    get_preview_file,
    resolve_selection,
    selection_state,
)
from app.services.sharing import (
    add_revision_request,
    build_public_project,
    clean_name,
    public_attachment_filter,
    public_task_filter,
    require_feedback_allowed,
    resolve_link,
    touch_link,
)


def public_headers(response: Response) -> None:
    """토큰이 주소에 있으므로 검색엔진·캐시·리퍼러로 새지 않게 한다."""
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"


_write_limiter = SlidingWindowLimiter(max_attempts=30, window_seconds=60)
_read_limiter = SlidingWindowLimiter(max_attempts=300, window_seconds=60)
_view_event_limiter = SlidingWindowLimiter(max_attempts=1, window_seconds=60)


def get_write_limiter() -> SlidingWindowLimiter:
    return _write_limiter


def get_read_limiter() -> SlidingWindowLimiter:
    return _read_limiter


def get_view_event_limiter() -> SlidingWindowLimiter:
    return _view_event_limiter


def limit_reads(request: Request) -> None:
    ip = request.client.host if request.client else "unknown"
    if request.method == "GET" and not get_read_limiter().allow_and_record(ip):
        raise AppError(429, "too_many_requests", "too many requests; try again later")


router = APIRouter(
    prefix="/public/p/{token}", tags=["public"],
    dependencies=[Depends(public_headers), Depends(limit_reads)],
)


def _write_link(token: str, db: Session) -> ShareLink:
    link = resolve_link(db, token, lock_project=True)
    if not get_write_limiter().allow_and_record(str(link.id)):
        raise AppError(429, "too_many_requests", "too many requests; try again later")
    return link


def _require_project_open(db: Session, link: ShareLink) -> Project:
    project = db.get(Project, link.project_id, populate_existing=True)
    if project is None:
        raise not_found("share link")
    if project.status != "active":
        raise AppError(409, "project_closed", "the project is closed")
    require_work_open(project)
    return project


def _task_of(db: Session, link: ShareLink, task_id: UUID) -> Task:
    task = db.execute(
        select(Task).where(
            Task.id == task_id, Task.project_id == link.project_id, public_task_filter(link.project_id)
        )
    ).scalar_one_or_none()
    if task is None:
        raise not_found("task")
    return task


@router.get("", response_model=PublicProject)
def read_project(
    token: str,
    request: Request,
    record: bool = Query(default=True),
    db: Session = Depends(get_db),
) -> PublicProject:
    link = resolve_link(db, token)
    if record:
        ip = request.client.host if request.client else "unknown"
        if get_view_event_limiter().allow_and_record(f"{ip}|{link.id}|open"):
            link = resolve_link(db, token, lock_project=True)
            touch_link(db, link, "open", None)
            db.commit()
    project = build_public_project(db, link)
    deliverables = project.deliverables + [a for task in project.tasks for a in task.deliverables]
    if deliverables:
        memos = {
            attachment_id: memo
            for attachment_id, memo in db.execute(
                select(Attachment.id, Attachment.memo).where(
                    Attachment.id.in_([a.id for a in deliverables]),
                    Attachment.kind == "deliverable",
                    public_attachment_filter(link.project_id, link.owner_id),
                )
            )
        }
        for attachment in deliverables:
            attachment.memo = memos.get(attachment.id)
    return project


@router.post("/tasks/{task_id}/ack", status_code=204)
def acknowledge_task(
    token: str, task_id: UUID, body: AckIn, db: Session = Depends(get_db)
) -> None:
    link = _write_link(token, db)
    _task_of(db, link, task_id)
    touch_link(db, link, "stage_ack", body.viewer_name, task_id)
    db.commit()


@router.post("/tasks/{task_id}/feedback", status_code=201, response_model=FeedbackOut)
def add_feedback(
    token: str, task_id: UUID, body: FeedbackIn, db: Session = Depends(get_db)
) -> TaskFeedback:
    link = _write_link(token, db)
    task = _task_of(db, link, task_id)
    require_feedback_allowed(link)
    _require_project_open(db, link)
    row = TaskFeedback(
        project_id=link.project_id,
        task_id=task.id,
        author_role="client",
        author_name=clean_name(body.author_name),
        body=body.body.strip(),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.post("/revision-requests", status_code=201, response_model=RevisionRequestOut)
def request_revision(
    token: str, body: RevisionRequestIn, db: Session = Depends(get_db)
) -> RevisionRequestOut:
    """수정 요청을 받는다. 포함 횟수를 넘겨도 기록은 받고 over_limit만 표시한다."""
    link = _write_link(token, db)
    if body.task_id is not None:
        _task_of(db, link, body.task_id)
    require_feedback_allowed(link)
    _require_project_open(db, link)
    row = add_revision_request(db, link.project_id, body.body, clean_name(body.requester_name), body.task_id)
    db.commit()
    db.refresh(row)
    return RevisionRequestOut.model_validate(row)


@router.post("/selections", status_code=201, response_model=SelectionState)
def send_selection(
    token: str, body: SelectionIn, db: Session = Depends(get_db)
) -> SelectionState:
    """사진 셀렉 번호를 받는다. 다시 보내면 새 셀렉이 현재 셀렉이 된다 (이전 것은 기록으로 남는다)."""
    link = _write_link(token, db)
    require_feedback_allowed(link)
    _require_project_open(db, link)
    add_selection(
        db,
        link.project_id,
        body.raw,
        clean_name(body.requester_name),
        body.note,
        body.expected_file_ids,
        body.confirm_overage,
    )
    db.commit()
    project = db.execute(select(Project).where(Project.id == link.project_id)).scalar_one()
    return selection_state(db, project, with_history=False)


@router.get("/photo-sources", response_model=PhotoCatalogOut)
def public_photo_sources(token: str, db: Session = Depends(get_db)) -> dict:
    link = resolve_link(db, token)
    require_feedback_allowed(link)
    return {"files": catalog_files(db, link.project_id)}


@router.get("/photo-sources/{source_id}/preview", response_class=StreamingResponse)
def public_photo_preview(
    token: str,
    source_id: UUID,
    db: Session = Depends(get_db),
    storage: FileStorage = Depends(get_storage),
) -> StreamingResponse:
    link = resolve_link(db, token)
    require_feedback_allowed(link)
    stored = get_preview_file(db, link.project_id, source_id)
    return stream_file(stored, storage, download=False)


@router.post("/selections/preview", response_model=SelectionPreview)
def preview_selection(
    token: str, body: SelectionIn, db: Session = Depends(get_db)
) -> SelectionPreview:
    link = _write_link(token, db)
    require_feedback_allowed(link)
    project = _require_project_open(db, link)
    return resolve_selection(db, project, body.raw)


@router.post("/drafts/{attachment_id}/choose", status_code=201, response_model=DraftChoiceOut)
def choose(
    token: str, attachment_id: UUID, body: DraftChooseIn, db: Session = Depends(get_db)
) -> DraftChoiceOut:
    """ "이 시안으로 진행". 다시 고르면 새 선택이 현재 선택이 된다 (이전 선택은 기록으로 남는다)."""
    link = _write_link(token, db)
    require_feedback_allowed(link)
    _require_project_open(db, link)
    row = choose_draft(
        db, link.project_id, attachment_id, clean_name(body.requester_name), body.note,
        attachment_filter=public_attachment_filter(link.project_id, link.owner_id),
    )
    db.commit()
    db.refresh(row)
    return DraftChoiceOut.model_validate(row, from_attributes=True)


@router.post("/drafts/{attachment_id}/pins", status_code=201, response_model=RevisionRequestOut)
def send_pins(
    token: str, attachment_id: UUID, body: PinsIn, db: Session = Depends(get_db)
) -> RevisionRequestOut:
    """시안 이미지에 찍은 핀 묶음을 수정 요청 하나로 기록한다."""
    link = _write_link(token, db)
    require_feedback_allowed(link)
    _require_project_open(db, link)
    att = pin_target(
        db, link.project_id, attachment_id, public_attachment_filter(link.project_id, link.owner_id)
    )
    name = clean_name(body.requester_name)
    req = add_revision_request(db, link.project_id, pin_summary(att.title, body.pins), name, att.task_id)
    save_pins(db, att, body.pins, name, req.id)
    db.commit()
    db.refresh(req)
    return RevisionRequestOut.model_validate(req)


@router.get("/attachments/{attachment_id}/file", response_class=StreamingResponse)
def download_deliverable(
    token: str,
    attachment_id: UUID,
    request: Request,
    preview: bool = Query(default=False),
    db: Session = Depends(get_db),
    storage: FileStorage = Depends(get_storage),
) -> StreamingResponse:
    """결과물·시안 파일만 내려받을 수 있다. 증빙·기타 첨부는 클라이언트에게 열지 않는다.

    preview=true면 시안·결과물 이미지를 화면에 바로 보여 준다 (내려받기 기록은 남기지 않는다).
    """
    link = resolve_link(db, token, lock_project=True)
    att = db.execute(
        select(Attachment).where(
            Attachment.id == attachment_id,
            public_attachment_filter(link.project_id, link.owner_id),
            Attachment.kind.in_(("deliverable", "draft")),
        )
    ).scalar_one_or_none()
    stored = db.get(StoredFile, att.file_id) if att and att.file_id else None
    if stored is None or stored.deleted_at is not None or stored.owner_id != link.owner_id:
        raise not_found("file")
    if preview and stored.mime_type in IMAGE_TYPES:
        db.commit()
        return stream_file(stored, storage, download=False)
    ip = request.client.host if request.client else "unknown"
    if get_view_event_limiter().allow_and_record(f"{ip}|{link.id}|deliverable|{attachment_id}"):
        touch_link(db, link, "deliverable", None)
    db.commit()
    return stream_file(stored, storage, download=True)


@router.get("/invoices/{invoice_id}/pdf")
def download_public_invoice_pdf(
    token: str,
    invoice_id: UUID,
    db: Session = Depends(get_db),
) -> Response:
    """인보이스 공개가 켜진 공유 링크에서 발행된 인보이스 PDF를 내려받는다."""
    link = resolve_link(db, token)
    if not link.show_invoices:
        raise not_found("invoice")
    invoice = db.execute(
        select(Invoice).where(
            Invoice.id == invoice_id,
            Invoice.project_id == link.project_id,
            Invoice.status == "issued",
        )
    ).scalar_one_or_none()
    if invoice is None or not invoice.snapshot or not invoice.invoice_no:
        raise not_found("invoice")
    content = invoice_pdf(invoice.invoice_no, invoice.issue_date, invoice.due_date, invoice.snapshot)
    return Response(
        content=content,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{invoice.invoice_no}.pdf"',
            "X-Content-Type-Options": "nosniff",
        },
    )
