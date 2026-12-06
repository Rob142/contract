"""Email notifications are opt-in and represent the current actionable state once."""

from uuid import UUID

from sqlalchemy import select

from app.api.routes.client_service import collaboration_inbox
from app.core.config import get_settings
from app.db.models import NotificationDelivery, NotificationPreference
from app.db.session import get_sessionmaker
from app.services.notifications import send_next, sync_notifications
from tests.test_client_service import P, attachment, connected, delivery, post


def test_email_setting_requires_provider(client):
    f, _, _, _, _, _ = connected(client)
    assert f.get(P + "/notification-settings").json() == {
        "email_enabled": False, "email_available": False,
    }
    assert f.put(P + "/notification-settings", json={"email_enabled": True}).status_code == 409
    assert f.put(P + "/notification-settings", json={"email_enabled": False}).status_code == 200


def test_new_customer_message_gets_a_new_notification_identity(client):
    f, _, a, _, _, pid = connected(client)
    first = post(a, f"/projects/{pid}/messages", {"body": "첫 요청"})
    first_id = next(
        item["event_id"] for item in f.get(P + "/inbox").json()
        if item["title"] == "고객 요청사항 확인"
    )
    message_id = first["messages"][0]["id"]
    post(f, f"/projects/{pid}/messages/{message_id}/task", {"title": "첫 요청 처리"})
    assert all(item["event_id"] != first_id for item in f.get(P + "/inbox").json())
    post(a, f"/projects/{pid}/messages", {"body": "다음 요청"})
    next_id = next(
        item["event_id"] for item in f.get(P + "/inbox").json()
        if item["title"] == "고객 요청사항 확인"
    )
    assert next_id != first_id


def test_action_email_is_sent_once_and_stale_queue_is_removed(client, monkeypatch):
    f, fid, a, _, _, pid = connected(client)
    first = delivery(f, pid, attachment(f, pid))
    with get_sessionmaker()() as db:
        db.add(NotificationPreference(user_id=fid, email_enabled=True))
        db.commit()
        assert sync_notifications(db, collaboration_inbox) == 0  # customer's turn

    with get_sessionmaker()() as db:
        from app.db.models import User

        approver = db.scalar(select(User).where(User.email == "approver@example.com"))
        assert approver is not None
        db.add(NotificationPreference(user_id=approver.id, email_enabled=True))
        db.commit()
        assert sync_notifications(db, collaboration_inbox) == 1
        assert sync_notifications(db, collaboration_inbox) == 0
        assert len(db.scalars(select(NotificationDelivery)).all()) == 1

    post(a, f"/versions/{first['id']}/reviews", dict(kind="approved"))
    with get_sessionmaker()() as db:
        assert sync_notifications(db, collaboration_inbox) == 0
        assert db.scalars(select(NotificationDelivery)).all() == []

    second = delivery(f, pid, attachment(f, pid), first["delivery_id"])
    sent = []

    class FakeSMTP:
        def __init__(self, host, port, timeout):
            assert host == "smtp.example.test" and port == 587 and timeout == 10

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def send_message(self, message):
            sent.append(message)

    monkeypatch.setattr("app.services.notifications.smtplib.SMTP", FakeSMTP)
    settings = get_settings().model_copy(update={
        "smtp_host": "smtp.example.test",
        "smtp_from_email": "alerts@example.test",
        "smtp_starttls": False,
        "app_base_url": "http://localhost:5173",
    })
    with get_sessionmaker()() as db:
        assert sync_notifications(db, collaboration_inbox) == 1
        assert send_next(db, settings)
        assert not send_next(db, settings)
        assert sync_notifications(db, collaboration_inbox) == 0
        records = db.scalars(select(NotificationDelivery)).all()
        assert len(records) == 1 and records[0].event_id == UUID(second["id"])
        assert records[0].sent_at is not None
    assert len(sent) == 1
    assert "Artwork" in sent[0].get_content()
    assert a.get(P + "/notification-history").json()["sent_count"] == 1
    assert f.get(P + "/notification-history").json()["sent_count"] == 0
