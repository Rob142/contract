"""Stage 1 Core Transaction Engine tests (A2/B2/R1-R11, A-T01~05, B-T01~07)."""

from datetime import date, timedelta
from decimal import Decimal

import pytest

from tests.test_client_service import (
    PROFILE,
    P,
    actor,
    connected,
    delivery,
    post,
    published_portfolio,
    workspace,
)
from tests.test_invoices import confirmed_contract, key

QUOTE_40_30_30 = dict(
    amount="6000000",
    vat="excluded",
    scope="랜딩 페이지 + 예약/결제 UI 개발",
    deliverables="1차: 랜딩·예약 UI\n2차: 결제 연동 및 최종 배포",
    exclusions="외부 PG 심사 대행 제외",
    revisions=2,
    due_date="2026-12-22",
    client_due_date="2026-12-08",
    payment="40/30/30",
    rights="상업적 사용권",
    originals="Git 저장소 이관",
)


def _setup_quote_project(client, payment: str = "40/30/30"):
    f, fid = actor(client, "eng-f@example.com", "freelancer")
    c, cid = actor(client, "eng-c@example.com", "client")
    # Set freelancer issuer info for invoice issuing
    assert (
        f.patch(
            "/api/v1/users/me",
            json=dict(
                issuer_name="Studio F",
                issuer_contact="010-1234-5678",
                bank_name="KB",
                bank_account="111-222-333",
            ),
        ).status_code
        == 200
    )
    w = workspace(c, "Mono Corp")
    published_portfolio(f)
    assert f.put(P + "/profile", json={**PROFILE, "published": True}).status_code == 200
    inq = post(
        c,
        f"/workspaces/{w}/inquiries",
        dict(
            freelancer_id=fid,
            title="Web Revamp",
            purpose="Rebrand",
            scope="Full site",
            deliverables="2 milestones",
            budget="6000000",
            send=True,
        ),
    )
    quoted = post(f, f"/inquiries/{inq['id']}/quotes", {**QUOTE_40_30_30, "payment": payment})
    qid = quoted["quotes"][0]["id"]
    rev = quoted["quotes"][0]["preparation"]["readiness_revision"]
    acc = post(c, f"/quotes/{qid}/accept", dict(readiness_revision=rev))
    pid = acc["project_id"]
    att = f.post(
        f"/api/v1/projects/{pid}/attachments/link",
        json=dict(title="Build v1", kind="deliverable", url="https://example.com/v1"),
    ).json()["id"]
    return f, fid, c, cid, w, pid, att


def test_quote_invoice_is_credited_when_contract_is_linked(client):
    freelancer, _, customer, _, _, project_id, _ = _setup_quote_project(client)
    deposit = freelancer.get(f"/api/v1/projects/{project_id}/engine").json()["entitlements"][0]
    invoice = freelancer.post(
        f"/api/v1/projects/{project_id}/engine/entitlements/{deposit['id']}/draft-invoice",
        json={},
    )
    assert invoice.status_code == 201, invoice.text
    invoice_id = invoice.json()["id"]
    issued = freelancer.post(f"/api/v1/invoices/{invoice_id}/issue", json={}, headers=key())
    assert issued.status_code == 200, issued.text
    pdf = customer.get(f"{P}/projects/{project_id}/invoices/{invoice_id}/pdf")
    assert pdf.status_code == 200 and pdf.headers["content-type"] == "application/pdf"
    outsider, _ = actor(client, "eng-outsider@example.com", "client")
    assert outsider.get(f"{P}/projects/{project_id}/invoices/{invoice_id}/pdf").status_code == 404

    contract_id = confirmed_contract(freelancer, amount="6000000", terms="선금 50%, 잔금 50%")
    draft = freelancer.post(f"/api/v1/contracts/{contract_id}/project-draft").json()
    linked = freelancer.post(
        f"/api/v1/contracts/{contract_id}/project",
        json=dict(
            project_id=project_id,
            name=draft["name"],
            job_type=draft["job_type"],
            start_date=draft["start_date"],
            due_date=draft["due_date"],
            contract_amount=draft["contract_amount"],
            payment_terms=[
                {k: term[k] for k in ("stage", "label", "ratio", "amount", "requirement")}
                for term in draft["payment_terms"]
            ],
        ),
        headers=key(),
    )
    assert linked.status_code == 200, linked.text
    candidates = freelancer.get(f"/api/v1/projects/{project_id}/billing-candidates").json()
    terms = candidates["payment_terms"]
    assert terms[0]["billed_amount"] == "2400000"
    assert terms[0]["carried_amount"] == "2400000"
    assert terms[0]["remaining_amount"] == "600000"
    old_milestone = next(ent for ent in candidates["entitlements"] if ent["amount"] == "1800000")
    assert old_milestone["eligibility_status"] == "blocked"
    assert any(reason["code"] == "quote_replaced_by_contract" for reason in old_milestone["block_reasons"])
    detail = freelancer.get(f"/api/v1/projects/{project_id}").json()
    assert detail["payment_terms"][0]["billed_amount"] == "2400000"

    duplicate = freelancer.post(
        "/api/v1/invoices",
        json=dict(
            project_id=project_id,
            title="중복 선금",
            due_date=(date.today() + timedelta(days=7)).isoformat(),
            items=[dict(
                kind="payment_stage",
                description="선금",
                unit_price="3000000",
                payment_term_id=terms[0]["payment_term_id"],
                basis_confirmed=True,
            )],
        ),
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "over_billed"


def test_accepted_quote_uses_explicit_won_payment_stages(client):
    freelancer, _, _, _, _, project_id, _ = _setup_quote_project(
        client, payment="착수 시 2,400,000원, 최종 승인 후 3,600,000원"
    )
    from app.services.deal_engine import _parse_amount_splits

    assert _parse_amount_splits(
        "착수 시 2,400,000원, 최종 승인 후 3,600,000원", Decimal("6000000")
    ) == [("착수 시", Decimal("2400000")), ("최종 승인 후", Decimal("3600000"))]
    assert _parse_amount_splits("착수 시 2,400,000원, 잔금 3,000,000원", Decimal("6000000")) == []
    entitlements = freelancer.get(f"/api/v1/projects/{project_id}/engine").json()["entitlements"]
    assert [(ent["label"], ent["kind"], ent["amount"]) for ent in entitlements] == [
        ("착수 시", "deposit", "2400000"),
        ("최종 승인 후", "milestone_approval", "3600000"),
    ]


@pytest.mark.parametrize("permission", ["can_review", "can_terms"])
def test_approver_permissions_cannot_be_revoked(client, permission):
    _, _, approver, approver_id, _, pid = connected(client)
    members_url = f"{P}/projects/{pid}/members"
    before = approver.get(members_url).json()
    assert any(
        row["id"] == approver_id and row["approver"] and row["can_review"] and row["can_terms"]
        for row in before
    )
    body = dict(can_review=True, can_terms=True, can_finance=True, approver=True)
    body[permission] = False

    response = approver.patch(f"/api/v1/projects/{pid}/engine/members/{approver_id}/permissions", json=body)

    assert response.status_code == 409, response.text
    error = response.json()["error"]
    assert error["code"] == "approver_permission_locked"
    assert error["message"] == (
        "최종 승인자는 검수·조건 합의 권한을 해제할 수 없습니다. 먼저 다른 담당자로 최종 승인자를 변경하세요."
    )
    assert approver.get(members_url).json() == before


def test_material_judgment_preserves_latest_client_note(client):
    f, _, c, _, w, pid, _ = _setup_quote_project(client)
    engine_url = f"/api/v1/projects/{pid}/engine"
    material_id = f.get(engine_url).json()["obligations"][0]["id"]
    url = f"{engine_url}/obligations/{material_id}"

    def submit(note):
        response = c.post(f"{url}/submit-material", json={"note": note})
        assert response.status_code == 200, response.text
        return response.json()["obligations"][0]["material_note"]

    def confirm(decision, note=""):
        response = f.post(f"{url}/confirm-material", json={"decision": decision, "note": note})
        assert response.status_code == 200, response.text
        return response.json()["obligations"][0]["material_note"]

    requests = c.get(f"{P}/action-queue").json()
    request = next(row for row in requests if row["category"] == "material_request")
    assert request["href"] == f"/client/projects/{pid}?workspace={w}&engine=obligations"
    assert submit("브리프 v2 · 로고 추가") == "브리프 v2 · 로고 추가"
    confirmations = f.get(f"{P}/action-queue").json()
    confirmation = next(row for row in confirmations if row["category"] == "material_sufficiency")
    assert confirmation["href"] == f"/projects/{pid}?engine=obligations"
    assert confirm("needs_more", "로고 원본 필요") == "브리프 v2 · 로고 추가 | 판정: 로고 원본 필요"
    assert confirm("sufficient", "확인 완료") == "브리프 v2 · 로고 추가 | 판정: 확인 완료"
    readback = c.get(engine_url)
    assert readback.json()["obligations"][0]["material_note"] == "브리프 v2 · 로고 추가 | 판정: 확인 완료"
    assert confirm("sufficient") == "브리프 v2 · 로고 추가"
    assert submit("브리프 v3") == "브리프 v3"
    assert confirm("sufficient", "확인 완료") == "브리프 v3 | 판정: 확인 완료"
    assert submit("") == ""
    assert confirm("sufficient", "초기 확인") == "판정: 초기 확인"
    assert confirm("sufficient", "최종 확인") == "판정: 최종 확인"


def test_billing_block_reason_localizes_obligation_status(client):
    f, _, c, _, _, pid, att = _setup_quote_project(client)
    engine_url = f"/api/v1/projects/{pid}/engine"
    engine = f.get(engine_url).json()
    obligation = engine["obligations"][1]
    entitlement_id = engine["entitlements"][1]["id"]

    def check_reason(status, label):
        candidate = next(
            row for row in f.get(f"/api/v1/projects/{pid}/billing-candidates").json()["entitlements"]
            if row["entitlement_id"] == entitlement_id
        )
        reason = candidate["block_reasons"][0]
        assert reason["code"] == "obligation_not_approved"
        assert f"(현재: {label})" in reason["message"]
        assert status not in reason["message"]

    check_reason("pending", "대기 중")
    version = post(
        f,
        f"/projects/{pid}/deliveries",
        dict(title="1차 납품", attachment_ids=[att], obligation_id=obligation["id"]),
    )
    check_reason("submitted", "제출됨")
    post(c, f"/versions/{version['id']}/reviews", dict(kind="changes", body="레이아웃 수정"))
    check_reason("changes_requested", "수정 요청됨")


def test_manual_invoice_cannot_rebill_fully_consumed_deposit(client):
    f, _, _, _, _, pid = connected(client)
    issuer = f.patch(
        "/api/v1/users/me",
        json=dict(
            issuer_name="Studio F",
            issuer_contact="010-1234-5678",
            bank_name="KB",
            bank_account="111-222-333",
        ),
    )
    assert issuer.status_code == 200, issuer.text
    engine_url = f"/api/v1/projects/{pid}/engine"
    created = f.post(
        f"{engine_url}/obligations",
        json=dict(
            kind="deliverable",
            title="계약금",
            entitlement_kind="deposit",
            create_entitlement_amount="10000",
        ),
    )
    assert created.status_code == 201, created.text
    (deposit,) = created.json()["entitlements"]
    draft = f.post(f"{engine_url}/entitlements/{deposit['id']}/draft-invoice", json={})
    assert draft.status_code == 201, draft.text
    issued = f.post(
        f"/api/v1/invoices/{draft.json()['id']}/issue",
        json={},
        headers={"Idempotency-Key": "deposit-original"},
    )
    assert issued.status_code == 200, issued.text

    candidates = f.get(f"/api/v1/projects/{pid}/billing-candidates")
    assert candidates.status_code == 200, candidates.text
    (candidate,) = candidates.json()["entitlements"]
    assert candidate["remaining_amount"] == "0"
    assert candidate["eligibility_status"] == "exhausted"

    manual = f.post(
        "/api/v1/invoices",
        json=dict(
            project_id=pid,
            title="계약금 청구",
            due_date=(date.today() + timedelta(days=7)).isoformat(),
            items=[dict(kind="extra", description="계약금", unit_price="10000")],
        ),
    )
    assert manual.status_code == 201, manual.text
    duplicate = f.post(
        f"/api/v1/invoices/{manual.json()['id']}/issue",
        json={},
        headers={"Idempotency-Key": "deposit-duplicate"},
    )
    assert duplicate.status_code == 409, duplicate.text
    assert duplicate.json()["error"]["code"] == "over_billed"
    assert f.get(f"/api/v1/invoices/{manual.json()['id']}").json()["status"] == "draft"


def test_stage1_quote_projects_scope_obligations_and_deposit_vs_milestone(client):
    f, _, c, _, _, pid, att = _setup_quote_project(client)

    eng = f.get(f"/api/v1/projects/{pid}/engine").json()
    assert len(eng["scope_versions"]) == 1
    assert eng["scope_versions"][0]["source_kind"] == "quote_acceptance"
    assert eng["scope_versions"][0]["total_amount"] == "6000000"

    # 1 material + 2 deliverables auto-created
    obs = eng["obligations"]
    assert [o["kind"] for o in obs] == ["material", "deliverable", "deliverable"]
    assert obs[0]["status"] == "requested"
    assert eng["states"]["derived_flags"]["materials_missing"] is True

    # 3 billing entitlements: deposit (40% = 2,400,000 eligible immediately!), 2 milestones (blocked)
    ents = eng["entitlements"]
    assert len(ents) == 3
    dep, m1, m2 = ents
    assert dep["kind"] == "deposit"
    assert dep["amount"] == "2400000"
    assert dep["eligibility_status"] == "eligible"
    queue = f.get(f"{P}/action-queue").json()
    deposit_action = next(row for row in queue if row["category"] == "billing_eligible")
    assert deposit_action["href"] == f"/projects/{pid}?engine=entitlements"
    assert m1["kind"] == "milestone_approval"
    assert m1["amount"] == "1800000"
    assert m1["eligibility_status"] == "blocked"
    assert m1["block_reasons"][0]["code"] == "obligation_not_approved"

    # B-T07: Deposit can be drafted & issued immediately without delivery approval!
    draft = f.post(f"/api/v1/projects/{pid}/engine/entitlements/{dep['id']}/draft-invoice", json={})
    assert draft.status_code == 201
    inv_id = draft.json()["id"]
    issued = f.post(
        f"/api/v1/invoices/{inv_id}/issue",
        json={},
        headers={"Idempotency-Key": "dep-issue-0001"},
    )
    assert issued.status_code == 200

    # Milestone 1 is blocked until Obligation 1 is delivered & approved
    blocked_draft = f.post(
        f"/api/v1/projects/{pid}/engine/entitlements/{m1['id']}/draft-invoice", json={}
    )
    assert blocked_draft.status_code == 409
    assert blocked_draft.json()["error"]["code"] == "entitlement_blocked"

    # Deliver & approve Obligation 1 -> Milestone 1 becomes eligible while Milestone 2 stays blocked (B-T01)
    v1 = f.post(
        P + f"/projects/{pid}/deliveries",
        json=dict(
            title="1차 납품",
            note="v1",
            attachment_ids=[att],
            obligation_id=obs[1]["id"],
        ),
    ).json()
    assert c.post(P + f"/versions/{v1['id']}/reviews", json=dict(kind="approved")).status_code == 200

    eng2 = f.get(f"/api/v1/projects/{pid}/engine").json()
    assert eng2["entitlements"][0]["eligibility_status"] == "exhausted"
    assert eng2["entitlements"][1]["eligibility_status"] == "eligible"
    assert eng2["entitlements"][2]["eligibility_status"] == "blocked"


def test_stage1_material_sufficiency_and_external_po_conflict_isolation(client):
    f, _, c, _, _, pid, _ = _setup_quote_project(client)
    eng = f.get(f"/api/v1/projects/{pid}/engine").json()
    mat_id = eng["obligations"][0]["id"]
    dep_id = eng["entitlements"][0]["id"]
    m1_id = eng["entitlements"][1]["id"]

    # R2: Client submits material -> NOT yet sufficient
    sub = c.post(
        f"/api/v1/projects/{pid}/engine/obligations/{mat_id}/submit-material",
        json=dict(note="로고 파일 첨부"),
    )
    assert sub.status_code == 200
    assert sub.json()["obligations"][0]["status"] == "submitted"
    assert sub.json()["states"]["derived_flags"]["materials_missing"] is True

    # Freelancer marks needs_more -> still missing; then marks sufficient -> cleared!
    nm = f.post(
        f"/api/v1/projects/{pid}/engine/obligations/{mat_id}/confirm-material",
        json=dict(decision="needs_more", note="원본 AI 파일 누락"),
    )
    assert nm.json()["obligations"][0]["status"] == "needs_more"
    assert nm.json()["states"]["derived_flags"]["materials_missing"] is True

    ok = f.post(
        f"/api/v1/projects/{pid}/engine/obligations/{mat_id}/confirm-material",
        json=dict(decision="sufficient", note="확인 완료"),
    )
    assert ok.json()["obligations"][0]["status"] == "sufficient"
    assert ok.json()["states"]["derived_flags"]["materials_missing"] is False

    # A-T02: External PO conflict on Milestone 1 blocks ONLY Milestone 1 (Deposit remains eligible!)
    conf = f.post(
        f"/api/v1/projects/{pid}/engine/external-conflicts",
        json=dict(
            external_source_ref="Mono_PO2026-12.pdf",
            entitlement_id=m1_id,
            external_amount="2000000",
            note="PO에는 1차 중도금이 200만원으로 기재됨",
        ),
    )
    assert conf.status_code == 201
    ents = conf.json()["entitlements"]
    assert ents[0]["id"] == dep_id and ents[0]["eligibility_status"] == "eligible"
    assert ents[1]["id"] == m1_id and ents[1]["conflict_status"] == "blocked_external_conflict"
    assert any(r["code"] == "external_conflict" for r in ents[1]["block_reasons"])

    # Resolve conflict by adopting external amount -> contract total & entitlement updated
    res = c.post(
        f"/api/v1/projects/{pid}/engine/entitlements/{m1_id}/resolve-conflict",
        json=dict(resolution="adopt_external", note="PO 기준 200만원 적용 합의"),
    )
    assert res.status_code == 200
    assert res.json()["entitlements"][1]["amount"] == "2000000"
    assert res.json()["entitlements"][1]["conflict_status"] == "resolved"
    assert res.json()["scope_versions"][0]["total_amount"] == "6200000"


def test_stage1_change_proposal_4_permissions_and_atomic_single_apply(client):
    f, _, c, cid, w, pid, _ = _setup_quote_project(client)
    reviewer, rid = actor(client, "eng-rev@example.com", "client")

    # Add reviewer to workspace & project with ONLY can_review (NO can_terms!)
    inv = post(c, f"/workspaces/{w}/invitations", dict(email="eng-rev@example.com", role="member"))
    post(reviewer, "/invitations/accept", dict(token=inv["token"]))
    assert (
        c.post(
            P + f"/projects/{pid}/members",
            json=dict(user_id=rid, can_finance=False, can_review=True, can_terms=False, approver=False),
        ).status_code
        == 200
    )

    eng0 = f.get(f"/api/v1/projects/{pid}/engine").json()
    base_sv = eng0["active_scope_version_id"]

    # Create two change proposals anchored to ScopeVersion v1
    p1 = f.post(
        f"/api/v1/projects/{pid}/engine/change-proposals",
        json=dict(
            title="결제 API + 소셜 로그인 추가",
            reason="클라이언트 추가 요청",
            after_scope="기존 범위 + 소셜 로그인",
            amount_delta="900000",
            due_date_delta_days=3,
            base_scope_version_id=base_sv,
        ),
    )
    assert p1.status_code == 201
    cp1_id = p1.json()["change_proposals"][0]["id"]
    queue = c.get(f"{P}/action-queue").json()
    change_action = next(row for row in queue if row["category"] == "change_proposal")
    assert change_action["href"] == f"/client/projects/{pid}?workspace={w}&engine=changes"

    p2 = f.post(
        f"/api/v1/projects/{pid}/engine/change-proposals",
        json=dict(
            title="관리자 엑셀 내보내기",
            after_scope="기존 범위 + 엑셀",
            amount_delta="300000",
            base_scope_version_id=base_sv,
        ),
    )
    assert p2.status_code == 201
    cp2_id = p2.json()["change_proposals"][0]["id"]

    # Freelancer cannot self-accept; reviewer without can_terms cannot accept (A-T03)
    assert (
        f.post(
            f"/api/v1/projects/{pid}/engine/change-proposals/{cp1_id}/decide",
            json=dict(decision="accepted"),
        ).status_code
        == 403
    )
    assert (
        reviewer.post(
            f"/api/v1/projects/{pid}/engine/change-proposals/{cp1_id}/decide",
            json=dict(decision="accepted"),
        ).status_code
        == 403
    )

    # Terms lead accepts cp1 -> ScopeVersion v2 created, +900,000 entitlement eligible!
    acc1 = c.post(
        f"/api/v1/projects/{pid}/engine/change-proposals/{cp1_id}/decide",
        json=dict(decision="accepted"),
    )
    assert acc1.status_code == 200
    assert acc1.json()["scope_versions"][0]["seq"] == 2
    assert acc1.json()["scope_versions"][0]["total_amount"] == "6900000"
    extra_ents = [e for e in acc1.json()["entitlements"] if e["kind"] == "extra_change"]
    assert len(extra_ents) == 1
    assert extra_ents[0]["amount"] == "900000"
    assert extra_ents[0]["eligibility_status"] == "eligible"

    # A-T05: Second proposal anchored to stale ScopeVersion v1 is blocked with scope_version_conflict!
    stale = c.post(
        f"/api/v1/projects/{pid}/engine/change-proposals/{cp2_id}/decide",
        json=dict(decision="accepted"),
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "scope_version_conflict"


def _accepted_change_billing_links(f, c, pid):
    url = f"/api/v1/projects/{pid}/engine/change-proposals"
    proposal = f.post(url, json=dict(title="추가 디자인", after_scope="배너 1개 추가", amount_delta="30000"))
    assert proposal.status_code == 201, proposal.text
    (change,) = proposal.json()["change_proposals"]
    accepted = c.post(f"{url}/{change['id']}/decide", json=dict(decision="accepted"))
    assert accepted.status_code == 200, accepted.text
    entitlement = next(e for e in accepted.json()["entitlements"] if e["change_proposal_id"] == change["id"])
    assert entitlement["extra_quote_id"]
    return {"entitlement_id": entitlement["id"], "extra_quote_id": entitlement["extra_quote_id"]}


def _change_invoice(f, pid, links, amount="30000"):
    return f.post(
        "/api/v1/invoices",
        json=dict(
            project_id=pid,
            title="추가 디자인 청구",
            due_date=(date.today() + timedelta(days=7)).isoformat(),
            items=[dict(kind="extra", description="추가 디자인", unit_price=amount, **links)],
        ),
    )


def _issue_change_invoice(f, invoice_id, key):
    return f.post(f"/api/v1/invoices/{invoice_id}/issue", json={}, headers={"Idempotency-Key": key})


def _change_billing_candidates(f, pid, links):
    response = f.get(f"/api/v1/projects/{pid}/billing-candidates")
    assert response.status_code == 200, response.text
    candidates = response.json()
    quote = next(q for q in candidates["extra_quotes"] if q["extra_quote_id"] == links["extra_quote_id"])
    entitlement = next(
        e for e in candidates["entitlements"] if e["entitlement_id"] == links["entitlement_id"]
    )
    return quote, entitlement


@pytest.mark.parametrize(
    ("first", "other"),
    [("entitlement_id", "extra_quote_id"), ("extra_quote_id", "entitlement_id")],
)
def test_change_billing_paths_share_drafts_and_issued_limit(client, first, other):
    f, _, c, _, _, pid, _ = _setup_quote_project(client)
    links = _accepted_change_billing_links(f, c, pid)
    original = _change_invoice(f, pid, {first: links[first]})
    assert original.status_code == 201, original.text
    drafted = _change_billing_candidates(f, pid, links)
    # An existing draft must be checked again at issue time.
    competing = _change_invoice(f, pid, {other: links[other]})
    assert competing.status_code == 201, competing.text
    original_id = original.json()["id"]
    issued = _issue_change_invoice(f, original_id, "change-original")
    assert issued.status_code == 200, issued.text
    quote, entitlement = _change_billing_candidates(f, pid, links)
    fresh = _change_invoice(f, pid, {other: links[other]})
    competing_id = competing.json()["id"]
    duplicate = _issue_change_invoice(f, competing_id, "change-duplicate")

    assert (
        drafted[0]["drafted_amount"],
        drafted[1]["drafted_amount"],
        quote["billed_amount"],
        entitlement["billed_amount"],
        fresh.status_code,
        duplicate.status_code,
    ) == ("30000", "30000", "30000", "30000", 409, 409)
    assert Decimal(quote["amount"]) - Decimal(quote["billed_amount"]) == 0
    assert entitlement["remaining_amount"] == "0"
    assert entitlement["eligibility_status"] == "exhausted"
    assert all(row["drafted_amount"] == "30000" for row in (quote, entitlement))
    assert fresh.json()["error"]["code"] == duplicate.json()["error"]["code"] == "over_billed"
    assert f.get(f"/api/v1/invoices/{competing_id}").json()["status"] == "draft"
    assert f.get(f"/api/v1/invoices/{original_id}").json()["snapshot"] == issued.json()["snapshot"]


def test_change_billing_combines_partial_payments_and_counts_dual_links_once(client):
    f, _, c, _, _, pid, _ = _setup_quote_project(client)
    links = _accepted_change_billing_links(f, c, pid)
    for index, invoice_links in enumerate(
        [{"extra_quote_id": links["extra_quote_id"]}, {"entitlement_id": links["entitlement_id"]}, links]
    ):
        draft = _change_invoice(f, pid, invoice_links, amount="10000")
        assert draft.status_code == 201, draft.text
        issued = _issue_change_invoice(f, draft.json()["id"], f"change-partial-{index}")
        assert issued.status_code == 200, issued.text

    quote, entitlement = _change_billing_candidates(f, pid, links)
    assert quote["billed_amount"] == entitlement["billed_amount"] == "30000"
    assert quote["drafted_amount"] == entitlement["drafted_amount"] == "0"
    assert entitlement["remaining_amount"] == "0"


def test_change_billing_serializes_concurrent_issue_across_paths(client):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from fastapi.testclient import TestClient

    f, _, c, _, _, pid, _ = _setup_quote_project(client)
    links = _accepted_change_billing_links(f, c, pid)
    drafts = [_change_invoice(f, pid, {field: target}) for field, target in links.items()]
    assert all(draft.status_code == 201 for draft in drafts)
    barrier = Barrier(2)
    cookies = dict(f.cookies)

    def issue(draft):
        invoice_id = draft.json()["id"]
        with TestClient(client.app) as issuer:
            issuer.cookies.update(cookies)
            barrier.wait(timeout=10)
            return _issue_change_invoice(issuer, invoice_id, f"change-concurrent-{invoice_id}")

    with ThreadPoolExecutor(max_workers=2) as executor:
        responses = sorted(executor.map(issue, drafts), key=lambda response: response.status_code)

    assert [response.status_code for response in responses] == [200, 409]
    assert responses[1].json()["error"]["code"] == "over_billed"


def test_stage1_unaccepted_extra_quote_blocked_on_client_linked_project(client):
    f, _, c, _, _, pid, _ = _setup_quote_project(client)
    eq = f.post(
        f"/api/v1/projects/{pid}/extra-quotes",
        json=dict(title="긴급 배너 추가", amount="200000"),
    ).json()
    draft = f.post(
        "/api/v1/invoices",
        json=dict(
            project_id=pid,
            title="추가 작업 청구",
            due_date=(date.today() + timedelta(days=7)).isoformat(),
            items=[
                dict(
                    kind="extra",
                    description="긴급 배너 추가",
                    quantity="1",
                    unit_price="200000",
                    extra_quote_id=eq["id"],
                )
            ],
        ),
    ).json()

    # R9: Issuing unaccepted ExtraQuote on a client-linked project is blocked!
    res = f.post(
        f"/api/v1/invoices/{draft['id']}/issue",
        json={},
        headers={"Idempotency-Key": "eq-block-0001"},
    )
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "extra_quote_unaccepted"

    # Once client accepts extra quote, issuing succeeds cleanly!
    assert c.post(P + f"/extra-quotes/{eq['id']}/accept").status_code == 200
    ok = f.post(
        f"/api/v1/invoices/{draft['id']}/issue",
        json={},
        headers={"Idempotency-Key": "eq-ok-0001"},
    )
    assert ok.status_code == 200


def test_stage1_subsequent_version_and_split_work_settlement_closure(client):
    f, _, c, _, _, pid, att = _setup_quote_project(client)
    eng = f.get(f"/api/v1/projects/{pid}/engine").json()
    ob1_id = eng["obligations"][1]["id"]
    ob2_id = eng["obligations"][2]["id"]
    m1_id = eng["entitlements"][1]["id"]

    # Approve ob1 (v1) and issue Milestone 1 invoice
    v1 = f.post(
        P + f"/projects/{pid}/deliveries",
        json=dict(title="1차 납품", note="v1", attachment_ids=[att], obligation_id=ob1_id),
    ).json()
    assert c.post(P + f"/versions/{v1['id']}/reviews", json=dict(kind="approved")).status_code == 200
    inv1 = f.post(
        f"/api/v1/projects/{pid}/engine/entitlements/{m1_id}/draft-invoice", json={}
    ).json()
    res_iss = f.post(
        f"/api/v1/invoices/{inv1['id']}/issue",
        json={},
        headers={"Idempotency-Key": "m1-issue-0001"},
    )
    assert res_iss.status_code == 200

    # B-T03 / R7: Subsequent version v2 on ob1 marks ob1 recheck_required while preserving issued invoice!
    v2 = delivery(f, pid, att, v1["delivery_id"])
    eng_after_v2 = f.get(f"/api/v1/projects/{pid}/engine").json()
    ob1_state = next(o["status"] for o in eng_after_v2["obligations"] if o["id"] == ob1_id)
    assert ob1_state == "recheck_required"
    assert f.get(f"/api/v1/invoices/{inv1['id']}").json()["status"] == "issued"

    # Normal work closure blocked while ob1 is recheck_required & ob2 is pending
    blk = f.post(f"/api/v1/projects/{pid}/engine/close-work", json=dict(reason="normal"))
    assert blk.status_code == 409
    assert blk.json()["error"]["code"] == "work_closure_blocked"

    # Approve ob1 (v2) and ob2 (v1)
    assert c.post(P + f"/versions/{v2['id']}/reviews", json=dict(kind="approved")).status_code == 200
    v_ob2 = f.post(
        P + f"/projects/{pid}/deliveries",
        json=dict(title="2차 납품", note="v1", attachment_ids=[att], obligation_id=ob2_id),
    ).json()
    assert c.post(P + f"/versions/{v_ob2['id']}/reviews", json=dict(kind="approved")).status_code == 200

    # B-T05 / R11: Close work succeeds even though Milestone 1 invoice is still unpaid!
    closed_work = f.post(f"/api/v1/projects/{pid}/engine/close-work", json=dict(reason="normal"))
    assert closed_work.status_code == 200
    assert closed_work.json()["states"]["lifecycle"] == "work_closed"
    assert closed_work.json()["states"]["derived_flags"]["receivable_outstanding"] is True

    # Settlement closure blocked until receivable is paid
    blk_settle = f.post(f"/api/v1/projects/{pid}/engine/close-settlement", json=dict(reason="normal"))
    assert blk_settle.status_code == 409
    assert blk_settle.json()["error"]["code"] == "settlement_closure_blocked"

    # Record full payment -> settlement closure succeeds -> lifecycle == 'closed'
    assert (
        f.post(
            f"/api/v1/invoices/{inv1['id']}/payments",
            json=dict(amount="1800000", paid_on=date.today().isoformat(), method="bank_transfer"),
            headers={"Idempotency-Key": "pay-m1-0001"},
        ).status_code
        == 201
    )
    # A paid receivable alone cannot close settlement while other rights remain.
    assert f.post(f"/api/v1/projects/{pid}/engine/close-settlement", json={}).status_code == 409
    for right in (eng["entitlements"][0], eng["entitlements"][2]):
        draft = f.post(f"/api/v1/projects/{pid}/engine/entitlements/{right['id']}/draft-invoice", json={})
        assert draft.status_code == 201, draft.text
        invoice_id = draft.json()["id"]
        assert f.post(f"/api/v1/invoices/{invoice_id}/issue", json={}, headers=key()).status_code == 200
        assert f.post(
            f"/api/v1/invoices/{invoice_id}/payments",
            json=dict(amount=right["amount"], paid_on=date.today().isoformat(), method="bank_transfer"),
            headers=key(),
        ).status_code == 201
    settled = f.post(f"/api/v1/projects/{pid}/engine/close-settlement", json=dict(reason="normal"))
    assert settled.status_code == 200
    assert settled.json()["states"]["lifecycle"] == "closed"
    assert settled.json()["states"]["settlement_closed_at"] is not None


def test_stage1_entitlement_draft_edit_preserves_entitlement_id_and_limit(client):
    f, _, c, _, _, pid, att = _setup_quote_project(client)
    eng = f.get(f"/api/v1/projects/{pid}/engine").json()
    ob1_id = eng["obligations"][1]["id"]
    m1_id = eng["entitlements"][1]["id"]

    v1 = f.post(
        P + f"/projects/{pid}/deliveries",
        json=dict(title="1차 납품", note="v1", attachment_ids=[att], obligation_id=ob1_id),
    ).json()
    assert c.post(P + f"/versions/{v1['id']}/reviews", json=dict(kind="approved")).status_code == 200

    draft = f.post(
        f"/api/v1/projects/{pid}/engine/entitlements/{m1_id}/draft-invoice", json={}
    ).json()
    assert draft["items"][0]["entitlement_id"] == m1_id

    body = dict(
        project_id=pid,
        title="수정된 1차 청구",
        due_date=draft["due_date"],
        items=[
            dict(
                kind="extra",
                description=draft["items"][0]["description"],
                quantity="1",
                unit_price="2500000",
                entitlement_id=m1_id,
                basis_note=draft["items"][0]["basis_note"],
                basis_confirmed=True,
            )
        ],
        version=draft["version"],
    )
    url = f"/api/v1/invoices/{draft['id']}"
    over = f.put(url, json=body)
    assert over.status_code == 409
    assert over.json()["error"]["code"] == "over_billed"

    body["items"][0]["unit_price"] = "1800000"
    edited = f.put(url, json=body)
    assert edited.status_code == 200, edited.text
    assert edited.json()["items"][0]["entitlement_id"] == m1_id
    issued = f.post(f"{url}/issue", json={}, headers=key())
    assert issued.status_code == 200, issued.text
    assert issued.json()["subtotal"] == "1800000"
