"""서류·정산: 월별 수입(입금일 기준)과 증빙 모아 보기. 기준 시간대는 설정의 timezone(KST)이다."""

import re
from datetime import date
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.clock import today
from app.core.errors import AppError
from app.db.models import Attachment, PaymentTerm, Project, StoredFile, User
from app.db.session import get_db
from app.schemas.common import JobType
from app.schemas.settlement import (
    ConfirmedInvoiceTotals,
    EvidenceDoc,
    MonthDetail,
    MonthlyIncome,
    MonthlyIncomeOut,
    MonthProject,
    PaymentScheduleItem,
)

router = APIRouter(prefix="/settlement", tags=["settlement"])

MONTH = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


@router.get("/payment-schedule", response_model=list[PaymentScheduleItem])
def payment_schedule(
    job_type: JobType | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[PaymentScheduleItem]:
    """모든 직군의 계약상 대금 지급 예정일을 조회한다. 실제 입금 내역과는 별도 지표다."""
    stmt = (
        select(
            Project.id,
            Project.name,
            Project.job_type,
            Project.payment_expected_date,
            Project.contract_amount,
            Project.contract_version_id,
        )
        .where(
            Project.owner_id == user.id,
            Project.status != "archived",
            Project.payment_expected_date.is_not(None),
        )
        .order_by(Project.payment_expected_date, Project.name)
    )
    if job_type is not None:
        stmt = stmt.where(Project.job_type == job_type)
    rows = db.execute(stmt).all()
    version_ids = [r.contract_version_id for r in rows if r.contract_version_id is not None]
    versions_with_terms: set[UUID] = set()
    if version_ids:
        versions_with_terms = set(
            db.scalars(
                select(PaymentTerm.contract_version_id)
                .where(PaymentTerm.contract_version_id.in_(version_ids))
                .distinct()
            ).all()
        )
    return [
        PaymentScheduleItem(
            project_id=r.id,
            name=r.name,
            job_type=r.job_type,  # type: ignore[arg-type]
            payment_expected_date=r.payment_expected_date,
            contract_amount=r.contract_amount,
            has_payment_terms=r.contract_version_id in versions_with_terms,
        )
        for r in rows
        if r.payment_expected_date is not None
    ]


def _month_start(value: str) -> date:
    if not MONTH.match(value):
        raise AppError(422, "validation_error", "month must be YYYY-MM", {"fields": ["month"]})
    return date(int(value[:4]), int(value[5:]), 1)


def _next_month(day: date) -> date:
    return date(day.year + (day.month == 12), day.month % 12 + 1, 1)


def _add_months(day: date, delta: int) -> date:
    index = day.year * 12 + day.month - 1 + delta
    return date(index // 12, index % 12 + 1, 1)


def _issued_month_totals(
    db: Session, owner_id: UUID, first: date, end: date
) -> dict[str, tuple[Decimal, ConfirmedInvoiceTotals]]:
    return {
        r.m: (r.billed, ConfirmedInvoiceTotals(**r._mapping))
        for r in db.execute(
            text(
                """
                SELECT to_char(issue_date, 'YYYY-MM') AS m, sum(total) AS billed,
                       sum(subtotal) AS subtotal_total, sum(tax_amount) AS tax_total,
                       sum(withholding_amount) AS withholding_total
                  FROM invoices
                 WHERE owner_id = :owner AND status = 'issued'
                   AND issue_date >= :first AND issue_date < :end
                 GROUP BY 1
                """
            ),
            {"owner": owner_id, "first": first, "end": end},
        )
    }


@router.get("/monthly-income", response_model=MonthlyIncomeOut)
def monthly_income(
    months: int = Query(default=12, ge=1, le=36),
    from_month: str | None = Query(default=None, description="시작 월 YYYY-MM"),
    to_month: str | None = Query(default=None, description="종료 월 YYYY-MM"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MonthlyIncomeOut:
    """입금일 기준 입금액을 수입으로 센다. 취소된 입금과 초안·취소된 인보이스는 제외한다.

    입금이 없는 달도 0으로 채워 돌려준다. 청구액은 발행일 기준 참고 지표다.
    """
    if from_month or to_month:
        end_month = _month_start(to_month) if to_month else today().replace(day=1)
        first = _month_start(from_month) if from_month else _add_months(end_month, -(months - 1))
        if first > end_month:
            raise AppError(
                422,
                "validation_error",
                "from_month must be <= to_month",
                {"fields": ["from_month", "to_month"]},
            )
        span = (end_month.year - first.year) * 12 + (end_month.month - first.month) + 1
        if span > 36:
            raise AppError(
                422,
                "validation_error",
                "period cannot exceed 36 months",
                {"fields": ["from_month", "to_month"]},
            )
        end_exclusive = _next_month(end_month)
    else:
        first = _add_months(today().replace(day=1), -(months - 1))
        span = months
        end_exclusive = _next_month(today().replace(day=1))

    received = {
        r.m: r.total
        for r in db.execute(
            text(
                """
                SELECT to_char(p.paid_on, 'YYYY-MM') AS m, sum(p.amount) AS total
                  FROM payments p JOIN invoices i ON i.id = p.invoice_id
                 WHERE i.owner_id = :owner AND p.voided_at IS NULL AND i.status = 'issued'
                   AND p.paid_on >= :first AND p.paid_on < :end
                 GROUP BY 1
                """
            ),
            {"owner": user.id, "first": first, "end": end_exclusive},
        )
    }
    billed = _issued_month_totals(db, user.id, first, end_exclusive)
    rows = []
    for offset in range(span):
        key = _add_months(first, offset).strftime("%Y-%m")
        paid = received.get(key, Decimal(0))
        bill, totals = billed.get(key, (Decimal(0), ConfirmedInvoiceTotals()))
        rows.append(
            MonthlyIncome(month=key, received=paid, paid_total=paid, billed=bill, **totals.model_dump())
        )
    paid_total = sum((r.paid_total for r in rows), Decimal(0))
    return MonthlyIncomeOut(
        months=rows,
        received_total=paid_total,
        paid_total=paid_total,
        billed_total=sum((r.billed for r in rows), Decimal(0)),
        subtotal_total=sum((r.subtotal_total for r in rows), Decimal(0)),
        tax_total=sum((r.tax_total for r in rows), Decimal(0)),
        withholding_total=sum((r.withholding_total for r in rows), Decimal(0)),
    )


@router.get("/monthly-income/{month}", response_model=MonthDetail)
def month_detail(
    month: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> MonthDetail:
    start = _month_start(month)
    rows = db.execute(
        text(
            """
            SELECT pr.id AS project_id, pr.name, sum(p.amount) AS total
              FROM payments p
              JOIN invoices i ON i.id = p.invoice_id
              JOIN projects pr ON pr.id = i.project_id
             WHERE i.owner_id = :owner AND p.voided_at IS NULL AND i.status = 'issued'
               AND p.paid_on >= :start AND p.paid_on < :end
             GROUP BY pr.id, pr.name ORDER BY total DESC, pr.name
            """
        ),
        {"owner": user.id, "start": start, "end": _next_month(start)},
    ).all()
    _, totals = _issued_month_totals(db, user.id, start, _next_month(start)).get(
        month, (Decimal(0), ConfirmedInvoiceTotals())
    )
    paid_total = sum((r.total for r in rows), Decimal(0))
    return MonthDetail(
        month=month,
        received=paid_total,
        paid_total=paid_total,
        **totals.model_dump(),
        projects=[MonthProject(project_id=r.project_id, name=r.name, received=r.total) for r in rows],
    )


@router.get("/evidence", response_model=list[EvidenceDoc])
def list_evidence(
    project_id: UUID | None = Query(default=None),
    doc_type: str | None = Query(default=None),
    month: str | None = Query(default=None, description="YYYY-MM (발행일 기준)"),
    from_date: date | None = Query(default=None, description="시작일 YYYY-MM-DD (발행일 기준)"),
    to_date: date | None = Query(default=None, description="종료일 YYYY-MM-DD (발행일 기준)"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[EvidenceDoc]:
    if from_date and to_date and from_date > to_date:
        raise AppError(
            422,
            "validation_error",
            "from_date must be <= to_date",
            {"fields": ["from_date", "to_date"]},
        )
    stmt = (
        select(Attachment, Project.name, StoredFile.id)
        .join(Project, Project.id == Attachment.project_id)
        .outerjoin(StoredFile, StoredFile.id == Attachment.file_id)
        .where(Attachment.owner_id == user.id, Attachment.kind == "evidence")
        .order_by(Attachment.issued_on.desc().nulls_last(), Attachment.created_at.desc())
    )
    if project_id:
        stmt = stmt.where(Attachment.project_id == project_id)
    if doc_type:
        stmt = stmt.where(Attachment.doc_type == doc_type)
    if month:
        start = _month_start(month)
        stmt = stmt.where(Attachment.issued_on >= start, Attachment.issued_on < _next_month(start))
    if from_date:
        stmt = stmt.where(Attachment.issued_on >= from_date)
    if to_date:
        stmt = stmt.where(Attachment.issued_on <= to_date)
    return [
        EvidenceDoc(
            id=a.id,
            project_id=a.project_id,
            project_name=name,
            title=a.title,
            doc_type=a.doc_type,
            issued_on=a.issued_on,
            amount=a.amount,
            url=a.url,
            has_file=fid is not None,
        )
        for a, name, fid in db.execute(stmt).all()
    ]
