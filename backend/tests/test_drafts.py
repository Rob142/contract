"""디자이너 기능: 시안 선택 보드, 시안 이미지 위 핀 피드백."""

import io

from fastapi.testclient import TestClient

from app.api.routes.public import get_write_limiter
from tests.conftest import register
from tests.test_projects import make_project
from tests.test_sharing import anon, pub

API = "/api/v1"
PNG = b"\x89PNG\r\n\x1a\nrest"


def _upload(
    client: TestClient, project_id: str, name: str, content: bytes = PNG, kind: str = "draft"
) -> dict:
    res = client.post(
        f"{API}/projects/{project_id}/attachments/file",
        files={"file": (name, io.BytesIO(content), "application/octet-stream")},
        data={"kind": kind, "title": name.rsplit(".", 1)[0]},
    )
    assert res.status_code == 201, res.text
    return res.json()


def _shared(client: TestClient, **project: object) -> tuple[dict, str]:
    register(client)
    p = make_project(client, **project)
    token = client.post(f"{API}/projects/{p['id']}/share-link").json()["token"]
    get_write_limiter().reset()
    return p, token


def test_draft_board_and_choice(client: TestClient) -> None:
    p, token = _shared(client)
    a = _upload(client, p["id"], "시안 A.png")
    b = _upload(client, p["id"], "시안 B.png")
    _upload(client, p["id"], "최종.png", kind="deliverable")
    visitor = anon(client)

    shown = visitor.get(pub(token)).json()
    assert [d["title"] for d in shown["drafts"]] == ["시안 A", "시안 B"]
    assert all(d["is_image"] for d in shown["drafts"])
    assert shown["draft_choice"] is None
    # 시안은 결과물 목록에 섞이지 않는다
    assert [d["title"] for d in shown["deliverables"]] == ["최종"]

    res = visitor.post(pub(token, f"/drafts/{a['id']}/choose"), json={"requester_name": "김 팀장"})
    assert res.status_code == 201, res.text
    assert res.json()["draft_title"] == "시안 A"

    # 다시 고르면 새 선택이 현재 선택, 이전 선택은 작업자 화면의 기록으로 남는다
    visitor.post(pub(token, f"/drafts/{b['id']}/choose"), json={"note": "B 색감으로"})
    assert visitor.get(pub(token)).json()["draft_choice"]["draft_title"] == "시안 B"
    board = client.get(f"{API}/projects/{p['id']}/drafts").json()
    assert board["choice"]["note"] == "B 색감으로"
    assert [h["chooser_name"] for h in board["history"]] == ["김 팀장"]

    # 고른 시안을 지워도 무엇을 골랐는지는 남는다
    assert client.delete(f"{API}/attachments/{b['id']}").status_code == 204
    board = client.get(f"{API}/projects/{p['id']}/drafts").json()
    assert board["choice"]["draft_title"] == "시안 B"
    assert board["choice"]["attachment_id"] is None


def test_delete_draft_with_pins_is_blocked(client: TestClient) -> None:
    p, token = _shared(client)
    draft = _upload(client, p["id"], "메인 시안.png")
    visitor = anon(client)
    visitor.post(
        pub(token, f"/drafts/{draft['id']}/pins"),
        json={"pins": [{"x": 10, "y": 10, "body": "로고"}]},
    )
    pin_id = client.get(f"{API}/projects/{p['id']}/drafts").json()["drafts"][0]["pins"][0]["id"]

    blocked = client.delete(f"{API}/attachments/{draft['id']}")
    assert blocked.status_code == 409
    assert blocked.json()["error"]["code"] == "attachment_pinned"
    assert "핀" in blocked.json()["error"]["message"]

    # 반영 완료한 핀도 고객 기록이라 삭제를 막고, 시안과 핀은 그대로 남는다
    assert client.patch(f"{API}/pins/{pin_id}", json={"resolved": True}).status_code == 200
    assert client.delete(f"{API}/attachments/{draft['id']}").status_code == 409
    board = client.get(f"{API}/projects/{p['id']}/drafts").json()
    assert board["drafts"][0]["id"] == draft["id"]
    assert [(g["id"], g["body"]) for g in board["drafts"][0]["pins"]] == [(pin_id, "로고")]
    assert board["drafts"][0]["pins"][0]["resolved_at"] is not None


def test_choose_rejects_non_draft_and_foreign(client: TestClient) -> None:
    p, token = _shared(client)
    final = _upload(client, p["id"], "최종.png", kind="deliverable")
    visitor = anon(client)
    assert visitor.post(pub(token, f"/drafts/{final['id']}/choose"), json={}).status_code == 404

    draft = _upload(client, p["id"], "시안.png")
    client.patch(f"{API}/projects/{p['id']}/share-link", json={"allow_feedback": False})
    assert visitor.post(pub(token, f"/drafts/{draft['id']}/choose"), json={}).status_code == 403

    client.post(f"{API}/auth/logout")
    register(client, email="other@example.com")
    assert client.get(f"{API}/projects/{p['id']}/drafts").status_code == 404


def test_pins_become_one_revision_request(client: TestClient) -> None:
    p, token = _shared(client, included_revisions=1)
    draft = _upload(client, p["id"], "메인 시안.png")
    visitor = anon(client)
    pins = [
        {"x": 12.5, "y": 30, "body": "로고 조금 더 크게"},
        {"x": 80, "y": 75.25, "body": "이 파란색 더 어둡게"},
    ]

    res = visitor.post(
        pub(token, f"/drafts/{draft['id']}/pins"), json={"pins": pins, "requester_name": "박 대리"}
    )
    assert res.status_code == 201, res.text
    req = res.json()
    assert req["seq"] == 1 and req["over_limit"] is False
    assert req["body"] == "[시안 핀 피드백] 메인 시안\n1) 로고 조금 더 크게\n2) 이 파란색 더 어둡게"

    shown = visitor.get(pub(token)).json()
    assert shown["revision"]["used"] == 0
    assert shown["revision_requests"][0]["round_no"] is None
    got = shown["drafts"][0]["pins"]
    assert [(g["number"], g["x"], g["y"], g["revision_seq"]) for g in got] == [
        (1, 12.5, 30.0, 1),
        (2, 80.0, 75.25, 1),
    ]

    # 핀 의견은 회차로 묶기 전까지 횟수에 포함되지 않는다.
    second = visitor.post(
        pub(token, f"/drafts/{draft['id']}/pins"), json={"pins": [{"x": 50, "y": 50, "body": "여백"}]}
    )
    assert second.json()["over_limit"] is False
    assert [g["number"] for g in visitor.get(pub(token)).json()["drafts"][0]["pins"]] == [1, 2, 3]

    # 작업자가 핀을 "반영 완료"로 표시한다
    pin_id = got[0]["id"]
    done = client.patch(f"{API}/pins/{pin_id}", json={"resolved": True})
    assert done.status_code == 200 and done.json()["resolved_at"] is not None
    assert client.patch(f"{API}/pins/{pin_id}", json={"resolved": False}).json()["resolved_at"] is None


def test_pins_need_image_draft(client: TestClient) -> None:
    p, token = _shared(client)
    pdf = _upload(client, p["id"], "시안.pdf", content=b"%PDF-1.4")
    visitor = anon(client)
    res = visitor.post(
        pub(token, f"/drafts/{pdf['id']}/pins"), json={"pins": [{"x": 1, "y": 1, "body": "x"}]}
    )
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "pins_need_image"
    bad = visitor.post(
        pub(token, f"/drafts/{pdf['id']}/pins"), json={"pins": [{"x": 101, "y": 1, "body": "x"}]}
    )
    assert bad.status_code == 422


def test_pin_update_is_owner_only(client: TestClient) -> None:
    p, token = _shared(client)
    draft = _upload(client, p["id"], "시안.png")
    anon(client).post(
        pub(token, f"/drafts/{draft['id']}/pins"), json={"pins": [{"x": 1, "y": 1, "body": "x"}]}
    )
    pin_id = client.get(f"{API}/projects/{p['id']}/drafts").json()["drafts"][0]["pins"][0]["id"]
    client.post(f"{API}/auth/logout")
    register(client, email="other@example.com")
    assert client.patch(f"{API}/pins/{pin_id}", json={"resolved": True}).status_code == 404


def test_public_image_preview(client: TestClient) -> None:
    p, token = _shared(client)
    draft = _upload(client, p["id"], "시안.png")
    visitor = anon(client)
    shown = visitor.get(pub(token, f"/attachments/{draft['id']}/file?preview=true"))
    assert shown.status_code == 200
    assert shown.headers["content-type"] == "image/png"
    assert shown.headers["content-disposition"].startswith("inline")
    # 미리보기가 아니면 내려받기로 준다
    dl = visitor.get(pub(token, f"/attachments/{draft['id']}/file"))
    assert dl.headers["content-disposition"].startswith("attachment")

    evidence = _upload(client, p["id"], "영수증.png", kind="evidence")
    assert visitor.get(pub(token, f"/attachments/{evidence['id']}/file?preview=true")).status_code == 404
