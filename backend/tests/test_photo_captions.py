"""Photo captions through the portfolio and client-facing API endpoints."""

from fastapi.testclient import TestClient

from tests.conftest import register
from tests.test_client_service import P, connected, delivery
from tests.test_projects import add_task, make_project
from tests.test_settlement_portfolio import upload_portfolio_photos
from tests.test_sharing import anon, pub

API = "/api/v1"


def upload_photo(client: TestClient, project_id: str, memo: str, **fields: str) -> str:
    result = client.post(
        f"{API}/projects/{project_id}/attachments/file",
        files={"file": ("photo.png", b"\x89PNG\r\n\x1a\nimage", "image/png")},
        data={"kind": "deliverable", "memo": f"  {memo}  ", **fields},
    )
    assert result.status_code == 201, result.text
    assert result.json()["memo"] == memo
    return result.json()["id"]


def test_portfolio_captions_persist_and_fall_back_to_attachment_memo(client: TestClient) -> None:
    register(client)
    project_id = make_project(client)["id"]
    custom_id = upload_photo(client, project_id, "원본 설명")
    fallback_id = upload_photo(client, project_id, "첨부 설명")
    photo_ids = [custom_id, fallback_id, *upload_portfolio_photos(client, project_id, count=3)]

    draft = client.post(f"{API}/projects/{project_id}/portfolio-draft")
    assert draft.status_code == 200, draft.text
    assert {asset["attachment_id"]: asset["caption"] for asset in draft.json()["assets"]}[custom_id] == (
        "원본 설명"
    )

    created = client.post(
        f"{API}/portfolio",
        json={
            "project_id": project_id,
            "title": "작업 모음",
            "asset_ids": photo_ids,
            "asset_captions": {custom_id: "  사진 설명  ", fallback_id: "  "},
        },
    )
    assert created.status_code == 201, created.text
    item = created.json()
    assert [asset["caption"] for asset in item["assets"]] == ["사진 설명", "첨부 설명", None, None, None]
    path = f"{API}/portfolio/{item['id']}"

    published = client.patch(
        path,
        json={"status": "ready", "visibility": "public", "asset_ids": list(reversed(photo_ids))},
    )
    assert published.status_code == 200, published.text
    assert published.json()["assets"][-1]["caption"] == "사진 설명"

    version = published.json()["version"]
    assert client.patch(path, json={"asset_captions": {custom_id: "가" * 301}}).status_code == 422
    captions = {custom_id: "  새 설명  ", photo_ids[2]: f"  {'가' * 300}  "}
    updated = client.patch(
        path,
        json={"version": version, "asset_captions": captions},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["version"] != version
    stale = client.patch(path, json={"version": version, "asset_captions": {custom_id: "이전 버전"}})
    assert stale.status_code == 409, stale.text

    public_path = f"{API}/public/portfolio/{published.json()['share_slug']}"
    for result in (
        client.get(path),
        client.get(f"{API}/portfolio"),
        anon(client).get(public_path),
    ):
        assert result.status_code == 200, result.text
        body = result.json()
        assets = body["items"][0]["assets"] if "items" in body else body["assets"]
        captions = {asset["attachment_id"]: asset["caption"] for asset in assets}
        assert captions[custom_id] == "새 설명"
        assert captions[fallback_id] == "첨부 설명"
        assert captions[photo_ids[2]] == "가" * 300

    cleared = client.patch(path, json={"asset_captions": {custom_id: "   "}})
    assert cleared.status_code == 200, cleared.text
    assert anon(client).get(public_path).json()["assets"][-1]["caption"] == "원본 설명"


def test_uploaded_photo_memos_are_in_client_share(client: TestClient) -> None:
    register(client)
    project_id = make_project(client)["id"]
    task_id = add_task(client, project_id, "최종 납품")["id"]
    project_photo = upload_photo(client, project_id, "프로젝트 사진")
    task_photo = upload_photo(client, project_id, "작업 사진", task_id=task_id)
    hidden_photo = upload_photo(client, project_id, "비공개 사진", kind="other")

    share = client.post(f"{API}/projects/{project_id}/share-link")
    assert share.status_code == 201, share.text
    result = anon(client).get(pub(share.json()["token"]))
    assert result.status_code == 200, result.text
    body = result.json()
    assert {a["id"]: a["memo"] for a in body["deliverables"]} == {project_photo: "프로젝트 사진"}
    assert {a["id"]: a["memo"] for a in body["tasks"][0]["deliverables"]} == {task_photo: "작업 사진"}
    assert hidden_photo not in result.text


def test_client_project_delivery_preserves_photo_memo_at_submission(client: TestClient) -> None:
    owner, _, reviewer, _, _, project_id = connected(client)
    photo_id = upload_photo(owner, project_id, "제출 당시 설명")
    delivery(owner, project_id, photo_id)
    edited = owner.patch(f"{API}/attachments/{photo_id}", json={"memo": "수정한 설명"})
    assert edited.status_code == 200, edited.text

    result = reviewer.get(f"{P}/projects/{project_id}")
    assert result.status_code == 200, result.text
    attachment = result.json()["deliveries"][0]["payload"]["attachments"][0]
    assert attachment["id"] == photo_id
    assert attachment["memo"] == "제출 당시 설명"
