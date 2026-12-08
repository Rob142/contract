from calendar import monthrange
from datetime import date
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.audit import record_audit
from app.core.errors import AppError, conflict
from app.core.idempotency import require_idempotency_key, run_idempotent
from app.core.pagination import PageParams, encode_cursor, page_params
from app.core.versioning import assert_version
from app.db.models import (
    Attachment,
    Client,
    Contract,
    ContractField,
    ContractVersion,
    Invoice,
    Payment,
    PaymentTerm,
    Project,
    Task,
    User,
)
from app.db.session import get_db
from app.schemas.projects import (
    ProjectCalendarEvent,
    ProjectCalendarUndatedTask,
    ProjectCounts,
    ProjectCreate,
    ProjectDetail,
    ProjectList,
    ProjectStatus,
    ProjectUpdate,
    TaskCreate,
    TaskOut,
)
from app.schemas.revision import RevisionDraft, RevisionDraftIn, RevisionIn
from app.services.contract_revision import apply_revision, build_draft
from app.services.project_colors import next_project_color
from app.services.projects import (
    count_by_status,
    ensure_contract_detachable,
    get_detail,
    get_owned_client,
    get_owned_project,
    list_summaries,
    list_tasks,
    next_position,
    set_status,
)
from app.services.templates import apply_template

router = APIRouter(prefix="/projects", tags=["projects"])


@router.get("/calendar-deleted", response_model=list[ProjectCalendarUndatedTask])
def project_calendar_deleted(
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
) -> list[ProjectCalendarUndatedTask]:
    rows = (
        db.query(Task, Project).join(Project, Project.id == Task.project_id)
        .filter(Project.owner_id == user.id, Project.status != "completed", Task.deleted_at.is_not(None))
        .order_by(Project.name, Task.deleted_at.desc(), Task.id).all()
    )
    return [
        ProjectCalendarUndatedTask(
            project_id=project.id, project_name=project.name,
            project_color=project.calendar_color, task_id=task.id,
            label=task.title, completed=task.status == "done",
        ) for task, project in rows
    ]


@router.get("/calendar-undated", response_model=list[ProjectCalendarUndatedTask])
def project_calendar_undated(
    user: User = Depends(get_current_user), db: Session = Depends(get_db),
) -> list[ProjectCalendarUndatedTask]:
    rows = (
        db.query(Task, Project)
        .join(Project, Project.id == Task.project_id)
        .filter(Project.owner_id == user.id, Task.due_date.is_(None), Task.deleted_at.is_(None))
        .order_by(Project.name, Task.position, Task.id)
        .all()
    )
    return [
        ProjectCalendarUndatedTask(
            project_id=project.id, project_name=project.name,
            project_color=project.calendar_color, task_id=task.id,
            label=task.title, completed=task.status == "done",
        )
        for task, project in rows
    ]


@router.get("/calendar", response_model=list[ProjectCalendarEvent])
def project_calendar(
    month: str = Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ProjectCalendarEvent]:
    year, month_number = map(int, month.split("-"))
    if year < 1:
        raise AppError(422, "validation_error", "invalid month")
    first = date(year, month_number, 1)
    last = date(year, month_number, monthrange(year, month_number)[1])
    projects = db.query(Project).filter(Project.owner_id == user.id).all()
    events: list[ProjectCalendarEvent] = []
    for project in projects:
        dates = (
            ("contract", "계약일", project.contract_effective_date),
            ("start", "프로젝트 시작일", project.start_date),
            ("draft", "초안 전달일", project.draft_delivery_date),
            ("due", "최종 업로드일" if project.job_type == "video" else
             "최종 원고 납품일" if project.job_type == "writing" else
             "업무 종료일" if project.job_type == "marketing" else "최종 납기", project.due_date),
            ("payment", "대금 지급 예정일", project.payment_expected_date),
        )
        for kind, label, event_date in dates:
            if event_date and first <= event_date <= last:
                events.append(ProjectCalendarEvent(
                    project_id=project.id, project_name=project.name, date=event_date,
                    label=label, kind=kind,  # type: ignore[arg-type]
                ))
    rows = db.query(Task, Project).join(Project, Project.id == Task.project_id).filter(
        Project.owner_id == user.id, Task.due_date.between(first, last), Task.deleted_at.is_(None)
    ).all()
    for task, project in rows:
        if task.due_date is None:
            continue
        events.append(ProjectCalendarEvent(
            project_id=project.id, project_name=project.name, date=task.due_date,
            label=task.title, kind="task", task_id=task.id, completed=task.status == "done",
        ))
    term_rows = (
        db.query(PaymentTerm, Project)
        .join(Project, Project.contract_version_id == PaymentTerm.contract_version_id)
        .filter(
            Project.owner_id == user.id, PaymentTerm.due_date.between(first, last)
        )
        .all()
    )
    for term, project in term_rows:
        if term.due_date is not None:
            events.append(ProjectCalendarEvent(
                project_id=project.id, project_name=project.name, date=term.due_date,
                label=f"{term.label} 지급 예정일", kind="term", event_id=term.id,
            ))
    invoice_rows = (
        db.query(Invoice, Project)
        .join(Project, Project.id == Invoice.project_id)
        .filter(Invoice.owner_id == user.id, Project.owner_id == user.id)
        .all()
    )
    for invoice, project in invoice_rows:
        status = (
            " (취소됨)" if invoice.status == "cancelled" else " (초안)" if invoice.status == "draft" else ""
        )
        for kind, label, event_date in (
            ("invoice_issue", "인보이스 발행일", invoice.issue_date),
            ("invoice_due", "인보이스 지급 기한", invoice.due_date),
        ):
            if event_date and first <= event_date <= last:
                events.append(ProjectCalendarEvent(
                    project_id=project.id, project_name=project.name, date=event_date,
                    label=f"{invoice.title} {label}{status}", kind=kind,  # type: ignore[arg-type]
                    invoice_id=invoice.id, event_id=invoice.id,
                ))
    payment_rows = (
        db.query(Payment, Invoice, Project)
        .join(Invoice, Invoice.id == Payment.invoice_id)
        .join(Project, Project.id == Invoice.project_id)
        .filter(
            Invoice.owner_id == user.id, Project.owner_id == user.id,
            Payment.paid_on.between(first, last),
        ).all()
    )
    for payment, invoice, project in payment_rows:
        status = " (취소됨)" if payment.voided_at else ""
        events.append(ProjectCalendarEvent(
            project_id=project.id, project_name=project.name, date=payment.paid_on,
            label=f"{invoice.title} 입금일{status}", kind="paid", invoice_id=invoice.id, event_id=payment.id,
        ))
    document_rows = (
        db.query(Attachment, Project)
        .join(Project, Project.id == Attachment.project_id)
        .filter(
            Attachment.owner_id == user.id, Project.owner_id == user.id,
            Attachment.issued_on.between(first, last),
        ).all()
    )
    for document, project in document_rows:
        if document.issued_on is not None:
            events.append(ProjectCalendarEvent(
                project_id=project.id, project_name=project.name, date=document.issued_on,
                label=f"{document.title} 발행일", kind="document", event_id=document.id,
            ))
    latest_version = (
        select(func.max(ContractVersion.version_no))
        .where(ContractVersion.contract_id == Contract.id)
        .correlate(Contract)
        .scalar_subquery()
    )
    contract_rows = (
        db.query(ContractField, Contract, Project)
        .join(ContractVersion, ContractVersion.id == ContractField.contract_version_id)
        .join(Contract, Contract.id == ContractVersion.contract_id)
        .outerjoin(Project, Project.contract_version_id == ContractVersion.id)
        .filter(
            Contract.owner_id == user.id, ContractVersion.owner_id == user.id,
            ContractVersion.version_no == latest_version, ContractField.field_key == "final_due_date",
            ContractField.confirmed_value.is_not(None),
        ).all()
    )
    for field, contract, project in contract_rows:
        try:
            confirmed_date = date.fromisoformat(field.confirmed_value or "")
        except ValueError:
            continue
        if not first <= confirmed_date <= last:
            continue
        if project and (project.owner_id != user.id or project.due_date == confirmed_date):
            continue
        label = (
            "계약서 확인 업로드일" if contract.job_type == "video" else
            "계약서 확인 원고 납품일" if contract.job_type == "writing" else "계약서 확인 납기일"
        )
        events.append(ProjectCalendarEvent(
            project_id=project.id if project else None,
            project_name=project.name if project else contract.title,
            date=confirmed_date, label=label, kind="contract_due", contract_id=contract.id, event_id=field.id,
        ))
    colors = {project.id: project.calendar_color for project in projects}
    for event in events:
        if event.project_id:
            event.project_color = colors.get(event.project_id)
    return sorted(events, key=lambda event: (event.date, event.project_name, event.kind, event.label))


@router.get("", response_model=ProjectList)
def list_projects(
    status: ProjectStatus | None = Query(default=None),
    page: PageParams = Depends(page_params),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectList:
    rows = list_summaries(db, user.id, status, page.limit + 1, page.offset)
    has_more = len(rows) > page.limit
    return ProjectList(
        items=rows[: page.limit],
        next_cursor=encode_cursor(page.offset + page.limit) if has_more else None,
        counts=ProjectCounts(**count_by_status(db, user.id)),
    )


@router.post("", status_code=201, response_model=ProjectDetail)
def create_project(
    body: ProjectCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> ProjectDetail:
    if body.client_id is not None:
        client = get_owned_client(db, user.id, body.client_id)
    else:
        client = Client(owner_id=user.id, name=(body.new_client_name or "").strip())
        db.add(client)
        db.flush()

    project = Project(
        owner_id=user.id,
        calendar_color=next_project_color(db, user.id),
        client_id=client.id,
        name=body.name.strip(),
        job_type=body.job_type or user.job_type,
        contract_effective_date=body.contract_effective_date,
        video_deliverables=body.video_deliverables.strip() or None if body.video_deliverables else None,
        writing_type=body.writing_type,
        marketing_type=body.marketing_type,
        ad_included=body.ad_included,
        ad_budget=body.ad_budget,
        ad_cost_responsibility=body.ad_cost_responsibility,
        marketing_kpi=body.marketing_kpi.strip() or None if body.marketing_kpi else None,
        performance_obligation=body.performance_obligation,
        collaboration_type=body.collaboration_type,
        ppl_exposure_minutes=body.ppl_exposure_minutes,
        payment_expected_date=body.payment_expected_date,
        video_usage_scope=body.video_usage_scope.strip() or None if body.video_usage_scope else None,
        start_date=body.start_date,
        due_date=body.due_date,
        draft_delivery_date=body.draft_delivery_date,
        draft_delivery_exempt=body.draft_delivery_exempt,
        contract_amount=body.contract_amount,
        included_revisions=body.included_revisions,
    )
    db.add(project)
    db.flush()
    if body.use_template:
        apply_template(
            db, project.id, project.job_type, project.start_date, project.due_date,
            draft_delivery_exempt=bool(project.draft_delivery_exempt),
            included_revisions=project.included_revisions,
        )
    db.commit()
    return get_detail(db, user.id, project.id)


@router.get("/{project_id}", response_model=ProjectDetail)
def read_project(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> ProjectDetail:
    return get_detail(db, user.id, project_id)


@router.patch("/{project_id}", response_model=ProjectDetail)
def update_project(
    project_id: UUID,
    body: ProjectUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ProjectDetail:
    project = get_owned_project(db, user.id, project_id, lock=True)
    assert_version(project.updated_at, body.version)

    changes = body.model_dump(exclude_unset=True, exclude={"version"})
    required = {
        "name",
        "client_id",
        "job_type",
        "contract_amount",
        "status",
    }  # included_revisions는 null 허용
    cleared = sorted(k for k, v in changes.items() if v is None and k in required)
    if cleared:
        raise AppError(422, "validation_error", "these fields cannot be empty", {"fields": cleared})
    if "client_id" in changes:
        get_owned_client(db, user.id, changes["client_id"])

    start = changes.get("start_date", project.start_date)
    due = changes.get("due_date", project.due_date)
    if start and due and due < start:
        raise AppError(
            422, "validation_error", "due_date must be on or after start_date", {"fields": ["due_date"]}
        )

    draft_date = changes.get("draft_delivery_date", project.draft_delivery_date)
    draft_exempt = changes.get("draft_delivery_exempt", project.draft_delivery_exempt)
    if (draft_exempt and draft_date) or (draft_date and due and draft_date > due):
        raise AppError(
            422, "validation_error", "invalid draft delivery date", {"fields": ["draft_delivery_date"]}
        )

    collaboration = changes.get("collaboration_type", project.collaboration_type)
    exposure = changes.get("ppl_exposure_minutes", project.ppl_exposure_minutes)
    if exposure is not None and collaboration != "ppl":
        raise AppError(422, "validation_error", "exposure duration requires PPL collaboration")

    for field, value in changes.items():
        setattr(project, field, value.strip() if isinstance(value, str) else value)
    db.commit()
    return get_detail(db, user.id, project.id)


@router.delete("/{project_id}", status_code=204, response_class=Response)
def delete_project(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> None:
    project = get_owned_project(db, user.id, project_id, lock=True)
    has_invoices = db.execute(
        text("SELECT EXISTS (SELECT 1 FROM invoices WHERE project_id = :pid)"), {"pid": project.id}
    ).scalar()
    if has_invoices:
        # 발행·입금 이력 보존 (설계서 7·9장): 보관(archived)으로 바꾸도록 안내
        raise conflict("project_has_invoices", "projects with invoices cannot be deleted; archive it instead")
    record_audit(
        db,
        actor_id=user.id,
        action="project.delete",
        target_type="project",
        target_id=project.id,
        name=project.name,
    )
    db.delete(project)
    db.commit()


@router.delete("/{project_id}/contract", response_model=ProjectDetail)
def unlink_contract(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> ProjectDetail:
    """프로젝트에서 계약서를 떼어 낸다. 계약서와 작업은 남는다.

    이 계약의 지급 단계로 청구한 인보이스가 하나라도 있으면(초안·취소 포함) 막는다.
    """
    project = get_owned_project(db, user.id, project_id, lock=True)
    if project.contract_version_id is None:
        raise conflict("project_has_no_contract", "this project has no linked contract")
    ensure_contract_detachable(db, project.contract_version_id)
    old_version = project.contract_version_id
    project.contract_version_id = None
    record_audit(
        db,
        actor_id=user.id,
        action="project.unlink_contract",
        target_type="project",
        target_id=project.id,
        contract_version_id=old_version,
    )
    db.commit()
    return get_detail(db, user.id, project.id)


@router.post("/{project_id}/revision-draft", response_model=RevisionDraft)
def revision_draft(
    project_id: UUID,
    body: RevisionDraftIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RevisionDraft:
    """수정 계약 반영 초안 (저장하지 않음): 청구한 옛 단계, 새 단계, 이어 붙일 제안"""
    project = get_owned_project(db, user.id, project_id)
    return build_draft(db, project, body.contract_version_id)


@router.post("/{project_id}/revise-contract", response_model=ProjectDetail)
def revise_contract(
    project_id: UUID,
    body: RevisionIn,
    idempotency_key: str = Depends(require_idempotency_key),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> JSONResponse:
    """청구 이력을 이어 붙여 프로젝트를 같은 계약의 새 버전으로 옮긴다."""

    def handler() -> tuple[int, Any]:
        project = get_owned_project(db, user.id, project_id, lock=True)
        apply_revision(db, user.id, project, body)
        db.flush()
        return 200, get_detail(db, user.id, project.id).model_dump(mode="json")

    status, payload = run_idempotent(
        db,
        user.id,
        idempotency_key,
        {"op": "project.revise_contract", "project_id": str(project_id), **body.model_dump(mode="json")},
        handler,
    )
    db.commit()
    return JSONResponse(payload, status_code=status)


# ---------------------------------------------------------------- 작업 (프로젝트 하위)
@router.get("/{project_id}/tasks", response_model=list[TaskOut])
def read_tasks(
    project_id: UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[TaskOut]:
    get_owned_project(db, user.id, project_id)
    return list_tasks(db, project_id)


@router.post("/{project_id}/tasks", status_code=201, response_model=TaskOut)
def create_task(
    project_id: UUID, body: TaskCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> Task:
    project = get_owned_project(db, user.id, project_id, lock=True)
    task = Task(
        project_id=project.id,
        title=body.title.strip(),
        label=(body.label or "").strip() or None,
        status="todo",
        position=next_position(db, project.id, body.status),
        due_date=body.due_date,
        hours=body.hours,
        hourly_rate=body.hourly_rate,
    )
    set_status(task, body.status)
    db.add(task)
    db.commit()
    db.refresh(task)
    return task
