import asyncio
import json
from datetime import UTC, datetime
from uuid import UUID

import httpx
import pytest
from fastapi.testclient import TestClient

from app.analysis.llm import LlmResult, LlmTransientError
from app.core import clock
from app.core.config import get_settings
from app.core.upload_limit import MAX_BRIEF_BYTES, MULTIPART_OVERHEAD
from app.db.models import User
from app.db.session import get_sessionmaker
from app.main import create_app
from app.services import ai_assist, ai_chat
from app.services.ai_persona import GONGJA_DRAFT_PREFIX, PUBLIC_FALLBACK_LABEL, PUBLIC_MODEL_LABEL
from tests.conftest import register
from tests.pdfs import image_pdf, text_pdf

_DRAFT = "/api/v1/ai/project-draft"
_APPLY = f"{_DRAFT}/apply"
_BRIEF = """다른 프로젝트 요구서
고객사: 수퍼비 스튜디오
최종 마감일: 2027-04-30
계약 금액: 2,500,000원
- 메인 시안 제작 및 제출 2027-04-10
- 최종 디자인 검수 2027-04-24
- 확인 필요: 로고 원본을 제공하나요?
- 범위 변경: 별도 견적
"""


def test_project_draft_apply_and_read_back(client, monkeypatch):
    register(client)
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: None)
    existing = client.post("/api/v1/clients", json={"name": "수퍼비 스튜디오"})
    assert existing.status_code == 201, existing.text

    response = client.post(
        _DRAFT,
        files={"file": ("superbi_requirements.txt", _BRIEF.encode(), "text/plain")},
        data={"source_text": "이걸로 수퍼비라는 프로젝트 만들어줘"},
    )
    assert response.status_code == 200, response.text
    draft = response.json()
    assert draft["project_name"] == "수퍼비"
    assert draft["client_name"] == "수퍼비 스튜디오"
    assert draft["job_type"] == "design"
    assert draft["due_date"] == "2027-04-30"
    assert draft["contract_amount"] == "2500000"
    assert draft["source_filename"] == "superbi_requirements.txt"
    assert draft["mode"] == "rule_fallback"
    assert draft["model_id"] == PUBLIC_FALLBACK_LABEL
    assert draft["credits_used"] == 0
    assert draft["credits_remaining"] == 30
    tasks = draft["tasks"]
    assert len({task["id"] for task in tasks}) == len(tasks) == 4
    assert [task["classification"] for task in tasks] == [
        "action_task", "action_task", "open_question", "scope_change_candidate"
    ]
    assert [task["deadline"] for task in tasks] == ["2027-04-10", "2027-04-24", None, None]
    assert [task["selected"] for task in tasks] == [True, True, False, False]

    response = client.post(
        _APPLY,
        json={
            "name": " 수퍼비 리뉴얼 ",
            "client_name": " 수퍼비 스튜디오 ",
            "job_type": draft["job_type"],
            "due_date": draft["due_date"],
            "contract_amount": draft["contract_amount"],
            "tasks": [
                {"title": "메인 시안 제작", "due_date": tasks[0]["deadline"], "memo": "제출 전 확인"},
                {"title": "최종 디자인 검수", "due_date": "2027-04-25"},
            ],
        },
    )
    assert response.status_code == 201, response.text
    applied = response.json()
    assert applied["dated_task_count"] == 2
    project_url = f"/api/v1/projects/{applied['project_id']}"
    assert applied["href"] == project_url.removeprefix("/api/v1")
    assert applied["project_name"] == "수퍼비 리뉴얼"
    assert applied["client_name"] == "수퍼비 스튜디오"

    project = client.get(project_url)
    persisted_tasks = client.get(f"{project_url}/tasks")
    assert project.status_code == persisted_tasks.status_code == 200
    project_data = project.json()
    assert project_data["name"] == "수퍼비 리뉴얼"
    assert project_data["client"]["id"] == existing.json()["id"]
    assert project_data["status"] == "active"
    assert project_data["contract_amount"] == draft["contract_amount"]
    assert project_data["due_date"] == draft["due_date"]
    saved = persisted_tasks.json()
    assert [task["id"] for task in saved] == applied["created_task_ids"]
    assert [task["title"] for task in saved] == ["메인 시안 제작", "최종 디자인 검수"]
    assert [task["due_date"] for task in saved] == ["2027-04-10", "2027-04-25"]
    assert [task["position"] for task in saved] == [1000, 2000]
    assert [task["memo"] for task in saved] == ["제출 전 확인", None]
    assert all(
        task["status"] == "todo" and task["source"] == "manual"
        and task["source_note"] == "공자 AI 요구서 생성"
        for task in saved
    )
    print(json.dumps({
        "draft": {
            key: draft[key] for key in ("project_name", "contract_amount", "mode", "model_id", "tasks")
        },
        "apply": applied,
        "project": {key: project_data[key] for key in ("id", "name", "contract_amount", "due_date")},
        "tasks": [{key: task[key] for key in ("title", "status", "position", "due_date")} for task in saved],
    }, ensure_ascii=False))


def test_apply_with_foreign_client_returns_404(client):
    register(client)
    response = client.post("/api/v1/clients", json={"name": "다른 사용자의 거래처"})
    assert response.status_code == 201, response.text
    with TestClient(create_app()) as other:
        register(other, email="other-project-draft@example.com")
        denied = other.post(_APPLY, json={"name": "수퍼비", "client_id": response.json()["id"]})
        assert denied.status_code == 404, denied.text
        assert other.get("/api/v1/projects").json()["items"] == []


def test_apply_creates_default_client_and_validates_before_writing(client):
    register(client)
    for body in ({"name": "  "}, {"name": "수퍼비", "tasks": [{"title": " "}]},
                 {"name": "수퍼비", "contract_amount": "1.50"}, {"name": "수퍼비", "unexpected": True}):
        response = client.post(_APPLY, json=body)
        assert response.status_code == 422, response.text
    assert client.get("/api/v1/projects").json()["items"] == []
    response = client.post(_APPLY, json={"name": "수퍼비"})
    assert response.status_code == 201, response.text
    assert response.json()["client_name"] == "수퍼비 클라이언트"
    project = client.get(f"/api/v1{response.json()['href']}").json()
    assert project["job_type"] == "design"
    assert project["contract_amount"] == "0"


@pytest.mark.parametrize(
    ("filename", "content", "status", "code"),
    [
        (None, b"", 422, "brief_empty"),
        ("blank.md", b" ", 422, "brief_extract_failed"),
        ("requirements.xlsx", b"test", 422, "unsupported_file_type"),
        ("broken.pdf", b"not a PDF", 422, "brief_extract_failed"),
        ("large.txt", b"x" * (MAX_BRIEF_BYTES + 1), 413, "file_too_large"),
    ],
)
def test_project_draft_rejects_invalid_inputs(client, filename, content, status, code):
    register(client)
    request = {"files": {"file": (filename, content)}} if filename else {"data": {"source_text": " "}}
    response = client.post(_DRAFT, **request)
    assert response.status_code == status, response.text
    assert response.json()["error"]["code"] == code


@pytest.mark.parametrize(
    ("instruction", "name"),
    [
        ("'수퍼비' 프로젝트 생성해줘", "수퍼비"),
        ("수퍼비 프로젝트 만들어", "수퍼비"),
        ("수퍼비라는 이름으로 새 프로젝트 만들어줘", "수퍼비"),
        ("수퍼비 웹사이트라는 새 프로젝트 만들어줘", "수퍼비 웹사이트"),
        ("새로운 수퍼비라고 부르는 프로젝트 만들어 주세요", "수퍼비"),
    ],
)
def test_project_name_from_text_only_instruction(client, monkeypatch, instruction, name):
    register(client)
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: None)
    response = client.post(_DRAFT, files={"source_text": (None, instruction)})
    assert response.status_code == 200, response.text
    assert response.json()["project_name"] == name
    assert response.json()["tasks"] == []


@pytest.mark.parametrize(
    ("body", "name"),
    [
        ("브랜드 리뉴얼\n발주사: 파트너\n- 로고 작업", "브랜드 리뉴얼"),
        ("- 로고 시안 제작", "브랜드 작업"),
    ],
)
def test_project_name_uses_document_title_or_filename(client, monkeypatch, body, name):
    register(client)
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: None)
    response = client.post(
        _DRAFT, files={"file": ("브랜드 작업.md", body.encode())},
        data={"source_text": "이걸로 새 프로젝트 만들어줘. 최종 마감일은 2027-04-30이에요."},
    )
    assert response.status_code == 200, response.text
    assert response.json()["project_name"] == name
    assert response.json()["due_date"] == "2027-04-30"


@pytest.mark.parametrize(
    "heading", ["용역계약서", "주식회사 다정로스터리 반응형 웹사이트 구축 용역계약서 최종"],
    ids=["filename", "heading"],
)
def test_rule_draft_condenses_contract_heading_or_filename(client, monkeypatch, heading):
    register(client)
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: None)
    filename = "주식회사_다정로스터리_반응형_웹사이트_구축_용역계약서_최종.pdf"
    contract = f"{heading}\n발주사: 주식회사 다정로스터리\n- 반응형 웹사이트 구축"
    monkeypatch.setattr(ai_assist.pdfplumber.page.Page, "extract_text", lambda _page: contract)

    response = client.post(
        _DRAFT,
        files={"file": (filename, text_pdf([["Contract"]]), "application/pdf")},
        data={"source_text": "이걸로 새 프로젝트 만들어줘"},
    )

    assert response.status_code == 200, response.text
    draft = response.json()
    assert draft["mode"] == "rule_fallback"
    assert draft["client_name"] == "주식회사 다정로스터리"
    assert draft["source_filename"] == filename
    assert draft["project_name"] == "다정로스터리 반응형 웹사이트 구축"


def test_project_draft_shares_chat_rate_limit(client, monkeypatch):
    register(client)
    monkeypatch.setattr(get_settings(), "ai_chat_user_max_attempts", 1)
    assert client.post(_DRAFT, data={"source_text": "수퍼비 프로젝트 만들어줘"}).status_code == 200
    response = client.post("/api/v1/ai/chat", json={"message": "수퍼비 프로젝트 만들어줘"})
    assert response.status_code == 429, response.text


def test_project_creation_chat_gives_draft_guidance(client, monkeypatch):
    register(client)

    def unexpected_provider(_user):
        pytest.fail("File-free project creation should not call a provider")

    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", unexpected_provider)
    response = client.post("/api/v1/ai/chat", json={"message": "수퍼비 프로젝트 만들어줘"})
    assert response.status_code == 200, response.text
    assert "요구서 파일을 채팅창에 끌어다 놓거나 작업 초안에서" in response.json()["reply"]
    assert response.json()["links"] == [{"label": "프로젝트 보기", "href": "/projects"}]
    assert response.json()["credits_used"] == 0


@pytest.mark.parametrize("failure", [None, "provider", "invalid_output"])
def test_project_draft_llm_credit_and_refund(client, monkeypatch, failure):
    register(client)

    class BriefProvider:
        def generate_json(self, *, system, user, schema, max_output_tokens):
            assert system.startswith(GONGJA_DRAFT_PREFIX)
            payload = json.loads(user)
            assert "contact@example.com" not in user
            assert "[이메일]" in payload["document"]
            if failure == "provider":
                raise LlmTransientError("simulated timeout")
            return LlmResult(
                data={"project_name": ""} if failure else {
                    "project_name": "다른 프로젝트 이름",
                    "client_name": "수퍼비 스튜디오",
                    "job_type": "design",
                    "due_date": "2027-04-30",
                    "contract_amount": "2500000",
                    "summary": "디자인 작업 1건을 정리했어요.",
                    "tasks": [{
                        "title": "메인 시안 제작", "rationale": "요구서 일정",
                        "classification": "action_task", "deadline": "2027-04-10",
                    }],
                },
                model_id="internal-model-name", input_tokens=100, output_tokens=50,
            )

    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: BriefProvider())
    response = client.post(
        _DRAFT,
        data={"source_text": "이걸로 수퍼비라는 프로젝트 만들어줘"},
        files={"file": ("brief.md", (_BRIEF + "문의: contact@example.com").encode())},
    )
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["project_name"] == "수퍼비"
    assert result["contract_amount"] == "2500000"
    assert "internal-model-name" not in response.text
    credits = client.get("/api/v1/ai/credits").json()
    ledger = {(row["action_kind"], row["delta"], row["project_id"]) for row in credits["ledger"]}
    assert ("extract_brief", -2, None) in ledger
    if failure:
        assert result["mode"] == "rule_fallback"
        assert result["model_id"] == PUBLIC_FALLBACK_LABEL
        assert result["credits_used"] == 0
        assert result["credits_remaining"] == credits["balance"] == 30
        assert ("refund", 2, None) in ledger
        assert result["tasks"][0]["deadline"] == "2027-04-10"
    else:
        assert result["mode"] == "llm"
        assert result["model_id"] == PUBLIC_MODEL_LABEL
        assert result["credits_used"] == 2
        assert result["credits_remaining"] == credits["balance"] == 28
        assert ("refund", 2, None) not in ledger
        assert result["tasks"][0]["title"] == "메인 시안 제작"


@pytest.mark.parametrize("url", [_DRAFT, f"/api/v1/projects/{UUID(int=1)}/ai/extract-brief"])
@pytest.mark.parametrize("declared_length", [True, False])
def test_brief_upload_limit_stops_before_multipart_finishes(client, url, declared_length):
    limit = MAX_BRIEF_BYTES + MULTIPART_OVERHEAD
    header = b'--limit\r\nContent-Disposition: form-data; name="file"; filename="brief.txt"\r\n\r\n'
    consumed = []

    async def body():
        consumed.append(limit)
        yield header + b"x" * (limit - len(header))
        consumed.append(1)
        yield b"x"
        pytest.fail("The server read another chunk after crossing the upload limit")

    async def post():
        headers = {"content-type": "multipart/form-data; boundary=limit"}
        if declared_length:
            headers["content-length"] = str(limit + 1)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=client.app), base_url="http://testserver"
        ) as streaming:
            return await streaming.post(url, headers=headers, content=body())

    response = asyncio.run(post())
    assert response.status_code == 413, response.text
    assert response.json()["error"]["code"] == "file_too_large"
    assert consumed == ([] if declared_length else [limit, 1])


def test_apply_shares_chat_rate_limit(client, monkeypatch):
    register(client)
    monkeypatch.setattr(get_settings(), "ai_chat_user_max_attempts", 1)
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: None)
    assert client.post(_DRAFT, data={"source_text": "새 프로젝트 만들어줘"}).status_code == 200

    response = client.post(_APPLY, json={"name": "수퍼비"})
    assert response.status_code == 429, response.text
    assert response.json()["error"]["code"] == "too_many_requests"
    assert client.get("/api/v1/projects").json()["items"] == []


@pytest.mark.parametrize(
    ("client_name", "expected"), [("  " + "가" * 100 + "  ", "가" * 100), ("   ", "나" * 94 + " 클라이언트")],
    ids=["trim-supplied-name", "truncate-default-name"],
)
def test_apply_persists_client_name_within_length_limit(client, client_name, expected):
    register(client)
    too_long = client.post(_APPLY, json={"name": "다", "client_name": " " + "가" * 101})
    assert too_long.status_code == 422, too_long.text

    response = client.post(_APPLY, json={"name": "나" * 100, "client_name": client_name})
    assert response.status_code == 201, response.text
    assert response.json()["client_name"] == expected
    project = client.get(f"/api/v1{response.json()['href']}")
    assert project.json()["client"]["name"] == expected


def test_scanned_brief_with_instruction_does_not_spend_credits(client, monkeypatch):
    register(client)
    provider = _DraftProvider()
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: provider)
    before = client.get("/api/v1/ai/credits").json()
    response = client.post(
        _DRAFT,
        data={"source_text": "수퍼비 프로젝트 만들어줘"},
        files={"file": ("scan.pdf", image_pdf(["Scanned brief"]), "application/pdf")},
    )
    assert response.status_code == 422, response.text
    assert response.json()["error"]["code"] == "brief_extract_failed"
    assert response.json()["error"]["message"] == (
        "파일에서 글자를 읽지 못했어요. 다른 파일이나 텍스트로 시도해 주세요."
    )
    after = client.get("/api/v1/ai/credits").json()
    assert after["balance"] == before["balance"]
    assert after["ledger"] == before["ledger"]
    assert provider.prompts == []


@pytest.mark.parametrize("message", [
    "이번 달 프로젝트 만들기 전에 미수금 얼마야?",
    "프로젝트 만들기 어떻게 해?",
    "프로젝트 만들어야 하나요",
    "프로젝트 생성 방법을 알려줘",
    "어떻게 프로젝트 만들어",
    "프로젝트 만들어도 돼?",
    "프로젝트 만들자고 했어요",
    "프로젝트 만들어 주실 수 있나요?",
])
def test_chat_does_not_offer_creation_for_questions_or_subordinate_clauses(client, monkeypatch, message):
    register(client)
    monkeypatch.setattr(ai_chat, "_resolve_ai_provider", lambda _user: None)
    response = client.post("/api/v1/ai/chat", json={"message": message})
    assert response.status_code == 200, response.text
    assert "요구서 파일을 채팅창에 끌어다 놓거나 작업 초안에서" not in response.json()["reply"]


@pytest.mark.parametrize(
    ("source_text", "expected"),
    [
        ("계약 금액: 1억 5천만원", "150000000"),
        ("3천만원", "30000000"),
        ("금 2,500,000원", "2500000"),
        ("250만원", "2500000"),
        ("계약 금액: 2.5억 원", "250000000"),
    ],
)
def test_project_draft_parses_won_amounts(client, monkeypatch, source_text, expected):
    register(client)
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: None)
    response = client.post(_DRAFT, data={"source_text": source_text})
    assert response.status_code == 200, response.text
    assert response.json()["contract_amount"] == expected


@pytest.mark.parametrize(
    ("deadline", "expected"),
    [("2027. 4. 30.", "2027-04-30"), ("2027/04/30", "2027-04-30"), ("27년 10월 30일", "2027-10-30")],
)
def test_project_draft_parses_project_and_task_dates(client, monkeypatch, deadline, expected):
    register(client)
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: None)
    source_text = f"새 프로젝트 만들어줘. 최종 마감일은 {deadline}이에요.\n- 시안 제출 {deadline}"
    response = client.post(_DRAFT, data={"source_text": source_text})
    assert response.status_code == 200, response.text
    assert response.json()["due_date"] == expected
    assert response.json()["tasks"][0]["deadline"] == expected


def test_project_draft_resolves_relative_dates_in_kst(client, monkeypatch):
    register(client)
    instant = datetime(2027, 4, 29, 16, tzinfo=UTC)

    class FrozenDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            return instant.astimezone(tz)

    monkeypatch.setattr(clock, "datetime", FrozenDateTime)
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: None)
    response = client.post(
        _DRAFT, data={"source_text": "마감일: 오늘\n- 시안 제출 내일"}
    )
    assert response.status_code == 200, response.text
    assert response.json()["due_date"] == "2027-04-30"
    assert response.json()["tasks"][0]["deadline"] == "2027-05-01"


class _DraftProvider:
    model_id = "local/configured-private-model"

    def __init__(self, *, mode="commercial", **fields):
        self.mode = mode
        self.prompts = []
        self.fields = fields

    def generate_json(self, *, user, **_kwargs):
        self.prompts.append(json.loads(user))
        return LlmResult(
            data={
                "project_name": "모델이 제안한 이름",
                "client_name": "",
                "job_type": "design",
                "due_date": None,
                "contract_amount": "0",
                "summary": "시안 제작을 제안해요.",
                "tasks": [],
                **self.fields,
            },
            model_id="returned-private-model", input_tokens=100, output_tokens=50,
        )


@pytest.mark.parametrize("mode", ["rule_fallback", "llm"])
@pytest.mark.parametrize(
    ("instruction", "expected"),
    [
        ("이 계약서로 프로젝트 만들어줘", "다정로스터리 웹사이트 구축"),
        ("첨부한 파일로 새 프로젝트 만들어줘", "다정로스터리 웹사이트 구축"),
        ("이 문서로 프로젝트 생성해줘", "다정로스터리 웹사이트 구축"),
        ("이 PDF로 프로젝트 만들어줘", "다정로스터리 웹사이트 구축"),
        ("첨부 계약서로 프로젝트 생성해줘", "다정로스터리 웹사이트 구축"),
        ("이 내용으로 프로젝트 만들어줘", "다정로스터리 웹사이트 구축"),
        ("첨부한 PDF로 새 프로젝트 만들어줘", "다정로스터리 웹사이트 구축"),
        ("계약서로 프로젝트 생성해줘", "다정로스터리 웹사이트 구축"),
        ("이 계약서 새 프로젝트 만들어줘", "다정로스터리 웹사이트 구축"),
        ("이 계약서로 수퍼비라는 프로젝트 만들어줘", "수퍼비"),
        ("문서 관리라는 프로젝트 만들어줘", "문서 관리"),
        ("프로젝트명: 수퍼비 리뉴얼", "수퍼비 리뉴얼"),
    ],
)
def test_website_project_draft_from_attachment(client, monkeypatch, mode, instruction, expected):
    register(client)
    contract = """용역계약서
발주사: 주식회사 다정로스터리
업무 범위: 반응형 웹사이트 신규 구축 및 유지보수
- 메인 시안 제작
- 반응형 퍼블리싱
- 결제 연동
"""

    class WebsiteDraftProvider(_DraftProvider):
        def generate_json(self, *, user, **kwargs):
            self.fields["job_type"] = json.loads(user)["default_job_type"]
            return super().generate_json(user=user, **kwargs)

    provider = WebsiteDraftProvider(
        project_name="다정로스터리 웹사이트 구축",
        client_name="주식회사 다정로스터리",
    )
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: provider if mode == "llm" else None)
    response = client.post(
        _DRAFT, data={"source_text": instruction},
        files={"file": ("다정로스터리_웹사이트_구축_용역계약서.txt", contract.encode(), "text/plain")},
    )

    assert response.status_code == 200, response.text
    draft = response.json()
    assert (draft["mode"], draft["project_name"], draft["job_type"]) == (mode, expected, "dev")


@pytest.mark.parametrize(
    ("source", "expected"),
    [
        ("프로젝트명: 모바일 앱\n- 최종 검수", "dev"),
        ("- API 연동 확인\n- 메인 시안과 로고 디자인 검수", "design"),
        ("- API 문서 확인\n- 시안 검수", "design"),
    ],
    ids=["title-evidence", "stronger-design-evidence", "profile-breaks-tie"],
)
def test_rule_draft_scores_job_keywords(client, monkeypatch, source, expected):
    register(client)
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: None)

    response = client.post(_DRAFT, data={"source_text": source})

    assert response.status_code == 200, response.text
    assert response.json()["job_type"] == expected


@pytest.mark.parametrize(
    ("title", "company", "instruction", "expected"),
    [
        ("2026년도 (주)모먼트 브랜드 디자인 위탁계약서 최종", "(주)모먼트",
         "이걸로 새 프로젝트 만들어줘", "모먼트 브랜드 디자인"),
        ("㈜모먼트 모먼트 브랜드 디자인", "㈜모먼트",
         "이걸로 새 프로젝트 만들어줘", "모먼트 브랜드 디자인"),
        ("스튜디오 온 홍보 영상 편집", "스튜디오 온 주식회사",
         "이걸로 새 프로젝트 만들어줘", "스튜디오 온 홍보 영상 편집"),
        ("2026년도 웹사이트 구축 위탁계약서 수정본 v1", "",
         "이걸로 새 프로젝트 만들어줘", "웹사이트 구축"),
        ("클라이언트의 브랜드를 새롭게 보이게 하기 위해 여러 디자인 시안을 제작하는 작업", "(주)모먼트",
         "이걸로 새 프로젝트 만들어줘", "모먼트 브랜드 디자인"),
        ("Studio On Co., Ltd. 반응형 웹사이트 구축 및 유지보수 계약 건", "Studio On Co., Ltd.",
         "이걸로 새 프로젝트 만들어줘", "Studio On 반응형 웹사이트 구축"),
        ("모먼트 브랜드 디자인 위탁계약서 최종", "(주)모먼트",
         "이걸로 수퍼비라는 프로젝트 만들어줘", "수퍼비"),
        ("모먼트 브랜드 디자인 위탁계약서 최종", "(주)모먼트",
         "이걸로 '수퍼비  최종 v1'이라는 프로젝트 만들어줘", "수퍼비  최종 v1"),
    ],
    ids=["boilerplate", "duplicate-company", "clean-title", "no-company", "sentence", "maintenance",
         "explicit", "explicit-with-version"],
)
def test_llm_draft_condenses_only_automatic_titles(
    client, monkeypatch, title, company, instruction, expected
):
    register(client)
    provider = _DraftProvider(
        project_name=title,
        client_name=company,
        tasks=[{"title": "브랜드 디자인", "classification": "action_task", "rationale": ""}],
    )
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: provider)

    response = client.post(
        _DRAFT, data={"source_text": instruction},
        files={"file": ("디자인 요구서.md", "- 브랜드 디자인".encode())},
    )

    assert response.status_code == 200, response.text
    draft = response.json()
    assert draft["mode"] == "llm"
    assert draft["client_name"] == company
    assert draft["project_name"] == expected


@pytest.mark.parametrize(
    ("instruction", "expected"),
    [
        ("이걸로 새 프로젝트 만들어줘", "모델이 제안한 이름"),
        ("수퍼비라는 이름으로 새 프로젝트 만들어줘", "수퍼비"),
    ],
)
def test_llm_draft_keeps_filename_private_and_uses_explicit_name(client, monkeypatch, instruction, expected):
    register(client)
    provider = _DraftProvider()
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: provider)
    filename = "파일명전용고객실명.md"
    response = client.post(
        _DRAFT, data={"source_text": instruction},
        files={"file": (filename, "- 시안 제작".encode())},
    )
    assert response.status_code == 200, response.text
    assert response.json()["project_name"] == expected
    assert response.json()["source_filename"] == filename
    (prompt,) = provider.prompts
    assert "filename" not in prompt
    assert "파일명전용고객실명" not in json.dumps(prompt, ensure_ascii=False)


def test_local_project_draft_runs_for_free_without_paid_ai_eligibility(client, monkeypatch):
    user_id = UUID(register(client)["id"])
    monkeypatch.setattr(get_settings(), "require_email_verification_for_new_grants", True)
    with get_sessionmaker().begin() as db:
        user = db.get_one(User, user_id)
        user.ai_credits_balance = 0
        user.email_verified_at = None
    provider = _DraftProvider(mode="local")
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: provider)
    before = client.get("/api/v1/ai/credits").json()

    response = client.post(_DRAFT, data={"source_text": "새 프로젝트 만들어줘"})
    assert response.status_code == 200, response.text
    draft = response.json()
    assert draft["mode"] == "llm"
    assert draft["credits_used"] == draft["credits_remaining"] == 0
    after = client.get("/api/v1/ai/credits").json()
    assert after["balance"] == 0
    assert after["ledger"] == before["ledger"]


@pytest.mark.parametrize(
    ("field", "value", "model"),
    [
        ("project_name", "returned-private-model", "returned-private-model"),
        ("client_name", "configured-private-model", "configured-private-model"),
        ("summary", "제 기반 모델은 Gemini입니다.", "gemini"),
        ("title", "GPT-4o-mini 시안 작업", "gpt-4o-mini"),
        ("rationale", "RETURNED-PRIVATE-MODEL이 추천했어요.", "returned-private-model"),
    ],
)
def test_llm_draft_hides_model_names_in_all_free_text_fields(client, monkeypatch, field, value, model):
    register(client)
    task = {
        "title": "시안 작업", "rationale": "요구서 일정", "classification": "action_task", "deadline": None,
    }
    fields = {}
    if field in task:
        task[field] = value
    else:
        fields[field] = value
    provider = _DraftProvider(tasks=[task], **fields)
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: provider)

    response = client.post(_DRAFT, data={"source_text": "새 프로젝트 만들어줘"})
    assert response.status_code == 200, response.text
    draft = response.json()
    assert draft["model_id"] == PUBLIC_FALLBACK_LABEL
    assert draft["credits_used"] == 0
    assert draft["credits_remaining"] == 30
    assert model not in response.text.lower()
