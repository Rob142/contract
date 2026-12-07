"""R3 schedule decisions through the client API and persisted deadlines."""

from datetime import date
from decimal import Decimal
from uuid import UUID

import pytest

from app.db.models import BillingEntitlement, ProjectCalendarEvent, ProjectObligation, ScopeVersion, Task
from app.db.session import get_sessionmaker
from tests.test_client_service import P, actor, connected, post, project
from tests.test_project_calendar import CAL, event
from tests.test_project_review_invitations import accept_review, review_invitations


def add_obligation(db, project_id, scope_id=None):
    obligation = ProjectObligation(
        project_id=UUID(project_id),
        scope_version_id=scope_id,
        seq=1,
        kind="deliverable",
        title="Design handover",
        due_date=date(2026, 12, 11),
    )
    db.add(obligation)
    db.flush()
    return obligation


def test_r3_keeps_agreed_deadlines_until_acceptance(client):
    owner, _, approver, _, _, project_id = connected(client)
    url = f"/api/v1/projects/{project_id}/calendar-events"
    with get_sessionmaker()() as db:
        scope = ScopeVersion(project_id=UUID(project_id), seq=1, source_kind="manual", total_amount=3300000)
        db.add(scope)
        db.flush()
        obligation = add_obligation(db, project_id, scope.id)
        task = Task(project_id=UUID(project_id), title="Deliver design", due_date=obligation.due_date)
        db.add(task)
        db.flush()
        dependent = Task(
            project_id=UUID(project_id),
            title="Follow-up",
            depends_on_task_id=task.id,
            due_date=date(2026, 12, 15),
        )
        entitlement = BillingEntitlement(
            project_id=UUID(project_id),
            scope_version_id=scope.id,
            obligation_id=obligation.id,
            seq=1,
            kind="obligation",
            label="Delivery fee",
            amount=1100000,
        )
        db.add_all((dependent, entitlement))
        db.flush()
        scope_id, obligation_id, task_id = scope.id, obligation.id, task.id
        dependent_id, entitlement_id = dependent.id, entitlement.id
        db.commit()

    created = owner.post(
        url,
        json=event("Agreed", "shared")
        | {
            "source_task_id": str(task_id),
            "source_obligation_id": str(obligation_id),
        },
    )
    assert created.status_code == 201, created.text
    original = created.json()
    original_id = UUID(original["id"])
    assert approver.post(f"{url}/{original_id}/decision", json={"decision": "accepted"}).status_code == 200

    def assert_persisted(original_state, due_date):
        with get_sessionmaker()() as db:
            assert db.get(ProjectCalendarEvent, original_id).state == original_state
            assert db.get(Task, task_id).due_date == due_date
            assert db.get(ProjectObligation, obligation_id).due_date == due_date
            assert db.get(Task, dependent_id).due_date == date(2026, 12, 15)
            assert db.get(ScopeVersion, scope_id).total_amount == Decimal("3300000")
            assert db.get(BillingEntitlement, entitlement_id).amount == Decimal("1100000")

    revised_body = event("Moved", "shared") | {
        "starts_at": "2026-12-12T14:30:00Z",
        "ends_at": "2026-12-12T15:30:00Z",
    }
    revision_url = f"{url}/{original_id}/revision"
    for decision in ("declined", "accepted"):
        response = owner.post(revision_url, json=revised_body)
        assert response.status_code == 201, response.text
        proposed = response.json()
        visible = approver.get(f"{CAL}&project_id={project_id}").json()
        assert next(row for row in visible if row["id"] == proposed["id"]) == proposed
        assert proposed["state"] == "pending"
        assert proposed["previous_starts_at"] == original["starts_at"]
        assert proposed["previous_ends_at"] == original["ends_at"]
        assert proposed["source_task_id"] == str(task_id)
        assert proposed["source_task_due_date"] == "2026-12-11"
        assert proposed["source_obligation_id"] == str(obligation_id)
        assert proposed["source_obligation_title"] == "Design handover"
        assert proposed["source_obligation_due_date"] == "2026-12-11"
        assert proposed["proposed_due_date"] == "2026-12-13"
        assert_persisted("accepted", date(2026, 12, 11))

        decision_url = f"{url}/{proposed['id']}/decision"
        response = approver.post(decision_url, json={"decision": decision})
        assert response.status_code == 200, response.text
        assert response.json()["state"] == decision
        assert approver.post(decision_url, json={"decision": decision}).status_code == 409
        if decision == "declined":
            assert_persisted("accepted", date(2026, 12, 11))
        else:
            assert response.json()["source_obligation_due_date"] == proposed["proposed_due_date"]
            assert response.json()["source_task_due_date"] == proposed["proposed_due_date"]
            assert_persisted("cancelled", date.fromisoformat(proposed["proposed_due_date"]))


def test_r3_rejects_obligations_from_another_project_and_allows_unlinking(client):
    owner, _, approver, _, _, project_id = connected(client)
    other_project = project(owner)
    with get_sessionmaker()() as db:
        own_id = add_obligation(db, project_id).id
        other_id = add_obligation(db, other_project).id
        db.commit()

    url = f"/api/v1/projects/{project_id}/calendar-events"
    body = event("Design review", "shared")
    invalid = body | {"source_obligation_id": str(other_id)}
    response = owner.post(url, json=invalid)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_source_obligation"

    response = owner.post(url, json=body | {"source_obligation_id": str(own_id)})
    assert response.status_code == 201, response.text
    original_id = response.json()["id"]
    assert approver.post(f"{url}/{original_id}/decision", json={"decision": "accepted"}).status_code == 200
    revision_url = f"{url}/{original_id}/revision"
    response = owner.post(revision_url, json=invalid)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_source_obligation"

    response = owner.post(revision_url, json=body | {"source_obligation_id": None})
    assert response.status_code == 201, response.text
    assert response.json()["source_obligation_id"] is None


def test_r3_keeps_task_obligation_link_with_proposal_and_clears_it_on_delete(client):
    owner, _, approver, _, _, project_id = connected(client)
    with get_sessionmaker()() as db:
        obligation = add_obligation(db, project_id)
        task = Task(
            project_id=UUID(project_id),
            title="Deliver design",
            obligation_id=obligation.id,
            due_date=date(2026, 12, 10),
            shoot_offset_days=2,
        )
        db.add(task)
        db.flush()
        task_id, obligation_id = task.id, obligation.id
        db.commit()

    url = f"/api/v1/projects/{project_id}/calendar-events"
    response = owner.post(url, json=event("Design review", "shared") | {"source_task_id": str(task_id)})
    assert response.status_code == 201, response.text
    proposal = response.json()
    assert proposal["source_obligation_id"] == str(obligation_id)

    # The proposal still refers to the obligation shown at proposal time.
    with get_sessionmaker()() as db:
        db.get(Task, task_id).obligation_id = None
        db.get(ProjectObligation, obligation_id).due_date = date(2026, 12, 10)
        db.commit()

    response = approver.post(f"{url}/{proposal['id']}/decision", json={"decision": "accepted"})
    assert response.status_code == 200, response.text
    assert response.json()["source_obligation_due_date"] == "2026-12-11"
    with get_sessionmaker()() as db:
        task = db.get(Task, task_id)
        assert task.due_date == date(2026, 12, 11)
        assert task.shoot_offset_days is None
        db.delete(db.get(ProjectObligation, obligation_id))
        db.commit()
        accepted = db.get(ProjectCalendarEvent, UUID(proposal["id"]))
        assert accepted.state == "accepted" and accepted.source_obligation_id is None


def test_r3_acceptance_does_not_republish_a_task_made_private(client):
    owner, _, approver, _, _, project_id = connected(client)
    tasks_url = f"/api/v1/projects/{project_id}/tasks"
    created = owner.post(tasks_url, json={"title": "Internal handover", "due_date": "2026-12-10"})
    assert created.status_code == 201, created.text
    task_id = created.json()["id"]
    client_project_url = f"{P}/projects/{project_id}"
    publish_url = f"{client_project_url}/published-tasks"
    assert owner.put(publish_url, json={"task_ids": [task_id]}).status_code == 200

    url = f"/api/v1/projects/{project_id}/calendar-events"
    proposal = owner.post(url, json=event("Review meeting", "shared") | {"source_task_id": task_id})
    assert proposal.status_code == 201, proposal.text
    assert proposal.json()["source_task_id"] == task_id
    cleared = owner.patch(f"/api/v1/tasks/{task_id}", json={"due_date": None})
    assert cleared.status_code == 200 and cleared.json()["due_date"] is None
    assert owner.put(publish_url, json={"task_ids": []}).status_code == 200
    assert approver.get(client_project_url).json()["tasks"] == []

    accepted = approver.post(f"{url}/{proposal.json()['id']}/decision", json={"decision": "accepted"})
    assert accepted.status_code == 200, accepted.text
    assert accepted.json()["state"] == "accepted"
    assert accepted.json()["source_task_id"] is None
    assert accepted.json()["source_task_title"] is None
    assert approver.get(client_project_url).json()["tasks"] == []
    with get_sessionmaker()() as db:
        task = db.get(Task, UUID(task_id))
        assert task.due_date is None and task.client_visible is False


@pytest.mark.parametrize("replace_task", [True, False], ids=["replace", "unlink"])
def test_r3_revision_defaults_obligation_from_the_changed_task(client, replace_task):
    owner, _, approver, _, _, project_id = connected(client)
    original_due = date(2026, 12, 11)
    with get_sessionmaker()() as db:
        old_obligation = add_obligation(db, project_id)
        new_obligation = add_obligation(db, project_id)
        old_task = Task(
            project_id=UUID(project_id),
            title="Original task",
            obligation_id=old_obligation.id,
            due_date=original_due,
        )
        new_task = Task(
            project_id=UUID(project_id),
            title="Replacement task",
            obligation_id=new_obligation.id,
            due_date=original_due,
        )
        db.add_all((old_task, new_task))
        db.flush()
        old_task_id, new_task_id = old_task.id, new_task.id
        old_obligation_id, new_obligation_id = old_obligation.id, new_obligation.id
        db.commit()

    url = f"/api/v1/projects/{project_id}/calendar-events"
    created = owner.post(url, json=event("Agreed", "shared") | {"source_task_id": str(old_task_id)})
    assert created.status_code == 201, created.text
    assert created.json()["source_obligation_id"] == str(old_obligation_id)
    original_id = created.json()["id"]
    approved = approver.post(f"{url}/{original_id}/decision", json={"decision": "accepted"})
    assert approved.status_code == 200, approved.text

    revised = owner.post(
        f"{url}/{original_id}/revision",
        json=event("Moved", "shared")
        | {
            "starts_at": "2026-12-13T09:00:00+09:00",
            "ends_at": "2026-12-13T10:00:00+09:00",
            "source_task_id": str(new_task_id) if replace_task else None,
        },
    )
    assert revised.status_code == 201, revised.text
    proposed = revised.json()
    assert proposed["source_obligation_id"] == (str(new_obligation_id) if replace_task else None)
    accepted = approver.post(f"{url}/{proposed['id']}/decision", json={"decision": "accepted"})
    assert accepted.status_code == 200, accepted.text
    with get_sessionmaker()() as db:
        assert db.get(Task, old_task_id).due_date == original_due
        assert db.get(ProjectObligation, old_obligation_id).due_date == original_due
        expected = date(2026, 12, 13) if replace_task else original_due
        assert db.get(Task, new_task_id).due_date == expected
        assert db.get(ProjectObligation, new_obligation_id).due_date == expected


def test_r3_acceptance_freezes_photo_task_even_when_due_date_matches(client):
    owner, _, approver, _, _, project_id = connected(client)
    project_url = f"/api/v1/projects/{project_id}"
    photo_project = owner.patch(project_url, json={"job_type": "photography", "shoot_date": "2026-12-09"})
    assert photo_project.status_code == 200, photo_project.text
    created = owner.post(f"{project_url}/tasks", json={"title": "Photo delivery"})
    assert created.status_code == 201, created.text
    task_id = created.json()["id"]
    scheduled = owner.patch(f"/api/v1/tasks/{task_id}", json={"shoot_offset_days": 2})
    assert scheduled.status_code == 200, scheduled.text
    assert scheduled.json()["due_date"] == "2026-12-11"

    url = f"{project_url}/calendar-events"
    proposal = owner.post(url, json=event("Photo delivery review", "shared") | {"source_task_id": task_id})
    assert proposal.status_code == 201, proposal.text
    assert proposal.json()["proposed_due_date"] == scheduled.json()["due_date"]
    accepted = approver.post(f"{url}/{proposal.json()['id']}/decision", json={"decision": "accepted"})
    assert accepted.status_code == 200, accepted.text

    moved = owner.patch(project_url, json={"shoot_date": "2026-12-15"})
    assert moved.status_code == 200, moved.text
    tasks = owner.get(f"{project_url}/tasks")
    assert tasks.status_code == 200, tasks.text
    task = next(row for row in tasks.json() if row["id"] == task_id)
    assert task["shoot_offset_days"] is None
    assert task["due_date"] == "2026-12-11"


@pytest.mark.parametrize("can_review", [False, True], ids=["comment_only", "review_only"])
def test_r3_review_participants_cannot_decide_calendar_proposals(client, can_review):
    owner, _, approver, _, _, project_id = connected(client)
    email = "schedule-reviewer@example.com"
    participant, _ = actor(client, email)
    invite = post(approver, review_invitations(project_id), dict(email=email, can_review=can_review))
    accept_review(participant, invite["token"])
    url = f"/api/v1/projects/{project_id}/calendar-events"
    created = owner.post(url, json=event("Review meeting", "shared"))
    assert created.status_code == 201, created.text
    event_id = created.json()["id"]
    for decision in ("accepted", "declined"):
        response = participant.post(f"{url}/{event_id}/decision", json={"decision": decision})
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "approver_required"
    events = approver.get(f"{CAL}&project_id={project_id}").json()
    assert events[0]["state"] == "pending"
