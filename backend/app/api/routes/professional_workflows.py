"""Shared structured briefs, sessions and change agreements with immutable snapshots."""

import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Literal, NoReturn
from urllib.parse import parse_qsl, urlsplit
from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.clock import now_utc
from app.core.errors import AppError, conflict, not_found
from app.db.models import (
    Attachment,
    BillingEntitlement,
    ChangeProposal,
    ClientDelivery,
    ClientProjectLink,
    ProfessionalRecord,
    Project,
    ProjectMessage,
    ProjectObligation,
    Task,
    User,
)
from app.db.session import get_db
from app.services.client_service import (
    client_can_see_task,
    lock_project_access,
    project_access,
    project_grant,
)
from app.services.deal_engine import (
    active_scope,
    allocated_by_entitlement,
    checked_project_amount,
    ensure_baseline_scope,
    has_project_permission,
    projected_record_amounts,
    require_work_open,
)
from app.services.invoices import allocated_by_extra_quote, require_billing_open

router = APIRouter(prefix="/client-service/projects", tags=["professional-workflows"])
KINDS = {
    "education_brief",
    "lesson",
    "materials",
    "delivery_log",
    "scope",
    "data_request",
    "advisory",
    "requirement",
    "change",
    "developer_preview",
    "handover",
    "interpreter_brief",
    "interpreter_session",
}
FINANCIAL = {"delivery_log", "advisory", "change", "scope", "interpreter_session"}
FINANCIAL_FIELD = re.compile(
    r"(?:^|[^a-z])(?:amount|price|pricing|cost|rate|fee|vat|tax|charge|budget|payment|billing|discount|currency)(?:$|[^a-z])",
    re.IGNORECASE,
)
REQUIRED = {
    "education_brief": ("audience", "level", "headcount", "objectives", "practice", "preparation"),
    "lesson": ("starts_at", "ends_at", "location", "topic", "preparation"),
    "materials": ("submission_due", "review_due", "recording", "distribution", "reuse"),
    "delivery_log": ("lesson_id", "actual_minutes", "extra_minutes", "extra_amount", "vat", "reason"),
    "scope": ("problem", "deliverables", "included", "excluded", "client_inputs", "acceptance"),
    "data_request": ("responsible", "due_date", "description"),
    "advisory": ("entry_type", "minutes", "sessions", "amount", "vat", "description"),
    "requirement": ("requester", "purpose", "priority", "acceptance"),
    "change": ("before", "after", "reason", "schedule_impact", "amount", "vat"),
    "developer_preview": (
        "platform",
        "delivery_mode",
        "version",
        "target_screen",
        "release_notes",
        "access_instructions",
    ),
    "handover": (
        "repo_access",
        "hosting_owner",
        "ops_docs",
        "maintenance_start",
    ),
    "interpreter_brief": (
        "source_language",
        "target_language",
        "method",
        "topic",
        "audience",
        "venue",
        "starts_at",
        "ends_at",
        "preparation",
    ),
    "interpreter_session": (
        "starts_at",
        "ends_at",
        "break_minutes",
        "included_minutes",
        "overtime_unit",
        "overtime_rate",
        "description",
    ),
}


COMMON = {"data_request", "requirement", "change"}
DEFAULTS = {
    "education": COMMON | {"education_brief", "lesson", "materials", "delivery_log"},
    "consulting": COMMON | {"scope", "advisory"},
    "dev": COMMON | {"developer_preview", "handover"},
}


def default_features(project: Project) -> set[str]:
    if project.job_type == "translation" and project.specialty == "interpretation":
        return COMMON | {"interpreter_brief", "interpreter_session"}
    return DEFAULTS.get(project.job_type, COMMON)


class FeatureSettingsIn(BaseModel):
    enabled_features: list[str] = Field(max_length=16)
    expected_revision: int = Field(ge=0)


def enabled_features(db: Session, project: Project) -> set[str]:
    if project.workflow_features is not None:
        return set(project.workflow_features)
    # Keep previously used tools discoverable until the owner explicitly saves a choice.
    existing = set(
        db.scalars(select(ProfessionalRecord.kind).where(ProfessionalRecord.project_id == project.id))
    )
    return default_features(project) | existing


def require_feature(db: Session, pid: UUID, kind: str) -> None:
    project = db.scalar(
        select(Project).where(Project.id == pid).with_for_update().execution_options(populate_existing=True)
    )
    if project is None:
        raise not_found("project")
    if kind not in enabled_features(db, project):
        raise AppError(
            409, "feature_disabled", "이 기능은 꺼져 있습니다. 프로젝트 담당자가 기능 설정에서 켜 주세요."
        )


@router.put("/{pid}/workflow-features")
def save_features(
    pid: UUID, body: FeatureSettingsIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> dict:
    project, _, _ = project_access(db, pid, user.id, write=True)
    if project.owner_id != user.id:
        raise AppError(403, "owner_required", "프로젝트 담당 프리랜서가 기능 설정을 변경할 수 있습니다.")
    locked_project = db.scalar(
        select(Project).where(Project.id == pid).with_for_update().execution_options(populate_existing=True)
    )
    if locked_project is None:
        raise not_found("project")
    project = locked_project
    if project.workflow_revision != body.expected_revision:
        raise AppError(409, "stale_settings", "다른 기능 설정이 저장되었습니다. 새로고침 후 확인하세요.")
    if not set(body.enabled_features) <= KINDS:
        invalid("알 수 없는 기능이 포함되어 있습니다.")
    project.workflow_features = sorted(set(body.enabled_features))
    project.workflow_revision += 1
    db.commit()
    return dict(enabled_features=project.workflow_features, settings_revision=project.workflow_revision)


class RecordIn(BaseModel):
    kind: str
    title: str = Field(min_length=1, max_length=200)
    payload: dict[str, str] = Field(max_length=40)
    expected_revision: int = Field(default=0, ge=0)


class RecordAction(BaseModel):
    action: Literal["submit", "accept", "reject", "received", "verify_fact"]
    expected_revision: int = Field(ge=1)
    note: str = Field(default="", max_length=2000)


def invalid(message: str) -> NoReturn:
    raise AppError(422, "invalid_workflow", message)


def validate(db: Session, pid: UUID, body: RecordIn) -> None:
    if body.kind not in KINDS or not body.title.strip():
        invalid("업무 종류와 제목을 확인하세요.")
    data = body.payload
    if any(len(v) > 10000 for v in data.values()):
        invalid("각 항목은 10,000자 이내로 입력하세요.")

    # Stage 2 (R1 -> R8): Zero re-entry for interpreter_session from active ScopeVersion.rate_plan
    if body.kind == "interpreter_session":
        sv = active_scope(db, pid)
        rp = sv.rate_plan if sv and isinstance(sv.rate_plan, dict) else {}
        for field_key, rp_key in (
            ("included_minutes", "included_minutes"),
            ("overtime_unit", "overtime_unit_minutes"),
            ("overtime_rate", "overtime_unit_rate"),
            ("overtime_cap_minutes", "overtime_cap_minutes"),
        ):
            if not data.get(field_key, "").strip() and rp.get(rp_key) is not None:
                data[field_key] = str(rp[rp_key])

    if any(not data.get(k, "").strip() for k in REQUIRED[body.kind]):
        invalid("필수 항목을 모두 입력하세요.")
    for key in (
        "headcount",
        "actual_minutes",
        "extra_minutes",
        "minutes",
        "sessions",
        "amount",
        "extra_amount",
        "break_minutes",
        "included_minutes",
        "overtime_unit",
        "overtime_rate",
        "overtime_cap_minutes",
    ):
        if key in data and data[key]:
            try:
                value = Decimal(data[key])
                if not value.is_finite() or value < 0 or value != value.to_integral_value():
                    invalid("인원·분·회차·금액은 0 이상의 정수로 입력하세요.")
            except InvalidOperation:
                invalid("숫자 입력을 확인하세요.")
    try:
        for key in ("due_date", "submission_due", "review_due", "proposed_due", "expires_on"):
            if data.get(key):
                date.fromisoformat(data[key])
        if body.kind in ("lesson", "interpreter_brief", "interpreter_session"):
            start, end = (datetime.fromisoformat(data[k]) for k in ("starts_at", "ends_at"))
            if start.tzinfo is None or end.tzinfo is None or end <= start:
                invalid("종료는 시작 이후여야 하며 시간대를 포함해야 합니다.")
        if body.kind == "materials" and data["review_due"] < data["submission_due"]:
            invalid("검수 기한은 제출 기한 이후로 지정하세요.")
    except ValueError:
        invalid("날짜와 시간을 확인하세요.")
    for key, model in (("task_id", Task), ("delivery_id", ClientDelivery), ("attachment_id", Attachment)):
        if data.get(key):
            try:
                row: Any = db.get(model, UUID(data[key]))
            except ValueError:
                invalid("연결 항목을 확인하세요.")
            if row is None or row.project_id != pid:
                raise not_found("linked item")
    if (
        data.get("attachment_id")
        and db.scalar(
            select(ProjectMessage).where(
                ProjectMessage.project_id == pid,
                ProjectMessage.attachment_id == UUID(data["attachment_id"]),
            )
        )
        is None
    ):
        raise not_found("shared material")
    if data.get("task_id"):
        task = db.get(Task, UUID(data["task_id"]))
        if task is None or not client_can_see_task(db, task):
            raise not_found("shared task")
    for key in ("lesson_id", "related_id"):
        if data.get(key):
            try:
                record = db.get(ProfessionalRecord, UUID(data[key]))
            except ValueError:
                invalid("연결 기록을 확인하세요.")
            if record is None or record.project_id != pid:
                raise not_found("record")
            if key == "lesson_id" and record.kind != "lesson":
                invalid("강의 회차를 선택하세요.")
    if body.kind == "advisory" and data["entry_type"] not in ("allowance", "usage", "extra"):
        invalid("자문 기록 종류를 확인하세요.")
    if body.kind == "requirement" and data["priority"] not in ("high", "medium", "low"):
        invalid("우선순위를 확인하세요.")
    if body.kind == "developer_preview":
        platform, mode = data["platform"], data["delivery_mode"]
        modes = {
            "web": {"web_url", "design_link"},
            "android": {"apk", "play_internal", "expo_build", "expo_local"},
            "ios": {"testflight", "expo_build", "expo_local"},
        }
        if mode not in modes.get(platform, set()):
            invalid("기기와 전달 방식을 확인하세요.")
        if mode == "apk" and not data.get("attachment_id"):
            invalid("설치 파일을 프로젝트 대화에서 공유한 뒤 첨부를 선택하세요.")
        if mode != "apk" and not data.get("preview_url"):
            invalid("미리보기 또는 테스트 링크를 입력하세요.")
        if data.get("preview_url"):
            parsed = urlsplit(data["preview_url"])
            if parsed.scheme != "https" or not parsed.netloc or parsed.username or parsed.password:
                invalid("비밀번호가 없는 HTTPS 링크를 입력하세요.")
            if any(
                any(secret in key.lower() for secret in ("password", "token", "secret", "api_key"))
                for key, _ in parse_qsl(parsed.query)
            ):
                invalid("비밀번호나 토큰을 테스트 링크에 넣지 마세요.")
        if mode == "expo_local" and any(
            not data.get(key, "").strip() for key in ("available_until", "network_requirements", "api_access")
        ):
            invalid("로컬 Expo 링크는 접속 가능 시간·네트워크·테스트 API 조건을 적어 주세요.")
        if mode == "expo_local":
            try:
                availability = datetime.fromisoformat(data["available_until"])
            except ValueError:
                invalid("접속 가능 시간을 확인하세요.")
            if availability.tzinfo is None:
                invalid("접속 가능 시간에는 시간대가 필요합니다.")
    if body.kind == "handover":
        if data.get("obligation_id", "").strip():
            _handover_obligation(db, pid, data)
        for val in data.values():
            low = val.lower()
            if any(tok in low for tok in ("password=", "secret=", "sk-", "ghp_", "akia")):
                invalid("운영 비밀번호나 API 비밀값은 인수인계 기록에 직접 넣지 마세요.")
    if body.kind == "interpreter_session":
        start, end = (datetime.fromisoformat(data[k]) for k in ("starts_at", "ends_at"))
        elapsed = int((end - start).total_seconds() // 60)
        break_minutes = int(data["break_minutes"])
        unit = int(data["overtime_unit"])
        rate = int(data["overtime_rate"])
        if break_minutes >= elapsed or unit == 0:
            invalid("휴게 시간과 연장 계산 단위를 확인하세요.")
        actual = elapsed - break_minutes
        extra = max(0, actual - int(data["included_minutes"]))
        units = (extra + unit - 1) // unit if extra > 0 else 0
        total_extra_amount = units * rate
        data["actual_minutes"] = str(actual)
        data["extra_minutes"] = str(extra)
        data["overtime_units"] = str(units)
        data["extra_amount"] = str(total_extra_amount)
        cap_raw = data.get("overtime_cap_minutes", "").strip()
        if cap_raw:
            cap_min = int(cap_raw)
            within_min = min(extra, cap_min)
            over_min = max(0, extra - cap_min)
            within_units = (within_min + unit - 1) // unit if within_min > 0 else 0
            over_units = max(0, units - within_units)
            data["within_cap_amount"] = str(within_units * rate)
            data["over_cap_minutes"] = str(over_min)
            data["over_cap_amount"] = str(over_units * rate)
            data["requires_cost_approval"] = "true" if over_units > 0 else "false"
        else:
            data["within_cap_amount"] = str(total_extra_amount)
            data["over_cap_minutes"] = "0"
            data["over_cap_amount"] = "0"
            data["requires_cost_approval"] = "false"


def _sync_record_billing(db: Session, project: Project, record: ProfessionalRecord) -> None:
    if record.kind not in ("interpreter_session", "delivery_log", "advisory"):
        return
    data = record.payload
    raw_within, raw_over = projected_record_amounts(record)
    within, over = checked_project_amount(raw_within), checked_project_amount(raw_over)
    kind = "interpreter_overtime" if record.kind == "interpreter_session" else "advisory_overage"
    proposal = db.scalar(
        select(ChangeProposal).where(
            ChangeProposal.project_id == project.id,
            ChangeProposal.source_kind == kind,
            ChangeProposal.source_id == record.id,
            ChangeProposal.status.in_(("proposed", "accepted")),
        ).order_by(ChangeProposal.seq.desc()).limit(1)
    )
    rights = list(db.scalars(select(BillingEntitlement).where(
        BillingEntitlement.project_id == project.id,
        BillingEntitlement.professional_record_id == record.id,
    )))
    if proposal is not None and proposal.status == "accepted":
        # Legacy advisory projections were linked through the proposal only.
        for right in db.scalars(select(BillingEntitlement).where(
            BillingEntitlement.change_proposal_id == proposal.id,
            BillingEntitlement.professional_record_id.is_(None),
        )):
            right.professional_record_id = record.id
            rights.append(right)
        if over > proposal.amount_delta:
            raise conflict(
                "new_cost_agreement_required", "합의한 추가 비용을 넘는 금액은 새 합의가 필요합니다."
            )
    issued = allocated_by_entitlement(db, [right.id for right in rights], ("issued",))
    verified = record.state in ("verified", "accepted")
    for right in rights:
        amount = over if proposal is not None and right.change_proposal_id == proposal.id else (
            within if right.change_proposal_id is None else Decimal(0)
        )
        already_issued = issued.get(right.id, Decimal(0))
        if right.extra_quote_id is not None:
            already_issued = max(
                already_issued,
                allocated_by_extra_quote(db, [right.extra_quote_id]).get(right.extra_quote_id, Decimal(0)),
            )
        if amount < already_issued:
            raise conflict("record_amount_below_issued", "이미 발행한 금액보다 낮게 정정할 수 없습니다.")
        if right.amount != amount:
            require_billing_open(project)
            right.amount = amount

    if proposal is not None and proposal.status == "proposed":
        require_work_open(project)
        require_billing_open(project)
        proposal.amount_delta = over
        if not over:
            proposal.status = "withdrawn"
            proposal.decided_by = project.owner_id
            proposal.decided_at = now_utc()
            proposal = None

    if not verified or not (within or over):
        return
    require_billing_open(project)
    scope = ensure_baseline_scope(db, project, project.owner_id)
    if over and (proposal is None or proposal.status == "proposed"):
        require_work_open(project)
        if proposal is None:
            seq = db.scalar(select(func.max(ChangeProposal.seq)).where(
                ChangeProposal.project_id == project.id
            )) or 0
            proposal = ChangeProposal(
                project_id=project.id,
                seq=seq + 1,
                source_kind=kind,
                source_id=record.id,
                status="proposed",
                proposed_by=project.owner_id,
            )
            db.add(proposal)
        checked_project_amount(scope.total_amount + over)
        proposal.base_scope_version_id = scope.id
        proposal.amount_delta = over
        if record.kind == "interpreter_session":
            proposal.title = f"통역 상한 초과 연장비: {record.title[:60]}"
            proposal.reason = f"실제 수행 {data.get('actual_minutes')}분"
            proposal.before_scope = f"사전 합의 연장 상한 {data.get('overtime_cap_minutes', '0')}분"
            proposal.after_scope = f"실제 초과 {data.get('extra_minutes')}분 반영"
        else:
            proposal.title = f"자문 추가 약정: {record.title[:60]}"
            proposal.reason = data.get("description", "")[:500]
            proposal.before_scope = scope.scope_summary
            proposal.after_scope = f"+{data.get('sessions', '0')}회 / +{data.get('minutes', '0')}분 추가"
        db.flush()

    candidates: list[tuple[UUID | None, Decimal, str]] = [
        (None, within, "교육 실시 추가비" if record.kind == "delivery_log" else "통역 연장비")
    ]
    if record.kind == "interpreter_session" and proposal is not None:
        candidates.append((proposal.id, over, "통역 상한 초과 연장비"))
    for proposal_id, amount, label in candidates:
        right_label = f"{label}: {record.title[:50]}"
        existing = next((right for right in rights if right.change_proposal_id == proposal_id), None)
        if existing is not None:
            existing.label = right_label
        elif amount:
            seq = db.scalar(select(func.max(BillingEntitlement.seq)).where(
                BillingEntitlement.project_id == project.id
            )) or 0
            db.add(BillingEntitlement(
                project_id=project.id,
                scope_version_id=scope.id,
                professional_record_id=record.id,
                change_proposal_id=proposal_id,
                seq=seq + 1,
                kind="overtime_verified",
                label=right_label,
                amount=amount,
            ))
            db.flush()


def _handover_obligation(db: Session, pid: UUID, payload: dict[str, Any]) -> ProjectObligation:
    try:
        oid = UUID(payload.get("obligation_id", "").strip())
    except (AttributeError, ValueError):
        invalid("이 프로젝트의 인수인계 작업을 연결해 주세요.")
    obligation = db.scalar(select(ProjectObligation).where(
        ProjectObligation.id == oid, ProjectObligation.project_id == pid, ProjectObligation.kind == "handover"
    ).with_for_update())
    if obligation is None:
        invalid("이 프로젝트의 인수인계 작업을 연결해 주세요.")
    return obligation


def snapshot(record: ProfessionalRecord, user: User, action: str, note: str = "") -> None:
    record.history = [
        *record.history,
        dict(
            revision=record.revision,
            title=record.title,
            payload=record.payload,
            state=record.state,
            actor_id=str(user.id),
            actor_name=user.name,
            action=action,
            note=note,
            at=now_utc().isoformat(),
        ),
    ]


def _can_view_finance(db: Session, project: Project, link: ClientProjectLink | None, user_id: UUID) -> bool:
    if project.owner_id == user_id:
        return True
    grant = project_grant(db, link.id, user_id) if link else None
    return bool(grant and grant.can_finance)


FACT_RECORDS = {"interpreter_session", "delivery_log"}
FACT_FIELDS = {
    "lesson_id", "starts_at", "ends_at", "location", "platform", "actual_minutes",
    "break_minutes", "included_minutes", "extra_minutes", "overtime_cap_minutes", "over_cap_minutes",
}


def _can_read_record(kind: str, finance: bool, can_review: bool) -> bool:
    return finance or kind not in FINANCIAL or (can_review and kind in FACT_RECORDS)


def _mask_financial_fields(payload: dict[str, str]) -> dict[str, str]:
    return {
        key: value
        for key, value in payload.items()
        if not FINANCIAL_FIELD.search(re.sub(r"(?<=[a-z])(?=[A-Z])", "_", key))
    }


def output(record: ProfessionalRecord, *, finance: bool) -> dict[str, Any]:
    def visible_payload(payload: dict[str, str]) -> dict[str, str]:
        if finance:
            return payload
        if record.kind in FACT_RECORDS:
            return {key: value for key, value in payload.items() if key in FACT_FIELDS}
        return _mask_financial_fields(payload)

    return dict(
        id=record.id,
        kind=record.kind,
        title=record.title,
        payload=visible_payload(record.payload),
        revision=record.revision,
        state=record.state,
        history=record.history
        if finance
        else [
            {
                **entry,
                "payload": visible_payload(entry["payload"]),
                "note": "" if record.kind in FACT_RECORDS else entry["note"],
            }
            for entry in record.history
        ],
    )


@router.get("/{pid}/professional-records")
def listing(pid: UUID, db: Session = Depends(get_db), user: User = Depends(get_current_user)) -> dict:
    project, link, member = project_access(db, pid, user.id)
    finance = _can_view_finance(db, project, link, user.id)
    rows = db.scalars(
        select(ProfessionalRecord)
        .where(ProfessionalRecord.project_id == pid)
        .order_by(ProfessionalRecord.created_at, ProfessionalRecord.id)
    )
    can_review = bool(link and has_project_permission(db, link, user.id, "review"))
    visible_records: list[dict[str, Any]] = []
    for r in rows:
        if _can_read_record(r.kind, finance, can_review):
            visible_records.append(output(r, finance=finance))
    return dict(
        enabled_features=sorted(enabled_features(db, project)),
        default_features=sorted(default_features(project)),
        settings_revision=project.workflow_revision,
        can_configure=project.owner_id == user.id,
        job_type=project.job_type,
        specialty=project.specialty,
        can_write=project.owner_id == user.id or bool(member and member.role != "viewer"),
        can_finance=finance,
        owner=project.owner_id == user.id,
        can_approve=bool(link and link.approver_id == user.id and member and member.role != "viewer"),
        can_review=can_review,
        records=visible_records,
    )


@router.post("/{pid}/professional-records", status_code=201)
def create(
    pid: UUID, body: RecordIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)
) -> dict:
    project, link, _ = project_access(db, pid, user.id, write=True, finance=body.kind in FINANCIAL)
    validate(db, pid, body)
    require_feature(db, pid, body.kind)
    record = ProfessionalRecord(
        project_id=pid,
        kind=body.kind,
        title=body.title.strip(),
        payload=body.payload,
        created_by=user.id,
        revision=1,
        state="draft",
        history=[],
    )
    db.add(record)
    db.flush()
    snapshot(record, user, "create")
    finance = _can_view_finance(db, project, link, user.id)
    db.commit()
    return output(record, finance=finance)


def locked(db: Session, pid: UUID, rid: UUID, revision: int) -> ProfessionalRecord:
    row = db.scalar(
        select(ProfessionalRecord)
        .where(ProfessionalRecord.id == rid, ProfessionalRecord.project_id == pid)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if row is None:
        raise not_found("record")
    if row.revision != revision:
        raise AppError(409, "stale_record", "다른 변경이 있습니다. 새로고침 후 확인하세요.")
    return row


@router.put("/{pid}/professional-records/{rid}")
def update(
    pid: UUID,
    rid: UUID,
    body: RecordIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project, link, _ = lock_project_access(db, pid, user.id)
    existing = db.get(ProfessionalRecord, rid)
    if existing is None or existing.project_id != pid:
        raise not_found("record")
    project_access(db, pid, user.id, finance=existing.kind in FINANCIAL)
    require_feature(db, pid, existing.kind)
    row = locked(db, pid, rid, body.expected_revision)
    project_access(db, pid, user.id, finance=row.kind in FINANCIAL)
    if row.kind != body.kind:
        invalid("기록 종류는 변경할 수 없습니다.")
    if row.kind == "handover" and "obligation_id" not in body.payload and "obligation_id" in row.payload:
        body.payload["obligation_id"] = row.payload["obligation_id"]
    validate(db, pid, body)
    row.revision += 1
    row.title, row.payload, row.state = body.title.strip(), body.payload, "draft"
    _sync_record_billing(db, project, row)
    snapshot(row, user, "revise")
    finance = _can_view_finance(db, project, link, user.id)
    db.commit()
    return output(row, finance=finance)


@router.post("/{pid}/professional-records/{rid}/actions")
def action(
    pid: UUID,
    rid: UUID,
    body: RecordAction,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> dict:
    project, link, member = lock_project_access(db, pid, user.id)
    existing = db.get(ProfessionalRecord, rid)
    if existing is None or existing.project_id != pid:
        raise not_found("record")
    finance = _can_view_finance(db, project, link, user.id)
    can_review = bool(link and has_project_permission(db, link, user.id, "review"))
    if not _can_read_record(existing.kind, finance, can_review) or (
        existing.kind in FINANCIAL and not finance and body.action != "verify_fact"
    ):
        raise not_found("record")
    require_feature(db, pid, existing.kind)
    row = locked(db, pid, rid, body.expected_revision)
    if body.action == "submit":
        if row.state != "draft":
            raise AppError(409, "invalid_state", "초안만 확인 요청할 수 있습니다.")
        if row.kind == "handover" and row.payload.get("obligation_id", "").strip():
            obligation = _handover_obligation(db, pid, row.payload)
            row.payload = {**row.payload, "obligation_id": str(obligation.id)}
        row.state = "submitted"
    elif body.action == "received":
        if row.kind != "data_request" or row.state != "accepted" or project.owner_id != user.id:
            raise AppError(409, "invalid_state", "합의된 자료 요청을 담당 프리랜서가 수신 확인합니다.")
        row.state = "received"
    elif body.action == "verify_fact":
        if row.kind not in ("interpreter_session", "delivery_log", "advisory", "handover"):
            raise AppError(409, "invalid_state", "사실 확인은 수행·시간·인수인계 기록에서만 가능합니다.")
        if (
            row.state != "submitted"
            or link is None
            or not has_project_permission(db, link, user.id, "review")
        ):
            raise AppError(
                403,
                "review_permission_required",
                "검수·사실 확인 권한(review)이 있는 고객 담당자만 확인할 수 있습니다.",
            )
        if next((h["actor_id"] for h in reversed(row.history) if h["action"] == "submit"), None) == str(
            user.id
        ):
            raise AppError(403, "self_approval", "본인이 제출한 기록은 직접 확인할 수 없습니다.")
        row.state = "verified"
    else:
        if (
            row.state != "submitted"
            or link is None
            or link.approver_id != user.id
            or member is None
            or member.role == "viewer"
        ):
            raise AppError(403, "approval_required", "지정된 고객 승인자만 확인 요청을 처리할 수 있습니다.")
        if next((h["actor_id"] for h in reversed(row.history) if h["action"] == "submit"), None) == str(
            user.id
        ):
            raise AppError(
                403,
                "self_approval",
                "본인이 제출한 기록은 승인할 수 없습니다. 담당 프리랜서에게 제출을 요청하세요.",
            )
        row.state = "accepted" if body.action == "accept" else "rejected"
    if (
        row.state in ("verified", "accepted")
        and row.kind == "handover"
        and row.payload.get("obligation_id", "").strip()
    ):
        submitted = row.history[-1] if row.history else {}
        if (
            submitted.get("action") != "submit"
            or submitted.get("revision") != row.revision
            or submitted.get("payload", {}).get("obligation_id") != row.payload.get("obligation_id")
        ):
            invalid("확인을 요청한 인수인계 기록에 작업을 연결해 주세요.")
        obligation = _handover_obligation(db, pid, row.payload)
        obligation.status = "approved"
        obligation.decided_by = user.id
        obligation.decided_at = now_utc()
    row.revision += 1
    if row.state in ("verified", "accepted"):
        _sync_record_billing(db, project, row)
    snapshot(row, user, body.action, body.note)
    finance = _can_view_finance(db, project, link, user.id)
    db.commit()
    return output(row, finance=finance)
