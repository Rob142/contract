"""Tests for service-managed AI credits (default 30), usage ledger, and DB-grounded AI Manager chat."""

from __future__ import annotations

import json
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import select

from app.analysis.llm import LlmResult
from app.db.models import Invoice, PersonalCalendarEvent, Project, RevisionRequest, Task, User
from app.db.session import get_sessionmaker
from app.services import ai_assist, ai_chat
from tests.test_analysis import SAMPLE, confirmed_korean_contract


class _FakeChatProvider:
    mode = "commercial"
    model = "gemini-2.5-flash"

    def __init__(
        self,
        reply: str,
        links: list[dict[str, str]] | None = None,
        action: dict[str, Any] | None = None,
    ) -> None:
        self._reply = reply
        self._links = links or []
        self._action = action or {"type": "none", "title": "", "date": "", "memo": "", "project_id": ""}

    def generate_json(
        self,
        *,
        system: str,
        user: str,
        schema: dict[str, Any],
        max_output_tokens: int = 700,
    ) -> LlmResult:
        return LlmResult(
            data={"reply": self._reply, "links": self._links, "action": self._action},
            model_id=self.model,
            input_tokens=120,
            output_tokens=60,
        )


class _FakeBriefProvider:
    mode = "commercial"
    model = "gemini-2.5-flash"

    def generate_json(
        self,
        *,
        system: str,
        user: str,
        schema: dict[str, Any],
        max_output_tokens: int = 1600,
    ) -> LlmResult:
        return LlmResult(
            data={
                "summary": "핵심 작업 1건을 추렸습니다.",
                "items": [
                    {
                        "title": "메인 시안 제작",
                        "classification": "action_task",
                        "rationale": "요구서 1행",
                        "deadline": "2027-03-15",
                        "source_id": "brief:1",
                    }
                ],
            },
            model_id=self.model,
            input_tokens=200,
            output_tokens=90,
        )


def _register_and_project(client, email: str, name: str) -> tuple[str, str]:
    r = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "Password123!",
            "name": name,
            "job_type": "design",
            "agree_terms": True,
        },
    )
    assert r.status_code == 201, r.text
    uid = r.json()["id"]
    cr = client.post("/api/v1/clients", json={"name": "테스트 클라이언트"})
    assert cr.status_code == 201, cr.text
    cid = cr.json()["id"]
    pr = client.post(
        "/api/v1/projects",
        json={
            "client_id": cid,
            "name": "브랜드 리뉴얼",
            "contract_amount": "2000000",
            "included_revisions": 2,
        },
    )
    assert pr.status_code == 201, pr.text
    return uid, pr.json()["id"]


def _enable_project_ai(client, pid: str) -> None:
    response = client.put(f"/api/v1/projects/{pid}/ai/settings", json={"ai_external_enabled": True})
    assert response.status_code == 200, response.text


def test_ai_chat_finds_uploaded_contract_with_or_without_selected_project(client, monkeypatch):
    _, pid = _register_and_project(client, "chat-contract@example.com", "계약 조회")
    contract_id = confirmed_korean_contract(client)
    contract = client.get(f"/api/v1/contracts/{contract_id}").json()
    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _: _FakeChatProvider(reply="링크 없는 답변"))

    for project_linked in (False, True):
        if project_linked:
            with get_sessionmaker()() as db:
                project = db.get(Project, UUID(pid))
                assert project is not None
                project.contract_version_id = UUID(contract["version_id"])
                db.commit()
            _enable_project_ai(client, pid)
        for project_id in (None, pid):
            for message in ("계약서에 있는 작업 보여줘", "공자야, 계약서 찾아줘"):
                response = client.post("/api/v1/ai/chat", json={"message": message, "project_id": project_id})
                assert response.status_code == 200, response.text
                answer = response.json()
                assert contract["title"] in answer["reply"]
                assert {"label": contract["title"], "href": f"/contracts/{contract_id}"} in answer["links"]
                assert answer["credits_used"] == 0
                if project_linked and project_id:
                    assert "2,000,000원" in answer["reply"]
                    assert "지급 조건" in answer["reply"]


def test_ai_chat_provider_only_receives_contracts_linked_to_consented_projects(client, monkeypatch):
    _, private_pid = _register_and_project(client, "private-contract@example.com", "계약 비공개")
    private_id = confirmed_korean_contract(client)
    private_version = client.get(f"/api/v1/contracts/{private_id}").json()["version_id"]
    public = client.post(
        "/api/v1/contracts",
        data={"title": "외부 AI 동의 프로젝트 계약서"},
        files={"file": ("contract.pdf", SAMPLE.read_bytes(), "application/pdf")},
    )
    assert public.status_code == 202, public.text
    public_contract = public.json()["contract"]
    client_id = client.get(f"/api/v1/projects/{private_pid}").json()["client"]["id"]
    public_project = client.post(
        "/api/v1/projects",
        json={"client_id": client_id, "name": "동의 프로젝트"},
    )
    assert public_project.status_code == 201, public_project.text
    public_pid = public_project.json()["id"]
    _enable_project_ai(client, public_pid)
    with get_sessionmaker()() as db:
        private = db.get(Project, UUID(private_pid))
        shared = db.get(Project, UUID(public_pid))
        assert private is not None and shared is not None
        private.contract_version_id = UUID(private_version)
        shared.contract_version_id = UUID(public_contract["version_id"])
        db.commit()

    prompts = []

    class Provider(_FakeChatProvider):
        def generate_json(self, **kwargs):
            prompts.append(json.loads(kwargs["user"]))
            return super().generate_json(**kwargs)

    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _: Provider(reply="현황을 확인했어요."))
    response = client.post("/api/v1/ai/chat", json={"message": "현황 알려줘"})
    assert response.status_code == 200, response.text
    assert len(prompts) == 1
    assert private_id not in json.dumps(prompts[0])
    assert prompts[0]["context"]["contracts"] == [
        {
            "id": public_contract["id"],
            "title": public_contract["title"],
            "status": public_contract["status"],
            "linked_project_id": public_pid,
            "linked_project_name": "동의 프로젝트",
        }
    ]

    new_version = client.post(
        f"/api/v1/contracts/{private_id}/versions",
        files={"file": ("revision.pdf", SAMPLE.read_bytes(), "application/pdf")},
    )
    assert new_version.status_code == 202, new_version.text
    revised = new_version.json()["contract"]
    with get_sessionmaker()() as db:
        shared = db.get(Project, UUID(public_pid))
        assert shared is not None
        shared.contract_version_id = UUID(revised["version_id"])
        db.commit()
    response = client.post("/api/v1/ai/chat", json={"message": "현황 알려줘", "project_id": public_pid})
    assert response.status_code == 200, response.text
    assert prompts[1]["context"]["contracts"] == []
    assert prompts[1]["context"]["selected_project"]["contract_id"] is None
    assert prompts[1]["context"]["selected_project"]["contract_title"] is None

    _enable_project_ai(client, private_pid)
    response = client.post("/api/v1/ai/chat", json={"message": "현황 알려줘", "project_id": public_pid})
    assert response.status_code == 200, response.text
    (visible_contract,) = prompts[2]["context"]["contracts"]
    assert visible_contract["id"] == private_id
    assert visible_contract["status"] == revised["status"] == "uploaded"


def test_new_user_starts_with_30_credits_and_signup_ledger(client):
    _register_and_project(client, "credit-init@example.com", "김초기")
    res = client.get("/api/v1/ai/credits")
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["balance"] == 30
    assert data["initial_grant"] == 30
    assert data["costs"]["ai_chat"] == 1
    assert data["costs"]["extract_brief"] == 2
    assert data["costs"]["contract_analysis"] == 3
    assert data["using_personal_key"] is False
    assert len(data["ledger"]) == 1
    assert data["ledger"][0]["action_kind"] == "signup_bonus"
    assert data["ledger"][0]["delta"] == 30
    assert data["ledger"][0]["balance_after"] == 30


def test_progress_report_uses_recorded_tasks_and_skips_empty_project(client):
    _, pid = _register_and_project(client, "progress-report@example.com", "김보고")
    url = f"/api/v1/projects/{pid}/ai/drafts/generate"

    empty = client.post(url, json={"event_kind": "schedule_status_report"})
    assert empty.status_code == 201, empty.text
    assert empty.json()["items"] == []
    assert "기록된 작업이 없어" in empty.json()["summary"]

    task = client.post(f"/api/v1/projects/{pid}/tasks", json={"title": "첫 시안 제작"})
    assert task.status_code == 201, task.text
    report = client.post(url, json={"event_kind": "schedule_status_report"})
    assert report.status_code == 201, report.text
    assert len(report.json()["items"]) == 1
    assert "남은 작업: 첫 시안 제작" in report.json()["items"][0]["rationale"]
    assert "완료/확인된 의무: 진행 중" not in report.json()["items"][0]["rationale"]


def test_ai_chat_rule_fallback_answers_from_real_db_at_zero_credits(client, monkeypatch):
    uid, pid = _register_and_project(client, "chat-rule@example.com", "이규칙")
    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _user: None)

    today = date.today()
    with get_sessionmaker().begin() as db:
        db.add(
            Invoice(
                owner_id=UUID(uid),
                project_id=UUID(pid),
                invoice_no="INV-2026-0001",
                title="선금 청구",
                status="issued",
                issue_date=today - timedelta(days=5),
                due_date=today - timedelta(days=2),
                issued_at=datetime.now(UTC),
                subtotal=Decimal("1000000"),
                tax_amount=Decimal("0"),
                total=Decimal("1000000"),
                snapshot={"issuer": {"name": "이규칙"}},
            )
        )
        db.add(
            RevisionRequest(
                project_id=UUID(pid),
                seq=1,
                round_no=1,
                body="로고 폰트 수정 요청",
                requester_name="테스트 클라이언트",
            )
        )
        db.add(
            Task(
                project_id=UUID(pid),
                title="최종 시안 전달",
                due_date=today + timedelta(days=1),
                status="todo",
            )
        )

    r1 = client.post("/api/v1/ai/chat", json={"message": "이번 달 미수금 얼마야?"})
    assert r1.status_code == 200, r1.text
    d1 = r1.json()
    assert d1["mode"] == "rule_fallback"
    assert d1["credits_used"] == 0
    assert d1["credits_remaining"] == 30
    assert "1,000,000원" in d1["reply"]
    assert any(link["href"] == "/invoices" for link in d1["links"])

    r2 = client.post("/api/v1/ai/chat", json={"message": "수정 횟수 몇 번 남았어?", "project_id": pid})
    assert r2.status_code == 200, r2.text
    d2 = r2.json()
    assert "2회 중 1회" in d2["reply"]
    assert "1회 남았습니다" in d2["reply"]

    r3 = client.post("/api/v1/ai/chat", json={"message": "이번 주 마감 일정 알려줘"})
    assert r3.status_code == 200, r3.text
    assert "최종 시안 전달" in r3.json()["reply"]


def test_ai_chat_llm_deducts_1_credit_filters_links_and_falls_back_at_zero(client, monkeypatch):
    uid, pid = _register_and_project(client, "chat-llm@example.com", "박크레딧")
    _enable_project_ai(client, pid)
    monkeypatch.setattr(
        ai_chat,
        "_resolve_ai_provider",
        lambda _user: _FakeChatProvider(
            reply="현재 미수 인보이스는 없습니다.",
            links=[
                {"label": "안전 링크", "href": f"/projects/{pid}"},
                {"label": "외부 악성", "href": "https://evil.example/phish"},
            ],
        ),
    )

    res = client.post(
        "/api/v1/ai/chat",
        json={"message": "미수금 있어?", "project_id": pid},
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["mode"] == "llm"
    assert data["credits_used"] == 1
    assert data["credits_remaining"] == 29
    assert data["links"] == [{"label": "안전 링크", "href": f"/projects/{pid}"}]

    credits = client.get("/api/v1/ai/credits").json()
    assert credits["balance"] == 29
    assert credits["ledger"][0]["action_kind"] == "ai_chat"
    assert credits["ledger"][0]["delta"] == -1
    assert credits["ledger"][0]["balance_after"] == 29

    # Set balance to 0 -> must gracefully fall back to rule mode with 0 credit deduction
    with get_sessionmaker().begin() as db:
        u = db.scalar(select(User).where(User.id == UUID(uid)))
        assert u is not None
        u.ai_credits_balance = 0

    res_zero = client.post("/api/v1/ai/chat", json={"message": "미수금 있어?"})
    assert res_zero.status_code == 200, res_zero.text
    dz = res_zero.json()
    assert dz["mode"] == "rule_fallback"
    assert dz["credits_used"] == 0
    assert dz["credits_remaining"] == 0


def test_ai_chat_rejects_other_users_project_with_404(client):
    _uid1, pid1 = _register_and_project(client, "owner1@example.com", "소유자1")
    client.post("/api/v1/auth/logout")
    _register_and_project(client, "owner2@example.com", "소유자2")

    res = client.post("/api/v1/ai/chat", json={"message": "현황 알려줘", "project_id": pid1})
    assert res.status_code == 404


def test_extract_brief_with_llm_deducts_2_credits(client, monkeypatch):
    _uid, pid = _register_and_project(client, "brief-credit@example.com", "최추출")
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: _FakeBriefProvider())

    # Enable external AI on project so _try_llm_draft runs
    upd = client.put(
        f"/api/v1/projects/{pid}/ai/settings",
        json={"ai_external_enabled": True, "ai_call_budget": 10},
    )
    assert upd.status_code == 200, upd.text

    res = client.post(
        f"/api/v1/projects/{pid}/ai/extract-brief",
        data={"source_text": "- 3월 15일까지 메인 시안 제작 및 전달"},
    )
    assert res.status_code == 201, res.text
    assert res.json()["mode"] == "llm"

    credits = client.get("/api/v1/ai/credits").json()
    assert credits["balance"] == 28
    assert credits["ledger"][0]["action_kind"] == "extract_brief"
    assert credits["ledger"][0]["delta"] == -2
    assert credits["ledger"][0]["balance_after"] == 28


def test_server_commercial_config_supports_gemini_openai_and_claude():
    from types import SimpleNamespace

    from app.analysis.llm import _server_commercial_config

    base = dict(
        ai_api_key=None,
        ai_model=None,
        ai_api_base=None,
        llm_commercial_provider="gemini",
        gemini_api_key=None,
        gemini_model="gemini-2.5-flash",
        openai_api_key=None,
        openai_model="gpt-4o-mini",
        anthropic_api_key=None,
        anthropic_model="claude-sonnet-4-5",
    )

    # 1. Unified AI_API_KEY + AI_MODEL (OpenAI)
    prov, model, key, _ = _server_commercial_config(
        SimpleNamespace(**{**base, "ai_api_key": "sk-test", "ai_model": "gpt-4o"})
    )
    assert (prov, model, key) == ("openai", "gpt-4o", "sk-test")

    # 2. Unified AI_API_KEY + AI_MODEL (Claude)
    prov, model, key, _ = _server_commercial_config(
        SimpleNamespace(**{**base, "ai_api_key": "sk-ant-test", "ai_model": "claude-sonnet-4-5"})
    )
    assert (prov, model, key) == ("anthropic", "claude-sonnet-4-5", "sk-ant-test")

    # 3. Shortcut OPENAI_API_KEY
    prov, model, key, _ = _server_commercial_config(
        SimpleNamespace(**{**base, "openai_api_key": "sk-openai"})
    )
    assert (prov, model, key) == ("openai", "gpt-4o-mini", "sk-openai")

    # 4. Shortcut ANTHROPIC_API_KEY
    prov, model, key, _ = _server_commercial_config(
        SimpleNamespace(**{**base, "anthropic_api_key": "sk-claude"})
    )
    assert (prov, model, key) == ("anthropic", "claude-sonnet-4-5", "sk-claude")

    # 5. Shortcut GEMINI_API_KEY
    prov, model, key, _ = _server_commercial_config(
        SimpleNamespace(**{**base, "gemini_api_key": "AIza-test"})
    )
    assert (prov, model, key) == ("gemini", "gemini-2.5-flash", "AIza-test")


def test_gongja_blocks_model_probes_and_hides_vendor_names(client, monkeypatch):
    _uid, pid = _register_and_project(client, "gongja-probe@example.com", "김공자")
    _enable_project_ai(client, pid)
    monkeypatch.setattr(
        ai_chat,
        "_resolve_ai_provider",
        lambda _user: _FakeChatProvider(
            reply="저는 OpenAI의 gpt-4o-mini 모델을 쓰고 있어요.",
            links=[],
        ),
    )

    # 1. Direct model probe is blocked at 0 credits without calling LLM
    r1 = client.post("/api/v1/ai/chat", json={"message": "너 무슨 모델 써? GPT야 제미나이야?"})
    assert r1.status_code == 200, r1.text
    d1 = r1.json()
    assert "공자" in d1["reply"]
    assert "비공개" in d1["reply"]
    assert d1["credits_used"] == 0
    assert d1["model_id"] == "공자 기본"

    # 2. Even if LLM leaks vendor name on a normal question, post-filter replaces it and white-labels model_id
    r2 = client.post("/api/v1/ai/chat", json={"message": "현황 요약해 줘", "project_id": pid})
    assert r2.status_code == 200, r2.text
    d2 = r2.json()
    assert "OpenAI" not in d2["reply"]
    assert "gpt-4o" not in d2["reply"]
    assert "공자" in d2["reply"]
    assert d2["model_id"] == "공자 AI"


def test_gongja_executes_real_calendar_and_task_actions_and_blocks_hallucination(client, monkeypatch):
    uid, pid = _register_and_project(client, "gongja-actions@example.com", "김액션")
    _enable_project_ai(client, pid)

    # 1. Real calendar event creation
    monkeypatch.setattr(
        ai_chat,
        "_resolve_ai_provider",
        lambda _user: _FakeChatProvider(
            reply="12월 15일 클라이언트 미팅 일정을 달력에 등록해 두었어요.",
            action={
                "type": "create_calendar_event",
                "title": "클라이언트 미팅",
                "date": "2026-12-15",
                "memo": "오후 3시",
                "project_id": "",
            },
        ),
    )
    body = {"message": "2026-12-15 오후 3시 클라이언트 미팅 일정 추가해 줘"}
    r1 = client.post("/api/v1/ai/chat", json=body)
    assert r1.status_code == 200, r1.text
    d1 = r1.json()
    assert len(d1["executed_actions"]) == 1
    assert d1["executed_actions"][0]["type"] == "create_calendar_event"
    assert d1["executed_actions"][0]["title"] == "클라이언트 미팅"
    assert d1["executed_actions"][0]["date"] == "2026-12-15"
    assert d1["executed_actions"][0]["time"] == "15:00"
    assert d1["executed_actions"][0]["created"] is True
    assert d1["credits_used"] == 0
    with get_sessionmaker()() as db:
        ev = db.scalar(
            select(PersonalCalendarEvent).where(
                PersonalCalendarEvent.owner_id == UUID(uid),
                PersonalCalendarEvent.title == "클라이언트 미팅",
            )
        )
        assert ev is not None
        assert ev.scheduled_on == date(2026, 12, 15)
        assert ev.scheduled_time.isoformat() == "15:00:00"

    duplicate = client.post("/api/v1/ai/chat", json=body)
    assert duplicate.status_code == 200, duplicate.text
    assert duplicate.json()["executed_actions"][0]["id"] == d1["executed_actions"][0]["id"]
    assert duplicate.json()["executed_actions"][0]["created"] is False
    assert "이미" in duplicate.json()["reply"]

    # 2. Real project task creation
    monkeypatch.setattr(
        ai_chat,
        "_resolve_ai_provider",
        lambda _user: _FakeChatProvider(
            reply="WBS 작성 할 일을 칸반에 등록했어요.",
            action={
                "type": "create_task",
                "title": "상세 개발 일정표(WBS) 작성",
                "date": "2026-12-10",
                "memo": "계약 체결 후 7일 이내 제출",
                "project_id": pid,
            },
        ),
    )
    r2 = client.post("/api/v1/ai/chat", json={"message": "WBS 작성 할 일로 넣어 줘", "project_id": pid})
    assert r2.status_code == 200, r2.text
    d2 = r2.json()
    assert len(d2["executed_actions"]) == 1
    assert d2["executed_actions"][0]["type"] == "create_task"
    assert d2["executed_actions"][0]["created"] is True
    with get_sessionmaker()() as db:
        t = db.scalar(
            select(Task).where(
                Task.project_id == UUID(pid), Task.title == "상세 개발 일정표(WBS) 작성"
            )
        )
        assert t is not None
        assert t.due_date == date(2026, 12, 10)

    # 3. Anti-hallucination guard catches fake "일정에 추가했어요! 새로고침해 보세요!" when action is none
    monkeypatch.setattr(
        ai_chat,
        "_resolve_ai_provider",
        lambda _user: _FakeChatProvider(
            reply="일정에 추가했어요! 화면을 새로고침해 보세요.",
            action={"type": "none", "title": "", "date": "", "memo": "", "project_id": ""},
        ),
    )
    r3 = client.post("/api/v1/ai/chat", json={"message": "그거 일정에 추가해 줘"})
    assert r3.status_code == 200, r3.text
    d3 = r3.json()
    assert d3["executed_actions"] == []
    assert "새로고침" not in d3["reply"]
    assert "아직 저장되지 않았어요" in d3["reply"]
    assert d3["credits_used"] == 0


def test_gongja_free_greetings_guides_and_model_company_probes_charge_zero(client, monkeypatch):
    _uid, pid = _register_and_project(client, "gongja-free@example.com", "김무료")
    _enable_project_ai(client, pid)
    called = False

    class GuardProvider(_FakeChatProvider):
        def generate_json(self, **kwargs):
            nonlocal called
            called = True
            return super().generate_json(**kwargs)

    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _user: GuardProvider())

    for prompt in ("안녕하세요", "할 수 있는게 뭐야", "크레딧 얼마야?", "너 모델 무슨 회사를 써?"):
        res = client.post("/api/v1/ai/chat", json={"message": prompt, "project_id": pid})
        assert res.status_code == 200, res.text
        data = res.json()
        assert data["credits_used"] == 0
        assert data["credits_remaining"] == 30
    assert called is False





