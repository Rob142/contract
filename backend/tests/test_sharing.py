"""진행 현황 공유: 템플릿, 공유 링크, 클라이언트 공개 API, 피드백, 수정 카운터, 첨부."""

import io
import threading
import zipfile

import pytest
from fastapi.testclient import TestClient

from app.api.routes.public import get_view_event_limiter, get_write_limiter
from tests.conftest import register
from tests.test_projects import add_task, make_project

API = "/api/v1"


def setup_shared(client: TestClient, **project: object) -> tuple[dict, str]:
    register(client)
    p = make_project(client, **project)
    res = client.post(f"{API}/projects/{p['id']}/share-link")
    assert res.status_code == 201, res.text
    return p, res.json()["token"]


def pub(token: str, path: str = "") -> str:
    return f"{API}/public/p/{token}{path}"


def anon(client: TestClient) -> TestClient:
    """로그인 쿠키 없는 클라이언트 (공유 링크를 받은 사람)"""
    other = TestClient(client.app)
    other.headers.update({"origin": "http://testserver"})
    return other


def test_template_creates_steps_by_job_type(client: TestClient) -> None:
    register(client)
    p = make_project(client, use_template=True)  # 사용자 기본 직군 = design
    tasks = client.get(f"{API}/projects/{p['id']}/tasks").json()
    assert [t["title"] for t in tasks] == ["착수·자료 수령", "시안 제작", "수정", "최종 납품"]
    assert {t["source"] for t in tasks} == {"template"}
    assert make_project(client, use_template=False)["total_tasks"] == 0
    templates = {t["job_type"]: t["steps"] for t in client.get(f"{API}/job-templates").json()}
    assert set(templates) == {
        "dev",
        "design",
        "video",
        "marketing",
        "writing",
        "translation",
        "education",
        "consulting",
        "photography",
        "other",
    }


def test_share_link_lifecycle(client: TestClient) -> None:
    p, token = setup_shared(client)
    state = client.get(f"{API}/projects/{p['id']}/share-link").json()["link"]
    assert state["token"] is None  # 원문은 만들 때 한 번만
    assert client.post(f"{API}/projects/{p['id']}/share-link").status_code == 409

    visitor = anon(client)
    assert visitor.get(pub(token)).status_code == 200

    # 재발급하면 이전 링크는 즉시 무효
    new = client.post(f"{API}/projects/{p['id']}/share-link/regenerate").json()["token"]
    assert visitor.get(pub(token)).status_code == 404
    assert visitor.get(pub(new)).status_code == 200

    assert client.delete(f"{API}/projects/{p['id']}/share-link").status_code == 204
    assert visitor.get(pub(new)).status_code == 404
    assert visitor.get(pub("not-a-real-token")).status_code == 404  # 없음도 같은 404


def test_expired_link_is_not_found(client: TestClient) -> None:
    p, token = setup_shared(client)
    res = client.patch(f"{API}/projects/{p['id']}/share-link", json={"expires_at": "2020-01-01T00:00:00Z"})
    assert res.status_code == 200
    assert anon(client).get(pub(token)).status_code == 404


def test_public_view_is_allow_list_only(client: TestClient) -> None:
    p, token = setup_shared(client, included_revisions=2)
    add_task(client, p["id"], "시안 제작", hours="3", hourly_rate="50000")
    res = anon(client).get(pub(token))
    assert res.status_code == 200
    assert res.headers["x-robots-tag"] == "noindex, nofollow"
    assert res.headers["referrer-policy"] == "no-referrer"
    body = res.json()
    assert body["contract"]["contract_amount"] == "1000000"
    assert body["revision"] == {"included": 2, "used": 0, "remaining": 2}
    assert body["invoices"] is None  # 기본은 인보이스 숨김
    raw = res.text
    for secret in ("hourly_rate", "50000", "jiyoon@example.com", "owner_id", "client"):
        assert secret not in raw, secret


def test_view_events_record_open_and_ack(client: TestClient) -> None:
    p, token = setup_shared(client)
    task = add_task(client, p["id"], "시안 제작")
    visitor = anon(client)
    visitor.get(pub(token))
    assert (
        visitor.post(pub(token, f"/tasks/{task['id']}/ack"), json={"viewer_name": "박대리"}).status_code
        == 204
    )
    kinds = [
        (e["kind"], e["viewer_name"]) for e in client.get(f"{API}/projects/{p['id']}/view-events").json()
    ]
    assert ("open", None) in kinds and ("stage_ack", "박대리") in kinds
    assert client.get(f"{API}/projects/{p['id']}/share-link").json()["link"]["last_viewed_at"] is not None
    # 다른 프로젝트의 단계는 확인할 수 없다
    other = make_project(client, name="다른 프로젝트")
    foreign = add_task(client, other["id"], "남의 단계")
    assert visitor.post(pub(token, f"/tasks/{foreign['id']}/ack"), json={}).status_code == 404


def test_feedback_is_append_only_and_shared(client: TestClient) -> None:
    p, token = setup_shared(client)
    task = add_task(client, p["id"], "시안 제작")
    visitor = anon(client)
    res = visitor.post(
        pub(token, f"/tasks/{task['id']}/feedback"),
        json={"body": "로고를 키워 주세요", "author_name": "박대리"},
    )
    assert res.status_code == 201 and res.json()["author_role"] == "client"
    assert client.post(f"{API}/tasks/{task['id']}/feedback", json={"body": "반영했어요"}).status_code == 201

    feedback = visitor.get(pub(token)).json()["tasks"][0]["feedback"]
    assert [f["author_role"] for f in feedback] == ["client", "freelancer"]
    assert len(client.get(f"{API}/projects/{p['id']}/feedback").json()) == 2

    # DB 수준에서도 수정할 수 없다
    from sqlalchemy import text
    from sqlalchemy.exc import DBAPIError

    from app.db.session import get_engine

    try:
        with get_engine().begin() as conn:
            conn.execute(text("UPDATE task_feedback SET body = '바꿈'"))
    except DBAPIError:
        pass
    else:
        raise AssertionError("task_feedback must be append-only")

    # 피드백을 끄면 클라이언트는 쓸 수 없다
    client.patch(f"{API}/projects/{p['id']}/share-link", json={"allow_feedback": False})
    assert visitor.post(pub(token, f"/tasks/{task['id']}/feedback"), json={"body": "x"}).status_code == 403


def test_revision_counter_flow(client: TestClient) -> None:
    p, token = setup_shared(client, included_revisions=2)
    visitor = anon(client)
    for i in range(3):
        res = visitor.post(pub(token, "/revision-requests"), json={"body": f"수정 {i + 1}"})
        assert res.status_code == 201
        assert res.json()["seq"] == i + 1
        assert res.json()["over_limit"] is False
        assert res.json()["round_no"] is None

    state = client.get(f"{API}/projects/{p['id']}/revisions").json()
    assert state["counter"] == {"included": 2, "used": 0, "remaining": 2}
    for request in state["requests"]:
        grouped = client.post(
            f"{API}/projects/{p['id']}/revision-rounds",
            json={"request_ids": [request["id"]]},
        )
        assert grouped.status_code == 200
    state = client.get(f"{API}/projects/{p['id']}/revisions").json()
    assert state["counter"] == {"included": 2, "used": 3, "remaining": 0}
    over = state["requests"][2]

    # 취소·카운트 제외는 사유가 필요하고, 기록은 남는다
    res = client.post(f"{API}/revision-requests/{over['id']}/exclude", json={"reason": "단순 오타 정정"})
    assert res.status_code == 200
    assert res.json()["counter"]["used"] == 2 and len(res.json()["requests"]) == 3

    quote = client.post(
        f"{API}/projects/{p['id']}/extra-quotes",
        json={"title": "추가 수정 1회", "amount": "50000", "revision_request_id": over["id"]},
    )
    assert quote.status_code == 201 and quote.json()["amount"] == "50000"
    assert len(client.get(f"{API}/projects/{p['id']}/revisions").json()["quotes"]) == 1


def test_excluding_an_earlier_request_clears_over_limit_flag(client: TestClient) -> None:
    """앞선 요청을 카운트에서 빼면, 그 덕에 포함 횟수 안에 들어온 요청의 초과 표시가 사라진다."""
    p, token = setup_shared(client, included_revisions=2)
    visitor = anon(client)
    for i in range(3):
        visitor.post(pub(token, "/revision-requests"), json={"body": f"수정 {i + 1}"})
    requests = client.get(f"{API}/projects/{p['id']}/revisions").json()["requests"]
    for request in requests:
        client.post(f"{API}/projects/{p['id']}/revision-rounds", json={"request_ids": [request["id"]]})
    requests = client.get(f"{API}/projects/{p['id']}/revisions").json()["requests"]
    assert [r["over_limit"] for r in requests] == [False, False, True]

    state = client.post(
        f"{API}/revision-requests/{requests[0]['id']}/exclude", json={"reason": "방향 확인 요청"}
    ).json()
    assert [r["over_limit"] for r in state["requests"]] == [False, False, False]
    assert state["counter"] == {"included": 2, "used": 2, "remaining": 0}
    # 클라이언트 화면에도 같은 값이 보인다
    public = visitor.get(pub(token)).json()
    assert [r["over_limit"] for r in public["revision_requests"]] == [False, False, False]
    # 새 의견은 먼저 미분류로 접수되고, 회차로 확정한 뒤 초과 여부가 계산된다.
    latest = visitor.post(pub(token, "/revision-requests"), json={"body": "수정 4"}).json()
    assert latest["over_limit"] is False
    grouped = client.post(f"{API}/projects/{p['id']}/revision-rounds", json={"request_ids": [latest["id"]]})
    assert grouped.json()["requests"][-1]["over_limit"] is True


def test_template_steps_get_spread_due_dates(client: TestClient) -> None:
    register(client)
    p = make_project(client, use_template=True, start_date="2026-11-02", due_date="2026-12-15")
    tasks = client.get(f"{API}/projects/{p['id']}/tasks").json()
    dues = [t["due_date"] for t in tasks]
    assert dues[-1] == "2026-12-15"  # 마지막 단계는 납기와 같다
    assert dues == sorted(dues) and len(set(dues)) == len(dues)
    assert all("2026-11-02" < d <= "2026-12-15" for d in dues)

    no_dates = make_project(client, use_template=True, start_date=None, due_date=None)
    assert {t["due_date"] for t in client.get(f"{API}/projects/{no_dates['id']}/tasks").json()} == {None}


def test_revision_counter_off_without_included_count(client: TestClient) -> None:
    project, token = setup_shared(client)
    visitor = anon(client)
    res = visitor.post(pub(token, "/revision-requests"), json={"body": "수정해 주세요"})
    assert res.json()["over_limit"] is False
    assert visitor.get(pub(token)).json()["revision"] == {"included": None, "used": 0, "remaining": None}
    grouped = client.post(
        f"{API}/projects/{project['id']}/revision-rounds", json={"request_ids": [res.json()["id"]]}
    )
    assert grouped.json()["counter"] == {"included": None, "used": 1, "remaining": None}


def test_multiple_opinions_form_one_revision_round(client: TestClient) -> None:
    project, token = setup_shared(client, included_revisions=1)
    visitor = anon(client)
    ids = [
        visitor.post(pub(token, "/revision-requests"), json={"body": body}).json()["id"]
        for body in ("버튼 위치", "문구 변경", "간격 조정")
    ]
    grouped = client.post(
        f"{API}/projects/{project['id']}/revision-rounds", json={"request_ids": ids}
    )
    assert grouped.status_code == 200
    assert grouped.json()["counter"] == {"included": 1, "used": 1, "remaining": 0}
    assert {request["round_no"] for request in grouped.json()["requests"]} == {1}
    assert client.post(
        f"{API}/projects/{project['id']}/revision-rounds", json={"request_ids": ids}
    ).status_code == 409


def test_concurrent_revision_requests_get_unique_seq(client: TestClient) -> None:
    p, token = setup_shared(client, included_revisions=10)
    get_write_limiter().reset()
    results: list[int] = []

    def send() -> None:
        res = anon(client).post(pub(token, "/revision-requests"), json={"body": "동시 요청"})
        results.append(res.json()["seq"])

    threads = [threading.Thread(target=send) for _ in range(6)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(results) == [1, 2, 3, 4, 5, 6]


def test_public_write_rate_limit(client: TestClient) -> None:
    _, token = setup_shared(client)
    visitor = anon(client)
    get_write_limiter().reset()
    codes = [
        visitor.post(pub(token, "/revision-requests"), json={"body": "x"}).status_code for _ in range(32)
    ]
    assert codes[:30] == [201] * 30 and codes[30] == 429
    get_write_limiter().reset()


def test_attachments_link_file_and_public_deliverables(client: TestClient) -> None:
    p, token = setup_shared(client)
    task = add_task(client, p["id"], "최종 납품")
    base = f"{API}/projects/{p['id']}/attachments"

    bad = client.post(f"{base}/link", json={"title": "x", "url": "javascript:alert(1)"})
    assert bad.status_code == 422
    link = client.post(
        f"{base}/link", json={"title": "시안 v1", "url": "https://example.com/a", "task_id": task["id"]}
    )
    assert link.status_code == 201

    res = client.post(
        f"{base}/file",
        files={"file": ("final.zip", io.BytesIO(b"PK\x03\x04data"), "application/zip")},
        data={"task_id": task["id"], "kind": "deliverable"},
    )
    assert res.status_code == 201 and res.json()["has_file"] is True
    att_id = res.json()["id"]
    exe = client.post(
        f"{base}/file", files={"file": ("evil.exe", io.BytesIO(b"MZ"), "application/octet-stream")}
    )
    assert exe.status_code == 422

    # 소유자 다운로드
    dl = client.get(f"{API}/attachments/{att_id}/file")
    assert dl.status_code == 200 and dl.content == b"PK\x03\x04data"
    assert dl.headers["cache-control"] == "no-store" and "attachment" in dl.headers["content-disposition"]

    # 클라이언트는 결과물만 본다
    visitor = anon(client)
    deliverables = visitor.get(pub(token)).json()["tasks"][0]["deliverables"]
    assert {d["title"] for d in deliverables} == {"시안 v1", "final.zip"}
    assert visitor.get(pub(token, f"/attachments/{att_id}/file")).content == b"PK\x03\x04data"

    evidence = client.post(
        f"{base}/file",
        files={"file": ("receipt.pdf", io.BytesIO(b"%PDF-1.4"), "application/pdf")},
        data={"kind": "evidence", "doc_type": "receipt"},
    ).json()
    assert visitor.get(pub(token, f"/attachments/{evidence['id']}/file")).status_code == 404

    assert len(client.get(f"{base}?kind=evidence").json()) == 1
    assert client.delete(f"{API}/attachments/{att_id}").status_code == 204
    assert client.get(f"{API}/attachments/{att_id}/file").status_code == 404


def test_link_attachment_saves_and_returns_optional_memo(client: TestClient) -> None:
    p, _ = setup_shared(client)
    base = f"{API}/projects/{p['id']}/attachments/link"
    created = client.post(
        base, json={"title": "참고", "url": "https://example.com/1", "memo": "  고객 확인용  "}
    )
    assert created.status_code == 201, created.text
    assert created.json()["memo"] == "고객 확인용"
    # 다시 조회해도 설명이 남는다
    [listed] = client.get(f"{API}/projects/{p['id']}/attachments").json()
    assert listed["memo"] == "고객 확인용"
    # 파일 첨부와 같은 길이 제한(1,000자)을 쓰고, 빈 설명은 저장하지 않는다
    blank = client.post(base, json={"title": "빈 설명", "url": "https://example.com/2", "memo": "   "})
    assert blank.status_code == 201 and blank.json()["memo"] is None
    too_long = client.post(
        base, json={"title": "긴 설명", "url": "https://example.com/3", "memo": "가" * 1001}
    )
    assert too_long.status_code == 422


def test_other_owners_cannot_touch_sharing(client: TestClient) -> None:
    p, _ = setup_shared(client)
    att = client.post(
        f"{API}/projects/{p['id']}/attachments/link", json={"title": "a", "url": "https://example.com"}
    ).json()
    client.cookies.clear()
    register(client, email="other@example.com")
    assert client.get(f"{API}/projects/{p['id']}/share-link").status_code == 404
    assert client.delete(f"{API}/projects/{p['id']}/share-link").status_code == 404
    assert client.get(f"{API}/projects/{p['id']}/attachments").status_code == 404
    assert client.delete(f"{API}/attachments/{att['id']}").status_code == 404
    assert client.get(f"{API}/projects/{p['id']}/revisions").status_code == 404


def test_f06_attachment_magic_bytes_validation(client: TestClient) -> None:
    from app.db.models import StoredFile
    from app.db.session import get_sessionmaker

    p, _ = setup_shared(client)
    base = f"{API}/projects/{p['id']}/attachments/file"

    for fname, content in [
        ("ok.png", b"\x89PNG\r\n\x1a\nrest"),
        ("ok.jpg", b"\xff\xd8\xff\xe0rest"),
        ("note.txt", "안녕하세요 hello".encode()),
    ]:
        ok = client.post(base, files={"file": (fname, io.BytesIO(content), "application/octet-stream")})
        assert ok.status_code == 201, ok.text

    with get_sessionmaker()() as db:
        before = db.query(StoredFile).count()

    for fname, bad_content in [
        ("empty.pdf", b""),
        ("fake.pdf", b"<html><script>alert(1)</script></html>"),
        ("fake.png", b"MZ\x90\x00"),
        ("bad.txt", b"hello\x00world"),
    ]:
        bad = client.post(base, files={"file": (fname, io.BytesIO(bad_content), "application/octet-stream")})
        assert bad.status_code == 422 and bad.json()["error"]["code"] == "file_type_not_allowed"

    with get_sessionmaker()() as db:
        assert db.query(StoredFile).count() == before


def test_app_build_upload_checks_archive_structure(client: TestClient) -> None:
    p, _ = setup_shared(client, job_type="dev")
    base = f"{API}/projects/{p['id']}/attachments/file"
    for extension, entries in (
        ("apk", ["AndroidManifest.xml", "classes.dex"]),
        ("ipa", ["Payload/Test.app/Info.plist"]),
    ):
        content = io.BytesIO()
        with zipfile.ZipFile(content, "w") as archive:
            for entry in entries:
                archive.writestr(entry, b"test")
        uploaded = client.post(
            base,
            files={"file": (f"build.{extension}", content.getvalue(), "application/octet-stream")},
        )
        assert uploaded.status_code == 201, uploaded.text
        downloaded = client.get(f"{API}/attachments/{uploaded.json()['id']}/file?download=true")
        assert downloaded.status_code == 200
        assert downloaded.headers["content-type"] == "application/octet-stream"
    invalid = client.post(
        base, files={"file": ("fake.apk", b"PK\x03\x04not-a-zip", "application/octet-stream")}
    )
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "file_type_not_allowed"
    missing_manifest = io.BytesIO()
    with zipfile.ZipFile(missing_manifest, "w") as archive:
        archive.writestr("README.txt", b"not an app")
    rejected = client.post(
        base,
        files={"file": ("missing.apk", missing_manifest.getvalue(), "application/octet-stream")},
    )
    assert rejected.status_code == 422


def test_f14_public_project_orders_tasks_by_status_and_exposes_project_deliverables(
    client: TestClient,
) -> None:
    p, token = setup_shared(client)
    t_done = add_task(client, p["id"], "완료 작업")
    client.post(f"{API}/tasks/{t_done['id']}/move", json={"status": "done", "index": 0})
    t_doing = add_task(client, p["id"], "진행 작업")
    client.post(f"{API}/tasks/{t_doing['id']}/move", json={"status": "doing", "index": 0})
    add_task(client, p["id"], "할 일 작업")

    proj_deliv = client.post(
        f"{API}/projects/{p['id']}/attachments/file",
        files={"file": ("proj_final.zip", io.BytesIO(b"PK\x03\x04proj"), "application/zip")},
        data={"kind": "deliverable", "title": "프로젝트 전체 결과물"},
    ).json()

    visitor = anon(client)
    pub_data = visitor.get(pub(token)).json()
    assert [t["title"] for t in pub_data["tasks"]] == ["할 일 작업", "진행 작업", "완료 작업"]
    assert [d["title"] for d in pub_data["deliverables"]] == ["프로젝트 전체 결과물"]
    dl = visitor.get(pub(token, f"/attachments/{proj_deliv['id']}/file"))
    assert dl.status_code == 200 and dl.content == b"PK\x03\x04proj"


def test_f17_attachment_patch_and_invoice_link(client: TestClient) -> None:
    from tests.test_invoices import key, stage_invoice, term_ids
    from tests.test_invoices import project_from_contract as make_contract_project

    register(client)
    project, _ = make_contract_project(client)
    terms = term_ids(client, project["id"])
    inv = stage_invoice(client, project["id"], terms["선금 50%"], "500000", "선금")
    assert client.post(f"{API}/invoices/{inv['id']}/issue", json={}, headers=key()).status_code == 200

    att = client.post(
        f"{API}/projects/{project['id']}/attachments/file",
        files={"file": ("tax.pdf", io.BytesIO(b"%PDF-1.4"), "application/pdf")},
        data={"kind": "evidence", "doc_type": "tax_invoice", "invoice_id": inv["id"]},
    )
    assert att.status_code == 201 and att.json()["invoice_id"] == inv["id"]
    att_id = att.json()["id"]

    delete_res = client.delete(f"{API}/attachments/{att_id}")
    assert delete_res.status_code == 409 and delete_res.json()["error"]["code"] == "attachment_linked"

    patch_res = client.patch(
        f"{API}/attachments/{att_id}",
        json={"title": "수정된 세금계산서", "amount": "500000", "issued_on": "2026-11-28", "memo": "확인"},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["title"] == "수정된 세금계산서" and patch_res.json()["amount"] == "500000"

    bad_url = client.patch(f"{API}/attachments/{att_id}", json={"url": "https://example.com"})
    assert bad_url.status_code == 422

    link = client.post(
        f"{API}/projects/{project['id']}/attachments/link",
        json={"title": "참고", "url": "https://example.com/1"},
    ).json()
    patched_link = client.patch(
        f"{API}/attachments/{link['id']}", json={"url": "https://example.com/2"}
    )
    assert patched_link.status_code == 200 and patched_link.json()["url"] == "https://example.com/2"


def test_f20_public_get_deduplicates_view_events(client: TestClient) -> None:
    p, token = setup_shared(client)
    get_view_event_limiter().reset()
    visitor = anon(client)
    assert visitor.get(pub(token)).status_code == 200
    assert visitor.get(pub(token)).status_code == 200
    events = [
        e for e in client.get(f"{API}/projects/{p['id']}/view-events").json() if e["kind"] == "open"
    ]
    assert len(events) == 1


def test_xc05_attachment_storage_quota_exceeded(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.core.config import get_settings
    from app.db.models import StoredFile
    from app.db.session import get_sessionmaker

    p, _ = setup_shared(client)
    monkeypatch.setattr(get_settings(), "max_user_storage_mb", 0)
    res = client.post(
        f"{API}/projects/{p['id']}/attachments/file",
        files={"file": ("doc.pdf", io.BytesIO(b"%PDF-1.4"), "application/pdf")},
    )
    assert res.status_code == 413 and res.json()["error"]["code"] == "storage_quota_exceeded"
    with get_sessionmaker()() as db:
        assert db.query(StoredFile).count() == 0


def test_share_link_hides_internal_ai_tasks_until_published(client: TestClient) -> None:
    project, token = setup_shared(client, use_template=False)
    project_id = project["id"]
    ordinary = add_task(client, project_id, "기존 공유 단계")
    draft_path = f"{API}/projects/{project_id}/ai/drafts"
    draft = client.post(
        f"{draft_path}/generate",
        json={"event_kind": "meeting_notes_summary", "source_text": "비공개 검토 준비"},
    )
    assert draft.status_code == 201
    result = client.post(f"{draft_path}/{draft.json()['id']}/apply", json={})
    assert result.status_code == 200
    [internal_id] = result.json()["created_task_ids"]

    visitor = anon(client)
    public = visitor.get(pub(token))
    assert public.status_code == 200
    assert [task["id"] for task in public.json()["tasks"]] == [ordinary["id"]]
    assert "비공개 검토 준비" not in public.text
    assert visitor.post(pub(token, f"/tasks/{internal_id}/ack"), json={}).status_code == 404
    feedback = visitor.post(pub(token, f"/tasks/{internal_id}/feedback"), json={"body": "의견"})
    assert feedback.status_code == 404
    revision = visitor.post(
        pub(token, "/revision-requests"), json={"task_id": internal_id, "body": "수정 요청"}
    )
    assert revision.status_code == 404

    publication = client.put(
        f"{API}/client-service/projects/{project_id}/published-tasks",
        json={"task_ids": [ordinary["id"], internal_id]},
    )
    assert publication.status_code == 200
    assert {task["id"] for task in visitor.get(pub(token)).json()["tasks"]} == {ordinary["id"], internal_id}
