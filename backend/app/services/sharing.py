"""공유 링크, 수정 요청 카운터, 클라이언트 공개 응답 조립.

공개 응답은 허용 목록 방식이다. 단가·메모·계약서 원문·거래처 연락처 같은 내부 정보는 여기서 만들지 않는다.
"""

from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from sqlalchemy import ColumnElement, Select, and_, case, func, or_, select, text, true
from sqlalchemy.orm import Session

from app.core.clock import now_utc
from app.core.errors import AppError, not_found
from app.core.security import new_session_token, token_digest
from app.db.models import (
    Attachment,
    AuditEvent,
    ChangeProposal,
    ClientReviewEvent,
    ExtraQuote,
    Project,
    ProjectObligation,
    RevisionRequest,
    ShareLink,
    StoredFile,
    Task,
    TaskFeedback,
    User,
    ViewEvent,
)
from app.schemas.sharing import (
    ExtraQuoteOut,
    FeedbackOut,
    PublicAttachment,
    PublicContract,
    PublicInvoice,
    PublicProject,
    PublicTask,
    RevisionCounter,
    RevisionRequestOut,
    RevisionState,
    ShareLinkOut,
)
from app.services.drafts import draft_board
from app.services.photo import PHOTO_JOB, selection_state

DEFAULT_CLIENT_NAME = "클라이언트"
TASK_PUBLICATION = "task.public_visibility_set"
PRIVATE_DRAFT_PINS = "client_draft.pins"


# ---------------------------------------------------------------- 공유 링크
def active_link(db: Session, project_id: UUID) -> ShareLink | None:
    return db.execute(
        select(ShareLink).where(ShareLink.project_id == project_id, ShareLink.revoked_at.is_(None))
    ).scalar_one_or_none()


def create_link(db: Session, owner_id: UUID, project_id: UUID) -> tuple[ShareLink, str]:
    token = new_session_token()
    link = ShareLink(owner_id=owner_id, project_id=project_id, token_hash=token_digest(token))
    db.add(link)
    db.flush()
    return link, token


def link_out(link: ShareLink, token: str | None = None) -> ShareLinkOut:
    return ShareLinkOut(
        id=link.id,
        token=token,
        expires_at=link.expires_at,
        show_invoices=link.show_invoices,
        allow_feedback=link.allow_feedback,
        last_viewed_at=link.last_viewed_at,
        created_at=link.created_at,
    )


def resolve_link(db: Session, token: str, *, lock_project: bool = False) -> ShareLink:
    """없음·폐기·만료를 모두 같은 404로 돌려 링크의 존재 여부를 알려 주지 않는다."""
    digest = token_digest(token)
    if lock_project:
        project_id = db.scalar(select(ShareLink.project_id).where(ShareLink.token_hash == digest))
        if project_id is None or db.scalar(
            select(Project.id).where(Project.id == project_id).with_for_update()
        ) is None:
            raise not_found("share link")

    link = db.scalar(
        select(ShareLink)
        .where(ShareLink.token_hash == digest)
        .execution_options(populate_existing=True)
    )
    if (
        link is None
        or link.revoked_at is not None
        or (link.expires_at is not None and link.expires_at <= now_utc())
    ):
        raise not_found("share link")
    return link


# ---------------------------------------------------------------- 수정 요청 카운터
def revision_counter(db: Session, project: Project) -> RevisionCounter:
    used = db.execute(
        select(func.count(func.distinct(RevisionRequest.round_no)))
        .select_from(RevisionRequest)
        .where(
            RevisionRequest.project_id == project.id,
            RevisionRequest.excluded_at.is_(None),
            RevisionRequest.round_no.is_not(None),
        )
    ).scalar_one()
    included = project.included_revisions
    return RevisionCounter(
        included=included, used=used, remaining=None if included is None else max(included - used, 0)
    )


def add_revision_request(
    db: Session,
    project_id: UUID,
    body: str,
    requester_name: str,
    task_id: UUID | None,
    *,
    confirmed_round: bool = False,
) -> RevisionRequest:
    """프로젝트 행을 잠근 뒤 의견 번호를 매긴다. 합의된 검수 결정만 즉시 회차로 센다."""
    db.execute(select(Project.id).where(Project.id == project_id).with_for_update()).scalar_one()
    if (
        task_id is not None
        and db.execute(select(Task.id).where(Task.id == task_id, Task.project_id == project_id)).first()
        is None
    ):
        raise not_found("task")
    seq = (
        db.execute(
            select(func.coalesce(func.max(RevisionRequest.seq), 0)).where(
                RevisionRequest.project_id == project_id
            )
        ).scalar_one()
        + 1
    )
    round_no = None
    if confirmed_round:
        latest_round = db.scalar(
            select(func.max(RevisionRequest.round_no)).where(RevisionRequest.project_id == project_id)
        )
        round_no = (latest_round or 0) + 1
    request = RevisionRequest(
        project_id=project_id,
        task_id=task_id,
        seq=seq,
        body=body.strip(),
        requester_name=requester_name,
        round_no=round_no,
        over_limit=False,
    )
    db.add(request)
    db.flush()
    if confirmed_round:
        project = db.get(Project, project_id)
        if project is not None:
            recompute_over_limit(db, project)
    return request


def recompute_over_limit(db: Session, project: Project) -> None:
    """카운트에서 제외한 요청이 생기면 초과 표시를 순서대로 다시 매긴다.

    제외되지 않은 요청을 회차 순으로 세어, 포함 횟수를 넘는 것만 초과로 표시한다.
    """
    requests = (
        db.execute(
            select(RevisionRequest)
            .where(RevisionRequest.project_id == project.id)
            .order_by(RevisionRequest.round_no.asc().nulls_last(), RevisionRequest.seq)
        )
        .scalars()
        .all()
    )
    counted = 0
    last_round: int | None = None
    for r in requests:
        if r.excluded_at is not None or r.round_no is None:
            r.over_limit = False
            continue
        if r.round_no != last_round:
            counted += 1
            last_round = r.round_no
        r.over_limit = project.included_revisions is not None and counted > project.included_revisions
    db.flush()


def revision_state(db: Session, project: Project) -> RevisionState:
    requests = (
        db.execute(
            select(RevisionRequest)
            .where(RevisionRequest.project_id == project.id)
            .order_by(RevisionRequest.seq)
        )
        .scalars()
        .all()
    )
    quotes = (
        db.execute(
            select(ExtraQuote).where(ExtraQuote.project_id == project.id).order_by(ExtraQuote.created_at)
        )
        .scalars()
        .all()
    )
    return RevisionState(
        counter=revision_counter(db, project),
        requests=[RevisionRequestOut.model_validate(r) for r in requests],
        quotes=[ExtraQuoteOut.model_validate(q) for q in quotes],
    )


# ---------------------------------------------------------------- 공개 응답
def advisory_obligation_ids(project_id: UUID) -> Select[tuple[UUID]]:
    return (
        select(ProjectObligation.id)
        .join(ChangeProposal, ChangeProposal.applied_scope_version_id == ProjectObligation.scope_version_id)
        .where(
            ProjectObligation.project_id == project_id,
            ChangeProposal.project_id == project_id,
            ChangeProposal.source_kind == "advisory_overage",
        )
    )


def shareable_task(project_id: UUID) -> ColumnElement[bool]:
    return or_(Task.obligation_id.is_(None), Task.obligation_id.not_in(advisory_obligation_ids(project_id)))


def _task_publication_filter(project_id: UUID, *, legacy_visible: ColumnElement[bool]) -> ColumnElement[bool]:
    source_note = func.coalesce(Task.source_note, "")
    ai_generated = or_(source_note.startswith("AI 초안 채택 ("), source_note == "공자 AI 등록")
    task_publication = select(AuditEvent.id).where(
        AuditEvent.action == TASK_PUBLICATION,
        AuditEvent.target_type == "task",
        AuditEvent.target_id == Task.id,
    ).exists()
    project_publication = select(AuditEvent.id).where(
        AuditEvent.action == TASK_PUBLICATION,
        AuditEvent.target_type == "project",
        AuditEvent.target_id == project_id,
    ).exists()
    implicitly_visible = and_(legacy_visible, ~ai_generated, ~task_publication, ~project_publication)
    return and_(shareable_task(project_id), or_(Task.client_visible, implicitly_visible))


def public_task_filter(project_id: UUID) -> ColumnElement[bool]:
    # Anonymous links and progress reports include ordinary legacy tasks even without a deadline.
    return _task_publication_filter(project_id, legacy_visible=true())


def client_schedule_task_filter(project_id: UUID) -> ColumnElement[bool]:
    # The authenticated schedule includes ordinary legacy tasks only once they have a deadline.
    return _task_publication_filter(project_id, legacy_visible=Task.due_date.is_not(None))


def client_visible_tasks(project_id: UUID) -> Select[tuple[UUID]]:
    return select(Task.id).where(
        Task.project_id == project_id, Task.client_visible, shareable_task(project_id)
    )


def _visible_attachment_filter(project_id: UUID, visible_tasks: Select[tuple[UUID]]) -> ColumnElement[bool]:
    visible_file = select(StoredFile.id).where(
        StoredFile.id == Attachment.file_id,
        StoredFile.owner_id == Attachment.owner_id,
        StoredFile.deleted_at.is_(None),
    ).correlate(Attachment).exists()
    return and_(
        Attachment.project_id == project_id,
        or_(Attachment.task_id.is_(None), Attachment.task_id.in_(visible_tasks)),
        or_(Attachment.file_id.is_(None), visible_file),
    )


def public_attachment_filter(project_id: UUID, owner_id: UUID) -> ColumnElement[bool]:
    visible_tasks = select(Task.id).where(Task.project_id == project_id, public_task_filter(project_id))
    return and_(Attachment.owner_id == owner_id, _visible_attachment_filter(project_id, visible_tasks))


def client_attachment_filter(project_id: UUID) -> ColumnElement[bool]:
    return _visible_attachment_filter(project_id, client_visible_tasks(project_id))


def private_revision_filter() -> ColumnElement[bool]:
    return or_(
        select(ClientReviewEvent.id)
        .where(ClientReviewEvent.revision_request_id == RevisionRequest.id)
        .exists(),
        select(AuditEvent.id).where(
            AuditEvent.action == PRIVATE_DRAFT_PINS,
            AuditEvent.target_type == "revision_request",
            AuditEvent.target_id == RevisionRequest.id,
        ).exists(),
    )


def build_public_project(db: Session, link: ShareLink) -> PublicProject:
    project = db.get(Project, link.project_id)
    owner = db.get(User, link.owner_id)
    if project is None or owner is None:
        raise not_found("share link")

    tasks = (
        db.execute(
            select(Task)
            .where(Task.project_id == project.id, public_task_filter(project.id))
            .order_by(
                case({"todo": 0, "doing": 1, "done": 2}, value=Task.status), Task.position, Task.created_at
            )
        )
        .scalars()
        .all()
    )
    deliverables = db.execute(
        select(Attachment)
        .where(public_attachment_filter(project.id, owner.id), Attachment.kind == "deliverable")
        .order_by(Attachment.created_at)
    ).scalars().all()
    feedback = (
        db.execute(
            select(TaskFeedback)
            .where(TaskFeedback.project_id == project.id)
            .order_by(TaskFeedback.created_at)
        )
        .scalars()
        .all()
    )
    ack_rows = db.execute(
        select(ViewEvent.task_id, func.max(ViewEvent.created_at))
        .where(
            ViewEvent.share_link_id == link.id, ViewEvent.kind == "stage_ack", ViewEvent.task_id.is_not(None)
        )
        .group_by(ViewEvent.task_id)
    ).all()
    acks: dict[UUID | None, datetime] = {task_id: seen for task_id, seen in ack_rows}
    public_task_ids = [task.id for task in tasks]
    revision_requests = (
        db.execute(
            select(RevisionRequest)
            .where(
                RevisionRequest.project_id == project.id,
                ~private_revision_filter(),
                or_(RevisionRequest.task_id.is_(None), RevisionRequest.task_id.in_(public_task_ids)),
            )
            .order_by(RevisionRequest.seq)
        )
        .scalars()
        .all()
    )

    public_tasks = []
    for t in tasks:
        public_tasks.append(
            PublicTask(
                id=t.id,
                title=t.title,
                status=t.status,  # type: ignore[arg-type]
                due_date=t.due_date,
                completed_at=t.completed_at,
                deliverables=[
                    PublicAttachment(
                        id=a.id,
                        title=a.title,
                        url=a.url,
                        has_file=a.file_id is not None,
                        created_at=a.created_at,
                    )
                    for a in deliverables
                    if a.task_id == t.id
                ],
                feedback=[FeedbackOut.model_validate(f) for f in feedback if f.task_id == t.id],
                acknowledged_at=acks.get(t.id),
            )
        )

    done = sum(1 for t in tasks if t.status == "done")
    invoices: list[PublicInvoice] | None = None
    if link.show_invoices:
        rows = db.execute(
            text(
                """
                SELECT b.invoice_id, b.invoice_no, b.total, b.due_date, b.payment_status
                  FROM v_invoice_balances b
                 WHERE b.project_id = :pid AND b.status = 'issued'
                 ORDER BY b.due_date NULLS LAST, b.invoice_no
                """
            ),
            {"pid": project.id},
        ).mappings()
        invoices = [
            PublicInvoice(
                id=r["invoice_id"],
                invoice_no=r["invoice_no"],
                total=r["total"],
                due_date=r["due_date"],
                status="paid" if r["payment_status"] == "paid" else "issued",
            )
            for r in rows
        ]

    progress_pct = (
        int((Decimal(done * 100) / Decimal(len(tasks))).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        if tasks
        else None
    )
    project_deliverables = [
        PublicAttachment(
            id=a.id,
            title=a.title,
            url=a.url,
            has_file=a.file_id is not None,
            created_at=a.created_at,
        )
        for a in deliverables
        if a.task_id is None
    ]

    board = draft_board(
        db, project.id, with_history=False,
        attachment_filter=public_attachment_filter(project.id, owner.id),
        pin_filter=~private_revision_filter(),
    )
    private_amount = (
        select(func.coalesce(func.sum(ChangeProposal.amount_delta), 0))
        .where(
            ChangeProposal.project_id == project.id,
            ChangeProposal.source_kind == "advisory_overage",
            ChangeProposal.applied_scope_version_id.is_not(None),
        )
        .scalar_subquery()
    )
    contract_amount = db.scalar(
        select(Project.contract_amount - private_amount).where(Project.id == project.id)
    )
    if contract_amount is None:
        raise not_found("share link")
    is_archived = project.status == "archived"
    return PublicProject(
        name=project.name,
        job_type=project.job_type,  # type: ignore[arg-type]
        progress_pct=progress_pct,
        freelancer_name=owner.issuer_name or owner.name,
        contract=PublicContract(
            contract_amount=contract_amount,
            start_date=project.start_date,
            due_date=project.due_date,
            included_revisions=project.included_revisions,
            shoot_date=project.shoot_date,
        ),
        revision=revision_counter(db, project),
        allow_feedback=link.allow_feedback and project.status == "active" and project.work_closed_at is None,
        is_archived=is_archived,
        tasks=public_tasks,
        deliverables=project_deliverables,
        invoices=invoices,
        revision_requests=[
            RevisionRequestOut.model_validate(r).model_copy(update={"excluded_reason": None})
            for r in revision_requests
        ],
        selection=selection_state(db, project, with_history=False) if project.job_type == PHOTO_JOB else None,
        drafts=board.drafts,
        draft_choice=board.choice,
    )


def clean_name(value: str | None) -> str:
    return (value or "").strip() or DEFAULT_CLIENT_NAME


def touch_link(
    db: Session, link: ShareLink, kind: str, viewer: str | None, task_id: UUID | None = None
) -> None:
    db.add(
        ViewEvent(
            share_link_id=link.id,
            project_id=link.project_id,
            task_id=task_id,
            kind=kind,
            viewer_name=(viewer or "").strip() or None,
        )
    )
    link.last_viewed_at = now_utc()


def require_feedback_allowed(link: ShareLink) -> None:
    if not link.allow_feedback:
        raise AppError(403, "feedback_disabled", "feedback is turned off for this link")
