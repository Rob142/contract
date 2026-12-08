"""Regression coverage through the auth, collaboration and AI API entry points."""

import json
import socket
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime
from decimal import Decimal
from threading import Event
from uuid import UUID, uuid4

import pytest
from sqlalchemy import func, select

from app.analysis.llm import LiteLlmProvider, LlmUnavailableError
from app.api.routes import auth
from app.core.config import get_settings
from app.db.models import (
    ClientProjectLink,
    ClientProjectMember,
    EmailVerificationChallenge,
    Invoice,
    PersonalCalendarEvent,
    Project,
    User,
)
from app.db.session import get_sessionmaker
from app.services import ai_assist, ai_chat
from app.services.ai_credits import refund_credits
from tests.conftest import register
from tests.test_ai_credits_and_chat import (
    _enable_project_ai,
    _FakeBriefProvider,
    _FakeChatProvider,
    _register_and_project,
)
from tests.test_client_service import P, actor, connected, project, team
from tests.test_d0_quote_preparation import _setup_null_job_quote
from tests.test_sharing import anon

API = "/api/v1"


@pytest.mark.parametrize("enabled", [False, True])
def test_extract_brief_respects_project_consent_and_budget(client, monkeypatch, enabled):
    _, pid = _register_and_project(client, "brief-boundary@example.com", "테스트")
    base = f"{API}/projects/{pid}/ai"
    assert client.put(
        f"{base}/settings", json={"ai_external_enabled": enabled, "ai_call_budget": int(not enabled)}
    ).is_success
    calls = []

    class Provider(_FakeBriefProvider):
        def generate_json(self, **kwargs):
            calls.append(kwargs["user"])
            return super().generate_json(**kwargs)

    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _: Provider())
    response = client.post(f"{base}/extract-brief", data={"source_text": "메인 시안 제작"})
    assert response.status_code == 201
    assert response.json()["mode"] == "rule_fallback"
    assert calls == []


def test_chat_sends_only_consented_project_context(client, monkeypatch):
    uid, private_pid = _register_and_project(client, "chat-boundary@example.com", "테스트")
    with get_sessionmaker().begin() as db:
        private = db.get(Project, UUID(private_pid))
        private.name = "비공개 프로젝트 제목"
        db.add(Invoice(
            owner_id=UUID(uid), project_id=private.id,
            title="비공개 미수금", status="issued", invoice_no="PRIVATE-01",
            issue_date=date(2025, 1, 1), due_date=date(2025, 2, 1),
            issued_at=datetime(2025, 1, 1, tzinfo=UTC), snapshot={"issuer": {"name": "테스트"}},
            subtotal=Decimal("7654321"), tax_amount=Decimal(0), total=Decimal("7654321"),
        ))
    assert client.post(
        f"{API}/projects/{private_pid}/tasks",
        json={"title": "비공개 작업 일정", "due_date": "2099-01-01"},
    ).status_code == 201
    calls = []

    class Provider(_FakeChatProvider):
        def generate_json(self, **kwargs):
            calls.append(json.loads(kwargs["user"]))
            return super().generate_json(**kwargs)

    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _: Provider(reply="확인했어요."))
    selected = client.post(f"{API}/ai/chat", json={"message": "프로젝트 알려줘", "project_id": private_pid})
    assert selected.status_code == 200
    assert selected.json()["mode"] == "rule_fallback"
    integrated = client.post(f"{API}/ai/chat", json={"message": "미수금 알려줘"})
    assert integrated.status_code == 200 and integrated.json()["mode"] == "rule_fallback"
    assert "7,654,321원" in integrated.json()["reply"]
    assert calls == []
    public_pid = project(client)
    _enable_project_ai(client, public_pid)
    for project_id in (None, public_pid):
        response = client.post(f"{API}/ai/chat", json={
            "message": "프로젝트 알려줘", "project_id": project_id,
            "history": [{"role": "assistant", "content": "비공개 프로젝트 제목"}],
        })
        assert response.status_code == 200
        prompt = calls[-1]
        assert "비공개" not in json.dumps(prompt, ensure_ascii=False)
        assert private_pid not in json.dumps(prompt)
        assert prompt["context"]["unpaid_invoices"]["total_amount"] == 0
        assert prompt["context"]["unpaid_invoices"]["count"] == 0
        assert [p["id"] for p in prompt["context"]["active_projects"]] == [public_pid]


@pytest.mark.parametrize(("action_type", "message", "target"), [
    ("create_calendar_event", "내일 일정 알려 줘", None),
    ("create_calendar_event", "내일 시안 제출 일정 추가하는 방법이 뭐야?", None),
    ("create_calendar_event", "달력에 내일 시안 제출 일정을 어떻게 추가해 줘?", None),
    ("create_task", "다음 할 일 보여 줘", None),
    ("create_task", "칸반에 시안 작업 추가 방법을 알려 줘", None),
    ("create_task", "상세 시안 작업 추가해 줘", "invalid"),
    ("create_task", "상세 시안 작업 추가해 줘", "00000000-0000-0000-0000-000000000001"),
])
def test_chat_skips_unrequested_actions_and_invalid_targets(
    client, monkeypatch, action_type, message, target
):
    uid, pid = _register_and_project(client, "action-boundary@example.com", "테스트")
    with get_sessionmaker().begin() as db:
        db.get(Project, UUID(pid)).ai_external_enabled = True
    provider = _FakeChatProvider(reply="요청하신 내용을 반영했어요.", action={
        "type": action_type, "title": "시안 제출", "date": "2099-01-01", "project_id": target,
    })
    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _: provider)
    response = client.post(f"{API}/ai/chat", json={"message": message, "project_id": pid})
    assert response.status_code == 200
    assert response.json()["executed_actions"] == []
    assert "아직 저장되지 않았어요" in response.json()["reply"]
    with get_sessionmaker()() as db:
        assert db.scalar(
            select(PersonalCalendarEvent).where(PersonalCalendarEvent.owner_id == UUID(uid))
        ) is None
    assert client.get(f"{API}/projects/{pid}/tasks").json() == []


@pytest.mark.parametrize(("message", "action_type", "title", "expected_time"), [
    ("달력에 내일 오후 3시 미팅 추가해 줘", "create_calendar_event", "미팅", "15:00"),
    ("캘린더에도 내일 미팅 새로 등록해 줘", "create_calendar_event", "미팅", None),
    ("내일 미팅 일정 좀 추가해 줘", "create_calendar_event", "미팅", None),
    ("작업 보드에 상세 시안 추가해 줘", "create_task", "상세 시안", None),
    ("칸반에 상세 시안 하나 추가해 줘", "create_task", "상세 시안", None),
    ("칸반 보드에 상세 시안 좀 추가해 줘", "create_task", "상세 시안", None),
    ("상세 시안 작업 하나 만들어 줘", "create_task", "상세 시안", None),
])
def test_chat_saves_natural_write_requests(client, monkeypatch, message, action_type, title, expected_time):
    uid, pid = _register_and_project(client, "natural-write@example.com", "테스트")
    _enable_project_ai(client, pid)
    monkeypatch.setattr(ai_chat, "today_kst", lambda: date(2026, 12, 7))
    provider = _FakeChatProvider(reply="저장했어요.", action={
        "type": action_type, "title": title, "date": "2026-12-08",
    })
    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _: provider)

    response = client.post(f"{API}/ai/chat", json={"message": message, "project_id": pid})

    assert response.status_code == 200
    (action,) = response.json()["executed_actions"]
    assert (action["type"], action["title"], action["date"]) == (action_type, title, "2026-12-08")
    assert action["created"] is True
    if action_type == "create_task":
        (task,) = client.get(f"{API}/projects/{pid}/tasks").json()
        assert (task["id"], task["title"], task["due_date"]) == (action["id"], title, "2026-12-08")
    else:
        assert action["time"] == expected_time
        with get_sessionmaker()() as db:
            event = db.get(PersonalCalendarEvent, UUID(action["id"]))
            assert (event.owner_id, event.title, event.scheduled_on) == (UUID(uid), title, date(2026, 12, 8))
            assert (event.scheduled_time.isoformat(timespec="minutes") if event.scheduled_time else None) == (
                expected_time
            )


@pytest.mark.parametrize(("action_type", "reply"), [
    ("create_calendar_event", "요청하신 내용을 반영했어요."),
    ("none", "미팅을 등록했어요."),
])
def test_chat_replaces_unexecuted_calendar_confirmation(client, monkeypatch, action_type, reply):
    uid = register(client)["id"]
    provider = _FakeChatProvider(reply=reply, action={"type": action_type, "title": "미팅", "date": ""})
    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _: provider)

    response = client.post(f"{API}/ai/chat", json={"message": "미팅 일정 추가해 줘"})

    assert response.status_code == 200
    assert response.json()["executed_actions"] == []
    assert "아직 저장되지 않았어요" in response.json()["reply"]
    with get_sessionmaker()() as db:
        assert db.scalar(
            select(PersonalCalendarEvent).where(PersonalCalendarEvent.owner_id == UUID(uid))
        ) is None


def test_chat_saves_explicit_schedule_year(client, monkeypatch):
    uid = register(client)["id"]
    monkeypatch.setattr(ai_chat, "today_kst", lambda: date(2026, 12, 7))
    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _: None)

    response = client.post(f"{API}/ai/chat", json={"message": "2027년 12월 10일 세미나 일정 추가해 줘"})

    assert response.status_code == 200
    (action,) = response.json()["executed_actions"]
    assert action["type"] == "create_calendar_event"
    assert (action["title"], action["date"]) == ("세미나", "2027-12-10")
    with get_sessionmaker()() as db:
        event = db.get(PersonalCalendarEvent, UUID(action["id"]))
        assert (event.owner_id, event.title, event.scheduled_on) == (UUID(uid), "세미나", date(2027, 12, 10))


@pytest.mark.parametrize("headers", [
    {"Origin": "https://testserver"},
    {"Origin": "null"},
    {"Origin": "http://localhost:5173", "Sec-Fetch-Site": "cross-site"},
    {"Sec-Fetch-Site": "same-site"},
])
def test_csrf_rejects_untrusted_browser_write(client, headers):
    register(client)
    response = client.patch(f"{API}/users/me", json={"name": "변경"}, headers=headers)
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "csrf_rejected"


@pytest.mark.parametrize("headers", [
    {"Origin": "http://127.0.0.1:5173", "Sec-Fetch-Site": "same-origin"},
    {"Origin": "https://testserver", "X-Forwarded-Proto": "https"},
    {"Referer": "http://testserver/settings", "Sec-Fetch-Site": "same-origin"},
    {},
])
def test_csrf_accepts_trusted_browser_and_http_clients(client, headers):
    register(client)
    assert client.patch(f"{API}/users/me", json={"name": "변경"}, headers=headers).status_code == 200


def test_shared_environment_blocks_unapproved_local_llm_urls(client, monkeypatch):
    register(client)
    settings = get_settings()
    old_provider = LiteLlmProvider("ollama_chat/example", None, "http://127.0.0.1:8000", mode="local")
    monkeypatch.setattr(settings, "environment", "production")
    monkeypatch.setattr(settings, "local_llm_api_base", "http://127.0.0.1:11434/v1")
    monkeypatch.setattr(settings, "allowed_llm_hosts", [])

    def missing_dns(*_args, **_kwargs):
        raise socket.gaierror(socket.EAI_NONAME, "test DNS miss")

    monkeypatch.setattr(socket, "getaddrinfo", missing_dns)
    for url in ("http://127.0.0.1:8000", "http://unresolved.example:11434"):
        response = client.patch(f"{API}/users/me", json={"local_llm_api_base": url})
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "invalid_api_base"
    assert client.patch(
        f"{API}/users/me", json={"local_llm_api_base": "http://127.0.0.1:11434/v1"}
    ).is_success
    with pytest.raises(LlmUnavailableError) as rejected:
        old_provider.generate_json("test", "test", {}, 1)
    assert rejected.value.code == "invalid_api_base"
    with pytest.raises(LlmUnavailableError):
        LiteLlmProvider("ollama_chat/example", mode="local")
    assert client.patch(
        f"{API}/users/me", json={"commercial_llm_api_base": "https://unresolved.example/v1"}
    ).status_code == 422
    monkeypatch.setattr(settings, "allowed_llm_hosts", ["inference.example"])
    assert client.patch(
        f"{API}/users/me", json={"local_llm_api_base": "http://inference.example:11434"}
    ).is_success


@pytest.mark.parametrize("limit", ["balance", "budget"])
def test_overlapping_drafts_reserve_before_provider_call(client, monkeypatch, limit):
    uid, pid = _register_and_project(client, "draft-race@example.com", "테스트")
    base = f"{API}/projects/{pid}/ai"
    assert client.put(f"{base}/settings", json={"ai_external_enabled": True, "ai_call_budget": 1}).is_success
    with get_sessionmaker().begin() as db:
        db.get(User, UUID(uid)).ai_credits_balance = 2 if limit == "balance" else 4
    competing_base = base
    if limit == "balance":
        second_pid = project(client)
        _enable_project_ai(client, second_pid)
        competing_base = f"{API}/projects/{second_pid}/ai"
    competing = anon(client)
    competing.cookies.update(client.cookies)
    observed = []
    competing_responses = []

    class Provider(_FakeBriefProvider):
        def generate_json(self, **kwargs):
            with get_sessionmaker().begin() as db:
                user = db.scalar(select(User).where(User.id == UUID(uid)).with_for_update(nowait=True))
                first = db.scalar(select(Project).where(Project.id == UUID(pid)).with_for_update(nowait=True))
                observed.append((user.ai_credits_balance, first.ai_calls_used))
            if len(observed) == 1:
                competing_responses.append(competing.post(
                    f"{competing_base}/extract-brief", data={"source_text": "서브 시안 제작"},
                ))
            return super().generate_json(**kwargs)

    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _: Provider())
    first = client.post(f"{base}/extract-brief", data={"source_text": "메인 시안 제작"})
    assert first.status_code == 201 and first.json()["mode"] == "llm"
    assert observed == [(0 if limit == "balance" else 2, 1)]
    (second,) = competing_responses
    assert second.status_code == 201 and second.json()["mode"] == "rule_fallback"
    assert client.get(f"{API}/ai/credits").json()["balance"] == observed[0][0]


def test_failed_draft_refunds_credit_and_slot_once(client, monkeypatch):
    uid, pid = _register_and_project(client, "draft-refund@example.com", "테스트")
    _enable_project_ai(client, pid)
    base = f"{API}/projects/{pid}/ai"

    class FailingProvider(_FakeBriefProvider):
        def generate_json(self, **_kwargs):
            raise LlmUnavailableError("llm_unavailable", "provider unavailable")

    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _: FailingProvider())
    response = client.post(f"{base}/extract-brief", data={"source_text": "메인 시안 제작"})
    assert response.status_code == 201 and response.json()["mode"] == "rule_fallback"
    credits = client.get(f"{API}/ai/credits").json()
    assert credits["balance"] == 30
    assert sorted((entry["action_kind"], entry["delta"]) for entry in credits["ledger"]) == [
        ("extract_brief", -2), ("refund", 2), ("signup_bonus", 30),
    ]
    (reservation,) = [entry for entry in credits["ledger"] if entry["action_kind"] == "extract_brief"]
    with get_sessionmaker().begin() as db:
        refund_credits(db, UUID(uid), UUID(reservation["id"]), action_kind="extract_brief")
    assert client.get(f"{API}/ai/credits").json()["balance"] == 30
    assert client.get(f"{base}/drafts").json()["ai_calls_used"] == 0


@pytest.mark.parametrize(("environment", "grant_flag"), [("test", True), ("production", False)])
def test_unverified_users_cannot_use_paid_drafts_or_chat(client, monkeypatch, environment, grant_flag):
    uid, pid = _register_and_project(client, "ai-email@example.com", "테스트")
    _enable_project_ai(client, pid)
    settings = get_settings()
    monkeypatch.setattr(settings, "environment", environment)
    monkeypatch.setattr(settings, "require_email_verification_for_new_grants", grant_flag)
    calls = []

    class Brief(_FakeBriefProvider):
        def generate_json(self, **kwargs):
            calls.append("draft")
            return super().generate_json(**kwargs)

    class Chat(_FakeChatProvider):
        def generate_json(self, **kwargs):
            calls.append("chat")
            return super().generate_json(**kwargs)

    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _: Brief())
    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _: Chat(reply="확인했어요."))

    def request_both(expected_mode):
        draft = client.post(f"{API}/projects/{pid}/ai/extract-brief", data={"source_text": "메인 시안 제작"})
        chat = client.post(f"{API}/ai/chat", json={"message": "프로젝트 상태 알려 줘", "project_id": pid})
        assert draft.status_code == 201 and draft.json()["mode"] == expected_mode
        assert chat.status_code == 200 and chat.json()["mode"] == expected_mode

    request_both("rule_fallback")
    assert calls == []
    assert client.get(f"{API}/ai/credits").json()["balance"] == 30
    with get_sessionmaker().begin() as db:
        user = db.get(User, UUID(uid))
        user.email_verified_at = datetime.now(UTC)
        user.verified_email = user.email
    request_both("llm")
    assert calls == ["draft", "chat"]
    assert client.get(f"{API}/ai/credits").json()["balance"] == 27


def test_registration_limits_ip_and_hashes_duplicate_password(client, monkeypatch):
    limiter = auth.get_registration_limiter()
    monkeypatch.setattr(limiter, "max_attempts", 2)
    real_hash = auth.hash_password
    hashed = []

    def hash_password(password):
        hashed.append(password)
        return real_hash(password)

    monkeypatch.setattr(auth, "hash_password", hash_password)
    body = {"name": "테스트", "email": "register-limit@example.com", "password": "Password123!",
            "job_type": "design", "agree_terms": True}
    r = client.post(f"{API}/auth/register", json=body)
    assert r.status_code == 201
    assert client.get(f"{API}/users/me").json()["id"] == r.json()["id"]
    duplicate = client.post(f"{API}/auth/register", json={**body, "password": "Different123!"})
    assert duplicate.status_code == 409 and duplicate.json()["error"]["code"] == "email_taken"
    blocked = client.post(f"{API}/auth/register", json={**body, "email": "other@example.com"})
    assert blocked.status_code == 429
    assert hashed == ["Password123!", "Different123!"]
    limiter.reset()
    assert client.post(f"{API}/auth/register", json={**body, "email": "other@example.com"}).status_code == 201


def test_login_reserves_slots_before_password_check_across_emails(client, monkeypatch):
    register(client)
    settings = get_settings()
    monkeypatch.setattr(settings, "login_ip_max_attempts", 2)
    monkeypatch.setattr(auth.get_login_limiter(), "max_attempts", 1)
    entered = Event()
    release = Event()
    verify = auth.verify_password

    def verify_password(password_hash, password):
        if password == "first-bad":
            entered.set()
            assert release.wait(10)
        return verify(password_hash, password)

    monkeypatch.setattr(auth, "verify_password", verify_password)
    email = "jiyoon@example.com"

    def login(http_client, address, password):
        return http_client.post(f"{API}/auth/login", json={"email": address, "password": password})

    with ThreadPoolExecutor(max_workers=1) as executor:
        inflight = executor.submit(login, anon(client), email, "first-bad")
        try:
            assert entered.wait(10)
            assert login(client, email, "second-bad").status_code == 429
            assert login(client, "second@example.com", "second-bad").status_code == 401
            assert login(client, "third@example.com", "third-bad").status_code == 429
        finally:
            release.set()
        assert inflight.result(timeout=10).status_code == 401
    auth.get_login_limiter().reset()
    assert login(client, email, "password123").status_code == 200
    assert login(client, email, "bad-password").status_code == 401
    assert login(client, "other@example.com", "bad-password").status_code == 401


def test_chat_limits_by_user_and_ip(client, monkeypatch):
    register(client)
    other, _ = actor(client, "other@example.com")
    settings = get_settings()
    monkeypatch.setattr(settings, "ai_chat_user_max_attempts", 1)
    monkeypatch.setattr(settings, "ai_chat_ip_max_attempts", 2)

    def chat(http_client):
        return http_client.post(f"{API}/ai/chat", json={"message": "일정 알려 줘"})

    assert chat(client).status_code == 200
    assert chat(client).status_code == 429
    assert chat(other).status_code == 200  # A user-limited request did not use the IP slot.
    third, _ = actor(client, "third@example.com")
    assert chat(third).status_code == 429


def test_email_verification_smtp_success_failure_and_unavailable(client, monkeypatch):
    uid = register(client)["id"]
    settings = get_settings()
    monkeypatch.setattr(settings, "environment", "production")
    monkeypatch.setattr(settings, "smtp_host", None)
    url = f"{API}/auth/email-verification/requests"
    assert client.post(url).status_code == 503
    monkeypatch.setattr(settings, "smtp_host", "smtp.example.com")
    monkeypatch.setattr(settings, "smtp_from_email", "verify@example.com")
    monkeypatch.setattr(settings, "app_base_url", "https://app.example.com")
    sent = []

    class SMTP:
        def __init__(self, host, port, timeout):
            assert host == "smtp.example.com"

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            pass

        def starttls(self):
            pass

        def send_message(self, message):
            sent.append(message)

    def fail(*_args, **_kwargs):
        raise OSError("test SMTP failure")

    monkeypatch.setattr(auth.smtplib, "SMTP", fail)
    failed = client.post(url)
    assert failed.status_code == 503
    assert failed.json()["error"]["code"] == "email_delivery_unavailable"
    with get_sessionmaker()() as db:
        assert db.scalar(select(func.count()).select_from(EmailVerificationChallenge)) == 0

    monkeypatch.setattr(settings, "smtp_username", None)
    monkeypatch.setattr(settings, "smtp_password", None)
    monkeypatch.setattr(auth.smtplib, "SMTP", SMTP)
    response = client.post(url)
    assert response.status_code == 201 and response.json()["delivery_channel"] == "smtp"
    assert "verification_token" not in response.json()
    (message,) = sent
    assert message["To"] == "jiyoon@example.com"
    email_token = message.get_content().split("https://app.example.com/verify-email?token=")[1].strip()
    confirmed = client.post(f"{API}/auth/email-verification/confirm", json={"token": email_token})
    assert confirmed.status_code == 200 and confirmed.json()["email_verified"]
    with get_sessionmaker()() as db:
        assert db.get(User, UUID(uid)).email_verified


def test_unverified_quote_acceptance_creates_no_project_link_or_grant(client, monkeypatch):
    provider, _, buyer, buyer_id, _, inquiry_id, quote_id = _setup_null_job_quote(client)
    assert provider.patch(f"{API}/users/me", json={"job_type": "design"}).is_success
    monkeypatch.setattr(get_settings(), "require_email_verification_for_new_grants", True)
    url = f"{P}/quotes/{quote_id}/accept"
    denied = buyer.post(url)
    assert denied.status_code == 403 and denied.json()["error"]["code"] == "email_verification_required"

    with get_sessionmaker().begin() as db:
        for model, count in [(Project, 1), (ClientProjectLink, 0), (ClientProjectMember, 0)]:
            assert db.scalar(select(func.count()).select_from(model)) == count
        user = db.get(User, UUID(buyer_id))
        user.email_verified_at = datetime.now(UTC)
        user.verified_email = user.email
    inquiry = buyer.get(f"{P}/inquiries/{inquiry_id}").json()
    assert inquiry["project_id"] is None and inquiry["quotes"][0]["accepted_at"] is None
    assert buyer.post(url).json()["status"] == "contracted"


def test_project_access_failures_are_indistinguishable(client):
    owner, _, manager, _, workspace_id, connected_pid = connected(client)
    unlinked_pid = project(owner)
    outsider, _ = actor(client, "outsider@example.com")
    member, _ = actor(client, "member@example.com")
    team(manager, workspace_id, member, "member@example.com")
    checks = [
        (outsider, str(uuid4())),
        (outsider, unlinked_pid),
        (outsider, connected_pid),
        (member, connected_pid),
    ]
    for requester, pid in checks:
        response = requester.get(f"{P}/projects/{pid}")
        assert response.status_code == 404
        error = response.json()["error"]
        assert (error["code"], error["message"]) == ("project_not_found", "project not found")


def test_model_calendar_action_reports_reuse(client, monkeypatch):
    register(client)
    provider = _FakeChatProvider(reply="저장했어요.", action={
        "type": "create_calendar_event", "title": "후속 미팅", "date": "2099-01-01", "memo": "오후 3시",
    })
    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _: provider)
    body = {"message": "회의 후속 일정 등록해 줘"}
    first = client.post(f"{API}/ai/chat", json=body)
    second = client.post(f"{API}/ai/chat", json=body)
    assert first.status_code == second.status_code == 200
    (new,) = first.json()["executed_actions"]
    (reused,) = second.json()["executed_actions"]
    assert new["created"] is True and reused["created"] is False and reused["id"] == new["id"]
    assert "이미 등록" in second.json()["reply"]
    with get_sessionmaker()() as db:
        assert db.scalar(select(func.count()).select_from(PersonalCalendarEvent)) == 1


def test_missing_task_target_is_not_replaced_with_an_active_project(client, monkeypatch):
    _, pid = _register_and_project(client, "no-task-target@example.com", "테스트")
    _enable_project_ai(client, pid)
    other_pid = project(client)
    _enable_project_ai(client, other_pid)
    provider = _FakeChatProvider(reply="작업을 저장했어요.", action={
        "type": "create_task", "title": "회의 준비", "project_id": "",
    })
    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _: provider)
    body = {"message": "회의 준비 작업 추가해 줘"}
    no_target = client.post(f"{API}/ai/chat", json=body)
    assert no_target.status_code == 200
    assert no_target.json()["executed_actions"] == []
    assert "저장되지 않았어요" in no_target.json()["reply"]
    invalid_selected = client.post(f"{API}/ai/chat", json={**body, "project_id": str(uuid4())})
    assert invalid_selected.status_code == 404
    for project_id in (pid, other_pid):
        assert client.get(f"{API}/projects/{project_id}/tasks").json() == []

    with get_sessionmaker().begin() as db:
        db.get(Project, UUID(pid)).status = "completed"
    explicitly_selected = client.post(f"{API}/ai/chat", json={**body, "project_id": pid})
    assert explicitly_selected.status_code == 200
    (action,) = explicitly_selected.json()["executed_actions"]
    assert action["project_id"] == pid and action["created"] is True
    assert client.get(f"{API}/projects/{other_pid}/tasks").json() == []
