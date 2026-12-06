from datetime import timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.errors import AppError, not_found
from app.core.versioning import assert_version
from app.db.models import Project, Task, TaskChecklistItem, User
from app.db.session import get_db
from app.schemas.projects import (
    ChecklistItemCreate,
    ChecklistItemOut,
    ChecklistItemUpdate,
    TaskMove,
    TaskOut,
    TaskUpdate,
)
from app.services.photo import shoot_due
from app.services.projects import get_owned_project, get_owned_task, list_tasks, move_task

router = APIRouter(tags=["tasks"])


@router.patch("/tasks/{task_id}", response_model=TaskOut)
def update_task(
    task_id: UUID, body: TaskUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> Task:
    task = get_owned_task(db, user.id, task_id)
    get_owned_project(db, user.id, task.project_id, lock=True)
    db.refresh(task)
    assert_version(task.updated_at, body.version)
    changes = body.model_dump(exclude_unset=True, exclude={"version", "shift_dependents"})
    siblings = list(db.scalars(select(Task).where(Task.project_id == task.project_id)))
    by_id = {item.id: item for item in siblings}
    if "depends_on_task_id" in changes and changes["depends_on_task_id"] is not None:
        predecessor_id = changes["depends_on_task_id"]
        if predecessor_id not in by_id:
            raise not_found("task")
        visited = {task.id}
        while predecessor_id is not None:
            if predecessor_id in visited:
                raise AppError(422, "task_dependency_cycle", "작업의 선후 관계가 순환할 수 없습니다")
            visited.add(predecessor_id)
            predecessor_id = by_id[predecessor_id].depends_on_task_id
            if predecessor_id is not None and predecessor_id not in by_id:
                raise not_found("task")
    previous_due = task.due_date
    if changes.get("shoot_offset_days") is not None:
        # 촬영일 기준: 마감일은 촬영일 + N일. 촬영일이 아직 없으면 기존 마감일을 둔다
        project = get_owned_project(db, user.id, task.project_id)
        due = shoot_due(project.shoot_date, changes["shoot_offset_days"])
        changes["due_date"] = due if due is not None else changes.get("due_date", task.due_date)
    elif "due_date" in changes:
        # 마감일을 직접 고치면 촬영일 기준을 푼다
        changes["shoot_offset_days"] = None
    next_due = changes.get("due_date", previous_due)
    shift_days = (next_due - previous_due).days if next_due and previous_due else 0
    descendants: list[Task] = []
    if body.shift_dependents:
        if not next_due or not previous_due:
            raise AppError(422, "missing_task_date", "후속 일정을 이동하려면 기존·새 마감일이 필요합니다")
        frontier = [task.id]
        while frontier:
            next_frontier = [item for item in siblings if item.depends_on_task_id in frontier]
            descendants.extend(next_frontier)
            frontier = [item.id for item in next_frontier]
        if shift_days and any(item.shoot_offset_days is not None for item in descendants):
            raise AppError(409, "shoot_schedule_locked", "촬영일 기준 작업은 촬영일에서 조정해 주세요")
    for field, value in changes.items():
        if isinstance(value, str):
            value = value.strip() or None  # 빈 라벨은 비움
        if field == "title" and value is None:
            raise AppError(422, "validation_error", "title cannot be empty", {"fields": ["title"]})
        setattr(task, field, value)
    if shift_days and body.shift_dependents:
        for dependent in descendants:
            if dependent.due_date is not None:
                dependent.due_date += timedelta(days=shift_days)
    db.commit()
    db.refresh(task)
    return task


@router.post("/tasks/{task_id}/move", response_model=list[TaskOut])
def move(
    task_id: UUID, body: TaskMove, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[TaskOut]:
    """칸반 이동. 이동 후 프로젝트의 전체 작업 목록을 돌려줘 화면을 서버 상태와 맞춘다."""
    task = get_owned_task(db, user.id, task_id)
    # 같은 프로젝트의 동시 이동을 직렬화한다
    project = get_owned_project(db, user.id, task.project_id, lock=True)
    db.refresh(task)
    move_task(db, project, task, body.status, body.index)
    db.commit()
    return list_tasks(db, project.id)


@router.delete("/tasks/{task_id}", status_code=204, response_class=Response)
def delete_task(task_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> None:
    task = get_owned_task(db, user.id, task_id)
    db.delete(task)
    db.commit()


# ---------------------------------------------------------------- 체크리스트
def _owned_item(db: Session, owner_id: UUID, item_id: UUID) -> TaskChecklistItem:
    item = db.execute(
        select(TaskChecklistItem)
        .join(Task, Task.id == TaskChecklistItem.task_id)
        .join(Project, Project.id == Task.project_id)
        .where(TaskChecklistItem.id == item_id, Project.owner_id == owner_id)
    ).scalar_one_or_none()
    if item is None:
        raise not_found("checklist item")
    return item


@router.post("/tasks/{task_id}/checklist", status_code=201, response_model=ChecklistItemOut)
def add_checklist_item(
    task_id: UUID,
    body: ChecklistItemCreate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskChecklistItem:
    task = get_owned_task(db, user.id, task_id)
    get_owned_project(db, user.id, task.project_id, lock=True)
    last = db.execute(
        select(func.max(TaskChecklistItem.position)).where(TaskChecklistItem.task_id == task.id)
    ).scalar_one()
    item = TaskChecklistItem(
        task_id=task.id, content=body.content.strip(), position=0 if last is None else last + 1
    )
    db.add(item)
    db.commit()
    return item


@router.patch("/checklist-items/{item_id}", response_model=ChecklistItemOut)
def update_checklist_item(
    item_id: UUID,
    body: ChecklistItemUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> TaskChecklistItem:
    item = _owned_item(db, user.id, item_id)
    task = get_owned_task(db, user.id, item.task_id)
    project = get_owned_project(db, user.id, task.project_id, lock=True)
    db.refresh(task)
    db.refresh(item)
    changes = body.model_dump(exclude_unset=True)
    if any(v is None for v in changes.values()):
        raise AppError(422, "validation_error", "fields cannot be null")
    if "content" in changes:
        item.content = changes["content"].strip()
    checked_now = changes.get("is_done") is True and not item.is_done
    if "is_done" in changes:
        item.is_done = changes["is_done"]
    db.flush()
    if checked_now and task.status == "doing":
        remaining = db.scalar(
            select(func.count(TaskChecklistItem.id)).where(
                TaskChecklistItem.task_id == task.id, TaskChecklistItem.is_done.is_(False)
            )
        )
        if remaining == 0:
            move_task(db, project, task, "done", 2**31 - 1)
    db.commit()
    return item


@router.delete("/checklist-items/{item_id}", status_code=204, response_class=Response)
def delete_checklist_item(
    item_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> None:
    item = _owned_item(db, user.id, item_id)
    task = get_owned_task(db, user.id, item.task_id)
    get_owned_project(db, user.id, task.project_id, lock=True)
    db.delete(item)
    db.commit()
