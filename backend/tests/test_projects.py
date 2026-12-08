from datetime import date, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.clock import today
from app.db.session import get_engine
from tests.conftest import register

API = "/api/v1"


def make_project(client: TestClient, **overrides: object) -> dict:
    body = {
        "name": "모노 스튜디오 브랜드 디자인",
        "new_client_name": "모노 스튜디오",
        "start_date": "2026-11-12",
        "due_date": "2026-11-20",
        "contract_amount": 1000000,
        **overrides,
    }
    res = client.post(f"{API}/projects", json=body)
    assert res.status_code == 201, res.text
    return res.json()


def add_task(client: TestClient, project_id: str, title: str, **extra: object) -> dict:
    res = client.post(f"{API}/projects/{project_id}/tasks", json={"title": title, **extra})
    assert res.status_code == 201, res.text
    return res.json()


def board(client: TestClient, project_id: str) -> dict[str, list[str]]:
    tasks = client.get(f"{API}/projects/{project_id}/tasks").json()
    columns: dict[str, list[str]] = {"todo": [], "doing": [], "done": []}
    for t in tasks:
        columns[t["status"]].append(t["title"])
    return columns


def test_create_project_with_new_client_and_money_as_string(client: TestClient) -> None:
    register(client)
    project = make_project(client, contract_amount="1000000")
    assert project["client"]["name"] == "모노 스튜디오"
    assert project["contract_amount"] == "1000000"
    assert project["job_type"] == "design"  # 사용자 기본 직업군
    assert project["progress_pct"] is None  # 작업 없음 = 산정 전
    assert project["outstanding_amount"] == "0"
    assert project["payment_terms"] == []

    clients = client.get(f"{API}/clients").json()
    assert [c["name"] for c in clients] == ["모노 스튜디오"]

    # 기존 거래처로 두 번째 프로젝트
    second = make_project(client, name="2차", new_client_name=None, client_id=clients[0]["id"])
    assert second["client"]["id"] == clients[0]["id"]


def test_project_validation(client: TestClient) -> None:
    register(client)
    res = client.post(
        f"{API}/projects",
        json={"name": "x", "new_client_name": "c", "start_date": "2026-11-20", "due_date": "2026-11-12"},
    )
    assert res.status_code == 422
    res = client.post(f"{API}/projects", json={"name": "x"})  # 거래처 없음
    assert res.status_code == 422
    res = client.post(
        f"{API}/projects", json={"name": "x", "new_client_name": "c", "contract_amount": "10.5"}
    )
    assert res.status_code == 422
    res = client.post(f"{API}/projects", json={"name": "x", "new_client_name": "c", "contract_amount": -1})
    assert res.status_code == 422


def test_revision_policy_is_optional_and_can_be_agreed_later(client: TestClient) -> None:
    register(client)
    project = make_project(client)
    assert project["revision_policy"] == "unspecified"
    assert project["included_revisions"] is None

    agreed = client.patch(
        f"{API}/projects/{project['id']}",
        json={"revision_policy": "rounds", "included_revisions": 2, "version": project["version"]},
    )
    assert agreed.status_code == 200, agreed.text
    assert agreed.json()["revision_policy"] == "rounds"
    assert agreed.json()["included_revisions"] == 2

    per_request = client.patch(
        f"{API}/projects/{project['id']}",
        json={"revision_policy": "per_request", "version": agreed.json()["version"]},
    )
    assert per_request.status_code == 200, per_request.text
    assert per_request.json()["included_revisions"] is None
    assert per_request.json()["revision_policy"] == "per_request"

    invalid = client.patch(
        f"{API}/projects/{project['id']}",
        json={"revision_policy": None, "version": per_request.json()["version"]},
    )
    assert invalid.status_code == 422


def test_recommended_tasks_are_added_once_after_project_creation(client: TestClient) -> None:
    register(client)
    project = make_project(client)
    assert client.get(f"{API}/projects/{project['id']}/tasks").json() == []

    first = client.post(f"{API}/projects/{project['id']}/recommended-tasks")
    assert first.status_code == 200, first.text
    assert first.json()
    assert all(task["source"] == "template" for task in first.json())

    duplicate = client.post(f"{API}/projects/{project['id']}/recommended-tasks")
    assert duplicate.status_code == 409
    assert len(client.get(f"{API}/projects/{project['id']}/tasks").json()) == len(first.json())


def test_other_users_cannot_see_or_use_projects(client: TestClient) -> None:
    register(client, email="a@example.com")
    project = make_project(client)
    task = add_task(client, project["id"], "로고 시안")
    client_id = project["client"]["id"]

    client.cookies.clear()
    register(client, email="b@example.com")
    assert client.get(f"{API}/projects").json()["items"] == []
    assert client.get(f"{API}/projects/{project['id']}").status_code == 404
    assert client.get(f"{API}/projects/{project['id']}/tasks").status_code == 404
    assert client.patch(f"{API}/projects/{project['id']}", json={"name": "x"}).status_code == 404
    assert client.patch(f"{API}/tasks/{task['id']}", json={"title": "x"}).status_code == 404
    move = client.post(f"{API}/tasks/{task['id']}/move", json={"status": "done", "index": 0})
    assert move.status_code == 404
    assert client.delete(f"{API}/tasks/{task['id']}").status_code == 404
    # 남의 거래처로 프로젝트를 만들 수 없다
    res = client.post(f"{API}/projects", json={"name": "x", "client_id": client_id})
    assert res.status_code == 404


def test_list_counts_and_status_filter(client: TestClient) -> None:
    register(client)
    a = make_project(client, name="A", due_date="2026-11-28")
    make_project(client, name="B", due_date="2026-11-20")
    c = make_project(client, name="C")
    client.patch(f"{API}/projects/{c['id']}", json={"status": "completed"})

    res = client.get(f"{API}/projects").json()
    assert res["counts"] == {"all": 3, "active": 2, "completed": 1, "archived": 0}
    # 진행 중 먼저, 납기 빠른 순
    assert [p["name"] for p in res["items"]] == ["B", "A", "C"]

    active = client.get(f"{API}/projects", params={"status": "active"}).json()
    assert {p["name"] for p in active["items"]} == {"A", "B"}

    page = client.get(f"{API}/projects", params={"limit": 2}).json()
    assert len(page["items"]) == 2 and page["next_cursor"]
    rest = client.get(f"{API}/projects", params={"limit": 2, "cursor": page["next_cursor"]}).json()
    assert [p["name"] for p in rest["items"]] == ["C"] and rest["next_cursor"] is None
    assert a["id"] in {p["id"] for p in page["items"]}


def test_update_with_version_conflict(client: TestClient) -> None:
    register(client)
    project = make_project(client)
    version = project["version"]

    res = client.patch(f"{API}/projects/{project['id']}", json={"name": "변경", "version": version})
    assert res.status_code == 200
    assert res.json()["name"] == "변경"

    # 오래된 version으로 다시 수정하면 충돌
    res = client.patch(f"{API}/projects/{project['id']}", json={"name": "또 변경", "version": version})
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "version_conflict"

    res = client.patch(f"{API}/projects/{project['id']}", json={"due_date": "2026-11-01"})
    assert res.status_code == 422  # 시작일보다 앞선 납기


def test_kanban_move_and_progress(client: TestClient) -> None:
    register(client)
    project = make_project(client)
    pid = project["id"]
    t1 = add_task(client, pid, "브랜드 리서치")
    t2 = add_task(client, pid, "로고 1차 시안")
    t3 = add_task(client, pid, "로고 2차 시안")
    assert board(client, pid)["todo"] == ["브랜드 리서치", "로고 1차 시안", "로고 2차 시안"]

    res = client.post(f"{API}/tasks/{t1['id']}/move", json={"status": "done", "index": 0})
    assert res.status_code == 200
    done = next(t for t in res.json() if t["id"] == t1["id"])
    assert done["completed_at"] is not None

    # 같은 열 안에서 순서 바꾸기
    client.post(f"{API}/tasks/{t3['id']}/move", json={"status": "todo", "index": 0})
    assert board(client, pid) == {
        "todo": ["로고 2차 시안", "로고 1차 시안"],
        "doing": [],
        "done": ["브랜드 리서치"],
    }

    # 범위를 넘는 index는 열 끝으로
    client.post(f"{API}/tasks/{t2['id']}/move", json={"status": "doing", "index": 99})
    assert board(client, pid)["doing"] == ["로고 1차 시안"]

    detail = client.get(f"{API}/projects/{pid}").json()
    assert (detail["total_tasks"], detail["done_tasks"], detail["progress_pct"]) == (3, 1, 33)

    # 완료에서 되돌리면 완료 시각이 지워진다
    res = client.post(f"{API}/tasks/{t1['id']}/move", json={"status": "todo", "index": 0})
    assert next(t for t in res.json() if t["id"] == t1["id"])["completed_at"] is None


def test_task_update_and_checklist(client: TestClient) -> None:
    register(client)
    project = make_project(client)
    task = add_task(
        client, project["id"], "최종 파일 정리", label="납품", due_date="2026-11-19", memo="초기 확인 사항"
    )
    assert task["memo"] == "초기 확인 사항"

    res = client.patch(
        f"{API}/tasks/{task['id']}",
        json={"label": "  ", "memo": "  고객 확인 완료  ", "hours": "2.5", "hourly_rate": 50000},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["label"] is None and body["hours"] == "2.50" and body["hourly_rate"] == "50000"
    assert body["memo"] == "고객 확인 완료"
    assert client.patch(f"{API}/tasks/{task['id']}", json={"title": " "}).status_code == 422

    item = client.post(f"{API}/tasks/{task['id']}/checklist", json={"content": "AI 원본 정리"}).json()
    client.post(f"{API}/tasks/{task['id']}/checklist", json={"content": "PDF 내보내기"})
    assert (
        client.patch(f"{API}/checklist-items/{item['id']}", json={"is_done": True}).json()["is_done"] is True
    )

    tasks = client.get(f"{API}/projects/{project['id']}/tasks").json()
    assert tasks[0]["memo"] == "고객 확인 완료"
    assert [(c["content"], c["is_done"]) for c in tasks[0]["checklist"]] == [
        ("AI 원본 정리", True),
        ("PDF 내보내기", False),
    ]

    assert client.delete(f"{API}/checklist-items/{item['id']}").status_code == 204
    assert client.delete(f"{API}/tasks/{task['id']}").status_code == 204
    assert client.get(f"{API}/projects/{project['id']}/tasks").json() == []


def test_delete_project_and_client(client: TestClient) -> None:
    register(client)
    project = make_project(client)
    add_task(client, project["id"], "작업")
    client_id = project["client"]["id"]

    res = client.delete(f"{API}/clients/{client_id}")
    assert res.status_code == 409 and res.json()["error"]["code"] == "client_in_use"

    assert client.delete(f"{API}/projects/{project['id']}").status_code == 204
    assert client.get(f"{API}/projects/{project['id']}").status_code == 404
    assert client.delete(f"{API}/clients/{client_id}").status_code == 204


def _issue_invoice(
    owner_email: str, project_id: str, no: str, total: int, paid: int, due: date, issued: date
) -> None:
    """인보이스 API가 아직 없어 SQL로 발행 상태를 만든다."""
    with get_engine().begin() as conn:
        owner = conn.execute(text("SELECT id FROM users WHERE email = :e"), {"e": owner_email}).scalar_one()
        inv = conn.execute(
            text(
                """
                INSERT INTO invoices (owner_id, project_id, title, subtotal, total)
                VALUES (:o, :p, :t, :total, :total) RETURNING id
                """
            ),
            {"o": owner, "p": project_id, "t": f"{no} 청구", "total": total},
        ).scalar_one()
        conn.execute(
            text(
                "INSERT INTO invoice_items (invoice_id, kind, description, unit_price, amount) "
                "VALUES (:i, 'extra', '항목', :total, :total)"
            ),
            {"i": inv, "total": total},
        )
        conn.execute(
            text(
                "UPDATE invoices SET status='issued', invoice_no=:no, issue_date=:issued, due_date=:due, "
                "snapshot='{}', issued_at=now() WHERE id=:i"
            ),
            {"no": no, "issued": issued, "due": due, "i": inv},
        )
        if paid:
            conn.execute(
                text(
                    "INSERT INTO payments (invoice_id, amount, paid_on, recorded_by) VALUES (:i, :a, :d, :o)"
                ),
                {"i": inv, "a": paid, "d": issued, "o": owner},
            )


def test_dashboard(client: TestClient) -> None:
    register(client)
    day = today()
    empty = client.get(f"{API}/dashboard").json()
    assert empty["active_projects"] == 0 and empty["outstanding_total"] == "0" and empty["projects"] == []

    project = make_project(client, start_date=None, due_date=None)
    pid = project["id"]
    add_task(client, pid, "오늘 마감", due_date=day.isoformat())
    add_task(client, pid, "다음 달 마감", due_date=(day + timedelta(days=40)).isoformat())
    add_task(client, pid, "지난 마감", due_date=(day - timedelta(days=3)).isoformat())
    done = add_task(client, pid, "완료한 작업", due_date=day.isoformat())
    client.post(f"{API}/tasks/{done['id']}/move", json={"status": "done", "index": 0})

    _issue_invoice("jiyoon@example.com", pid, "INV-1", 500000, 300000, day + timedelta(days=8), day)
    _issue_invoice(
        "jiyoon@example.com", pid, "INV-2", 200000, 0, day - timedelta(days=2), day - timedelta(days=40)
    )

    d = client.get(f"{API}/dashboard").json()
    assert d["today"] == day.isoformat()
    assert d["active_projects"] == 1
    assert d["tasks_due_today"] == 1
    assert d["tasks_due_this_week"] >= 1
    assert d["nearest_due_date"] == day.isoformat()
    assert d["tasks_completed_this_month"] == 1
    assert [u["title"] for u in d["upcoming"]] == ["오늘 마감", "다음 달 마감"]

    assert d["billed_this_month"] == "500000"  # 지난달 발행분 제외
    assert d["paid_total"] == "300000"
    assert d["outstanding_total"] == "400000"  # 200,000 + 200,000
    # 연체가 먼저
    assert [(i["invoice_no"], i["is_overdue"], i["payment_status"]) for i in d["invoices"]] == [
        ("INV-2", True, "unpaid"),
        ("INV-1", False, "partial"),
    ]
    assert d["projects"][0]["outstanding_amount"] == "400000"

    # 발행 이력이 있는 프로젝트는 삭제 대신 보관
    res = client.delete(f"{API}/projects/{pid}")
    assert res.status_code == 409 and res.json()["error"]["code"] == "project_has_invoices"


def test_dashboard_todos_link_next_actions(client: TestClient) -> None:
    """대시보드 '지금 할 일'이 확인할 계약서·발행할 초안·청구할 단계·마감 작업을 모아 해당 화면을 가리킨다."""
    from tests.test_invoices import key, project_from_contract, stage_invoice, term_ids

    register(client)
    project, _ = project_from_contract(client)
    todos = client.get(f"{API}/dashboard").json()["todos"]
    stage = next(t for t in todos if t["kind"] == "stage_to_bill")
    # 선금은 바로 청구 대상, 잔금은 작업이 남아 있어 아직 아님
    assert stage["title"] == "선금 50% 청구하기" and stage["target"] == "invoice_new"
    assert stage["target_id"] == project["id"]
    assert not any(t["title"] == "잔금 50% 청구하기" for t in todos)

    terms = term_ids(client, project["id"])
    assert stage["payment_term_id"] == terms["선금 50%"]
    queue = client.get(f"{API}/client-service/action-queue").json()
    assert next(item for item in queue if item["category"] == "billing_eligible")["payment_term_id"] == (
        stage["payment_term_id"]
    )
    draft = stage_invoice(client, project["id"], terms["선금 50%"], "500000", "디자인 선금")
    todos = client.get(f"{API}/dashboard").json()["todos"]
    assert {"kind": "invoice_draft", "target_id": draft["id"]}.items() <= next(
        t for t in todos if t["kind"] == "invoice_draft"
    ).items()
    assert not any(t["kind"] == "stage_to_bill" and "선금" in t["title"] for t in todos)

    # 프로젝트 상세: 연결된 계약서와 단계별 청구 현황
    client.post(f"{API}/invoices/{draft['id']}/issue", json={}, headers=key())
    detail = client.get(f"{API}/projects/{project['id']}").json()
    assert detail["contract_id"] is not None
    statuses = {t["label"]: t["billing_status"] for t in detail["payment_terms"]}
    assert statuses == {"선금 50%": "billed", "잔금 50%": "unbilled"}

    # 작업을 모두 끝내면 잔금 청구가 할 일에 뜬다
    for task in client.get(f"{API}/projects/{project['id']}/tasks").json():
        client.post(f"{API}/tasks/{task['id']}/move", json={"status": "done", "index": 0})
    todos = client.get(f"{API}/dashboard").json()["todos"]
    assert any(t["title"] == "잔금 50% 청구하기" for t in todos)

    # 계약서 목록에서 연결된 프로젝트로 갈 수 있다
    contracts = client.get(f"{API}/contracts").json()["items"]
    assert contracts[0]["project_id"] == project["id"]


def test_f16_dashboard_prioritizes_client_revision_and_feedback_todos(client: TestClient) -> None:
    register(client)
    p = make_project(client, included_revisions=1)
    soon = today() + timedelta(days=1)
    for i in range(9):
        add_task(client, p["id"], f"작업 {i}", due_date=soon.isoformat())
    first_task = client.get(f"{API}/projects/{p['id']}/tasks").json()[0]

    token = client.post(f"{API}/projects/{p['id']}/share-link").json()["token"]
    client.post(f"{API}/public/p/{token}/revision-requests", json={"body": "1차 수정"})
    client.post(f"{API}/public/p/{token}/revision-requests", json={"body": "2차 초과 수정"})

    # 10일 전 피드백도 미답변이면 대시보드 할 일에 표시된다 (append-only 테이블이므로 INSERT로 시드)
    with get_engine().begin() as conn:
        conn.execute(
            text(
                "INSERT INTO task_feedback (project_id, task_id, author_role, author_name, body, created_at) "
                "VALUES (:pid, :tid, 'client', '클라이언트', '예전 피드백', now() - interval '10 days')"
            ),
            {"pid": p["id"], "tid": first_task["id"]},
        )

    todos = client.get(f"{API}/dashboard").json()["todos"]
    assert len(todos) == 8
    kinds = [t["kind"] for t in todos]
    assert "client_revision" in kinds and "client_feedback" in kinds
    assert todos[0]["kind"] == "client_revision" and todos[0]["tone"] == "action"


def test_p_be_06_decimal_stage_ratios_extraction_and_project_draft(client: TestClient) -> None:
    from decimal import Decimal

    from app.extraction.fields import TextLine, find_fields
    from app.services.payment_terms import parse_payment_terms
    from tests.pdfs import text_pdf
    from tests.test_contracts import CONTRACT_LINES, run_worker_once, upload
    from tests.test_invoices import key

    lines = [
        TextLine(
            "p1-b001",
            "계약 체결 후 선금 12.5%, 중간 검수 후 중도금 37.5%, 최종 검수 후 잔금 50.0%를 지급한다.",
        )
    ]
    found = {f.key: f for f in find_fields(lines)}
    assert found["payment_terms"].value == (
        "계약 체결 후 선금 12.5% · 중간 검수 후 중도금 37.5% · 최종 검수 후 잔금 50%"
    )

    parsed = parse_payment_terms(found["payment_terms"].value, Decimal(1000000))
    assert [(t.stage, t.label, t.ratio, t.amount) for t in parsed] == [
        ("deposit", "선금 12.5%", Decimal("12.5"), Decimal(125000)),
        ("interim", "중도금 37.5%", Decimal("37.5"), Decimal(375000)),
        ("balance", "잔금 50%", Decimal("50"), Decimal(500000)),
    ]

    # 100원처럼 원 단위로 나누어떨어지지 않아도 합계가 정확히 일치한다
    odd = parse_payment_terms("선금 12.5%, 중도금 37.5%, 잔금 50%", Decimal(100))
    assert [t.amount for t in odd] == [Decimal(12), Decimal(37), Decimal(51)]
    assert sum(t.amount for t in odd) == Decimal(100)

    # 범위 밖 소수점 비율은 무시한다
    assert parse_payment_terms("선금 0.0%, 잔금 100.5%", Decimal(1000000)) == []

    register(client)
    contract_id = upload(client, text_pdf([CONTRACT_LINES]), title="소수점 비율 계약서").json()["contract"][
        "id"
    ]
    run_worker_once()
    due = (today() + timedelta(days=14)).isoformat()
    confirm_res = client.patch(
        f"{API}/contracts/{contract_id}/fields",
        json={
            "values": {
                "contract_amount": "1000000",
                "final_due_date": due,
                "payment_terms": "선금 12.5%, 중도금 37.5%, 잔금 50%",
            },
            "confirm": True,
        },
    )
    assert confirm_res.status_code == 200

    draft = client.post(f"{API}/contracts/{contract_id}/project-draft").json()
    assert [(t["label"], t["ratio"], t["amount"]) for t in draft["payment_terms"]] == [
        ("선금 12.5%", "12.5", "125000"),
        ("중도금 37.5%", "37.5", "375000"),
        ("잔금 50%", "50", "500000"),
    ]
    proj = client.post(
        f"{API}/contracts/{contract_id}/project",
        json={
            "name": draft["name"],
            "new_client_name": "소수점 클라이언트",
            "job_type": draft["job_type"],
            "start_date": draft["start_date"],
            "due_date": draft["due_date"],
            "contract_amount": draft["contract_amount"],
            "payment_terms": [
                {k: t[k] for k in ("stage", "label", "ratio", "amount", "requirement")}
                for t in draft["payment_terms"]
            ],
        },
        headers=key(),
    )
    assert proj.status_code == 201, proj.text


def test_new_be_01_sub_hundredth_percent_ratio_project_draft_and_create(client: TestClient) -> None:
    from decimal import Decimal

    from app.services.payment_terms import parse_payment_terms
    from tests.pdfs import text_pdf
    from tests.test_contracts import CONTRACT_LINES, run_worker_once, upload
    from tests.test_invoices import key

    parsed = parse_payment_terms("선금 0.001%, 잔금 99.999%", Decimal(1000000))
    assert [(t.label, t.ratio, t.amount) for t in parsed] == [
        ("선금 0.001%", None, Decimal(10)),
        ("잔금 99.999%", Decimal("100.00"), Decimal(999990)),
    ]

    register(client)
    contract_id = upload(client, text_pdf([CONTRACT_LINES]), title="초소수점 비율 계약서").json()["contract"][
        "id"
    ]
    run_worker_once()
    due = (today() + timedelta(days=14)).isoformat()
    confirm_res = client.patch(
        f"{API}/contracts/{contract_id}/fields",
        json={
            "values": {
                "contract_amount": "1000000",
                "final_due_date": due,
                "payment_terms": "선금 0.001%, 잔금 99.999%",
            },
            "confirm": True,
        },
    )
    assert confirm_res.status_code == 200

    draft_res = client.post(f"{API}/contracts/{contract_id}/project-draft")
    assert draft_res.status_code == 200, draft_res.text
    draft = draft_res.json()
    assert [(t["label"], t["ratio"], t["amount"]) for t in draft["payment_terms"]] == [
        ("선금 0.001%", None, "10"),
        ("잔금 99.999%", "100.00", "999990"),
    ]

    proj_res = client.post(
        f"{API}/contracts/{contract_id}/project",
        json={
            "name": draft["name"],
            "new_client_name": "초소수점 클라이언트",
            "job_type": draft["job_type"],
            "start_date": draft["start_date"],
            "due_date": draft["due_date"],
            "contract_amount": draft["contract_amount"],
            "payment_terms": [
                {k: t[k] for k in ("stage", "label", "ratio", "amount", "requirement")}
                for t in draft["payment_terms"]
            ],
        },
        headers=key(),
    )
    assert proj_res.status_code == 201, proj_res.text
    assert [t["amount"] for t in proj_res.json()["payment_terms"]] == ["10", "999990"]


def test_dashboard_ai_briefing_returns_caution_clause_and_none_when_clean(client: TestClient) -> None:
    import json
    import uuid

    from tests.pdfs import text_pdf
    from tests.test_contracts import CONTRACT_LINES, run_worker_once, upload

    register(client)
    assert client.get(f"{API}/dashboard").json()["ai_briefing"] is None

    uploaded = upload(client, text_pdf([CONTRACT_LINES]), title="브라이트앱 수정 계약서")
    contract_id = uploaded.json()["contract"]["id"]
    run_worker_once()

    with get_engine().begin() as conn:
        row = conn.execute(
            text(
                "SELECT c.owner_id, cv.id AS version_id, ctv.id AS text_version_id "
                "FROM contracts c "
                "JOIN contract_versions cv ON cv.contract_id = c.id "
                "JOIN contract_text_versions ctv ON ctv.contract_version_id = cv.id "
                "WHERE c.id = :cid ORDER BY cv.version_no DESC, ctv.created_at DESC LIMIT 1"
            ),
            {"cid": contract_id},
        ).mappings().one()
        job_id = str(uuid.uuid4())
        conn.execute(
            text(
                "INSERT INTO analysis_jobs "
                "(id, owner_id, contract_version_id, text_version_id, "
                "kind, status, job_type, llm_mode, finished_at) "
                "VALUES (:id, :owner_id, :version_id, :text_version_id, "
                "'analyze', 'succeeded', 'design', 'local', now())"
            ),
            {
                "id": job_id,
                "owner_id": row["owner_id"],
                "version_id": row["version_id"],
                "text_version_id": row["text_version_id"],
            },
        )
        conn.execute(
            text(
                "INSERT INTO analysis_results "
                "(id, job_id, rule_id, rule_version, status, review_level, title, explanation, "
                " suggestion, evidence, validation_status, model_id) "
                "VALUES (:id, :job_id, 'revisions', '1', 'found', 'caution', '수정 횟수 제한 없음', "
                " '제4조에 최종 검수 전까지 수정 횟수 제한이 명시되어 있지 않습니다.', "
                " '수정 횟수를 시안 확정 후 3회로 명시하는 것이 안전합니다.', "
                " CAST(:ev AS jsonb), 'passed', 'test-model')"
            ),
            {
                "id": str(uuid.uuid4()),
                "job_id": job_id,
                "ev": json.dumps([{"page_no": 2, "quote": "수정 횟수는 제한하지 않는다.", "valid": True}]),
            },
        )

    briefing = client.get(f"{API}/dashboard").json()["ai_briefing"]
    assert briefing is not None
    assert briefing["contract_id"] == contract_id
    assert briefing["contract_title"] == "브라이트앱 수정 계약서"
    assert briefing["caution_count"] == 1
    assert briefing["clause_title"] == "수정 횟수 제한 없음"
    assert briefing["evidence_page"] == 2
    assert "3회로 명시" in briefing["draft_message"]

