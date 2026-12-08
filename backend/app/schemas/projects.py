from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.common import AggregatedWon, Hours, JobType, Won

ProjectStatus = Literal["active", "completed", "archived"]
TaskStatus = Literal["todo", "doing", "done"]
TaskSource = Literal["contract", "estimated", "manual", "template"]
WritingType = Literal["blog_social", "article", "copywriting", "script", "other"]
CollaborationType = Literal["branded", "ppl"]
MarketingType = Literal["social", "performance", "content", "brand", "seo", "influencer", "other"]
AdCostResponsibility = Literal["client", "reimbursed", "included", "unknown"]
PerformanceObligation = Literal["none", "required", "unknown"]


class ProjectJobDetails(BaseModel):
    """직군별 확장 계약 조건. projects.job_details JSONB에 저장한다."""

    model_config = ConfigDict(extra="forbid")

    # 영상
    collaboration_type: CollaborationType | None = None
    ppl_exposure_minutes: int | None = Field(default=None, ge=1, le=2147483647)
    # 작가
    writing_type: WritingType | None = None
    # 마케터
    marketing_type: MarketingType | None = None
    ad_included: bool | None = None
    ad_budget: Won | None = None
    ad_cost_responsibility: AdCostResponsibility | None = None
    marketing_kpi: str | None = Field(default=None, max_length=500)
    performance_obligation: PerformanceObligation | None = None

    @model_validator(mode="after")
    def _validate(self) -> Self:
        if self.ppl_exposure_minutes is not None and self.collaboration_type != "ppl":
            raise ValueError("exposure duration requires PPL collaboration")
        if self.ad_included is False:
            self.ad_budget = None
            self.ad_cost_responsibility = None
        if self.marketing_kpi is not None:
            self.marketing_kpi = self.marketing_kpi.strip() or None
        return self


def serialize_job_details(details: ProjectJobDetails | None) -> dict[str, Any] | None:
    if details is None:
        return None
    dumped = details.model_dump(mode="json", exclude_none=True)
    return dumped or None


def _check_dates(start: date | None, due: date | None) -> None:
    if start and due and due < start:
        raise ValueError("due_date must be on or after start_date")


# ---------------------------------------------------------------- 거래처
class ClientIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=100)
    contact_name: str | None = Field(default=None, max_length=50)
    contact_email: str | None = Field(default=None, max_length=200)
    contact_phone: str | None = Field(default=None, max_length=50)
    memo: str | None = Field(default=None, max_length=1000)


class ClientUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=100)
    contact_name: str | None = Field(default=None, max_length=50)
    contact_email: str | None = Field(default=None, max_length=200)
    contact_phone: str | None = Field(default=None, max_length=50)
    memo: str | None = Field(default=None, max_length=1000)


class ClientOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    contact_name: str | None
    contact_email: str | None
    contact_phone: str | None
    memo: str | None


class ClientRef(BaseModel):
    id: UUID
    name: str


# ---------------------------------------------------------------- 프로젝트
class ProjectCreate(BaseModel):
    """수동 생성. 거래처는 기존 것을 고르거나(client_id) 새 이름을 입력한다(new_client_name)."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=100)
    client_id: UUID | None = None
    new_client_name: str | None = Field(default=None, min_length=1, max_length=100)
    job_type: JobType | None = None
    specialty: Literal["translation", "interpretation"] | None = None
    start_date: date | None = None
    due_date: date | None = None
    contract_effective_date: date | None = None
    draft_delivery_date: date | None = None
    draft_delivery_exempt: bool | None = None
    payment_expected_date: date | None = None
    deliverables_summary: str | None = Field(default=None, max_length=500)
    usage_scope: str | None = Field(default=None, max_length=500)
    job_details: ProjectJobDetails | None = None
    contract_amount: Won = Field(default=Decimal(0))
    # true면 직군별 기본 단계를 작업으로 만든다
    use_template: bool = False
    included_revisions: int | None = Field(default=None, ge=0, le=99)
    revision_policy: Literal["unspecified", "rounds", "per_request"] = "unspecified"
    # 사진가: 촬영일과 계약에 포함된 보정(셀렉) 컷 수
    shoot_date: date | None = None
    included_shots: int | None = Field(default=None, ge=0, le=9999)

    @model_validator(mode="after")
    def _validate(self) -> Self:
        if self.included_revisions is not None and self.revision_policy == "unspecified":
            self.revision_policy = "rounds"
        if self.revision_policy == "rounds" and self.included_revisions is None:
            raise ValueError("included_revisions is required for a round limit")
        if self.revision_policy == "per_request" and self.included_revisions is not None:
            raise ValueError("per-request revisions cannot have an included count")
        if (self.client_id is None) == (self.new_client_name is None):
            raise ValueError("provide exactly one of client_id or new_client_name")
        _check_dates(self.start_date, self.due_date)
        if self.draft_delivery_exempt and self.draft_delivery_date:
            raise ValueError("draft delivery date must be empty when exempt")
        if self.draft_delivery_date and self.due_date and self.draft_delivery_date > self.due_date:
            raise ValueError("draft delivery date must be on or before due date")
        return self


class ProjectUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=100)
    client_id: UUID | None = None
    job_type: JobType | None = None
    specialty: Literal["translation", "interpretation"] | None = None
    start_date: date | None = None
    due_date: date | None = None
    contract_effective_date: date | None = None
    draft_delivery_date: date | None = None
    draft_delivery_exempt: bool | None = None
    payment_expected_date: date | None = None
    deliverables_summary: str | None = Field(default=None, max_length=500)
    usage_scope: str | None = Field(default=None, max_length=500)
    job_details: ProjectJobDetails | None = None
    contract_amount: Won | None = None
    status: ProjectStatus | None = None
    included_revisions: int | None = Field(default=None, ge=0, le=99)
    revision_policy: Literal["unspecified", "rounds", "per_request"] | None = None
    shoot_date: date | None = None
    included_shots: int | None = Field(default=None, ge=0, le=9999)
    # 읽은 시점의 updated_at. 그 사이 바뀌었으면 409
    version: datetime | None = None


class PaymentTermOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    seq: int
    stage: str
    label: str
    amount: Won
    requirement: str | None
    due_date: date | None
    # 청구 현황: 미청구 → 초안 → 청구됨(발행) → 입금 완료
    billing_status: Literal["unbilled", "draft", "billed", "paid"] = "unbilled"
    billed_amount: Won = Field(default=Decimal(0))
    carried_amount: Won = Field(
        default=Decimal(0), description="수정 전 계약에서 이어진 청구액 (billed_amount에 포함)"
    )
    invoice_id: UUID | None = Field(default=None, description="이 단계를 청구한 가장 최근 인보이스")


class ProjectSummary(BaseModel):
    id: UUID
    name: str
    job_type: JobType
    specialty: Literal["translation", "interpretation"] | None = None
    status: ProjectStatus
    client: ClientRef
    start_date: date | None
    due_date: date | None
    contract_effective_date: date | None = None
    draft_delivery_date: date | None = None
    draft_delivery_exempt: bool | None = None
    payment_expected_date: date | None = None
    deliverables_summary: str | None = None
    usage_scope: str | None = None
    job_details: ProjectJobDetails | None = None
    contract_amount: Won
    total_tasks: int
    done_tasks: int
    progress_pct: int | None = Field(description="작업이 없으면 null (산정 전)")
    billed_amount: AggregatedWon
    paid_amount: AggregatedWon
    outstanding_amount: AggregatedWon
    has_contract: bool
    version: datetime


class ProjectDetail(ProjectSummary):
    contract_id: UUID | None = None
    included_revisions: int | None = None
    revision_policy: Literal["unspecified", "rounds", "per_request"] = "unspecified"
    shoot_date: date | None = None
    included_shots: int | None = None
    payment_terms: list[PaymentTermOut]


class ProjectCounts(BaseModel):
    all: int
    active: int
    completed: int
    archived: int


class ProjectList(BaseModel):
    items: list[ProjectSummary]
    next_cursor: str | None
    counts: ProjectCounts


# ---------------------------------------------------------------- 작업
class ChecklistItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    content: str
    is_done: bool
    position: int


class ChecklistItemCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str = Field(min_length=1, max_length=200)


class ChecklistItemUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    content: str | None = Field(default=None, min_length=1, max_length=200)
    is_done: bool | None = None


class TaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    project_id: UUID
    depends_on_task_id: UUID | None = None
    title: str
    memo: str | None = None
    label: str | None
    status: TaskStatus
    position: int
    due_date: date | None
    completed_at: datetime | None
    hours: Hours | None
    hourly_rate: Won | None
    source: TaskSource
    source_note: str | None
    # 촬영일로부터 며칠 뒤가 마감인지. null이면 직접 정한 마감일
    shoot_offset_days: int | None = None
    checklist: list[ChecklistItemOut]
    version: datetime = Field(validation_alias="updated_at")


class TaskCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    memo: str | None = Field(default=None, max_length=5000)
    label: str | None = Field(default=None, max_length=20)
    status: TaskStatus = "todo"
    due_date: date | None = None
    hours: Hours | None = None
    hourly_rate: Won | None = None


class TaskUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    memo: str | None = Field(default=None, max_length=5000)
    label: str | None = Field(default=None, max_length=20)
    due_date: date | None = None
    hours: Hours | None = None
    hourly_rate: Won | None = None
    # 값을 주면 마감일을 촬영일 + N일로 정한다. due_date만 바꾸면 촬영일 기준이 풀린다
    shoot_offset_days: int | None = Field(default=None, ge=-365, le=365)
    depends_on_task_id: UUID | None = None
    shift_dependents: bool = False
    version: datetime | None = None


class TaskMove(BaseModel):
    """칸반 이동: 대상 열(status)과 그 열 안에서의 위치(0부터)."""

    model_config = ConfigDict(extra="forbid")

    status: TaskStatus
    index: int = Field(ge=0)
