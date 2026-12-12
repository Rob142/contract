from tests.test_client_service import actor, workspace
from tests.test_projects import make_project


def test_usage_is_scoped_to_owner(client):
    owner, _ = actor(client, "owner@example.com")
    other, _ = actor(client, "other@example.com")
    path = "/api/v1/users/me/plan-usage"
    wid = workspace(owner)
    project = make_project(owner, job_type="design")
    assert owner.get(path).json()["projects"] == 1
    assert other.get(path).json()["projects"] == 0
    assert owner.get(path + "?workspace=" + wid).json() == {"projects": 0, "seats": 1}
    assert other.get(path + "?workspace=" + wid).status_code == 404
    owner.patch("/api/v1/projects/" + project["id"], json={"status": "completed"})
    assert owner.get(path).json()["projects"] == 0
