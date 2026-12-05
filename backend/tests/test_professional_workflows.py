from app.api.routes.professional_workflows import KINDS
from tests.test_client_service import P, actor, post
from tests.test_client_service import connected as base_connected


def connected(client):
    values = base_connected(client)
    owner, _, _, _, _, pid = values
    res = owner.put(
        P + f"/projects/{pid}/workflow-features",
        json=dict(enabled_features=sorted(KINDS), expected_revision=0),
    )
    assert res.status_code == 200, res.text
    return values


def test_translation_specialty_controls_interpreter_defaults(client):
    owner, _ = actor(client, "translation-specialty@example.com", "freelancer")
    project = owner.post(
        "/api/v1/projects",
        json=dict(
            name="번역 프로젝트", new_client_name="고객", job_type="translation", specialty="translation"
        ),
    )
    assert project.status_code == 201, project.text
    pid = project.json()["id"]
    path = P + f"/projects/{pid}/professional-records"
    assert "interpreter_brief" not in owner.get(path).json()["enabled_features"]
    updated = owner.patch(
        f"/api/v1/projects/{pid}",
        json=dict(specialty="interpretation", version=project.json()["version"]),
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["specialty"] == "interpretation"
    assert "interpreter_brief" in owner.get(path).json()["enabled_features"]
    invalid = owner.patch(
        f"/api/v1/projects/{pid}",
        json=dict(job_type="design", specialty="interpretation", version=updated.json()["version"]),
    )
    assert invalid.status_code == 422


def brief():
    return dict(
        kind="education_brief",
        title="AI 교육",
        payload=dict(
            audience="직원",
            level="입문",
            headcount="20",
            objectives="자료 정리",
            practice="문서 실습",
            preparation="노트북",
        ),
    )


def test_versioned_agreement_and_access(client):
    f, _, a, _, _, pid = connected(client)
    path = f"/projects/{pid}/professional-records"
    record = post(f, path, brief())
    assert len(a.get(P + path).json()["records"]) == 1
    outsider, _ = actor(client, "outsider-workflow@example.com")
    assert outsider.get(P + path).status_code == 404
    submit = post(f, path + f"/{record['id']}/actions", dict(action="submit", expected_revision=1))
    assert (
        f.post(
            P + path + f"/{record['id']}/actions", json=dict(action="accept", expected_revision=2)
        ).status_code
        == 403
    )
    approved = post(
        a, path + f"/{record['id']}/actions", dict(action="accept", expected_revision=submit["revision"])
    )
    assert approved["state"] == "accepted"
    assert (
        a.post(
            P + path + f"/{record['id']}/actions", json=dict(action="accept", expected_revision=2)
        ).status_code
        == 409
    )
    body = brief() | dict(expected_revision=approved["revision"])
    revised = f.put(P + path + f"/{record['id']}", json=body)
    assert revised.status_code == 200
    assert revised.json()["state"] == "draft"
    assert any(h["action"] == "accept" for h in revised.json()["history"])


def test_invalid_lesson_and_self_approval(client):
    f, _, a, _, _, pid = connected(client)
    path = f"/projects/{pid}/professional-records"
    bad = dict(
        kind="lesson",
        title="1차",
        payload=dict(
            starts_at="2026-12-10T12:00:00+09:00",
            ends_at="2026-12-10T11:00:00+09:00",
            location="서울",
            topic="실습",
            preparation="노트북",
        ),
    )
    assert f.post(P + path, json=bad).status_code == 422
    record = post(a, path, brief())
    post(a, path + f"/{record['id']}/actions", dict(action="submit", expected_revision=1))
    assert (
        a.post(
            P + path + f"/{record['id']}/actions", json=dict(action="accept", expected_revision=2)
        ).status_code
        == 403
    )


def test_all_nine_workflows_persist_and_validate_references(client):
    f, _, a, _, _, pid = connected(client)
    path = f"/projects/{pid}/professional-records"
    lesson = post(
        f,
        path,
        dict(
            kind="lesson",
            title="첫 강의",
            payload=dict(
                starts_at="2026-12-20T10:00:00+09:00",
                ends_at="2026-12-20T12:00:00+09:00",
                location="회의실",
                topic="기초",
                preparation="노트북",
            ),
        ),
    )
    bodies = {
        "materials": dict(
            submission_due="2026-12-15",
            review_due="2026-12-17",
            recording="불허",
            distribution="참석자",
            reuse="협의",
        ),
        "delivery_log": dict(
            lesson_id=lesson["id"],
            actual_minutes="120",
            extra_minutes="0",
            extra_amount="0",
            vat="별도",
            reason="강의 실시",
        ),
        "scope": dict(
            problem="진단",
            deliverables="보고서",
            included="조사",
            excluded="실행",
            client_inputs="매출 자료",
            acceptance="지표 명시",
        ),
        "data_request": dict(responsible="담당자", due_date="2026-12-15", description="매출"),
        "advisory": dict(
            entry_type="allowance",
            minutes="240",
            sessions="4",
            amount="0",
            vat="별도",
            description="12월 자문",
        ),
        "requirement": dict(requester="고객", purpose="일정", priority="high", acceptance="조회"),
        "change": dict(
            before="기존",
            after="신규",
            reason="추가",
            schedule_impact="3일 연장",
            amount="100000",
            vat="별도",
        ),
    }
    post(f, path, brief())
    for kind, payload in bodies.items():
        record = post(f, path, dict(kind=kind, title=kind, payload=payload))
        assert record["payload"] == payload
    assert len(a.get(P + path).json()["records"]) == 9
    invalid = bodies["delivery_log"] | dict(lesson_id=pid)
    assert (
        f.post(P + path, json=dict(kind="delivery_log", title="잘못된 회차", payload=invalid)).status_code
        == 404
    )


def test_viewer_and_finance_permissions_apply_to_records(client):
    from tests.test_client_service import team

    f, _, a, _, w, pid = connected(client)
    viewer, vid = actor(client, "workflow-viewer@example.com")
    team(a, w, viewer, "workflow-viewer@example.com", "viewer")
    post(a, f"/projects/{pid}/members", dict(user_id=vid))
    path = f"/projects/{pid}/professional-records"
    post(f, path, brief())
    payload = dict(
        problem="진단",
        deliverables="보고서",
        included="조사",
        excluded="실행",
        client_inputs="자료",
        acceptance="검수",
        fee_terms="100000원",
    )
    financial = post(f, path, dict(kind="scope", title="범위", payload=payload))
    visible = viewer.get(P + path).json()
    assert not visible["can_write"] and not visible["can_finance"]
    assert [r["kind"] for r in visible["records"]] == ["education_brief"]
    assert viewer.post(P + path, json=brief()).status_code == 404
    assert (
        viewer.post(
            P + path + f"/{financial['id']}/actions", json=dict(action="submit", expected_revision=1)
        ).status_code
        == 404
    )
    a.delete(P + f"/projects/{pid}/members/{vid}")
    assert viewer.get(P + path).status_code == 404


def test_job_defaults_and_optional_tools(client):
    from uuid import UUID

    from app.db.models import Project
    from app.db.session import get_sessionmaker

    f, _, a, _, _, pid = base_connected(client)
    url = P + f"/projects/{pid}/professional-records"
    common = {"data_request", "requirement", "change"}
    assert set(f.get(url).json()["enabled_features"]) == common
    assert f.post(url, json=brief()).status_code == 409
    for job, expected in [
        ("education", common | {"education_brief", "lesson", "materials", "delivery_log"}),
        ("consulting", common | {"scope", "advisory"}),
    ]:
        with get_sessionmaker()() as db:
            project = db.get(Project, UUID(pid))
            project.job_type = job
            db.commit()
        assert set(f.get(url).json()["enabled_features"]) == expected
        assert set(a.get(url).json()["enabled_features"]) == expected
    settings = P + f"/projects/{pid}/workflow-features"
    body = dict(enabled_features=["education_brief"], expected_revision=0)
    assert a.put(settings, json=body).status_code == 403
    assert f.put(settings, json=body).status_code == 200
    record = post(f, f"/projects/{pid}/professional-records", brief())
    post(
        f,
        f"/projects/{pid}/professional-records/{record['id']}/actions",
        dict(action="submit", expected_revision=1),
    )
    post(
        a,
        f"/projects/{pid}/professional-records/{record['id']}/actions",
        dict(action="accept", expected_revision=2),
    )
    assert f.put(settings, json=body).status_code == 409
    assert f.put(settings, json=dict(enabled_features=[], expected_revision=1)).status_code == 200
    assert a.get(url).json()["enabled_features"] == []
    assert a.get(url).json()["records"][0]["state"] == "accepted"
    assert f.post(url, json=brief()).status_code == 409
    assert f.put(url + "/" + record["id"], json=brief() | dict(expected_revision=3)).status_code == 409
    assert (
        f.put(settings, json=dict(enabled_features=["education_brief"], expected_revision=2)).status_code
        == 200
    )
    restored = a.get(url).json()["records"][0]
    assert restored["state"] == "accepted" and len(restored["history"]) == 3
    assert f.put(settings, json=dict(enabled_features=["unknown"], expected_revision=3)).status_code == 422


def test_existing_records_stay_enabled_until_explicit_selection(client):
    from uuid import UUID

    from app.db.models import Project
    from app.db.session import get_sessionmaker

    f, _, a, _, _, pid = connected(client)
    post(f, f"/projects/{pid}/professional-records", brief())
    with get_sessionmaker()() as db:
        project = db.get(Project, UUID(pid))
        project.workflow_features = None
        db.commit()
    assert "education_brief" in a.get(P + f"/projects/{pid}/professional-records").json()["enabled_features"]
