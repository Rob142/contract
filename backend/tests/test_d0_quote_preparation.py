"""D0-a regression & end-to-end tests: null provider job_type preparation and quote acceptance."""

from sqlalchemy import select

from app.db.models import Client, ClientInquiryMessage, ClientQuotePreparation, Project
from app.db.session import get_sessionmaker
from tests.test_client_service import PROFILE, P, actor, post, published_portfolio, workspace

QUOTE_BODY = dict(
    amount="3300000",
    vat="excluded",
    scope="Graphics",
    deliverables="3 files",
    exclusions="Print excluded",
    revisions=2,
    due_date="2026-12-18",
    client_due_date="2026-11-30",
    payment="40/30/30",
    rights="Commercial",
    originals="AI included",
)


def _setup_null_job_quote(client):
    # Register provider as client mode so User.job_type is NULL
    provider, provider_id = actor(client, "nulljob@example.com", "client")
    buyer, buyer_id = actor(client, "buyer@example.com", "client")
    w = workspace(buyer, "Mono Studio")
    published_portfolio(provider)
    assert provider.put(P + "/profile", json={**PROFILE, "published": True}).status_code == 200
    assert provider.get("/api/v1/users/me").json()["job_type"] is None
    inq = post(
        buyer,
        f"/workspaces/{w}/inquiries",
        dict(
            freelancer_id=provider_id,
            title="Brand Kit",
            purpose="Launch",
            scope="Logo & guide",
            deliverables="PDF + SVG",
            budget="3300000",
            send=True,
        ),
    )
    quoted = post(provider, f"/inquiries/{inq['id']}/quotes", QUOTE_BODY)
    qid = quoted["quotes"][0]["id"]
    return provider, provider_id, buyer, buyer_id, w, inq["id"], qid


def test_d0a_null_job_type_returns_explicit_error_and_atomic_rollback(client):
    provider, _, buyer, _, w, iid, qid = _setup_null_job_quote(client)

    res = buyer.post(P + f"/quotes/{qid}/accept", json={})
    assert res.status_code == 409
    err = res.json()["error"]
    assert err["code"] == "provider_job_type_required"
    assert err["details"]["quote_id"] == qid
    assert err["details"]["preparation_state"] == "required"
    assert err["details"]["can_request"] is True

    # Atomicity check: the existing portfolio project is the only project, inquiry still quoted
    with get_sessionmaker()() as db:
        assert len(list(db.scalars(select(Client)))) == 1
        assert len(list(db.scalars(select(Project)))) == 1
    detail = buyer.get(P + f"/inquiries/{iid}").json()
    assert detail["status"] == "quoted"
    assert detail["project_id"] is None
    assert detail["quotes"][0]["accepted_at"] is None
    assert detail["quotes"][0]["preparation"]["state"] == "required"


def test_d0a_end_to_end_request_confirm_and_reaccept_idempotency(client):
    provider, _, buyer, _, w, iid, qid = _setup_null_job_quote(client)

    # 1) Client requests job_type preparation (201 created)
    r1 = buyer.post(P + f"/quotes/{qid}/job-type-requests", json={})
    assert r1.status_code == 201
    assert r1.json()["request_outcome"] == "created"
    assert r1.json()["quotes"][0]["preparation"]["state"] == "requested"

    # Idempotent retry -> 200 existing, no duplicate message
    r2 = buyer.post(P + f"/quotes/{qid}/job-type-requests", json={})
    assert r2.status_code == 200
    assert r2.json()["request_outcome"] == "existing"
    assert len(r2.json()["messages"]) == 1

    # 2) Freelancer sees pending item in account-wide inquiry-actions regardless of UI mode
    f_actions = provider.get(P + "/inquiry-actions").json()
    assert len(f_actions) == 1
    assert f_actions[0]["side"] == "freelancer"
    assert f_actions[0]["preparation_state"] == "requested"
    assert f"inquiry={iid}" in f_actions[0]["view_url"]

    # 3) Freelancer confirms default job_type explicitly (profile hint does not auto-set)
    c1 = provider.post(
        P + f"/quotes/{qid}/job-type-confirmation",
        json=dict(job_type="design", observed_job_type=None),
    )
    assert c1.status_code == 200
    assert c1.json()["status"] == "quoted"  # Confirming never auto-accepts!
    assert c1.json()["quotes"][0]["preparation"]["state"] == "ready"
    assert c1.json()["quotes"][0]["preparation"]["job_type"] == "design"
    assert provider.get("/api/v1/users/me").json()["job_type"] == "design"

    # Idempotent retry with observed_job_type=None still succeeds cleanly without duplicate message
    c2 = provider.post(
        P + f"/quotes/{qid}/job-type-confirmation",
        json=dict(job_type="design", observed_job_type=None),
    )
    assert c2.status_code == 200
    assert len(c2.json()["messages"]) == 2

    # 4) Client sees ready item in inquiry-actions
    b_actions = buyer.get(P + "/inquiry-actions").json()
    assert len(b_actions) == 1
    assert b_actions[0]["side"] == "client"
    assert b_actions[0]["preparation_state"] == "ready"

    # 5) Stale readiness_revision is rejected with quote_recheck_required
    stale = buyer.post(P + f"/quotes/{qid}/accept", json=dict(readiness_revision="stale-rev"))
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "quote_recheck_required"

    # 6) Client re-reads fresh revision and accepts
    fresh = buyer.get(P + f"/inquiries/{iid}").json()
    rev = fresh["quotes"][0]["preparation"]["readiness_revision"]
    acc = buyer.post(P + f"/quotes/{qid}/accept", json=dict(readiness_revision=rev))
    assert acc.status_code == 200
    assert acc.json()["status"] == "contracted"
    assert acc.json()["project_id"] is not None
    assert acc.json()["quotes"][0]["preparation"]["state"] == "contracted"
    assert acc.json()["quotes"][0]["preparation"]["job_type"] == "design"

    # Actions inbox is now empty for both sides
    assert provider.get(P + "/inquiry-actions").json() == []
    assert buyer.get(P + "/inquiry-actions").json() == []

    # Persisted snapshot check
    with get_sessionmaker()() as db:
        prep = db.get(ClientQuotePreparation, qid)
        assert prep is not None and prep.accepted_job_type == "design"
        assert len(list(db.scalars(select(ClientInquiryMessage)))) == 2


def test_d0a_superseded_quote_and_permission_boundaries(client):
    provider, _, buyer, _, w, iid, q1_id = _setup_null_job_quote(client)
    outsider, _ = actor(client, "outsider@example.com", "client")

    # Client cannot confirm freelancer job_type; outsider gets 404
    assert (
        buyer.post(
            P + f"/quotes/{q1_id}/job-type-confirmation",
            json=dict(job_type="design", observed_job_type=None),
        ).status_code
        == 404
    )
    assert outsider.get(P + f"/inquiries/{iid}").status_code == 404
    assert outsider.post(P + f"/quotes/{q1_id}/job-type-requests", json={}).status_code == 404

    # Request on v1, then provider issues v2 -> v1 becomes superseded
    assert buyer.post(P + f"/quotes/{q1_id}/job-type-requests", json={}).status_code == 201
    v2 = post(provider, f"/inquiries/{iid}/quotes", {**QUOTE_BODY, "amount": "3500000"})
    q2_id = v2["quotes"][1]["id"]

    # v1 writes must fail with quote_superseded and NOT mutate User.job_type
    res_old_req = buyer.post(P + f"/quotes/{q1_id}/job-type-requests", json={})
    assert res_old_req.json()["error"]["code"] == "quote_superseded"
    res_old_confirm = provider.post(
        P + f"/quotes/{q1_id}/job-type-confirmation",
        json=dict(job_type="dev", observed_job_type=None),
    )
    assert res_old_confirm.status_code == 409
    assert res_old_confirm.json()["error"]["code"] == "quote_superseded"
    assert provider.get("/api/v1/users/me").json()["job_type"] is None

    # Provider sets job_type via settings, then conflicting confirm on v2 fails
    assert provider.patch("/api/v1/users/me", json=dict(job_type="dev")).status_code == 200
    res_conflict = provider.post(
        P + f"/quotes/{q2_id}/job-type-confirmation",
        json=dict(job_type="design", observed_job_type=None),
    )
    assert res_conflict.status_code == 409
    assert res_conflict.json()["error"]["code"] == "provider_job_type_changed"
    assert provider.get("/api/v1/users/me").json()["job_type"] == "dev"
