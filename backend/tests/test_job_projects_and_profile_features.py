from fastapi.testclient import TestClient
from sqlalchemy import text

from app.analysis.rules import BY_JOB, RULES_VERSION
from app.db.session import get_engine
from tests.conftest import register

API = "/api/v1"


def test_video_project_details_and_validations(client: TestClient) -> None:
    register(client)

    # PPL exposure without PPL collaboration -> 422
    bad_ppl = client.post(
        f"{API}/projects",
        json={
            "name": "영상 오류",
            "new_client_name": "브랜드A",
            "job_type": "video",
            "job_details": {"collaboration_type": "branded", "ppl_exposure_minutes": 3},
        },
    )
    assert bad_ppl.status_code == 422

    # draft_delivery_exempt + draft_delivery_date -> 422
    bad_exempt = client.post(
        f"{API}/projects",
        json={
            "name": "초안 충돌",
            "new_client_name": "브랜드A",
            "job_type": "video",
            "draft_delivery_exempt": True,
            "draft_delivery_date": "2026-12-10",
            "due_date": "2026-12-15",
        },
    )
    assert bad_exempt.status_code == 422

    # draft_delivery_date after due_date -> 422
    bad_order = client.post(
        f"{API}/projects",
        json={
            "name": "초안 역전",
            "new_client_name": "브랜드A",
            "job_type": "video",
            "draft_delivery_date": "2026-12-20",
            "due_date": "2026-12-15",
        },
    )
    assert bad_order.status_code == 422

    # Valid video PPL project with template
    res = client.post(
        f"{API}/projects",
        json={
            "name": "유튜브 PPL 영상",
            "new_client_name": "브랜드A",
            "job_type": "video",
            "contract_effective_date": "2026-12-01",
            "draft_delivery_date": "2026-12-10",
            "draft_delivery_exempt": False,
            "due_date": "2026-12-15",
            "payment_expected_date": "2026-12-25",
            "deliverables_summary": "롱폼 1편, 숏폼 2편",
            "usage_scope": "자사 채널 1년, 광고 2차 활용 별도 협의",
            "job_details": {"collaboration_type": "ppl", "ppl_exposure_minutes": 3},
            "contract_amount": "3000000",
            "use_template": True,
        },
    )
    assert res.status_code == 201, res.text
    p = res.json()
    assert p["contract_effective_date"] == "2026-12-01"
    assert p["draft_delivery_date"] == "2026-12-10"
    assert p["payment_expected_date"] == "2026-12-25"
    assert p["deliverables_summary"] == "롱폼 1편, 숏폼 2편"
    assert p["usage_scope"] == "자사 채널 1년, 광고 2차 활용 별도 협의"
    assert p["job_details"]["collaboration_type"] == "ppl"
    assert p["job_details"]["ppl_exposure_minutes"] == 3

    tasks = client.get(f"{API}/projects/{p['id']}/tasks").json()
    due_by_title = {t["title"]: t["due_date"] for t in tasks}
    assert due_by_title["편집"] == "2026-12-10"
    assert due_by_title["최종 납품"] == "2026-12-15"


def test_writing_project_template_milestone_mapping_and_exempt(client: TestClient) -> None:
    register(client)

    # With draft date
    res = client.post(
        f"{API}/projects",
        json={
            "name": "브랜드 블로그 연재",
            "new_client_name": "테크사",
            "job_type": "writing",
            "contract_effective_date": "2026-12-02",
            "start_date": "2026-12-05",
            "draft_delivery_date": "2026-12-18",
            "draft_delivery_exempt": False,
            "due_date": "2026-12-20",
            "payment_expected_date": "2026-12-24",
            "deliverables_summary": "2,000자 × 4편",
            "usage_scope": "기업 블로그 게시, 2차 활용 불가",
            "job_details": {"writing_type": "blog_social"},
            "contract_amount": "1200000",
            "use_template": True,
        },
    )
    assert res.status_code == 201, res.text
    p1 = res.json()
    tasks1 = client.get(f"{API}/projects/{p1['id']}/tasks").json()
    assert [t["title"] for t in tasks1] == [
        "계약 체결",
        "작성 가이드 확인",
        "원고 작성",
        "초안 전달",
        "피드백 및 수정",
        "최종 원고 납품",
        "대금 정산",
    ]
    due_map = {t["title"]: t["due_date"] for t in tasks1}
    assert due_map["계약 체결"] == "2026-12-02"
    assert due_map["초안 전달"] == "2026-12-18"
    assert due_map["최종 원고 납품"] == "2026-12-20"
    assert due_map["대금 정산"] == "2026-12-24"
    assert due_map["작성 가이드 확인"] is None

    # With draft_delivery_exempt=True -> omits 초안 전달
    res2 = client.post(
        f"{API}/projects",
        json={
            "name": "단건 기사 원고",
            "new_client_name": "미디어B",
            "job_type": "writing",
            "draft_delivery_exempt": True,
            "due_date": "2026-12-22",
            "job_details": {"writing_type": "article"},
            "use_template": True,
        },
    )
    assert res2.status_code == 201, res2.text
    tasks2 = client.get(f"{API}/projects/{res2.json()['id']}/tasks").json()
    assert "초안 전달" not in [t["title"] for t in tasks2]
    assert len(tasks2) == 6


def test_marketing_project_unified_payment_schedule_and_milestones(client: TestClient) -> None:
    register(client)

    mkt = client.post(
        f"{API}/projects",
        json={
            "name": "겨울 퍼포먼스 캠페인",
            "new_client_name": "커머스C",
            "job_type": "marketing",
            "contract_effective_date": "2026-12-01",
            "start_date": "2026-12-03",
            "due_date": "2026-12-30",
            "payment_expected_date": "2026-12-31",
            "deliverables_summary": "메타 광고 운영 및 주간 리포트 4회",
            "job_details": {
                "marketing_type": "performance",
                "ad_included": True,
                "ad_budget": "5000000",
                "ad_cost_responsibility": "client",
                "marketing_kpi": "ROAS 350%",
                "performance_obligation": "none",
            },
            "contract_amount": "2500000",
            "use_template": True,
        },
    )
    assert mkt.status_code == 201, mkt.text
    m = mkt.json()
    assert m["job_details"]["ad_budget"] == "5000000"
    assert m["job_details"]["performance_obligation"] == "none"

    # When ad_included is False, ad_budget and ad_cost_responsibility are cleared
    patched = client.patch(
        f"{API}/projects/{m['id']}",
        json={
            "job_details": {
                "marketing_type": "performance",
                "ad_included": False,
                "ad_budget": "999999",
                "ad_cost_responsibility": "client",
                "performance_obligation": "none",
            },
            "version": m["version"],
        },
    )
    assert patched.status_code == 200, patched.text
    assert patched.json()["job_details"]["ad_included"] is False
    assert patched.json()["job_details"]["ad_budget"] is None
    assert patched.json()["job_details"]["ad_cost_responsibility"] is None

    # Add a writing project too and verify unified /settlement/payment-schedule
    wrt = client.post(
        f"{API}/projects",
        json={
            "name": "뉴스레터 원고",
            "new_client_name": "스타트업D",
            "job_type": "writing",
            "due_date": "2026-12-20",
            "payment_expected_date": "2026-12-24",
            "contract_amount": "800000",
        },
    )
    assert wrt.status_code == 201

    all_sched = client.get(f"{API}/settlement/payment-schedule").json()
    assert [row["name"] for row in all_sched] == ["뉴스레터 원고", "겨울 퍼포먼스 캠페인"]
    assert all_sched[0]["job_type"] == "writing"
    assert all_sched[1]["job_type"] == "marketing"

    only_mkt = client.get(f"{API}/settlement/payment-schedule?job_type=marketing").json()
    assert [row["name"] for row in only_mkt] == ["겨울 퍼포먼스 캠페인"]

    # Dashboard milestones overlay
    milestones = client.get(f"{API}/dashboard/project-milestones?month=2026-12").json()
    labels = {(row["project_name"], row["kind"], row["label"], row["date"]) for row in milestones}
    assert ("겨울 퍼포먼스 캠페인", "contract", "계약일", "2026-12-01") in labels
    assert ("겨울 퍼포먼스 캠페인", "due", "업무 종료일", "2026-12-30") in labels
    assert ("겨울 퍼포먼스 캠페인", "payment", "대금 지급 예정일", "2026-12-31") in labels
    assert ("뉴스레터 원고", "due", "최종 원고 납품일", "2026-12-20") in labels


def test_rules_v4_contains_writing_and_marketing_additions() -> None:
    assert RULES_VERSION == "2026-12-v4"
    mkt_ids = {r.id for r in BY_JOB["marketing"]}
    wrt_ids = {r.id for r in BY_JOB["writing"]}
    assert {"MKT-005", "MKT-006"}.issubset(mkt_ids)
    assert {"WRT-004", "WRT-005", "WRT-006", "WRT-007"}.issubset(wrt_ids)


def test_user_issuer_split_profile_urls_and_resident_number_encryption(client: TestClient) -> None:
    user = register(client, email="rrn@example.com")
    assert user["issuer_email"] == "rrn@example.com"
    assert user["has_resident_number"] is False
    assert user["profile_urls"] == []

    # Invalid profile URL rejected
    bad_url = client.patch(f"{API}/users/me", json={"profile_urls": ["javascript:alert(1)"]})
    assert bad_url.status_code == 422

    # Invalid resident number rejected
    bad_rrn = client.patch(f"{API}/users/me", json={"resident_number": "950412-2148392"})
    assert bad_rrn.status_code == 422

    # Update issuer split contact, bank_account_holder, profile_urls, and resident_number
    updated = client.patch(
        f"{API}/users/me",
        json={
            "issuer_email": "billing@studio.kr",
            "issuer_phone": "010-1234-5678",
            "bank_name": "토스뱅크",
            "bank_account": "1000-1234-5678",
            "bank_account_holder": "김태희",
            "profile_urls": ["https://youtube.com/@taehee", "https://brunch.co.kr/@taehee"],
            "resident_number": "9504122148392",
        },
    )
    assert updated.status_code == 200, updated.text
    me = updated.json()
    assert me["issuer_email"] == "billing@studio.kr"
    assert me["issuer_phone"] == "010-1234-5678"
    assert me["issuer_contact"] == "billing@studio.kr"
    assert me["bank_account_holder"] == "김태희"
    assert me["profile_urls"] == ["https://youtube.com/@taehee", "https://brunch.co.kr/@taehee"]
    assert me["has_resident_number"] is True
    assert me["resident_first_six"] == "950412"
    assert me["resident_seventh"] == "2"
    assert "resident_number" not in me
    assert "resident_number_encrypted" not in me

    # Verify DB stores ciphertext, never plaintext
    with get_engine().connect() as conn:
        raw_db = conn.execute(
            text("SELECT resident_number_encrypted FROM users WHERE id = :uid"),
            {"uid": user["id"]},
        ).scalar_one()
    assert raw_db is not None
    assert raw_db.startswith("enc:v1:")
    assert "9504122148392" not in raw_db

    # Decrypt via dedicated endpoint with no-store headers & audit log
    read_res = client.get(f"{API}/users/me/resident-number")
    assert read_res.status_code == 200, read_res.text
    assert read_res.json() == {"resident_number": "9504122148392"}
    assert "no-store" in read_res.headers.get("cache-control", "")
    assert read_res.headers.get("pragma") == "no-cache"

    with get_engine().connect() as conn:
        audit_count = conn.execute(
            text(
                "SELECT count(*) FROM audit_events "
                "WHERE actor_id = :uid AND action = 'user.read_resident_number'"
            ),
            {"uid": user["id"]},
        ).scalar_one()
    assert audit_count == 1

    # Invoice snapshot & PDF include bank_account_holder and split email/phone
    proj = client.post(
        f"{API}/projects",
        json={"name": "정산 테스트", "new_client_name": "고객사", "contract_amount": "500000"},
    ).json()
    inv_res = client.post(
        f"{API}/invoices",
        json={
            "project_id": proj["id"],
            "title": "1차 청구",
            "due_date": "2026-12-30",
            "items": [{"kind": "extra", "description": "작업비", "quantity": "1", "unit_price": "500000"}],
        },
    )
    assert inv_res.status_code == 201, inv_res.text
    inv = inv_res.json()
    issued = client.post(
        f"{API}/invoices/{inv['id']}/issue",
        headers={"Idempotency-Key": "issue-holder-test-1"},
        json={"due_date": "2026-12-30"},
    )
    assert issued.status_code == 200, issued.text
    snap_issuer = issued.json()["snapshot"]["issuer"]
    assert snap_issuer["email"] == "billing@studio.kr"
    assert snap_issuer["phone"] == "010-1234-5678"
    assert snap_issuer["bank_account_holder"] == "김태희"

    pdf_res = client.get(f"{API}/invoices/{inv['id']}/pdf")
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"

    # Delete resident number
    del_res = client.delete(f"{API}/users/me/resident-number")
    assert del_res.status_code == 204
    assert client.get(f"{API}/users/me/resident-number").status_code == 404
    assert client.get(f"{API}/users/me").json()["has_resident_number"] is False
