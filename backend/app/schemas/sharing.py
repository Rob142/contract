from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import JobType, Won

# draft = 시안 (공유 페이지의 시안 보드에 나온다)
AttachmentKind = Literal["deliverable", "evidence", "other", "draft"]
DocType = Literal["tax_invoice", "cash_receipt", "receipt", "contract_copy", "other"]


# ---------------------------------------------------------------- 첨부
class AttachmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    project_id: UUID
    task_id: UUID | None
    invoice_id: UUID | None
    kind: AttachmentKind
    doc_type: DocType | None
    title: str
    url: str | None
    has_file: bool = False
    file_name: str | None = None
    file_size: int | None = None
    issued_on: date | None
    amount: Won | None
    memo: str | None
    created_at: datetime


class LinkAttachmentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    url: str = Field(min_length=1, max_length=2000)
    kind: AttachmentKind = "deliverable"
    task_id: UUID | None = None
    invoice_id: UUID | None = None
    memo: str | None = Field(default=None, max_length=1000)

    @field_validator("url")
    @classmethod
    def _http_only(cls, v: str) -> str:
        v = v.strip()
        if not v.lower().startswith(("http://", "https://")):
            raise ValueError("url must start with http:// or https://")
        return v


class AttachmentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    kind: AttachmentKind | None = None
    task_id: UUID | None = None
    invoice_id: UUID | None = None
    doc_type: DocType | None = None
    issued_on: date | None = None
    amount: Won | None = None
    memo: str | None = Field(default=None, max_length=1000)
    url: str | None = Field(default=None, min_length=1, max_length=2000)

    @field_validator("url")
    @classmethod
    def _http_only(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if not v.lower().startswith(("http://", "https://")):
            raise ValueError("url must start with http:// or https://")
        return v


# ---------------------------------------------------------------- 공유 링크
class ShareLinkOut(BaseModel):
    id: UUID
    # 토큰 원문은 만들 때 한 번만 돌려준다
    token: str | None = None
    expires_at: datetime | None
    show_invoices: bool
    allow_feedback: bool
    last_viewed_at: datetime | None
    created_at: datetime


class ShareLinkUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    show_invoices: bool | None = None
    allow_feedback: bool | None = None
    expires_at: datetime | None = None


class ShareLinkState(BaseModel):
    link: ShareLinkOut | None


# ---------------------------------------------------------------- 피드백·확인
class FeedbackIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    body: str = Field(min_length=1, max_length=2000)
    author_name: str | None = Field(default=None, min_length=1, max_length=50)


class FeedbackOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    task_id: UUID
    author_role: Literal["freelancer", "client"]
    author_name: str
    body: str
    created_at: datetime


class AckIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    viewer_name: str | None = Field(default=None, min_length=1, max_length=50)


class ViewEventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    task_id: UUID | None
    kind: Literal["open", "stage_ack", "deliverable"]
    viewer_name: str | None
    created_at: datetime


# ---------------------------------------------------------------- 수정 요청 카운터
class RevisionRequestIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    body: str = Field(min_length=1, max_length=2000)
    requester_name: str | None = Field(default=None, min_length=1, max_length=50)
    task_id: UUID | None = None


class RevisionRequestOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    task_id: UUID | None
    seq: int
    round_no: int | None = None
    body: str
    requester_name: str
    over_limit: bool
    excluded_at: datetime | None
    excluded_reason: str | None
    created_at: datetime


class RevisionCounter(BaseModel):
    included: int | None = Field(description="포함 수정 횟수. null이면 카운터를 쓰지 않는다")
    used: int
    remaining: int | None


class RevisionState(BaseModel):
    counter: RevisionCounter
    requests: list[RevisionRequestOut]
    quotes: list["ExtraQuoteOut"]


class RevisionExcludeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=1, max_length=200)


class RevisionGroupIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_ids: list[UUID] = Field(min_length=1, max_length=100)


class ExtraQuoteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    amount: Won
    description: str | None = Field(default=None, max_length=1000)
    revision_request_id: UUID | None = None


class ExtraQuoteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    revision_request_id: UUID | None
    title: str
    description: str | None
    amount: Won
    created_at: datetime


# ---------------------------------------------------------------- 템플릿
# ---------------------------------------------------------------- 사진 셀렉
class SelectionIn(BaseModel):
    """붙여 넣은 파일 번호 목록. 예: "IMG_0234.jpg, 17, 22-25" """

    model_config = ConfigDict(extra="forbid")

    raw: str = Field(min_length=1, max_length=20000)
    requester_name: str | None = Field(default=None, min_length=1, max_length=50)
    note: str | None = Field(default=None, max_length=500)
    expected_file_ids: list[UUID] | None = Field(default=None, max_length=2000)
    confirm_overage: bool = False


class PhotoCatalogIn(BaseModel):
    raw: str = Field(min_length=1, max_length=100000)


class PhotoSourceOut(BaseModel):
    id: UUID
    source: str
    filename: str
    number: int | None
    has_preview: bool = False
    preview_size_bytes: int | None = None


class PhotoCatalogOut(BaseModel):
    files: list[PhotoSourceOut]


class SelectionIssue(BaseModel):
    token: str
    reason: Literal["catalog_missing", "invalid", "unregistered", "ambiguous", "duplicate"]
    candidates: list[str] = Field(default_factory=list)


class SelectionPreview(BaseModel):
    files: list[PhotoSourceOut]
    issues: list[SelectionIssue]
    count: int
    over: int
    valid: bool


class SelectionOut(BaseModel):
    id: UUID
    requester_name: str
    numbers: list[int]
    files: list[dict[str, str | int | None]] = Field(default_factory=list)
    count: int
    note: str | None
    created_at: datetime


class SelectionState(BaseModel):
    included: int | None = Field(description="계약에 포함된 보정(셀렉) 컷 수. null이면 초과 계산 안 함")
    current: SelectionOut | None = Field(description="가장 최근에 받은 셀렉")
    over: int = Field(description="포함 컷 수를 넘은 컷 수")
    history: list[SelectionOut] = Field(default_factory=list, description="이전 셀렉 (작업자 화면에서만)")


class JobTemplateOut(BaseModel):
    job_type: JobType
    steps: list[str]


# ---------------------------------------------------------------- 클라이언트 공개 응답 (허용 목록)
class PublicAttachment(BaseModel):
    id: UUID
    title: str
    url: str | None
    has_file: bool
    created_at: datetime
    memo: str | None = None


class PublicTask(BaseModel):
    id: UUID
    title: str
    status: Literal["todo", "doing", "done"]
    due_date: date | None
    completed_at: datetime | None
    deliverables: list[PublicAttachment]
    feedback: list[FeedbackOut]
    acknowledged_at: datetime | None


class PublicContract(BaseModel):
    contract_amount: Won
    start_date: date | None
    due_date: date | None
    included_revisions: int | None
    shoot_date: date | None = None


class PublicInvoice(BaseModel):
    id: UUID
    invoice_no: str
    total: Won
    due_date: date | None
    status: Literal["issued", "paid"]


class PublicProject(BaseModel):
    name: str
    job_type: JobType
    progress_pct: int | None
    freelancer_name: str
    contract: PublicContract
    revision: RevisionCounter
    allow_feedback: bool
    is_archived: bool = False
    tasks: list[PublicTask]
    deliverables: list[PublicAttachment] = Field(default_factory=list)
    invoices: list[PublicInvoice] | None
    revision_requests: list[RevisionRequestOut]
    # 사진 프로젝트에서만 채운다
    selection: SelectionState | None = None
    # 시안 보드: 시안 목록(핀 포함)과 현재 선택
    drafts: list["DraftOut"] = Field(default_factory=list)
    draft_choice: "DraftChoiceOut | None" = None


RevisionState.model_rebuild()


# ---------------------------------------------------------------- 시안 보드·핀 피드백
class PinOut(BaseModel):
    id: UUID
    attachment_id: UUID
    number: int = Field(description="이 시안 안에서의 핀 번호 (1부터)")
    x: float = Field(description="가로 위치 (이미지 너비에 대한 %)")
    y: float = Field(description="세로 위치 (이미지 높이에 대한 %)")
    body: str
    author_name: str
    revision_request_id: UUID | None
    revision_seq: int | None = Field(default=None, description="함께 보낸 수정 요청의 회차")
    resolved_at: datetime | None
    created_at: datetime


class DraftOut(BaseModel):
    id: UUID
    title: str
    url: str | None
    has_file: bool
    is_image: bool = Field(description="이미지 파일이면 미리보기와 핀 피드백을 쓸 수 있다")
    task_id: UUID | None
    created_at: datetime
    pins: list[PinOut]


class DraftChoiceOut(BaseModel):
    id: UUID
    attachment_id: UUID | None
    draft_title: str
    chooser_name: str
    note: str | None
    created_at: datetime


class DraftBoard(BaseModel):
    drafts: list[DraftOut]
    choice: DraftChoiceOut | None
    history: list[DraftChoiceOut] = Field(default_factory=list, description="이전 선택 (작업자 화면에서만)")


class DraftChooseIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    requester_name: str | None = Field(default=None, min_length=1, max_length=50)
    note: str | None = Field(default=None, max_length=500)


class PinIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    x: float = Field(ge=0, le=100)
    y: float = Field(ge=0, le=100)
    body: str = Field(min_length=1, max_length=300)


class PinsIn(BaseModel):
    """한 시안에 찍은 핀 묶음. 보내면 수정 요청 1회로 기록된다."""

    model_config = ConfigDict(extra="forbid")

    pins: list[PinIn] = Field(min_length=1, max_length=20)
    requester_name: str | None = Field(default=None, min_length=1, max_length=50)


class PinUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    resolved: bool


PublicProject.model_rebuild()
