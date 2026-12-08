"""Pydantic schemas for the Stage 1 Core Transaction Engine (A2/B2/R1-R11)."""

from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import Won

ObligationKind = Literal["deliverable", "material", "session", "handover"]
EntitlementKind = Literal["deposit", "milestone_approval", "extra_change", "overtime_verified", "manual"]
ClosureReason = Literal["normal", "cancelled", "disputed"]


class EngineInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class ObligationCreateIn(EngineInput):
    kind: ObligationKind
    title: str = Field(min_length=1, max_length=200)
    acceptance_criteria: str = Field(default="", max_length=2000)
    due_date: date | None = None
    create_entitlement_amount: Won | None = None
    entitlement_kind: EntitlementKind = "milestone_approval"


class MaterialSubmitIn(EngineInput):
    note: str = Field(default="", max_length=2000)


class MaterialConfirmIn(EngineInput):
    decision: Literal["sufficient", "needs_more"]
    note: str = Field(default="", max_length=2000)


class ExternalConflictIn(EngineInput):
    external_source_ref: str = Field(min_length=1, max_length=200)
    entitlement_id: UUID
    external_amount: Won
    note: str = Field(default="", max_length=1000)


class ConflictResolveIn(EngineInput):
    resolution: Literal["keep_current", "adopt_external"]
    note: str = Field(default="", max_length=1000)


class ChangeProposalIn(EngineInput):
    title: str = Field(min_length=1, max_length=200)
    reason: str = Field(default="", max_length=2000)
    before_scope: str = Field(default="", max_length=3000)
    after_scope: str = Field(min_length=1, max_length=3000)
    amount_delta: Decimal = Field(default=Decimal(0), ge=Decimal("-999999999999"), le=Decimal("999999999999"))
    due_date_delta_days: int = Field(default=0, ge=-365, le=365)
    counts_as_revision: bool = False
    work_started_before_agreement: bool = False
    source_kind: Literal[
        "manual",
        "revision_request",
        "delivery_review",
        "interpreter_overtime",
        "photo_overage",
        "advisory_overage",
    ] = "manual"
    source_id: UUID | None = None
    base_scope_version_id: UUID | None = None


class ChangeDecisionIn(EngineInput):
    decision: Literal["accepted", "rejected", "withdrawn"]
    base_scope_version_id: UUID | None = None


class ScopeRatePlanIn(EngineInput):
    rate_plan: dict[str, Any] = Field(default_factory=dict)


class CloseWorkIn(EngineInput):
    reason: ClosureReason = "normal"
    note: str = Field(default="", max_length=2000)


class CloseSettlementIn(EngineInput):
    reason: ClosureReason = "normal"
    note: str = Field(default="", max_length=2000)


class DraftEntitlementInvoiceIn(EngineInput):
    due_date: date | None = None
    tax_amount: Won = Decimal(0)
    withholding_amount: Won = Decimal(0)
    notes: str = Field(default="", max_length=1000)


class ReviewClassifyIn(EngineInput):
    classification: Literal["in_scope_bug", "out_of_scope_change"]
    title: str = Field(min_length=1, max_length=200)
    amount_delta: Decimal = Field(default=Decimal(0), ge=Decimal(0), le=Decimal("999999999999"))
    due_date_delta_days: int = Field(default=0, ge=0, le=365)
    reason: str = Field(default="", max_length=2000)


class RevisionChangeIn(EngineInput):
    title: str = Field(min_length=1, max_length=200)
    amount_delta: Decimal = Field(default=Decimal(0), ge=Decimal(0), le=Decimal("999999999999"))
    due_date_delta_days: int = Field(default=0, ge=0, le=365)
    reason: str = Field(default="", max_length=2000)


class PhotoOverageIn(EngineInput):
    unit_price: Won | None = None
    due_date_delta_days: int = Field(default=0, ge=0, le=365)
    reason: str = Field(default="", max_length=2000)


class MemberPermissionsIn(EngineInput):
    can_finance: bool
    can_review: bool
    can_terms: bool
    approver: bool = False


class BlockReasonOut(BaseModel):
    code: str
    message: str
    actor_side: Literal["client", "freelancer", "both"]
    target_id: UUID | None = None


class EntitlementOut(BaseModel):
    id: UUID
    seq: int
    kind: str
    label: str
    amount: Won
    due_date: date | None
    obligation_id: UUID | None
    payment_term_id: UUID | None
    extra_quote_id: UUID | None
    change_proposal_id: UUID | None
    professional_record_id: UUID | None
    conflict_status: str
    conflict_note: str
    external_conflict_amount: Won | None
    billed_amount: Won
    drafted_amount: Won
    remaining_amount: Won
    eligibility_status: Literal["eligible", "blocked", "partially_billed", "exhausted"]
    block_reasons: list[BlockReasonOut]
    created_at: datetime


class ChangeProposalOut(BaseModel):
    id: UUID
    seq: int
    base_scope_version_id: UUID | None
    title: str
    reason: str
    before_scope: str
    after_scope: str
    amount_delta: str | None
    has_amount_change: bool = False
    due_date_delta_days: int
    counts_as_revision: bool
    work_started_before_agreement: bool
    source_kind: str
    source_id: UUID | None
    extra_quote_id: UUID | None
    status: str
    proposed_by: UUID | None
    decided_by: UUID | None
    decided_at: datetime | None
    applied_scope_version_id: UUID | None
    applied_at: datetime | None
    created_at: datetime


class EngineSummaryOut(BaseModel):
    model_config = ConfigDict(extra="allow")

    change_proposals: list[ChangeProposalOut]
