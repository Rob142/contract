from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier, Event
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, event, func, select

from app.analysis.llm import LlmOutputError, LlmResult
from app.core.clock import today
from app.core.storage import LocalFileStorage, get_storage
from app.db.models import (
    AiDraft,
    Attachment,
    ClientProjectMember,
    PhotoSelection,
    ProfessionalRecord,
    Project,
    ProjectMessage,
    RevisionRequest,
    StoredFile,
    Task,
)
from app.db.session import get_engine, get_sessionmaker
from app.services import ai_assist, ai_chat
from tests.conftest import register
from tests.test_client_service import P, connected
from tests.test_invoices import API
from tests.test_sharing import anon, pub
from tests.test_stage1_core_engine import _change_invoice, _issue_change_invoice
from tests.test_stage2_dev_interpreter_e2e import _setup_vertical_project


def grant_finance(uid, finance):
    with get_sessionmaker().begin() as db:
        grant = db.scalar(select(ClientProjectMember).where(ClientProjectMember.user_id == UUID(uid)))
        assert grant is not None
        grant.can_finance = finance


def create_proposal(actor, base, **data):
    return actor.post(
        f"{base}/change-proposals", json={"title": "범위 추가", "after_scope": "새 기능", **data}
    )


def decide(actor, base, proposal, **data):
    return actor.post(
        f"{base}/change-proposals/{proposal['id']}/decide", json={"decision": "accepted", **data}
    )


def change_record(actor, url, record, action="submit"):
    return actor.post(
        f"{url}/{record['id']}/actions", json={"action": action, "expected_revision": record["revision"]}
    )


def advisory(owner, url):
    response = owner.post(
        url,
        json={
            "kind": "advisory",
            "title": "비공개 자문 제목",
            "payload": {
                "entry_type": "extra",
                "minutes": "91",
                "sessions": "3",
                "amount": "400000",
                "vat": "excluded",
                "description": "비공개 자문 내용",
            },
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_advisory_visibility_applies_to_actions_and_accepted_scope_and_tasks(client):
    owner, _, reviewer, uid, _, pid = _setup_vertical_project(client, job_type="consulting")
    url = f"{P}/projects/{pid}/professional-records"
    engine = f"{API}/projects/{pid}/engine"
    row = advisory(owner, url)
    submitted = change_record(owner, url, row).json()
    grant_finance(uid, False)
    assert reviewer.get(url).json()["records"] == []
    for action in ("verify_fact", "accept"):
        assert change_record(reviewer, url, submitted, action).status_code == 404
    assert owner.get(url).json()["records"][0]["state"] == "submitted"
    grant_finance(uid, True)
    confirmed = change_record(reviewer, url, submitted, "verify_fact")
    assert confirmed.status_code == 200, confirmed.text
    private = owner.get(engine).json()["change_proposals"][0]
    correction = owner.put(
        f"{url}/{row['id']}",
        json={
            "kind": row["kind"],
            "title": row["title"],
            "expected_revision": confirmed.json()["revision"],
            "payload": {**row["payload"], "amount": "500000"},
        },
    )
    assert correction.status_code == 200, correction.text
    updated = owner.get(engine).json()["change_proposals"][0]
    assert (updated["id"], updated["amount_delta"]) == (private["id"], "500000")
    assert decide(reviewer, engine, updated).status_code == 409
    resubmitted = change_record(owner, url, correction.json())
    assert resubmitted.status_code == 200, resubmitted.text
    assert change_record(reviewer, url, resubmitted.json(), "verify_fact").status_code == 200
    assert decide(reviewer, engine, updated).status_code == 200

    # Legacy scopes may contain the advisory fragment inside later proposal text.
    followup = create_proposal(owner, engine, after_scope=f"공개 범위\n{private['after_scope']}\n일정 변경")
    assert followup.status_code == 201, followup.text
    grant_finance(uid, False)
    assert private["after_scope"] not in reviewer.get(engine).text
    assert "비공개 자문" not in reviewer.get(f"{P}/projects/{pid}").text
    assert "비공개 자문" not in reviewer.get(engine).text
    with get_sessionmaker().begin() as db:
        private_task = db.scalar(
            select(Task).where(Task.project_id == UUID(pid), Task.title.contains("비공개 자문"))
        )
        assert private_task is not None
        assert not private_task.client_visible
        private_task.client_visible = True  # Previously persisted rows could have been marked public.
        task_id = str(private_task.id)
    assert task_id not in reviewer.get(f"{P}/projects/{pid}").text
    token = owner.post(f"{API}/projects/{pid}/share-link").json()["token"]
    assert task_id not in anon(client).get(pub(token)).text
    report = owner.post(
        f"{API}/projects/{pid}/ai/drafts/generate", json={"event_kind": "schedule_status_report"}
    )
    assert report.status_code == 201
    assert "비공개 자문" not in report.text


def test_terms_cannot_change_money_and_paid_proposer_cannot_self_accept(client):
    owner, _, customer, uid, _, pid = connected(client)
    base = f"{API}/projects/{pid}/engine"
    proposal = create_proposal(owner, base, amount_delta="1000").json()["change_proposals"][0]
    right = owner.post(
        f"{base}/obligations",
        json={
            "kind": "material",
            "title": "접근 권한",
            "create_entitlement_amount": "1000",
            "entitlement_kind": "deposit",
        },
    ).json()["entitlements"][0]
    incident = {"external_source_ref": "발주서", "entitlement_id": right["id"], "external_amount": "2000"}
    assert owner.post(f"{base}/external-conflicts", json=incident).status_code == 201
    grant_finance(uid, False)
    assert create_proposal(customer, base, amount_delta="100").status_code == 403
    assert decide(customer, base, proposal).status_code == 403
    assert customer.post(f"{base}/external-conflicts", json=incident).status_code == 403
    assert (
        customer.post(
            f"{base}/entitlements/{right['id']}/resolve-conflict", json={"resolution": "adopt_external"}
        ).status_code
        == 403
    )
    free = create_proposal(customer, base)
    assert free.status_code == 201, free.text
    rejected_self = decide(customer, base, free.json()["change_proposals"][0])
    assert rejected_self.status_code == 403
    assert rejected_self.json()["error"]["code"] == "self_approval"
    proposals = customer.get(base).json()["change_proposals"]
    assert [(row["amount_delta"], row["has_amount_change"]) for row in proposals] == [
        (None, False), (None, True)
    ]
    owner_free = create_proposal(owner, base).json()["change_proposals"][0]
    assert decide(customer, base, owner_free, decision="rejected").status_code == 200
    owner_free = create_proposal(owner, base).json()["change_proposals"][0]
    assert decide(customer, base, owner_free).status_code == 200
    paid_proposal = create_proposal(owner, base, amount_delta="1000").json()["change_proposals"][0]
    grant_finance(uid, True)
    response = create_proposal(customer, base, amount_delta="100")
    assert response.status_code == 201, response.text
    assert decide(customer, base, response.json()["change_proposals"][0]).status_code == 403
    assert decide(customer, base, paid_proposal).status_code == 200


def test_stale_proposal_cannot_use_current_scope_and_agreement_prevents_deletion(client):
    owner, _, customer, _, _, pid = connected(client)
    url = f"{API}/projects/{pid}"
    base = f"{url}/engine"
    first = create_proposal(owner, base).json()["change_proposals"][0]
    second = create_proposal(owner, base).json()["change_proposals"][0]
    applied = decide(customer, base, first)
    assert applied.status_code == 200, applied.text
    assert (
        decide(
            customer, base, second, base_scope_version_id=applied.json()["active_scope_version_id"]
        ).status_code
        == 409
    )
    r = owner.delete(url)
    assert r.status_code == 409 and r.json()["error"]["code"] == "project_has_acceptance"
    assert owner.get(base).json()["change_proposals"][0]["status"] == "proposed"


def test_handover_allows_standalone_and_validates_explicit_obligations(client):
    owner, _, customer, _, _, pid = _setup_vertical_project(client, job_type="dev")
    base = f"{API}/projects/{pid}/engine"
    deliverable = owner.post(f"{base}/obligations", json={"kind": "deliverable", "title": "납품"}).json()
    handover = owner.post(f"{base}/obligations", json={"kind": "handover", "title": "인수인계"}).json()
    did, hid = [o["id"] for o in handover["obligations"]]
    assert did == deliverable["obligations"][0]["id"]
    url = f"{P}/projects/{pid}/professional-records"
    payload = {
        "repo_access": "저장소 초대",
        "hosting_owner": "고객",
        "ops_docs": "운영 문서",
        "maintenance_start": "2026-12-10",
    }
    for standalone_payload in (payload, {**payload, "obligation_id": ""}):
        draft = owner.post(
            url, json={"kind": "handover", "title": "인수인계", "payload": standalone_payload}
        )
        assert draft.status_code == 201, draft.text
        submitted = change_record(owner, url, draft.json())
        assert submitted.status_code == 200, submitted.text
        assert change_record(customer, url, submitted.json(), "verify_fact").status_code == 200
        assert [o["status"] for o in owner.get(base).json()["obligations"]] == ["pending", "pending"]
    for obligation_id in (did, str(UUID(int=1))):
        body = {"kind": "handover", "title": "인수인계", "payload": dict(payload)}
        if obligation_id:
            body["payload"]["obligation_id"] = obligation_id
        draft = owner.post(url, json=body)
        if draft.status_code == 201:
            assert change_record(owner, url, draft.json()).status_code == 422
        else:
            assert draft.status_code == 422

    draft = owner.post(
        url,
        json={
            "kind": "handover",
            "title": "인수인계",
            "payload": {**payload, "obligation_id": hid},
        },
    )
    assert draft.status_code == 201, draft.text
    edited = owner.put(
        f"{url}/{draft.json()['id']}",
        json={
            "kind": "handover", "title": "인수인계 수정", "payload": payload,
            "expected_revision": draft.json()["revision"],
        },
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["payload"]["obligation_id"] == hid
    submitted = change_record(owner, url, edited.json())
    assert submitted.status_code == 200, submitted.text
    assert change_record(customer, url, submitted.json(), "verify_fact").status_code == 200
    obligations = owner.get(base).json()["obligations"]
    assert [(o["id"], o["status"]) for o in obligations] == [(did, "pending"), (hid, "approved")]


def test_professional_revision_updates_and_retracts_education_billing(client):
    owner, _, reviewer, uid, _, pid = _setup_vertical_project(client, job_type="education")
    url = f"{P}/projects/{pid}/professional-records"
    lesson = owner.post(
        url,
        json={
            "kind": "lesson",
            "title": "교육 회차",
            "payload": {
                "starts_at": "2026-12-10T13:00:00+09:00",
                "ends_at": "2026-12-10T14:00:00+09:00",
                "location": "회의실",
                "topic": "교육",
                "preparation": "노트",
            },
        },
    ).json()
    payload = {
        "lesson_id": lesson["id"],
        "actual_minutes": "90",
        "extra_minutes": "30",
        "extra_amount": "15000",
        "vat": "excluded",
        "reason": "금액 비공개",
    }
    body = {"kind": "delivery_log", "title": "교육 실시", "payload": payload}
    row = owner.post(url, json=body).json()
    grant_finance(uid, False)
    verify = change_record(reviewer, url, change_record(owner, url, row).json(), "verify_fact")
    assert verify.status_code == 200, verify.text
    assert verify.json()["payload"]["actual_minutes"] == "90"
    assert "15000" not in verify.text and "금액 비공개" not in verify.text
    base = f"{API}/projects/{pid}/engine"

    def change_amount(record, amount):
        corrected = owner.put(
            f"{url}/{record['id']}",
            json={
                **body,
                "expected_revision": record["revision"],
                "payload": {**payload, "extra_amount": amount},
            },
        )
        assert corrected.status_code == 200, corrected.text
        return corrected.json()

    right = owner.get(base).json()["entitlements"][0]
    revised = change_amount(verify.json(), "9000")
    right_after = owner.get(base).json()["entitlements"][0]
    assert right_after["id"] == right["id"] and right_after["amount"] == "9000"
    assert right_after["eligibility_status"] == "blocked"
    verified = change_record(reviewer, url, change_record(owner, url, revised).json(), "verify_fact")
    assert verified.status_code == 200, verified.text
    assert owner.get(base).json()["entitlements"][0]["remaining_amount"] == "9000"
    draft = owner.post(f"{base}/entitlements/{right['id']}/draft-invoice", json={})
    assert draft.status_code == 201, draft.text
    change_amount(verified.json(), "0")
    assert _issue_change_invoice(owner, draft.json()["id"], "old-record-draft").status_code == 409
    latest = owner.get(base).json()["entitlements"][0]
    assert latest["remaining_amount"] == "0"


@pytest.mark.parametrize("blocker", ["unbilled", "draft"])
def test_closure_blocks_billing_or_work_until_explicit_reopen(client, blocker):
    owner, _, _, _, _, pid = connected(client)
    url = f"{API}/projects/{pid}"
    base = f"{url}/engine"
    if blocker == "unbilled":
        right = owner.post(
            f"{base}/obligations",
            json={
                "kind": "material",
                "title": "자료",
                "create_entitlement_amount": "1000",
                "entitlement_kind": "deposit",
            },
        ).json()["entitlements"][0]
    else:
        draft = _change_invoice(owner, pid, {})
        assert draft.status_code == 201, draft.text
    assert owner.post(f"{base}/close-settlement", json={}).status_code == 409
    assert owner.patch(url, json={"status": "completed"}).status_code == 409
    assert owner.post(f"{base}/close-work", json={}).status_code == 200
    assert owner.post(f"{url}/tasks", json={"title": "새 작업"}).status_code == 409
    assert create_proposal(owner, base).status_code == 409
    assert owner.post(f"{base}/close-settlement", json={"reason": "disputed"}).status_code == 200
    assert _change_invoice(owner, pid, {}).status_code == 409
    if blocker == "unbilled":
        assert owner.post(f"{base}/entitlements/{right['id']}/draft-invoice", json={}).status_code == 409
    else:
        assert _issue_change_invoice(owner, draft.json()["id"], "closed-draft").status_code == 409
    assert owner.patch(url, json={"status": "active"}).status_code == 200
    assert owner.post(f"{url}/tasks", json={"title": "새 작업"}).status_code == 201


def test_draft_and_issue_enforce_the_same_task_amount_and_linked_extra_is_required(client):
    owner, _, _, _, _, pid = connected(client)
    base = f"{API}/projects/{pid}"
    task = owner.post(
        f"{base}/tasks", json={"title": "확정된 작업", "hours": "2", "hourly_rate": "1000"}
    ).json()
    draft = _change_invoice(owner, pid, {})
    assert draft.status_code == 201, draft.text
    owner.post(
        f"{base}/engine/obligations",
        json={
            "kind": "material",
            "title": "자료",
            "create_entitlement_amount": "10000",
            "entitlement_kind": "deposit",
        },
    )
    assert _issue_change_invoice(owner, draft.json()["id"], "unlinked-extra").status_code == 409
    due = (today() + timedelta(days=7)).isoformat()
    body = {
        "project_id": pid,
        "title": "시간 청구",
        "due_date": due,
        "items": [{"kind": "hourly", "description": "확정된 작업", "task_id": task["id"], "unit_price": "1"}],
    }
    hourly = owner.post(f"{API}/invoices", json=body)
    assert hourly.status_code == 201, hourly.text
    assert _issue_change_invoice(owner, hourly.json()["id"], "hourly-issued").status_code == 200
    assert owner.post(f"{API}/invoices", json=body).status_code == 409
    body["items"][0]["kind"] = "task"
    assert owner.post(f"{API}/invoices", json=body).status_code == 409


@pytest.mark.parametrize("edited", [False, True])
def test_hidden_dated_task_and_ai_draft_are_private(client, monkeypatch, edited):
    owner, _, customer, _, _, pid = connected(client)
    project_url = f"{P}/projects/{pid}"
    task = owner.post(
        f"{API}/projects/{pid}/tasks",
        json={
            "title": "내부 비용 자료",
            "due_date": today().isoformat(),
            "label": "고객 자료",
        },
    ).json()
    published = f"{project_url}/published-tasks"
    assert owner.put(published, json={"task_ids": [task["id"]]}).status_code == 200
    assert task["id"] in customer.get(project_url).text
    assert owner.put(published, json={"task_ids": []}).status_code == 200
    assert task["id"] not in customer.get(project_url).text
    assert customer.post(f"{project_url}/tasks/{task['id']}/complete").status_code == 404
    visible = owner.post(f"{API}/projects/{pid}/tasks", json={"title": "공개 작업"}).json()
    assert owner.put(published, json={"task_ids": [visible["id"]]}).status_code == 200
    ai = f"{API}/projects/{pid}/ai"
    drafts = f"{ai}/drafts"
    fallback = owner.post(f"{drafts}/generate", json={"event_kind": "schedule_status_report"})
    assert fallback.status_code == 201 and visible["title"] in fallback.text
    assert task["title"] not in fallback.text
    assert owner.put(f"{ai}/settings", json={"ai_external_enabled": True}).status_code == 200
    llm_body = "공개 작업을 진행하고 있습니다."
    prompts = []

    class ReportProvider:
        mode = "local"

        def generate_json(self, **kwargs):
            prompts.append(kwargs["user"])
            return LlmResult(
                {"summary": "진행 보고", "items": [
                    {"title": "상태 보고", "rationale": llm_body, "classification": "status_report"}
                ]},
                "test-model", 10, 10,
            )

    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _: ReportProvider())
    draft = owner.post(f"{drafts}/generate", json={"event_kind": "schedule_status_report"})
    assert draft.status_code == 201 and draft.json()["mode"] == "llm", draft.text
    assert len(prompts) == 1 and visible["title"] in prompts[0] and task["title"] not in prompts[0]
    assert customer.get(drafts).json()["drafts"] == []
    body = llm_body
    draft_url = f"{drafts}/{draft.json()['id']}"
    if edited:
        body = "다음 주에 공개 작업을 검토해 주세요.\n\n  - 진행 상황 공유"
        item = {**draft.json()["items"][0], "rationale": body}
        assert owner.patch(draft_url, json={"items": [item], "status": "edited"}).status_code == 200
    applied = owner.post(f"{draft_url}/apply", json={})
    assert applied.status_code == 200, applied.text
    posted = applied.json()["posted_message_ids"]
    assert len(posted) == 1
    conversation = customer.get(f"{P}/projects/{pid}/conversation").json()
    assert next(message["body"] for message in conversation["messages"] if message["id"] == posted[0]) == body


def test_legacy_progress_draft_requires_regeneration_before_posting(client):
    owner, _, customer, _, _, pid = connected(client)
    task = owner.post(f"{API}/projects/{pid}/tasks", json={"title": "공개 작업"}).json()
    project = f"{P}/projects/{pid}"
    assert owner.put(f"{project}/published-tasks", json={"task_ids": [task["id"]]}).status_code == 200
    drafts = f"{API}/projects/{pid}/ai/drafts"
    generated = owner.post(f"{drafts}/generate", json={"event_kind": "schedule_status_report"}).json()
    with get_sessionmaker().begin() as db:
        draft = db.get_one(AiDraft, UUID(generated["id"]))
        draft.citations = []
        draft.items = [{**draft.items[0], "rationale": "비공개 작업 제목"}]
    applied = owner.post(f"{drafts}/{generated['id']}/apply", json={})
    assert applied.status_code == 409 and applied.json()["error"]["code"] == "ai_draft_stale"
    assert customer.get(f"{project}/conversation").json()["messages"] == []


def test_progress_draft_cannot_post_a_task_hidden_after_generation(client):
    owner, _, customer, _, _, pid = connected(client)
    task = owner.post(f"{API}/projects/{pid}/tasks", json={"title": "공유하던 작업"}).json()
    project = f"{P}/projects/{pid}"
    drafts = f"{API}/projects/{pid}/ai/drafts"
    generated = owner.post(f"{drafts}/generate", json={"event_kind": "schedule_status_report"})
    assert generated.status_code == 201 and task["title"] in generated.text
    assert owner.put(f"{project}/published-tasks", json={"task_ids": []}).status_code == 200
    applied = owner.post(f"{drafts}/{generated.json()['id']}/apply", json={})
    assert applied.status_code == 409 and applied.json()["error"]["code"] == "ai_draft_stale"
    assert customer.get(f"{project}/conversation").json()["messages"] == []


def test_duplicate_sources_and_invalid_won_amounts(client):
    owner, _, _, _, _, pid = _setup_vertical_project(client, job_type="photography")
    url = f"{API}/projects/{pid}"
    base = f"{url}/engine"
    with get_sessionmaker().begin() as db:
        revision = RevisionRequest(project_id=UUID(pid), seq=1, body="추가 수정", requester_name="고객")
        selection = PhotoSelection(project_id=UUID(pid), requester_name="고객", numbers=[1, 2])
        db.add_all([revision, selection])
        db.flush()
        rid, sid = revision.id, selection.id
    change = f"{base}/revisions/{rid}/propose-change"
    assert owner.post(change, json={"title": "수정"}).status_code == 201
    assert owner.post(change, json={"title": "수정"}).status_code == 409
    assert (
        owner.post(
            f"{url}/extra-quotes",
            json={
                "title": "기존 수정 견적",
                "revision_request_id": str(rid),
                "amount": "1000",
            },
        ).status_code
        == 409
    )
    photo = f"{base}/photo-selections/{sid}/propose-overage"
    for unit in ("0", "-5", "NaN", "1.5"):
        assert owner.post(photo, json={"unit_price": unit}).status_code == 422
    assert owner.post(photo, json={"unit_price": "5000"}).status_code == 201
    assert owner.post(photo, json={"unit_price": "5000"}).status_code == 409
    assert create_proposal(owner, base, amount_delta="-3000001").status_code == 422


def test_professional_approval_rechecks_access_after_waiting_for_project_lock(client):
    owner, _, reviewer, uid, _, pid = _setup_vertical_project(client, job_type="consulting")
    url = f"{P}/projects/{pid}/professional-records"
    row = change_record(owner, url, advisory(owner, url)).json()
    waiting = Event()

    def on_sql(_conn, _cursor, sql, _params, _context, _many):
        if "FOR UPDATE" in sql and "FROM projects" in sql:
            waiting.set()

    def approve():
        with TestClient(client.app, cookies=reviewer.cookies) as other:
            return change_record(other, url, row, "accept")

    engine = get_engine()
    with ThreadPoolExecutor(max_workers=1) as pool:
        with get_sessionmaker().begin() as db:
            db.scalar(select(Project.id).where(Project.id == UUID(pid)).with_for_update())
            event.listen(engine, "before_cursor_execute", on_sql)
            try:
                future = pool.submit(approve)
                assert waiting.wait(10)
                db.execute(delete(ClientProjectMember).where(ClientProjectMember.user_id == UUID(uid)))
            finally:
                event.remove(engine, "before_cursor_execute", on_sql)
        assert future.result(10).status_code == 404
    with get_sessionmaker()() as db:
        assert db.get(ProfessionalRecord, UUID(row["id"])).state == "submitted"


def test_conversation_upload_cleans_storage_when_access_is_revoked(client, tmp_path):
    _, _, customer, uid, _, pid = connected(client)

    class RevokingStorage(LocalFileStorage):
        def put(self, owner_id, stream, max_bytes):
            stored = super().put(owner_id, stream, max_bytes)
            with get_sessionmaker().begin() as db:
                db.execute(delete(ClientProjectMember).where(ClientProjectMember.user_id == UUID(uid)))
            return stored

    client.app.dependency_overrides[get_storage] = lambda: RevokingStorage(str(tmp_path))
    try:
        response = customer.post(
            f"{P}/projects/{pid}/materials", files={"file": ("notes.txt", b"client notes", "text/plain")}
        )
    finally:
        client.app.dependency_overrides.pop(get_storage)
    assert response.status_code == 404, response.text
    assert not any(path.is_file() for path in tmp_path.rglob("*"))
    with get_sessionmaker()() as db:
        for model in (StoredFile, Attachment, ProjectMessage):
            assert db.scalar(select(func.count()).select_from(model)) == 0


def test_chat_and_draft_share_budget_even_when_provider_output_is_invalid(client, monkeypatch):
    register(client)
    pid = client.post(
        f"{API}/projects", json={"name": "상태", "new_client_name": "고객", "use_template": False}
    ).json()["id"]
    base = f"{API}/projects/{pid}/ai"
    assert (
        client.put(f"{base}/settings", json={"ai_external_enabled": True, "ai_call_budget": 1}).status_code
        == 200
    )
    client.post(f"{API}/projects/{pid}/tasks", json={"title": "예정 작업"})
    calls = []

    class InvalidProvider:
        mode = "local"

        def generate_json(self, **kwargs):
            calls.append(kwargs)
            raise LlmOutputError("invalid_json", "invalid JSON")

    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _: InvalidProvider())
    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _: InvalidProvider())
    chat = {"message": "진행 현황을 알려 줘", "project_id": pid}
    barrier = Barrier(2)

    def ask():
        with TestClient(client.app, cookies=client.cookies) as other:
            barrier.wait(10)
            return other.post(f"{API}/ai/chat", json=chat)

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = [pool.submit(ask) for _ in range(2)]
        for outcome in outcomes:
            response = outcome.result(10)
            assert response.status_code == 200, response.text
            assert response.json()["mode"] == "rule_fallback"
    assert client.get(f"{base}/drafts").json()["ai_calls_used"] == 1
    assert (
        client.post(f"{base}/drafts/generate", json={"event_kind": "schedule_status_report"}).status_code
        == 201
    )
    assert client.post(f"{API}/ai/chat", json=chat).json()["mode"] == "rule_fallback"
    assert len(calls) == 1
