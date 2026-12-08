"""Follow a request from client through the freelancer's actual work and back."""

from uuid import uuid4

from app.core.clock import today
from tests.test_client_service import P, actor, attachment, connected, delivery, post, project, team


def test_client_request_becomes_one_task_and_both_sides_see_progress(client):
    f, _, a, _, _, pid = connected(client)
    conversation = post(a, f"/projects/{pid}/messages", dict(body="에코백 로고를 크게 수정해 주세요"))
    mid = conversation["messages"][0]["id"]
    assert (
        f.get(P + f"/projects/{pid}/conversation").json()["messages"][0]["body"]
        == "에코백 로고를 크게 수정해 주세요"
    )
    task_body = dict(title="에코백 로고 크기 수정", due_date="2026-12-01")
    assert a.post(P + f"/projects/{pid}/messages/{mid}/task", json=task_body).status_code == 404
    first = post(f, f"/projects/{pid}/messages/{mid}/task", task_body)
    repeated = post(f, f"/projects/{pid}/messages/{mid}/task", task_body)
    tid = first["messages"][0]["task"]["id"]
    assert repeated["messages"][0]["task"]["id"] == tid
    tasks = f.get(f"/api/v1/projects/{pid}/tasks").json()
    assert len(tasks) == 1 and tasks[0]["id"] == tid
    for status in ("doing", "done"):
        result = f.post(f"/api/v1/tasks/{tid}/move", json=dict(status=status, index=0))
        assert result.status_code == 200, result.text
        shared = a.get(P + f"/projects/{pid}/conversation").json()["messages"][0]["task"]
        assert shared["status"] == status
        assert a.get(P + f"/projects/{pid}").json()["tasks"][0]["status"] == status
    assert a.get(P + f"/projects/{pid}").json()["revisions"]["used"] == 0


def test_client_and_freelancer_exchange_files_with_revocable_project_access(client):
    f, _, a, _, w, pid = connected(client)
    viewer, vid = actor(client, "material-viewer@example.com")
    team(a, w, viewer, "material-viewer@example.com", "viewer")
    post(a, f"/projects/{pid}/members", dict(user_id=vid))
    for sender, label in ((a, "client"), (f, "freelancer")):
        res = sender.post(
            P + f"/projects/{pid}/materials",
            data={"note": f"{label}가 전달한 자료"},
            files={"file": ("brand.txt", b"brand source", "text/plain")},
        )
        assert res.status_code == 201, res.text
        message = res.json()["messages"][-1]
        assert message["actor_side"] == label and message["attachment"]
        aid = message["attachment"]["id"]
        url = P + f"/projects/{pid}/attachments/{aid}/file"
        assert a.get(url).content == b"brand source" and f.get(url).content == b"brand source"
        assert viewer.get(url).content == b"brand source"
        assert f.delete(f"/api/v1/attachments/{aid}").status_code == 409
    denied = viewer.post(P + f"/projects/{pid}/materials", files={"file": ("bad.txt", b"x", "text/plain")})
    assert denied.status_code == 404
    a.delete(P + f"/projects/{pid}/members/{vid}")
    assert viewer.get(url).status_code == 404
    private = attachment(f, pid, file=True)
    assert a.get(P + f"/projects/{pid}/attachments/{private}/file").status_code == 404


def test_official_revision_creates_one_shared_work_request_without_double_counting(client):
    f, _, a, _, _, pid = connected(client)
    v = delivery(f, pid, attachment(f, pid))
    body = dict(kind="changes", body="로고 위치를 수정해 주세요")
    post(a, f"/versions/{v['id']}/reviews", body)
    post(a, f"/versions/{v['id']}/reviews", body)
    messages = f.get(P + f"/projects/{pid}/conversation").json()["messages"]
    assert len(messages) == 1 and "공식 수정 요청" in messages[0]["body"]
    post(f, f"/projects/{pid}/messages/{messages[0]['id']}/task", dict(title="요청된 로고 위치 수정"))
    assert a.get(P + f"/projects/{pid}").json()["revisions"]["used"] == 1
    v2 = delivery(f, pid, attachment(f, pid), v["delivery_id"])
    post(a, f"/versions/{v2['id']}/reviews", dict(kind="approved"))
    assert f.get(P + f"/projects/{pid}").json()["deliveries"][-1]["state"] == "approved"


def test_delivery_keeps_task_status_from_submission_time(client):
    f, _, a, _, _, pid = connected(client)
    created = f.post(
        f"/api/v1/projects/{pid}/tasks",
        json={"title": "홈 화면 구현", "status": "doing"},
    )
    assert created.status_code == 201, created.text
    task_id = created.json()["id"]
    version = post(
        f, f"/projects/{pid}/deliveries",
        dict(title="웹 납품본", attachment_ids=[attachment(f, pid)], task_ids=[task_id]),
    )
    task_snapshot = a.get(P + f"/projects/{pid}").json()["deliveries"][0]["payload"]["tasks"]
    assert task_snapshot == [{"id": task_id, "title": "홈 화면 구현", "status": "doing", "due_date": None}]
    moved = f.post(f"/api/v1/tasks/{task_id}/move", json=dict(status="done", index=0))
    assert moved.status_code == 200, moved.text
    assert a.get(P + f"/projects/{pid}").json()["deliveries"][0]["payload"]["tasks"] == task_snapshot
    assert version["seq"] == 1


def test_delivery_and_dependency_reject_tasks_from_another_project(client):
    f, _, _, _, _, pid = connected(client)
    other_id = project(f)
    other = f.post(f"/api/v1/projects/{other_id}/tasks", json={"title": "비공개 작업"})
    own = f.post(f"/api/v1/projects/{pid}/tasks", json={"title": "납품 작업"})
    assert other.status_code == 201 and own.status_code == 201
    aid = attachment(f, pid)
    denied = f.post(
        P + f"/projects/{pid}/deliveries",
        json={"title": "납품본", "attachment_ids": [aid], "task_ids": [other.json()["id"]]},
    )
    assert denied.status_code == 404
    denied_dependency = f.patch(
        f"/api/v1/tasks/{own.json()['id']}",
        json={"depends_on_task_id": other.json()["id"]},
    )
    assert denied_dependency.status_code == 404


def test_authenticated_client_submits_one_revision_for_multiple_image_pins(client):
    f, _, a, _, _, pid = connected(client)
    upload = f.post(
        f"/api/v1/projects/{pid}/attachments/file",
        data={"kind": "draft"},
        files={"file": ("concept.png", b"\x89PNG\r\n\x1a\n", "image/png")},
    )
    assert upload.status_code == 201, upload.text
    aid = upload.json()["id"]
    board = a.get(P + f"/projects/{pid}/drafts")
    assert board.status_code == 200 and board.json()["drafts"][0]["id"] == aid
    assert a.get(P + f"/projects/{pid}/attachments/{aid}/file?preview=true").status_code == 200
    body = {"pins": [
        {"x": 25, "y": 35, "body": "제목을 키워 주세요"},
        {"x": 70, "y": 60, "body": "대비를 높여 주세요"},
    ]}
    headers = {"Idempotency-Key": uuid4().hex}
    assert f.post(P + f"/projects/{pid}/drafts/{aid}/pins", json=body, headers=headers).status_code == 404
    submitted = a.post(P + f"/projects/{pid}/drafts/{aid}/pins", json=body, headers=headers)
    assert submitted.status_code == 201, submitted.text
    assert submitted.json()["task_id"] is None and submitted.json()["round_no"] == 1
    repeated = a.post(P + f"/projects/{pid}/drafts/{aid}/pins", json=body, headers=headers)
    assert repeated.status_code == 201 and repeated.json()["id"] == submitted.json()["id"]
    pins = f.get(P + f"/projects/{pid}/drafts").json()["drafts"][0]["pins"]
    assert len(pins) == 2 and pins[0]["revision_request_id"] == pins[1]["revision_request_id"]
    assert a.get(P + f"/projects/{pid}").json()["revisions"]["used"] == 1


def test_client_review_keeps_pdf_page_and_video_second_on_delivery_version(client):
    f, _, a, _, _, pid = connected(client)
    pdf = attachment(f, pid)
    video = attachment(f, pid)
    version = post(f, f"/projects/{pid}/deliveries", {
        "title": "검수 자료", "attachment_ids": [pdf, video],
    })
    page = a.post(P + f"/versions/{version['id']}/reviews", json={
        "kind": "comment", "body": "이 페이지의 표를 확인해 주세요", "attachment_id": pdf, "target_page": 2,
    })
    second = a.post(P + f"/versions/{version['id']}/reviews", json={
        "kind": "comment", "body": "이 시점의 자막을 수정해 주세요", "attachment_id": video,
        "target_seconds": 12,
    })
    assert page.status_code == 200 and second.status_code == 200
    events = a.get(P + f"/projects/{pid}").json()["deliveries"][0]["events"]
    assert [(event["target_page"], event["target_seconds"]) for event in events] == [(2, None), (None, 12)]
    invalid = a.post(P + f"/versions/{version['id']}/reviews", json={
        "kind": "comment", "body": "파일 없음", "target_page": 1,
    })
    assert invalid.status_code == 422


def test_task_delay_moves_only_opted_in_dependents_and_rejects_cycles(client):
    f, _, a, _, _, pid = connected(client)
    first = f.post(f"/api/v1/projects/{pid}/tasks", json={"title": "시안 제작", "due_date": "2026-12-12"})
    second = f.post(f"/api/v1/projects/{pid}/tasks", json={"title": "고객 검수", "due_date": "2026-12-16"})
    assert first.status_code == 201 and second.status_code == 201
    first_id, second_id = first.json()["id"], second.json()["id"]
    linked = f.patch(f"/api/v1/tasks/{second_id}", json={"depends_on_task_id": first_id})
    assert linked.status_code == 200, linked.text
    cycle = f.patch(f"/api/v1/tasks/{first_id}", json={"depends_on_task_id": second_id})
    assert cycle.status_code == 422
    moved = f.patch(
        f"/api/v1/tasks/{first_id}",
        json={"due_date": "2026-12-15", "shift_dependents": True},
    )
    assert moved.status_code == 200, moved.text
    tasks = f.get(f"/api/v1/projects/{pid}/tasks").json()
    assert next(t for t in tasks if t["id"] == second_id)["due_date"] == "2026-12-19"
    assert a.get(P + f"/projects/{pid}").json()["tasks"][0]["due_date"] == "2026-12-15"


def test_only_finance_granted_clients_see_issued_invoices_and_recorded_payments(client):
    f, _, a, _, w, pid = connected(client)
    viewer, vid = actor(client, "finance-viewer@example.com")
    team(a, w, viewer, "finance-viewer@example.com", "viewer")
    post(a, f"/projects/{pid}/members", dict(user_id=vid, can_finance=False))
    draft = f.post(
        "/api/v1/invoices",
        json=dict(
            project_id=pid,
            title="납품 청구",
            due_date="2026-12-31",
            items=[dict(kind="extra", description="합의한 작업", unit_price="100000", basis_confirmed=True)],
        ),
    ).json()
    assert a.get(P + f"/projects/{pid}").json()["invoices"] == []
    issued = f.post(
        f"/api/v1/invoices/{draft['id']}/issue", json={}, headers={"Idempotency-Key": uuid4().hex}
    )
    assert issued.status_code == 200, issued.text
    visible = a.get(P + f"/projects/{pid}").json()["invoices"]
    assert len(visible) == 1 and visible[0]["total"] == "100000"
    assert "snapshot" not in visible[0] and "memo" not in visible[0]
    assert viewer.get(P + f"/projects/{pid}").json()["invoices"] == []
    payment = f.post(
        f"/api/v1/invoices/{draft['id']}/payments",
        json=dict(amount="40000", paid_on=today().isoformat()),
        headers={"Idempotency-Key": uuid4().hex},
    )
    assert payment.status_code == 201, payment.text
    visible = a.get(P + f"/projects/{pid}").json()["invoices"][0]
    assert visible["paid_amount"] == "40000" and visible["balance"] == "60000"


def test_client_chat_request_exposes_freelancer_response_and_shared_active_session(client):
    f, _, a, _, _, pid = connected(client)
    request = post(a, f"/projects/{pid}/chat-sessions", dict(body="수정 방향 상담 요청"))
    cid = request["current"]["id"]
    freelancer_project = f.get(P + f"/projects/{pid}").json()
    assert freelancer_project["pending_chat"] == dict(
        topic="수정 방향 상담 요청", requested_by_me=False, can_respond=True
    )
    freelancer_inbox = f.get(P + f"/projects/{pid}/conversation").json()
    assert freelancer_inbox["current"]["can_respond"] is True
    assert a.get(P + f"/projects/{pid}/conversation").json()["current"]["can_respond"] is False
    post(f, f"/projects/{pid}/chat-sessions/{cid}", dict(action="accept"))
    for party in (f, a):
        current = party.get(P + f"/projects/{pid}/conversation").json()["current"]
        assert current["id"] == cid and current["state"] == "active"
    assert f.get(P + f"/projects/{pid}").json()["pending_chat"] is None


def test_dashboard_inbox_routes_counterparty_actions_and_clears_processed_items(client):
    f, _, a, _, _, pid = connected(client)
    outsider, _ = actor(client, "unrelated-inbox@example.com", "freelancer")
    request = post(a, f"/projects/{pid}/chat-sessions", dict(body="협의할 내용"))
    own_inbox = f.get(P + "/inbox").json()
    assert own_inbox[0]["kind"] == "conversation" and own_inbox[0]["project_id"] == pid
    assert outsider.get(P + "/inbox").json() == []
    post(f, f"/projects/{pid}/chat-sessions/{request['current']['id']}", dict(action="accept"))
    assert f.get(P + "/inbox").json() == []
    sent = post(a, f"/projects/{pid}/messages", dict(body="요청을 작업으로 처리해 주세요"))
    assert "작업 미등록" in f.get(P + "/inbox").json()[0]["detail"]
    post(f, f"/projects/{pid}/messages/{sent['messages'][0]['id']}/task", dict(title="고객 요청 처리"))
    assert f.get(P + "/inbox").json() == []
    assert a.get(P + f"/projects/{pid}").json()["tasks"][0]["title"] == "고객 요청 처리"
    v = delivery(f, pid, attachment(f, pid))
    freelancer_items = f.get(P + "/inbox").json()
    client_items = a.get(P + "/inbox").json()
    assert any(item["kind"] == "deliveries" and item["bucket"] == "waiting" for item in freelancer_items)
    assert any(item["kind"] == "deliveries" and item["bucket"] == "mine" for item in client_items)
    post(a, f"/versions/{v['id']}/reviews", dict(kind="changes", body="로고 크기 변경"))
    freelancer_items = f.get(P + "/inbox").json()
    assert any(item["kind"] == "deliveries" and item["bucket"] == "mine" for item in freelancer_items)
    delivery(f, pid, attachment(f, pid), v["delivery_id"])
    freelancer_items = f.get(P + "/inbox").json()
    assert not any(item["kind"] == "deliveries" and item["bucket"] == "mine" for item in freelancer_items)
