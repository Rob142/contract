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

    # Freelancer sees recovery request in unified action queue before decision
    q_before = f.get(f"{P}/action-queue").json()
    recovery_item = next(
        item for item in q_before if item["category"] == "manager_recovery" and item["target_id"] == rid
    )
    assert recovery_item["href"] == f"/projects/{pid}?engine=governance"
    assert recovery_item["title"] == "새 담당자 확인 요청: rec-rep"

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

    # Cleared from action queue once decided
    q_after = f.get(f"{P}/action-queue").json()
    assert not any(item["category"] == "manager_recovery" and item["target_id"] == rid for item in q_after)

    # Replacement now has access; workspace owner STILL does not!
    assert replacement.get(f"{P}/projects/{pid}").status_code == 200
    assert owner.get(f"{P}/projects/{pid}").status_code == 404


def test_stage4_d1_invite_retry_preview_revision_and_4perm_alignment(client):
    f, _ = actor(client, "align-f@example.com", "freelancer")
    owner, owner_id = actor(client, "align-owner@example.com", "client")
    reviewer, rev_id = actor(client, "align-rev@example.com", "client")
    buyer, buyer_id = actor(client, "align-buy@example.com", "client")

    w = workspace(owner, "Align Corp")
    inv_rev = post(owner, f"/workspaces/{w}/invitations", dict(email="align-rev@example.com", role="member"))
    prev_rev = reviewer.post(f"{P}/invitations/preview", json=dict(token=inv_rev["token"]))
    assert prev_rev.status_code == 200
    good_rev = prev_rev.json()["preview_revision"]

    # Wrong preview_revision -> 409 invitation_changed
    stale = reviewer.post(
        f"{P}/invitations/accept",
        json=dict(token=inv_rev["token"], preview_revision="0000000000000000"),
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "invitation_changed"

    # Correct preview_revision -> 200 accept
    ok = reviewer.post(
        f"{P}/invitations/accept",
        json=dict(token=inv_rev["token"], preview_revision=good_rev),
    )
    assert ok.status_code == 200

    # Idempotent retry for same user returns receipt without re-granting
    retry = reviewer.post(f"{P}/invitations/accept", json=dict(token=inv_rev["token"]))
    assert retry.status_code == 200
    assert retry.json()["already_accepted"] is True
    assert retry.json()["workspace_id"] == w

    # Connect project to owner and add reviewer (can_review only) + buyer (can_terms + can_finance)
    inv_buy = post(owner, f"/workspaces/{w}/invitations", dict(email="align-buy@example.com", role="member"))
    post(buyer, "/invitations/accept", dict(token=inv_buy["token"]))

    pid = f.post(
        "/api/v1/projects",
        json=dict(name="Perm App", new_client_name="Align Corp", job_type="dev", use_template=False),
    ).json()["id"]
    p_inv = post(f, f"/projects/{pid}/connection-invitations", dict(email="align-owner@example.com"))
    post(owner, "/invitations/accept", dict(token=p_inv["token"], workspace_id=w))

    post(
        owner,
        f"/projects/{pid}/members",
        dict(user_id=rev_id, can_review=True, can_terms=False, can_finance=True, approver=False),
    )
    post(
        owner,
        f"/projects/{pid}/members",
        dict(user_id=buyer_id, can_review=False, can_terms=True, can_finance=True, approver=False),
    )

    # Verify project_out & engine_summary_out expose aligned permissions
    rev_proj = reviewer.get(f"{P}/projects/{pid}").json()
    assert rev_proj["can_approve"] is False
    assert rev_proj["can_review"] is True
    assert rev_proj["can_terms"] is False

    buy_proj = buyer.get(f"{P}/projects/{pid}").json()
    assert buy_proj["can_approve"] is False
    assert buy_proj["can_review"] is False
    assert buy_proj["can_terms"] is True

    assert owner.get(f"/api/v1/projects/{pid}/engine").json()["viewer_permissions"]["can_manage"] is True
    assert reviewer.get(f"/api/v1/projects/{pid}/engine").json()["viewer_permissions"]["can_manage"] is False
    assert buyer.get(f"/api/v1/projects/{pid}/engine").json()["viewer_permissions"]["can_manage"] is False

    # Extra quote acceptance checks `can_terms` (not only approver_id)
    eq = f.post(
        f"/api/v1/projects/{pid}/extra-quotes",
        json=dict(title="긴급 디자인 추가", amount="200000"),
    )
    assert eq.status_code == 201, eq.text
    eq_id = eq.json()["id"]

    blocked_eq = reviewer.post(f"{P}/extra-quotes/{eq_id}/accept")
    assert blocked_eq.status_code == 403
    assert blocked_eq.json()["error"]["code"] == "terms_permission_required"

    ok_eq = buyer.post(f"{P}/extra-quotes/{eq_id}/accept")
    assert ok_eq.status_code == 200, ok_eq.text

    # After removing reviewer from workspace -> past invite token returns 404 on BOTH preview and accept
    assert owner.delete(f"{P}/workspaces/{w}/members/{rev_id}").status_code == 200
    assert reviewer.post(f"{P}/invitations/preview", json=dict(token=inv_rev["token"])).status_code == 404
    assert reviewer.post(f"{P}/invitations/accept", json=dict(token=inv_rev["token"])).status_code == 404
