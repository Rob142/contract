from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.clock import today
from app.db.session import get_engine
from tests.conftest import register
from tests.test_client_service import attachment, connected, delivery, post
from tests.test_invoices import confirmed_contract, key, project_from_contract, stage_invoice, term_ids
from tests.test_projects import _issue_invoice, add_task, make_project
from tests.test_revision import revise, upload_version
from tests.test_stage1_core_engine import _setup_quote_project

API = "/api/v1"


def test_billing_paths_share_issued_and_reserved_amounts(client: TestClient) -> None:
    register(client)
    project, _ = project_from_contract(client)
    pid = project["id"]
    tid = term_ids(client, pid)["선금 50%"]
    queue = f"{API}/client-service/action-queue"

    def billing_actions() -> list[dict]:
        return [i for i in client.get(queue).json() if i["payment_term_id"] == tid]

    eid = next(i["target_id"] for i in billing_actions() if i["category"] == "billing_eligible")
    draft_url = f"{API}/projects/{pid}/engine/entitlements/{eid}/draft-invoice"
    first = stage_invoice(client, pid, tid, "100000", "선금 일부")
    assert "400,000원" in billing_actions()[0]["title"]
    response = client.post(draft_url, json={})
    assert response.status_code == 201, response.text
    entitlement_draft = response.json()
    assert entitlement_draft["subtotal"] == "400000"
    assert billing_actions() == []
    assert client.post(draft_url, json={}).status_code == 409
    todos = client.get(f"{API}/dashboard").json()["todos"]
    assert not any(t["payment_term_id"] == tid for t in todos)

    for invoice in (entitlement_draft, first):
        issued = client.post(f"{API}/invoices/{invoice['id']}/issue", json={}, headers=key())
        assert issued.status_code == 200, issued.text
    candidates = client.get(f"{API}/projects/{pid}/billing-candidates").json()
    assert (
        next(t for t in candidates["payment_terms"] if t["payment_term_id"] == tid)["billed_amount"]
        == "500000"
    )
    assert (
        next(e for e in candidates["entitlements"] if e["entitlement_id"] == eid)["billed_amount"] == "500000"
    )
    over = client.post(
        f"{API}/invoices",
        json={
            "project_id": pid,
            "title": "초과 청구",
            "items": [
                {"kind": "payment_stage", "description": "선금", "payment_term_id": tid, "unit_price": "1"},
            ],
        },
    )
    assert over.status_code == 409 and over.json()["error"]["code"] == "over_billed"


def test_dashboard_open_tasks_and_unlimited_receivable_counts(client: TestClient) -> None:
    register(client)
    day = today()
    closed = make_project(client, name="업무 종료")["id"]
    cancelled = make_project(client, name="취소")["id"]
    active = make_project(client, name="진행 중")["id"]
    late = add_task(client, active, "진행 중인 마감", due_date=(day - timedelta(days=1)).isoformat())
    moved = client.post(f"{API}/tasks/{late['id']}/move", json={"status": "doing", "index": 0})
    assert moved.status_code == 200, moved.text
    due = add_task(client, active, "오늘 마감", due_date=day.isoformat())
    for pid in (closed, cancelled):
        add_task(client, pid, "제외할 마감", due_date=day.isoformat())
    with get_engine().begin() as conn:
        conn.execute(text("UPDATE projects SET work_closed_at = now() WHERE id = :id"), {"id": closed})
        conn.execute(
            text("UPDATE projects SET closure_reason = 'cancelled' WHERE id = :id"), {"id": cancelled}
        )
    for n in range(7):
        due_date = day + timedelta(days=10) if n == 0 else day - timedelta(days=1)
        _issue_invoice("jiyoon@example.com", closed, f"INV-{n}", 100, 0, due_date, day)
    data = client.get(f"{API}/dashboard").json()
    assert data["active_projects"] == 1
    assert [p["id"] for p in data["projects"]] == [active]
    assert data["tasks_due_today"] == 1
    assert [t["task_id"] for t in data["upcoming"]] == [due["id"]]
    assert data["unpaid_invoice_count"] == 7
    assert data["overdue_invoice_count"] == 6
    assert data["outstanding_total"] == "700" and len(data["invoices"]) == 5
    assert {t["task_id"]: t["task_status"] for t in data["todos"] if t["kind"] == "task_due"} == {
        late["id"]: "doing",
        due["id"]: "todo",
    }
    calendar = client.get(f"{API}/dashboard/calendar", params={"month": day.strftime("%Y-%m")}).json()
    assert due["id"] in {t["task_id"] for t in calendar}
    assert all(t["project_id"] == active for t in calendar)


def test_followup_delivery_approval_clears_only_the_related_revision(client: TestClient) -> None:
    freelancer, _, reviewer, _, _, pid = connected(client)
    aid = attachment(freelancer, pid)
    first = delivery(freelancer, pid, aid)
    unrelated = delivery(freelancer, pid, aid)

    def revision_todos() -> list[str]:
        return [
            t["title"]
            for t in freelancer.get(f"{API}/dashboard").json()["todos"]
            if t["kind"] == "client_revision"
        ]

    for version in (first, unrelated):
        post(reviewer, f"/versions/{version['id']}/reviews", {"kind": "changes", "body": "수정 요청"})
    assert "2건" in revision_todos()[0]
    followup = delivery(freelancer, pid, aid, first["delivery_id"])
    assert "2건" in revision_todos()[0]
    post(reviewer, f"/versions/{followup['id']}/reviews", {"kind": "approved"})
    assert "1건" in revision_todos()[0]


@pytest.mark.parametrize(
    "invalid",
    [
        {"title": "일정\x00"},
        {"notes": "메모\x00"},
        {"scheduled_time": "09:30:00+09:00"},
        {"scheduled_on": "0999-12-31"},
        {"scheduled_on": "9999-12-01"},
    ],
)
def test_personal_calendar_rejects_invalid_input(client: TestClient, invalid: dict[str, str]) -> None:
    register(client)
    url = f"{API}/personal-calendar"
    valid = {"title": "일정", "scheduled_on": "9999-11-30", "scheduled_time": "09:30:00"}
    assert client.post(url, json={**valid, **invalid}).status_code == 422
    created = client.post(url, json=valid)
    assert created.status_code == 201, created.text
    row = created.json()
    updated = client.put(f"{url}/{row['id']}", json={**valid, **invalid, "version": row["updated_at"]})
    assert updated.status_code == 422
    assert client.get(url, params={"month": "9999-11"}).json() == [row]
    assert client.get(url, params={"month": "9999-12"}).status_code == 422


def test_legacy_entitlement_and_regular_stage_cannot_issue_concurrently(client: TestClient) -> None:
    register(client)
    project, _ = project_from_contract(client)
    pid = project["id"]
    tid = term_ids(client, pid)["선금 50%"]
    eligibles = client.get(f"{API}/client-service/action-queue").json()
    eid = next(item["target_id"] for item in eligibles if item["payment_term_id"] == tid)
    draft = client.post(f"{API}/projects/{pid}/engine/entitlements/{eid}/draft-invoice", json={})
    assert draft.status_code == 201, draft.text
    eid_invoice = draft.json()["id"]
    regular = stage_invoice(client, pid, tid, "300000", "일반 청구")
    # Persist the shape of a draft created before entitlement items had a term allocation.
    with get_engine().begin() as conn:
        conn.execute(
            text(
                "DELETE FROM billing_allocations WHERE invoice_item_id IN "
                "(SELECT id FROM invoice_items WHERE invoice_id = :id)"
            ),
            {"id": eid_invoice},
        )

    barrier = Barrier(2)

    def issue(invoice_id: str) -> tuple[int, str | None]:
        with TestClient(client.app, cookies=client.cookies) as issuer:
            barrier.wait(timeout=5)
            response = issuer.post(f"{API}/invoices/{invoice_id}/issue", json={}, headers=key())
        error = response.json().get("error", {})
        return response.status_code, error.get("code")

    with ThreadPoolExecutor(max_workers=2) as executor:
        outcomes = list(executor.map(issue, (eid_invoice, regular["id"])))
    assert sorted(outcomes) == [(200, None), (409, "over_billed")]


def test_revised_contract_preserves_entitlement_billing_and_linked_project(client: TestClient) -> None:
    register(client)
    project, _ = project_from_contract(client)
    pid = project["id"]
    tid = term_ids(client, pid)["선금 50%"]
    regular = stage_invoice(client, pid, tid, "100000", "선금 일부")
    assert client.post(f"{API}/invoices/{regular['id']}/issue", json={}, headers=key()).status_code == 200
    queue = client.get(f"{API}/client-service/action-queue").json()
    eid = next(i["target_id"] for i in queue if i["payment_term_id"] == tid)
    draft_url = f"{API}/projects/{pid}/engine/entitlements/{eid}/draft-invoice"

    latest = upload_version(client, project["contract_id"])
    todos = client.get(f"{API}/dashboard").json()["todos"]
    assert any(t["kind"] == "contract_revision" and t["target_id"] == pid for t in todos)
    assert all(t["kind"] != "contract_to_project" for t in todos)
    revised = revise(client, project, latest)
    assert revised.status_code == 200, revised.text

    new_tid = term_ids(client, pid)["선금"]
    queue = client.get(f"{API}/client-service/action-queue").json()
    assert next(i for i in queue if i["target_id"] == eid)["payment_term_id"] == new_tid
    after = client.post(draft_url, json={})
    assert after.status_code == 201, after.text
    assert after.json()["subtotal"] == "400000"
    issued = client.post(f"{API}/invoices/{after.json()['id']}/issue", json={}, headers=key())
    assert issued.status_code == 200, issued.text
    assert client.post(draft_url, json={}).status_code == 409


def test_action_queue_requires_finance_for_change_amount_and_advisory(client: TestClient) -> None:
    freelancer, owner_id, reviewer, reviewer_id, _, pid = connected(client)
    engine = f"{API}/projects/{pid}/engine"
    proposal = freelancer.post(
        f"{engine}/change-proposals",
        json={
            "title": "범위 변경",
            "after_scope": "시안 추가",
            "amount_delta": "123456",
            "due_date_delta_days": 2,
        },
    )
    assert proposal.status_code == 201, proposal.text
    with get_engine().begin() as conn:
        advisory_id = conn.execute(
            text(
                "INSERT INTO professional_records (id, project_id, kind, title, payload, state, created_by) "
                "VALUES (gen_random_uuid(), :pid, 'advisory', '비공개 자문', '{}', 'submitted', :owner) "
                "RETURNING id"
            ),
            {"pid": pid, "owner": owner_id},
        ).scalar_one()

    for finance in (False, True):
        permission = reviewer.patch(
            f"{engine}/members/{reviewer_id}/permissions",
            json={"can_review": True, "can_terms": True, "can_finance": finance},
        )
        assert permission.status_code == 200, permission.text
        queue = reviewer.get(f"{API}/client-service/action-queue")
        assert queue.status_code == 200, queue.text
        change = next(i for i in queue.json() if i["category"] == "change_proposal")
        assert "납기 +2일" in change["detail"]
        assert ("123,456원" in change["detail"]) == finance
        assert (str(advisory_id) in queue.text) == finance
        assert ("비공개 자문" in queue.text) == finance


def test_completed_task_feedback_and_revision_leave_dashboard(client: TestClient) -> None:
    register(client)
    pid = make_project(client)["id"]
    task = add_task(client, pid, "검토할 시안")
    with get_engine().begin() as conn:
        conn.execute(
            text(
                "INSERT INTO task_feedback (project_id, task_id, author_role, author_name, body) "
                "VALUES (:pid, :tid, 'client', '고객', '피드백')"
            ),
            {"pid": pid, "tid": task["id"]},
        )
        conn.execute(
            text(
                "INSERT INTO revision_requests (project_id, task_id, seq, body, requester_name) "
                "VALUES (:pid, :tid, 1, '수정 요청', '고객')"
            ),
            {"pid": pid, "tid": task["id"]},
        )

    def kinds() -> set[str]:
        return {t["kind"] for t in client.get(f"{API}/dashboard").json()["todos"]}

    assert {"client_feedback", "client_revision"} <= kinds()
    moved = client.post(f"{API}/tasks/{task['id']}/move", json={"status": "done", "index": 0})
    assert moved.status_code == 200, moved.text
    assert {"client_feedback", "client_revision"}.isdisjoint(kinds())


def test_plain_entitlement_drafts_cannot_rebill_and_superseded_quote_allows_closure(client):
    owner, _, _, _, _, pid, _ = _setup_quote_project(client)
    url = f"{API}/projects/{pid}"
    engine = f"{url}/engine"
    quote = owner.get(engine).json()["entitlements"][0]
    eid = quote["id"]
    quick_url = f"{engine}/entitlements/{eid}/draft-invoice"
    body = {
        "project_id": pid,
        "title": "견적 선금",
        "due_date": (today() + timedelta(days=7)).isoformat(),
        "items": [
            {
                "kind": "extra",
                "description": "견적 선금",
                "entitlement_id": eid,
                "unit_price": "2400000",
            }
        ],
    }
    quick = owner.post(quick_url, json={})
    assert quick.status_code == 201, quick.text
    manual = owner.post(f"{API}/invoices", json=body)
    assert manual.status_code == 201, manual.text
    manual_url = f"{API}/invoices/{manual.json()['id']}"
    issued_url = f"{API}/invoices/{quick.json()['id']}"
    issued = owner.post(f"{issued_url}/issue", json={}, headers=key())
    assert issued.status_code == 200, issued.text
    for rejected in (
        owner.post(f"{manual_url}/issue", json={}, headers=key()),
        owner.post(quick_url, json={}),
        owner.post(f"{API}/invoices", json=body),
        owner.put(manual_url, json={**body, "version": manual.json()["version"]}),
    ):
        assert rejected.status_code == 409 and rejected.json()["error"]["code"] == "over_billed"

    cid = confirmed_contract(owner, amount="6000000", terms="선금 50%, 잔금 50%")
    draft = owner.post(f"{API}/contracts/{cid}/project-draft").json()
    linked = owner.post(
        f"{API}/contracts/{cid}/project",
        json={
            "name": draft["name"],
            "project_id": pid,
            "job_type": draft["job_type"],
            "contract_amount": draft["contract_amount"],
            "payment_terms": [{k: v for k, v in t.items() if k != "seq"} for t in draft["payment_terms"]],
        },
        headers=key(),
    )
    assert linked.status_code == 200, linked.text
    tids = term_ids(owner, pid)
    deposit = stage_invoice(owner, pid, tids["선금 50%"], "600000", "남은 선금")
    assert owner.post(f"{API}/invoices/{deposit['id']}/issue", json={}, headers=key()).status_code == 200

    latest = upload_version(owner, cid, amount="2900000")
    reduced = revise(
        owner,
        linked.json(),
        latest,
        contract_amount="2900000",
        payment_terms=[{"key": "a", "stage": "other", "label": "일시불", "amount": "2900000"}],
    )
    assert reduced.status_code == 422 and reduced.json()["error"]["code"] == "amount_below_billed"
    assert owner.get(url).json()["contract_amount"] == "6000000"
    assert owner.get(issued_url).json()["snapshot"] == issued.json()["snapshot"]

    balance = stage_invoice(owner, pid, tids["잔금 50%"], "3000000", "잔금")
    balance_issued = owner.post(f"{API}/invoices/{balance['id']}/issue", json={}, headers=key())
    assert balance_issued.status_code == 200, balance_issued.text
    for invoice, amount in ((quick.json(), "2400000"), (deposit, "600000"), (balance, "3000000")):
        paid = owner.post(
            f"{API}/invoices/{invoice['id']}/payments",
            json={"amount": amount, "paid_on": today().isoformat()},
            headers=key(),
        )
        assert paid.status_code == 201, paid.text

    applied = revise(
        owner,
        linked.json(),
        latest,
        contract_amount="6000000",
        payment_terms=[
            {"key": "a", "stage": "deposit", "label": "수정 선금", "amount": "3000000"},
            {"key": "b", "stage": "balance", "label": "수정 잔금", "amount": "3000000"},
        ],
        carry=[
            {"from_term_id": tids["선금 50%"], "to_key": "a"},
            {"from_term_id": tids["잔금 50%"], "to_key": "b"},
        ],
    )
    assert applied.status_code == 200, applied.text
    assert [t["carried_amount"] for t in applied.json()["payment_terms"]] == ["3000000", "3000000"]

    summary = owner.get(engine).json()
    state = summary["states"]
    superseded = [
        e
        for e in summary["entitlements"]
        if any(r["code"] == "quote_replaced_by_contract" for r in e["block_reasons"])
    ]
    assert superseded and all(e["remaining_amount"] == "0" for e in superseded)
    assert state["money_summary"]["blocked_total"] == "0"
    assert state["money_summary"]["contract_total"] == "6000000"
    assert state["derived_flags"]["unbilled"] is False
    # This case isolates the settlement gate from the separate delivery-approval workflow.
    with get_engine().begin() as conn:
        conn.execute(
            text(
                "UPDATE project_obligations SET status = 'approved' WHERE "
                "project_id = :pid AND kind IN ('deliverable', 'handover')"
            ),
            {"pid": pid},
        )
    assert owner.post(f"{engine}/close-settlement", json={}).status_code == 409
    assert owner.delete(manual_url).status_code == 204
    closed = owner.post(f"{engine}/close-work", json={})
    assert closed.status_code == 200, closed.text
    assert closed.json()["states"]["lifecycle"] == "closed"


def test_finance_permission_hides_advisory_and_legacy_photo_pricing(client):
    freelancer, _, reviewer, reviewer_id, _, pid = connected(client)
    engine = f"{API}/projects/{pid}/engine"
    with get_engine().begin() as conn:
        conn.execute(
            text("UPDATE projects SET job_type = 'consulting', included_shots = 1 WHERE id = :pid"),
            {"pid": pid},
        )
        selection = conn.execute(
            text(
                "INSERT INTO photo_selections (id, project_id, requester_name, numbers) "
                "VALUES (gen_random_uuid(), :pid, '고객', ARRAY[1, 2, 3]) RETURNING id"
            ),
            {"pid": pid},
        ).scalar_one()
    photo = freelancer.post(
        f"{engine}/photo-selections/{selection}/propose-overage", json={"unit_price": "35000"}
    )
    assert photo.status_code == 201, photo.text
    assert photo.json()["amount_delta"] == "70000"
    photo_id = photo.json()["change_proposal_id"]
    assert "35,000원" not in photo.json()["engine"]["change_proposals"][0]["reason"]
    with get_engine().begin() as conn:
        conn.execute(
            text("UPDATE change_proposals SET reason = '(+2컷 × 35,000원)' WHERE id = :id"),
            {"id": photo_id},
        )
    records = f"{API}/client-service/projects/{pid}/professional-records"
    created = freelancer.post(records, json={
        "kind": "advisory",
        "title": "비공개 자문 초과",
        "payload": {
            "entry_type": "extra", "sessions": "1", "minutes": "90", "amount": "456789",
            "vat": "excluded", "description": "자문 90분 요금 456,789원",
        },
    })
    assert created.status_code == 201, created.text
    record = created.json()
    action_url = f"{records}/{record['id']}/actions"
    submitted = freelancer.post(
        action_url, json={"action": "submit", "expected_revision": record["revision"]}
    )
    assert submitted.status_code == 200, submitted.text
    verified = reviewer.post(
        action_url, json={"action": "verify_fact", "expected_revision": submitted.json()["revision"]},
    )
    assert verified.status_code == 200, verified.text
    advisory = next(
        item["id"] for item in freelancer.get(engine).json()["change_proposals"]
        if item["source_kind"] == "advisory_overage"
    )
    for finance in (False, True):
        permissions = reviewer.patch(
            f"{engine}/members/{reviewer_id}/permissions",
            json={"can_review": True, "can_terms": True, "can_finance": finance},
        )
        assert permissions.status_code == 200, permissions.text
        summary = reviewer.get(engine).json()
        queue = reviewer.get(f"{API}/client-service/action-queue")
        assert (summary["advisory_ledger"] is not None) == finance
        assert (str(advisory) in {p["id"] for p in summary["change_proposals"]}) == finance
        assert ("비공개 자문 초과" in queue.text) == finance
        photo_proposal = next(p for p in summary["change_proposals"] if p["id"] == photo_id)
        assert ("35,000원" in photo_proposal["reason"]) == finance
        assert ("70,000원" in queue.text) == finance
        if not finance:
            assert summary["states"]["closure_readiness"]["pending_changes_count"] == 1

    accepted = reviewer.post(f"{engine}/change-proposals/{advisory}/decide", json={"decision": "accepted"})
    assert accepted.status_code == 200, accepted.text
    assert "+1회 / +90분 추가" in accepted.text
    permission = reviewer.patch(
        f"{engine}/members/{reviewer_id}/permissions",
        json={"can_review": True, "can_terms": True, "can_finance": False},
    )
    assert permission.status_code == 200, permission.text
    assert "+1회 / +90분 추가" not in reviewer.get(engine).text
