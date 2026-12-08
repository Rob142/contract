from datetime import date
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel

from app.schemas.common import AggregatedWon, JobType, Won


class PaymentScheduleItem(BaseModel):
    project_id: UUID
    name: str
    job_type: JobType
    payment_expected_date: date
    contract_amount: Won
    has_payment_terms: bool = False


class ConfirmedInvoiceTotals(BaseModel):
    subtotal_total: AggregatedWon = Decimal(0)
    tax_total: AggregatedWon = Decimal(0)
    withholding_total: AggregatedWon = Decimal(0)


class MonthlyIncome(ConfirmedInvoiceTotals):
    paid_total: AggregatedWon
    month: str  # YYYY-MM
    received: AggregatedWon  # 입금일 기준 입금액 = 수입 (취소된 입금 제외)
    billed: AggregatedWon  # 발행월 기준 청구액 (참고)


class MonthlyIncomeOut(ConfirmedInvoiceTotals):
    paid_total: AggregatedWon
    months: list[MonthlyIncome]
    received_total: AggregatedWon
    billed_total: AggregatedWon


class MonthProject(BaseModel):
    project_id: UUID
    name: str
    received: AggregatedWon


class MonthDetail(ConfirmedInvoiceTotals):
    paid_total: AggregatedWon
    month: str
    received: AggregatedWon
    projects: list[MonthProject]


class EvidenceDoc(BaseModel):
    id: UUID
    project_id: UUID
    project_name: str
    title: str
    doc_type: str | None
    issued_on: date | None
    amount: Won | None
    url: str | None
    has_file: bool
