"""Project schedules remain scoped to a project and its appointed client."""

from tests.test_client_service import actor, connected, project

CAL = "/api/v1/project-calendar?month=2026-12"


def event(title: str, visibility: str) -> dict:
    return dict(
        title=title,
        notes="Project notes",
        starts_at="2026-12-11T09:00:00+09:00",
        ends_at="2026-12-11T10:00:00+09:00",
        visibility=visibility,
    )


def test_private_and_shared_project_dates_have_separate_client_visibility(client):
    owner, _, approver, _, _, project_id = connected(client)
    outsider, _ = actor(client, "calendar-project-outsider@example.com")
    url = f"/api/v1/projects/{project_id}/calendar-events"

    private = owner.post(url, json=event("Internal planning", "private"))
    proposal = owner.post(url, json=event("Review meeting", "shared"))
    assert private.status_code == 201, private.text
    assert private.json()["state"] == "accepted"
    assert proposal.status_code == 201, proposal.text
    assert proposal.json()["state"] == "pending"
    assert [e["title"] for e in owner.get(CAL).json()] == ["Internal planning", "Review meeting"]

    client_url = CAL + f"&project_id={project_id}"
    client_events = approver.get(client_url)
    assert client_events.status_code == 200
    assert [e["title"] for e in client_events.json()] == ["Review meeting"]
    assert "Internal planning" not in client_events.text
    assert outsider.get(client_url).status_code == 404
    assert approver.get(CAL).json() == []
    assert approver.post(url, json=event("Forged meeting", "shared")).status_code == 404

    decision = url + f"/{proposal.json()['id']}/decision"
    assert owner.post(decision, json={"decision": "accepted"}).status_code == 404
    accepted = approver.post(decision, json={"decision": "accepted"})
    assert accepted.status_code == 200 and accepted.json()["state"] == "accepted"
    assert approver.post(decision, json={"decision": "accepted"}).status_code == 409
    assert [e["title"] for e in approver.get(client_url).json()] == ["Review meeting"]


def test_other_project_and_invalid_schedule_cannot_be_shared(client):
    owner, _, approver, _, _, project_id = connected(client)
    unlinked = project(owner)
    other_url = f"/api/v1/projects/{unlinked}/calendar-events"
    assert owner.post(other_url, json=event("Unlinked meeting", "shared")).status_code == 409
    assert owner.post(other_url, json=event("Owner only", "private")).status_code == 201
    assert approver.get(CAL + f"&project_id={unlinked}").status_code == 404
    assert (
        owner.post(
            f"/api/v1/projects/{project_id}/calendar-events",
            json={**event("Invalid", "private"), "ends_at": "2026-12-11T08:00:00+09:00"},
        ).status_code
        == 422
    )
    detail = owner.get(f"/api/v1/projects/{unlinked}").json()
    assert owner.patch(
        f"/api/v1/projects/{unlinked}", json={"status": "archived", "version": detail["version"]}
    ).status_code == 200
    assert owner.post(other_url, json=event("After archive", "private")).status_code == 409


def test_calendar_revision_keeps_prior_agreement_until_client_accepts(client):
    owner, _, approver, _, _, project_id = connected(client)
    url = f"/api/v1/projects/{project_id}/calendar-events"
    original = owner.post(url, json=event("Original meeting", "shared")).json()
    assert (
        approver.post(url + f"/{original['id']}/decision", json={"decision": "accepted"}).status_code == 200
    )
    revised_body = event("Moved meeting", "shared") | {
        "starts_at": "2026-12-12T09:00:00+09:00",
        "ends_at": "2026-12-12T10:00:00+09:00",
    }
    revision_url = url + f"/{original['id']}/revision"
    proposal = owner.post(revision_url, json=revised_body)
    assert proposal.status_code == 201, proposal.text
    assert proposal.json()["supersedes_event_id"] == original["id"]
    assert owner.post(revision_url, json=revised_body).status_code == 409
    visible = approver.get(CAL + f"&project_id={project_id}").json()
    assert {row["title"] for row in visible} == {"Original meeting", "Moved meeting"}
    assert next(row for row in visible if row["title"] == "Original meeting")["state"] == "accepted"
    decision = url + f"/{proposal.json()['id']}/decision"
    assert approver.post(decision, json={"decision": "accepted"}).status_code == 200
    visible = approver.get(CAL + f"&project_id={project_id}").json()
    assert [row["title"] for row in visible] == ["Moved meeting"]
    assert owner.post(revision_url, json=revised_body).status_code == 409


def test_owner_can_cancel_pending_calendar_proposal(client):
    owner, _, approver, _, _, project_id = connected(client)
    url = f"/api/v1/projects/{project_id}/calendar-events"
    proposal = owner.post(url, json=event("Tentative", "shared")).json()
    cancel = url + f"/{proposal['id']}/cancel"
    assert approver.post(cancel).status_code == 404
    assert owner.post(cancel).json()["state"] == "cancelled"
    assert owner.post(cancel).status_code == 409
    assert approver.get(CAL + f"&project_id={project_id}").json() == []


def test_schedule_source_task_keeps_customer_agreement_separate_from_task_date(client):
    owner, _, approver, _, _, project_id = connected(client)
    url = f"/api/v1/projects/{project_id}/calendar-events"
    task = owner.post(
        f"/api/v1/projects/{project_id}/tasks",
        json={"title": "화면 구현", "due_date": "2026-12-11"},
    ).json()
    private_task = owner.post(
        f"/api/v1/projects/{project_id}/tasks", json={"title": "내부 준비"},
    ).json()
    other_id = project(owner)
    other_task = owner.post(
        f"/api/v1/projects/{other_id}/tasks", json={"title": "다른 고객 작업"},
    ).json()
    other_response = owner.post(
        url, json={**event("Invalid", "private"), "source_task_id": other_task["id"]}
    )
    assert other_response.status_code == 422
    private_response = owner.post(
        url, json={**event("Invalid", "shared"), "source_task_id": private_task["id"]}
    )
    assert private_response.status_code == 422

    created = owner.post(url, json={**event("화면 검수", "shared"), "source_task_id": task["id"]})
    assert created.status_code == 201, created.text
    event_id = created.json()["id"]
    assert created.json()["source_task_title"] == "화면 구현"
    approver.post(url + f"/{event_id}/decision", json={"decision": "accepted"})
    changed = owner.patch(
        f"/api/v1/tasks/{task['id']}",
        json={"due_date": "2026-12-14", "version": task["version"]},
    )
    assert changed.status_code == 200, changed.text
    agreed = approver.get(CAL + f"&project_id={project_id}").json()[0]
    assert agreed["starts_at"].startswith("2026-12-11") or agreed["starts_at"].startswith("2026-12-11T00")
    assert agreed["source_task_due_date"] == "2026-12-14"
    proposed = owner.post(
        url + f"/{event_id}/revision",
        json={
            **event("화면 검수 변경", "shared"),
            "starts_at": "2026-12-14T09:00:00+09:00",
            "ends_at": "2026-12-14T10:00:00+09:00",
        },
    )
    assert proposed.status_code == 201, proposed.text
    assert proposed.json()["source_task_id"] == task["id"]
