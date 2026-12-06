"""Stage 3 tests: Remaining 4 verticals, Unified Action Queue, and Event-Driven HITL AI."""

from app.api.routes.public import get_write_limiter
from tests.test_client_service import P, attachment, post
from tests.test_sharing import anon, pub
from tests.test_stage2_dev_interpreter_e2e import _setup_vertical_project


def test_stage3_design_revision_to_change_proposal_and_billing(client):
    f, _, c, _, _, pid = _setup_vertical_project(client, job_type="design")

    assert f.patch(f"/api/v1/projects/{pid}", json=dict(included_revisions=1)).status_code == 200
    token = f.post(f"/api/v1/projects/{pid}/share-link").json()["token"]
    get_write_limiter().reset()
    visitor = anon(client)

    r1 = visitor.post(
        pub(token, "/revision-requests"),
        json=dict(requester_name="고객 담당자", body="메인 배너 폰트 크기 조정"),
    )
    assert r1.status_code == 201, r1.text
    r2 = visitor.post(
        pub(token, "/revision-requests"),
        json=dict(requester_name="고객 담당자", body="서브 페이지 전체 레이아웃 리뉴얼 추가"),
    )
    assert r2.status_code == 201, r2.text
    rev_id = r2.json()["id"]

    # Convert over-limit revision into a formal ChangeProposal
    cp = f.post(
        f"/api/v1/projects/{pid}/engine/revisions/{rev_id}/propose-change",
        json=dict(
            title="서브 페이지 리뉴얼 추가 수정",
            amount_delta="450000",
            due_date_delta_days=3,
            reason="포함 수정 1회 초과 및 레이아웃 재설계",
        ),
    )
    assert cp.status_code == 201, cp.text
    prop = cp.json()["engine"]["change_proposals"][0]
    assert prop["source_kind"] == "revision_request"
    assert prop["source_id"] == rev_id
    assert prop["counts_as_revision"] is True
    assert prop["status"] == "proposed"

    # Client accepts change -> active ScopeVersion advances & eligible entitlement is projected
    dec = c.post(
        f"/api/v1/projects/{pid}/engine/change-proposals/{prop['id']}/decide",
        json=dict(decision="accepted"),
    )
    assert dec.status_code == 200, dec.text
    ents = dec.json()["entitlements"]
    extra_ents = [e for e in ents if e["kind"] == "extra_change"]
    assert len(extra_ents) == 1
    assert extra_ents[0]["amount"] == "450000"
    assert extra_ents[0]["eligibility_status"] == "eligible"


def test_stage3_photo_overage_auto_pricing_from_rate_plan(client):
    f, _, c, _, _, pid = _setup_vertical_project(client, job_type="photography")

    assert f.patch(f"/api/v1/projects/{pid}", json=dict(included_shots=2)).status_code == 200
    assert f.get(f"/api/v1/projects/{pid}/engine").status_code == 200
    assert (
        f.put(
            f"/api/v1/projects/{pid}/engine/rate-plan",
            json=dict(rate_plan=dict(extra_shot_unit_price=35000)),
        ).status_code
        == 200
    )

    cat = f.put(
        f"/api/v1/projects/{pid}/photo-sources",
        json=dict(raw="A/IMG_0001.jpg\nA/IMG_0002.jpg\nA/IMG_0003.jpg\nA/IMG_0004.jpg"),
    )
    assert cat.status_code == 200, cat.text
    token = f.post(f"/api/v1/projects/{pid}/share-link").json()["token"]
    get_write_limiter().reset()
    visitor = anon(client)

    sub = visitor.post(
        pub(token, "/selections"),
        json=dict(
            raw="1, 2, 3, 4",
            requester_name="고객 담당자",
            note="4컷 모두 보정 부탁드려요",
            confirm_overage=True,
        ),
    )
    assert sub.status_code == 201, sub.text
    sel_id = sub.json()["current"]["id"]

    # Propose overage using rate_plan (no unit_price override needed: 2 * 35,000 = 70,000)
    ov = f.post(
        f"/api/v1/projects/{pid}/engine/photo-selections/{sel_id}/propose-overage",
        json=dict(due_date_delta_days=2, reason="기본 2컷 초과 2컷 추가 보정"),
    )
    assert ov.status_code == 201, ov.text
    assert ov.json()["overage_cuts"] == 2
    assert ov.json()["amount_delta"] == "70000"
    prop = ov.json()["engine"]["change_proposals"][0]
    assert prop["source_kind"] == "photo_overage"
    assert prop["amount_delta"] == "70000"

    # Client accepts -> eligible extra entitlement 70,000
    dec = c.post(
        f"/api/v1/projects/{pid}/engine/change-proposals/{prop['id']}/decide",
        json=dict(decision="accepted"),
    )
    assert dec.status_code == 200
    extra = [e for e in dec.json()["entitlements"] if e["kind"] == "extra_change"]
    assert len(extra) == 1
    assert extra[0]["amount"] == "70000"
    assert extra[0]["eligibility_status"] == "eligible"


def test_stage3_education_overtime_and_consulting_advisory_ledger(client):
    # 1) Education delivery_log verify_fact -> automatic overtime_verified entitlement
    fe, _, ce, _, _, edu_pid = _setup_vertical_project(client, job_type="education")
    lesson = post(
        fe,
        f"/projects/{edu_pid}/professional-records",
        dict(
            kind="lesson",
            title="기업 워크숍 2회차",
            payload=dict(
                starts_at="2026-12-06T14:00:00+09:00",
                ends_at="2026-12-06T16:00:00+09:00",
                location="본사 대회의실",
                topic="AI 자동화 실습",
                preparation="노트북 지참",
            ),
        ),
    )
    edu_rec = post(
        fe,
        f"/projects/{edu_pid}/professional-records",
        dict(
            kind="delivery_log",
            title="기업 워크숍 2회차 진행 기록",
            payload=dict(
                lesson_id=lesson["id"],
                actual_minutes="180",
                extra_minutes="60",
                extra_amount="250000",
                vat="excluded",
                reason="실습 Q&A 1시간 연장 진행",
            ),
        ),
    )
    edu_sub = post(
        fe,
        f"/projects/{edu_pid}/professional-records/{edu_rec['id']}/actions",
        dict(action="submit", expected_revision=edu_rec["revision"]),
    )
    v_edu = post(
        ce,
        f"/projects/{edu_pid}/professional-records/{edu_rec['id']}/actions",
        dict(action="verify_fact", note="연장 1시간 현장 확인 완료", expected_revision=edu_sub["revision"]),
    )
    assert v_edu["state"] == "verified"
    edu_eng = fe.get(f"/api/v1/projects/{edu_pid}/engine").json()
    ot_ents = [e for e in edu_eng["entitlements"] if e["kind"] == "overtime_verified"]
    assert len(ot_ents) == 1
    assert ot_ents[0]["amount"] == "250000"
    assert ot_ents[0]["eligibility_status"] == "eligible"

    # 2) Consulting advisory ledger + overage ChangeProposal on verify_fact
    fc, _, cc, _, _, con_pid = _setup_vertical_project(client, job_type="consulting")
    assert fc.get(f"/api/v1/projects/{con_pid}/engine").status_code == 200
    assert (
        fc.put(
            f"/api/v1/projects/{con_pid}/engine/rate-plan",
            json=dict(rate_plan=dict(included_sessions=2, included_minutes=120)),
        ).status_code
        == 200
    )

    adv_used = post(
        fc,
        f"/projects/{con_pid}/professional-records",
        dict(
            kind="advisory",
            title="1차 전략 자문",
            payload=dict(
                entry_type="usage",
                minutes="60",
                sessions="1",
                amount="0",
                vat="excluded",
                description="기본 포함 1회 사용",
            ),
        ),
    )
    post(
        fc,
        f"/projects/{con_pid}/professional-records/{adv_used['id']}/actions",
        dict(action="submit", expected_revision=adv_used["revision"]),
    )
    adv_extra = post(
        fc,
        f"/projects/{con_pid}/professional-records",
        dict(
            kind="advisory",
            title="긴급 IR 자문 (추가)",
            payload=dict(
                entry_type="extra",
                minutes="90",
                sessions="1",
                amount="400000",
                vat="excluded",
                description="포함 횟수 외 추가 자문",
            ),
        ),
    )
    adv_sub = post(
        fc,
        f"/projects/{con_pid}/professional-records/{adv_extra['id']}/actions",
        dict(action="submit", expected_revision=adv_extra["revision"]),
    )
    post(
        cc,
        f"/projects/{con_pid}/professional-records/{adv_extra['id']}/actions",
        dict(action="verify_fact", note="추가 자문 진행 확인", expected_revision=adv_sub["revision"]),
    )
    con_eng = fc.get(f"/api/v1/projects/{con_pid}/engine").json()
    ledger = con_eng["advisory_ledger"]
    assert ledger["allowance_sessions"] == 2
    assert ledger["used_sessions"] == 1
    assert ledger["remaining_sessions"] == 1
    assert ledger["overage_sessions"] == 1
    assert ledger["used_minutes"] == 150
    props = [p for p in con_eng["change_proposals"] if p["source_kind"] == "advisory_overage"]
    assert len(props) == 1
    assert props[0]["amount_delta"] == "400000"


def test_stage3_unified_action_queue_and_hitl_ai_lifecycle(client):
    f, _, c, _, _, pid = _setup_vertical_project(client, job_type="dev")

    e1 = f.post(
        f"/api/v1/projects/{pid}/engine/obligations",
        json=dict(kind="material", title="브랜드 가이드 및 로고 파일"),
    )
    assert e1.status_code == 201
    mat_id = e1.json()["obligations"][0]["id"]

    e2 = f.post(
        f"/api/v1/projects/{pid}/engine/obligations",
        json=dict(
            kind="deliverable",
            title="결제 페이지 개발",
            create_entitlement_amount="1500000",
        ),
    )
    assert e2.status_code == 201
    deliv_ob_id = e2.json()["obligations"][1]["id"]

    # Client sees material_request in unified action queue; reading twice never clears it
    q_c1 = c.get(f"{P}/action-queue").json()
    q_c2 = c.get(f"{P}/action-queue").json()
    assert any(it["category"] == "material_request" and it["target_id"] == mat_id for it in q_c1)
    assert len(q_c1) == len(q_c2)

    # Client submits material -> disappears from client queue, appears in freelancer queue
    assert (
        c.post(
            f"/api/v1/projects/{pid}/engine/obligations/{mat_id}/submit-material",
            json=dict(note="로고 SVG 링크 전달"),
        ).status_code
        == 200
    )
    q_c3 = c.get(f"{P}/action-queue").json()
    assert not any(it["category"] == "material_request" and it["target_id"] == mat_id for it in q_c3)
    q_f1 = f.get(f"{P}/action-queue").json()
    assert any(it["category"] == "material_sufficiency" and it["target_id"] == mat_id for it in q_f1)

    # Freelancer confirms material sufficient -> clears from freelancer queue
    assert (
        f.post(
            f"/api/v1/projects/{pid}/engine/obligations/{mat_id}/confirm-material",
            json=dict(decision="sufficient", note="확인 완료"),
        ).status_code
        == 200
    )
    q_f2 = f.get(f"{P}/action-queue").json()
    assert not any(it["category"] == "material_sufficiency" and it["target_id"] == mat_id for it in q_f2)

    # Submit delivery + client leaves mixed in-scope & out-of-scope feedback
    att = attachment(f, pid)
    deliv = post(
        f,
        f"/projects/{pid}/deliveries",
        dict(
            title="결제 페이지 납품",
            note="v1.0",
            attachment_ids=[att],
            obligation_id=deliv_ob_id,
        ),
    )
    vid = deliv["id"]
    post(
        c,
        f"/versions/{vid}/reviews",
        dict(kind="comment", body="버튼 정렬 미세 수정"),
    )
    post(
        c,
        f"/versions/{vid}/reviews",
        dict(kind="changes", body="간편결제 연동 추가 부탁드립니다"),
    )

    # Event-driven HITL AI: default consent OFF -> deterministic rule_fallback, 0 external calls
    gen = f.post(
        f"/api/v1/projects/{pid}/ai/drafts/generate",
        json=dict(event_kind="feedback_scope_triage"),
    )
    assert gen.status_code == 201, gen.text
    draft = gen.json()
    assert draft["mode"] == "rule_fallback"
    assert draft["status"] == "suggested"
    assert len(draft["citations"]) >= 2
    classes = {it["classification"] for it in draft["items"]}
    assert "in_scope_task" in classes
    assert "out_of_scope_change" in classes

    gen_report = f.post(
        f"/api/v1/projects/{pid}/ai/drafts/generate",
        json=dict(event_kind="schedule_status_report"),
    )
    assert gen_report.status_code == 201
    report_draft_id = gen_report.json()["id"]

    # Edit and apply triage draft -> creates Task + proposed ChangeProposal (NEVER auto-accepted!)
    assert (
        f.patch(
            f"/api/v1/projects/{pid}/ai/drafts/{draft['id']}",
            json=dict(status="edited", summary="사람이 검토 완료한 분류 초안"),
        ).status_code
        == 200
    )
    applied = f.post(
        f"/api/v1/projects/{pid}/ai/drafts/{draft['id']}/apply",
        json=dict(selected_item_ids=[it["id"] for it in draft["items"]]),
    )
    assert applied.status_code == 200, applied.text
    assert len(applied.json()["created_task_ids"]) == 1
    assert len(applied.json()["created_change_proposal_ids"]) == 1
    prop_id = applied.json()["created_change_proposal_ids"][0]

    # Verify AI did NOT auto-accept the ChangeProposal; client sees it in action queue
    q_c_cp = c.get(f"{P}/action-queue").json()
    assert any(it["category"] == "change_proposal" and it["target_id"] == prop_id for it in q_c_cp)

    # Client accepts ChangeProposal -> ScopeVersion advances -> older unapplied draft becomes STALE!
    assert (
        c.post(
            f"/api/v1/projects/{pid}/engine/change-proposals/{prop_id}/decide",
            json=dict(decision="accepted"),
        ).status_code
        == 200
    )
    listed = f.get(f"/api/v1/projects/{pid}/ai/drafts").json()
    assert listed["ai_external_enabled"] is False
    assert listed["ai_calls_used"] == 0
    stale_row = next(d for d in listed["drafts"] if d["id"] == report_draft_id)
    assert stale_row["status"] == "stale"

    stale_apply = f.post(
        f"/api/v1/projects/{pid}/ai/drafts/{report_draft_id}/apply",
        json=dict(),
    )
    assert stale_apply.status_code == 409
    assert stale_apply.json()["error"]["code"] == "ai_draft_stale"

    s_upd = f.put(
        f"/api/v1/projects/{pid}/ai/settings",
        json=dict(ai_external_enabled=True, ai_call_budget=15),
    )
    assert s_upd.status_code == 200
    assert s_upd.json()["ai_external_enabled"] is True
    assert s_upd.json()["ai_call_budget"] == 15

    bill_exp = f.post(
        f"/api/v1/projects/{pid}/ai/drafts/generate",
        json=dict(event_kind="billing_readiness_explain"),
    )
    assert bill_exp.status_code == 201
    assert len(bill_exp.json()["items"]) >= 1


def test_stage3_ai_assist_real_llm_pii_masking_and_fallback(client, monkeypatch):
    from app.analysis.llm import LlmResult, LlmTransientError
    from app.services import ai_assist

    # 1) PII masking unit check
    raw = (
        "연락처 010-1234-5678 / test@client.kr / 주민 900101-1234567 / "
        "사업자 123-45-67890 / 계좌 110-123-456789"
    )
    masked = ai_assist.mask_pii(raw)
    assert "010-1234-5678" not in masked
    assert "test@client.kr" not in masked
    assert "900101-1234567" not in masked
    assert "123-45-67890" not in masked
    assert "110-123-456789" not in masked

    f, _, c, _, _, pid = _setup_vertical_project(client, job_type="dev")
    e = f.post(
        f"/api/v1/projects/{pid}/engine/obligations",
        json=dict(kind="deliverable", title="메인 페이지 개발", create_entitlement_amount="1000000"),
    ).json()
    ob_id = e["obligations"][0]["id"]
    att = attachment(f, pid)
    deliv = post(
        f,
        f"/projects/{pid}/deliveries",
        dict(title="메인 v1", note="초안", attachment_ids=[att], obligation_id=ob_id),
    )
    post(
        c,
        f"/versions/{deliv['id']}/reviews",
        dict(kind="changes", body="다국어 지원도 넣어주세요. 담당자 kim@corp.co.kr 010-9876-5432"),
    )

    # Enable external AI with budget=1
    assert (
        f.put(
            f"/api/v1/projects/{pid}/ai/settings",
            json=dict(ai_external_enabled=True, ai_call_budget=1),
        ).status_code
        == 200
    )

    # 2) Mock real provider success -> verify PII masked in prompt, mode='llm', ai_calls_used=1
    captured_prompts: list[str] = []

    class StubProvider:
        provider = "gemini"
        model_id = "gemini-2.5-flash"

        def generate_json(self, system, user, schema, max_output_tokens):
            captured_prompts.append(user)
            return LlmResult(
                data=dict(
                    summary="LLM이 분석한 피드백 분류 요약입니다.",
                    items=[
                        dict(
                            title="다국어 지원 신규 범위 협의",
                            classification="out_of_scope_change",
                            rationale="최초 합의 범위에 포함되지 않은 다국어 기능입니다.",
                            source_ref="메인 v1",
                        )
                    ],
                ),
                model_id=self.model_id,
                input_tokens=120,
                output_tokens=64,
            )

    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: StubProvider())
    res_llm = f.post(
        f"/api/v1/projects/{pid}/ai/drafts/generate",
        json=dict(event_kind="feedback_scope_triage"),
    )
    assert res_llm.status_code == 201, res_llm.text
    body_llm = res_llm.json()
    assert body_llm["mode"] == "llm"
    assert body_llm["summary"] == "LLM이 분석한 피드백 분류 요약입니다."
    assert body_llm["items"][0]["classification"] == "out_of_scope_change"
    assert len(captured_prompts) == 1
    assert "kim@corp.co.kr" not in captured_prompts[0]
    assert "010-9876-5432" not in captured_prompts[0]
    assert "[이메일]" in captured_prompts[0]
    assert "[연락처]" in captured_prompts[0]

    # Budget is now 1/1 -> next call must NOT hit LLM and must fall back cleanly
    res_budget = f.post(
        f"/api/v1/projects/{pid}/ai/drafts/generate",
        json=dict(event_kind="feedback_scope_triage"),
    )
    assert res_budget.status_code == 201
    assert res_budget.json()["mode"] == "rule_fallback"
    assert len(captured_prompts) == 1

    # 3) Increase budget & simulate transient LLM failure -> graceful rule_fallback, budget not consumed
    assert (
        f.put(
            f"/api/v1/projects/{pid}/ai/settings",
            json=dict(ai_external_enabled=True, ai_call_budget=5),
        ).status_code
        == 200
    )

    class FailingProvider:
        provider = "gemini"
        model_id = "gemini-2.5-flash"

        def generate_json(self, system, user, schema, max_output_tokens):
            raise LlmTransientError("rate limited", "llm_rate_limited")

    monkeypatch.setattr(ai_assist, "_resolve_ai_provider", lambda _user: FailingProvider())
    res_fb = f.post(
        f"/api/v1/projects/{pid}/ai/drafts/generate",
        json=dict(event_kind="feedback_scope_triage"),
    )
    assert res_fb.status_code == 201
    assert res_fb.json()["mode"] == "rule_fallback"
    assert f.get(f"/api/v1/projects/{pid}/ai/drafts").json()["ai_calls_used"] == 1
