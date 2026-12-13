"""첨부: 단계 결과물 링크·파일과 외부 증빙. 모든 접근은 소유권 확인 후에만 한다."""

import mimetypes
import os
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import date
from decimal import Decimal
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.audit import record_audit
from app.core.config import get_settings
from app.core.errors import AppError, not_found
from app.core.file_validation import validate_app_package, validate_attachment_bytes
from app.core.storage import (
    FileStorage,
    FileTooLargeError,
    enforce_user_storage_quota,
    get_storage,
)
from app.db.models import Attachment, ImagePin, Invoice, StoredFile, User
from app.db.session import get_db
from app.schemas.sharing import (
    AttachmentKind,
    AttachmentOut,
    AttachmentUpdate,
    DocType,
    LinkAttachmentIn,
)
from app.services.projects import get_owned_project, get_owned_task

router = APIRouter(tags=["attachments"])

ALLOWED_EXTENSIONS = {
    ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".zip", ".mp4", ".mov", ".mp3", ".wav",
    ".txt", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".hwp", ".hwpx", ".psd", ".ai", ".fig",
    ".apk", ".ipa",
}  # fmt: skip
INLINE_TYPES = {"application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"}


def to_out(att: Attachment, stored: StoredFile | None) -> AttachmentOut:
    out = AttachmentOut.model_validate(att)
    if stored is not None:
        out = out.model_copy(
            update={"has_file": True, "file_name": stored.original_name, "file_size": stored.size_bytes}
        )
    return out


def _owned_attachment(db: Session, owner_id: UUID, attachment_id: UUID) -> Attachment:
    att = db.execute(
        select(Attachment).where(Attachment.id == attachment_id, Attachment.owner_id == owner_id)
    ).scalar_one_or_none()
    if att is None:
        raise not_found("attachment")
    return att


def _check_task(db: Session, user: User, project_id: UUID, task_id: UUID | None) -> None:
    if task_id is not None and get_owned_task(db, user.id, task_id).project_id != project_id:
        raise not_found("task")


def _check_invoice(db: Session, user: User, project_id: UUID, invoice_id: UUID | None) -> None:
    if invoice_id is None:
        return
    exists = db.execute(
        select(Invoice.id).where(
            Invoice.id == invoice_id, Invoice.owner_id == user.id, Invoice.project_id == project_id
        )
    ).scalar_one_or_none()
    if exists is None:
        raise not_found("invoice")


@router.get("/projects/{project_id}/attachments", response_model=list[AttachmentOut])
def list_attachments(
    project_id: UUID,
    kind: AttachmentKind | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[AttachmentOut]:
    get_owned_project(db, user.id, project_id)
    stmt = (
        select(Attachment, StoredFile)
        .outerjoin(StoredFile, StoredFile.id == Attachment.file_id)
        .where(Attachment.project_id == project_id, Attachment.owner_id == user.id)
        .order_by(Attachment.created_at.desc())
    )
    if kind:
        stmt = stmt.where(Attachment.kind == kind)
    return [to_out(a, f) for a, f in db.execute(stmt).all()]


@router.post("/projects/{project_id}/attachments/link", status_code=201, response_model=AttachmentOut)
def add_link(
    project_id: UUID,
    body: LinkAttachmentIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AttachmentOut:
    get_owned_project(db, user.id, project_id)
    _check_task(db, user, project_id, body.task_id)
    _check_invoice(db, user, project_id, body.invoice_id)
    att = Attachment(
        owner_id=user.id,
        project_id=project_id,
        task_id=body.task_id,
        invoice_id=body.invoice_id,
        kind=body.kind,
        title=body.title.strip(),
        url=body.url,
        memo=(body.memo or "").strip() or None,
    )
    db.add(att)
    db.commit()
    db.refresh(att)
    return to_out(att, None)


@router.post("/projects/{project_id}/attachments/file", status_code=201, response_model=AttachmentOut)
def add_file(
    project_id: UUID,
    file: UploadFile = File(...),
    kind: AttachmentKind = Form(default="deliverable"),
    title: str | None = Form(default=None, max_length=200),
    task_id: UUID | None = Form(default=None),
    invoice_id: UUID | None = Form(default=None),
    doc_type: DocType | None = Form(default=None),
    issued_on: date | None = Form(default=None),
    amount: Decimal | None = Form(default=None, ge=0, max_digits=14, decimal_places=0),
    memo: str | None = Form(default=None, max_length=1000),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    storage: FileStorage = Depends(get_storage),
) -> AttachmentOut:
    with store_file_attachment(
        db, storage, user, project_id, file, kind=kind, title=title, task_id=task_id,
        invoice_id=invoice_id, doc_type=doc_type, issued_on=issued_on, amount=amount, memo=memo,
    ) as (attachment, stored):
        db.commit()
    return to_out(attachment, stored)


@contextmanager
def store_file_attachment(
    db: Session,
    storage: FileStorage,
    user: User,
    project_id: UUID,
    file: UploadFile,
    *,
    kind: AttachmentKind,
    title: str | None = None,
    task_id: UUID | None = None,
    invoice_id: UUID | None = None,
    doc_type: DocType | None = None,
    issued_on: date | None = None,
    amount: Decimal | None = None,
    memo: str | None = None,
    authorize: Callable[[], None] | None = None,
) -> Iterator[tuple[Attachment, StoredFile]]:
    get_owned_project(db, user.id, project_id)
    _check_task(db, user, project_id, task_id)
    _check_invoice(db, user, project_id, invoice_id)
    filename = os.path.basename((file.filename or "").replace("\\", "/")).strip()[:200] or "file"
    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise AppError(422, "file_type_not_allowed", "this file type is not allowed")

    head = file.file.read(4096)
    file.file.seek(0)
    validate_attachment_bytes(ext, head)

    max_mb = get_settings().max_upload_mb
    try:
        stored = storage.put(user.id, file.file, max_mb * 1024 * 1024)
    except FileTooLargeError as exc:
        raise AppError(413, "file_too_large", f"the file exceeds {max_mb}MB") from exc

    try:
        with storage.open(stored.object_key) as saved:
            validate_app_package(ext, saved)
        if authorize is not None:
            authorize()
        enforce_user_storage_quota(db, user.id, stored.size_bytes)
        mime = mimetypes.guess_type(filename)[0] or "application/octet-stream"
        row = StoredFile(
            owner_id=user.id,
            storage_kind=stored.storage_kind,
            object_key=stored.object_key,
            size_bytes=stored.size_bytes,
            sha256=stored.sha256,
            mime_type=mime,
            original_name=filename,
        )
        db.add(row)
        db.flush()
        att = Attachment(
            owner_id=user.id,
            project_id=project_id,
            task_id=task_id,
            invoice_id=invoice_id,
            kind=kind,
            doc_type=doc_type,
            issued_on=issued_on,
            amount=amount,
            title=(title or "").strip() or filename,
            file_id=row.id,
            memo=(memo or "").strip() or None,
        )
        db.add(att)
        db.flush()
        yield att, row
    except Exception:
        db.rollback()
        storage.delete(stored.object_key)
        raise


@router.patch("/attachments/{attachment_id}", response_model=AttachmentOut)
def update_attachment(
    attachment_id: UUID,
    body: AttachmentUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AttachmentOut:
    att = _owned_attachment(db, user.id, attachment_id)
    changes = body.model_dump(exclude_unset=True)
    if "title" in changes:
        cleaned_title = (body.title or "").strip()
        if not cleaned_title:
            raise AppError(422, "validation_error", "title cannot be empty", {"fields": ["title"]})
        att.title = cleaned_title
    if "kind" in changes:
        if body.kind is None:
            raise AppError(422, "validation_error", "kind cannot be empty", {"fields": ["kind"]})
        att.kind = body.kind
    if "url" in changes:
        if att.file_id is not None:
            raise AppError(
                422, "validation_error", "url cannot be changed on a file attachment", {"fields": ["url"]}
            )
        if body.url is None:
            raise AppError(422, "validation_error", "url cannot be empty", {"fields": ["url"]})
        att.url = body.url
    if "task_id" in changes:
        _check_task(db, user, att.project_id, body.task_id)
        att.task_id = body.task_id
    if "invoice_id" in changes:
        _check_invoice(db, user, att.project_id, body.invoice_id)
        att.invoice_id = body.invoice_id
    if "doc_type" in changes:
        att.doc_type = body.doc_type
    if "issued_on" in changes:
        att.issued_on = body.issued_on
    if "amount" in changes:
        att.amount = body.amount
    if "memo" in changes:
        att.memo = (body.memo or "").strip() or None
    db.commit()
    db.refresh(att)
    stored = db.get(StoredFile, att.file_id) if att.file_id else None
    return to_out(att, stored)


def stream_file(stored: StoredFile, storage: FileStorage, download: bool) -> StreamingResponse:
    def chunks() -> Iterator[bytes]:
        with storage.open(stored.object_key) as f:
            while chunk := f.read(64 * 1024):
                yield chunk

    # 브라우저가 실행할 수 있는 형식은 인라인으로 열지 않고 내려받게 한다
    inline = not download and stored.mime_type in INLINE_TYPES
    disposition = "inline" if inline else "attachment"
    return StreamingResponse(
        chunks(),
        media_type=stored.mime_type if inline else "application/octet-stream",
        headers={
            "Content-Disposition": f"{disposition}; filename*=UTF-8''{quote(stored.original_name)}",
            "Content-Length": str(stored.size_bytes),
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/attachments/{attachment_id}/file", response_class=StreamingResponse)
def download_attachment(
    attachment_id: UUID,
    download: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    storage: FileStorage = Depends(get_storage),
) -> StreamingResponse:
    att = _owned_attachment(db, user.id, attachment_id)
    stored = db.get(StoredFile, att.file_id) if att.file_id else None
    if stored is None:
        raise not_found("file")
    return stream_file(stored, storage, download)


@router.delete("/attachments/{attachment_id}", status_code=204, response_class=Response)
def delete_attachment(
    attachment_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    storage: FileStorage = Depends(get_storage),
) -> None:
    att = _owned_attachment(db, user.id, attachment_id)
    from app.db.models import ClientDelivery, ClientDeliveryVersion, ProjectMessage

    published = any(
        str(att.id) == x["id"]
        for v in db.scalars(
            select(ClientDeliveryVersion)
            .join(ClientDelivery)
            .where(ClientDelivery.project_id == att.project_id)
        )
        for x in v.payload["attachments"]
    )
    exchanged = db.scalar(select(ProjectMessage.id).where(ProjectMessage.attachment_id == att.id))
    if published or exchanged:
        raise AppError(409, "attachment_published", "공유 기록에 연결된 파일은 삭제할 수 없습니다")
    # 고객이 남긴 핀(반영 완료 포함)은 시안을 지워도 남겨야 하므로 삭제를 막는다
    pinned = db.scalar(select(ImagePin.id).where(ImagePin.attachment_id == att.id).limit(1))
    if pinned is not None:
        raise AppError(409, "attachment_pinned", "고객이 핀으로 남긴 피드백이 있는 시안은 삭제할 수 없습니다")
    if att.invoice_id is not None:
        raise AppError(409, "attachment_linked", "this document is linked to an invoice")
    stored = db.get(StoredFile, att.file_id) if att.file_id else None
    record_audit(db, actor_id=user.id, action="attachment.delete", target_type="attachment", target_id=att.id)
    db.delete(att)
    if stored is not None:
        db.flush()
        db.delete(stored)
    db.commit()
    if stored is not None:
        storage.delete(stored.object_key)
