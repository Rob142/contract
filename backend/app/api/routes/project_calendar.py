"""Project schedules: ownership, visibility, and client decisions are separate."""

from datetime import date, datetime, time
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.clock import month_range, now_utc
from app.core.config import get_settings
from app.core.errors import AppError, not_found
from app.db.models import Client, Project, ProjectCalendarEvent, ProjectObligation, Task, User
from app.db.session import get_db
from app.services.client_service import check_approver, client_can_see_task, project_access
from app.services.sharing import advisory_obligation_ids

router = APIRouter(tags=["project-calendar"])


class EventIn(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=200)
    notes: str = Field(default="", max_length=3000)
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    visibility: Literal["private", "shared"] = "private"
    source_task_id: UUID | None = None
    source_obligation_id: UUID | None = None

    @model_validator(mode="after")
    def check_period(self) -> "EventIn":
        if self.ends_at <= self.starts_at:
            raise ValueError("일정 종료는 시작보다 뒤여야 합니다")
        return self


class EventOut(BaseModel):
    id: UUID
    project_id: UUID
    project_name: str
    client_name: str
    title: str
    notes: str
    starts_at: datetime
    ends_at: datetime
    visibility: Literal["private", "shared"]
    state: Literal["accepted", "pending", "declined", "cancelled"]
    responded_by: UUID | None
    responded_at: datetime | None
    supersedes_event_id: UUID | None
    previous_starts_at: datetime | None
    previous_ends_at: datetime | None
    source_task_id: UUID | None
    source_task_title: str | None
    source_task_due_date: date | None
    source_obligation_id: UUID | None
    source_obligation_title: str | None
    source_obligation_due_date: date | None
    proposed_due_date: date
    created_at: datetime


class DecisionIn(BaseModel):
    decision: Literal["accepted", "declined"]


def proposed_due_date(ends_at: datetime) -> date:
    return ends_at.astimezone(ZoneInfo(get_settings().timezone)).date()


def task_visible_for_event(db: Session, task: Task, visibility: str) -> bool:
    return visibility != "shared" or client_can_see_task(db, task)


def serialize(db: Session, event: ProjectCalendarEvent, project: Project | None = None) -> EventOut:
    project = project or db.get(Project, event.project_id)
    if project is None:
        raise not_found("project")
    client = db.get(Client, project.client_id)
    task = db.get(Task, event.source_task_id) if event.source_task_id else None
    if task is not None and (
        task.project_id != event.project_id or not task_visible_for_event(db, task, event.visibility)
    ):
        task = None
    obligation = db.get(ProjectObligation, event.source_obligation_id) if event.source_obligation_id else None
    if obligation is not None and (
        obligation.project_id != event.project_id
        or (event.visibility == "shared" and db.scalar(
            advisory_obligation_ids(event.project_id).where(ProjectObligation.id == obligation.id)
        ))
    ):
        obligation = None
    previous = db.get(ProjectCalendarEvent, event.supersedes_event_id) if event.supersedes_event_id else None
    if previous is not None and (
        previous.project_id != event.project_id or previous.visibility != event.visibility
    ):
        previous = None
    return EventOut.model_validate(
        dict(
            id=event.id,
            project_id=event.project_id,
            project_name=project.name,
            client_name=client.name if client else "",
            title=event.title,
            notes=event.notes,
            starts_at=event.starts_at,
            ends_at=event.ends_at,
            visibility=event.visibility,
            state=event.state,
            responded_by=event.responded_by,
            responded_at=event.responded_at,
            supersedes_event_id=event.supersedes_event_id,
            previous_starts_at=previous.starts_at if previous else None,
            previous_ends_at=previous.ends_at if previous else None,
            source_task_id=task.id if task else None,
            source_task_title=task.title if task else None,
            source_task_due_date=task.due_date if task else None,
            source_obligation_id=obligation.id if obligation else None,
            source_obligation_title=obligation.title if obligation else None,
            source_obligation_due_date=obligation.due_date if obligation else None,
            proposed_due_date=proposed_due_date(event.ends_at),
            created_at=event.created_at,
        )
    )


def month_bounds(month: str) -> tuple[datetime, datetime]:
    start, end = month_range(date.fromisoformat(f"{month}-01"))
    zone = ZoneInfo(get_settings().timezone)
    return datetime.combine(start, time.min, zone), datetime.combine(end, time.min, zone)


def validate_source_task(db: Session, project_id: UUID, task_id: UUID | None, visibility: str) -> Task | None:
    if task_id is None:
        return None
    task = db.get(Task, task_id)
    if task is None or task.project_id != project_id:
        raise AppError(422, "invalid_source_task", "이 프로젝트의 작업을 선택하세요")
    if not task_visible_for_event(db, task, visibility):
        raise AppError(
            422, "private_source_task", "고객 공유 일정에는 고객에게 공개한 작업만 연결할 수 있습니다"
        )
    return task


def validate_source_obligation(db: Session, project_id: UUID, obligation_id: UUID | None) -> None:
    if obligation_id is None:
        return
    obligation = db.get(ProjectObligation, obligation_id)
    if obligation is None or obligation.project_id != project_id:
        raise AppError(422, "invalid_source_obligation", "이 프로젝트의 의무를 선택하세요")


def sync_source_deadlines(db: Session, event: ProjectCalendarEvent) -> None:
    due_date = proposed_due_date(event.ends_at)
    task = None
    if event.source_task_id is not None:
        # Keep task publication stable between checking visibility and assigning a deadline.
        task = db.scalar(
            select(Task)
            .where(Task.id == event.source_task_id, Task.project_id == event.project_id)
            .with_for_update(key_share=True)
        )
    # Moving descendants requires a separate shift_dependents request on the task.
    if task is not None and task_visible_for_event(db, task, event.visibility):
        task.due_date = due_date
        task.shoot_offset_days = None
    obligation = db.get(ProjectObligation, event.source_obligation_id) if event.source_obligation_id else None
    if obligation is not None and obligation.project_id == event.project_id:
        obligation.due_date = due_date


@router.get("/project-calendar", response_model=list[EventOut])
def list_month(
    month: str = Query(pattern=r"^[1-9][0-9]{3}-(0[1-9]|1[0-2])$"),
    project_id: UUID | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[EventOut]:
    try:
        start, end = month_bounds(month)
    except (ValueError, OverflowError) as exc:
        raise AppError(422, "validation_error", "invalid calendar month") from exc
    statement = (
        select(ProjectCalendarEvent, Project)
        .join(Project)
        .where(
            ProjectCalendarEvent.starts_at < end,
            ProjectCalendarEvent.ends_at > start,
        )
    )
    if project_id:
        project, _, _ = project_access(db, project_id, user.id)
        statement = statement.where(ProjectCalendarEvent.project_id == project_id)
        if project.owner_id != user.id:
            statement = statement.where(
                ProjectCalendarEvent.visibility == "shared",
                ProjectCalendarEvent.state.in_(("accepted", "pending")),
            )
    else:
        statement = statement.where(ProjectCalendarEvent.owner_id == user.id)
    rows = db.execute(statement.order_by(ProjectCalendarEvent.starts_at)).all()
    return [serialize(db, event, project) for event, project in rows]


@router.post("/projects/{project_id}/calendar-events", response_model=EventOut, status_code=201)
def create_event(
    project_id: UUID,
    body: EventIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> EventOut:
    project, link, _ = project_access(db, project_id, user.id)
    if project.owner_id != user.id:
        raise not_found("project")
    if project.status == "archived":
        raise AppError(409, "project_archived", "보관된 프로젝트에는 일정을 추가할 수 없습니다")
    if body.visibility == "shared" and link is None:
        raise AppError(409, "client_not_connected", "먼저 이 프로젝트의 고객을 연결해 주세요")
    task = validate_source_task(db, project_id, body.source_task_id, body.visibility)
    obligation_id = body.source_obligation_id
    if "source_obligation_id" not in body.model_fields_set and task is not None:
        # Record the linked obligation with the proposal so its target stays fixed until decision.
        obligation_id = task.obligation_id
    validate_source_obligation(db, project_id, obligation_id)
    event = ProjectCalendarEvent(
        project_id=project_id,
        owner_id=user.id,
        title=body.title,
        notes=body.notes,
        starts_at=body.starts_at,
        ends_at=body.ends_at,
        visibility=body.visibility,
        state="pending" if body.visibility == "shared" else "accepted",
        source_task_id=body.source_task_id,
        source_obligation_id=obligation_id,
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return serialize(db, event, project)


@router.post("/projects/{project_id}/calendar-events/{event_id}/decision", response_model=EventOut)
def decide_event(
    project_id: UUID,
    event_id: UUID,
    body: DecisionIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> EventOut:
    project, link, _ = project_access(db, project_id, user.id)
    if project.owner_id == user.id or link is None:
        raise not_found("event")
    # Serialize acceptance with task edits while allowing foreign-key checks on the project.
    if body.decision == "accepted":
        locked_project = db.get(
            Project, project_id, with_for_update={"key_share": True}, populate_existing=True
        )
        if locked_project is None:
            raise not_found("event")
        project = locked_project
    if project.status == "archived":
        raise AppError(409, "project_archived", "보관된 프로젝트의 제안은 처리할 수 없습니다")
    check_approver(db, link, user.id)
    event = db.scalar(
        select(ProjectCalendarEvent)
        .where(ProjectCalendarEvent.id == event_id, ProjectCalendarEvent.project_id == project_id)
        .with_for_update()
    )
    if event is None or event.visibility != "shared":
        raise not_found("event")
    if event.state != "pending":
        raise AppError(409, "event_already_decided", "이미 처리한 일정 제안입니다")
    if body.decision == "accepted" and event.supersedes_event_id:
        previous = db.scalar(
            select(ProjectCalendarEvent)
            .where(
                ProjectCalendarEvent.id == event.supersedes_event_id,
                ProjectCalendarEvent.project_id == project_id,
            )
            .with_for_update()
        )
        if previous is None or previous.state != "accepted":
            raise AppError(409, "stale_calendar_revision", "기존 일정이 이미 변경되었습니다")
        previous.state = "cancelled"
        previous.updated_at = now_utc()
    if body.decision == "accepted":
        sync_source_deadlines(db, event)
    event.state = body.decision
    event.responded_by = user.id
    event.responded_at = now_utc()
    event.updated_at = event.responded_at
    db.commit()
    return serialize(db, event, project)


@router.post(
    "/projects/{project_id}/calendar-events/{event_id}/revision", response_model=EventOut, status_code=201
)
def propose_revision(
    project_id: UUID,
    event_id: UUID,
    body: EventIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> EventOut:
    project, _, _ = project_access(db, project_id, user.id)
    if project.owner_id != user.id:
        raise not_found("event")
    if project.status == "archived":
        raise AppError(409, "project_archived", "보관된 프로젝트의 일정을 변경할 수 없습니다")
    previous = db.scalar(
        select(ProjectCalendarEvent)
        .where(ProjectCalendarEvent.id == event_id, ProjectCalendarEvent.project_id == project_id)
        .with_for_update()
    )
    if previous is None or previous.state != "accepted" or previous.visibility != "shared":
        raise AppError(409, "invalid_calendar_revision", "확정된 고객 공유 일정만 변경을 제안할 수 있습니다")
    if body.visibility != "shared":
        raise AppError(422, "invalid_visibility", "공유 일정 변경안은 고객에게 다시 확인받아야 합니다")
    task_id = body.source_task_id if "source_task_id" in body.model_fields_set else previous.source_task_id
    task = validate_source_task(db, project_id, task_id, body.visibility)
    if "source_obligation_id" in body.model_fields_set:
        obligation_id = body.source_obligation_id
    elif task_id == previous.source_task_id:
        obligation_id = previous.source_obligation_id
    else:
        obligation_id = task.obligation_id if task is not None else None
    validate_source_obligation(db, project_id, obligation_id)
    existing = db.scalar(
        select(ProjectCalendarEvent.id).where(
            ProjectCalendarEvent.supersedes_event_id == event_id,
            ProjectCalendarEvent.state == "pending",
        )
    )
    if existing:
        raise AppError(409, "calendar_revision_pending", "이미 확인 중인 일정 변경안이 있습니다")
    event = ProjectCalendarEvent(
        project_id=project_id,
        owner_id=user.id,
        title=body.title,
        notes=body.notes,
        starts_at=body.starts_at,
        ends_at=body.ends_at,
        visibility="shared",
        state="pending",
        supersedes_event_id=event_id,
        source_task_id=task_id,
        source_obligation_id=obligation_id,
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return serialize(db, event, project)


@router.post("/projects/{project_id}/calendar-events/{event_id}/cancel", response_model=EventOut)
def cancel_pending(
    project_id: UUID,
    event_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> EventOut:
    project, _, _ = project_access(db, project_id, user.id)
    if project.owner_id != user.id:
        raise not_found("event")
    event = db.scalar(
        select(ProjectCalendarEvent)
        .where(ProjectCalendarEvent.id == event_id, ProjectCalendarEvent.project_id == project_id)
        .with_for_update()
    )
    if event is None:
        raise not_found("event")
    if event.state != "pending":
        raise AppError(409, "event_not_pending", "확인 대기 중인 제안만 취소할 수 있습니다")
    event.state = "cancelled"
    event.updated_at = now_utc()
    db.commit()
    return serialize(db, event, project)
