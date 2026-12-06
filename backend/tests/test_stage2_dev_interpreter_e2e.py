"""Stage 2 End-to-End vertical mastery tests: Developer & Interpreter (E5/E6/R1-R11)."""

from tests.test_client_service import P, actor, attachment, post, workspace


def _setup_vertical_project(client, *, job_type: str, specialty: str | None = None):
    f, fid = actor(client, f"{job_type}-f@example.com", "freelancer")
    c, cid = actor(client, f"{job_type}-c@example.com", "client")
    assert (
        f.patch(
            "/api/v1/users/me",
            json=dict(
                issuer_name="Pro Studio",
                issuer_contact="010-9999-0000",
                bank_name="Shinhan",
                bank_account="110-123-456",
            ),
        ).status_code
        == 200
    )
    w = workspace(c, "Client Org")
    proj_payload: dict[str, object] = dict(
        name=f"{job_type} project",
        new_client_name="Client Org",
        job_type=job_type,
        contract_amount="3000000",
        use_template=False,
    )
    if specialty:
        proj_payload["specialty"] = specialty
    pid = f.post("/api/v1/projects", json=proj_payload).json()["id"]
    inv = post(f, f"/projects/{pid}/connection-invitations", dict(email=f"{job_type}-c@example.com"))
    post(c, "/invitations/accept", dict(token=inv["token"], workspace_id=w))
    return f, fid, c, cid, w, pid


def test_stage2_developer_end_to_end_build_bug_change_handover_and_billing(client):
    f, _, c, _, _, pid = _setup_vertical_project(client, job_type="dev")

    # 1) Create deliverable + handover obligations with linked entitlements
    eng1 = f.post(
        f"/api/v1/projects/{pid}/engine/obligations",
        json=dict(
            kind="deliverable",
            title="결제 화면 빌드",
            acceptance_criteria="모바일/데스크톱 결제 성공",
            create_entitlement_amount="1500000",
        ),
    )
    assert eng1.status_code == 201
    deliv_ob_id = eng1.json()["obligations"][0]["id"]

    eng2 = f.post(
        f"/api/v1/projects/{pid}/engine/obligations",
        json=dict(
            kind="handover",
            title="저장소·배포 계정 인수인계",
            acceptance_criteria="Git/도메인/운영문서 인수 완료",
            create_entitlement_amount="1500000",
        ),
    )
    assert eng2.status_code == 201
    handover_ob_id = eng2.json()["obligations"][1]["id"]
    handover_ent_id = eng2.json()["entitlements"][1]["id"]

    # 2) Submit developer_preview + Delivery v1 linked to deliverable obligation
    preview = post(
        f,
        f"/projects/{pid}/professional-records",
        dict(
            kind="developer_preview",
            title="결제 빌드 v1.0",
            payload=dict(
                platform="web",
                delivery_mode="web_url",
                version="v1.0.0",
                preview_url="https://preview.example.com/v1",
                target_screen="/checkout",
                release_notes="1차 결제 화면",
                access_instructions="테스트 계정 별도 전달",
            ),
        ),
    )
    att = attachment(f, pid)
    v1 = post(
        f,
        f"/projects/{pid}/deliveries",
        dict(
            title="결제 빌드 납품",
            note="v1.0 확인 요청",
            attachment_ids=[att],
            professional_record_ids=[preview["id"]],
            obligation_id=deliv_ob_id,
        ),
    )

    # 3) Client reports an in-scope bug AND an out-of-scope feature request
    bug_ev = post(
        c,
        f"/versions/{v1['id']}/reviews",
        dict(
            kind="comment",
            body="Safari에서 결제 버튼이 겹칩니다",
            target_screen="/checkout",
            device="iPhone 15",
            browser="Safari",
        ),
    )
    feat_ev = post(
        c,
        f"/versions/{v1['id']}/reviews",
        dict(kind="comment", body="카카오페이 간편결제도 추가해 주세요", target_screen="/checkout"),
    )

    # 4) Developer classifies bug -> Task, new feature -> ChangeProposal (+600,000 KRW)
    bug_cls = f.post(
        f"/api/v1/projects/{pid}/engine/reviews/{bug_ev['id']}/classify",
        json=dict(classification="in_scope_bug", title="Safari 결제 버튼 레이아웃 수정"),
    )
    assert bug_cls.status_code == 201
    assert bug_cls.json()["task_id"] is not None

    feat_cls = f.post(
        f"/api/v1/projects/{pid}/engine/reviews/{feat_ev['id']}/classify",
        json=dict(
            classification="out_of_scope_change",
            title="카카오페이 간편결제 추가",
            amount_delta="600000",
            due_date_delta_days=2,
            reason="기존 계약 범위(일반 카드 결제) 외 신규 PG 연동",
        ),
    )
    assert feat_cls.status_code == 201
    cp_id = feat_cls.json()["change_proposal_id"]

    # Client accepts ChangeProposal -> ScopeVersion v2 + 600,000 eligible entitlement
    acc_cp = c.post(
        f"/api/v1/projects/{pid}/engine/change-proposals/{cp_id}/decide",
        json=dict(decision="accepted"),
    )
    assert acc_cp.status_code == 200
    assert any(
        e["kind"] == "extra_change" and e["amount"] == "600000" and e["eligibility_status"] == "eligible"
        for e in acc_cp.json()["entitlements"]
    )

    # Approve deliverable obligation + change obligation (only handover remains!)
    v2 = post(
        f,
        f"/projects/{pid}/deliveries",
        dict(
            title="결제 빌드 납품",
            note="v1.1 수정본",
            attachment_ids=[att],
            delivery_id=v1["delivery_id"],
        ),
    )
    assert c.post(P + f"/versions/{v2['id']}/reviews", json=dict(kind="approved")).status_code == 200
    change_ob_id = next(
        o["id"] for o in acc_cp.json()["obligations"] if "[변경 #1]" in o["title"]
    )
    v_chg = post(
        f,
        f"/projects/{pid}/deliveries",
        dict(title="카카오페이 납품", note="완료", attachment_ids=[att], obligation_id=change_ob_id),
    )
    assert c.post(P + f"/versions/{v_chg['id']}/reviews", json=dict(kind="approved")).status_code == 200

    # Work closure still blocked until handover is verified!
    assert (
        f.post(f"/api/v1/projects/{pid}/engine/close-work", json=dict(reason="normal")).status_code
        == 409
    )

    # 5) Handover rejects raw secrets, accepts clean record, client verify_fact unlocks billing & closure!
    bad_ho = f.post(
        P + f"/projects/{pid}/professional-records",
        json=dict(
            kind="handover",
            title="인수인계",
            payload=dict(
                repo_access="https://github.com/org/repo",
                hosting_owner="client@org.com password=secret123",
                ops_docs="README.md",
                maintenance_start="2026-12-25",
            ),
        ),
    )
    assert bad_ho.status_code == 422

    ho = post(
        f,
        f"/projects/{pid}/professional-records",
        dict(
            kind="handover",
            title="최종 배포·저장소 인수인계",
            payload=dict(
                obligation_id=handover_ob_id,
                repo_access="GitHub 조직 관리자 권한 이관 완료",
                hosting_owner="클라이언트 AWS 계정 이전 완료",
                ops_docs="운영·배포 가이드 PDF 첨부",
                maintenance_start="2026-12-25 (하자보수 30일)",
            ),
        ),
    )
    ho_sub = post(
        f,
        f"/projects/{pid}/professional-records/{ho['id']}/actions",
        dict(action="submit", expected_revision=1),
    )
    ho_ver = post(
        c,
        f"/projects/{pid}/professional-records/{ho['id']}/actions",
        dict(action="verify_fact", expected_revision=ho_sub["revision"]),
    )
    assert ho_ver["state"] == "verified"

    # Handover entitlement is now eligible -> 1-click draft & issue succeeds + work closure succeeds!
    ho_draft = f.post(
        f"/api/v1/projects/{pid}/engine/entitlements/{handover_ent_id}/draft-invoice", json={}
    )
    assert ho_draft.status_code == 201
    assert (
        f.post(
            f"/api/v1/invoices/{ho_draft.json()['id']}/issue",
            json={},
            headers={"Idempotency-Key": "dev-ho-issue-001"},
        ).status_code
        == 200
    )
    closed = f.post(f"/api/v1/projects/{pid}/engine/close-work", json=dict(reason="normal"))
    assert closed.status_code == 200
    assert closed.json()["states"]["lifecycle"] == "work_closed"


def test_stage2_interpreter_zero_reentry_split_verify_and_overcap_billing(client):
    f, _, budget_lead, _, w, pid = _setup_vertical_project(
        client, job_type="translation", specialty="interpretation"
    )
    field_coord, fcid = actor(client, "field-coord@example.com", "client")

    # Add field coordinator with ONLY can_review (NO can_terms, NO can_finance!)
    inv = post(
        budget_lead,
        f"/workspaces/{w}/invitations",
        dict(email="field-coord@example.com", role="member"),
    )
    post(field_coord, "/invitations/accept", dict(token=inv["token"]))
    assert (
        budget_lead.post(
            P + f"/projects/{pid}/members",
            json=dict(user_id=fcid, can_finance=False, can_review=True, can_terms=False, approver=False),
        ).status_code
        == 200
    )

    # 1) Save agreed rate_plan once on ScopeVersion (zero re-entry later!)
    rp = f.put(
        f"/api/v1/projects/{pid}/engine/rate-plan",
        json=dict(
            rate_plan=dict(
                included_minutes=120,
                overtime_unit_minutes=30,
                overtime_unit_rate=150000,
                overtime_cap_minutes=60,
            )
        ),
    )
    assert rp.status_code == 200

    # 2) Session 1 (within cap): submit ONLY time + break + description -> server pulls rate_plan!
    s1 = post(
        f,
        f"/projects/{pid}/professional-records",
        dict(
            kind="interpreter_session",
            title="1회차 기조연설 동시통역",
            payload=dict(
                starts_at="2026-12-06T10:00:00+09:00",
                ends_at="2026-12-06T12:42:00+09:00",
                break_minutes="10",
                description="질의응답 연장으로 32분 초과",
            ),
        ),
    )
    assert s1["payload"]["actual_minutes"] == "152"
    assert s1["payload"]["extra_minutes"] == "32"
    assert s1["payload"]["overtime_units"] == "2"
    assert s1["payload"]["within_cap_amount"] == "300000"
    assert s1["payload"]["over_cap_amount"] == "0"
    assert s1["payload"]["requires_cost_approval"] == "false"

    s1_sub = post(
        f,
        f"/projects/{pid}/professional-records/{s1['id']}/actions",
        dict(action="submit", expected_revision=1),
    )

    # Field coordinator sees session with financial rates masked and verifies fact!
    fc_list = field_coord.get(P + f"/projects/{pid}/professional-records").json()
    assert len(fc_list["records"]) == 1
    assert "overtime_rate" not in fc_list["records"][0]["payload"]
    assert "extra_amount" not in fc_list["records"][0]["payload"]

    s1_ver = post(
        field_coord,
        f"/projects/{pid}/professional-records/{s1['id']}/actions",
        dict(action="verify_fact", expected_revision=s1_sub["revision"], note="현장 종료 시각 확인"),
    )
    assert s1_ver["state"] == "verified"

    # Within-cap overtime entitlement (300,000) is IMMEDIATELY eligible for 1-click invoice!
    eng_s1 = f.get(f"/api/v1/projects/{pid}/engine").json()
    ot1 = next(e for e in eng_s1["entitlements"] if e["professional_record_id"] == s1["id"])
    assert ot1["amount"] == "300000"
    assert ot1["eligibility_status"] == "eligible"
    d1 = f.post(f"/api/v1/projects/{pid}/engine/entitlements/{ot1['id']}/draft-invoice", json={})
    assert d1.status_code == 201
    assert (
        f.post(
            f"/api/v1/invoices/{d1.json()['id']}/issue",
            json={},
            headers={"Idempotency-Key": "int-ot1-issue-01"},
        ).status_code
        == 200
    )

    # 3) Session 2 (over cap: 195m actual -> +75m > 60m cap -> 300k within cap + 150k over cap!)
    s2 = post(
        f,
        f"/projects/{pid}/professional-records",
        dict(
            kind="interpreter_session",
            title="2회차 패널토론 통역",
            payload=dict(
                starts_at="2026-12-06T14:00:00+09:00",
                ends_at="2026-12-06T17:25:00+09:00",
                break_minutes="10",
                description="패널 토론 연장으로 상한 15분 초과",
            ),
        ),
    )
    assert s2["payload"]["actual_minutes"] == "195"
    assert s2["payload"]["extra_minutes"] == "75"
    assert s2["payload"]["within_cap_amount"] == "300000"
    assert s2["payload"]["over_cap_minutes"] == "15"
    assert s2["payload"]["over_cap_amount"] == "150000"
    assert s2["payload"]["requires_cost_approval"] == "true"

    s2_sub = post(
        f,
        f"/projects/{pid}/professional-records/{s2['id']}/actions",
        dict(action="submit", expected_revision=1),
    )
    post(
        field_coord,
        f"/projects/{pid}/professional-records/{s2['id']}/actions",
        dict(action="verify_fact", expected_revision=s2_sub["revision"]),
    )

    eng_s2 = f.get(f"/api/v1/projects/{pid}/engine").json()
    s2_ents = [e for e in eng_s2["entitlements"] if e["professional_record_id"] == s2["id"]]
    within_e = next(e for e in s2_ents if e["change_proposal_id"] is None)
    over_e = next(e for e in s2_ents if e["change_proposal_id"] is not None)
    assert within_e["amount"] == "300000" and within_e["eligibility_status"] == "eligible"
    assert over_e["amount"] == "150000" and over_e["eligibility_status"] == "blocked"
    assert over_e["block_reasons"][0]["code"] == "overtime_cap_unapproved"

    # Field coordinator (can_terms=False) is BLOCKED from approving over-cap cost!
    cp_id = over_e["change_proposal_id"]
    assert (
        field_coord.post(
            f"/api/v1/projects/{pid}/engine/change-proposals/{cp_id}/decide",
            json=dict(decision="accepted"),
        ).status_code
        == 403
    )

    # Budget lead (can_terms=True) approves over-cap cost -> 150k entitlement becomes eligible!
    acc_over = budget_lead.post(
        f"/api/v1/projects/{pid}/engine/change-proposals/{cp_id}/decide",
        json=dict(decision="accepted"),
    )
    assert acc_over.status_code == 200
    over_after = next(e for e in acc_over.json()["entitlements"] if e["id"] == over_e["id"])
    assert over_after["eligibility_status"] == "eligible"

    d2 = f.post(f"/api/v1/projects/{pid}/engine/entitlements/{over_e['id']}/draft-invoice", json={})
    assert d2.status_code == 201
    assert (
        f.post(
            f"/api/v1/invoices/{d2.json()['id']}/issue",
            json={},
            headers={"Idempotency-Key": "int-ot2-issue-01"},
        ).status_code
        == 200
    )
