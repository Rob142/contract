"""Project review invitations through the API and migrated PostgreSQL."""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, event, select
from sqlalchemy.exc import IntegrityError

from app.core.config import get_settings
from app.core.security import token_digest
from app.db.models import ClientInvitation, ClientProjectLink, ClientProjectMember, WorkspaceMember
from app.db.session import get_engine, get_sessionmaker
from tests.test_client_service import (
    P,
    actor,
    attachment,
    connected,
    delivery,
    post,
    project,
    team,
    workspace,
)

PREVIEW = f"{P}/invitations/preview"
ACCEPT = f"{P}/invitations/accept"
EMAIL = "customer-review@example.com"
UNKNOWN = "unknown-invitation-token"


def review_invitations(pid):
    return f"/projects/{pid}/review-invitations"


def preview(client, token):
    response = client.post(PREVIEW, json=dict(token=token))
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "no-store"
    return response.json()


def accept_review(client, token):
    revision = preview(client, token)["preview_revision"]
    return post(client, "/invitations/accept", dict(token=token, preview_revision=revision))


@pytest.mark.parametrize("can_review", [False, True], ids=["comment_only", "review"])
def test_c_t05_signup_and_review_access_without_finance_or_terms(client, can_review):
    provider, _, manager, approver_id, wid, pid = connected(client)
    other_pid = project(provider)
    other_invite = post(
        provider, f"/projects/{other_pid}/connection-invitations", dict(email="approver@example.com")
    )
    post(manager, "/invitations/accept", dict(token=other_invite["token"], workspace_id=wid))
    reviewer = TestClient(client.app)
    invite = post(manager, review_invitations(pid), dict(email=EMAIL, can_review=can_review))
    registered = reviewer.post(
        "/api/v1/auth/register",
        json=dict(
            name="Reviewer", email=EMAIL, password="password123", preferred_mode="client", agree_terms=True
        ),
    )
    assert registered.status_code == 201, registered.text
    assert registered.json()["job_type"] is None and registered.json()["email_verified"] is False
    assert reviewer.get(f"{P}/workspaces").json() == []
    token = invite["token"]
    details = preview(reviewer, token)
    assert details["invite_kind"] == "project_review"
    assert details["target_workspace_id"] == wid and details["target_workspace_name"] == "Company"
    assert details["target_project_id"] == pid and details["target_project_name"] == "Design"
    assert details["inviter_name"] == "approver"
    assert details["selection_required"] is False and details["eligible_workspaces"] == []
    assert details["requires_email_verification"] is False
    assert details["granted_permissions"] == dict(
        can_comment=True, can_review=can_review, can_terms=False, can_finance=False
    )
    rogue_wid = workspace(provider, "Other workspace")
    assert post(
        reviewer,
        "/invitations/accept",
        dict(token=token, preview_revision=details["preview_revision"], workspace_id=rogue_wid),
    ) == dict(workspace_id=wid, project_id=pid, invite_kind="project_review")
    assert reviewer.get(f"{P}/workspaces").json() == [dict(id=wid, name="Company", role="member")]
    projects = reviewer.get(f"{P}/workspaces/{wid}/projects").json()
    assert [row["id"] for row in projects] == [pid]
    assert reviewer.get(f"{P}/projects/{other_pid}").status_code == 404
    assert reviewer.get(f"/api/v1/projects/{other_pid}/engine").status_code == 404

    aid = attachment(provider, pid)
    version = delivery(provider, pid, aid)["id"]
    queue = reviewer.get(f"{P}/action-queue").json()
    assert any(row["key"] == f"delivery-review:{version}" for row in queue) is can_review
    review_path = f"/versions/{version}/reviews"
    post(reviewer, review_path, dict(kind="comment", body="Please check the color"))
    decision = reviewer.post(P + review_path, json=dict(kind="approved"))
    assert decision.status_code == (200 if can_review else 403), decision.text
    # Draft selection still uses the designated approver check.
    draft = reviewer.post(f"{P}/projects/{pid}/drafts/{aid}/choose", json={})
    assert draft.status_code == 403 and draft.json()["error"]["code"] == "approver_required"
    if not can_review:
        post(manager, review_path, dict(kind="approved"))

    engine_url = f"/api/v1/projects/{pid}/engine"
    proposal = provider.post(
        f"{engine_url}/change-proposals",
        json=dict(title="Additional design", after_scope="Three designs", amount_delta="10000"),
    )
    assert proposal.status_code == 201, proposal.text
    change_id = proposal.json()["change_proposals"][0]["id"]
    change = reviewer.post(
        f"{engine_url}/change-proposals/{change_id}/decide", json=dict(decision="accepted")
    )
    assert change.status_code == 403 and change.json()["error"]["code"] == "terms_permission_required"
    engine = reviewer.get(engine_url).json()
    assert engine["viewer_permissions"] == dict(
        is_owner=False, can_manage=False, can_review=can_review, can_terms=False, can_finance=False
    )
    assert engine["change_proposals"][0]["amount_delta"] is None
    assert engine["states"]["money_summary"] is None
    readiness = engine["states"]["closure_readiness"]
    assert readiness["unbilled_amount"] is None and readiness["receivable_amount"] is None

    quote = provider.post(f"/api/v1/projects/{pid}/extra-quotes", json=dict(title="Extra", amount="10000"))
    assert quote.status_code == 201, quote.text
    assert reviewer.post(f"{P}/extra-quotes/{quote.json()['id']}/accept").status_code == 404
    invoice = provider.post(
        "/api/v1/invoices",
        json=dict(
            project_id=pid,
            title="Approval invoice",
            due_date="2026-12-31",
            items=[
                dict(
                    kind="extra",
                    description="Delivery",
                    unit_price="10000",
                    basis_confirmed=True,
                    approval_version_id=version,
                )
            ],
        ),
    )
    assert invoice.status_code == 201, invoice.text
    iid = invoice.json()["id"]
    issued = provider.post(f"/api/v1/invoices/{iid}/issue", json={}, headers={"Idempotency-Key": uuid4().hex})
    assert issued.status_code == 200, issued.text
    assert int(manager.get(engine_url).json()["states"]["closure_readiness"]["receivable_amount"]) > 0
    assert reviewer.get(engine_url).json()["states"]["closure_readiness"]["receivable_amount"] is None
    assert reviewer.get(f"/api/v1/invoices/{iid}").status_code == 404
    assert reviewer.get("/api/v1/invoices", params=dict(project_id=pid)).json()["items"] == []
    assert any(row["id"] == iid for row in manager.get(f"{P}/projects/{pid}").json()["invoices"])
    detail = reviewer.get(f"{P}/projects/{pid}").json()
    assert detail["approver_id"] == approver_id and detail["can_approve"] is False
    assert detail["can_review"] is can_review and detail["can_terms"] is False
    assert detail["can_finance"] is False and detail["contract_amount"] is None and detail["invoices"] == []
    with get_sessionmaker()() as db:
        saved_invite = db.get(ClientInvitation, UUID(invite["id"]))
        assert saved_invite.token_hash == token_digest(token)
        assert saved_invite.used_at is not None
        assert str(saved_invite.accepted_user_id) == registered.json()["id"]
        assert str(saved_invite.accepted_workspace_id) == wid


@pytest.mark.parametrize("role", ["admin", "owner", "viewer"])
def test_accept_keeps_existing_workspace_role_and_grant(client, role):
    _, _, manager, aid, wid, pid = connected(client)
    recipient, uid = actor(client, EMAIL)
    team(manager, wid, recipient, EMAIL, role="admin" if role == "owner" else role)
    if role == "owner":
        assert manager.patch(f"{P}/workspaces/{wid}/members/{uid}", json=dict(role=role)).status_code == 200
    post(
        manager,
        f"/projects/{pid}/members",
        dict(user_id=uid, can_finance=True, can_terms=role == "owner"),
    )
    for requested in (False, True, False):
        invite = post(manager, review_invitations(pid), dict(email=EMAIL, can_review=requested))
        details = preview(recipient, invite["token"])
        if role == "viewer":
            assert details["granted_permissions"] == dict(
                can_comment=False, can_review=False, can_terms=False, can_finance=False
            )
        post(
            recipient,
            "/invitations/accept",
            dict(token=invite["token"], preview_revision=details["preview_revision"]),
        )
    assert recipient.get(f"{P}/workspaces").json()[0]["role"] == role
    link = recipient.get(f"{P}/projects/{pid}").json()
    assert link["approver_id"] == aid and link["can_approve"] is False
    assert link["can_review"] is (role != "viewer")
    with get_sessionmaker()() as db:
        grant = db.scalar(select(ClientProjectMember).where(ClientProjectMember.user_id == UUID(uid)))
        assert grant.can_review is (role != "viewer") and grant.can_finance is True
        assert grant.can_terms is (role == "owner")
        assert grant.can_manage is False


def test_review_invite_management_is_scoped(client):
    provider, _, manager, _, wid, pid = connected(client)
    participant, uid = actor(client, EMAIL)
    outsider, _ = actor(client, "outsider@example.com")
    admin, admin_id = actor(client, "workspace-admin@example.com")
    direct = f"{P}{review_invitations(pid)}"
    team_invite = team(manager, wid, participant, EMAIL)
    team(manager, wid, admin, "workspace-admin@example.com", role="admin")
    post(manager, f"/projects/{pid}/members", dict(user_id=uid, can_review=True))
    invite = post(manager, review_invitations(pid), dict(email=EMAIL))
    assert invite["invite_kind"] == "project_review" and invite["project_id"] == pid
    assert invite["grant_can_review"] is True
    [listed_invite] = manager.get(direct).json()
    assert "token" not in listed_invite
    assert datetime.fromisoformat(listed_invite["expires_at"]) == datetime.fromisoformat(invite["expires_at"])
    for field in ("id", "email", "role", "project_id", "invite_kind", "grant_can_review"):
        assert listed_invite[field] == invite[field]
    team_listing = manager.get(f"{P}/workspaces/{wid}/invitations").json()
    assert team_invite["id"] in {row["id"] for row in team_listing}
    assert invite["id"] not in {row["id"] for row in team_listing}
    assert manager.post(direct, json=dict(email=EMAIL, role="admin")).status_code == 422
    no_mail = manager.post(direct, json=dict(email=EMAIL, send_email=True))
    assert no_mail.status_code == 409 and no_mail.json()["error"]["code"] == "mail_not_connected"
    revoke = f"{P}/invitations/{invite['id']}"
    missing_project = f"{P}{review_invitations(uuid4())}"
    missing_invite = f"{P}/invitations/{uuid4()}"
    workspace(outsider)
    for blocked in (provider, participant, outsider, admin):
        for method, kwargs in ((blocked.get, {}), (blocked.post, {"json": dict(email=EMAIL)})):
            denied = method(direct, **kwargs)
            assert denied.status_code == 404 and denied.json() == method(missing_project, **kwargs).json()
            assert denied.json()["error"]["code"] == "project_not_found"
        denied = blocked.delete(revoke)
        assert denied.status_code == 404 and denied.json() == blocked.delete(missing_invite).json()
    by_manager = post(manager, review_invitations(pid), dict(email=EMAIL))
    assert manager.delete(f"{P}/invitations/{by_manager['id']}").status_code == 200
    post(manager, f"/projects/{pid}/members", dict(user_id=admin_id, can_manage=True))
    assert admin.delete(revoke).status_code == 200
    by_admin = post(admin, review_invitations(pid), dict(email=EMAIL))
    token = by_admin["token"]
    revision = preview(participant, token)["preview_revision"]
    assert manager.delete(f"{P}/projects/{pid}/members/{admin_id}").status_code == 200
    for path in (PREVIEW, ACCEPT):
        body = dict(token=token, preview_revision=revision) if path == ACCEPT else dict(token=token)
        denied = participant.post(path, json=body)
        unknown = participant.post(path, json=dict(token=UNKNOWN))
        assert denied.status_code == 404 and denied.json() == unknown.json()
        assert denied.headers["Cache-Control"] == unknown.headers["Cache-Control"] == "no-store"
    unlinked = f"{P}{review_invitations(project(provider))}"
    assert provider.post(unlinked, json=dict(email=EMAIL)).status_code == 409
    assert outsider.post(unlinked, json=dict(email=EMAIL)).status_code == 404


@pytest.mark.parametrize(
    "condition",
    [
        "expired",
        "revoked",
        "issuer_demoted",
        "issuer_manage_disabled",
        "unlinked",
        "link_moved",
        "project_deleted",
    ],
)
def test_unavailable_review_invites_match_unknown_token(client, condition):
    provider, _, owner, _, wid, pid = connected(client)
    issuer, issuer_id = actor(client, "issuer@example.com")
    recipient, _ = actor(client, EMAIL)
    team(owner, wid, issuer, "issuer@example.com", role="admin")
    post(owner, f"/projects/{pid}/members", dict(user_id=issuer_id, can_manage=True))
    invite = post(issuer, review_invitations(pid), dict(email=EMAIL))
    token = invite["token"]
    hidden = recipient.post(PREVIEW, json=dict(token="unknown-invitation-token"))
    wrong_email = provider.post(PREVIEW, json=dict(token=token))
    assert wrong_email.status_code == 404 and wrong_email.json() == hidden.json()
    assert wrong_email.headers["Cache-Control"] == "no-store"
    assert provider.post(ACCEPT, json=dict(token=token)).status_code == 404
    if condition == "revoked":
        assert owner.delete(f"{P}/invitations/{invite['id']}").status_code == 200
    elif condition == "issuer_demoted":
        res = owner.patch(f"{P}/workspaces/{wid}/members/{issuer_id}", json=dict(role="member"))
        assert res.status_code == 200, res.text
    elif condition == "issuer_manage_disabled":
        with get_sessionmaker()() as db:
            grant = db.scalar(
                select(ClientProjectMember).where(ClientProjectMember.user_id == UUID(issuer_id))
            )
            grant.can_manage = False
            db.commit()
    elif condition == "project_deleted":
        res = provider.delete(f"/api/v1/projects/{pid}")
        assert res.status_code == 204, res.text
    elif condition == "link_moved":
        other_wid = workspace(owner, "Other workspace")
        with get_sessionmaker()() as db:
            link = db.scalar(select(ClientProjectLink).where(ClientProjectLink.project_id == UUID(pid)))
            link.workspace_id = UUID(other_wid)
            db.commit()
    else:
        with get_sessionmaker()() as db:
            if condition == "expired":
                row = db.get(ClientInvitation, UUID(invite["id"]))
                row.expires_at = datetime.now(UTC) - timedelta(days=1)
            else:
                db.execute(delete(ClientProjectLink).where(ClientProjectLink.project_id == UUID(pid)))
            db.commit()
    blocked = recipient.post(PREVIEW, json=dict(token=token))
    assert blocked.status_code == 404 and blocked.json() == hidden.json()
    assert blocked.headers["Cache-Control"] == "no-store"
    assert recipient.post(ACCEPT, json=dict(token=token)).status_code == 404


def test_project_owner_cannot_accept_review_invite(client):
    provider, _, manager, _, _, pid = connected(client)
    invite = post(manager, review_invitations(pid), dict(email="freelancer@example.com"))
    revision = preview(provider, invite["token"])["preview_revision"]
    blocked = provider.post(ACCEPT, json=dict(token=invite["token"], preview_revision=revision))
    assert blocked.status_code == 409
    assert provider.get(f"{P}/workspaces").json() == []


def test_preview_revision_changes_with_membership_grant_and_invite_permission(client):
    _, _, manager, _, wid, pid = connected(client)
    recipient, uid = actor(client, EMAIL)
    invite = post(manager, review_invitations(pid), dict(email=EMAIL, can_review=False))
    token = invite["token"]
    initial = preview(recipient, token)["preview_revision"]
    team(manager, wid, recipient, EMAIL)
    after_membership = preview(recipient, token)["preview_revision"]
    post(manager, f"/projects/{pid}/members", dict(user_id=uid, can_finance=True))
    after_grant = preview(recipient, token)["preview_revision"]
    with get_sessionmaker()() as db:
        db.get(ClientInvitation, UUID(invite["id"])).grant_can_review = True
        db.commit()
    latest = preview(recipient, token)["preview_revision"]
    assert len({initial, after_membership, after_grant, latest}) == 4
    for revision in (initial, after_membership, after_grant):
        stale = recipient.post(ACCEPT, json=dict(token=token, preview_revision=revision))
        assert stale.status_code == 409 and stale.json()["error"]["code"] == "invitation_changed"
    with get_sessionmaker()() as db:
        assert db.get(ClientInvitation, UUID(invite["id"])).used_at is None
        grant = db.scalar(select(ClientProjectMember).where(ClientProjectMember.user_id == UUID(uid)))
        assert grant.can_review is False and grant.can_finance is True
    post(recipient, "/invitations/accept", dict(token=token, preview_revision=latest))


def test_receipt_survives_token_expiry_until_access_is_revoked_or_30_days_pass(client):
    _, _, manager, _, wid, pid = connected(client)
    recipient, uid = actor(client, EMAIL)
    first = post(manager, review_invitations(pid), dict(email=EMAIL))
    second = post(manager, review_invitations(pid), dict(email=EMAIL))
    for invite in (first, second):
        accept_review(recipient, invite["token"])
    now = datetime.now(UTC)
    with get_sessionmaker()() as db:
        db.get(ClientInvitation, UUID(first["id"])).expires_at = now - timedelta(days=1)
        db.get(ClientInvitation, UUID(second["id"])).created_at = now - timedelta(days=31)
        db.commit()
    token = first["token"]
    receipt = preview(recipient, token)
    assert receipt["status"] == "already_accepted"
    assert post(recipient, "/invitations/accept", dict(token=token)) == dict(
        workspace_id=wid, project_id=pid, invite_kind="project_review", already_accepted=True
    )
    for path in (PREVIEW, ACCEPT):
        assert manager.post(path, json=dict(token=token)).status_code == 404
        assert recipient.post(path, json=dict(token=second["token"])).status_code == 404
    assert manager.delete(f"{P}/projects/{pid}/members/{uid}").status_code == 200
    for path in (PREVIEW, ACCEPT):
        assert recipient.post(path, json=dict(token=token)).status_code == 404
    assert recipient.get(f"{P}/projects/{pid}").status_code == 404
    assert recipient.get(f"{P}/workspaces").json()[0]["id"] == wid


def test_database_rejects_wrong_project_review_target_or_workspace_role(client):
    _, _, manager, _, _, pid = connected(client)
    invite = post(manager, review_invitations(pid), dict(email=EMAIL))
    with get_sessionmaker()() as db:
        row = db.get(ClientInvitation, UUID(invite["id"]))
        for column, invalid in (
            ("workspace_id", None),
            ("project_id", None),
            ("role", "admin"),
            ("invite_kind", "unknown"),
            ("invite_kind", "project_connection"),
            ("invite_kind", "workspace_membership"),
        ):
            with pytest.raises(IntegrityError, match="client_invitations_kind_target_check"):
                with db.begin_nested():
                    setattr(row, column, invalid)
                    db.flush()


@pytest.mark.parametrize("role", ["admin", "owner", "viewer"])
def test_review_acceptance_never_elevates_workspace_roles(client, role):
    _, _, manager, manager_id, wid, pid = connected(client)
    recipient, uid = actor(client, EMAIL)
    team(manager, wid, recipient, EMAIL, role="admin" if role == "owner" else role)
    if role == "owner":
        assert manager.patch(f"{P}/workspaces/{wid}/members/{uid}", json=dict(role=role)).status_code == 200
    invite = post(manager, review_invitations(pid), dict(email=EMAIL))
    accept_review(recipient, invite["token"])

    assert recipient.get(f"{P}/projects/{pid}").json()["can_manage"] is False
    assert recipient.get(f"/api/v1/projects/{pid}/engine").json()["viewer_permissions"]["can_manage"] is False
    assert recipient.get(f"{P}{review_invitations(pid)}").status_code == 404
    assert recipient.post(f"{P}{review_invitations(pid)}", json=dict(email=EMAIL)).status_code == 404
    for body in (dict(user_id=uid, can_finance=True), dict(user_id=uid, approver=True)):
        assert recipient.post(f"{P}/projects/{pid}/members", json=body).status_code == 404
    assert recipient.delete(f"{P}/projects/{pid}/members/{manager_id}").status_code == 404
    assert recipient.patch(
        f"/api/v1/projects/{pid}/engine/members/{uid}/permissions",
        json=dict(can_review=True, can_terms=True, can_finance=True, approver=True),
    ).status_code == 404
    with get_sessionmaker()() as db:
        grant = db.scalar(select(ClientProjectMember).where(ClientProjectMember.user_id == UUID(uid)))
        assert grant.can_manage is False and grant.can_review is (role != "viewer")


def test_review_accept_requires_confirmation_without_writing_grants(client):
    _, _, manager, _, _, pid = connected(client)
    recipient, uid = actor(client, EMAIL)
    invite = post(manager, review_invitations(pid), dict(email=EMAIL))
    for fields in ({}, {"preview_revision": None}):
        denied = recipient.post(ACCEPT, json=dict(token=invite["token"], **fields))
        assert denied.status_code == 409
        assert denied.json()["error"]["code"] == "invitation_confirmation_required"
    with get_sessionmaker()() as db:
        assert db.get(ClientInvitation, UUID(invite["id"])).used_at is None
        assert db.scalar(select(ClientProjectMember).where(ClientProjectMember.user_id == UUID(uid))) is None
        assert db.scalar(select(WorkspaceMember).where(WorkspaceMember.user_id == UUID(uid))) is None
    accept_review(recipient, invite["token"])


def test_grant_update_preserves_omitted_review_and_terms(client):
    _, _, manager, _, wid, pid = connected(client)
    recipient, uid = actor(client, EMAIL)
    team(manager, wid, recipient, EMAIL)
    path = f"/projects/{pid}/members"
    post(manager, path, dict(user_id=uid, can_review=True, can_terms=True))
    post(manager, path, dict(user_id=uid, can_finance=True))
    permissions = recipient.get(f"/api/v1/projects/{pid}/engine").json()["viewer_permissions"]
    assert permissions["can_review"] and permissions["can_terms"] and permissions["can_finance"]
    post(manager, path, dict(user_id=uid, can_review=False, can_terms=False))
    permissions = recipient.get(f"/api/v1/projects/{pid}/engine").json()["viewer_permissions"]
    assert not permissions["can_review"] and not permissions["can_terms"]


@pytest.mark.parametrize("can_review", [False, True])
def test_review_only_grant_cannot_submit_material_or_propose_changes(client, can_review):
    provider, _, manager, _, wid, pid = connected(client)
    recipient, uid = actor(client, EMAIL)
    invite = post(manager, review_invitations(pid), dict(email=EMAIL, can_review=can_review))
    accept_review(recipient, invite["token"])
    engine = f"/api/v1/projects/{pid}/engine"
    created = provider.post(f"{engine}/obligations", json=dict(kind="material", title="Logo files"))
    assert created.status_code == 201, created.text
    [material] = [row for row in created.json()["obligations"] if row["kind"] == "material"]
    material_url = f"{engine}/obligations/{material['id']}/submit-material"
    proposal_url = f"{engine}/change-proposals"
    proposal = dict(title="Additional design", after_scope="Three designs")
    assert recipient.post(material_url, json=dict(note="Logo attached")).status_code == 403
    assert recipient.post(proposal_url, json=proposal).status_code == 403
    unchanged = provider.get(engine).json()
    assert unchanged["change_proposals"] == []
    unchanged_material = next(row for row in unchanged["obligations"] if row["id"] == material["id"])
    assert unchanged_material["status"] == "requested"

    # Both a regular participant and a reviewer can still write with explicit terms authority.
    regular, regular_id = actor(client, "regular@example.com")
    team(manager, wid, regular, "regular@example.com")
    post(manager, f"/projects/{pid}/members", dict(user_id=regular_id, can_terms=True))
    post(manager, f"/projects/{pid}/members", dict(user_id=uid, can_terms=True))
    for allowed in (regular, recipient):
        assert allowed.post(material_url, json=dict(note="Logo attached")).status_code == 200
        assert allowed.post(proposal_url, json=proposal).status_code == 201


def test_professional_record_masks_current_payload_and_history_for_reviewer(client):
    provider, _, manager, _, _, pid = connected(client)
    reviewer, _ = actor(client, EMAIL)
    invite = post(manager, review_invitations(pid), dict(email=EMAIL))
    accept_review(reviewer, invite["token"])
    base = f"{P}/projects/{pid}"
    enabled = provider.put(
        f"{base}/workflow-features", json=dict(enabled_features=["interpreter_session"], expected_revision=0)
    )
    assert enabled.status_code == 200, enabled.text
    records = f"{base}/professional-records"
    created = provider.post(
        records,
        json=dict(
            kind="interpreter_session",
            title="Session",
            payload=dict(
                starts_at="2026-12-06T10:00:00+09:00",
                ends_at="2026-12-06T13:00:00+09:00",
                break_minutes="10",
                included_minutes="120",
                overtime_unit="30",
                overtime_rate="123456",
                overtime_cap_minutes="30",
                unit_price="234567",
                description="Overtime",
            ),
        ),
    )
    assert created.status_code == 201, created.text
    actions = f"{records}/{created.json()['id']}/actions"
    submitted = provider.post(actions, json=dict(action="submit", expected_revision=1))
    assert submitted.status_code == 200, submitted.text
    fields = {
        "overtime_rate",
        "extra_amount",
        "within_cap_amount",
        "over_cap_amount",
        "requires_cost_approval",
        "unit_price",
    }

    def payloads(record):
        return [record["payload"], *(item["payload"] for item in record["history"])]

    [listed] = reviewer.get(records).json()["records"]
    for payload in payloads(listed):
        assert fields.isdisjoint(payload)
        assert payload["extra_minutes"] == "50"
    verified = reviewer.post(actions, json=dict(action="verify_fact", expected_revision=2))
    assert verified.status_code == 200, verified.text
    assert verified.json()["state"] == "verified"
    for payload in payloads(verified.json()):
        assert fields.isdisjoint(payload)
        assert payload["extra_minutes"] == "50"
    for allowed in (provider, manager):
        [unmasked] = allowed.get(records).json()["records"]
        assert len(unmasked["history"]) == 3
        assert all(fields <= payload.keys() for payload in payloads(unmasked))
    engine = f"/api/v1/projects/{pid}/engine"
    assert reviewer.get(engine).json()["states"]["closure_readiness"]["unbilled_amount"] is None
    assert manager.get(engine).json()["states"]["closure_readiness"]["unbilled_amount"] is not None


def test_verification_gate_hides_metadata_but_honors_existing_receipt(client, monkeypatch):
    provider, _, manager, _, wid, pid = connected(client)
    recipient, uid = actor(client, EMAIL)
    accepted = post(manager, review_invitations(pid), dict(email=EMAIL))
    pending = post(manager, review_invitations(pid), dict(email=EMAIL))
    team_invite = post(manager, f"/workspaces/{wid}/invitations", dict(email=EMAIL))
    other_pid = project(provider)
    connection = post(provider, f"/projects/{other_pid}/connection-invitations", dict(email=EMAIL))
    accept_review(recipient, accepted["token"])
    monkeypatch.setattr(get_settings(), "require_email_verification_for_new_grants", True)
    for row in (pending, team_invite, connection):
        denied = recipient.post(PREVIEW, json=dict(token=row["token"]))
        assert denied.status_code == 403 and denied.headers["Cache-Control"] == "no-store"
        assert denied.json()["error"]["code"] == "email_verification_required"
        assert all(value not in denied.text for value in ("Company", "Design", "approver", wid, pid))
    token = accepted["token"]
    assert preview(recipient, token)["status"] == "already_accepted"
    assert post(recipient, "/invitations/accept", dict(token=token))["already_accepted"] is True
    assert manager.delete(f"{P}/projects/{pid}/members/{uid}").status_code == 200
    for path in (PREVIEW, ACCEPT):
        denied = recipient.post(path, json=dict(token=token))
        assert denied.status_code == 404


@pytest.mark.parametrize("kind", ["review", "connection"])
def test_project_invite_acceptance_locks_project_before_invitation(client, kind):
    provider, _, manager, _, _, pid = connected(client)
    recipient, _ = actor(client, EMAIL)
    if kind == "review":
        invite = post(manager, review_invitations(pid), dict(email=EMAIL))
        token = invite["token"]
        body = dict(token=token, preview_revision=preview(recipient, token)["preview_revision"])
    else:
        pid = project(provider)
        invite = post(provider, f"/projects/{pid}/connection-invitations", dict(email=EMAIL))
        body = dict(token=invite["token"], workspace_id=workspace(recipient))
    locked = []

    def capture_lock(conn, cursor, statement, parameters, context, executemany):
        if "FOR UPDATE" in statement:
            for table in ("projects", "client_invitations"):
                if f"FROM {table} " in " ".join(statement.split()):
                    locked.append(table)

    engine = get_engine()
    event.listen(engine, "before_cursor_execute", capture_lock)
    try:
        assert recipient.post(ACCEPT, json=body).status_code == 200
    finally:
        event.remove(engine, "before_cursor_execute", capture_lock)
    assert locked == ["projects", "client_invitations"]
