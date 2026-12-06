from uuid import uuid4

from tests.test_client_service import P, attachment, post, project
from tests.test_professional_workflows import connected


def test_developer_delivery_modes_are_checked_and_versioned(client):
    freelancer, _, approver, _, _, pid = connected(client)
    path = f"/projects/{pid}/professional-records"
    payload = dict(
        platform="android",
        delivery_mode="play_internal",
        version="1.2.3 (42)",
        target_screen="결제 화면",
        preview_url="https://play.google.com/apps/testing/example",
        release_notes="결제 버튼 수정",
        access_instructions="테스터로 등록된 계정으로 설치",
    )
    created = post(freelancer, path, dict(kind="developer_preview", title="Android v42", payload=payload))
    assert created["payload"]["version"] == "1.2.3 (42)"
    assert (
        freelancer.post(
            P + path,
            json=dict(
                kind="developer_preview",
                title="나쁜 링크",
                payload=payload | dict(preview_url="http://localhost:8080"),
            ),
        ).status_code
        == 422
    )
    local = payload | dict(
        delivery_mode="expo_local",
        preview_url="https://preview.example.com/expo",
        available_until="2026-12-20T18:00:00+09:00",
        network_requirements="테스트 VPN 접속 필요",
        api_access="테스트 API는 VPN에서만 연결",
    )
    assert (
        freelancer.post(
            P + path, json=dict(kind="developer_preview", title="Expo 로컬", payload=local)
        ).status_code
        == 201
    )
    assert (
        freelancer.post(
            P + path,
            json=dict(
                kind="developer_preview",
                title="비밀 링크",
                payload=local | dict(preview_url="https://preview.example.com/?token=secret"),
            ),
        ).status_code
        == 422
    )
    assert (
        freelancer.post(
            P + path,
            json=dict(kind="developer_preview", title="잘못된 방식", payload=payload | dict(platform="ios")),
        ).status_code
        == 422
    )
    assert (
        freelancer.post(
            P + path,
            json=dict(
                kind="developer_preview",
                title="파일 없음",
                payload=payload | dict(delivery_mode="apk", preview_url=""),
            ),
        ).status_code
        == 422
    )
    submitted = post(
        freelancer, path + f"/{created['id']}/actions", dict(action="submit", expected_revision=1)
    )
    approved = post(
        approver,
        path + f"/{created['id']}/actions",
        dict(action="accept", expected_revision=submitted["revision"]),
    )
    revised = freelancer.put(
        P + path + f"/{created['id']}",
        json=dict(
            kind="developer_preview",
            title="Android v43",
            payload=payload | dict(version="1.2.3 (43)"),
            expected_revision=approved["revision"],
        ),
    )
    assert revised.status_code == 200
    assert revised.json()["state"] == "draft"
    assert any(h["action"] == "accept" for h in revised.json()["history"])


def test_developer_preview_is_frozen_in_delivery_version(client):
    freelancer, _, approver, _, _, pid = connected(client)
    path = f"/projects/{pid}/professional-records"
    payload = dict(
        platform="web",
        delivery_mode="web_url",
        version="v2",
        target_screen="결제 화면",
        preview_url="https://preview.example.com/v2",
        release_notes="결제 버튼 수정",
        access_instructions="테스트 계정으로 확인",
    )
    record = post(freelancer, path, dict(kind="developer_preview", title="웹 미리보기", payload=payload))
    file_id = attachment(freelancer, pid)
    missing = freelancer.post(
        P + f"/projects/{pid}/deliveries",
        json=dict(title="웹 v2", attachment_ids=[file_id], professional_record_ids=[str(uuid4())]),
    )
    assert missing.status_code == 404
    other_pid = project(freelancer)
    other_record = post(
        freelancer,
        f"/projects/{other_pid}/professional-records",
        dict(
            kind="requirement",
            title="다른 프로젝트 요구사항",
            payload=dict(requester="고객", purpose="검수", priority="high", acceptance="확인"),
        ),
    )
    foreign = freelancer.post(
        P + f"/projects/{pid}/deliveries",
        json=dict(title="웹 v2", attachment_ids=[file_id], professional_record_ids=[other_record["id"]]),
    )
    assert foreign.status_code == 404
    delivery = post(
        freelancer,
        f"/projects/{pid}/deliveries",
        dict(title="웹 v2", attachment_ids=[file_id], professional_record_ids=[record["id"]]),
    )
    version = next(
        v for v in approver.get(P + f"/projects/{pid}").json()["deliveries"] if v["id"] == delivery["id"]
    )
    assert version["payload"]["professional_records"][0]["payload"]["version"] == "v2"
    updated = freelancer.put(
        P + path + f"/{record['id']}",
        json=dict(
            kind="developer_preview",
            title="웹 미리보기",
            payload=payload | dict(version="v3", preview_url="https://preview.example.com/v3"),
            expected_revision=1,
        ),
    )
    assert updated.status_code == 200, updated.text
    unchanged = next(
        v for v in approver.get(P + f"/projects/{pid}").json()["deliveries"] if v["id"] == delivery["id"]
    )
    assert unchanged["payload"]["professional_records"][0]["payload"]["version"] == "v2"


def test_delivery_feedback_keeps_screen_device_and_shared_attachment(client):
    freelancer, _, approver, _, _, pid = connected(client)
    deliverable = attachment(freelancer, pid)
    version = post(
        freelancer,
        f"/projects/{pid}/deliveries",
        dict(title="웹 v2", attachment_ids=[deliverable]),
    )
    material = approver.post(
        P + f"/projects/{pid}/materials",
        files={"file": ("issue.png", b"\x89PNG\r\n\x1a\nimage", "image/png")},
    )
    assert material.status_code == 201, material.text
    evidence = next(m["attachment"]["id"] for m in material.json()["messages"] if m["attachment"])
    review = approver.post(
        P + f"/versions/{version['id']}/reviews",
        json=dict(
            kind="comment",
            body="결제 버튼 위치 확인",
            target_screen="/checkout",
            device="Android 15",
            browser="Chrome",
            attachment_id=evidence,
        ),
    )
    assert review.status_code == 200, review.text
    visible = next(
        v for v in freelancer.get(P + f"/projects/{pid}").json()["deliveries"] if v["id"] == version["id"]
    )
    event = visible["events"][0]
    assert (event["target_screen"], event["device"], event["browser"], event["attachment_id"]) == (
        "/checkout", "Android 15", "Chrome", evidence,
    )
    delivered_file = approver.post(
        P + f"/versions/{version['id']}/reviews",
        json=dict(kind="comment", body="납품 파일 의견", attachment_id=deliverable),
    )
    assert delivered_file.status_code == 200
    unshared = attachment(freelancer, pid)
    not_shared = approver.post(
        P + f"/versions/{version['id']}/reviews",
        json=dict(kind="comment", body="제출하지 않은 파일", attachment_id=unshared),
    )
    assert not_shared.status_code == 404
    protected = freelancer.delete(f"/api/v1/projects/{pid}")
    assert protected.status_code == 409
    assert protected.json()["error"]["code"] == "project_has_reviews"


def test_interpreter_overnight_time_and_extra_amount(client):
    freelancer, _, approver, _, _, pid = connected(client)
    path = f"/projects/{pid}/professional-records"
    payload = dict(
        starts_at="2026-12-10T23:00:00+09:00",
        ends_at="2026-12-11T01:30:00+09:00",
        break_minutes="30",
        included_minutes="90",
        overtime_unit="30",
        overtime_rate="50000",
        description="행사 연장",
    )
    created = post(freelancer, path, dict(kind="interpreter_session", title="야간 통역", payload=payload))
    assert created["payload"]["actual_minutes"] == "120"
    assert created["payload"]["extra_minutes"] == "30"
    assert created["payload"]["extra_amount"] == "50000"
    assert (
        freelancer.post(
            P + path,
            json=dict(
                kind="interpreter_session",
                title="잘못된 시간",
                payload=payload | dict(ends_at="2026-12-10T22:00:00+09:00"),
            ),
        ).status_code
        == 422
    )
    submitted = post(
        freelancer, path + f"/{created['id']}/actions", dict(action="submit", expected_revision=1)
    )
    accepted = post(
        approver,
        path + f"/{created['id']}/actions",
        dict(action="accept", expected_revision=submitted["revision"]),
    )
    assert accepted["state"] == "accepted"
