"""Validated client-service inputs; money is always integer KRW Decimal."""

from datetime import date
from typing import Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, HttpUrl, model_validator

from app.schemas.common import JobType, Won

Role = Literal["owner", "admin", "member", "viewer"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class WorkspaceIn(Input):
    name: str = Field(min_length=1, max_length=100)


class NotificationSettingIn(Input):
    email_enabled: bool


class InviteRecipientIn(Input):
    email: EmailStr
    send_email: bool = False


class InviteIn(InviteRecipientIn):
    role: Literal["admin", "member", "viewer"] = "member"


class ReviewInviteIn(InviteRecipientIn):
    can_review: bool = True


class AcceptIn(Input):
    token: str = Field(min_length=20, max_length=200)
    workspace_id: UUID | None = None
    preview_revision: str | None = Field(default=None, max_length=64)


class MemberIn(Input):
    role: Role


class ProjectMemberIn(Input):
    user_id: UUID
    can_finance: bool = False
    can_review: bool = False
    can_terms: bool = False
    approver: bool = False
    can_manage: bool | None = None


class PublicationIn(Input):
    task_ids: list[UUID] = Field(max_length=200)


class DeliveryIn(Input):
    title: str = Field(min_length=1, max_length=200)
    note: str = Field(default="", max_length=5000)
    attachment_ids: list[UUID] = Field(min_length=1, max_length=30)
    professional_record_ids: list[UUID] = Field(default_factory=list, max_length=30)
    task_ids: list[UUID] = Field(default_factory=list, max_length=100)
    due_date: date | None = None
    delivery_id: UUID | None = None
    obligation_id: UUID | None = None


class ReviewIn(Input):
    kind: Literal["comment", "seen", "changes", "approved"]
    body: str = Field(default="", max_length=5000)
    target_screen: str | None = Field(default=None, max_length=300)
    target_page: int | None = Field(default=None, ge=1, le=10000)
    target_seconds: int | None = Field(default=None, ge=0, le=86400)
    device: str | None = Field(default=None, max_length=300)
    browser: str | None = Field(default=None, max_length=300)
    attachment_id: UUID | None = None

    @model_validator(mode="after")
    def text_required(self) -> Self:
        if self.kind in ("comment", "changes") and not self.body:
            raise ValueError("의견 또는 수정 요청 내용을 입력하세요")
        if self.target_page is not None and self.target_seconds is not None:
            raise ValueError("PDF 페이지와 영상 시점은 동시에 지정할 수 없습니다")
        if (self.target_page is not None or self.target_seconds is not None) and self.attachment_id is None:
            raise ValueError("파일의 위치를 지정하려면 대상 파일을 선택하세요")
        return self


class PortfolioWork(Input):
    title: str = Field(min_length=1, max_length=100)
    description: str = Field(min_length=1, max_length=2000)
    contribution: str = Field(min_length=1, max_length=1000)
    url: HttpUrl
    image_url: HttpUrl | None = None
    client_name: str = Field(default="", max_length=100)
    feedback: str = Field(default="", max_length=1000)
    assets_consent: bool = False
    client_name_consent: bool = False
    feedback_consent: bool = False

    @model_validator(mode="after")
    def consent(self) -> Self:
        if not self.assets_consent:
            raise ValueError("공개 가능한 작업만 등록하세요")
        if self.client_name and not self.client_name_consent:
            raise ValueError("고객 이름 공개 동의가 필요합니다")
        if self.feedback and not self.feedback_consent:
            raise ValueError("피드백 공개 동의가 필요합니다")
        return self


class ProfileService(Input):
    name: str = Field(min_length=1, max_length=80)
    scope: str = Field(min_length=1, max_length=2000)
    price: Won | None = None
    revisions: int | None = Field(default=None, ge=0, le=99)
    days: int | None = Field(default=None, ge=1, le=365)


class ProfileIn(Input):
    published: bool = False
    headline: str = Field(min_length=1, max_length=150)
    bio: str = Field(default="", max_length=3000)
    job_type: JobType
    services: list[str] = Field(min_length=1, max_length=20)
    service_items: list[ProfileService] | None = Field(default=None, min_length=1, max_length=20)
    scope: str = Field(min_length=1, max_length=2000)
    price: Won | None = None
    price_type: Literal["fixed", "from", "quote"] = "quote"
    vat: Literal["excluded", "included", "not_applicable"] = "excluded"
    exclusions: str = Field(default="", max_length=1000)
    revisions: int | None = Field(default=None, ge=0, le=99)
    days: int | None = Field(default=None, ge=1, le=365)
    available_from: date | None = None
    originals: str = Field(default="별도 협의", max_length=300)
    rights: str = Field(default="별도 협의", max_length=500)
    portfolio: list[PortfolioWork] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def priced(self) -> Self:
        if self.price_type != "quote" and self.price is None:
            raise ValueError("가격을 입력하세요")
        self.services = [s.strip() for s in self.services if s.strip()]
        if not self.services or any(len(s) > 80 for s in self.services):
            raise ValueError("제공 업무를 입력하세요 (항목당 80자 이하)")
        if self.service_items is not None:
            if any(not item.name.strip() or not item.scope.strip() for item in self.service_items):
                raise ValueError("각 업무의 이름과 포함 범위를 입력하세요")
            if self.services != [item.name for item in self.service_items]:
                raise ValueError("제공 업무와 업무별 내용이 일치하지 않습니다")
            if self.price_type != "quote" and any(item.price is None for item in self.service_items):
                raise ValueError("각 업무의 가격을 입력하세요")
        return self


class InquiryIn(Input):
    freelancer_id: UUID
    title: str = Field(min_length=1, max_length=150)
    purpose: str = Field(min_length=1, max_length=3000)
    scope: str = Field(min_length=1, max_length=3000)
    deliverables: str = Field(min_length=1, max_length=2000)
    budget: Won | None = None
    due_date: date | None = None
    references: str = Field(default="", max_length=3000)
    send: bool = False


class QuoteIn(Input):
    amount: Won
    vat: Literal["excluded", "included", "not_applicable"]
    scope: str = Field(min_length=1, max_length=3000)
    deliverables: str = Field(min_length=1, max_length=2000)
    exclusions: str = Field(min_length=1, max_length=1000)
    revisions: int | None = Field(default=None, ge=0, le=99)
    revision_policy: Literal["unspecified", "rounds", "per_request"] = "unspecified"
    due_date: date
    client_due_date: date
    payment: str = Field(min_length=1, max_length=2000)
    rights: str = Field(min_length=1, max_length=1000)
    originals: str = Field(min_length=1, max_length=1000)

    @model_validator(mode="after")
    def revision_terms(self) -> Self:
        if self.revisions is not None and self.revision_policy == "unspecified":
            self.revision_policy = "rounds"
        if self.revision_policy == "rounds" and self.revisions is None:
            raise ValueError("포함 수정 회차를 입력해 주세요")
        if self.revision_policy == "per_request" and self.revisions is not None:
            raise ValueError("요청마다 협의하는 견적은 포함 회차를 입력하지 않습니다")
        return self


class QuoteAcceptIn(Input):
    readiness_revision: str | None = Field(default=None, max_length=200)


class QuoteJobTypeConfirmIn(Input):
    job_type: JobType
    observed_job_type: JobType | None


class MessageIn(Input):
    body: str = Field(min_length=1, max_length=5000)


class ProjectMessageIn(MessageIn):
    session_id: UUID | None = None


class ChatActionIn(Input):
    action: Literal["accept", "decline", "close"]


class RequestTaskIn(Input):
    title: str = Field(min_length=1, max_length=200)
    due_date: date | None = None
