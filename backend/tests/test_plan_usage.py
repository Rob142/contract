from io import BytesIO

from app.core.config import get_settings
from tests.test_client_service import actor, team, workspace
from tests.test_projects import make_project

PATH = "/api/v1/users/me/plan-usage"


def test_usage_is_scoped_to_owner(client):
    owner, _ = actor(client, "owner@example.com")
    other, _ = actor(client, "other@example.com")
    wid = workspace(owner)
    project = make_project(owner, job_type="design")
    assert owner.get(PATH).json()["projects"] == 1
    assert other.get(PATH).json()["projects"] == 0
    assert owner.get(PATH + "?workspace=" + wid).json() == {"projects": 0, "seats": 1}
    assert other.get(PATH + "?workspace=" + wid).status_code == 404
    owner.patch("/api/v1/projects/" + project["id"], json={"status": "completed"})
    assert owner.get(PATH).json()["projects"] == 0


def test_usage_reports_real_storage_and_team_seats(client):
    owner, _ = actor(client, "owner@example.com")
    member, _ = actor(client, "member@example.com")
    wid = workspace(owner)
    team(owner, wid, member, "member@example.com")
    # 소유자만 팀 좌석 수를 본다. 다른 구성원에게는 작업공간의 존재도 알리지 않는다.
    assert owner.get(PATH + "?workspace=" + wid).json()["seats"] == 2
    assert member.get(PATH + "?workspace=" + wid).status_code == 404
    project = make_project(owner, job_type="design")
    content = b"private artwork file"
    uploaded = owner.post(
        f"/api/v1/projects/{project['id']}/attachments/file",
        files={"file": ("art.txt", BytesIO(content), "text/plain")},
        data={"kind": "deliverable"},
    )
    assert uploaded.status_code == 201, uploaded.text
    usage = owner.get(PATH).json()
    assert usage["used"] == len(content)
    assert usage["limit"] == get_settings().max_user_storage_mb * 1024 * 1024
    assert usage["files"] == [{"name": "art.txt", "size": len(content), "project": project["id"]}]
    assert member.get(PATH).json()["used"] == 0
