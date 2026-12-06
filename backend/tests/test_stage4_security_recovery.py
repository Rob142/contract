"""Stage 4 backend tests: E1 Email Verification, E2 Pre-Accept Preview, D1 Vacant Manager Recovery."""

from app.core.config import get_settings
from tests.test_client_service import P, actor, post, workspace


def test_stage4_e1_email_verification_and_optional_grant_gate(client, monkeypatch):
    u1, _ = actor(client, "verif-u1@example.com", "client")
    u2, _ = actor(client, "verif-u2@example.com", "client")
    f, _ = actor(client, "verif-f@example.com", "freelancer")

    # 1) Initial status: unverified, no-store header present
    st = u1.get("/api/v1/auth/email-verification/status")
    assert st.status_code == 200
    assert st.headers.get("cache-control") == "no-store"
    assert st.json()["email_verified"] is False

    # 2) Request verification token
    req = u1.post("/api/v1/auth/email-verification/requests")
    assert req.status_code == 201, req.text
    token = req.json()["verification_token"]

    # 3) Login-bound: u2 CANNOT confirm u1's token (404)
    wrong = u2.post("/api/v1/auth/email-verification/confirm", json=dict(token=token))
    assert wrong.status_code == 404

    # 4) Enforce flag ON: unverified u1 cannot accept new invite, verified u1 can
    settings = get_settings()
    monkeypatch.setattr(settings, "require_email_verification_for_new_grants", True)

    w = workspace(u1, "Verified Org")
    pid = f.post(
        "/api/v1/projects",
        json=dict(name="E1 Project", new_client_name="Verified Org", job_type="dev", use_template=False),
    ).json()["id"]
    inv = post(f, f"/projects/{pid}/connection-invitations", dict(email="verif-u1@example.com"))

    blocked = u1.post(f"{P}/invitations/accept", json=dict(token=inv["token"], workspace_id=w))
    assert blocked.status_code == 403
    assert blocked.json()["error"]["code"] == "email_verification_required"

    # Confirm via POST as u1 -> single-use consumption
    conf = u1.post("/api/v1/auth/email-verification/confirm", json=dict(token=token))
    assert conf.status_code == 200, conf.text
    assert conf.json()["email_verified"] is True

    # Replay fails (single-use)
    replay = u1.post("/api/v1/auth/email-verification/confirm", json=dict(token=token))
    assert replay.status_code == 404

    # Now u1 can accept the invite cleanly!
    ok = u1.post(f"{P}/invitations/accept", json=dict(token=inv["token"], workspace_id=w))
    assert ok.status_code == 200, ok.text


def test_stage4_e2_pre_accept_invite_preview_and_anti_enumeration(client):
    f, _ = actor(client, "prev-f@example.com", "freelancer")
    c, _ = actor(client, "prev-c@example.com", "client")
    other, _ = actor(client, "prev-other@example.com", "client")

    w = workspace(c, "Preview Corp")
    pid = f.post(
        "/api/v1/projects",
        json=dict(
            name="Confidential ERP",
            new_client_name="Preview Corp",
            job_type="dev",
            contract_amount="9900000",
            use_template=False,
        ),
    ).json()["id"]
    inv = post(f, f"/projects/{pid}/connection-invitations", dict(email="prev-c@example.com"))

    # Anti-enumeration: bogus token AND mismatched user both get 404
    assert c.post(f"{P}/invitations/preview", json=dict(token="not-a-valid-token-1234")).status_code == 404
    assert other.post(f"{P}/invitations/preview", json=dict(token=inv["token"])).status_code == 404

    # Invited user sees minimal safe metadata (NO contract amount!) + Cache-Control: no-store
    prev = c.post(f"{P}/invitations/preview", json=dict(token=inv["token"]))
    assert prev.status_code == 200, prev.text
    assert prev.headers.get("cache-control") == "no-store"
    body = prev.json()
    assert body["status"] == "pending"
    assert body["invite_kind"] == "project_connection"
    assert body["target_project_name"] == "Confidential ERP"
    assert body["email_matches"] is True
    assert "9900000" not in prev.text
    assert any(ws["id"] == w for ws in body["eligible_workspaces"])

    # Accept invite -> preview now shows already_accepted for same user, 404 for others
    assert c.post(f"{P}/invitations/accept", json=dict(token=inv["token"], workspace_id=w)).status_code == 200
    after_self = c.post(f"{P}/invitations/preview", json=dict(token=inv["token"]))
    assert after_self.status_code == 200
    assert after_self.json()["status"] == "already_accepted"
    assert other.post(f"{P}/invitations/preview", json=dict(token=inv["token"])).status_code == 404


def test_stage4_d1_content_separated_vacant_manager_recovery(client):
    f, _ = actor(client, "rec-f@example.com", "freelancer")
    owner, owner_id = actor(client, "rec-owner@example.com", "client")
    pm, pm_id = actor(client, "rec-pm@example.com", "client")
    replacement, rep_id = actor(client, "rec-rep@example.com", "client")

    w = workspace(owner, "Recovery Inc")
    # Invite pm (admin) and replacement (member) to workspace
    inv_pm = post(owner, f"/workspaces/{w}/invitations", dict(email="rec-pm@example.com", role="admin"))
    post(pm, "/invitations/accept", dict(token=inv_pm["token"]))
    inv_rep = post(
        owner, f"/workspaces/{w}/invitations", dict(email="rec-rep@example.com", role="member")
    )
    post(replacement, "/invitations/accept", dict(token=inv_rep["token"]))

    # Freelancer connects project directly to PM (owner has NO project grant!)
    pid = f.post(
        "/api/v1/projects",
        json=dict(name="Secret App", new_client_name="Recovery Inc", job_type="dev", use_template=False),
    ).json()["id"]
    p_inv = post(f, f"/projects/{pid}/connection-invitations", dict(email="rec-pm@example.com"))
    post(pm, "/invitations/accept", dict(token=p_inv["token"], workspace_id=w))

    # PM removes self (leaves project vacant) -> Workspace Owner STILL cannot read project content!
    assert pm.delete(f"{P}/projects/{pid}/members/{pm_id}").status_code == 200
    assert owner.get(f"{P}/projects/{pid}").status_code == 404
    assert owner.get(f"/api/v1/projects/{pid}/engine").status_code == 404

    # Workspace Owner views content-separated metadata recovery screen & sees project is vacant
    meta = owner.get(f"{P}/workspaces/{w}/manager-recovery")
    assert meta.status_code == 200, meta.text
    proj_row = next(p for p in meta.json()["projects"] if p["project_id"] == pid)
    assert proj_row["vacant"] is True
    assert proj_row["project_name"] == "Secret App"

    # Owner submits recovery request nominating replacement (owner STILL cannot see project content)
    req = owner.post(
        f"{P}/workspaces/{w}/projects/{pid}/manager-recovery",
        json=dict(proposed_manager_id=rep_id, reason="기존 담당자 퇴사로 후임 담당자 지정 요청"),
    )
    assert req.status_code == 201, req.text
    rid = req.json()["id"]
    assert replacement.get(f"{P}/projects/{pid}").status_code == 404

    # Freelancer reviews and approves recovery request
    f_list = f.get(f"{P}/projects/{pid}/manager-recovery").json()
    assert len(f_list) == 1 and f_list[0]["id"] == rid
    dec = f.post(
        f"{P}/projects/{pid}/manager-recovery/{rid}/decide",
        json=dict(decision="approved"),
    )
    assert dec.status_code == 200, dec.text
    assert dec.json()["status"] == "approved"
    assert dec.json()["approver_id"] == rep_id

    # Replacement now has access; workspace owner STILL does not!
    assert replacement.get(f"{P}/projects/{pid}").status_code == 200
    assert owner.get(f"{P}/projects/{pid}").status_code == 404
