"""디자이너 기능: 시안 선택 보드, 시안 이미지 위 핀 피드백."""

from collections import defaultdict
from decimal import Decimal
from uuid import UUID

from sqlalchemy import ColumnElement, or_, select
from sqlalchemy.orm import Session

from app.core.audit import record_audit
from app.core.errors import AppError, not_found
from app.db.models import (
    Attachment,
    AuditEvent,
    ClientProjectLink,
    DraftChoice,
    ImagePin,
    RevisionRequest,
    StoredFile,
)
from app.schemas.sharing import DraftBoard, DraftChoiceOut, DraftOut, PinIn, PinOut

DRAFT_KIND = "draft"
ANONYMOUS_CHOICE = "draft_choice.anonymous"
APPROVED_CHOICE = "draft_choice.approved"
IMAGE_TYPES = {"image/png", "image/jpeg", "image/gif", "image/webp"}
PIN_SUMMARY_LIMIT = 2000  # revision_requests.body 길이 제한


def _choice_out(row: DraftChoice) -> DraftChoiceOut:
    return DraftChoiceOut(
        id=row.id,
        attachment_id=row.attachment_id,
        draft_title=row.draft_title,
        chooser_name=row.chooser_name,
        note=row.note,
        created_at=row.created_at,
    )


def draft_board(
    db: Session,
    project_id: UUID,
    *,
    with_history: bool,
    attachment_filter: ColumnElement[bool] | None = None,
    pin_filter: ColumnElement[bool] | None = None,
) -> DraftBoard:
    filters = [attachment_filter] if attachment_filter is not None else []
    pin_filters = [or_(RevisionRequest.id.is_(None), pin_filter)] if pin_filter is not None else []
    rows = db.execute(
        select(Attachment, StoredFile.mime_type)
        .outerjoin(StoredFile, StoredFile.id == Attachment.file_id)
        .where(Attachment.project_id == project_id, Attachment.kind == DRAFT_KIND, *filters)
        .order_by(Attachment.created_at, Attachment.id)
    ).all()
    pin_rows = db.execute(
        select(ImagePin, RevisionRequest.seq)
        .outerjoin(RevisionRequest, RevisionRequest.id == ImagePin.revision_request_id)
        .where(
            ImagePin.project_id == project_id,
            ImagePin.attachment_id.in_([attachment.id for attachment, _ in rows]),
            *pin_filters,
        )
        .order_by(ImagePin.created_at, ImagePin.position, ImagePin.id)
    ).all()
    pins: dict[UUID, list[PinOut]] = defaultdict(list)
    for pin, seq in pin_rows:
        bucket = pins[pin.attachment_id]
        bucket.append(
            PinOut(
                id=pin.id,
                attachment_id=pin.attachment_id,
                number=len(bucket) + 1,
                x=float(pin.x),
                y=float(pin.y),
                body=pin.body,
                author_name=pin.author_name,
                revision_request_id=pin.revision_request_id,
                revision_seq=seq,
                resolved_at=pin.resolved_at,
                created_at=pin.created_at,
            )
        )
    drafts = [
        DraftOut(
            id=att.id,
            title=att.title,
            url=att.url,
            has_file=att.file_id is not None,
            is_image=mime in IMAGE_TYPES,
            task_id=att.task_id,
            created_at=att.created_at,
            pins=pins.get(att.id, []),
        )
        for att, mime in rows
    ]
    choices = (
        db.execute(
            select(DraftChoice)
            .where(DraftChoice.project_id == project_id)
            .order_by(DraftChoice.created_at.desc(), DraftChoice.id.desc())
            .limit(20 if with_history else 1)
        )
        .scalars()
        .all()
    )
    choice = choices[0] if choices else None
    history = choices[1:]
    if attachment_filter is not None:
        visible_ids = {draft.id for draft in drafts}
        if choice is not None and choice.attachment_id not in visible_ids:
            choice = None
        history = [record for record in history if record.attachment_id in visible_ids]
    return DraftBoard(
        drafts=drafts,
        choice=_choice_out(choice) if choice else None,
        history=[_choice_out(c) for c in history] if with_history else [],
    )


def get_draft(
    db: Session, project_id: UUID, attachment_id: UUID, *filters: ColumnElement[bool]
) -> tuple[Attachment, StoredFile | None]:
    row = db.execute(
        select(Attachment, StoredFile)
        .outerjoin(StoredFile, StoredFile.id == Attachment.file_id)
        .where(
            Attachment.id == attachment_id,
            Attachment.project_id == project_id,
            Attachment.kind == DRAFT_KIND,
            *filters,
        )
        .with_for_update(of=Attachment)
    ).one_or_none()
    if row is None:
        raise not_found("draft")
    return row[0], row[1]


def choose_draft(
    db: Session, project_id: UUID, attachment_id: UUID, chooser_name: str, note: str | None,
    *,
    attachment_filter: ColumnElement[bool] | None = None,
    approver_id: UUID | None = None,
) -> DraftChoice:
    filters = [attachment_filter] if attachment_filter is not None else []
    att, _ = get_draft(db, project_id, attachment_id, *filters)
    if approver_id is None:
        _require_anonymous_choice_allowed(db, project_id)
    row = DraftChoice(
        project_id=project_id,
        attachment_id=att.id,
        draft_title=att.title,
        chooser_name=chooser_name,
        note=(note or "").strip() or None,
    )
    db.add(row)
    db.flush()
    record_audit(
        db, actor_id=approver_id, action=APPROVED_CHOICE if approver_id else ANONYMOUS_CHOICE,
        target_type="draft_choice", target_id=row.id,
    )
    return row


def _require_anonymous_choice_allowed(db: Session, project_id: UUID) -> None:
    history = select(AuditEvent.id).where(
        AuditEvent.target_type == "draft_choice",
        AuditEvent.target_id == DraftChoice.id,
    )
    approved = history.where(AuditEvent.action == APPROVED_CHOICE).exists()
    anonymous = history.where(AuditEvent.action == ANONYMOUS_CHOICE).exists()
    connected = select(ClientProjectLink.id).where(ClientProjectLink.project_id == project_id).exists()
    # A legacy choice without provenance may be an approval in a connected project.
    protected = db.scalar(
        select(DraftChoice.id)
        .where(DraftChoice.project_id == project_id, or_(approved, connected & ~anonymous))
        .limit(1)
    )
    if protected is not None:
        raise AppError(409, "draft_already_approved", "the client approver has already selected a draft")


def pin_target(
    db: Session, project_id: UUID, attachment_id: UUID, *filters: ColumnElement[bool]
) -> Attachment:
    """핀을 찍을 수 있는 시안(이미지 파일)인지 확인한다."""
    att, stored = get_draft(db, project_id, attachment_id, *filters)
    if stored is None or stored.mime_type not in IMAGE_TYPES:
        raise AppError(409, "pins_need_image", "pins can only be placed on image drafts")
    return att


def pin_summary(title: str, pins: list[PinIn]) -> str:
    """핀 묶음을 수정 요청 본문으로 정리한다. 길면 뒤를 줄인다."""
    lines = [f"[시안 핀 피드백] {title}"]
    lines += [f"{i}) {p.body.strip()}" for i, p in enumerate(pins, start=1)]
    text = "\n".join(lines)
    return text if len(text) <= PIN_SUMMARY_LIMIT else text[: PIN_SUMMARY_LIMIT - 1] + "…"


def save_pins(
    db: Session, att: Attachment, pins: list[PinIn], author_name: str, revision_request_id: UUID | None
) -> None:
    for position, p in enumerate(pins):
        db.add(
            ImagePin(
                position=position,
                project_id=att.project_id,
                attachment_id=att.id,
                revision_request_id=revision_request_id,
                x=Decimal(str(round(p.x, 2))),
                y=Decimal(str(round(p.y, 2))),
                body=p.body.strip(),
                author_name=author_name,
            )
        )
    db.flush()
