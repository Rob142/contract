"""사진가 기능: 파일 번호 셀렉, 촬영일 기준 일정, 사진 계약 확인 항목."""

import pytest
from fastapi.testclient import TestClient

from app.analysis.rules import rules_for
from app.api.routes.public import get_write_limiter
from app.core.errors import AppError
from app.services.photo import parse_shot_numbers
from tests.conftest import register
from tests.test_projects import make_project
from tests.test_sharing import anon, pub

API = "/api/v1"


# ---------------------------------------------------------------- 번호 읽기
@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("3, 17 22\n45", [3, 17, 22, 45]),
        ("IMG_0234.jpg, DSC01234.ARW", [234, 1234]),
        ("10-12, 11", [10, 11, 12]),
        ("IMG_0010 ~ IMG_0012", [10, 11, 12]),
        ("12-10", [10, 11, 12]),
        ("사진 5번, 7번", [5, 7]),
        ("0007 7 007", [7]),
    ],
)
def test_parse_shot_numbers(raw: str, expected: list[int]) -> None:
    assert parse_shot_numbers(raw) == expected


@pytest.mark.parametrize(("raw", "reason"), [("사진 몇 장", "empty"), ("1-5000", "range_too_large")])
def test_parse_shot_numbers_rejects(raw: str, reason: str) -> None:
    with pytest.raises(AppError) as err:
        parse_shot_numbers(raw)
    assert err.value.details == {"reason": reason}


# ---------------------------------------------------------------- 셀렉
def _photo_project(client: TestClient, **extra: object) -> tuple[dict, str]:
    register(client)
    p = make_project(client, job_type="photography", **extra)
    catalog = client.put(
        f"{API}/projects/{p['id']}/photo-sources",
        json={
            "raw": "CameraA/IMG_0001.jpg\nCameraA/IMG_0003.jpg\nCameraA/IMG_0005.jpg\nCameraA/IMG_0006.jpg"
        },
    )
    assert catalog.status_code == 200, catalog.text
    token = client.post(f"{API}/projects/{p['id']}/share-link").json()["token"]
    get_write_limiter().reset()
    return p, token


def test_client_sends_selection_and_over_count(client: TestClient) -> None:
    p, token = _photo_project(client, included_shots=3)
    visitor = anon(client)

    shown = visitor.get(pub(token)).json()
    assert shown["selection"] == {"included": 3, "current": None, "over": 0, "history": []}

    unconfirmed = visitor.post(pub(token, "/selections"), json={"raw": "1, 3, 5, 6"})
    assert unconfirmed.status_code == 409
    assert unconfirmed.json()["error"]["code"] == "selection_overage_unconfirmed"

    res = visitor.post(
        pub(token, "/selections"),
        json={
            "raw": "IMG_0001.jpg, IMG_0003.jpg\n5-6",
            "requester_name": "박 대리",
            "note": "5번 밝게",
            "confirm_overage": True,
        },
    )
    assert res.status_code == 201, res.text
    state = res.json()
    assert state["current"]["numbers"] == [1, 3, 5, 6]
    assert state["current"]["count"] == 4
    assert len(state["current"]["files"]) == 4
    assert state["current"]["requester_name"] == "박 대리"
    assert state["over"] == 1

    # 다시 보내면 새 셀렉이 현재 셀렉이 되고, 이전 것은 작업자 화면의 기록으로 남는다
    visitor.post(pub(token, "/selections"), json={"raw": "1, 3"})
    mine = client.get(f"{API}/projects/{p['id']}/selection").json()
    assert mine["current"]["numbers"] == [1, 3]
    assert mine["over"] == 0
    assert [h["numbers"] for h in mine["history"]] == [[1, 3, 5, 6]]
    # 고객 화면에는 이전 기록을 보내지 않는다
    assert visitor.get(pub(token)).json()["selection"]["history"] == []

    # 포함 컷 수를 바꾸면 초과 수가 바로 다시 계산된다
    client.patch(f"{API}/projects/{p['id']}", json={"included_shots": 1})
    assert client.get(f"{API}/projects/{p['id']}/selection").json()["over"] == 1


def test_selection_errors(client: TestClient) -> None:
    p, token = _photo_project(client)
    visitor = anon(client)
    bad = visitor.post(pub(token, "/selections"), json={"raw": "마음에 드는 거 전부"})
    assert bad.status_code == 422
    assert bad.json()["error"]["code"] == "invalid_selection"

    # 피드백을 막은 링크에서는 셀렉도 받지 않는다
    client.patch(f"{API}/projects/{p['id']}/share-link", json={"allow_feedback": False})
    assert visitor.post(pub(token, "/selections"), json={"raw": "1"}).status_code == 403


def test_photo_selection_uses_real_file_identity_and_preserves_history(client: TestClient) -> None:
    p, token = _photo_project(client)
    catalog = client.put(
        f"{API}/projects/{p['id']}/photo-sources",
        json={"raw": "CameraA/IMG_0001.CR2\nCameraB/IMG_0001.CR2\nCameraA/IMG_0002.CR2"},
    )
    assert catalog.status_code == 200
    visitor = anon(client)
    preview = visitor.post(pub(token, "/selections/preview"), json={"raw": "1, 2, 2, 999"})
    assert preview.status_code == 200, preview.text
    assert {issue["reason"] for issue in preview.json()["issues"]} == {
        "ambiguous",
        "duplicate",
        "unregistered",
    }
    assert visitor.post(pub(token, "/selections"), json={"raw": "1, 2"}).status_code == 422
    chosen = visitor.post(
        pub(token, "/selections"),
        json={"raw": "CameraA/IMG_0001.CR2, CameraB/IMG_0001.CR2"},
    )
    assert chosen.status_code == 201, chosen.text
    assert chosen.json()["current"]["count"] == 2
    assert chosen.json()["current"]["numbers"] == [1, 1]
    assert {f["source"] for f in chosen.json()["current"]["files"]} == {"CameraA", "CameraB"}
    previous_id = catalog.json()["files"][0]["id"]
    unchanged = client.put(
        f"{API}/projects/{p['id']}/photo-sources",
        json={"raw": "CameraA/IMG_0001.CR2\nCameraB/IMG_0001.CR2\nCameraA/IMG_0002.CR2"},
    )
    assert unchanged.json()["files"][0]["id"] == previous_id
    checked = visitor.post(pub(token, "/selections/preview"), json={"raw": "CameraA/IMG_0001.CR2"})
    assert checked.json()["valid"] is True
    client.put(f"{API}/projects/{p['id']}/photo-sources", json={"raw": "CameraC/NEW_0001.CR2"})
    stale = visitor.post(
        pub(token, "/selections"),
        json={"raw": "1", "expected_file_ids": [checked.json()["files"][0]["id"]]},
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "selection_catalog_changed"
    saved = client.get(f"{API}/projects/{p['id']}/selection").json()["current"]
    assert {f["source"] for f in saved["files"]} == {"CameraA", "CameraB"}


def test_selection_only_for_photography(client: TestClient) -> None:
    register(client)
    p = make_project(client)  # 기본 직군 = design
    token = client.post(f"{API}/projects/{p['id']}/share-link").json()["token"]
    get_write_limiter().reset()
    visitor = anon(client)
    assert visitor.get(pub(token)).json()["selection"] is None
    res = visitor.post(pub(token, "/selections"), json={"raw": "1, 2"})
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "selection_not_available"


def test_selection_is_private_to_owner(client: TestClient) -> None:
    p, _ = _photo_project(client)
    client.post(f"{API}/auth/logout")
    register(client, email="other@example.com")
    assert client.get(f"{API}/projects/{p['id']}/selection").status_code == 404


# ---------------------------------------------------------------- 촬영일 기준 일정
def _dues(client: TestClient, project_id: str) -> dict[str, str | None]:
    return {t["title"]: t["due_date"] for t in client.get(f"{API}/projects/{project_id}/tasks").json()}


def test_photo_template_follows_shoot_date(client: TestClient) -> None:
    register(client)
    p = make_project(client, job_type="photography", use_template=True, shoot_date="2026-12-10")
    assert p["shoot_date"] == "2026-12-10"
    assert _dues(client, p["id"]) == {
        "촬영 협의": "2026-12-03",
        "촬영": "2026-12-10",
        "보정·검수": "2026-12-20",
        "최종 납품": "2026-12-24",
    }

    # 비가 와서 촬영을 미루면 단계 마감도 같이 밀린다
    res = client.patch(f"{API}/projects/{p['id']}", json={"shoot_date": "2026-12-17"})
    assert res.status_code == 200, res.text
    assert _dues(client, p["id"])["최종 납품"] == "2026-12-31"

    # 마감일을 직접 고친 단계는 촬영일 기준이 풀려서 더는 따라가지 않는다
    tasks = {t["title"]: t for t in client.get(f"{API}/projects/{p['id']}/tasks").json()}
    edited = client.patch(
        f"{API}/tasks/{tasks['최종 납품']['id']}",
        json={"due_date": "2027-01-05", "version": tasks["최종 납품"]["version"]},
    ).json()
    assert edited["shoot_offset_days"] is None
    client.patch(f"{API}/projects/{p['id']}", json={"shoot_date": "2026-12-20"})
    dues = _dues(client, p["id"])
    assert dues["최종 납품"] == "2027-01-05"
    assert dues["보정·검수"] == "2026-12-30"


def test_task_set_to_shoot_offset(client: TestClient) -> None:
    register(client)
    p = make_project(client, job_type="photography", use_template=True)
    tasks = {t["title"]: t for t in client.get(f"{API}/projects/{p['id']}/tasks").json()}
    # 촬영일이 없을 때는 기준만 남고 마감일은 기간을 나눈 기본값 (11/12~11/20, 4단계 중 2번째)
    assert tasks["촬영"]["shoot_offset_days"] == 0
    assert tasks["촬영"]["due_date"] == "2026-11-16"

    res = client.patch(f"{API}/tasks/{tasks['보정·검수']['id']}", json={"shoot_offset_days": 5})
    assert res.json()["shoot_offset_days"] == 5
    client.patch(f"{API}/projects/{p['id']}", json={"shoot_date": "2026-11-15"})
    dues = _dues(client, p["id"])
    assert dues["보정·검수"] == "2026-11-20"
    assert dues["촬영"] == "2026-11-15"


def test_completed_photo_task_due_is_not_rewritten(client: TestClient) -> None:
    register(client)
    p = make_project(client, job_type="photography", use_template=True, shoot_date="2026-12-10")
    task = next(t for t in client.get(f"{API}/projects/{p['id']}/tasks").json() if t["title"] == "촬영")
    done = client.post(f"{API}/tasks/{task['id']}/move", json={"status": "done", "index": 0})
    assert done.status_code == 200, done.text
    client.patch(f"{API}/projects/{p['id']}", json={"shoot_date": "2026-12-17"})
    assert _dues(client, p["id"])["촬영"] == "2026-12-10"


def test_other_job_template_has_no_shoot_offset(client: TestClient) -> None:
    register(client)
    p = make_project(client, use_template=True, shoot_date="2026-11-15")
    tasks = client.get(f"{API}/projects/{p['id']}/tasks").json()
    assert {t["shoot_offset_days"] for t in tasks} == {None}


# ---------------------------------------------------------------- 계약 확인 항목
def test_photography_contract_checks() -> None:
    ids = [r.id for r in rules_for("photography")]
    assert [i for i in ids if i.startswith("PHT-")] == [f"PHT-00{n}" for n in range(1, 9)]
    assert len(ids) == len(set(ids))
