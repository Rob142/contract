"""Opt-in email delivery for actionable project requests."""

import smtplib
from collections.abc import Callable
from datetime import timedelta
from email.message import EmailMessage
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.clock import now_utc
from app.core.config import Settings
from app.db.models import NotificationDelivery, NotificationPreference, User


def email_available(settings: Settings) -> bool:
    credentials_valid = bool(settings.smtp_username) == bool(settings.smtp_password)
    return bool(
        settings.smtp_host and settings.smtp_from_email and settings.app_base_url and credentials_valid
    )


def sync_notifications(
    db: Session, list_inbox: Callable[[User, Session], list[dict[str, Any]]]
) -> int:
    """Reserve each current actionable state once; read-only items do not generate mail."""
    added = 0
    enabled = list(db.scalars(
        select(NotificationPreference).where(NotificationPreference.email_enabled.is_(True))
    ))
    for pref in enabled:
        user = db.get(User, pref.user_id)
        if user is None:
            continue
        current: set[tuple[str, Any]] = set()
        for item in list_inbox(user, db):
            if item["bucket"] != "mine":
                continue
            current.add((item["kind"], item["event_id"]))
            tab = "schedule" if item["kind"] == "tasks" else item["kind"]
            prefix = "client/projects" if item["side"] == "client" else "projects"
            path = f"/{prefix}/{item['project_id']}?tab={tab}"
            inserted = db.execute(
                insert(NotificationDelivery)
                .values(
                    user_id=user.id,
                    kind=item["kind"],
                    event_id=item["event_id"],
                    project_id=item["project_id"],
                    title=f"{item['title']} · {item['detail']}",
                    project_name=item["project_name"],
                    path=path,
                )
                .on_conflict_do_nothing(index_elements=["user_id", "kind", "event_id"])
                .returning(NotificationDelivery.id)
            ).first()
            added += bool(inserted)
        for pending in db.scalars(
            select(NotificationDelivery).where(
                NotificationDelivery.user_id == user.id,
                NotificationDelivery.sent_at.is_(None),
            )
        ):
            if (pending.kind, pending.event_id) not in current:
                db.delete(pending)
    db.commit()
    return added


def send_next(db: Session, settings: Settings) -> bool:
    """Send one queued email, retaining failed deliveries for a bounded retry."""
    if not email_available(settings):
        return False
    host = settings.smtp_host
    base_url = settings.app_base_url
    if host is None or base_url is None:
        return False
    row = db.execute(
        select(NotificationDelivery, User)
        .join(User, User.id == NotificationDelivery.user_id)
        .join(NotificationPreference, NotificationPreference.user_id == User.id)
        .where(
            NotificationPreference.email_enabled.is_(True),
            NotificationDelivery.sent_at.is_(None),
            NotificationDelivery.attempts < 5,
            NotificationDelivery.next_attempt_at <= now_utc(),
        )
        .order_by(NotificationDelivery.created_at)
        .with_for_update(of=NotificationDelivery, skip_locked=True)
        .limit(1)
    ).first()
    if row is None:
        return False
    delivery, user = row
    message = EmailMessage()
    message["From"] = settings.smtp_from_email
    message["To"] = user.email
    message["Subject"] = "[Freelance Hub] 처리할 프로젝트 요청이 있습니다"
    message.set_content(
        f"{delivery.project_name}\n{delivery.title}\n\n"
        f"요청 확인: {base_url.rstrip('/')}{delivery.path}\n\n"
        "이 알림은 같은 요청 상태에서 한 번만 발송됩니다."
    )
    try:
        with smtplib.SMTP(host, settings.smtp_port, timeout=10) as smtp:
            if settings.smtp_starttls:
                smtp.starttls()
            if settings.smtp_username and settings.smtp_password:
                smtp.login(settings.smtp_username, settings.smtp_password)
            smtp.send_message(message)
    except (OSError, smtplib.SMTPException):
        delivery.attempts += 1
        delivery.next_attempt_at = now_utc() + timedelta(minutes=2 ** delivery.attempts)
        db.commit()
        return True
    delivery.sent_at = now_utc()
    db.commit()
    return True
