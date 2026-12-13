"""Authenticated client MVP. Every resource is authorized independently of UI mode."""

import hashlib
import mimetypes
import os
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, NoReturn
from uuid import UUID

from fastapi import APIRouter, Body, Depends, File, Query, Response, UploadFile
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.routes.attachments import ALLOWED_EXTENSIONS, stream_file
from app.core.audit import record_audit
from app.core.clock import today
from app.core.config import get_settings
from app.core.errors import AppError, conflict, error_body, not_found
from app.core.file_validation import validate_attachment_bytes
from app.core.idempotency import require_idempotency_key, run_idempotent
from app.core.security import new_session_token, token_digest
from app.core.storage import FileStorage, FileTooLargeError, enforce_user_storage_quota, get_storage
from app.db.models import (
    Attachment,
    Client,
    ClientDelivery,
    ClientDeliveryVersion,
    ClientExtraAcceptance,
    ClientInquiry,
    ClientInquiryFile,
    ClientInquiryMessage,
    ClientInvitation,
    ClientProjectLink,
    ClientProjectMember,
    ClientQuotePreparation,
    ClientQuoteVersion,
    ClientReviewEvent,
    ExtraQuote,
    FreelancerProfile,
    Invoice,
    NotificationDelivery,
    NotificationPreference,
    ProfessionalRecord,
    Project,
    ProjectCalendarEvent,
    ProjectChatSession,
    ProjectManagerRecoveryRequest,
    ProjectMessage,
    ProjectObligation,
    RevisionRequest,
    StoredFile,
    Task,
    User,
    Workspace,
    WorkspaceMember,
)
from app.db.session import get_db
from app.schemas.client_service import (
    AcceptIn,
    DeliveryIn,
    InquiryIn,
    InviteIn,
    MemberIn,
    MessageIn,
    NotificationSettingIn,
    ProfileIn,
    ProjectMemberIn,
    PublicationIn,
    QuoteAcceptIn,
    QuoteIn,
    QuoteJobTypeConfirmIn,
    ReviewIn,
    ReviewInviteIn,
    WorkspaceIn,
)
from app.schemas.sharing import DraftBoard, DraftChoiceOut, DraftChooseIn, PinsIn, RevisionRequestOut
from app.services.action_queue import build_action_queue
from app.services.client_service import (
    can_manage_project,
    check_approver,
    client_can_see_task,
    lock_project_access,
    member,
    project_access,
    project_grant,
    project_not_found,
    project_out,
    require_manager,
    required,
    visible_projects,
)
from app.services.deal_engine import (
    has_project_permission,
    project_initial_scope_from_quote,
    require_work_open,
    sync_obligation_on_delivery_submit,
    sync_obligation_on_review_decision,
)
from app.services.documents import invoice_pdf
from app.services.drafts import IMAGE_TYPES, choose_draft, draft_board, pin_summary, pin_target, save_pins
from app.services.invoices import require_billing_open
from app.services.notifications import email_available
from app.services.portfolio_publication import first_photo_id, public_cards
from app.services.sharing import (
    PRIVATE_DRAFT_PINS,
    TASK_PUBLICATION,
    add_revision_request,
    client_attachment_filter,
    client_visible_tasks,
    shareable_task,
)

router = APIRouter(prefix="/client-service", tags=["client-service"])
Db = Session


def fail(message: str) -> NoReturn:
    raise AppError(409, "client_conflict", message)


@router.get("/workspaces")
def workspaces(user: User = Depends(get_current_user), db: Db = Depends(get_db)) -> list[dict[str, Any]]:
    return [
        dict(id=w.id, name=w.name, role=m.role)
        for w, m in db.execute(
            select(Workspace, WorkspaceMember)
            .join(WorkspaceMember)
            .where(WorkspaceMember.user_id == user.id)
            .order_by(Workspace.created_at)
        )
    ]


@router.post("/workspaces", status_code=201)
def create_workspace(
    body: WorkspaceIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, Any]:
    w = Workspace(name=body.name)
    db.add(w)
    db.flush()
    db.add(WorkspaceMember(workspace_id=w.id, user_id=user.id, role="owner"))
    db.commit()
    return dict(id=w.id, name=w.name, role="owner")


@router.get("/workspaces/{wid}/members")
def members(
    wid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> list[dict[str, Any]]:
    member(db, wid, user.id)
    return [
        dict(id=m.user_id, name=u.name, email=u.email, role=m.role)
        for m, u in db.execute(
            select(WorkspaceMember, User).join(User).where(WorkspaceMember.workspace_id == wid)
        )
    ]


@router.patch("/workspaces/{wid}/members/{uid}")
def change_member(
    wid: UUID, uid: UUID, body: MemberIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, bool]:
    # Lock workspace before all membership writes, including invitation acceptance.
    db.scalar(select(Workspace).where(Workspace.id == wid).with_for_update())
    actor = member(db, wid, user.id, manage=True)
    target = member(db, wid, uid)
    if (target.role == "owner" or body.role == "owner") and actor.role != "owner":
        raise not_found("member")
    if target.role == "owner" and body.role != "owner":
        n = db.scalar(
            select(func.count())
            .select_from(WorkspaceMember)
            .where(WorkspaceMember.workspace_id == wid, WorkspaceMember.role == "owner")
        )
        if n == 1:
            fail("먼저 다른 팀원에게 소유권을 부여하세요")
    target.role = body.role
    if body.role == "viewer":
        for link in db.scalars(
            select(ClientProjectLink).where(
                ClientProjectLink.workspace_id == wid, ClientProjectLink.approver_id == uid
            )
        ):
            link.approver_id = None
    db.commit()
    return {"ok": True}


@router.delete("/workspaces/{wid}/members/{uid}")
def remove_member(
    wid: UUID, uid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, bool]:
    db.scalar(select(Workspace).where(Workspace.id == wid).with_for_update())
    actor = member(db, wid, user.id)
    target = member(db, wid, uid)
    if uid != user.id and actor.role not in ("owner", "admin"):
        raise not_found("member")
    if target.role == "owner":
        if actor.role != "owner":
            raise not_found("member")
        n = db.scalar(
            select(func.count())
            .select_from(WorkspaceMember)
            .where(WorkspaceMember.workspace_id == wid, WorkspaceMember.role == "owner")
        )
        if n == 1:
            fail("마지막 소유자는 제거할 수 없습니다. 먼저 소유권을 이전하세요")
    links = list(db.scalars(select(ClientProjectLink).where(ClientProjectLink.workspace_id == wid)))
    for link in links:
        db.execute(
            delete(ClientProjectMember).where(
                ClientProjectMember.link_id == link.id, ClientProjectMember.user_id == uid
            )
        )
        if link.approver_id == uid:
            link.approver_id = None
    db.delete(target)
    db.commit()
    return {"ok": True}


def invite_out(i: ClientInvitation) -> dict[str, Any]:
    return dict(
        id=i.id,
        email=i.email,
        role=i.role,
        invite_kind=i.invite_kind,
        project_id=i.project_id,
        grant_can_review=i.grant_can_review,
        expires_at=i.expires_at,
        used_at=i.used_at,
        revoked_at=i.revoked_at,
        mail_status=i.mail_status,
    )


def make_invite(
    db: Db, user: User, body: InviteIn | ReviewInviteIn, wid: UUID | None = None, pid: UUID | None = None
) -> dict[str, Any]:
    if body.send_email:
        raise AppError(409, "mail_not_connected", "이메일 발송은 화면 검수 후 연결합니다")
    token = new_session_token()
    if isinstance(body, ReviewInviteIn):
        kind, role, can_review = "project_review", "member", body.can_review
    else:
        kind = "project_connection" if pid is not None else "workspace_membership"
        role, can_review = body.role, False
    i = ClientInvitation(
        creator_id=user.id,
        workspace_id=wid,
        project_id=pid,
        email=body.email.lower(),
        role=role,
        invite_kind=kind,
        grant_can_review=can_review,
        token_hash=token_digest(token),
        expires_at=datetime.now(UTC) + timedelta(days=3),
    )
    db.add(i)
    db.commit()
    return dict(**invite_out(i), token=token)


@router.post("/workspaces/{wid}/invitations", status_code=201)
def team_invite(
    wid: UUID, body: InviteIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, Any]:
    db.scalar(select(Workspace.id).where(Workspace.id == wid).with_for_update())
    member(db, wid, user.id, manage=True)
    return make_invite(db, user, body, wid=wid)


@router.get("/workspaces/{wid}/invitations")
def invitations(wid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)) -> list[dict]:
    member(db, wid, user.id, manage=True)
    return [
        invite_out(i)
        for i in db.scalars(
            select(ClientInvitation)
            .where(
                ClientInvitation.workspace_id == wid,
                ClientInvitation.invite_kind == "workspace_membership",
            )
            .order_by(ClientInvitation.created_at.desc())
        )
    ]


@router.post("/projects/{pid}/connection-invitations", status_code=201)
def project_invite(
    pid: UUID, body: InviteIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, Any]:
    p = db.get(Project, pid)
    if p is None or p.owner_id != user.id:
        raise project_not_found()
    if db.scalar(select(ClientProjectLink.id).where(ClientProjectLink.project_id == pid)):
        fail("이미 기업과 연결된 프로젝트입니다")
    return make_invite(db, user, body, pid=pid)


@router.post("/projects/{pid}/review-invitations", status_code=201)
def create_review_invite(
    pid: UUID, body: ReviewInviteIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, Any]:
    link = db.scalar(select(ClientProjectLink).where(ClientProjectLink.project_id == pid))
    if link is None:
        project = db.get(Project, pid)
        if project is not None and project.owner_id == user.id:
            fail("고객 공간에 연결된 프로젝트에서만 검수 참여를 초대할 수 있습니다")
        raise project_not_found()
    db.scalar(select(Workspace).where(Workspace.id == link.workspace_id).with_for_update(key_share=True))
    db.scalar(select(Project.id).where(Project.id == pid).with_for_update())
    link = require_manager(db, pid, user.id)
    return make_invite(db, user, body, wid=link.workspace_id, pid=pid)


@router.get("/projects/{pid}/review-invitations")
def review_invitations(
    pid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> list[dict[str, Any]]:
    link = require_manager(db, pid, user.id)
    return [
        invite_out(i)
        for i in db.scalars(
            select(ClientInvitation)
            .where(
                ClientInvitation.invite_kind == "project_review",
                ClientInvitation.project_id == pid,
                ClientInvitation.workspace_id == link.workspace_id,
            )
            .order_by(ClientInvitation.created_at.desc())
        )
    ]


@router.delete("/invitations/{iid}")
def revoke_invite(iid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)) -> dict:
    target = db.execute(
        select(ClientInvitation.workspace_id, ClientInvitation.project_id).where(ClientInvitation.id == iid)
    ).one_or_none()
    if target is None:
        raise not_found("invitation")
    if target.workspace_id is not None:
        db.scalar(select(Workspace.id).where(Workspace.id == target.workspace_id).with_for_update())
    if target.project_id is not None:
        db.scalar(select(Project.id).where(Project.id == target.project_id).with_for_update())
    i = db.scalar(select(ClientInvitation).where(ClientInvitation.id == iid).with_for_update())
    if i is None:
        raise not_found("invitation")
    if i.invite_kind == "project_review":
        if i.project_id is None:
            raise not_found("invitation")
        try:
            link = require_manager(db, i.project_id, user.id)
        except AppError as exc:
            if exc.status_code == 404:
                raise not_found("invitation") from exc
            raise
        if link.workspace_id != i.workspace_id:
            raise not_found("invitation")
    elif i.workspace_id:
        actor = _recipient_workspace_member(db, i.workspace_id, user.id)
        if actor is None or actor.role not in ("owner", "admin"):
            raise not_found("invitation")
    elif i.creator_id != user.id:
        raise not_found("invitation")
    i.revoked_at = datetime.now(UTC)
    db.commit()
    return {"ok": True}


def _require_verified_email_for_new_grant(user: User) -> None:
    settings = get_settings()
    if (
        settings.email_verification_required or settings.require_email_verification_for_new_grants
    ) and not user.email_verified:
        raise AppError(
            403,
            "email_verification_required",
            "이 작업을 진행하려면 먼저 이메일을 인증해 주세요.",
        )


class InvitePreviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: str = Field(min_length=8, max_length=200)


def _review_invite_link(db: Db, i: ClientInvitation) -> ClientProjectLink | None:
    link = db.scalar(
        select(ClientProjectLink)
        .where(ClientProjectLink.project_id == i.project_id, ClientProjectLink.workspace_id == i.workspace_id)
        .execution_options(populate_existing=True)
    )
    return link if link is not None and can_manage_project(db, link, i.creator_id) else None


def _team_invite_issuer_active(db: Db, i: ClientInvitation) -> bool:
    if i.invite_kind != "workspace_membership":
        return True
    if i.workspace_id is None:
        return False
    issuer = _recipient_workspace_member(db, i.workspace_id, i.creator_id)
    return issuer is not None and issuer.role in ("owner", "admin")


def _recipient_workspace_member(db: Db, wid: UUID, user_id: UUID) -> WorkspaceMember | None:
    return db.scalar(
        select(WorkspaceMember)
        .where(WorkspaceMember.workspace_id == wid, WorkspaceMember.user_id == user_id)
        .execution_options(populate_existing=True)
    )


def _invite_preview_revision(
    db: Db, i: ClientInvitation, user: User, review_link: ClientProjectLink | None = None
) -> str:
    extra = ""
    if i.workspace_id is not None:
        wm = _recipient_workspace_member(db, i.workspace_id, user.id)
        extra = wm.role if wm is not None else "none"
        if i.invite_kind == "project_review":
            grant = project_grant(db, review_link.id, user.id) if review_link else None
            grant_state = (
                (grant.id, grant.can_review, grant.can_terms, grant.can_finance, grant.can_manage)
                if grant else None
            )
            link_state = (review_link.id, review_link.approver_id) if review_link else None
            extra = f"{extra}:{i.grant_can_review}:{link_state}:{grant_state}"
    elif i.project_id is not None:
        linked = bool(
            db.scalar(select(ClientProjectLink.id).where(ClientProjectLink.project_id == i.project_id))
        )
        extra = "linked" if linked else "unlinked"
    rev_src = (
        f"{i.id}:{i.invite_kind}:{i.workspace_id}:{i.project_id}:{i.role}:{i.expires_at.isoformat()}:{extra}"
    )
    return hashlib.sha256(rev_src.encode()).hexdigest()[:16]


def _accepted_invite_still_accessible(
    db: Db, i: ClientInvitation, user: User, now: datetime
) -> UUID | None:
    """D1: Return destination workspace_id only if same acceptor still holds active access within 30 days."""
    if i.used_at is None or i.revoked_at is not None or i.accepted_user_id != user.id:
        return None
    if i.created_at < now - timedelta(days=30):
        return None
    wid = i.accepted_workspace_id or i.workspace_id
    if wid is None:
        return None
    if _recipient_workspace_member(db, wid, user.id) is None:
        return None
    if i.project_id is not None:
        link = db.scalar(
            select(ClientProjectLink).where(
                ClientProjectLink.project_id == i.project_id,
                ClientProjectLink.workspace_id == wid,
            )
        )
        if link is None:
            return None
        if project_grant(db, link.id, user.id) is None:
            return None
    return wid


def _invitation_error(exc: AppError) -> JSONResponse:
    return JSONResponse(
        error_body(exc.code, exc.message, exc.details),
        status_code=exc.status_code,
        headers={"Cache-Control": "no-store"},
    )


def _unavailable_invitation() -> JSONResponse:
    return _invitation_error(not_found("invitation"))


@router.post("/invitations/preview", response_model=dict[str, Any])
def preview_invite(
    body: InvitePreviewIn,
    response: Response,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any] | JSONResponse:
    """E2: Authenticated pre-accept invite preview with minimal safe metadata & anti-enumeration."""
    response.headers["Cache-Control"] = "no-store"
    digest = token_digest(body.token)
    wid = db.scalar(select(ClientInvitation.workspace_id).where(ClientInvitation.token_hash == digest))
    if wid is not None:
        db.scalar(select(Workspace.id).where(Workspace.id == wid).with_for_update())
    i = db.scalar(select(ClientInvitation).where(ClientInvitation.token_hash == digest))
    now = datetime.now(UTC)
    if i is None or i.revoked_at is not None:
        return _unavailable_invitation()

    if i.used_at is not None:
        accessible_wid = _accepted_invite_still_accessible(db, i, user, now)
        if accessible_wid is not None:
            return dict(
                status="already_accepted",
                invite_kind=i.invite_kind,
                workspace_id=accessible_wid,
                project_id=i.project_id,
                email_matches=True,
                requires_email_verification=False,
            )
        return _unavailable_invitation()

    if i.expires_at <= now or i.email.casefold() != user.email.casefold():
        return _unavailable_invitation()

    review_link = None
    if i.invite_kind == "project_review":
        review_link = _review_invite_link(db, i)
        if review_link is None:
            return _unavailable_invitation()
    if not _team_invite_issuer_active(db, i):
        return _unavailable_invitation()
    try:
        _require_verified_email_for_new_grant(user)
    except AppError as exc:
        return _invitation_error(exc)

    inviter = db.get(User, i.creator_id)
    ws = db.get(Workspace, i.workspace_id) if i.workspace_id else None
    proj = db.get(Project, i.project_id) if i.project_id else None
    if review_link is not None and (ws is None or proj is None):
        return _unavailable_invitation()
    eligible_workspaces: list[dict[str, Any]] = []
    if i.workspace_id is None:
        for w, wm in db.execute(
            select(Workspace, WorkspaceMember)
            .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
            .where(
                WorkspaceMember.user_id == user.id,
                WorkspaceMember.role.in_(("owner", "admin")),
            )
            .order_by(Workspace.created_at)
        ):
            eligible_workspaces.append(dict(id=w.id, name=w.name, role=wm.role))

    preview_revision = _invite_preview_revision(db, i, user, review_link)
    result: dict[str, Any] = dict(
        status="pending",
        invite_kind=i.invite_kind,
        role=i.role,
        inviter_name=inviter.name if inviter else "",
        target_workspace_id=ws.id if ws else None,
        target_workspace_name=ws.name if ws else None,
        target_project_id=proj.id if proj else None,
        target_project_name=proj.name if proj else None,
        expires_at=i.expires_at,
        email_matches=True,
        requires_email_verification=False,
        preview_revision=preview_revision,
        eligible_workspaces=eligible_workspaces,
    )
    if review_link is not None:
        wm = _recipient_workspace_member(db, review_link.workspace_id, user.id)
        can_comment = wm is None or wm.role != "viewer"
        result.update(
            selection_required=False,
            granted_permissions=dict(
                can_comment=can_comment,
                can_review=can_comment and i.grant_can_review,
                can_terms=False,
                can_finance=False,
            ),
        )
    return result


@router.post("/invitations/accept", response_model=dict[str, Any])
def accept_invite(
    body: AcceptIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, Any] | JSONResponse:
    token_hash = token_digest(body.token)
    target = db.execute(
        select(ClientInvitation.id, ClientInvitation.workspace_id, ClientInvitation.project_id)
        .where(ClientInvitation.token_hash == token_hash)
    ).one_or_none()
    if target is None:
        return _unavailable_invitation()

    # Serialize membership changes first, then match project deletion's parent-before-child lock order.
    wid = target.workspace_id or body.workspace_id
    if wid is not None:
        db.scalar(select(Workspace.id).where(Workspace.id == wid).with_for_update())
    project = None
    if target.project_id is not None:
        project = db.scalar(select(Project).where(Project.id == target.project_id).with_for_update())
        if project is None:
            return _unavailable_invitation()
    i = db.scalar(
        select(ClientInvitation)
        .where(ClientInvitation.id == target.id, ClientInvitation.token_hash == token_hash)
        .with_for_update()
    )
    now = datetime.now(UTC)
    if i is None or i.revoked_at is not None:
        return _unavailable_invitation()
    if i.used_at is not None:
        accessible_wid = _accepted_invite_still_accessible(db, i, user, now)
        if accessible_wid is not None:
            receipt: dict[str, Any] = dict(
                workspace_id=accessible_wid, project_id=i.project_id, already_accepted=True
            )
            if i.invite_kind == "project_review":
                receipt["invite_kind"] = i.invite_kind
            return receipt
        return _unavailable_invitation()
    if i.expires_at <= now or i.email.casefold() != user.email.casefold():
        return _unavailable_invitation()
    review_link = None
    if i.invite_kind == "project_review":
        review_link = _review_invite_link(db, i)
        if project is None or review_link is None:
            return _unavailable_invitation()
    if not _team_invite_issuer_active(db, i):
        return _unavailable_invitation()
    _require_verified_email_for_new_grant(user)
    if review_link is not None and project is not None:
        if body.preview_revision is None:
            raise conflict("invitation_confirmation_required", "초대 정보를 먼저 확인한 뒤 수락해 주세요.")
        if project.owner_id == user.id:
            fail("자신의 프로젝트를 클라이언트로 수락할 수 없습니다")
    if body.preview_revision is not None and body.preview_revision != _invite_preview_revision(
        db, i, user, review_link
    ):
        raise conflict(
            "invitation_changed",
            "초대 상태나 권한 정보가 변경되었습니다. 최신 정보를 다시 확인한 뒤 수락해 주세요.",
        )
    if wid is None:
        fail("연결할 워크스페이스를 선택하세요")
    if i.workspace_id:
        existing = _recipient_workspace_member(db, wid, user.id)
        if existing is None:
            db.add(WorkspaceMember(workspace_id=wid, user_id=user.id, role=i.role))
        if review_link is not None:
            can_review = i.grant_can_review and (existing is None or existing.role != "viewer")
            grant = project_grant(db, review_link.id, user.id)
            if grant is None:
                db.add(
                    ClientProjectMember(
                        link_id=review_link.id,
                        user_id=user.id,
                        can_review=can_review,
                        can_finance=False,
                        can_terms=False,
                        can_manage=False,
                    )
                )
            else:
                grant.can_review = grant.can_review or can_review
    else:
        receiver = _recipient_workspace_member(db, wid, user.id)
        if receiver is None or receiver.role not in ("owner", "admin") or project is None:
            return _unavailable_invitation()
        if project.owner_id == user.id:
            fail("자신의 프로젝트를 클라이언트로 수락할 수 없습니다")
        if db.scalar(select(ClientProjectLink.id).where(ClientProjectLink.project_id == project.id)):
            fail("이미 연결된 프로젝트입니다")
        link = ClientProjectLink(project_id=project.id, workspace_id=wid, approver_id=user.id)
        db.add(link)
        db.flush()
        db.add(
            ClientProjectMember(
                link_id=link.id,
                user_id=user.id,
                can_finance=True,
                can_review=True,
                can_terms=True,
                can_manage=True,
            )
        )
    i.used_at = datetime.now(UTC)
    i.accepted_user_id = user.id
    i.accepted_workspace_id = wid
    db.commit()
    if review_link is not None:
        return dict(workspace_id=wid, project_id=i.project_id, invite_kind=i.invite_kind)
    return dict(workspace_id=wid, project_id=i.project_id)


@router.get("/workspaces/{wid}/projects")
def workspace_projects(
    wid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> list[dict]:
    return [project_out(db, p.id, user.id) for p in visible_projects(db, wid, user.id)]


@router.get("/projects/{pid}")
def read_project(pid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)) -> dict:
    return project_out(db, pid, user.id)


@router.get("/projects/{pid}/invoices/{invoice_id}/pdf")
def read_project_invoice_pdf(
    pid: UUID,
    invoice_id: UUID,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> Response:
    project_access(db, pid, user.id, finance=True)
    invoice = db.scalar(select(Invoice).where(Invoice.id == invoice_id, Invoice.project_id == pid))
    if invoice is None or invoice.status != "issued":
        raise not_found("invoice")
    if not invoice.snapshot or not invoice.invoice_no:
        raise not_found("invoice")
    return Response(
        invoice_pdf(invoice.invoice_no, invoice.issue_date, invoice.due_date, invoice.snapshot),
        media_type="application/pdf",
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/projects/{pid}/members")
def project_members(
    pid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> list[dict]:
    _, link, _ = project_access(db, pid, user.id)
    if link is None:
        return []
    return [
        dict(
            id=g.user_id,
            name=u.name,
            can_finance=g.can_finance,
            can_review=bool(g.can_review or g.user_id == link.approver_id),
            can_terms=bool(g.can_terms or g.user_id == link.approver_id),
            approver=g.user_id == link.approver_id,
        )
        for g, u in db.execute(
            select(ClientProjectMember, User).join(User).where(ClientProjectMember.link_id == link.id)
        )
    ]


@router.post("/projects/{pid}/members")
def grant_project(
    pid: UUID, body: ProjectMemberIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict:
    # same lock as reviews: an approver cannot be changed concurrently with a decision
    db.scalar(select(Project).where(Project.id == pid).with_for_update())
    link = require_manager(db, pid, user.id)
    _require_verified_email_for_new_grant(user)
    target = member(db, link.workspace_id, body.user_id)
    if (body.approver or body.can_review or body.can_terms) and target.role == "viewer":
        fail("열람자는 검수·합의·승인 권한을 가질 수 없습니다")
    if body.can_manage and target.role not in ("owner", "admin"):
        fail("공간 소유자나 관리자에게만 프로젝트 관리 권한을 부여할 수 있습니다")
    grant = db.scalar(
        select(ClientProjectMember).where(
            ClientProjectMember.link_id == link.id, ClientProjectMember.user_id == body.user_id
        )
    )
    if grant is None:
        grant = ClientProjectMember(
            link_id=link.id,
            user_id=body.user_id,
            can_finance=body.can_finance,
            can_review=body.can_review or body.approver,
            can_terms=body.can_terms or body.approver,
            can_manage=bool(body.can_manage),
        )
        db.add(grant)
    else:
        grant.can_finance = body.can_finance
        if body.approver or "can_review" in body.model_fields_set:
            grant.can_review = body.can_review or body.approver
        if body.approver or "can_terms" in body.model_fields_set:
            grant.can_terms = body.can_terms or body.approver
    if body.can_manage is not None:
        grant.can_manage = body.can_manage
        if body.can_manage:
            db.flush()
            record_audit(
                db, actor_id=user.id, action="project_member.manage_granted",
                target_type="client_project_member", target_id=grant.id,
            )
    if body.approver:
        link.approver_id = body.user_id
    elif link.approver_id == body.user_id:
        link.approver_id = None
    db.commit()
    return {"ok": True}


@router.delete("/projects/{pid}/members/{uid}")
def revoke_project(
    pid: UUID, uid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict:
    db.scalar(select(Project).where(Project.id == pid).with_for_update())
    link = require_manager(db, pid, user.id)
    db.execute(
        delete(ClientProjectMember).where(
            ClientProjectMember.link_id == link.id, ClientProjectMember.user_id == uid
        )
    )
    if link.approver_id == uid:
        link.approver_id = None
    db.commit()
    return {"ok": True}


@router.put("/projects/{pid}/published-tasks")
def publish_tasks(
    pid: UUID, body: PublicationIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict:
    p = db.scalar(select(Project).where(Project.id == pid).with_for_update())
    if p is None or p.owner_id != user.id:
        raise project_not_found()
    tasks = list(db.scalars(select(Task).where(Task.project_id == pid)))
    shareable_ids = set(db.scalars(select(Task.id).where(Task.project_id == pid, shareable_task(pid))))
    published_ids = set(body.task_ids)
    if published_ids - shareable_ids:
        raise not_found("task")
    for task in tasks:
        task.client_visible = task.id in published_ids
    record_audit(db, actor_id=user.id, action=TASK_PUBLICATION, target_type="project", target_id=pid)
    db.commit()
    return {"ok": True}


@router.post("/projects/{pid}/deliveries", status_code=201)
def submit_delivery(
    pid: UUID, body: DeliveryIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict:
    p = db.scalar(select(Project).where(Project.id == pid).with_for_update())
    if p is None or p.owner_id != user.id:
        raise project_not_found()
    snapshots = []
    for aid in dict.fromkeys(body.attachment_ids):
        a = db.get(Attachment, aid)
        if a is None or a.owner_id != user.id or a.project_id != pid or a.kind != "deliverable":
            raise not_found("attachment")
        snapshots.append(dict(id=str(a.id), title=a.title, url=a.url, has_file=bool(a.file_id), memo=a.memo))
    record_snapshots = []
    for rid in dict.fromkeys(body.professional_record_ids):
        record = db.get(ProfessionalRecord, rid)
        if (
            record is None
            or record.project_id != pid
            or record.kind not in ("requirement", "developer_preview")
        ):
            raise not_found("record")
        record_snapshots.append(
            dict(
                id=str(record.id),
                kind=record.kind,
                title=record.title,
                revision=record.revision,
                payload=dict(record.payload),
            )
        )
    task_snapshots = []
    for tid in dict.fromkeys(body.task_ids):
        task = db.get(Task, tid)
        if task is None or task.project_id != pid:
            raise not_found("task")
        task_snapshots.append(
            dict(
                id=str(task.id),
                title=task.title,
                status=task.status,
                due_date=task.due_date.isoformat() if task.due_date else None,
            )
        )
    d = db.get(ClientDelivery, body.delivery_id) if body.delivery_id else None
    if body.delivery_id and (d is None or d.project_id != pid):
        raise not_found("delivery")
    ob_id = body.obligation_id
    if ob_id is not None:
        ob = db.get(ProjectObligation, ob_id)
        if ob is None or ob.project_id != pid:
            raise not_found("obligation")
    if d is None:
        d = ClientDelivery(project_id=pid, title=body.title, obligation_id=ob_id)
        db.add(d)
        db.flush()
    elif ob_id is not None and d.obligation_id is None:
        d.obligation_id = ob_id
    count = (
        db.scalar(
            select(func.count())
            .select_from(ClientDeliveryVersion)
            .where(ClientDeliveryVersion.delivery_id == d.id)
        )
        or 0
    )
    v = ClientDeliveryVersion(
        delivery_id=d.id,
        seq=count + 1,
        payload=dict(
            note=body.note,
            attachments=snapshots,
            professional_records=record_snapshots,
            tasks=task_snapshots,
        ),
        due_date=body.due_date,
    )
    db.add(v)
    sync_obligation_on_delivery_submit(db, d)
    db.commit()
    return {"id": v.id, "delivery_id": d.id, "seq": v.seq}


@router.get("/projects/{pid}/drafts", response_model=DraftBoard)
def project_drafts(
    pid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> DraftBoard:
    project, _, _ = project_access(db, pid, user.id)
    if project.owner_id == user.id:
        return draft_board(db, pid, with_history=True)
    return draft_board(
        db, pid, with_history=True,
        attachment_filter=client_attachment_filter(pid),
        pin_filter=(RevisionRequest.project_id == pid) & or_(
            RevisionRequest.task_id.is_(None), RevisionRequest.task_id.in_(client_visible_tasks(pid))
        ),
    )


@router.post("/projects/{pid}/drafts/{aid}/choose", status_code=201, response_model=DraftChoiceOut)
def choose_project_draft(
    pid: UUID,
    aid: UUID,
    body: DraftChooseIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> DraftChoiceOut:
    project, link, _ = lock_project_access(db, pid, user.id)
    if project.owner_id == user.id or link is None:
        raise not_found("draft")
    check_approver(db, link, user.id)
    if project.status != "active":
        fail("종료된 프로젝트의 시안은 선택할 수 없습니다")
    require_work_open(project)
    row = choose_draft(
        db, pid, aid, user.name, body.note,
        attachment_filter=client_attachment_filter(pid), approver_id=user.id,
    )
    db.commit()
    db.refresh(row)
    return DraftChoiceOut.model_validate(row, from_attributes=True)


@router.post("/projects/{pid}/drafts/{aid}/pins", status_code=201, response_model=RevisionRequestOut)
def submit_project_pins(
    pid: UUID,
    aid: UUID,
    body: PinsIn,
    idempotency_key: str = Depends(require_idempotency_key),
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> JSONResponse:
    project, link, _ = lock_project_access(db, pid, user.id)
    if project.owner_id == user.id or link is None:
        raise not_found("draft")
    check_approver(db, link, user.id)
    if project.status != "active":
        fail("종료된 프로젝트에는 수정 요청을 보낼 수 없습니다")
    require_work_open(project)

    def handler() -> tuple[int, dict[str, Any]]:
        attachment = pin_target(db, pid, aid, client_attachment_filter(pid))
        request = add_revision_request(
            db, pid, pin_summary(attachment.title, body.pins), user.name, attachment.task_id,
            confirmed_round=True,
        )
        record_audit(
            db, actor_id=user.id, action=PRIVATE_DRAFT_PINS,
            target_type="revision_request", target_id=request.id,
        )
        save_pins(db, attachment, body.pins, user.name, request.id)
        db.flush()
        return 201, RevisionRequestOut.model_validate(request).model_dump(mode="json")

    status, payload = run_idempotent(
        db, user.id, idempotency_key,
        {"operation": "client_draft_pins", "project_id": str(pid), "draft_id": str(aid), **body.model_dump()},
        handler,
    )
    db.commit()
    return JSONResponse(payload, status_code=status)


@router.post("/versions/{vid}/reviews")
def review(
    vid: UUID, body: ReviewIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict:
    v = db.get(ClientDeliveryVersion, vid)
    d = db.get(ClientDelivery, v.delivery_id) if v else None
    if d is None or v is None:
        raise not_found("version")
    db.scalar(select(Project).where(Project.id == d.project_id).with_for_update())
    p, link, m = project_access(db, d.project_id, user.id, write=True)
    if body.attachment_id is not None:
        attachment = db.get(Attachment, body.attachment_id)
        exchanged = db.scalar(
            select(ProjectMessage.id).where(
                ProjectMessage.project_id == d.project_id,
                ProjectMessage.attachment_id == body.attachment_id,
            )
        )
        delivered = any(str(body.attachment_id) == item["id"] for item in v.payload.get("attachments", []))
        if (
            attachment is None
            or attachment.project_id != d.project_id
            or (exchanged is None and not delivered)
        ):
            raise not_found("attachment")
    decision = body.kind in ("approved", "changes")
    if decision:
        if link is None or p.owner_id == user.id:
            raise AppError(403, "approver_required", "클라이언트 최종 승인자가 처리해야 합니다")
        if not has_project_permission(db, link, user.id, "review"):
            raise AppError(403, "approver_required", "최종 승인자 또는 검수 권한자만 처리할 수 있습니다")
        latest = db.scalar(
            select(func.max(ClientDeliveryVersion.seq)).where(ClientDeliveryVersion.delivery_id == d.id)
        )
        if v.seq != latest:
            fail("최신 버전에서 검수를 진행하세요")
        previous = db.scalar(
            select(ClientReviewEvent).where(
                ClientReviewEvent.version_id == vid, ClientReviewEvent.kind.in_(("approved", "changes"))
            )
        )
        if previous:
            if (
                previous.kind == body.kind
                and previous.actor_id == user.id
                and previous.body == body.body
                and previous.target_screen == ((body.target_screen or "").strip() or None)
                and previous.target_page == body.target_page
                and previous.target_seconds == body.target_seconds
                and previous.device == ((body.device or "").strip() or None)
                and previous.browser == ((body.browser or "").strip() or None)
                and previous.attachment_id == body.attachment_id
            ):
                return {"ok": True, "id": previous.id}
            fail("이 버전은 이미 검수가 종료되었습니다")
    rev = (
        add_revision_request(db, p.id, body.body, user.name, None, confirmed_round=True)
        if body.kind == "changes"
        else None
    )
    event = ClientReviewEvent(
        version_id=vid,
        actor_id=user.id,
        actor_name=user.name,
        workspace_name=required(db, Workspace, link.workspace_id).name if link and m else "프리랜서",
        kind=body.kind,
        body=body.body,
        target_screen=(body.target_screen or "").strip() or None,
        target_page=body.target_page,
        target_seconds=body.target_seconds,
        device=(body.device or "").strip() or None,
        browser=(body.browser or "").strip() or None,
        attachment_id=body.attachment_id,
        revision_request_id=rev.id if rev else None,
    )
    db.add(event)
    if decision:
        sync_obligation_on_review_decision(db, d, v, body.kind, user.id)
    if body.kind == "changes":
        db.add(
            ProjectMessage(
                project_id=p.id,
                actor_id=user.id,
                actor_name=user.name,
                actor_side="client",
                body=f"[공식 수정 요청] {d.title} v{v.seq}\n{body.body}",
            )
        )
    record_audit(
        db,
        actor_id=user.id,
        action=f"client.review.{body.kind}",
        target_type="delivery_version",
        target_id=vid,
    )
    db.commit()
    return {"ok": True, "id": event.id}


@router.get("/projects/{pid}/attachments/{aid}/file", response_class=StreamingResponse)
def client_file(
    pid: UUID,
    aid: UUID,
    preview: bool = Query(default=False),
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
    storage: FileStorage = Depends(get_storage),
) -> StreamingResponse:
    p, _, _ = project_access(db, pid, user.id)
    stmt = select(Attachment).where(Attachment.id == aid, Attachment.project_id == pid)
    if p.owner_id != user.id:
        stmt = stmt.where(client_attachment_filter(pid))
    a = db.scalar(stmt)
    if a is None:
        raise not_found("file")
    if p.owner_id != user.id:
        published = any(
            str(aid) == x["id"]
            for v in db.scalars(
                select(ClientDeliveryVersion).join(ClientDelivery).where(ClientDelivery.project_id == pid)
            )
            for x in v.payload["attachments"]
        )
        exchanged = db.scalar(
            select(ProjectMessage.id).where(
                ProjectMessage.project_id == pid, ProjectMessage.attachment_id == aid
            )
        )
        if not published and not exchanged and a.kind != "draft":
            raise not_found("file")
    f = db.get(StoredFile, a.file_id) if a.file_id else None
    if f is None or f.deleted_at is not None:
        raise not_found("file")
    return stream_file(f, storage, not (preview and f.mime_type in IMAGE_TYPES))


@router.post("/extra-quotes/{qid}/accept")
def accept_extra(qid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)) -> dict:
    q = db.get(ExtraQuote, qid)
    if q is None:
        raise not_found("quote")
    project = db.get(Project, q.project_id)
    if project is None:
        raise not_found("quote")
    if user.id in (project.owner_id, q.owner_id):
        raise AppError(403, "client_only", "별도의 고객 계정만 추가 견적을 수락할 수 있습니다.")
    try:
        project, link, _ = lock_project_access(db, q.project_id, user.id)
    except AppError as exc:
        if exc.status_code == 404:
            raise not_found("quote") from exc
        raise
    if link is None:
        raise not_found("quote")
    grant = project_grant(db, link.id, user.id)
    if grant is None or not grant.can_finance:
        raise not_found("quote")
    if not grant.can_terms:
        raise AppError(
            403,
            "terms_permission_required",
            "조건 합의와 비용 합의 권한이 있는 고객 담당자만 추가 견적을 수락할 수 있습니다.",
        )
    if not db.scalar(select(ClientExtraAcceptance.id).where(ClientExtraAcceptance.quote_id == qid)):
        require_work_open(project)
        require_billing_open(project)
        db.add(
            ClientExtraAcceptance(
                quote_id=qid,
                actor_id=user.id,
                payload=dict(title=q.title, description=q.description, amount=str(q.amount)),
            )
        )
    db.commit()
    return {"ok": True}


@router.get("/profile")
def my_profile(user: User = Depends(get_current_user), db: Db = Depends(get_db)) -> dict:
    p = db.get(FreelancerProfile, user.id)
    return (
        dict(
            id=user.id,
            name=user.name,
            published=p.published,
            search_visible=p.published and bool(public_cards(db, user.id)),
            **p.payload,
        )
        if p else {}
    )


def _expert_portfolio(db: Db, owner_id: UUID, payload: dict[str, Any]) -> list[dict[str, Any]]:
    works = []
    for item in public_cards(db, owner_id):
        slug = item.share_slug
        photo_id = first_photo_id(db, item)
        if photo_id is None:
            continue
        works.append(
            dict(
                title=item.title,
                description=item.description or "",
                contribution="완료한 프로젝트의 공개 작업",
                url=f"/p/{slug}",
                image_url=f"/api/v1/public/portfolio/{slug}/assets/{photo_id}/file",
                client_name="",
                feedback="",
                assets_consent=True,
                client_name_consent=False,
                feedback_consent=False,
                verified=True,
            )
        )
    return works + payload.get("portfolio", [])


@router.put("/profile")
def save_profile(body: ProfileIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)) -> dict:
    if body.published and not public_cards(db, user.id):
        raise conflict(
            "public_portfolio_required",
            "전문가 찾기에 공개하려면 사진 5장 이상이 있는 전체 공개 포트폴리오 카드가 필요합니다.",
        )
    p = db.get(FreelancerProfile, user.id)
    if p is None:
        p = FreelancerProfile(id=user.id)
        db.add(p)
    p.published = body.published
    p.payload = body.model_dump(mode="json", exclude={"published"})
    p.updated_at = datetime.now(UTC)
    db.commit()
    return dict(id=user.id, name=user.name, published=p.published, search_visible=p.published, **p.payload)


def _price_with_vat(price: object, vat: str) -> Decimal | None:
    """부가세 별도 가격은 원 단위(ROUND_HALF_UP) 부가세를 더한 합계로 비교한다.

    부가세 포함·해당 없음은 등록 가격이 곧 합계다. 예전 프로필(vat 없음)은
    저장 기본값과 같이 부가세 별도로 본다.
    """
    if price is None:
        return None
    amount = Decimal(str(price))
    if vat != "excluded":
        return amount
    tax = (amount * Decimal("0.1")).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    return amount + tax


@router.get("/experts")
def experts(
    q: str = Query(default="", max_length=150),
    job: str = Query(default="", max_length=30),
    budget: Decimal | None = Query(default=None, ge=0, max_digits=14, decimal_places=0),
    due: date | None = None,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> list[dict]:
    rows = db.execute(select(FreelancerProfile, User).join(User).where(FreelancerProfile.published.is_(True)))
    out = []
    search_query = q.casefold()
    for p, u in rows:
        if not public_cards(db, u.id):
            continue
        data = p.payload
        works = _expert_portfolio(db, u.id, data)
        if job and data.get("job_type") != job:
            continue
        if search_query:
            searchable = [
                u.name, data.get("headline", ""), data.get("bio", ""), *(data.get("services") or [])
            ]
            for work in works:
                searchable.extend(work.get(field, "") for field in ("title", "description", "contribution"))
            if search_query not in " ".join(searchable).casefold():
                continue
        # 업무별 가격이 있으면 예산에 드는 업무가 하나라도 있는 사람만 남긴다.
        service_prices = [
            (str(item.get("name") or "").strip(), item.get("price"))
            for item in (data.get("service_items") or [])
            if isinstance(item, dict)
        ] or [("", data.get("price"))]
        # 견적 협의(quote)는 금액이 확정 가격이 아니므로 예산으로 거르지 않는다.
        quote_only = data.get("price_type") == "quote"
        # 부가세 별도(excluded)면 세금 포함 합계로, 포함·해당 없음은 등록 가격으로 비교한다.
        vat = data.get("vat") or "excluded"
        affordable: list[str] = []
        if budget is not None and not quote_only:
            totals = [(name, _price_with_vat(value, vat)) for name, value in service_prices]
            affordable = [
                name for name, total in totals if total is not None and total <= budget
            ]
            known = [total for _, total in totals if total is not None]
            if known and len(known) == len(totals) and not affordable:
                continue
        available = data.get("available_from")
        if due and available and date.fromisoformat(available) > due:
            continue
        reasons = []
        if job:
            reasons.append("선택한 업무 분야 일치")
        if q:
            reasons.append("프로필 또는 작업 사례에 검색어 포함")
        if budget is not None:
            vat_prefix = "부가세 포함 " if vat == "excluded" else ""
            if quote_only or not affordable:
                reasons.append("가격 협의 필요")
            elif any(name for name, _ in service_prices):
                affordable_names = [name for name, _ in service_prices if name in affordable]
                names = ", ".join(f"‘{name}’" for name in affordable_names[:2])
                more = f" 등 {len(affordable_names)}개" if len(affordable_names) > 2 else ""
                reasons.append(f"{names}{more} 업무가 {vat_prefix}예산 이내 · 최종 견적 확인 필요")
            else:
                reasons.append(f"{vat_prefix}제시 가격이 예산 이하 · 최종 견적 확인 필요")
        if due:
            days = data.get("days")
            if available and days:
                start = max(today(), date.fromisoformat(available))
                reasons.append(
                    "등록된 기간 기준 납기 내 작업 가능"
                    if start + timedelta(days=days) <= due
                    else "희망 납기 협의 필요"
                )
            else:
                reasons.append("작업 일정 확인 필요")
        out.append({"id": u.id, "name": u.name, **data, "portfolio": works, "reasons": reasons})
    return sorted(out, key=lambda x: str(x["name"]))


@router.get("/experts/{uid}")
def expert(uid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)) -> dict:
    p = db.get(FreelancerProfile, uid)
    if p is None or not p.published or not public_cards(db, uid):
        raise not_found("profile")
    return {
        "id": p.id,
        "name": required(db, User, uid).name,
        **p.payload,
        "portfolio": _expert_portfolio(db, uid, p.payload),
    }


def inquiry_access(
    db: Db, iid: UUID, user: User, write: bool = False, *, lock: bool = False, resource: str = "inquiry"
) -> ClientInquiry:
    stmt = select(ClientInquiry).where(ClientInquiry.id == iid).execution_options(populate_existing=True)
    i = db.scalar(stmt.with_for_update() if lock else stmt)
    if i is None:
        raise not_found(resource)
    if i.freelancer_id == user.id:
        if i.status == "draft":
            raise not_found(resource)
        return i
    # Inquiries are private to their creator until the resulting project is granted.
    if i.creator_id != user.id:
        raise not_found(resource)
    try:
        m = member(db, i.workspace_id, user.id)
    except AppError as exc:
        if exc.status_code == 404:
            raise not_found(resource) from exc
        raise
    if write and m.role == "viewer":
        raise not_found(resource)
    return i


def _readiness_revision(quote_id: UUID, latest_quote_id: UUID | None, job_type: str | None) -> str:
    raw = f"{quote_id}:{latest_quote_id or ''}:{job_type or ''}".encode()
    return hashlib.sha256(raw).hexdigest()[:24]


def _quote_view_url(
    i: ClientInquiry,
    quote_id: UUID | None,
    *,
    for_freelancer: bool,
    action: str | None = None,
) -> str:
    if for_freelancer:
        base = f"/client-requests?inquiry={i.id}"
        if quote_id:
            base += f"&quote={quote_id}"
        if action:
            base += f"&action={action}"
        return base
    base = f"/client/inquiries?workspace={i.workspace_id}&inquiry={i.id}"
    if quote_id:
        base += f"&quote={quote_id}"
    return base


def inquiry_out(db: Db, i: ClientInquiry, viewer: User | None = None) -> dict[str, Any]:
    provider = required(db, User, i.freelancer_id)
    workspace_row = required(db, Workspace, i.workspace_id)
    quote_rows = list(
        db.scalars(
            select(ClientQuoteVersion)
            .where(ClientQuoteVersion.inquiry_id == i.id)
            .order_by(ClientQuoteVersion.seq)
        )
    )
    quote_ids = [q.id for q in quote_rows]
    preps = (
        {
            p.quote_id: p
            for p in db.scalars(
                select(ClientQuotePreparation).where(ClientQuotePreparation.quote_id.in_(quote_ids))
            )
        }
        if quote_ids
        else {}
    )
    latest_q = quote_rows[-1] if quote_rows else None
    latest_qid = latest_q.id if latest_q else None

    is_freelancer = viewer is not None and viewer.id == i.freelancer_id
    can_client_manage = False
    if viewer is not None and viewer.id == i.creator_id and viewer.id != i.freelancer_id:
        wm = db.scalar(
            select(WorkspaceMember).where(
                WorkspaceMember.workspace_id == i.workspace_id,
                WorkspaceMember.user_id == viewer.id,
            )
        )
        can_client_manage = wm is not None and wm.role in ("owner", "admin")

    profile_job_hint: str | None = None
    if is_freelancer:
        prof = db.get(FreelancerProfile, i.freelancer_id)
        if prof and isinstance(prof.payload, dict):
            raw_hint = prof.payload.get("job_type")
            if isinstance(raw_hint, str) and raw_hint:
                profile_job_hint = raw_hint

    quotes_out: list[dict[str, Any]] = []
    for q in quote_rows:
        prep = preps.get(q.id)
        is_latest = latest_qid == q.id
        if q.accepted_at is not None:
            prep_state = "contracted"
            prep_job = prep.accepted_job_type if prep else None
            prep_source = "accepted_snapshot" if prep_job else "unknown"
        elif i.status == "contracted" or not is_latest:
            prep_state = "superseded"
            prep_job = None
            prep_source = "unknown"
        elif provider.job_type is not None:
            prep_state = "ready"
            prep_job = provider.job_type
            prep_source = "user_default"
        elif prep is not None and prep.requested_at is not None:
            prep_state = "requested"
            prep_job = None
            prep_source = "unknown"
        else:
            prep_state = "required"
            prep_job = None
            prep_source = "unknown"

        quotes_out.append(
            dict(
                id=q.id,
                seq=q.seq,
                payload=q.payload,
                accepted_at=q.accepted_at,
                accepted_by=q.accepted_by,
                preparation=dict(
                    state=prep_state,
                    job_type=prep_job,
                    source=prep_source,
                    readiness_revision=_readiness_revision(q.id, latest_qid, provider.job_type),
                    requested_at=prep.requested_at if prep else None,
                    confirmed_at=prep.confirmed_at if prep else None,
                    confirmed_job_type=prep.confirmed_job_type if prep else None,
                    can_request=can_client_manage and prep_state in ("required", "requested"),
                    can_confirm=is_freelancer and prep_state in ("required", "requested", "ready"),
                    can_accept=can_client_manage and prep_state == "ready",
                    profile_job_type_hint=profile_job_hint if is_freelancer else None,
                ),
            )
        )

    view_url = (
        _quote_view_url(i, latest_qid, for_freelancer=is_freelancer)
        if viewer is not None
        else None
    )
    return dict(
        id=i.id,
        workspace_id=i.workspace_id,
        freelancer_id=i.freelancer_id,
        freelancer_name=provider.name,
        creator_id=i.creator_id,
        client_name=workspace_row.name,
        payload=i.payload,
        status=i.status,
        project_id=i.project_id,
        latest_quote_id=latest_qid,
        view_url=view_url,
        quotes=quotes_out,
        messages=[
            dict(id=m.id, actor_name=m.actor_name, body=m.body, created_at=m.created_at)
            for m in db.scalars(
                select(ClientInquiryMessage)
                .where(ClientInquiryMessage.inquiry_id == i.id)
                .order_by(ClientInquiryMessage.created_at)
            )
        ],
        reference_files=[
            dict(
                id=entry.id,
                name=stored.original_name,
                size=stored.size_bytes,
                url=f"/api/v1/client-service/inquiries/{i.id}/files/{entry.id}",
            )
            for entry, stored in db.execute(
                select(ClientInquiryFile, StoredFile)
                .join(StoredFile, StoredFile.id == ClientInquiryFile.file_id)
                .where(ClientInquiryFile.inquiry_id == i.id, StoredFile.deleted_at.is_(None))
                .order_by(ClientInquiryFile.created_at, ClientInquiryFile.id)
            )
        ],
    )


@router.get("/inquiries")
def inquiries(
    wid: UUID | None = None, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> list[dict[str, Any]]:
    if wid:
        member(db, wid, user.id)
        stmt = select(ClientInquiry).where(
            ClientInquiry.workspace_id == wid, ClientInquiry.creator_id == user.id
        )
    else:
        stmt = select(ClientInquiry).where(
            ClientInquiry.freelancer_id == user.id, ClientInquiry.status != "draft"
        )
    return [inquiry_out(db, i, user) for i in db.scalars(stmt.order_by(ClientInquiry.created_at.desc()))]


@router.get("/inquiries/{iid}")
def read_inquiry(
    iid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, Any]:
    i = inquiry_access(db, iid, user)
    return inquiry_out(db, i, user)


@router.get("/inquiry-actions")
def inquiry_actions(user: User = Depends(get_current_user), db: Db = Depends(get_db)) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []

    # 1) Freelancer side: latest quote has a client job_type request still needing confirmation
    provider_inquiries = list(
        db.scalars(
            select(ClientInquiry)
            .where(ClientInquiry.freelancer_id == user.id, ClientInquiry.status == "quoted")
            .order_by(ClientInquiry.created_at.desc())
        )
    )
    for i in provider_inquiries:
        latest_q = db.scalar(
            select(ClientQuoteVersion)
            .where(ClientQuoteVersion.inquiry_id == i.id)
            .order_by(ClientQuoteVersion.seq.desc())
            .limit(1)
        )
        if latest_q is None or latest_q.accepted_at is not None:
            continue
        prep = db.get(ClientQuotePreparation, latest_q.id)
        if prep is None or prep.requested_at is None or user.job_type is not None:
            continue
        ws = required(db, Workspace, i.workspace_id)
        items.append(
            dict(
                inquiry_id=i.id,
                quote_id=latest_q.id,
                quote_seq=latest_q.seq,
                title=i.payload.get("title", ""),
                counterparty_name=ws.name,
                workspace_id=i.workspace_id,
                side="freelancer",
                preparation_state="requested",
                next_action="기본 업무 종류 확인",
                view_url=_quote_view_url(i, latest_q.id, for_freelancer=True, action="job-type"),
            )
        )

    # 2) Client side: inquiries created by user where user is still owner/admin and requested job_type
    client_inquiries = list(
        db.scalars(
            select(ClientInquiry)
            .where(ClientInquiry.creator_id == user.id, ClientInquiry.status == "quoted")
            .order_by(ClientInquiry.created_at.desc())
        )
    )
    for i in client_inquiries:
        if i.freelancer_id == user.id:
            continue
        wm = db.scalar(
            select(WorkspaceMember).where(
                WorkspaceMember.workspace_id == i.workspace_id,
                WorkspaceMember.user_id == user.id,
            )
        )
        if wm is None or wm.role not in ("owner", "admin"):
            continue
        latest_q = db.scalar(
            select(ClientQuoteVersion)
            .where(ClientQuoteVersion.inquiry_id == i.id)
            .order_by(ClientQuoteVersion.seq.desc())
            .limit(1)
        )
        if latest_q is None or latest_q.accepted_at is not None:
            continue
        prep = db.get(ClientQuotePreparation, latest_q.id)
        if prep is None or prep.requested_at is None:
            continue
        provider = required(db, User, i.freelancer_id)
        state = "ready" if provider.job_type is not None else "requested"
        items.append(
            dict(
                inquiry_id=i.id,
                quote_id=latest_q.id,
                quote_seq=latest_q.seq,
                title=i.payload.get("title", ""),
                counterparty_name=provider.name,
                workspace_id=i.workspace_id,
                side="client",
                preparation_state=state,
                next_action="견적 다시 확인·수락" if state == "ready" else "전문가 보완 대기 중",
                view_url=_quote_view_url(i, latest_q.id, for_freelancer=False),
            )
        )

    return items


def _require_public_expert(db: Db, freelancer_id: UUID) -> None:
    profile = db.get(FreelancerProfile, freelancer_id, populate_existing=True)
    if profile is None or not profile.published or not public_cards(db, freelancer_id):
        raise not_found("profile")


@router.post("/workspaces/{wid}/inquiries", status_code=201)
def create_inquiry(
    wid: UUID, body: InquiryIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict:
    m = member(db, wid, user.id)
    if m.role == "viewer":
        raise not_found("workspace")
    _require_public_expert(db, body.freelancer_id)
    if body.freelancer_id == user.id:
        fail("자신에게 의뢰할 수 없습니다")
    i = ClientInquiry(
        workspace_id=wid,
        creator_id=user.id,
        freelancer_id=body.freelancer_id,
        payload=body.model_dump(mode="json", exclude={"freelancer_id", "send"}),
        status="sent" if body.send else "draft",
    )
    db.add(i)
    db.commit()
    return inquiry_out(db, i, user)


def _inquiry_with_upload_slot(db: Db, iid: UUID, user: User, *, lock: bool = False) -> ClientInquiry:
    i = inquiry_access(db, iid, user, write=True, lock=lock)
    if i.creator_id != user.id or i.status != "draft":
        raise not_found("inquiry")
    count = db.scalar(
        select(func.count(ClientInquiryFile.id)).where(ClientInquiryFile.inquiry_id == iid)
    ) or 0
    if count >= 10:
        raise AppError(422, "too_many_files", "참고 파일은 최대 10개까지 첨부할 수 있습니다.")
    return i


@router.post("/inquiries/{iid}/files", status_code=201)
def upload_inquiry_file(
    iid: UUID,
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
    storage: FileStorage = Depends(get_storage),
) -> dict[str, Any]:
    _inquiry_with_upload_slot(db, iid, user)
    owner_id = user.id
    # Release the preflight membership lock before writing the file. The final check locks inquiry first.
    db.rollback()

    filename = os.path.basename((file.filename or "").replace("\\", "/")).strip()[:200] or "file"
    ext = os.path.splitext(filename)[1].lower()
    if ext not in ALLOWED_EXTENSIONS or ext in {".apk", ".ipa"}:
        raise AppError(422, "file_type_not_allowed", "이 파일 형식은 첨부할 수 없습니다.")
    head = file.file.read(4096)
    file.file.seek(0)
    validate_attachment_bytes(ext, head)

    max_mb = get_settings().max_upload_mb
    try:
        stored = storage.put(owner_id, file.file, max_mb * 1024 * 1024)
    except FileTooLargeError as exc:
        raise AppError(413, "file_too_large", f"파일 크기는 {max_mb}MB 이하여야 합니다.") from exc
    try:
        i = _inquiry_with_upload_slot(db, iid, user, lock=True)
        enforce_user_storage_quota(db, owner_id, stored.size_bytes)
        row = StoredFile(
            owner_id=owner_id,
            storage_kind=stored.storage_kind,
            object_key=stored.object_key,
            size_bytes=stored.size_bytes,
            sha256=stored.sha256,
            mime_type=mimetypes.guess_type(filename)[0] or "application/octet-stream",
            original_name=filename,
        )
        db.add(row)
        db.flush()
        db.add(ClientInquiryFile(inquiry_id=iid, file_id=row.id))
        db.commit()
    except Exception:
        db.rollback()
        storage.delete(stored.object_key)
        raise
    return inquiry_out(db, i, user)


@router.get("/inquiries/{iid}/files/{reference_id}", response_class=StreamingResponse)
def download_inquiry_file(
    iid: UUID,
    reference_id: UUID,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
    storage: FileStorage = Depends(get_storage),
) -> StreamingResponse:
    inquiry_access(db, iid, user)
    entry = db.scalar(
        select(ClientInquiryFile).where(
            ClientInquiryFile.id == reference_id,
            ClientInquiryFile.inquiry_id == iid,
        )
    )
    stored = db.get(StoredFile, entry.file_id) if entry else None
    if stored is None or stored.deleted_at is not None:
        raise not_found("file")
    return stream_file(stored, storage, download=True)


@router.post("/inquiries/{iid}/send")
def send_inquiry(
    iid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, Any]:
    i = inquiry_access(db, iid, user, write=True, lock=True)
    if i.creator_id != user.id:
        raise not_found("inquiry")
    if i.status == "draft":
        _require_public_expert(db, i.freelancer_id)
        i.status = "sent"
    db.commit()
    return inquiry_out(db, i, user)


@router.post("/inquiries/{iid}/messages")
def inquiry_message(
    iid: UUID, body: MessageIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, Any]:
    i = inquiry_access(db, iid, user, write=True, lock=True)
    db.add(ClientInquiryMessage(inquiry_id=i.id, actor_id=user.id, actor_name=user.name, body=body.body))
    if i.status == "sent":
        i.status = "negotiating"
    db.commit()
    return inquiry_out(db, i, user)


@router.post("/inquiries/{iid}/quotes", status_code=201)
def propose_quote(
    iid: UUID, body: QuoteIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, Any]:
    i = inquiry_access(db, iid, user, write=True, lock=True)
    if i.freelancer_id != user.id:
        raise not_found("inquiry")
    if i.status == "contracted" or i.project_id is not None:
        fail("확정된 계약은 변경할 수 없습니다")
    if body.client_due_date > body.due_date:
        fail("자료 제공일은 납품일 이전이어야 합니다")
    seq = (
        db.scalar(
            select(func.count()).select_from(ClientQuoteVersion).where(ClientQuoteVersion.inquiry_id == iid)
        )
        or 0
    )
    db.add(ClientQuoteVersion(inquiry_id=iid, seq=seq + 1, payload=body.model_dump(mode="json")))
    i.status = "quoted"
    db.commit()
    return inquiry_out(db, i, user)


def _lock_quote_context(
    db: Db, qid: UUID
) -> tuple[User, ClientInquiry, ClientQuoteVersion, ClientQuoteVersion, ClientQuotePreparation | None]:
    q0 = db.get(ClientQuoteVersion, qid)
    if q0 is None:
        raise not_found("quote")
    i0 = db.get(ClientInquiry, q0.inquiry_id)
    if i0 is None:
        raise not_found("quote")
    provider = db.scalar(
        select(User)
        .where(User.id == i0.freelancer_id)
        .with_for_update(key_share=True)
        .execution_options(populate_existing=True)
    )
    if provider is None:
        raise not_found("quote")
    i = db.scalar(
        select(ClientInquiry)
        .where(ClientInquiry.id == i0.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if i is None:
        raise not_found("quote")
    q = db.scalar(
        select(ClientQuoteVersion)
        .where(ClientQuoteVersion.id == qid)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if q is None:
        raise not_found("quote")
    latest_q = db.scalar(
        select(ClientQuoteVersion)
        .where(ClientQuoteVersion.inquiry_id == i.id)
        .order_by(ClientQuoteVersion.seq.desc())
        .limit(1)
    )
    if latest_q is None:
        raise not_found("quote")
    prep = db.scalar(
        select(ClientQuotePreparation)
        .where(ClientQuotePreparation.quote_id == q.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return provider, i, q, latest_q, prep


@router.post("/quotes/{qid}/job-type-requests")
def request_quote_job_type(
    qid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> JSONResponse:
    provider, i, q, latest_q, prep = _lock_quote_context(db, qid)
    inquiry_access(db, i.id, user, write=True, resource="quote")
    if i.creator_id != user.id or i.freelancer_id == user.id:
        raise not_found("quote")
    m = member(db, i.workspace_id, user.id)
    if m.role not in ("owner", "admin"):
        fail("견적 확정은 의뢰를 작성한 소유자 또는 관리자만 할 수 있습니다")
    if i.status == "contracted":
        return JSONResponse(
            content=jsonable_encoder({**inquiry_out(db, i, user), "request_outcome": "contracted"}),
            status_code=200,
        )
    if q.id != latest_q.id:
        raise conflict(
            "quote_superseded",
            "최신 견적을 확인하세요",
            {
                "latest_quote_id": latest_q.id,
                "view_url": _quote_view_url(i, latest_q.id, for_freelancer=False),
            },
        )
    if provider.job_type is not None:
        return JSONResponse(
            content=jsonable_encoder({**inquiry_out(db, i, user), "request_outcome": "already_ready"}),
            status_code=200,
        )
    if prep is not None and prep.requested_at is not None:
        return JSONResponse(
            content=jsonable_encoder({**inquiry_out(db, i, user), "request_outcome": "existing"}),
            status_code=200,
        )
    msg = ClientInquiryMessage(
        inquiry_id=i.id,
        actor_id=user.id,
        actor_name=user.name,
        body=f"고객이 견적 v{q.seq} 수락을 위해 기본 업무 종류 확인을 요청했습니다.",
    )
    db.add(msg)
    db.flush()
    if prep is None:
        prep = ClientQuotePreparation(quote_id=q.id)
        db.add(prep)
    prep.requested_by = user.id
    prep.requested_at = datetime.now(UTC)
    prep.request_message_id = msg.id
    db.commit()
    return JSONResponse(
        content=jsonable_encoder({**inquiry_out(db, i, user), "request_outcome": "created"}),
        status_code=201,
    )


@router.post("/quotes/{qid}/job-type-confirmation")
def confirm_quote_job_type(
    qid: UUID,
    body: QuoteJobTypeConfirmIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    provider, i, q, latest_q, prep = _lock_quote_context(db, qid)
    if i.freelancer_id != user.id or i.status == "draft":
        raise not_found("quote")
    if i.status == "contracted" or q.id != latest_q.id:
        raise conflict(
            "quote_superseded",
            "최신 견적을 확인하세요",
            {
                "latest_quote_id": latest_q.id,
                "view_url": _quote_view_url(i, latest_q.id, for_freelancer=True),
            },
        )
    # Idempotent retry for the same provider confirmation when current job_type still matches
    if (
        prep is not None
        and prep.confirmed_by == user.id
        and prep.confirmed_job_type == body.job_type
        and provider.job_type == body.job_type
    ):
        return inquiry_out(db, i, user)
    if provider.job_type is not None and (
        provider.job_type != body.observed_job_type or provider.job_type != body.job_type
    ):
        raise conflict(
            "provider_job_type_changed",
            "현재 기본 업무 종류가 달라졌습니다. 현재 값을 확인해 주세요.",
            {
                "current_job_type": provider.job_type,
                "view_url": _quote_view_url(i, q.id, for_freelancer=True),
            },
        )
    if provider.job_type is None:
        provider.job_type = body.job_type
    if prep is None:
        prep = ClientQuotePreparation(quote_id=q.id)
        db.add(prep)
    if prep.confirmed_at is None:
        msg = ClientInquiryMessage(
            inquiry_id=i.id,
            actor_id=user.id,
            actor_name=user.name,
            body=f"프리랜서가 기본 업무 종류를 확인했습니다. 고객은 견적 v{q.seq}을 다시 확인해 주세요.",
        )
        db.add(msg)
        db.flush()
        prep.confirmed_by = user.id
        prep.confirmed_at = datetime.now(UTC)
        prep.confirmed_job_type = body.job_type
        prep.confirmation_message_id = msg.id
    db.commit()
    return inquiry_out(db, i, user)


@router.post("/quotes/{qid}/accept")
def accept_quote(
    qid: UUID,
    body: QuoteAcceptIn | None = Body(default=None),
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    provider, i, q, latest_q, prep = _lock_quote_context(db, qid)
    inquiry_access(db, i.id, user, write=True, resource="quote")
    if i.creator_id != user.id or i.freelancer_id == user.id:
        raise not_found("quote")
    accepted_id = db.scalar(
        select(ClientQuoteVersion.id).where(
            ClientQuoteVersion.inquiry_id == i.id, ClientQuoteVersion.accepted_at.is_not(None)
        ).limit(1)
    )
    if i.status == "contracted" or i.project_id is not None or accepted_id is not None:
        if accepted_id == q.id and i.project_id is not None:
            if i.status != "contracted":
                i.status = "contracted"
                db.commit()
            return inquiry_out(db, i, user)
        raise conflict(
            "quote_superseded",
            "이미 다른 견적 버전으로 확정되었습니다",
            {
                "latest_quote_id": latest_q.id,
                "view_url": _quote_view_url(i, latest_q.id, for_freelancer=False),
            },
        )
    if q.id != latest_q.id:
        raise conflict(
            "quote_superseded",
            "최신 견적을 확인하세요",
            {
                "latest_quote_id": latest_q.id,
                "view_url": _quote_view_url(i, latest_q.id, for_freelancer=False),
            },
        )
    m = member(db, i.workspace_id, user.id)
    if m.role not in ("owner", "admin"):
        fail("견적 확정은 의뢰를 작성한 소유자 또는 관리자만 할 수 있습니다")
    _require_verified_email_for_new_grant(user)
    if provider.job_type is None:
        prep_state = "requested" if (prep is not None and prep.requested_at is not None) else "required"
        raise conflict(
            "provider_job_type_required",
            "전문가의 기본 업무 종류가 설정되지 않아 프로젝트를 만들지 못했습니다.",
            {
                "inquiry_id": i.id,
                "quote_id": q.id,
                "latest_quote_id": latest_q.id,
                "preparation_state": prep_state,
                "can_request": True,
                "view_url": _quote_view_url(i, q.id, for_freelancer=False),
            },
        )
    expected_rev = _readiness_revision(q.id, latest_q.id, provider.job_type)
    if body is not None and body.readiness_revision is not None and body.readiness_revision != expected_rev:
        raise conflict(
            "quote_recheck_required",
            "견적 준비 상태가 변경되었습니다. 최신 조건을 다시 확인해 주세요.",
            {
                "inquiry_id": i.id,
                "quote_id": q.id,
                "latest_quote_id": latest_q.id,
                "readiness_revision": expected_rev,
                "view_url": _quote_view_url(i, q.id, for_freelancer=False),
            },
        )
    w = required(db, Workspace, i.workspace_id)
    c = Client(owner_id=i.freelancer_id, name=w.name)
    db.add(c)
    db.flush()
    # Preserve the accepted quote as the immutable scope; no electronic-signature claim.
    p = Project(
        owner_id=i.freelancer_id,
        client_id=c.id,
        name=i.payload["title"],
        job_type=provider.job_type,
        due_date=date.fromisoformat(q.payload["due_date"]),
        contract_amount=Decimal(q.payload["amount"]),
        included_revisions=q.payload["revisions"],
        revision_policy=(
            "rounds"
            if q.payload.get("revisions") is not None
            else q.payload.get("revision_policy", "unspecified")
        ),
    )
    db.add(p)
    db.flush()
    mat_task = Task(
        project_id=p.id,
        title="클라이언트 자료 제공",
        label="고객 자료",
        due_date=date.fromisoformat(q.payload["client_due_date"]),
        client_visible=True,
    )
    del_task = Task(
        project_id=p.id,
        title="계약 결과물 납품",
        due_date=date.fromisoformat(q.payload["due_date"]),
        client_visible=True,
    )
    db.add(mat_task)
    db.add(del_task)
    db.flush()
    project_initial_scope_from_quote(db, p, q, user.id, material_task=mat_task, delivery_task=del_task)
    link = ClientProjectLink(project_id=p.id, workspace_id=w.id, approver_id=user.id)
    db.add(link)
    db.flush()
    db.add(
        ClientProjectMember(
            link_id=link.id,
            user_id=user.id,
            can_finance=True,
            can_review=True,
            can_terms=True,
            can_manage=True,
        )
    )
    if prep is None:
        prep = ClientQuotePreparation(quote_id=q.id)
        db.add(prep)
    prep.accepted_job_type = provider.job_type
    q.accepted_at = datetime.now(UTC)
    q.accepted_by = user.id
    i.project_id = p.id
    i.status = "contracted"
    db.commit()
    return inquiry_out(db, i, user)


@router.get("/projects/{pid}/owner-attachments")
def owner_attachments(
    pid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> list[dict]:
    p = db.get(Project, pid)
    if p is None or p.owner_id != user.id:
        raise project_not_found()
    return [
        dict(id=a.id, title=a.title, kind=a.kind)
        for a in db.scalars(
            select(Attachment).where(Attachment.project_id == pid, Attachment.owner_id == user.id)
        )
    ]


@router.post("/projects/{pid}/tasks/{tid}/complete")
def complete_client_task(
    pid: UUID, tid: UUID, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict:
    project_access(db, pid, user.id, write=True)
    t = db.scalar(select(Task).where(Task.id == tid, Task.project_id == pid).with_for_update())
    if t is None or not client_can_see_task(db, t) or t.label != "고객 자료":
        raise not_found("task")
    t.status = "done"
    t.completed_at = datetime.now(UTC)
    db.commit()
    return {"ok": True}


@router.put("/inquiries/{iid}")
def edit_draft(
    iid: UUID, body: InquiryIn, user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict:
    i = inquiry_access(db, iid, user, write=True, lock=True)
    if i.creator_id != user.id or i.status != "draft":
        fail("전송 전 의뢰만 수정할 수 있습니다. 전송 후 변경은 협의 메시지로 남겨 주세요")
    if i.freelancer_id != body.freelancer_id:
        fail("다른 전문가에게는 새 의뢰를 작성하세요")
    i.payload = body.model_dump(mode="json", exclude={"freelancer_id", "send"})
    if body.send:
        _require_public_expert(db, i.freelancer_id)
        i.status = "sent"
    db.commit()
    return inquiry_out(db, i, user)


@router.get("/action-queue")
def action_queue(
    user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> list[dict[str, Any]]:
    """Stage 3: Unified 'My Turn' action queue across all inquiries and projects."""
    return build_action_queue(db, user)


@router.get("/inbox")
def collaboration_inbox(user: User = Depends(get_current_user), db: Db = Depends(get_db)) -> list[dict]:
    """Derive actionable and counterpart-waiting rows from the original project records."""
    owned = list(db.scalars(select(Project).where(Project.owner_id == user.id)))
    joined = list(
        db.scalars(
            select(Project)
            .join(ClientProjectLink, ClientProjectLink.project_id == Project.id)
            .join(ClientProjectMember, ClientProjectMember.link_id == ClientProjectLink.id)
            .join(WorkspaceMember, WorkspaceMember.workspace_id == ClientProjectLink.workspace_id)
            .where(ClientProjectMember.user_id == user.id, WorkspaceMember.user_id == user.id)
        )
    )
    projects = {p.id: p for p in [*owned, *joined]}
    items: list[dict[str, Any]] = []
    for project in projects.values():
        owner = project.owner_id == user.id
        _, link, membership = project_access(db, project.id, user.id)
        can_write = owner or bool(membership and membership.role != "viewer")
        can_approve = bool(link and link.approver_id == user.id and can_write)
        can_review = bool(link and has_project_permission(db, link, user.id, "review"))
        side = "freelancer" if owner else "client"

        def add(
            kind: str,
            event_id: UUID,
            title: str,
            detail: str,
            turn: str,
            _project: Project = project,
            _side: str = side,
            _can_act: bool = owner or can_approve,
            _can_write: bool = can_write,
            _can_review: bool = can_review,
        ) -> None:
            can_act = (
                _can_act
                or (kind in ("tasks", "conversation") and _can_write)
                or (kind == "deliveries" and _can_review)
            )
            items.append(
                dict(
                    project_id=_project.id,
                    project_name=_project.name,
                    event_id=event_id,
                    kind=kind,
                    title=title,
                    detail=detail,
                    bucket="mine" if turn == _side and can_act else "waiting",
                    side=_side,
                )
            )

        for delivery in db.scalars(select(ClientDelivery).where(ClientDelivery.project_id == project.id)):
            version = db.scalar(
                select(ClientDeliveryVersion)
                .where(ClientDeliveryVersion.delivery_id == delivery.id)
                .order_by(ClientDeliveryVersion.seq.desc())
                .limit(1)
            )
            if version is None:
                continue
            decision = db.scalar(
                select(ClientReviewEvent.kind).where(
                    ClientReviewEvent.version_id == version.id,
                    ClientReviewEvent.kind.in_(("approved", "changes")),
                )
            )
            if decision == "changes":
                add(
                    "deliveries", version.id, "고객 수정 요청 처리",
                    f"{delivery.title} · v{version.seq}", "freelancer",
                )
            elif decision is None:
                add(
                    "deliveries", version.id, "결과물 검수 대기",
                    f"{delivery.title} · v{version.seq}", "client",
                )

        for event in db.scalars(
            select(ProjectCalendarEvent).where(
                ProjectCalendarEvent.project_id == project.id,
                ProjectCalendarEvent.visibility == "shared",
                ProjectCalendarEvent.state == "pending",
            )
        ):
            add(
                "schedule", event.id,
                "일정 변경안 확인" if event.supersedes_event_id else "공유 일정 확인",
                event.title, "client",
            )

        for record in db.scalars(
            select(ProfessionalRecord).where(
                ProfessionalRecord.project_id == project.id,
                ProfessionalRecord.kind == "data_request",
                ProfessionalRecord.state.in_(("submitted", "accepted")),
            )
        ):
            turn = "client" if record.state == "submitted" else "freelancer"
            title = "자료 요청 확인" if turn == "client" else "자료 수신 확인"
            add("professional", record.id, title, record.title, turn)

        for task in db.scalars(
            select(Task).where(
                Task.project_id == project.id, Task.label == "고객 자료", Task.status != "done"
            )
        ):
            if not owner and not client_can_see_task(db, task):
                continue
            add("tasks", task.id, "고객 자료 제공", task.title, "client")

        if owner:
            unregistered_ids = list(db.scalars(
                select(ProjectMessage.id)
                .where(
                    ProjectMessage.project_id == project.id,
                    ProjectMessage.actor_side == "client",
                    ProjectMessage.session_id.is_(None),
                    ProjectMessage.task_id.is_(None),
                    ~ProjectMessage.body.like("[공식 수정 요청]%"),
                )
                .order_by(ProjectMessage.created_at.desc(), ProjectMessage.id.desc())
            ))
            if unregistered_ids:
                add(
                    "conversation", unregistered_ids[0], "고객 요청사항 확인",
                    f"작업 미등록 요청사항 {len(unregistered_ids)}건", "freelancer",
                )

        for session in db.scalars(
            select(ProjectChatSession).where(
                ProjectChatSession.project_id == project.id,
                ProjectChatSession.state == "pending",
                ProjectChatSession.expires_at > datetime.now(UTC),
            )
        ):
            turn = "client" if session.requested_by == project.owner_id else "freelancer"
            add("conversation", session.id, "실시간 대화 요청", session.topic, turn)
    return items


@router.get("/notification-settings")
def notification_settings(
    user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, bool]:
    row = db.get(NotificationPreference, user.id)
    return {
        "email_enabled": bool(row and row.email_enabled),
        "email_available": email_available(get_settings()),
    }


@router.put("/notification-settings")
def update_notification_settings(
    body: NotificationSettingIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, bool]:
    available = email_available(get_settings())
    if body.email_enabled and not available:
        fail("이메일 알림 제공자가 연결된 뒤 사용할 수 있습니다")
    row = db.get(NotificationPreference, user.id)
    if row is None:
        row = NotificationPreference(user_id=user.id, email_enabled=body.email_enabled)
        db.add(row)
    else:
        row.email_enabled = body.email_enabled
    if not body.email_enabled:
        db.execute(delete(NotificationDelivery).where(
            NotificationDelivery.user_id == user.id,
            NotificationDelivery.sent_at.is_(None),
        ))
    db.commit()
    return {"email_enabled": row.email_enabled, "email_available": available}


@router.get("/notification-history")
def notification_history(
    user: User = Depends(get_current_user), db: Db = Depends(get_db)
) -> dict[str, Any]:
    sent_count = db.scalar(
        select(func.count()).select_from(NotificationDelivery).where(
            NotificationDelivery.user_id == user.id,
            NotificationDelivery.sent_at.is_not(None),
        )
    ) or 0
    latest = list(db.scalars(
        select(NotificationDelivery)
        .where(NotificationDelivery.user_id == user.id, NotificationDelivery.sent_at.is_not(None))
        .order_by(NotificationDelivery.sent_at.desc())
        .limit(5)
    ))
    return {
        "sent_count": sent_count,
        "latest": [
            {"project_name": item.project_name, "title": item.title, "sent_at": item.sent_at}
            for item in latest
        ],
    }


class ManagerRecoveryIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposed_manager_id: UUID
    reason: str = Field(default="", max_length=1000)


class ManagerRecoveryDecisionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: str = Field(pattern="^(approved|rejected)$")


@router.get("/workspaces/{wid}/manager-recovery")
def list_workspace_manager_recovery(
    wid: UUID,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """D1: Content-separated metadata view for workspace owners/admins to recover vacant managers."""
    member(db, wid, user.id, manage=True)
    links = list(db.scalars(select(ClientProjectLink).where(ClientProjectLink.workspace_id == wid)))
    vacant_projects: list[dict[str, Any]] = []
    for link in links:
        p = db.get(Project, link.project_id)
        if p is None:
            continue
        active_members = list(
            db.scalars(
                select(ClientProjectMember).where(ClientProjectMember.link_id == link.id)
            )
        )
        has_manager = any(
            (m.user_id == link.approver_id or m.can_terms) for m in active_members
        )
        vacant_projects.append(
            dict(
                project_id=p.id,
                project_name=p.name,
                vacant=not has_manager,
                active_member_count=len(active_members),
            )
        )
    reqs = list(
        db.scalars(
            select(ProjectManagerRecoveryRequest)
            .where(ProjectManagerRecoveryRequest.workspace_id == wid)
            .order_by(ProjectManagerRecoveryRequest.created_at.desc())
        )
    )
    out_reqs: list[dict[str, Any]] = []
    for r in reqs:
        p = db.get(Project, r.project_id)
        prop_u = db.get(User, r.proposed_manager_id)
        req_u = db.get(User, r.requested_by)
        out_reqs.append(
            dict(
                id=r.id,
                project_id=r.project_id,
                project_name=p.name if p else "",
                workspace_id=r.workspace_id,
                requested_by=r.requested_by,
                requested_by_name=req_u.name if req_u else "",
                proposed_manager_id=r.proposed_manager_id,
                proposed_manager_name=prop_u.name if prop_u else "",
                reason=r.reason,
                status=r.status,
                decided_by=r.decided_by,
                decided_at=r.decided_at,
                created_at=r.created_at,
            )
        )
    return dict(projects=vacant_projects, requests=out_reqs)


@router.post("/workspaces/{wid}/projects/{pid}/manager-recovery", status_code=201)
def request_manager_recovery(
    wid: UUID,
    pid: UUID,
    body: ManagerRecoveryIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """D1: Workspace owner/admin nominates a replacement project manager without accessing content."""
    member(db, wid, user.id, manage=True)
    link = db.scalar(
        select(ClientProjectLink).where(
            ClientProjectLink.workspace_id == wid,
            ClientProjectLink.project_id == pid,
        )
    )
    if link is None:
        raise project_not_found()
    target_wm = member(db, wid, body.proposed_manager_id)
    if target_wm.role == "viewer":
        fail("열람자는 프로젝트 담당자로 지정할 수 없습니다")

    req = ProjectManagerRecoveryRequest(
        project_id=pid,
        workspace_id=wid,
        requested_by=user.id,
        proposed_manager_id=body.proposed_manager_id,
        reason=body.reason.strip(),
        status="pending",
    )
    db.add(req)
    db.flush()
    record_audit(
        db,
        actor_id=user.id,
        action="client_service.manager_recovery.requested",
        target_type="project",
        target_id=pid,
        recovery_request_id=str(req.id),
        proposed_manager_id=str(body.proposed_manager_id),
    )
    db.commit()
    return dict(
        id=req.id,
        project_id=req.project_id,
        workspace_id=req.workspace_id,
        proposed_manager_id=req.proposed_manager_id,
        status=req.status,
    )


@router.get("/projects/{pid}/manager-recovery")
def list_project_manager_recovery(
    pid: UUID,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> list[dict[str, Any]]:
    """D1: Freelancer (project owner) lists pending/past manager recovery requests for their project."""
    p = db.get(Project, pid)
    if p is None or p.owner_id != user.id:
        raise project_not_found()
    reqs = list(
        db.scalars(
            select(ProjectManagerRecoveryRequest)
            .where(ProjectManagerRecoveryRequest.project_id == pid)
            .order_by(ProjectManagerRecoveryRequest.created_at.desc())
        )
    )
    out: list[dict[str, Any]] = []
    for r in reqs:
        prop_u = db.get(User, r.proposed_manager_id)
        req_u = db.get(User, r.requested_by)
        out.append(
            dict(
                id=r.id,
                project_id=r.project_id,
                workspace_id=r.workspace_id,
                requested_by_name=req_u.name if req_u else "",
                proposed_manager_id=r.proposed_manager_id,
                proposed_manager_name=prop_u.name if prop_u else "",
                reason=r.reason,
                status=r.status,
                decided_at=r.decided_at,
                created_at=r.created_at,
            )
        )
    return out


@router.post("/projects/{pid}/manager-recovery/{rid}/decide")
def decide_manager_recovery(
    pid: UUID,
    rid: UUID,
    body: ManagerRecoveryDecisionIn,
    user: User = Depends(get_current_user),
    db: Db = Depends(get_db),
) -> dict[str, Any]:
    """D1: Freelancer approves/rejects a manager recovery request; approval grants member + approver."""
    if db.scalar(select(Project.id).where(Project.id == pid, Project.owner_id == user.id)) is None:
        raise project_not_found()
    workspace_id = db.scalar(
        select(ProjectManagerRecoveryRequest.workspace_id).where(
            ProjectManagerRecoveryRequest.id == rid, ProjectManagerRecoveryRequest.project_id == pid
        )
    )
    if workspace_id is None:
        raise not_found("manager_recovery_request")
    db.scalar(select(Workspace.id).where(Workspace.id == workspace_id).with_for_update())
    p = db.scalar(select(Project).where(Project.id == pid).with_for_update())
    if p is None or p.owner_id != user.id:
        raise project_not_found()
    req = db.scalar(
        select(ProjectManagerRecoveryRequest)
        .where(
            ProjectManagerRecoveryRequest.id == rid,
            ProjectManagerRecoveryRequest.project_id == pid,
        )
        .with_for_update()
    )
    if req is None:
        raise not_found("manager_recovery_request")
    if req.status != "pending":
        raise conflict("already_decided", "이미 처리된 담당자 복구 요청입니다.")

    link = db.scalar(
        select(ClientProjectLink).where(
            ClientProjectLink.project_id == pid,
            ClientProjectLink.workspace_id == req.workspace_id,
        )
    )
    if link is None:
        raise project_not_found()

    if body.decision == "approved":
        requester = _recipient_workspace_member(db, workspace_id, req.requested_by)
        candidate = _recipient_workspace_member(db, workspace_id, req.proposed_manager_id)
        if (
            requester is None or requester.role not in ("owner", "admin")
            or candidate is None or candidate.role == "viewer"
        ):
            raise conflict("manager_recovery_unavailable", "신청자나 새 담당자의 공간 권한이 변경되었습니다.")

    req.status = body.decision
    req.decided_by = user.id
    req.decided_at = datetime.now(UTC)

    if body.decision == "approved":
        grant = db.scalar(
            select(ClientProjectMember).where(
                ClientProjectMember.link_id == link.id,
                ClientProjectMember.user_id == req.proposed_manager_id,
            )
        )
        if grant is None:
            db.add(
                ClientProjectMember(
                    link_id=link.id,
                    user_id=req.proposed_manager_id,
                    can_finance=True,
                    can_review=True,
                    can_terms=True,
                    can_manage=True,
                )
            )
        else:
            grant.can_finance = True
            grant.can_review = True
            grant.can_terms = True
            grant.can_manage = True
        link.approver_id = req.proposed_manager_id

    record_audit(
        db,
        actor_id=user.id,
        action=f"client_service.manager_recovery.{body.decision}",
        target_type="project",
        target_id=pid,
        recovery_request_id=str(req.id),
        proposed_manager_id=str(req.proposed_manager_id),
    )
    db.commit()
    return dict(id=req.id, status=req.status, approver_id=link.approver_id)
