"""Public sharing and client service authorization regressions."""

import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from io import BytesIO
from threading import Barrier
from time import monotonic, sleep
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text

from app.api.routes import public
from app.core.config import get_settings
from app.core.rate_limit import SlidingWindowLimiter
from app.core.storage import LocalFileStorage, get_storage
from app.db.models import (
    Attachment,
    ClientExtraAcceptance,
    ClientInquiry,
    ClientInquiryFile,
    ClientInvitation,
    ClientProjectLink,
    ClientQuoteVersion,
    ExtraQuote,
    Project,
    ShareLink,
    StoredFile,
    User,
    WorkspaceMember,
)
from app.db.session import get_sessionmaker
from tests.test_client_service import (
    PROFILE,
    P,
    actor,
    attachment,
    connected,
    delivery,
    post,
    project,
    published_portfolio,
    team,
    workspace,
)
from tests.test_d0_quote_preparation import QUOTE_BODY
from tests.test_drafts import _upload
from tests.test_photo import _photo_project
from tests.test_projects import add_task
from tests.test_sharing import API, anon, pub
from tests.test_stage1_core_engine import _setup_quote_project


def share(owner, project_id):
    response = owner.post(f"{API}/projects/{project_id}/share-link")
    assert response.status_code == 201, response.text
    return response.json()["token"]


def test_unpublished_task_and_drafts_are_private(client):
    owner, _, _, _, _, pid = connected(client)
    task = add_task(owner, pid, "Client work")
    draft = _upload(owner, pid, "draft.png")
    visitor = anon(client)
    token = share(owner, pid)
    # Attach the draft to the task through the file upload route.
    response = owner.post(
        f"{API}/projects/{pid}/attachments/file",
        data={"kind": "draft", "task_id": task["id"]},
        files={"file": ("task.png", b"\x89PNG\r\n\x1a\nimage", "image/png")},
    )
    assert response.status_code == 201, response.text
    task_draft = response.json()["id"]
    assert visitor.post(pub(token, f"/drafts/{task_draft}/choose"), json={}).status_code == 201
    assert [row["id"] for row in visitor.get(pub(token)).json()["tasks"]] == [task["id"]]
    assert owner.put(f"{P}/projects/{pid}/published-tasks", json={"task_ids": []}).status_code == 200
    view = visitor.get(pub(token)).json()
    assert view["tasks"] == []
    assert [row["id"] for row in view["drafts"]] == [draft["id"]]
    assert view["draft_choice"] is None
    for endpoint, body in (
        (f"/tasks/{task['id']}/ack", {}),
        (f"/tasks/{task['id']}/feedback", {"body": "private"}),
        ("/revision-requests", {"task_id": task["id"], "body": "private"}),
        (f"/drafts/{task_draft}/choose", {}),
        (f"/drafts/{task_draft}/pins", {"pins": [{"x": 10, "y": 10, "body": "private"}]}),
    ):
        assert visitor.post(pub(token, endpoint), json=body).status_code == 404
    assert visitor.get(pub(token, f"/attachments/{task_draft}/file")).status_code == 404
    assert owner.get(f"{API}/projects/{pid}/feedback").json() == []
    assert owner.get(f"{API}/attachments/{draft['id']}/file").status_code == 200


@pytest.mark.parametrize("kind", ["ai", "advisory", "foreign"])
def test_public_attachment_operations_share_one_visibility_filter(client, kind):
    owner, _, approver, _, _, pid = connected(client)
    token = share(owner, pid)
    visitor = anon(client)
    if kind == "ai":
        route = f"{API}/projects/{pid}/ai/drafts"
        generated = owner.post(
            f"{route}/generate",
            json={
                "event_kind": "meeting_notes_summary",
                "source_text": "Private notes",
            },
        )
        assert generated.status_code == 201, generated.text
        applied = owner.post(f"{route}/{generated.json()['id']}/apply", json={})
        assert applied.status_code == 200, applied.text
        (tid,) = applied.json()["created_task_ids"]
    elif kind == "advisory":
        route = f"{API}/projects/{pid}/engine/change-proposals"
        change = owner.post(
            route,
            json={
                "title": "Private advisory",
                "after_scope": "Consulting",
                "source_kind": "advisory_overage",
            },
        )
        assert change.status_code == 201, change.text
        cpid = change.json()["change_proposals"][0]["id"]
        assert approver.post(f"{route}/{cpid}/decide", json={"decision": "accepted"}).status_code == 200
        (task,) = owner.get(f"{API}/projects/{pid}/tasks").json()
        tid = task["id"]
    else:
        pid = project(owner)
        tid = add_task(owner, pid, "Foreign task")["id"]

    draft = _upload(owner, pid, "hidden.png")["id"]
    assert owner.patch(f"{API}/attachments/{draft}", json={"task_id": tid}).status_code == 200
    assert visitor.get(pub(token)).json()["drafts"] == []
    assert visitor.get(pub(token, f"/attachments/{draft}/file")).status_code == 404
    assert visitor.post(pub(token, f"/drafts/{draft}/choose"), json={}).status_code == 404
    assert (
        visitor.post(
            pub(token, f"/drafts/{draft}/pins"), json={"pins": [{"x": 10, "y": 20, "body": "Private"}]}
        ).status_code
        == 404
    )
    board = owner.get(f"{API}/projects/{pid}/drafts").json()
    assert board["choice"] is None and board["drafts"][0]["pins"] == []


def test_review_only_admin_does_not_get_management(client):
    _, _, approver, _, wid, pid = connected(client)
    reviewer, reviewer_id = actor(client, "review-only-admin@example.com")
    team(approver, wid, reviewer, "review-only-admin@example.com", "admin")
    post(approver, f"/projects/{pid}/members", {"user_id": reviewer_id, "can_review": True})
    assert reviewer.post(f"{P}/projects/{pid}/members", json={"user_id": reviewer_id}).status_code == 404
    assert (
        reviewer.post(
            f"{API}/projects/{pid}/engine/change-proposals",
            json={"title": "Change", "after_scope": "New work"},
        ).status_code
        == 403
    )


def test_public_access_logs_mask_tokens_even_on_errors(client, caplog, monkeypatch):
    owner, _, _, _, _, pid = connected(client)
    visitor = anon(client)
    token = share(owner, pid)
    monkeypatch.setattr(logging.getLogger("app"), "propagate", True)
    caplog.set_level(logging.INFO, logger="app.access")
    assert visitor.get(pub(token)).status_code == 200
    assert visitor.get(pub(token, "/attachments/not-a-uuid/file")).status_code == 422
    for path in ("/share/", "/api/v1/public/share/", "/client/invite/", "/api/v1/public/p/"):
        assert visitor.get(f"{path}{token}/missing").status_code == 404
    paths = [record.getMessage() for record in caplog.records if record.name == "app.access"]
    assert len(paths) == 6
    assert all(token not in path and "{token}" in path for path in paths)


def test_public_portfolio_rechecks_assets_and_photo_minimum(client):
    owner, _ = actor(client, "portfolio-owner@example.com", "freelancer")
    pid = project(owner)
    item = published_portfolio(owner, pid)
    old = item["assets"][0]["attachment_id"]
    extra = _upload(owner, pid, "extra.png", kind="deliverable")["id"]
    asset_ids = [row["attachment_id"] for row in item["assets"]] + [extra]
    assert (
        owner.patch(
            f"{API}/portfolio/{item['id']}", json={"asset_ids": asset_ids, "cover_attachment_id": old}
        ).status_code
        == 200
    )
    url = f"{API}/public/portfolio/{item['share_slug']}"
    visitor = anon(client)
    assert visitor.get(f"{url}/assets/{old}/file").status_code == 200
    assert owner.patch(f"{API}/attachments/{old}", json={"kind": "evidence"}).status_code == 200
    view = visitor.get(url)
    assert view.status_code == 200, view.text
    assert view.json()["cover_attachment_id"] is None
    assert {row["attachment_id"] for row in view.json()["assets"]} == set(asset_ids) - {old}
    assert visitor.get(f"{url}/assets/{old}/file").status_code == 404
    with get_sessionmaker()() as db:
        stored = db.get(StoredFile, db.get(Attachment, UUID(extra)).file_id)
        stored.deleted_at = datetime.now(UTC)
        db.commit()
    assert visitor.get(url).status_code == 404
    assert visitor.get(f"{url}/assets/{extra}/file").status_code == 404


def test_public_share_omits_internal_review_and_advisory_money(client):
    owner, _, approver, _, _, pid = connected(client)
    token = share(owner, pid)
    visitor = anon(client)
    initial = visitor.get(pub(token)).json()["contract"]["contract_amount"]
    request = visitor.post(pub(token, "/revision-requests"), json={"body": "Public feedback"})
    assert request.status_code == 201, request.text
    assert (
        owner.post(
            f"{API}/revision-requests/{request.json()['id']}/exclude", json={"reason": "Internal exclusion"}
        ).status_code
        == 200
    )
    version = delivery(owner, pid, attachment(owner, pid))["id"]
    post(approver, f"/versions/{version}/reviews", {"kind": "changes", "body": "Private review"})
    route = f"{API}/projects/{pid}/engine/change-proposals"
    for kind, amount in (("advisory_overage", "75000"), ("manual", "25000")):
        response = owner.post(
            route,
            json={
                "title": kind,
                "after_scope": "Revised work",
                "source_kind": kind,
                "amount_delta": amount,
            },
        )
        assert response.status_code == 201, response.text
        proposal_id = response.json()["change_proposals"][0]["id"]
        accepted = approver.post(f"{route}/{proposal_id}/decide", json={"decision": "accepted"})
        assert accepted.status_code == 200, accepted.text
        view = visitor.get(pub(token))
        assert view.json()["contract"]["contract_amount"] == (
            initial if kind == "advisory_overage" else str(int(initial) + 25000)
        )
    assert view.json()["invoices"] is None
    assert [item["body"] for item in view.json()["revision_requests"]] == ["Public feedback"]
    assert view.json()["revision_requests"][0]["excluded_reason"] is None
    assert "Private review" not in view.text and "Internal exclusion" not in view.text


@pytest.mark.parametrize("closed", ["archived", "work_closed"])
def test_closed_projects_reject_anonymous_drafts_pins_and_revisions(client, closed):
    owner, _, approver, _, _, pid = connected(client)
    first = _upload(owner, pid, "first.png")["id"]
    second = _upload(owner, pid, "second.png")["id"]
    visitor = anon(client)
    token = share(owner, pid)
    assert visitor.post(pub(token, f"/drafts/{first}/choose"), json={}).status_code == 201
    chosen = approver.post(f"{P}/projects/{pid}/drafts/{second}/choose", json={})
    assert chosen.status_code == 201, chosen.text
    assert visitor.post(pub(token, f"/drafts/{first}/choose"), json={}).status_code == 409
    if closed == "archived":
        response = owner.patch(f"{API}/projects/{pid}", json={"status": "archived"})
    else:
        response = owner.post(f"{API}/projects/{pid}/engine/close-work", json={"reason": "cancelled"})
    assert response.status_code == 200, response.text
    for endpoint, body in (
        (f"/drafts/{first}/choose", {}),
        (f"/drafts/{first}/pins", {"pins": [{"x": 20, "y": 20, "body": "Change"}]}),
        ("/revision-requests", {"body": "Change"}),
    ):
        assert visitor.post(pub(token, endpoint), json=body).status_code == 409
    board = owner.get(f"{API}/projects/{pid}/drafts").json()
    assert board["choice"]["id"] == chosen.json()["id"]
    assert len(board["history"]) == 1
    assert owner.get(f"{API}/projects/{pid}/revisions").json()["requests"] == []


def wait_for_row_lock(db, future):
    blocker = db.scalar(text("SELECT pg_backend_pid()"))
    deadline = monotonic() + 8
    with get_sessionmaker()() as observer:
        while monotonic() < deadline and not future.done():
            if observer.scalar(
                text(
                    "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE :blocker = ANY(pg_blocking_pids(pid)))"
                ),
                {"blocker": blocker},
            ):
                return
            observer.rollback()
            sleep(0.025)
    pytest.fail("The request did not wait for the row lock")


@pytest.mark.parametrize("change, status", [("revoke", 404), ("feedback", 403)])
def test_anonymous_write_rechecks_link_after_project_lock(client, change, status):
    owner, _, _, _, _, pid = connected(client)
    token = share(owner, pid)
    visitor = anon(client)
    with ThreadPoolExecutor(max_workers=1) as pool, get_sessionmaker()() as db:
        db.get(Project, UUID(pid), with_for_update=True)
        pending = pool.submit(visitor.post, pub(token, "/revision-requests"), json={"body": "Too late"})
        wait_for_row_lock(db, pending)
        link = db.scalar(select(ShareLink).where(ShareLink.project_id == UUID(pid)))
        if change == "revoke":
            link.revoked_at = datetime.now(UTC)
        else:
            link.allow_feedback = False
        db.commit()
        assert pending.result(timeout=8).status_code == status
    assert owner.get(f"{API}/projects/{pid}/revisions").json()["requests"] == []


def test_public_rate_limits_invalid_reads_and_writes_across_ips(client, monkeypatch):
    owner, _, _, _, _, pid = connected(client)
    token = share(owner, pid)
    first = TestClient(client.app, client=("192.0.2.1", 3000))
    second = TestClient(client.app, client=("192.0.2.2", 3000))
    monkeypatch.setattr(public, "_read_limiter", SlidingWindowLimiter(2, 60))
    monkeypatch.setattr(public, "_write_limiter", SlidingWindowLimiter(2, 60))
    assert first.get(pub("missing-1")).status_code == 404
    assert first.get(pub("missing-2")).status_code == 404
    assert first.get(pub(token)).status_code == 429
    assert second.get(pub(token)).status_code == 200
    with ThreadPoolExecutor(max_workers=4) as pool:
        pending = [
            pool.submit(visitor.post, pub(token, "/revision-requests"), json={"body": "Request"})
            for visitor in (first, second, first, second)
        ]
        assert sorted(future.result(timeout=8).status_code for future in pending) == [201, 201, 429, 429]
    assert len(owner.get(f"{API}/projects/{pid}/revisions").json()["requests"]) == 2


def new_inquiry(client, *, send=False):
    provider, provider_id = actor(client, "inquiry-provider@example.com", "freelancer")
    buyer, _ = actor(client, "inquiry-buyer@example.com")
    wid = workspace(buyer)
    card = published_portfolio(provider)
    assert provider.put(f"{P}/profile", json={**PROFILE, "published": True}).status_code == 200
    payload = dict(
        freelancer_id=provider_id,
        title="Brand kit",
        purpose="Launch",
        scope="Graphics",
        deliverables="Design files",
        send=send,
    )
    inquiry = post(buyer, f"/workspaces/{wid}/inquiries", payload)
    return provider, buyer, wid, card, inquiry["id"], payload


def test_inquiry_message_locks_before_testing_sent_status(client):
    provider, buyer, _, _, iid, _ = new_inquiry(client, send=True)
    with ThreadPoolExecutor(max_workers=1) as pool, get_sessionmaker()() as db:
        inquiry = db.get(ClientInquiry, UUID(iid), with_for_update=True)
        result = pool.submit(provider.post, f"{P}/inquiries/{iid}/messages", json={"body": "Message"})
        wait_for_row_lock(db, result)
        inquiry.status = "contracted"
        db.commit()
        assert result.result(timeout=8).status_code == 200
    assert buyer.get(f"{P}/inquiries/{iid}").json()["status"] == "contracted"


def test_quote_acceptance_stays_single_across_concurrent_retry_and_stale_status(client):
    provider, buyer, wid, _, iid, _ = new_inquiry(client, send=True)
    q1 = post(provider, f"/inquiries/{iid}/quotes", QUOTE_BODY)["quotes"][0]["id"]
    quotes = post(provider, f"/inquiries/{iid}/quotes", {**QUOTE_BODY, "amount": "4400000"})["quotes"]
    q2 = next(q["id"] for q in quotes if q["id"] != q1)
    start = Barrier(2)

    def accept():
        start.wait(timeout=8)
        return buyer.post(f"{P}/quotes/{q2}/accept", json={})

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [pool.submit(accept) for _ in range(2)]
        responses = [result.result(timeout=12) for result in results]
    assert [r.status_code for r in responses] == [200, 200]
    pid = responses[0].json()["project_id"]
    assert responses[1].json()["project_id"] == pid
    # Earlier code could leave the inquiry in negotiating even though an accepted quote exists.
    with get_sessionmaker()() as db:
        inquiry = db.get(ClientInquiry, UUID(iid))
        inquiry.status = "negotiating"
        db.commit()
    assert buyer.post(f"{P}/quotes/{q1}/accept", json={}).status_code == 409
    receipt = buyer.post(f"{P}/quotes/{q2}/accept", json={}).json()
    assert receipt["project_id"] == pid and receipt["status"] == "contracted"
    assert [row["id"] for row in buyer.get(f"{P}/workspaces/{wid}/projects").json()] == [pid]
    with get_sessionmaker()() as db:
        accepted = db.scalars(
            select(ClientQuoteVersion.id).where(
                ClientQuoteVersion.inquiry_id == UUID(iid), ClientQuoteVersion.accepted_at.is_not(None)
            )
        ).all()
    assert accepted == [UUID(q2)]
    with get_sessionmaker()() as db:
        inquiry = db.get(ClientInquiry, UUID(iid))
        inquiry.project_id = None
        inquiry.status = "negotiating"
        db.commit()
    assert buyer.post(f"{P}/quotes/{q2}/accept", json={}).status_code == 409
    with get_sessionmaker()() as db:
        db.get(ClientInquiry, UUID(iid)).project_id = UUID(pid)
        quote = db.get(ClientQuoteVersion, UUID(q2))
        quote.accepted_at = None
        quote.accepted_by = None
        db.commit()
    assert buyer.post(f"{P}/quotes/{q2}/accept", json={}).status_code == 409


def test_extra_quote_requires_independent_customer_with_terms_and_finance(client):
    provider, provider_id, approver, approver_id, wid, pid = connected(client)
    team(approver, wid, provider, "freelancer@example.com")
    post(
        approver, f"/projects/{pid}/members", {"user_id": provider_id, "can_finance": True, "can_terms": True}
    )
    extra = provider.post(f"{API}/projects/{pid}/extra-quotes", json={"title": "Extra", "amount": "15000"})
    assert extra.status_code == 201, extra.text
    qid = extra.json()["id"]
    url = f"{P}/extra-quotes/{qid}/accept"
    assert provider.post(url).status_code == 403
    approver.patch(f"{P}/workspaces/{wid}/members/{provider_id}", json={"role": "viewer"})
    assert provider.post(url).status_code == 403
    specialist, specialist_id = actor(client, "terms-finance@example.com")
    team(approver, wid, specialist, "terms-finance@example.com")
    post(approver, f"/projects/{pid}/members", {"user_id": specialist_id, "can_terms": True})
    assert specialist.post(url).status_code == 404
    post(
        approver,
        f"/projects/{pid}/members",
        {"user_id": specialist_id, "can_terms": False, "can_finance": True},
    )
    assert specialist.post(url).status_code == 403
    with get_sessionmaker()() as db:
        assert db.scalar(select(ClientExtraAcceptance.id)) is None
        db.get(ExtraQuote, UUID(qid)).owner_id = UUID(approver_id)
        db.commit()
    assert approver.post(url).status_code == 403
    post(
        approver,
        f"/projects/{pid}/members",
        {"user_id": specialist_id, "can_terms": True, "can_finance": True},
    )
    assert specialist.post(url).status_code == 200
    with get_sessionmaker()() as db:
        acceptance = db.scalar(select(ClientExtraAcceptance))
    assert acceptance.actor_id == UUID(specialist_id)


@pytest.mark.parametrize("membership_change", ["demote", "remove"])
def test_team_invite_issuer_must_still_manage_workspace(client, membership_change):
    _, _, approver, _, wid, _ = connected(client)
    issuer, issuer_id = actor(client, "issuer@example.com")
    recipient, _ = actor(client, "recipient@example.com")
    team(approver, wid, issuer, "issuer@example.com", "admin")
    invite = post(
        issuer, f"/workspaces/{wid}/invitations", {"email": "recipient@example.com", "role": "admin"}
    )
    token = {"token": invite["token"]}
    assert recipient.post(f"{P}/invitations/preview", json=token).status_code == 200
    path = f"{P}/workspaces/{wid}/members/{issuer_id}"
    if membership_change == "remove":
        assert approver.delete(path).status_code == 200
    else:
        assert approver.patch(path, json={"role": "member"}).status_code == 200
    for operation in ("preview", "accept"):
        response = recipient.post(f"{P}/invitations/{operation}", json=token)
        assert response.status_code == 404
    assert recipient.get(f"{P}/workspaces").json() == []
    with get_sessionmaker()() as db:
        assert db.get(ClientInvitation, UUID(invite["id"])).used_at is None


@pytest.mark.parametrize("kind", ["team", "review", "connection"])
def test_all_new_invites_require_matching_verified_email(client, monkeypatch, kind):
    owner, _, approver, _, wid, pid = connected(client)
    recipient, recipient_id = actor(client, "unverified@example.com")
    if kind == "team":
        invite = post(approver, f"/workspaces/{wid}/invitations", {"email": "unverified@example.com"})
        recipient_wid = wid
    elif kind == "review":
        invite = post(approver, f"/projects/{pid}/review-invitations", {"email": "unverified@example.com"})
        recipient_wid = wid
    else:
        invite = post(
            owner, f"/projects/{project(owner)}/connection-invitations", {"email": "unverified@example.com"}
        )
        recipient_wid = workspace(recipient)

    monkeypatch.setattr(get_settings(), "email_verification_required", True)
    token = {"token": invite["token"]}
    path = f"{P}/invitations"
    with get_sessionmaker()() as db:
        user = db.get(User, UUID(recipient_id))
        user.email_verified_at = datetime.now(UTC)
        user.verified_email = "different@example.com"
        db.commit()
    for operation in ("preview", "accept"):
        payload = token if operation == "preview" else {**token, "workspace_id": recipient_wid}
        response = recipient.post(f"{path}/{operation}", json=payload)
        assert response.status_code == 403, response.text
        assert response.json()["error"]["code"] == "email_verification_required"
    with get_sessionmaker()() as db:
        assert db.get(ClientInvitation, UUID(invite["id"])).used_at is None
        if kind != "connection":
            assert (
                db.scalar(
                    select(WorkspaceMember.id).where(
                        WorkspaceMember.workspace_id == UUID(wid),
                        WorkspaceMember.user_id == UUID(recipient_id),
                    )
                )
                is None
            )
        db.get(User, UUID(recipient_id)).verified_email = "unverified@example.com"
        db.commit()
    preview = recipient.post(f"{path}/preview", json=token)
    assert preview.status_code == 200, preview.text
    accepted = recipient.post(
        f"{path}/accept",
        json={
            **token,
            "workspace_id": recipient_wid,
            "preview_revision": preview.json()["preview_revision"],
        },
    )
    assert accepted.status_code == 200, accepted.text


@pytest.mark.parametrize("changed", ["requester", "candidate"])
def test_recovery_approval_rechecks_workspace_authority(client, changed):
    owner, _, approver, approver_id, wid, pid = connected(client)
    requester, requester_id = actor(client, "requester@example.com")
    candidate, candidate_id = actor(client, "candidate@example.com")
    team(approver, wid, requester, "requester@example.com", "admin")
    team(approver, wid, candidate, "candidate@example.com")
    assert (
        approver.patch(f"{P}/workspaces/{wid}/members/{approver_id}", json={"role": "owner"}).status_code
        == 200
    )
    recovery = post(
        requester,
        f"/workspaces/{wid}/projects/{pid}/manager-recovery",
        {
            "proposed_manager_id": candidate_id,
            "reason": "Replace current manager",
        },
    )
    if changed == "requester":
        response = approver.patch(f"{P}/workspaces/{wid}/members/{requester_id}", json={"role": "member"})
    else:
        response = approver.patch(f"{P}/workspaces/{wid}/members/{candidate_id}", json={"role": "viewer"})
    assert response.status_code == 200, response.text
    denied = owner.post(
        f"{P}/projects/{pid}/manager-recovery/{recovery['id']}/decide", json={"decision": "approved"}
    )
    assert denied.status_code == 409
    assert owner.get(f"{P}/projects/{pid}/manager-recovery").json()[0]["status"] == "pending"
    assert candidate.get(f"{P}/projects/{pid}").status_code == 404


def test_customer_queue_requires_workspace_membership_and_project_permission(client):
    owner, _, approver, _, wid, pid, aid = _setup_quote_project(client)
    reviewer, reviewer_id = actor(client, "queue-reviewer@example.com")
    team(approver, wid, reviewer, "queue-reviewer@example.com")
    post(approver, f"/projects/{pid}/members", {"user_id": reviewer_id, "can_review": True})
    delivery(owner, pid, aid)
    route = f"{P}/action-queue"
    categories = {item["category"] for item in reviewer.get(route).json()}
    assert "delivery_review" in categories and "material_request" not in categories
    assert "material_request" in {item["category"] for item in approver.get(route).json()}
    with get_sessionmaker()() as db:
        membership = db.scalar(
            select(WorkspaceMember).where(
                WorkspaceMember.workspace_id == UUID(wid), WorkspaceMember.user_id == UUID(reviewer_id)
            )
        )
        db.delete(membership)
        db.commit()
    assert not any(item["project_id"] == pid for item in reviewer.get(route).json())


@pytest.mark.parametrize("operation", ["choose", "pins"])
def test_draft_decisions_recheck_approver_after_project_lock(client, operation):
    owner, _, approver, _, wid, pid = connected(client)
    successor, successor_id = actor(client, "successor@example.com")
    team(approver, wid, successor, "successor@example.com")
    post(
        approver, f"/projects/{pid}/members", {"user_id": successor_id, "can_review": True, "can_terms": True}
    )
    draft = _upload(owner, pid, "decision.png")["id"]
    path = f"{P}/projects/{pid}/drafts/{draft}/{operation}"
    body = {} if operation == "choose" else {"pins": [{"x": 10, "y": 20, "body": "Private pin"}]}
    with ThreadPoolExecutor(max_workers=1) as pool, get_sessionmaker()() as db:
        db.get(Project, UUID(pid), with_for_update=True)
        pending = pool.submit(approver.post, path, json=body, headers={"Idempotency-Key": uuid4().hex})
        wait_for_row_lock(db, pending)
        link = db.scalar(select(ClientProjectLink).where(ClientProjectLink.project_id == UUID(pid)))
        link.approver_id = UUID(successor_id)
        db.commit()
        assert pending.result(timeout=8).status_code == 403
    board = owner.get(f"{API}/projects/{pid}/drafts").json()
    assert board["choice"] is None and board["drafts"][0]["pins"] == []
    allowed = successor.post(path, json=body, headers={"Idempotency-Key": uuid4().hex})
    assert allowed.status_code == 201, allowed.text
    if operation == "pins":
        token = share(owner, pid)
        public_view = anon(client).get(pub(token)).json()
        assert public_view["drafts"][0]["pins"] == [] and public_view["revision_requests"] == []


@pytest.mark.parametrize("hidden", ["profile", "portfolio"])
def test_draft_inquiry_send_requires_current_expert_publication(client, hidden):
    provider, buyer, _, card, iid, payload = new_inquiry(client)
    if hidden == "profile":
        assert provider.put(f"{P}/profile", json={**PROFILE, "published": False}).status_code == 200
    else:
        aid = card["assets"][0]["attachment_id"]
        assert provider.patch(f"{API}/attachments/{aid}", json={"kind": "evidence"}).status_code == 200
    path = f"{P}/inquiries/{iid}"
    assert buyer.post(f"{path}/send").status_code == 404
    assert buyer.put(path, json={**payload, "title": "Update", "send": True}).status_code == 404
    assert provider.get(path).status_code == 404
    edit = buyer.put(path, json={**payload, "title": "Saved update"})
    assert edit.status_code == 200 and edit.json()["status"] == "draft"
    if hidden == "profile":
        assert provider.put(f"{P}/profile", json={**PROFILE, "published": True}).status_code == 200
    else:
        assert provider.patch(f"{API}/attachments/{aid}", json={"kind": "deliverable"}).status_code == 200
    sent = buyer.post(f"{path}/send")
    assert sent.status_code == 200 and sent.json()["status"] == "sent"
    assert provider.get(path).status_code == 200


def test_foreign_and_missing_inquiries_quotes_and_invites_return_same_404(client):
    provider, buyer, wid, _, iid, _ = new_inquiry(client, send=True)
    outsider, _ = actor(client, "outsider-stage7@example.com")
    qid = post(provider, f"/inquiries/{iid}/quotes", QUOTE_BODY)["quotes"][0]["id"]
    invite = post(buyer, f"/workspaces/{wid}/invitations", {"email": "recipient@example.com"})
    missing = uuid4()
    for method, template, existing, payload in (
        ("GET", "/inquiries/{}", iid, None),
        ("POST", "/inquiries/{}/messages", iid, {"body": "Hello"}),
        ("POST", "/quotes/{}/accept", qid, {}),
        ("POST", "/quotes/{}/job-type-requests", qid, {}),
        ("DELETE", "/invitations/{}", invite["id"], None),
    ):
        foreign = outsider.request(method, P + template.format(existing), json=payload)
        absent = outsider.request(method, P + template.format(missing), json=payload)
        assert foreign.status_code == absent.status_code == 404
        assert foreign.json() == absent.json()


def test_portfolio_description_can_be_cleared_without_clearing_title(client):
    owner, _ = actor(client, "description-owner@example.com", "freelancer")
    item = published_portfolio(owner)
    path = f"{API}/portfolio/{item['id']}"
    assert owner.patch(path, json={"description": "Old description"}).status_code == 200
    renamed = owner.patch(path, json={"title": "New title"})
    assert renamed.status_code == 200 and renamed.json()["description"] == "Old description"
    for invalid in (None, "", "  "):
        assert owner.patch(path, json={"title": invalid}).status_code == 422

    cleared = owner.patch(path, json={"description": None})
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["title"] == "New title" and cleared.json()["description"] is None
    saved = anon(client).get(f"{API}/public/portfolio/{item['share_slug']}")
    assert saved.status_code == 200 and saved.json()["description"] is None


def test_public_portfolio_links_only_to_listed_expert(client):
    owner, owner_id = actor(client, "listed-portfolio@example.com", "freelancer")
    viewer, _ = actor(client, "expert-viewer@example.com")
    item = published_portfolio(owner)
    path = f"{API}/public/portfolio/{item['share_slug']}"
    visitor = anon(client)

    def assert_listing(expected_id):
        listed = viewer.get(f"{P}/experts")
        assert listed.status_code == 200, listed.text
        assert [expert["id"] for expert in listed.json()] == ([expected_id] if expected_id else [])
        card = visitor.get(path)
        assert card.status_code == 200 and card.json()["expert_profile_id"] == expected_id

    assert_listing(None)
    assert owner.put(f"{P}/profile", json={**PROFILE, "published": True}).status_code == 200
    assert_listing(owner_id)
    assert owner.put(f"{P}/profile", json={**PROFILE, "published": False}).status_code == 200
    assert_listing(None)
    assert owner.put(f"{P}/profile", json={**PROFILE, "published": True}).status_code == 200
    assert owner.patch(f"{API}/portfolio/{item['id']}", json={"visibility": "link"}).status_code == 200
    assert_listing(None)


def test_public_share_reports_archived_and_disables_feedback(client):
    owner, _ = actor(client, "archive-share@example.com", "freelancer")
    pid = project(owner)
    token = share(owner, pid)
    visitor = anon(client)
    link = f"{API}/projects/{pid}/share-link"

    def assert_state(archived, feedback):
        view = visitor.get(pub(token))
        assert view.status_code == 200, view.text
        assert view.json()["is_archived"] is archived
        assert view.json()["allow_feedback"] is feedback

    assert_state(False, True)
    assert owner.patch(link, json={"allow_feedback": False}).status_code == 200
    assert_state(False, False)
    assert owner.patch(link, json={"allow_feedback": True}).status_code == 200
    assert owner.patch(f"{API}/projects/{pid}", json={"status": "archived"}).status_code == 200
    assert_state(True, False)
    assert owner.get(link).json()["link"]["allow_feedback"] is True


def test_delivery_review_inbox_uses_review_permission(client):
    owner, _, approver, _, wid, pid = connected(client)
    reviewer, reviewer_id = actor(client, "inbox-reviewer@example.com")
    team(approver, wid, reviewer, "inbox-reviewer@example.com")
    grant_path = f"/projects/{pid}/members"
    post(approver, grant_path, {"user_id": reviewer_id})
    version = delivery(owner, pid, attachment(owner, pid))["id"]

    def delivery_bucket():
        inbox = reviewer.get(f"{P}/inbox")
        assert inbox.status_code == 200, inbox.text
        return next(row["bucket"] for row in inbox.json() if row["event_id"] == version)

    assert delivery_bucket() == "waiting"
    post(approver, grant_path, {"user_id": reviewer_id, "can_review": True})
    permissions = reviewer.get(f"{P}/projects/{pid}").json()
    assert permissions["can_review"] is True and permissions["can_approve"] is False
    assert delivery_bucket() == "mine"
    post(reviewer, f"/versions/{version}/reviews", {"kind": "approved"})


@pytest.mark.parametrize("hidden", ["task", "deleted"])
def test_review_audit_authenticated_drafts_hide_current_choice_history_and_files(client, hidden):
    owner, _, approver, _, _, pid = connected(client)
    task = add_task(owner, pid, "Approved task")
    publication = owner.put(f"{P}/projects/{pid}/published-tasks", json={"task_ids": [task["id"]]})
    assert publication.status_code == 200, publication.text
    secret = _upload(owner, pid, "hidden.png")["id"]
    visible = _upload(owner, pid, "visible.png")["id"]
    assert owner.patch(f"{API}/attachments/{secret}", json={"task_id": task["id"]}).status_code == 200
    base = f"{P}/projects/{pid}"
    pin_body = {"pins": [{"x": 12, "y": 34, "body": "Review note"}]}
    assert approver.post(f"{base}/drafts/{secret}/choose", json={}).status_code == 201
    assert approver.post(f"{base}/drafts/{visible}/choose", json={}).status_code == 201
    assert approver.post(
        f"{base}/drafts/{secret}/pins", json=pin_body, headers={"Idempotency-Key": uuid4().hex}
    ).status_code == 201
    assert approver.get(f"{base}/attachments/{secret}/file").status_code == 200

    if hidden == "task":
        assert owner.put(f"{P}/projects/{pid}/published-tasks", json={"task_ids": []}).status_code == 200
    else:
        with get_sessionmaker()() as db:
            db.get(StoredFile, db.get(Attachment, UUID(secret)).file_id).deleted_at = datetime.now(UTC)
            db.commit()

    assert approver.get(f"{base}/attachments/{secret}/file").status_code == 404
    assert approver.post(f"{base}/drafts/{secret}/choose", json={}).status_code == 404
    assert approver.post(
        f"{base}/drafts/{secret}/pins", json=pin_body, headers={"Idempotency-Key": uuid4().hex}
    ).status_code == 404
    board = approver.get(f"{base}/drafts").json()
    assert {draft["id"] for draft in board["drafts"]} == {visible}
    assert board["choice"]["attachment_id"] == visible and board["history"] == []
    original = owner.get(f"{base}/drafts").json()
    assert {draft["id"] for draft in original["drafts"]} == {visible, secret}
    assert len(owner.get(f"{API}/projects/{pid}/revisions").json()["requests"]) == 1
    if hidden == "task":
        assert owner.patch(f"{API}/attachments/{secret}", json={"task_id": None}).status_code == 200
        reassigned = approver.get(f"{base}/drafts").json()
        assert next(draft for draft in reassigned["drafts"] if draft["id"] == secret)["pins"] == []


@pytest.mark.parametrize("closed", ["archived", "completed", "work_closed"])
def test_review_audit_closed_projects_block_customer_draft_decisions(client, closed):
    owner, _, approver, _, _, pid = connected(client)
    draft = _upload(owner, pid, "decision.png")["id"]
    if closed == "work_closed":
        closed_response = owner.post(f"{API}/projects/{pid}/engine/close-work", json={"reason": "cancelled"})
    else:
        closed_response = owner.patch(f"{API}/projects/{pid}", json={"status": closed})
    assert closed_response.status_code == 200, closed_response.text
    base = f"{P}/projects/{pid}/drafts/{draft}"
    assert approver.post(f"{base}/choose", json={}).status_code == 409
    assert approver.post(
        f"{base}/pins",
        json={"pins": [{"x": 12, "y": 34, "body": "Review note"}]},
        headers={"Idempotency-Key": uuid4().hex},
    ).status_code == 409


@pytest.mark.parametrize("closed", ["archived", "completed", "work_closed"])
def test_review_audit_public_feedback_and_selection_require_open_work(client, closed):
    project_data, token = _photo_project(client)
    pid = project_data["id"]
    task = add_task(client, pid, "Photo delivery")
    visitor = anon(client)
    feedback = pub(token, f"/tasks/{task['id']}/feedback")
    assert visitor.post(feedback, json={"body": "Before closing"}).status_code == 201
    assert visitor.post(pub(token, "/selections"), json={"raw": "1"}).status_code == 201
    if closed == "work_closed":
        response = client.post(f"{API}/projects/{pid}/engine/close-work", json={"reason": "disputed"})
    else:
        response = client.patch(f"{API}/projects/{pid}", json={"status": closed})
    assert response.status_code == 200, response.text

    assert visitor.post(feedback, json={"body": "After closing"}).status_code == 409
    for endpoint in ("/selections", "/selections/preview"):
        assert visitor.post(pub(token, endpoint), json={"raw": "3"}).status_code == 409
    view = visitor.get(pub(token)).json()
    assert view["allow_feedback"] is False and view["is_archived"] is (closed == "archived")
    assert [row["body"] for row in client.get(f"{API}/projects/{pid}/feedback").json()] == ["Before closing"]
    assert view["selection"]["current"]["numbers"] == [1]


@pytest.mark.parametrize("change", ["sent", "at_limit"])
def test_review_audit_inquiry_upload_revalidates_and_cleans_storage(client, monkeypatch, tmp_path, change):
    _, buyer, _, _, iid, _ = new_inquiry(client)
    storage = LocalFileStorage(str(tmp_path))
    monkeypatch.setitem(client.app.dependency_overrides, get_storage, lambda: storage)
    path = f"{P}/inquiries/{iid}/files"
    if change == "at_limit":
        for index in range(9):
            assert buyer.post(path, files={"file": (f"ref-{index}.txt", b"reference")}).status_code == 201

    original_put = storage.put
    written = []

    def put(owner_id, stream, max_bytes):
        obj = original_put(owner_id, stream, max_bytes)
        written.append(obj.object_key)
        with get_sessionmaker()() as db:
            if change == "sent":
                db.get(ClientInquiry, UUID(iid)).status = "sent"
            else:
                competing = original_put(owner_id, BytesIO(b"other reference"), max_bytes)
                row = StoredFile(
                    owner_id=owner_id,
                    storage_kind=competing.storage_kind,
                    object_key=competing.object_key,
                    size_bytes=competing.size_bytes,
                    sha256=competing.sha256,
                    mime_type="text/plain",
                    original_name="tenth.txt",
                )
                db.add(row)
                db.flush()
                db.add(ClientInquiryFile(inquiry_id=UUID(iid), file_id=row.id))
            db.commit()
        return obj

    monkeypatch.setattr(storage, "put", put)
    response = buyer.post(path, files={"file": ("late.txt", b"reference")})
    assert len(written) == 1
    assert response.status_code == (404 if change == "sent" else 422), response.text
    assert not (tmp_path / written[0]).exists()
    with get_sessionmaker()() as db:
        assert db.scalar(select(StoredFile.id).where(StoredFile.object_key == written[0])) is None
        files = db.scalars(
            select(ClientInquiryFile.id).where(ClientInquiryFile.inquiry_id == UUID(iid))
        ).all()
    assert len(files) == (0 if change == "sent" else 10)


def test_review_audit_publication_hides_new_tasks_until_explicitly_published(client):
    owner, _ = actor(client, "future-task@example.com", "freelancer")
    pid = project(owner)
    legacy = add_task(owner, pid, "Legacy")
    token = share(owner, pid)
    visitor = anon(client)
    assert [row["id"] for row in visitor.get(pub(token)).json()["tasks"]] == [legacy["id"]]
    path = f"{P}/projects/{pid}/published-tasks"
    assert owner.put(path, json={"task_ids": [legacy["id"]]}).status_code == 200
    new = add_task(owner, pid, "Private new task")
    assert [row["id"] for row in visitor.get(pub(token)).json()["tasks"]] == [legacy["id"]]
    denied = visitor.post(pub(token, f"/tasks/{new['id']}/feedback"), json={"body": "Private"})
    assert denied.status_code == 404
    assert owner.put(path, json={"task_ids": [legacy["id"], new["id"]]}).status_code == 200
    assert new["id"] in {row["id"] for row in visitor.get(pub(token)).json()["tasks"]}
