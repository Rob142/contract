from datetime import date, datetime, timedelta
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from sqlalchemy import and_, func, select, text
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.clock import month_range, today, week_range
from app.core.config import get_settings
from app.core.errors import AppError
from app.db.models import PaymentTerm, Project, Task, User, v_project_summary
from app.db.session import get_db
from app.schemas.dashboard import (
    Dashboard,
    DashboardAiBriefing,
    OutstandingInvoice,
    ProjectMilestone,
    Todo,
    UpcomingTask,
)
from app.services.invoices import allocated_by_term, prior_quote_credit_by_term, project_terms
from app.services.projects import summary_select, to_summary

router = APIRouter(tags=["dashboard"])

UPCOMING_LIMIT = 5
TODO_LIMIT = 8
DUE_SOON_DAYS = 3


def build_todos(db: Session, owner_id: UUID, day: date) -> list[Todo]:
    """흩어진 다음 행동을 한곳에 모은다. 급한 것(연체)부터, 최대 TODO_LIMIT개."""
    todos: list[Todo] = []
    params = {"owner": owner_id, "today": day, "soon": day + timedelta(days=DUE_SOON_DAYS)}

    for r in db.execute(
        text(
            """
            SELECT b.invoice_id, i.invoice_no, i.title, b.balance, b.due_date
              FROM v_invoice_balances b JOIN invoices i ON i.id = b.invoice_id
             WHERE b.owner_id = :owner AND b.is_overdue ORDER BY b.due_date
            """
        ),
        params,
    ).mappings():
        todos.append(
            Todo(
                kind="invoice_overdue",
                title=f"연체 입금 확인 · {r['invoice_no']}",
                detail=f"{r['title']} · 잔액 {int(r['balance']):,}원",
                target="invoice",
                target_id=r["invoice_id"],
                due_date=r["due_date"],
                tone="warning",
            )
        )

    # 기한이 3일 이내로 다가오는 미수금. 연체 전에 입금을 확인하도록 알려준다
    for r in db.execute(
        text(
            """
            SELECT b.invoice_id, i.invoice_no, i.title, b.balance, b.due_date
              FROM v_invoice_balances b JOIN invoices i ON i.id = b.invoice_id
             WHERE b.owner_id = :owner AND b.status = 'issued' AND b.balance > 0
               AND NOT b.is_overdue AND b.due_date >= :today AND b.due_date <= :soon
             ORDER BY b.due_date
            """
        ),
        params,
    ).mappings():
        todos.append(
            Todo(
                kind="invoice_due_soon",
                title=f"곧 기한인 입금 확인 · {r['invoice_no']}",
                detail=f"{r['title']} · 잔액 {int(r['balance']):,}원",
                target="invoice",
                target_id=r["invoice_id"],
                due_date=r["due_date"],
                tone="info",
            )
        )

    contract_rows = (
        db.execute(
            text(
                """
            SELECT c.id, c.title, v.status,
                   EXISTS (
                       SELECT 1 FROM projects p
                       JOIN contract_versions linked ON linked.id = p.contract_version_id
                       WHERE linked.contract_id = c.id
                   ) AS has_project
              FROM contracts c
              JOIN LATERAL (SELECT * FROM contract_versions cv WHERE cv.contract_id = c.id
                             ORDER BY cv.version_no DESC LIMIT 1) v ON true
             WHERE c.owner_id = :owner AND v.status IN ('needs_review', 'failed', 'ready', 'analyzed')
             ORDER BY v.created_at DESC
            """
            ),
            params,
        )
        .mappings()
        .all()
    )
    for r in contract_rows:
        if r["status"] == "needs_review":
            todos.append(
                Todo(
                    kind="contract_review",
                    title="계약서 조건 확인하기",
                    detail=r["title"],
                    target="contract",
                    target_id=r["id"],
                    tone="action",
                )
            )
        elif r["status"] == "failed":
            todos.append(
                Todo(
                    kind="contract_failed",
                    title="텍스트 추출 다시 시도",
                    detail=r["title"],
                    target="contract",
                    target_id=r["id"],
                    tone="warning",
                )
            )

    for r in db.execute(
        text(
            "SELECT id, title, total FROM invoices"
            " WHERE owner_id = :owner AND status = 'draft' ORDER BY created_at"
        ),
        params,
    ).mappings():
        todos.append(
            Todo(
                kind="invoice_draft",
                title="인보이스 초안 발행하기",
                detail=f"{r['title']} · {int(r['total']):,}원",
                target="invoice",
                target_id=r["id"],
                tone="action",
            )
        )

    # 확인을 마친 수정 계약서가 프로젝트에 아직 반영되지 않았다
    for r in db.execute(
        text(
            """
            SELECT p.id AS project_id, p.name, cur.version_no AS from_no, nv.version_no AS to_no
              FROM projects p
              JOIN contract_versions cur ON cur.id = p.contract_version_id
              JOIN LATERAL (SELECT * FROM contract_versions v WHERE v.contract_id = cur.contract_id
                             ORDER BY v.version_no DESC LIMIT 1) nv ON true
             WHERE p.owner_id = :owner AND p.status <> 'archived'
               AND p.work_closed_at IS NULL AND p.closure_reason IS DISTINCT FROM 'cancelled'
               AND nv.version_no > cur.version_no AND nv.status IN ('ready', 'analyzed')
            """
        ),
        params,
    ).mappings():
        todos.append(
            Todo(
                kind="contract_revision",
                title="수정 계약 반영하기",
                detail=f"{r['name']} · v{r['from_no']} → v{r['to_no']}",
                target="project_revision",
                target_id=r["project_id"],
                tone="action",
            )
        )

    # 아직 청구하지 않은 지급 단계 (계보 포함, 부분 청구·이월 반영)
    # 선금은 바로, 중도금·잔금은 작업을 모두 마쳤거나 프로젝트를 완료로 바꿨을 때
    summary = v_project_summary.c
    billable_stages = db.execute(
        select(Project, PaymentTerm)
        .join(PaymentTerm, PaymentTerm.contract_version_id == Project.contract_version_id)
        .join(v_project_summary, summary.project_id == Project.id)
        .where(
            Project.owner_id == owner_id,
            Project.status.in_(("active", "completed")),
            Project.closure_reason.is_distinct_from("cancelled"),
            (PaymentTerm.stage == "deposit")
            | (Project.status == "completed")
            | and_(summary.total_tasks > 0, summary.done_tasks == summary.total_tasks),
        )
        .order_by(Project.due_date.nulls_last(), PaymentTerm.seq)
    ).all()
    reserved = allocated_by_term(db, [term.id for _, term in billable_stages], ("draft", "issued"))
    prior_credits = {}
    for project, term in billable_stages:
        if project.id not in prior_credits:
            prior_credits[project.id] = prior_quote_credit_by_term(db, project, project_terms(db, project))
        credit, _ = prior_credits[project.id].get(term.id, (0, None))
        remaining = term.amount - reserved.get(term.id, 0) - credit
        if remaining <= 0:
            continue
        todos.append(
            Todo(
                kind="stage_to_bill",
                title=f"{term.label} 청구하기",
                detail=f"{project.name} · {int(remaining):,}원",
                target="invoice_new",
                target_id=project.id,
                payment_term_id=term.id,
                tone="action",
            )
        )

    for r in contract_rows:
        if r["status"] in ("ready", "analyzed") and not r["has_project"]:
            todos.append(
                Todo(
                    kind="contract_to_project",
                    title="계약서로 프로젝트 만들기",
                    detail=r["title"],
                    target="contract_project",
                    target_id=r["id"],
                    tone="info",
                )
            )

    for r in db.execute(
        text(
            """
            SELECT t.id AS task_id, t.status AS task_status, t.title, t.due_date, p.id AS project_id, p.name
              FROM tasks t JOIN projects p ON p.id = t.project_id
             WHERE p.owner_id = :owner AND p.status = 'active' AND t.status <> 'done'
               AND p.work_closed_at IS NULL AND p.closure_reason IS DISTINCT FROM 'cancelled'
               AND t.due_date <= :soon
             ORDER BY t.due_date, t.position
            """
        ),
        params,
    ).mappings():
        overdue = r["due_date"] < day
        todos.append(
            Todo(
                kind="task_due",
                title=f"{'마감 지남' if overdue else '마감 임박'} · {r['title']}",
                detail=r["name"],
                target="project",
                target_id=r["project_id"],
                task_id=r["task_id"],
                task_status=r["task_status"],
                due_date=r["due_date"],
                tone="warning" if overdue else "info",
            )
        )

    # 진행 중 프로젝트에 들어온 클라이언트 수정 요청(제외 및 추가 견적 연결 제외)
    for r in db.execute(
        text(
            """
            SELECT p.id AS project_id, p.name,
                   COUNT(*) AS cnt,
                   BOOL_OR(rr.over_limit) AS has_over_limit,
                   MAX(rr.created_at) AS latest_at
              FROM revision_requests rr
              JOIN projects p ON p.id = rr.project_id
             WHERE p.owner_id = :owner AND p.status = 'active'
               AND p.work_closed_at IS NULL AND p.closure_reason IS DISTINCT FROM 'cancelled'
               AND rr.excluded_at IS NULL
               AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.id = rr.task_id AND t.status = 'done')
               AND NOT EXISTS (
                   SELECT 1 FROM extra_quotes eq WHERE eq.revision_request_id = rr.id
               )
               AND NOT EXISTS (
                   SELECT 1 FROM change_proposals cp
                    WHERE cp.project_id = rr.project_id AND cp.source_kind = 'revision_request'
                      AND cp.source_id = rr.id AND cp.status IN ('proposed', 'accepted')
               )
               AND NOT EXISTS (
                   SELECT 1 FROM client_review_events request
                   JOIN client_delivery_versions original ON original.id = request.version_id
                   JOIN client_delivery_versions followup ON followup.delivery_id = original.delivery_id
                      AND followup.seq > original.seq
                   JOIN client_review_events approval ON approval.version_id = followup.id
                      AND approval.kind = 'approved'
                   WHERE request.revision_request_id = rr.id AND request.kind = 'changes'
               )
             GROUP BY p.id, p.name
             ORDER BY has_over_limit DESC, latest_at DESC
            """
        ),
        params,
    ).mappings():
        over = bool(r["has_over_limit"])
        todos.append(
            Todo(
                kind="client_revision",
                title=f"{'초과 수정 요청 도착' if over else '클라이언트 수정 요청'} · {r['cnt']}건",
                detail=r["name"],
                target="project",
                target_id=r["project_id"],
                tone="warning" if over else "action",
            )
        )

    # 진행 중 프로젝트에 클라이언트가 남긴 피드백 중 아직 프리랜서 답글이 없는 항목
    for r in db.execute(
        text(
            """
            SELECT p.id AS project_id, p.name,
                   COUNT(*) AS cnt,
                   MAX(tf.created_at) AS latest_at
              FROM task_feedback tf
              JOIN projects p ON p.id = tf.project_id
              JOIN tasks t ON t.id = tf.task_id
             WHERE p.owner_id = :owner AND p.status = 'active'
               AND p.work_closed_at IS NULL AND p.closure_reason IS DISTINCT FROM 'cancelled'
               AND t.status <> 'done'
               AND tf.author_role = 'client'
               AND NOT EXISTS (
                   SELECT 1 FROM task_feedback reply
                    WHERE reply.task_id = tf.task_id
                      AND reply.author_role = 'freelancer'
                      AND reply.created_at > tf.created_at
               )
             GROUP BY p.id, p.name
             ORDER BY latest_at DESC
            """
        ),
        params,
    ).mappings():
        todos.append(
            Todo(
                kind="client_feedback",
                title=f"클라이언트 피드백 확인 · {r['cnt']}건",
                detail=r["name"],
                target="project",
                target_id=r["project_id"],
                tone="action",
            )
        )

    def _todo_priority(item: Todo) -> int:
        if item.kind == "invoice_overdue":
            return 0
        if item.kind == "client_revision" and item.tone == "warning":
            return 1
        if item.kind == "contract_failed":
            return 2
        if item.kind == "invoice_due_soon":
            return 3
        if item.kind == "contract_review":
            return 4
        if item.kind == "contract_revision":
            return 5
        if item.kind == "client_revision":
            return 6
        if item.kind == "client_feedback":
            return 7
        if item.kind == "invoice_draft":
            return 8
        if item.kind == "stage_to_bill":
            return 9
        if item.kind == "contract_to_project":
            return 10
        return 11

    return sorted(todos, key=_todo_priority)[:TODO_LIMIT]


def build_ai_briefing(db: Session, owner_id: object) -> DashboardAiBriefing | None:
    """최신 버전 계약서의 완료된 AI 분석 중 주의(caution) 조항이 있으면 1건 브리핑을 반환한다."""
    job_row = (
        db.execute(
            text(
                """
                SELECT c.id AS contract_id, c.title AS contract_title, j.id AS job_id,
                       COUNT(r.id) AS caution_count
                  FROM contracts c
                  JOIN LATERAL (
                      SELECT cv.id
                        FROM contract_versions cv
                       WHERE cv.contract_id = c.id
                       ORDER BY cv.version_no DESC
                       LIMIT 1
                  ) v ON true
                  JOIN LATERAL (
                      SELECT aj.id, aj.finished_at, aj.created_at
                        FROM analysis_jobs aj
                       WHERE aj.contract_version_id = v.id
                         AND aj.kind = 'analyze'
                         AND aj.status = 'succeeded'
                       ORDER BY aj.finished_at DESC NULLS LAST, aj.created_at DESC
                       LIMIT 1
                  ) j ON true
                  JOIN analysis_results r
                    ON r.job_id = j.id
                   AND r.review_level = 'caution'
                 WHERE c.owner_id = :owner
                 GROUP BY c.id, c.title, j.id, j.finished_at, j.created_at
                 ORDER BY j.finished_at DESC NULLS LAST, j.created_at DESC
                 LIMIT 1
                """
            ),
            {"owner": owner_id},
        )
        .mappings()
        .first()
    )
    if job_row is None:
        return None

    clause = (
        db.execute(
            text(
                """
                SELECT title, explanation, suggestion, user_action, evidence
                  FROM analysis_results
                 WHERE job_id = :job_id AND review_level = 'caution'
                 ORDER BY created_at ASC, id ASC
                 LIMIT 1
                """
            ),
            {"job_id": job_row["job_id"]},
        )
        .mappings()
        .first()
    )
    if clause is None:
        return None

    contract_title = str(job_row["contract_title"])
    clause_title = str(clause["title"])
    suggestion = (clause["suggestion"] or "").strip()
    user_action = (clause["user_action"] or "").strip()
    if suggestion:
        draft_message = (
            f"안녕하세요, 보내주신 {contract_title} 검토 중 '{clause_title}' 항목을 확인했습니다. "
            f"{suggestion} 원활한 진행을 위해 계약 확정 전 함께 조율 부탁드립니다."
        )
    elif user_action:
        draft_message = (
            f"안녕하세요, 보내주신 {contract_title}의 '{clause_title}' 항목 관련하여 확인 요청드립니다. "
            f"{user_action}"
        )
    else:
        draft_message = (
            f"안녕하세요, 보내주신 {contract_title}에서 '{clause_title}' 조항을 확인했습니다. "
            "원활한 협업을 위해 계약 확정 전 함께 조율할 수 있을까요?"
        )

    evidence_page: int | None = None
    for ev in clause["evidence"] or []:
        if isinstance(ev, dict) and ev.get("valid") and isinstance(ev.get("page_no"), int):
            evidence_page = ev["page_no"]
            break

    return DashboardAiBriefing(
        contract_id=job_row["contract_id"],
        contract_title=contract_title,
        caution_count=int(job_row["caution_count"]),
        clause_title=clause_title,
        explanation=str(clause["explanation"]),
        draft_message=draft_message,
        evidence_page=evidence_page,
    )


PROJECT_LIMIT = 5
INVOICE_LIMIT = 5


@router.get("/dashboard", response_model=Dashboard)
def dashboard(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> Dashboard:
    day = today()
    _, week_end = week_range(day)
    month_start, next_month = month_range(day)
    tz = ZoneInfo(get_settings().timezone)
    month_start_dt = datetime(month_start.year, month_start.month, month_start.day, tzinfo=tz)
    next_month_dt = datetime(next_month.year, next_month.month, next_month.day, tzinfo=tz)

    # 진행 중 프로젝트의 미완료 작업
    active_work = and_(
        Project.status == "active",
        Project.work_closed_at.is_(None),
        Project.closure_reason.is_distinct_from("cancelled"),
    )
    open_tasks = and_(Project.owner_id == user.id, active_work, Task.status != "done")
    task_base = select(Task).join(Project, Project.id == Task.project_id)

    active_projects = db.execute(
        select(func.count()).where(Project.owner_id == user.id, active_work)
    ).scalar_one()

    due_this_week = db.execute(
        select(func.count()).select_from(
            task_base.where(open_tasks, Task.due_date.between(day, week_end)).subquery()
        )
    ).scalar_one()
    due_today = db.execute(
        select(func.count()).select_from(task_base.where(open_tasks, Task.due_date == day).subquery())
    ).scalar_one()
    nearest_due = db.execute(
        select(func.min(Task.due_date))
        .join(Project, Project.id == Task.project_id)
        .where(open_tasks, Task.due_date >= day)
    ).scalar_one()

    completed_this_month = db.execute(
        select(func.count())
        .select_from(Task)
        .join(Project, Project.id == Task.project_id)
        .where(
            Project.owner_id == user.id,
            Task.status == "done",
            Task.completed_at >= month_start_dt,
            Task.completed_at < next_month_dt,
        )
    ).scalar_one()

    upcoming_rows = db.execute(
        select(Task.id, Task.title, Task.due_date, Project.id.label("project_id"), Project.name)
        .join(Project, Project.id == Task.project_id)
        .where(open_tasks, Task.due_date >= day)
        .order_by(Task.due_date, Task.position)
        .limit(UPCOMING_LIMIT)
    ).all()

    money = (
        db.execute(
            text(
                """
                SELECT
                  COALESCE(SUM(b.total) FILTER (WHERE i.issue_date >= :month_start
                                                AND i.issue_date < :next_month), 0) AS billed_this_month,
                  COALESCE((SELECT SUM(p.amount)
                              FROM payments p JOIN invoices pi ON pi.id = p.invoice_id
                             WHERE pi.owner_id = :owner AND pi.status = 'issued' AND p.voided_at IS NULL
                               AND p.paid_on >= :month_start AND p.paid_on < :next_month), 0)
                    AS received_this_month,
                  COALESCE(SUM(b.paid_amount), 0) AS paid_total,
                  COALESCE(SUM(b.balance), 0)     AS outstanding_total,
                  COUNT(*) FILTER (WHERE b.balance > 0) AS unpaid_invoice_count,
                  COUNT(*) FILTER (WHERE b.balance > 0 AND b.is_overdue) AS overdue_invoice_count
                FROM v_invoice_balances b
                JOIN invoices i ON i.id = b.invoice_id
                WHERE b.owner_id = :owner AND b.status = 'issued'
                """
            ),
            {"owner": user.id, "month_start": month_start, "next_month": next_month},
        )
        .mappings()
        .one()
    )

    invoice_rows = (
        db.execute(
            text(
                """
                SELECT b.invoice_id, b.invoice_no, i.title, b.project_id, c.name AS client_name,
                       b.total, b.paid_amount, b.balance, b.due_date, b.payment_status, b.is_overdue
                FROM v_invoice_balances b
                JOIN invoices i ON i.id = b.invoice_id
                JOIN projects p ON p.id = b.project_id
                JOIN clients c ON c.id = p.client_id
                WHERE b.owner_id = :owner AND b.status = 'issued' AND b.balance > 0
                ORDER BY b.is_overdue DESC, b.due_date, b.invoice_no
                LIMIT :limit
                """
            ),
            {"owner": user.id, "limit": INVOICE_LIMIT},
        )
        .mappings()
        .all()
    )

    return Dashboard(
        today=day,
        active_projects=active_projects,
        tasks_completed_this_month=completed_this_month,
        tasks_due_this_week=due_this_week,
        tasks_due_today=due_today,
        nearest_due_date=nearest_due,
        billed_this_month=money["billed_this_month"],
        received_this_month=money["received_this_month"],
        paid_total=money["paid_total"],
        outstanding_total=money["outstanding_total"],
        unpaid_invoice_count=money["unpaid_invoice_count"],
        overdue_invoice_count=money["overdue_invoice_count"],
        projects=[
            to_summary(row)
            for row in db.execute(
                summary_select(user.id)
                .where(active_work)
                .order_by(Project.due_date.asc().nulls_last(), Project.created_at.desc(), Project.id)
                .limit(PROJECT_LIMIT)
            )
        ],
        upcoming=[
            UpcomingTask(
                task_id=r.id, title=r.title, project_id=r.project_id, project_name=r.name, due_date=r.due_date
            )
            for r in upcoming_rows
        ],
        invoices=[OutstandingInvoice(**r) for r in invoice_rows],
        todos=build_todos(db, user.id, day),
        ai_briefing=build_ai_briefing(db, user.id),
    )


@router.get("/dashboard/calendar", response_model=list[UpcomingTask])
def calendar_tasks(
    month: str = Query(pattern=r"^[1-9][0-9]{3}-(0[1-9]|1[0-2])$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[UpcomingTask]:
    """선택한 달의 미완료 작업. 건수 제한으로 일정을 누락시키지 않는다."""
    try:
        start, end = month_range(date.fromisoformat(f"{month}-01"))
    except (ValueError, OverflowError) as exc:
        raise AppError(422, "validation_error", "invalid calendar month") from exc
    rows = db.execute(
        select(Task.id, Task.title, Task.due_date, Project.id.label("project_id"), Project.name)
        .join(Project, Project.id == Task.project_id)
        .where(
            Project.owner_id == user.id,
            Project.status == "active",
            Project.work_closed_at.is_(None),
            Project.closure_reason.is_distinct_from("cancelled"),
            Task.status != "done",
            Task.due_date >= start,
            Task.due_date < end,
        )
        .order_by(Task.due_date, Task.position, Task.id)
    ).all()
    return [
        UpcomingTask(
            task_id=r.id, title=r.title, project_id=r.project_id, project_name=r.name, due_date=r.due_date
        )
        for r in rows
    ]


@router.get("/dashboard/project-milestones", response_model=list[ProjectMilestone])
def calendar_project_milestones(
    month: str = Query(pattern=r"^[1-9][0-9]{3}-(0[1-9]|1[0-2])$"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ProjectMilestone]:
    """선택한 달의 프로젝트 핵심 마일스톤(계약일·초안 전달일·최종 납기/업로드일·지급 예정일)."""
    try:
        start, end = month_range(date.fromisoformat(f"{month}-01"))
    except (ValueError, OverflowError) as exc:
        raise AppError(422, "validation_error", "invalid calendar month") from exc

    projects = (
        db.scalars(
            select(Project).where(Project.owner_id == user.id, Project.status != "archived")
        ).all()
    )
    items: list[ProjectMilestone] = []
    for p in projects:
        due_label = (
            "최종 업로드일"
            if p.job_type == "video"
            else "최종 원고 납품일"
            if p.job_type == "writing"
            else "업무 종료일"
            if p.job_type == "marketing"
            else "최종 납기"
        )
        candidates: tuple[tuple[Literal["contract", "draft", "due", "payment"], str, date | None], ...] = (
            ("contract", "계약일", p.contract_effective_date),
            ("draft", "초안 전달일", None if p.draft_delivery_exempt else p.draft_delivery_date),
            ("due", due_label, p.due_date),
            ("payment", "대금 지급 예정일", p.payment_expected_date),
        )
        for kind, label, day_val in candidates:
            if day_val is not None and start <= day_val < end:
                items.append(
                    ProjectMilestone(
                        project_id=p.id,
                        project_name=p.name,
                        date=day_val,
                        label=label,
                        kind=kind,
                    )
                )
    return sorted(items, key=lambda item: (item.date, item.project_name, item.kind))
