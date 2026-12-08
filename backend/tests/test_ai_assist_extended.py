"""Exercise the three HITL scenarios, their persisted side effects and usage through the API."""

import json
from datetime import date
from decimal import Decimal
from uuid import UUID

import pytest
from sqlalchemy import func, select

from app.analysis.llm import LlmResult, LlmUnavailableError
from app.db.models import (
    AiDraft,
    BillingEntitlement,
    ChangeProposal,
    ClientInquiry,
    ContractTextBlock,
    Project,
    ProjectMessage,
    ProjectObligation,
    ScopeVersion,
    Task,
)
from app.db.session import get_sessionmaker
from app.services import ai_assist
from app.services.contracts import latest_text_version
from tests.conftest import register
from tests.test_analysis import SAMPLE, confirmed_korean_contract
from tests.test_client_service import project
from tests.test_stage2_dev_interpreter_e2e import _setup_vertical_project


def _ok(response, status=200):
    assert response.status_code == status, response.text
    return response.json()


def _generate(owner, root, kind, **fields):
    return _ok(owner.post(f"{root}/generate", json=dict(event_kind=kind, **fields)), 201)


def _edit_and_apply(owner, root, draft, edited, selected):
    url = f"{root}/{draft['id']}"
    _ok(owner.patch(url, json=dict(status="edited", items=edited)))
    return _ok(owner.post(f"{url}/apply", json=dict(selected_item_ids=selected)))


def _obligation(owner, pid, kind, title, **fields):
    result = _ok(
        owner.post(f"/api/v1/projects/{pid}/engine/obligations", json=dict(kind=kind, title=title, **fields)),
        201,
    )
    return result["obligations"][-1]["id"]


def test_linked_contract_creates_a_private_work_draft_without_reuploading(client, monkeypatch):
    register(client)
    pid = UUID(project(client))
    path = f"/api/v1/projects/{pid}/ai"
    assert client.post(f"{path}/extract-brief", data={"from_contract": "true"}).status_code == 409
    contract_id = confirmed_korean_contract(client)
    version_id = UUID(_ok(client.get(f"/api/v1/contracts/{contract_id}"))["version_id"])
    with get_sessionmaker().begin() as db:
        db.get(Project, pid).contract_version_id = version_id
        text_version = latest_text_version(db, version_id)
        block = db.scalar(
            select(ContractTextBlock).where(ContractTextBlock.text_version_id == text_version.id)
        )
        block.text += "\n요구사항: 모바일 예약 화면 구현"

    def unexpected_provider(_user):
        pytest.fail("Importing a linked contract must not resolve an external model")

    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", unexpected_provider)
    assert client.post(
        f"{path}/extract-brief", data={"from_contract": "true", "source_text": "별도 요구서"}
    ).status_code == 422
    first = _ok(client.post(f"{path}/extract-brief", data={"from_contract": "true"}), 201)
    second = _ok(client.post(f"{path}/extract-brief", data={"from_contract": "true"}), 201)
    candidate = next(item for item in first["items"] if item["title"] == "모바일 예약 화면 구현")
    assert candidate["source_ref"] == "연결된 계약서"
    assert first["mode"] == "rule_fallback"
    tasks_url = f"/api/v1/projects/{pid}/tasks"
    assert all(task["title"] != candidate["title"] for task in _ok(client.get(tasks_url)))
    applied = _ok(client.post(
        f"{path}/drafts/{first['id']}/apply", json={"selected_item_ids": [candidate["id"]]}
    ))
    assert len(applied["created_task_ids"]) == 1
    duplicate = next(item for item in second["items"] if item["title"] == candidate["title"])
    reapplied = _ok(client.post(
        f"{path}/drafts/{second['id']}/apply", json={"selected_item_ids": [duplicate["id"]]}
    ))
    assert reapplied["created_task_ids"] == []
    [task] = [task for task in _ok(client.get(tasks_url)) if task["title"] == candidate["title"]]
    assert task["label"] == "계약서 작업"


def test_quote_fallback_creates_only_selected_private_review_task(client):
    owner, fid, customer, cid, wid, pid = _setup_vertical_project(client, job_type="dev")
    root = f"/api/v1/projects/{pid}/ai/drafts"
    _obligation(owner, pid, "material", "브랜드 가이드")
    _obligation(owner, pid, "deliverable", "메인 화면", acceptance_criteria="모바일 동작 검수")

    with get_sessionmaker().begin() as db:
        scope = db.scalars(select(ScopeVersion).where(ScopeVersion.project_id == UUID(pid))).one()
        scope.exclusions = "외부 결제 연동 제외"
        scope.due_date = date(2027, 2, 1)
        scope_id = scope.id
        inquiry = ClientInquiry(
            project_id=UUID(pid),
            workspace_id=UUID(wid),
            creator_id=UUID(cid),
            freelancer_id=UUID(fid),
            payload=dict(scope="외부 결제 연동", due_date="2027-02-05", budget="7777777"),
        )
        db.add(inquiry)
        db.flush()
        inquiry_id = str(inquiry.id)

    draft = _generate(owner, root, "quote_draft")
    assert draft["mode"] == "rule_fallback"
    assert draft["estimated_cost_krw"] == "0"
    assert {i["classification"] for i in draft["items"]} == {"quote_clause"}
    assert {"날짜 충돌 검토", "범위 충돌 검토"} <= {i["title"] for i in draft["items"]}
    assert inquiry_id in {i["source_id"] for i in draft["items"]}
    assert "7777777" not in json.dumps(draft)
    assert _ok(customer.get(root))["drafts"] == []

    chosen = next(i for i in draft["items"] if i["title"].startswith("검수 기준"))
    chosen.update(title="검수 체크리스트 검토", rationale="모바일 접근성 기준도 검토")
    applied = _edit_and_apply(owner, root, draft, draft["items"], [chosen["id"]])
    assert len(applied["created_task_ids"]) == 1
    assert applied["created_change_proposal_ids"] == applied["posted_message_ids"] == []
    with get_sessionmaker()() as db:
        task = db.get(Task, UUID(applied["created_task_ids"][0]))
        assert (task.title, task.memo) == ("검수 체크리스트 검토", "모바일 접근성 기준도 검토")
        assert not task.client_visible and task.due_date is None
        scope = db.get(ScopeVersion, scope_id)
        assert (scope.total_amount, scope.due_date) == (Decimal("3000000"), date(2027, 2, 1))
        assert db.scalar(select(func.count()).select_from(ScopeVersion)) == 1


def test_material_fallback_posts_edited_request_without_decision(client):
    owner, _, customer, _, _, pid = _setup_vertical_project(client, job_type="design")
    root = f"/api/v1/projects/{pid}/ai/drafts"
    pending = _obligation(owner, pid, "material", "로고", due_date="2027-02-10")
    needs_more = _obligation(owner, pid, "material", "사진")
    submitted = _obligation(owner, pid, "material", "글꼴")
    sufficient = _obligation(owner, pid, "material", "소개 문구")
    for oid in (needs_more, submitted, sufficient):
        _ok(
            customer.post(
                f"/api/v1/projects/{pid}/engine/obligations/{oid}/submit-material",
                json=dict(note="파일은 owner@example.com 에서 보냈습니다."),
            )
        )
    for oid, decision in ((needs_more, "needs_more"), (sufficient, "sufficient")):
        _ok(
            owner.post(
                f"/api/v1/projects/{pid}/engine/obligations/{oid}/confirm-material",
                json=dict(decision=decision, note="자료 검토"),
            )
        )

    draft = _generate(owner, root, "material_gap_check")
    assert draft["mode"] == "rule_fallback"
    assert {i["classification"] for i in draft["items"]} == {"material_followup"}
    assert {i["source_id"] for i in draft["items"]} == {pending, needs_more, submitted}
    assert "owner@example.com" not in json.dumps(draft)
    chosen = next(i for i in draft["items"] if i["source_id"] == needs_more)
    chosen["rationale"] = "사진 원본을 다시 보내 주실 수 있을까요?"
    applied = _edit_and_apply(owner, root, draft, draft["items"], [chosen["id"]])
    assert applied["created_task_ids"] == applied["created_change_proposal_ids"] == []
    assert len(applied["posted_message_ids"]) == 1
    with get_sessionmaker()() as db:
        message = db.get(ProjectMessage, UUID(applied["posted_message_ids"][0]))
        assert message.body == chosen["rationale"]
        assert db.get(ProjectObligation, UUID(pending)).status == "requested"
        assert db.get(ProjectObligation, UUID(needs_more)).status == "needs_more"
        assert db.get(ProjectObligation, UUID(submitted)).status == "submitted"


def test_meeting_fallback_routes_each_selected_class_without_changing_scope(client):
    owner, _, _, _, _, pid = _setup_vertical_project(client, job_type="dev")
    root = f"/api/v1/projects/{pid}/ai/drafts"
    empty = _generate(owner, root, "meeting_notes_summary", source_text="  ")
    assert empty["mode"] == "rule_fallback" and empty["items"] == []
    assert _ok(
        owner.post(
            f"{root}/generate", json=dict(event_kind="meeting_notes_summary", source_text="가" * 12001)
        ),
        422,
    )

    original = (
        "디자인 시안을 정리한다.\n승인 담당자는 누구인가요?\n다국어 화면 추가 제안\n별도 작업을 기록한다."
    )
    draft = _generate(owner, root, "meeting_notes_summary", source_text=original)
    assert draft["mode"] == "rule_fallback"
    action, question, change, _ = draft["items"]
    assert [i["classification"] for i in (action, question, change)] == [
        "action_task",
        "open_question",
        "scope_change_candidate",
    ]
    assert action["deadline"] == "미정"
    assert {c["excerpt"] for c in draft["citations"]} >= set(original.splitlines())
    action["title"] = "검토용 시안 정리"
    question["rationale"] = "고객 측 검수 담당자를 알려 주세요."
    change["title"] = "영문 화면별 영향 확인"
    applied = _edit_and_apply(
        owner, root, draft, draft["items"], [i["id"] for i in (action, question, change)]
    )
    assert len(applied["created_task_ids"]) == 2
    assert len(applied["posted_message_ids"]) == 1
    assert applied["created_change_proposal_ids"] == []
    with get_sessionmaker()() as db:
        tasks = [db.get(Task, UUID(task_id)) for task_id in applied["created_task_ids"]]
        assert [task.title for task in tasks] == ["검토용 시안 정리", "[변경 검토] 영문 화면별 영향 확인"]
        assert all(task.due_date is None and not task.client_visible for task in tasks)
        assert db.get(ProjectMessage, UUID(applied["posted_message_ids"][0])).body == question["rationale"]
        assert db.scalar(select(func.count()).select_from(ChangeProposal)) == 0
        assert db.scalar(select(func.count()).select_from(BillingEntitlement)) == 0
        assert db.scalar(select(func.count()).select_from(ScopeVersion)) == 0


@pytest.mark.parametrize(
    ("mode", "input_tokens", "output_tokens", "cost"),
    [("commercial", 1200, 350, "1"), ("local", 1200, 350, "0"), ("commercial", None, None, None)],
)
def test_meeting_llm_masks_text_and_persists_project_usage(
    client, monkeypatch, mode, input_tokens, output_tokens, cost
):
    owner, fid, _, _, _, pid = _setup_vertical_project(client, job_type="dev")
    base = f"/api/v1/projects/{pid}/ai"
    root = f"{base}/drafts"
    private = "alex@client.example 010-1234-5678 계좌 110-123-456789"
    fields = dict(source_text=f"초안을 공유한다. {private}")
    prompts = []

    class Provider:
        def generate_json(self, system, user, schema, max_output_tokens):
            prompts.append(user)
            return LlmResult(
                data=dict(
                    summary="회의 후속 작업",
                    items=[
                        dict(
                            title="초안 공유",
                            classification="action_task",
                            rationale="기한: 내일까지",
                            source_id="meeting_notes:1",
                        )
                    ],
                ),
                model_id="gpt-4o-mini",
                input_tokens=input_tokens,
                output_tokens=output_tokens,
            )

    provider = Provider()
    provider.mode = mode
    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _: provider)
    disabled = _generate(owner, root, "meeting_notes_summary", **fields)
    assert disabled["mode"] == "rule_fallback" and disabled["estimated_cost_krw"] == "0"
    assert prompts == []
    _ok(owner.put(f"{base}/settings", json=dict(ai_external_enabled=True, ai_call_budget=1)))

    draft = _generate(owner, root, "meeting_notes_summary", **fields)
    assert draft["mode"] == "llm"
    assert draft["model_id"] == "gpt-4o-mini"
    assert (draft["input_tokens"], draft["output_tokens"], draft["estimated_cost_krw"]) == (
        input_tokens,
        output_tokens,
        cost,
    )
    assert draft["items"][0]["deadline"] == "미정"
    assert "내일까지" not in draft["items"][0]["rationale"]
    assert all(
        value not in prompts[0] for value in ("alex@client.example", "010-1234-5678", "110-123-456789")
    )
    assert all(mark in prompts[0] for mark in ("[이메일]", "[연락처]", "[계좌번호]"))
    exhausted = _generate(owner, root, "meeting_notes_summary", **fields)
    assert exhausted["mode"] == "rule_fallback" and exhausted["estimated_cost_krw"] == "0"
    assert len(prompts) == 1

    other_pid = project(owner)
    with get_sessionmaker().begin() as db:
        row = db.get(AiDraft, UUID(draft["id"]))
        assert row.model_id == "gpt-4o-mini"
        assert (row.input_tokens, row.output_tokens) == (input_tokens, output_tokens)
        assert row.estimated_cost_krw == (Decimal(cost) if cost is not None else None)
        if cost is not None:
            assert isinstance(row.estimated_cost_krw, Decimal)
        # Existing rows have NULL usage. Include more than one API page of them.
        db.add_all(
            [AiDraft(project_id=UUID(pid), event_kind="quote_draft", created_by=UUID(fid)) for _ in range(30)]
        )
        db.add(
            AiDraft(
                project_id=UUID(other_pid),
                event_kind="quote_draft",
                mode="llm",
                input_tokens=5000,
                output_tokens=1000,
                estimated_cost_krw=Decimal("999"),
                created_by=UUID(fid),
            )
        )
    listed = _ok(owner.get(root))
    assert len(listed["drafts"]) == 30
    assert listed["ai_calls_used"] == 1
    assert listed["usage_summary"] == dict(
        total_drafts=33,
        llm_calls=1,
        fallback_calls=32,
        total_input_tokens=input_tokens or 0,
        total_output_tokens=output_tokens or 0,
        total_estimated_cost_krw=cost or "0",
    )


def test_material_llm_receives_only_project_file_metadata(client, monkeypatch):
    owner, _, customer, _, _, pid = _setup_vertical_project(client, job_type="design")
    oid = _obligation(owner, pid, "material", "로고", due_date="2027-02-10")
    _ok(
        customer.post(
            f"/api/v1/projects/{pid}/engine/obligations/{oid}/submit-material",
            json=dict(note="제출: art@client.example"),
        )
    )
    other_pid = project(owner)
    for project_id, filename in ((pid, "010-1234-5678.txt"), (other_pid, "another-project.txt")):
        _ok(
            owner.post(
                f"/api/v1/projects/{project_id}/attachments/file",
                data=dict(kind="other"),
                files={"file": (filename, b"private attachment bytes", "text/plain")},
            ),
            201,
        )
    _ok(owner.put(f"/api/v1/projects/{pid}/ai/settings", json=dict(ai_external_enabled=True)))

    class Provider:
        def generate_json(self, system, user, schema, max_output_tokens):
            assert "private attachment bytes" not in user
            assert "another-project.txt" not in user
            assert "art@client.example" not in user
            context = json.loads(user.split("\n\n", 1)[1])
            assert context["attachment_metadata"] == [
                dict(filename="[연락처].txt", kind="other", size_bytes=len(b"private attachment bytes"))
            ]
            assert context["material_obligations"][0]["submission_note"] == "제출: [이메일]"
            assert context["material_obligations"][0]["due_date"] == "2027-02-10"
            assert context["material_obligations"][0]["source_id"] == oid
            return LlmResult(
                data=dict(
                    summary="확인할 자료",
                    items=[
                        dict(
                            title="로고 파일 확인",
                            classification="material_followup",
                            rationale="로고 원본 파일을 확인해 주세요.",
                            source_id=oid,
                        )
                    ],
                ),
                model_id="gpt-4o-mini",
                input_tokens=1200,
                output_tokens=350,
            )

    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _: Provider())
    draft = _generate(owner, f"/api/v1/projects/{pid}/ai/drafts", "material_gap_check")
    assert draft["mode"] == "llm"
    assert draft["items"][0]["source_id"] == oid


def test_quote_draft_becomes_stale_after_client_accepts_scope_change(client):
    owner, _, customer, _, _, pid = _setup_vertical_project(client, job_type="dev")
    root = f"/api/v1/projects/{pid}"
    _obligation(owner, pid, "material", "초기 자료")
    draft = _generate(owner, f"{root}/ai/drafts", "quote_draft")
    proposed = _ok(
        owner.post(
            f"{root}/engine/change-proposals",
            json=dict(
                title="범위 수정", reason="검수 항목 추가", after_scope="검수 항목 두 건", amount_delta="0"
            ),
        ),
        201,
    )
    change_id = proposed["change_proposals"][-1]["id"]
    _ok(customer.post(f"{root}/engine/change-proposals/{change_id}/decide", json=dict(decision="accepted")))
    assert _ok(owner.get(f"{root}/ai/drafts"))["drafts"][0]["status"] == "stale"
    blocked = _ok(owner.post(f"{root}/ai/drafts/{draft['id']}/apply", json={}), 409)
    assert blocked["error"]["code"] == "ai_draft_stale"


def test_mask_pii_handles_korean_suffixes_and_preserves_identifiers():
    identifier = "a1b2c3d4-4567-4890-8123-abcdef123456"
    phone_like_identifier = "abc00000-0000-4000-a010-12345678abcd"
    text = (
        "연락처는 010-1234-5678입니다. 신한 110-123-456789로 보냅니다. "
        "주민번호 900101-1234567입니다. 사업자번호 123-45-67890으로 확인합니다. "
        "010-1234-5678_로고.png 계좌번호는 23456789012로 확인합니다. "
        f"자료 식별자 {identifier}와 {phone_like_identifier}, 예정일 2027-02-10"
    )
    assert ai_assist.mask_pii(text) == (
        "연락처는 [연락처]입니다. 신한 [계좌번호]로 보냅니다. "
        "주민번호 [식별번호]입니다. 사업자번호 [사업자번호]으로 확인합니다. "
        "[연락처]_로고.png 계좌번호는 [계좌번호]로 확인합니다. "
        f"자료 식별자 {identifier}와 {phone_like_identifier}, 예정일 2027-02-10"
    )


def test_meeting_question_masks_raw_text_in_storage_and_posted_message(client, monkeypatch):
    owner, _, _, _, _, pid = _setup_vertical_project(client, job_type="dev")
    base = f"/api/v1/projects/{pid}/ai"
    root = f"{base}/drafts"
    raw = "연락처는 010-1234-5678인가요? 계좌번호는 23456789012로 확인할까요?"
    masked = "연락처는 [연락처]인가요? 계좌번호는 [계좌번호]로 확인할까요?"
    prompts = []

    class Provider:
        def generate_json(self, system, user, schema, max_output_tokens):
            prompts.append(user)
            return LlmResult(
                data=dict(
                    summary="연락처 확인",
                    items=[
                        dict(
                            title=raw,
                            rationale=raw,
                            classification="open_question",
                            source_id="meeting_notes:1",
                        )
                    ],
                ),
                model_id="gpt-4o-mini",
                input_tokens=1200,
                output_tokens=350,
            )

    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _: Provider())
    _ok(owner.put(f"{base}/settings", json=dict(ai_external_enabled=True)))
    draft = _generate(owner, root, "meeting_notes_summary", source_text=raw)
    assert any(masked in prompt for prompt in prompts)
    assert draft["mode"] == "llm"
    with get_sessionmaker()() as db:
        saved = db.get(AiDraft, UUID(draft["id"]))
        assert saved.items[0]["title"] == saved.items[0]["rationale"] == masked
        citation = next(c for c in saved.citations if c["source_id"] == "meeting_notes:1")
        assert citation["excerpt"] == masked
    applied = _ok(
        owner.post(f"{root}/{draft['id']}/apply", json=dict(selected_item_ids=[draft["items"][0]["id"]]))
    )
    with get_sessionmaker()() as db:
        saved_message = db.get(ProjectMessage, UUID(applied["posted_message_ids"][0]))
        assert saved_message.body == masked


@pytest.mark.parametrize(("input_tokens", "output_tokens", "cost"), [(1200, 350, "1"), (None, None, None)])
def test_rejected_llm_result_preserves_usage_and_hides_private_totals(
    client, monkeypatch, input_tokens, output_tokens, cost
):
    owner, _, customer, _, _, pid = _setup_vertical_project(client, job_type="dev")
    base = f"/api/v1/projects/{pid}/ai"
    root = f"{base}/drafts"
    public = _generate(owner, root, "schedule_status_report")
    assert public["items"] == []
    _ok(owner.put(f"{base}/settings", json=dict(ai_external_enabled=True)))

    class Provider:
        def generate_json(self, system, user, schema, max_output_tokens):
            return LlmResult(
                data=dict(
                    summary="회의 요약",
                    items=[dict(title="초안", classification="action_task", source_id="unknown")],
                ),
                model_id="gpt-4o-mini",
                input_tokens=input_tokens,
                output_tokens=output_tokens,
            )

    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _: Provider())
    draft = _generate(owner, root, "meeting_notes_summary", source_text="초안 검토")
    assert draft["mode"] == "rule_fallback"
    assert draft["items"][0]["title"] == "초안 검토"
    assert draft["model_id"] == "gpt-4o-mini"
    assert draft["estimated_cost_krw"] == cost
    with get_sessionmaker()() as db:
        saved = db.get(AiDraft, UUID(draft["id"]))
        assert (saved.input_tokens, saved.output_tokens) == (input_tokens, output_tokens)
        assert saved.estimated_cost_krw == (Decimal(cost) if cost is not None else None)
    listed = _ok(owner.get(root))
    assert listed["ai_calls_used"] == 1
    assert listed["usage_summary"] == dict(
        total_drafts=1,
        llm_calls=1,
        fallback_calls=0,
        total_input_tokens=input_tokens or 0,
        total_output_tokens=output_tokens or 0,
        total_estimated_cost_krw=cost or "0",
    )
    shared = _ok(customer.get(root))
    assert shared["drafts"] == []
    assert shared["ai_calls_used"] == 0
    assert shared["usage_summary"] == dict(
        total_drafts=0,
        llm_calls=0,
        fallback_calls=0,
        total_input_tokens=0,
        total_output_tokens=0,
        total_estimated_cost_krw="0",
    )


@pytest.mark.parametrize("local_state", ["available", "not_configured", "unreachable"])
def test_local_ai_preference_never_calls_commercial_provider(client, monkeypatch, local_state):
    owner, _, _, _, _, pid = _setup_vertical_project(client, job_type="dev")
    base = f"/api/v1/projects/{pid}/ai"
    _ok(owner.patch("/api/v1/users/me", json=dict(default_llm_mode="local")))
    _ok(owner.put(f"{base}/settings", json=dict(ai_external_enabled=True)))
    selected_modes = []
    inference_calls = []

    class Provider:
        mode = "local"

        def generate_json(self, system, user, schema, max_output_tokens):
            inference_calls.append(user)
            return LlmResult(
                data=dict(
                    summary="회의 후속 작업",
                    items=[
                        dict(title="초안 검토", classification="action_task", source_id="meeting_notes:1")
                    ],
                ),
                model_id="local-model",
                input_tokens=1200,
                output_tokens=350,
            )

    def get_provider(mode, _):
        selected_modes.append(mode)
        if local_state == "unreachable":
            raise LlmUnavailableError("llm_unavailable", "local provider unavailable")
        return Provider()

    monkeypatch.setattr(ai_assist, "get_provider", get_provider)
    monkeypatch.setattr(
        ai_assist,
        "provider_status",
        lambda _: {
            "commercial": dict(available=True, provider="openai"),
            "local": dict(available=local_state != "not_configured", provider="ollama"),
        },
    )
    draft = _generate(owner, f"{base}/drafts", "meeting_notes_summary", source_text="초안 검토")
    assert selected_modes == ([] if local_state == "not_configured" else ["local"])
    assert len(inference_calls) == (1 if local_state == "available" else 0)
    assert draft["mode"] == ("llm" if local_state == "available" else "rule_fallback")
    assert draft["estimated_cost_krw"] == "0"


def test_extract_brief_creates_dated_kanban_tasks(client):
    owner, _, _, _, _, pid = _setup_vertical_project(client, job_type="design")
    brief_bytes = (
        "- 메인 와이어프레임 확정 2026-12-15까지\n"
        "- 모바일 시안 전달 마감일: 2026-12-20\n"
        "- 로고 원본 전달 여부 확인 필요?\n"
    ).encode()
    res = owner.post(
        f"/api/v1/projects/{pid}/ai/extract-brief",
        files={"file": ("requirements.txt", brief_bytes, "text/plain")},
    )
    assert res.status_code == 201, res.text
    draft = res.json()
    assert draft["event_kind"] == "requirements_to_tasks"
    action_items = [it for it in draft["items"] if it["classification"] == "action_task"]
    assert len(action_items) == 2
    assert {it["deadline"] for it in action_items} == {"2026-12-15", "2026-12-20"}

    applied = _ok(
        owner.post(
            f"/api/v1/projects/{pid}/ai/drafts/{draft['id']}/apply",
            json=dict(selected_item_ids=[it["id"] for it in action_items]),
        )
    )
    assert len(applied["created_task_ids"]) == 2
    tasks = _ok(owner.get(f"/api/v1/projects/{pid}/tasks"))
    due_dates = {t["due_date"] for t in tasks if t["due_date"]}
    assert {"2026-12-15", "2026-12-20"} <= due_dates


def test_extract_brief_filters_legal_boilerplate_and_caps_results(client):
    owner, _, _, _, _, pid = _setup_vertical_project(client, job_type="dev")
    contract_like = (
        "모바일 애플리케이션 외주 개발 용역 계약서\n"
        "프로젝트명: 워크브릿지 모바일 앱 구축\n"
        "발주자(이하 '갑'이라 한다)와 수급인(이하 '을'이라 한다)은 다음과 같이 계약을\n"
        "체결한다.\n"
        "제1조 (계약의 목적)\n"
        "본 계약은 권리와 의무를 규정함을 목적으로 한다.\n"
        "- iOS 및 Android 로그인 화면 개발 2026-12-18까지\n"
        "- API 연동 및 테스트 검수 2026-12-24까지\n"
    ).encode()
    res = owner.post(
        f"/api/v1/projects/{pid}/ai/extract-brief",
        files={"file": ("contract_brief.txt", contract_like, "text/plain")},
    )
    assert res.status_code == 201, res.text
    items = res.json()["items"]
    titles = [it["title"] for it in items]
    assert len(items) == 2
    assert all("체결한다" not in t and "제1조" not in t and "계약서" not in t for t in titles)
    assert all(it["rationale"] != it["title"] for it in items)


@pytest.mark.parametrize(
    "fraction", ["1% (10/1,000)", "1/100", "10/1000", "10/1%", "1.10/1", "1/10/1"]
)
def test_deadline_ignores_contract_penalty_ratios(fraction):
    ref = date(2026, 9, 1)
    assert ai_assist._parse_deadline_date(f'"을"이 납기를 지연할 경우 {fraction} 지체상금', ref) is None
    assert ai_assist._parse_deadline_date(f"지체상금 {fraction}, 납품 12/15까지", ref) == date(2026, 12, 15)


def test_extract_brief_rejoins_wrapped_contract_clauses_before_filtering(client, monkeypatch):
    owner, _, _, _, _, pid = _setup_vertical_project(client, job_type="dev")
    monkeypatch.setattr(ai_assist, "today", lambda: date(2026, 9, 1))
    text = (
        "모바일 애플리케이션 개발 용역 계약서\n"
        "제1조 (개발 범위)\n"
        "- 로그인 화면과\n"
        "비밀번호 재설정 화면 개발 12/15까지\n"
        "제2조 (지급 조건)\n"
        "개선 기능 및 디자인 작업에 관한 잔금은\n"
        '단, 검수 시 "갑"의 주관적 기준에 따라 지급한다.\n'
        "착수금 30%, 중도금 40%, 잔금 30%를 지급한다.\n"
        "제3조 (납기 지연)\n"
        '"을"이 납품을 지연할 경우 1% (10/1,000)\n'
        "지체상금을 공제한다.\n"
        "하자보수 기간은 최종 검수 완료일로부터 1년으로 한다.\n"
        "하자보수는 개발 결과물 검수 완료 후 1년간 제공한다.\n"
        "비밀유지 및 지식재산권 귀속에 관한 조건을 준수한다.\n"
        "디자인 결과물의 지식재산권은 발주자에게 귀속된다.\n"
    )
    draft = _ok(owner.post(f"/api/v1/projects/{pid}/ai/extract-brief", data={"source_text": text}), 201)
    assert [(item["title"], item["deadline"]) for item in draft["items"]] == [
        ("로그인 화면과 비밀번호 재설정 화면 개발 12/15까지", "2026-12-15")
    ]


def test_extract_brief_preserves_separate_chat_lines(client):
    owner, _, _, _, _, pid = _setup_vertical_project(client, job_type="dev")
    text = "로그인 화면 개발\n메인 시안 제작\n알림 설정 구현"
    draft = _ok(owner.post(f"/api/v1/projects/{pid}/ai/extract-brief", data={"source_text": text}), 201)
    assert [item["title"] for item in draft["items"]] == text.splitlines()


def test_extract_brief_rejoins_work_sentences_from_uploaded_pdf(client):
    owner, _, _, _, _, pid = _setup_vertical_project(client, job_type="design")
    response = owner.post(
        f"/api/v1/projects/{pid}/ai/extract-brief",
        files={"file": ("contract.pdf", SAMPLE.read_bytes(), "application/pdf")},
    )
    titles = [item["title"] for item in _ok(response, 201)["items"]]
    assert "브랜드 로고 및 브랜드 가이드 제작을 진행하며, 최종 납품 파일은 PDF 및 원본 파일로 한다." in titles
    assert all("잔금" not in title and "지급" not in title for title in titles)

