"""Client tenant authorization and allow-listed project serialization."""

from typing import Any
from uuid import UUID

from sqlalchemy import func, or_, select, text
from sqlalchemy.orm import Session

from app.core.clock import now_utc
from app.core.errors import AppError, not_found
from app.db.models import (
    AuditEvent,
    ClientDelivery,
    ClientDeliveryVersion,
    ClientExtraAcceptance,
    ClientInquiry,
    ClientInvitation,
    ClientProjectLink,
    ClientProjectMember,
    ClientQuoteVersion,
    ClientReviewEvent,
    ExtraQuote,
    Project,
    ProjectChatSession,
    ProjectManagerRecoveryRequest,
    ProjectMessage,
    Task,
    User,
    Workspace,
    WorkspaceMember,
)
from app.services.sharing import client_schedule_task_filter, revision_counter


def project_not_found() -> AppError:
    return AppError(404, "project_not_found", "project not found")


def _find_member(
    db: Session, workspace_id: UUID, user_id: UUID, *, lock: bool = True
) -> WorkspaceMember | None:
    stmt = (
        select(WorkspaceMember)
        .where(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user_id)
        .execution_options(populate_existing=True)
    )
    return db.scalar(stmt.with_for_update() if lock else stmt)


def member(db: Session, workspace_id: UUID, user_id: UUID, manage: bool = False) -> WorkspaceMember:
    row = _find_member(db, workspace_id, user_id)
    if row is None or (manage and row.role not in ("owner", "admin")):
        raise not_found("workspace")
    return row


def project_grant(db: Session, link_id: UUID, user_id: UUID) -> ClientProjectMember | None:
    return db.scalar(
        select(ClientProjectMember).execution_options(populate_existing=True).where(
            ClientProjectMember.link_id == link_id, ClientProjectMember.user_id == user_id
        )
    )


def project_access(
    db: Session, project_id: UUID, user_id: UUID, write: bool = False, finance: bool = False,
    *, lock_member: bool = True,
) -> tuple[Project, ClientProjectLink | None, WorkspaceMember | None]:
    project = db.get(Project, project_id, populate_existing=True)
    if project is None:
        raise project_not_found()
    if project.owner_id == user_id:
        return (
            project,
            db.scalar(
                select(ClientProjectLink)
                .execution_options(populate_existing=True)
                .where(ClientProjectLink.project_id == project_id)
            ),
            None,
        )
    link = db.scalar(
        select(ClientProjectLink)
        .execution_options(populate_existing=True)
        .where(ClientProjectLink.project_id == project_id)
    )
    if link is None:
        raise project_not_found()
    m = _find_member(db, link.workspace_id, user_id, lock=lock_member)
    grant = project_grant(db, link.id, user_id)
    if m is None or grant is None or (write and m.role == "viewer") or (finance and not grant.can_finance):
        raise project_not_found()
    return project, link, m


def lock_project_access(
    db: Session, project_id: UUID, user_id: UUID
) -> tuple[Project, ClientProjectLink | None, WorkspaceMember | None]:
    workspace_id = db.scalar(
        select(ClientProjectLink.workspace_id).where(ClientProjectLink.project_id == project_id)
    )
    if workspace_id is not None:
        db.scalar(select(Workspace.id).where(Workspace.id == workspace_id).with_for_update(read=True))
    db.scalar(select(Project.id).where(Project.id == project_id).with_for_update())
    return project_access(db, project_id, user_id, write=True)


def visible_projects(db: Session, workspace_id: UUID, user_id: UUID) -> list[Project]:
    member(db, workspace_id, user_id)
    return list(
        db.scalars(
            select(Project)
            .join(ClientProjectLink)
            .join(ClientProjectMember, ClientProjectMember.link_id == ClientProjectLink.id)
            .where(ClientProjectLink.workspace_id == workspace_id, ClientProjectMember.user_id == user_id)
            .order_by(Project.created_at.desc())
        )
    )


def versions_out(db: Session, project_id: UUID) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    deliveries = db.scalars(
        select(ClientDelivery)
        .where(ClientDelivery.project_id == project_id)
        .order_by(ClientDelivery.created_at)
    )
    for d in deliveries:
        versions = list(
            db.scalars(
                select(ClientDeliveryVersion)
                .where(ClientDeliveryVersion.delivery_id == d.id)
                .order_by(ClientDeliveryVersion.seq)
            )
        )
        for v in versions:
            events = list(
                db.scalars(
                    select(ClientReviewEvent)
                    .where(ClientReviewEvent.version_id == v.id)
                    .order_by(ClientReviewEvent.created_at)
                )
            )
            decision = next((e.kind for e in events if e.kind in ("approved", "changes")), "pending")
            rows.append(
                dict(
                    id=v.id,
                    delivery_id=d.id,
                    title=d.title,
                    seq=v.seq,
                    payload=v.payload,
                    due_date=v.due_date,
                    created_at=v.created_at,
                    current=v.seq == versions[-1].seq,
                    state=decision,
                    events=[
                        dict(
                            id=e.id,
                            kind=e.kind,
                            body=e.body,
                            target_screen=e.target_screen,
                            target_page=e.target_page,
                            target_seconds=e.target_seconds,
                            device=e.device,
                            browser=e.browser,
                            attachment_id=e.attachment_id,
                            actor_name=e.actor_name,
                            workspace_name=e.workspace_name,
                            created_at=e.created_at,
                        )
                        for e in events
                    ],
                )
            )
    return rows


def client_can_see_task(db: Session, task: Task) -> bool:
    return db.scalar(
        select(Task.id).where(Task.id == task.id, client_schedule_task_filter(task.project_id))
    ) is not None


def project_out(db: Session, project_id: UUID, user_id: UUID) -> dict[str, Any]:
    p, link, m = project_access(db, project_id, user_id)
    owner = p.owner_id == user_id
    grant = project_grant(db, link.id, user_id) if link else None
    finance = owner or bool(grant and grant.can_finance)
    task_query = select(Task).where(Task.project_id == p.id).order_by(Task.due_date, Task.position)
    if not owner:
        task_query = task_query.where(client_schedule_task_filter(p.id))
    tasks = list(db.scalars(task_query))
    visible_task_ids = {t.id for t in tasks}
    extras = list(db.scalars(select(ExtraQuote).where(ExtraQuote.project_id == p.id))) if finance else []
    quote = (
        db.scalar(
            select(ClientQuoteVersion)
            .join(ClientInquiry)
            .where(ClientInquiry.project_id == p.id, ClientQuoteVersion.accepted_at.is_not(None))
        )
        if finance
        else None
    )
    pending_chat = db.scalar(
        select(ProjectChatSession).where(
            ProjectChatSession.project_id == p.id,
            ProjectChatSession.state == "pending",
            ProjectChatSession.expires_at > now_utc(),
        )
    )
    return dict(
        open_requests=db.scalar(
            select(func.count())
            .select_from(ProjectMessage)
            .where(
                ProjectMessage.project_id == p.id,
                ProjectMessage.session_id.is_(None),
                ProjectMessage.actor_side == "client",
                ProjectMessage.task_id.is_(None),
            )
        )
        or 0,
        pending_chat=dict(
            topic=pending_chat.topic,
            requested_by_me=pending_chat.requested_by == user_id,
            can_respond=bool(
                (owner or (m and m.role != "viewer")) and ((pending_chat.requested_by == p.owner_id) != owner)
            ),
        )
        if pending_chat
        else None,
        agreement=dict(seq=quote.seq, payload=quote.payload, accepted_at=quote.accepted_at)
        if quote
        else None,
        id=p.id,
        name=p.name,
        status=p.status,
        due_date=p.due_date,
        owner=owner,
        workspace_id=link.workspace_id if link else None,
        workspace_name=required(db, Workspace, link.workspace_id).name if link else None,
        approver_id=link.approver_id if link else None,
        can_manage=bool(not owner and link and can_manage_project(db, link, user_id)),
        can_write=bool(owner or (m and m.role != "viewer")),
        can_approve=bool(link and link.approver_id == user_id and m and m.role != "viewer"),
        can_review=bool(
            not owner
            and link
            and grant
            and m
            and m.role != "viewer"
            and (grant.can_review or link.approver_id == user_id)
        ),
        can_terms=bool(
            not owner
            and link
            and grant
            and m
            and m.role != "viewer"
            and (grant.can_terms or link.approver_id == user_id)
        ),
        can_finance=finance,
        contract_amount=str(p.contract_amount) if finance else None,
        freelancer_name=required(db, User, p.owner_id).name,
        tasks=[
            dict(
                id=t.id,
                title=t.title,
                depends_on_task_id=t.depends_on_task_id if t.depends_on_task_id in visible_task_ids else None,
                due_date=t.due_date,
                status=t.status,
                label=t.label,
                client_visible=t.client_visible if owner else True,
            )
            for t in tasks
        ],
        deliveries=versions_out(db, p.id),
        revisions=revision_counter(db, p).model_dump(),
        invoices=[
            dict(
                id=r["invoice_id"],
                number=r["invoice_no"],
                title=r["title"],
                status=r["status"],
                due_date=r["due_date"],
                total=str(r["total"]),
                paid_amount=str(r["paid_amount"]),
                balance=str(r["balance"]),
            )
            for r in db.execute(
                text(
                    "SELECT b.invoice_id, b.invoice_no, i.title, b.status, b.due_date, b.total, "
                    "b.paid_amount, b.balance FROM v_invoice_balances b JOIN invoices i ON i.id=b.invoice_id "
                    "WHERE b.project_id=:pid AND b.status IN ('issued','cancelled') ORDER BY i.created_at"
                ),
                {"pid": p.id},
            ).mappings()
        ]
        if finance
        else [],
        extra_quotes=[
            dict(
                id=q.id,
                title=q.title,
                description=q.description,
                amount=str(q.amount),
                accepted=bool(
                    db.scalar(select(ClientExtraAcceptance.id).where(ClientExtraAcceptance.quote_id == q.id))
                ),
            )
            for q in extras
        ],
    )


def can_manage_project(db: Session, link: ClientProjectLink, user_id: UUID) -> bool:
    workspace_member = _find_member(db, link.workspace_id, user_id, lock=False)
    if workspace_member is None or workspace_member.role not in ("owner", "admin"):
        return False
    grant = project_grant(db, link.id, user_id)
    if grant is None or not grant.can_manage:
        return False
    if link.approver_id == user_id:
        return True
    # Older generic grants inherited can_manage=True from the database default.
    # Keep original managers and explicit grants even after an approver handoff.
    explicit = select(AuditEvent.id).where(
        AuditEvent.action == "project_member.manage_granted",
        AuditEvent.target_type == "client_project_member",
        AuditEvent.target_id == grant.id,
    )
    connected = select(ClientInvitation.id).where(
        ClientInvitation.invite_kind == "project_connection",
        ClientInvitation.project_id == link.project_id,
        ClientInvitation.accepted_user_id == user_id,
        ClientInvitation.accepted_workspace_id == link.workspace_id,
        ClientInvitation.used_at.is_not(None),
    )
    contracted = select(ClientQuoteVersion.id).join(ClientInquiry).where(
        ClientInquiry.project_id == link.project_id,
        ClientInquiry.workspace_id == link.workspace_id,
        ClientQuoteVersion.accepted_at.is_not(None),
        ClientQuoteVersion.accepted_by == user_id,
    )
    recovered = select(ProjectManagerRecoveryRequest.id).where(
        ProjectManagerRecoveryRequest.project_id == link.project_id,
        ProjectManagerRecoveryRequest.workspace_id == link.workspace_id,
        ProjectManagerRecoveryRequest.proposed_manager_id == user_id,
        ProjectManagerRecoveryRequest.status == "approved",
    )
    trusted_sources = or_(explicit.exists(), connected.exists(), contracted.exists(), recovered.exists())
    return bool(db.scalar(select(trusted_sources)))


def require_manager(db: Session, project_id: UUID, user_id: UUID) -> ClientProjectLink:
    _, link, workspace_member = project_access(db, project_id, user_id, write=True)
    if link is None or workspace_member is None or not can_manage_project(db, link, user_id):
        raise project_not_found()
    return link


def check_approver(db: Session, link: ClientProjectLink, user_id: UUID) -> None:
    m = member(db, link.workspace_id, user_id)
    if m.role == "viewer" or link.approver_id != user_id:
        raise AppError(403, "approver_required", "최종 승인자만 처리할 수 있습니다")


def required[T](db: Session, model: type[T], identifier: UUID) -> T:
    obj = db.get(model, identifier)
    if obj is None:
        raise not_found("resource")
    return obj
