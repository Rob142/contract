"""Stage 3: Event-driven HITL AI Assist with consent, budget, citations, and deterministic fallback.

Rules (docs 2nd & 3rd):
- AI ONLY generates editable drafts with explicit source citations.
- AI NEVER confirms money, permissions, approvals, or state transitions automatically.
- Per-project consent (`ai_external_enabled`) and call budget (`ai_call_budget`) are strictly enforced.
- When consent is OFF, budget is exhausted, or no LLM key is set, falls back cleanly to deterministic
  rule-based structured drafts so manual completion works 100% of the time.
- Drafts whose `source_scope_version_id` no longer matches active `ScopeVersion` are flagged `stale`
  and blocked from blind application.
"""

from __future__ import annotations

import io
import json
import logging
import re
import uuid
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

import pdfplumber
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.analysis.llm import (
    LlmOutputError,
    LlmProvider,
    LlmResult,
    LlmTransientError,
    LlmUnavailableError,
    Mode,
    get_provider,
    provider_status,
)
from app.core.clock import now_utc
from app.core.errors import conflict
from app.db.models import (
    AiDraft,
    Attachment,
    BillingEntitlement,
    ChangeProposal,
    ClientDelivery,
    ClientDeliveryVersion,
    ClientInquiry,
    ClientReviewEvent,
    Project,
    ProjectMessage,
    ProjectObligation,
    RevisionRequest,
    ScopeVersion,
    StoredFile,
    Task,
    User,
)
from app.services.deal_engine import (
    active_scope,
    allocated_by_entitlement,
    compute_entitlement_eligibility,
    compute_parallel_states,
    ensure_baseline_scope,
)
from app.services.invoices import to_won

logger = logging.getLogger(__name__)

OUT_OF_SCOPE_HINTS = ("추가", "신규", "연동", "간편결제", "소셜 로그인", "다국어", "관리자 페이지")

_RE_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_RE_PHONE = re.compile(r"(?<!\d)(?:01[016789]|02|0[3-6][1-5])[-.\s]?\d{3,4}[-.\s]?\d{4}(?!\d)")
_RE_RRN = re.compile(r"(?<!\d)\d{6}[-\s]?\d{7}(?!\d)")
_RE_BIZ_NO = re.compile(r"(?<!\d)\d{3}-\d{2}-\d{5}(?!\d)")
_RE_ACCOUNT = re.compile(
    r"(?<![\da-fA-F-])(?!\d{4}-\d{2}-\d{2}(?![\da-fA-F-]))"
    r"\d{3,4}-\d{2,6}-\d{2,6}(?:-\d{1,3})?(?![\da-fA-F-])"
)
_RE_LABELLED_ACCOUNT = re.compile(
    r"((?:계좌(?:번호)?|account(?: number)?)(?:[은는이가]|\s)*[:：]?\s*)\d[\d -]{6,22}\d(?![\da-fA-F-])",
    re.I,
)
_RE_UUID = re.compile(r"((?<![\da-f-])[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?![\da-f-]))", re.I)

PRIVATE_EVENT_KINDS = ("material_gap_check", "quote_draft", "meeting_notes_summary", "requirements_to_tasks")

_ALLOWED_CLASSES: dict[str, tuple[str, ...]] = {
    "feedback_scope_triage": ("in_scope_task", "out_of_scope_change"),
    "inquiry_questions": ("question",),
    "schedule_status_report": ("status_report",),
    "billing_readiness_explain": ("billing_note",),
    "material_gap_check": ("material_followup",),
    "quote_draft": ("quote_clause",),
    "meeting_notes_summary": ("action_task", "open_question", "scope_change_candidate"),
    "requirements_to_tasks": ("action_task", "open_question", "scope_change_candidate"),
}

_EVENT_SYSTEM_PROMPTS: dict[str, str] = {
    "feedback_scope_triage": (
        "당신은 프리랜서-클라이언트 계약·납품 관리 보조 AI입니다. "
        "주어진 합의 범위(ScopeVersion)와 고객 피드백/수정 요청을 비교해 각 항목을 "
        "'in_scope_task'(기존 합의 범위 내 수정·보완) 또는 "
        "'out_of_scope_change'(신규 기능·범위 외 추가 협의 후보)로 분류하세요. "
        "금액이나 납기를 임의로 확정하지 말고, 근거를 한국어로 간결하게 작성하세요."
    ),
    "inquiry_questions": (
        "당신은 프리랜서 착수 전 의뢰 검토 보조 AI입니다. "
        "주어진 의뢰 내용·합의 범위·사전 자료·수정 기준에서 누락되었거나 모호한 항목을 찾아 "
        "클라이언트에게 보낼 정중하고 구체적인 확인 질문 초안(classification='question')을 작성하세요."
    ),
    "schedule_status_report": (
        "당신은 프리랜서 프로젝트 진행 보고 작성 보조 AI입니다. "
        "주어진 완료/남은 의무, 사전 자료 상태, 검수 대기 현황을 바탕으로 "
        "클라이언트에게 전달할 명확하고 정중한 한국어 진행 보고 초안"
        "(classification='status_report')을 작성하세요. "
        "사실에 없는 완료나 합의를 지어내지 마세요."
    ),
    "billing_readiness_explain": (
        "당신은 프리랜서 정산·청구 요건 안내 보조 AI입니다. "
        "현재 청구가 차단된 항목과 차단 사유를 바탕으로, 프리랜서가 어떤 선행 단계를 완료해야 "
        "청구 가능 상태가 되는지 알기 쉽게 정리한 초안(classification='billing_note')을 작성하세요."
    ),
    "material_gap_check": (
        "자료 의무의 상태와 제출 메모, 첨부 메타데이터를 대조하세요. "
        "누락·미제출·보완 후보별로 정중한 고객 보완 요청 문장을 rationale에 작성하세요. "
        "파일명만으로 제출 완료나 충분 여부를 판정하지 마세요."
    ),
    "quote_draft": (
        "의뢰와 현재 범위를 바탕으로 포함·제외 범위, 사전 자료, 검수 조건의 내부 검토 초안을 작성하세요. "
        "날짜 또는 범위가 충돌하면 근거를 들어 경고하세요. 금액과 납기를 확정하지 마세요."
    ),
    "meeting_notes_summary": (
        "사용자가 제공한 회의 기록에서 실행 작업, 미결정 질문, 범위 변경 후보를 분리하세요. "
        "rationale에 해당 문장의 기한을 그대로 적고, 언급되지 않은 기한은 '미정'으로 표시하세요. "
        "범위 변경 후보를 고객 합의로 간주하지 마세요."
    ),
    "requirements_to_tasks": (
        "당신은 프리랜서 업무 매니저 AI입니다. 사용자가 올린 요구서·기획서·메시지에서 "
        "실제로 수행할 작업(action_task), 클라이언트에게 확인할 질문(open_question), "
        "추가 비용·일정 협의가 필요한 항목(scope_change_candidate)을 추출하세요. "
        "각 작업의 제목은 칸반 카드에 바로 넣기 좋게 30자 이내로 간결하게 쓰고, "
        "날짜나 마감일이 언급되어 있으면 deadline에 YYYY-MM-DD 형식으로 적으세요."
    ),
}


def mask_pii(text: str) -> str:
    """외부 LLM 전송 전 이메일·전화번호·식별번호·계좌번호를 마스킹한다."""
    # Keep source IDs intact even when their segments resemble phone or account numbers.
    parts = _RE_UUID.split(_RE_EMAIL.sub("[이메일]", text))
    parts[::2] = [_mask_numeric_pii(part) for part in parts[::2]]
    return "".join(parts)


def _mask_numeric_pii(text: str) -> str:
    masked = _RE_RRN.sub("[식별번호]", text)
    masked = _RE_BIZ_NO.sub("[사업자번호]", masked)
    masked = _RE_PHONE.sub("[연락처]", masked)
    masked = _RE_LABELLED_ACCOUNT.sub(r"\1[계좌번호]", masked)
    masked = _RE_ACCOUNT.sub("[계좌번호]", masked)
    return masked


def _source(kind: str, source_id: UUID | str, label: str, excerpt: str) -> dict[str, str]:
    return dict(
        source_type=kind,
        source_id=str(source_id),
        label=mask_pii(label)[:180],
        excerpt=mask_pii(excerpt)[:500],
    )


def _cited_item(title: str, classification: str, rationale: str, source: dict[str, str]) -> dict[str, Any]:
    return dict(
        id=str(uuid.uuid4()),
        title=mask_pii(title)[:180],
        classification=classification,
        rationale=mask_pii(rationale)[:2000],
        source_ref=source["label"],
        source_id=source["source_id"],
        selected=True,
    )


def _obligation_context(obligation: ProjectObligation) -> dict[str, Any]:
    return dict(
        source_id=str(obligation.id),
        kind=obligation.kind,
        title=mask_pii(obligation.title)[:180],
        status=obligation.status,
        due_date=obligation.due_date.isoformat() if obligation.due_date else None,
        acceptance_criteria=mask_pii(obligation.acceptance_criteria)[:500],
    )


def _material_gap_draft(
    db: Session,
    project: Project,
    obligations: list[ProjectObligation],
    citations: list[dict[str, Any]],
) -> tuple[str, list[dict[str, Any]], dict[str, Any] | None]:
    materials = [
        o
        for o in obligations
        if o.kind == "material" and o.status in ("requested", "pending", "submitted", "needs_more")
    ]
    if not materials:
        return "제출 또는 보완 여부를 확인할 자료가 없습니다.", [], None

    files = db.execute(
        select(StoredFile.original_name, Attachment.kind, StoredFile.size_bytes)
        .join(StoredFile, StoredFile.id == Attachment.file_id)
        .where(Attachment.project_id == project.id, StoredFile.deleted_at.is_(None))
        .order_by(Attachment.created_at.desc(), Attachment.id)
        .limit(50)
    )
    metadata = [dict(filename=mask_pii(name)[:255], kind=kind, size_bytes=size) for name, kind, size in files]
    filenames = [entry["filename"] for entry in metadata if entry["filename"]]
    requests = {
        "pending": ("미제출", "자료를 제출하거나 이미 제출하셨다면 파일명을 알려 주세요."),
        "submitted": ("제출 확인 필요", "제출한 파일과 요청 기준을 대조할 수 있도록 파일명을 알려 주세요."),
        "needs_more": ("보완 필요", "요청 기준에 맞춰 자료를 보완해 다시 보내 주세요."),
    }
    items = []
    context = []
    for material in materials:
        note = mask_pii(material.material_note)[:500]
        source = _source(
            "material_obligation", material.id, material.title, note or material.acceptance_criteria
        )
        citations.append(source)
        status, request = requests["pending" if material.status == "requested" else material.status]
        if material.status == "submitted":
            matching_file = next((name for name in filenames if name.casefold() in note.casefold()), None)
            if matching_file:
                request = f"제출 메모에 적힌 ‘{matching_file}’이 요청한 자료인지 확인해 주세요."
        date_note = f" (기록된 기한 {material.due_date.isoformat()})" if material.due_date else ""
        items.append(
            _cited_item(
                f"{status} · {material.title}",
                "material_followup",
                f"{material.title}{date_note}: {request}",
                source,
            )
        )
        context.append(dict(_obligation_context(material), submission_note=note))
    return (
        f"자료 제출·보완 확인 후보 {len(items)}건을 정리했습니다.",
        items,
        dict(material_obligations=context, attachment_metadata=metadata),
    )


def _quote_draft(
    db: Session,
    project: Project,
    scope: ScopeVersion | None,
    obligations: list[ProjectObligation],
    citations: list[dict[str, Any]],
) -> tuple[str, list[dict[str, Any]], dict[str, Any]]:
    inquiry = db.scalar(
        select(ClientInquiry)
        .where(ClientInquiry.project_id == project.id)
        .order_by(ClientInquiry.created_at.desc(), ClientInquiry.id)
        .limit(1)
    )
    inquiry_fields = (
        {
            key: mask_pii(str(inquiry.payload.get(key) or ""))[:3000]
            for key in ("title", "purpose", "scope", "deliverables", "due_date")
        }
        if inquiry
        else {}
    )
    project_source = _source("project", project.id, project.name, f"직군 {project.job_type}")
    citations.append(project_source)
    scope_source = citations[0] if scope else None
    inquiry_source = None
    if inquiry:
        inquiry_source = _source("inquiry", inquiry.id, "연결 의뢰서", inquiry_fields["scope"])
        citations.append(inquiry_source)

    scope_summary = scope.scope_summary if scope else ""
    exclusions = scope.exclusions if scope else ""
    scope_due = scope.due_date.isoformat() if scope and scope.due_date else None
    project_due = project.due_date.isoformat() if project.due_date else None
    inquiry_due = inquiry_fields.get("due_date") or None
    included = scope_summary or inquiry_fields.get("scope") or "포함할 작업과 산출물을 확인해 주세요."
    items = [
        _cited_item(
            "포함 범위 검토", "quote_clause", included, scope_source or inquiry_source or project_source
        ),
        _cited_item(
            "제외 범위 검토",
            "quote_clause",
            exclusions or "제외할 작업과 별도 협의 기준을 확인해 주세요.",
            scope_source or project_source,
        ),
    ]
    for kind, title in (("material", "사전 자료"), ("deliverable", "검수 기준")):
        matching = [o for o in obligations if o.kind == kind]
        if not matching:
            items.append(
                _cited_item(
                    f"{title} 검토", "quote_clause", f"{title}과 확인 절차를 정해 주세요.", project_source
                )
            )
        for obligation in matching:
            criteria = obligation.acceptance_criteria or "기준을 확인해 주세요."
            source = _source("project_obligation", obligation.id, obligation.title, criteria)
            citations.append(source)
            items.append(_cited_item(f"{title} · {obligation.title}", "quote_clause", criteria, source))
            deadline = scope.due_date if scope and scope.due_date else project.due_date
            if deadline and obligation.due_date and obligation.due_date > deadline:
                items.append(
                    _cited_item(
                        "날짜 충돌 검토",
                        "quote_clause",
                        f"{obligation.title} 기한({obligation.due_date})이 "
                        f"프로젝트 기준 마감({deadline}) 이후입니다.",
                        source,
                    )
                )
    date_records = {
        label: value
        for label, value in (("의뢰", inquiry_due), ("합의", scope_due), ("프로젝트", project_due))
        if value
    }
    if len(set(date_records.values())) > 1:
        dates = ", ".join(f"{label} {value}" for label, value in date_records.items())
        items.append(
            _cited_item(
                "날짜 충돌 검토",
                "quote_clause",
                f"기록된 마감일이 다릅니다. {dates}",
                inquiry_source if inquiry_due and inquiry_source else scope_source or project_source,
            )
        )
    requested = " ".join((inquiry_fields.get("scope", ""), inquiry_fields.get("deliverables", "")))
    for exclusion in re.split(r"[,;\n]+", exclusions):
        phrase = re.sub(r"\s*(제외|미포함)[.!]?\s*$", "", exclusion.strip(" -•"))
        if inquiry_source and len(phrase) >= 3 and phrase in requested:
            items.append(
                _cited_item(
                    "범위 충돌 검토",
                    "quote_clause",
                    f"의뢰에 현재 제외 범위인 ‘{phrase}’이 포함되어 있는지 확인하세요.",
                    inquiry_source,
                )
            )
    return (
        "견적 조건을 검토할 내부 초안입니다.",
        items,
        dict(
            project=dict(source_id=str(project.id), job_type=project.job_type, due_date=project_due),
            inquiry=dict(inquiry_fields, source_id=str(inquiry.id)) if inquiry else None,
            scope=dict(
                source_id=str(scope.id),
                summary=mask_pii(scope_summary)[:3000],
                exclusions=mask_pii(exclusions)[:1500],
                due_date=scope_due,
            )
            if scope
            else None,
            obligations=[_obligation_context(o) for o in obligations],
            rule_findings=[
                dict(source_id=item["source_id"], title=item["title"], rationale=item["rationale"])
                for item in items
            ],
        ),
    )


_MEETING_DATE = (
    r"(?:\d{4}[-./]\d{1,2}[-./]\d{1,2}|(?:\d{4}년\s*)?\d{1,2}월\s*\d{1,2}일|\d{1,2}/\d{1,2}|"
    r"오늘|내일|모레|이번 주|다음 주|[월화수목금토일]요일)"
)
_RE_MEETING_DEADLINE = re.compile(
    rf"(?:기한|마감)(?:일)?\s*[:：]?\s*({_MEETING_DATE})|({_MEETING_DATE})\s*(?:까지|마감|납품|전달)"
)
_RE_ANY_DATE = re.compile(
    r"(?P<ymd>\d{4}[-./]\d{1,2}[-./]\d{1,2})|"
    r"(?:(?P<ky>\d{4})년\s*)?(?P<km>\d{1,2})월\s*(?P<kd>\d{1,2})일|"
    r"(?<!\d)(?P<sm>\d{1,2})/(?P<sd>\d{1,2})(?!\d)"
)
_RE_BULLET = re.compile(r"^\s*(?:[-*•·▪︎▸►]|(?:\d{1,2}[.)]|[①-⑳]))\s*")


def _meeting_deadline(excerpt: str) -> str:
    match = _RE_MEETING_DEADLINE.search(excerpt)
    return (match[1] or match[2]) if match else "미정"


def _parse_deadline_date(raw: str | None, ref_date: date | None = None) -> date | None:
    if not raw:
        return None
    text = raw.strip()
    if not text or text == "미정":
        return None
    today = ref_date or now_utc().date()
    try:
        return date.fromisoformat(text)
    except ValueError:
        pass
    m = _RE_ANY_DATE.search(text)
    if m:
        try:
            if m.group("ymd"):
                parts = re.split(r"[-./]", m.group("ymd"))
                return date(int(parts[0]), int(parts[1]), int(parts[2]))
            month = int(m.group("km") or m.group("sm"))
            day = int(m.group("kd") or m.group("sd"))
            year = int(m.group("ky")) if m.group("ky") else today.year
            candidate = date(year, month, day)
            if not m.group("ky") and (today - candidate).days > 180:
                candidate = date(year + 1, month, day)
            return candidate
        except ValueError:
            return None
    if "오늘" in text:
        return today
    if "내일" in text:
        return today + timedelta(days=1)
    if "모레" in text:
        return today + timedelta(days=2)
    if "다음 주" in text:
        return today + timedelta(days=7)
    if "이번 주" in text:
        days_to_fri = (4 - today.weekday()) % 7
        return today + timedelta(days=days_to_fri)
    return None


def extract_brief_text(filename: str, content: bytes) -> str:
    """요구서·기획서 파일(PDF/DOCX/TXT/MD)에서 텍스트를 추출한다."""
    lower = (filename or "").lower()
    if lower.endswith(".pdf"):
        chunks: list[str] = []
        with pdfplumber.open(io.BytesIO(content)) as pdf:
            for page in pdf.pages[:30]:
                page_text = (page.extract_text() or "").strip()
                if page_text:
                    chunks.append(page_text)
        return "\n".join(chunks).strip()
    if lower.endswith(".docx"):
        chunks = []
        with zipfile.ZipFile(io.BytesIO(content)) as zf:
            info = zf.getinfo("word/document.xml")
            if info.file_size > 5 * 1024 * 1024:
                raise ValueError("문서 본문이 너무 큽니다.")
            xml_bytes = zf.read(info)
        if b"<!DOCTYPE" in xml_bytes or b"<!ENTITY" in xml_bytes:
            raise ValueError("허용되지 않은 문서 형식입니다.")
        tree = ET.fromstring(xml_bytes)  # noqa: S314 - external entities blocked above
        ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
        body = tree.find("w:body", ns)
        if body is not None:
            for child in body:
                tag = child.tag.split("}")[-1]
                if tag == "p":
                    line = "".join(t.text or "" for t in child.findall(".//w:t", ns)).strip()
                    if line:
                        chunks.append(line)
                elif tag == "tbl":
                    for row in child.findall(".//w:tr", ns):
                        cells = [
                            "".join(t.text or "" for t in c.findall(".//w:t", ns)).strip()
                            for c in row.findall(".//w:tc", ns)
                        ]
                        row_text = " · ".join(c for c in cells if c)
                        if row_text:
                            chunks.append(row_text)
        return "\n".join(chunks).strip()
    if lower.endswith((".txt", ".md", ".csv")):
        for enc in ("utf-8", "cp949", "euc-kr"):
            try:
                return content.decode(enc).strip()
            except UnicodeDecodeError:
                continue
        return content.decode("utf-8", errors="ignore").strip()
    raise ValueError("지원하지 않는 파일 형식입니다. PDF, DOCX, TXT, MD 파일만 올릴 수 있어요.")


_RE_LEGAL_BOILERPLATE = re.compile(
    r"(^제\s*\d+\s*조\b|"
    r"용역\s*계약서$|^계약서$|^프로젝트명\s*:|"
    r"이하\s*[\"'\u2018\u201c]?(갑|을)[\"'\u2019\u201d]?|"
    r"신의성실의\s*원칙|체결한다\.?$|목적으로\s*한다\.?$|"
    r"권리와\s*의무를\s*규정|본\s*계약은|효력을\s*발생|"
    r"별첨\s*\d+의\s*\[.*\]에\s*따른다\.?$)"
)

_ACTION_HINTS = (
    "개발",
    "디자인",
    "시안",
    "와이어프레임",
    "납품",
    "전달",
    "구축",
    "수정",
    "테스트",
    "검수",
    "기획",
    "작업",
    "제출",
    "회의",
    "미팅",
    "마감",
    "완성",
    "배포",
    "구현",
    "작성",
    "확정",
    "제작",
    "발행",
    "정산",
    "촬영",
    "편집",
    "번역",
    "강의",
    "보고",
    "연동",
    "설계",
    "반영",
    "공유",
    "확인",
)

_MAX_RULE_BRIEF_ITEMS = 10


def _clean_task_title(passage: str) -> str:
    cleaned = _RE_BULLET.sub("", passage).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned[:100]


def _is_brief_boilerplate(passage: str) -> bool:
    if len(passage) < 4 or set(passage) <= {"-", "=", "_", "*", "·"}:
        return True
    if _RE_LEGAL_BOILERPLATE.search(passage):
        return True
    # 마침표로 끝나는 6자 미만 단편("체결한다." 등) 제외
    if len(passage) < 6 and not any(ch.isdigit() for ch in passage):
        return True
    return False


def _brief_signal_score(passage: str, parsed_date: date | None, classification: str) -> int:
    score = 0
    if parsed_date is not None:
        score += 3
    if _RE_BULLET.match(passage):
        score += 2
    if classification != "action_task":
        score += 2
    if any(hint in passage for hint in _ACTION_HINTS):
        score += 2
    return score


def _requirements_draft(
    source_text: str | None, scope: ScopeVersion | None, citations: list[dict[str, Any]]
) -> tuple[str, list[dict[str, Any]], dict[str, Any] | None]:
    text = mask_pii(source_text or "").strip()
    if not text:
        return "분석할 요구서나 업무 요청 내용을 올려 주세요.", [], None
    scored_candidates: list[tuple[int, int, dict[str, Any]]] = []
    passages = []
    seen_titles: set[str] = set()
    today = now_utc().date()
    for number, line in enumerate(text.splitlines(), start=1):
        passage = line.strip()
        if len(passage) < 3 or set(passage) <= {"-", "=", "_", "*", "·"}:
            continue
        source = _source("requirements_brief", f"brief:{number}", f"요구서 {number}행", passage)
        passages.append(dict(source_id=source["source_id"], text=passage))
        citations.append(source)
        if _is_brief_boilerplate(passage):
            continue
        if "?" in passage or "？" in passage or any(h in passage for h in ("미결정", "확인 필요", "질문:")):
            classification = "open_question"
        elif any(h in passage for h in OUT_OF_SCOPE_HINTS + ("범위 변경", "별도 견적")):
            classification = "scope_change_candidate"
        else:
            classification = "action_task"
        title = _clean_task_title(passage) or passage[:80]
        norm_key = title.lower()
        if norm_key in seen_titles:
            continue
        seen_titles.add(norm_key)
        parsed_date = _parse_deadline_date(passage, ref_date=today)
        score = _brief_signal_score(passage, parsed_date, classification)
        # 제목과 완전히 같은 원문은 rationale을 비워 중복 출력 방지
        rationale = "" if title == passage else passage
        item = _cited_item(title, classification, rationale, source)
        if classification == "action_task":
            item["deadline"] = parsed_date.isoformat() if parsed_date else ""
        scored_candidates.append((score, number, item))

    # 실행 신호(날짜·불릿·작업 동사)가 있는 항목만 우선 선별하고, 없으면 전체에서 상위 10건 유지
    high_signal = [c for c in scored_candidates if c[0] >= 2]
    chosen_pool = high_signal if high_signal else scored_candidates
    # 높은 점수 우선 상위 _MAX_RULE_BRIEF_ITEMS건 선택 후 원문 순서대로 정렬
    top_selected = sorted(chosen_pool, key=lambda c: (-c[0], c[1]))[:_MAX_RULE_BRIEF_ITEMS]
    items = [c[2] for c in sorted(top_selected, key=lambda c: c[1])]

    dated_count = sum(1 for it in items if it.get("deadline"))
    summary = (
        f"요구서에서 작업·일정 후보 {len(items)}건(마감일 {dated_count}건)을 추렸어요. "
        "확인 후 보드와 달력에 등록하세요."
        if items
        else "요구서에서 등록할 작업 항목을 찾지 못했어요."
    )
    return (
        summary,
        items,
        dict(
            requirements_brief=passages,
            today=today.isoformat(),
            scope_summary=mask_pii(scope.scope_summary)[:3000] if scope else "",
        ),
    )


def _meeting_draft(
    source_text: str | None, scope: ScopeVersion | None, citations: list[dict[str, Any]]
) -> tuple[str, list[dict[str, Any]], dict[str, Any] | None]:
    text = mask_pii(source_text or "").strip()
    if not text:
        return "정리할 회의록이나 전사문을 붙여 넣어 주세요.", [], None
    items: list[dict[str, Any]] = []
    passages = []
    for number, line in enumerate(text.splitlines(), start=1):
        passage = line.strip()
        if not passage:
            continue
        source = _source("meeting_notes", f"meeting_notes:{number}", f"회의 기록 {number}행", passage)
        passages.append(dict(source_id=source["source_id"], text=passage))
        citations.append(source)
        if len(items) >= 20:
            continue
        if "?" in passage or "？" in passage or any(h in passage for h in ("미결정", "질문:")):
            classification = "open_question"
        elif any(h in passage for h in OUT_OF_SCOPE_HINTS + ("범위 변경",)):
            classification = "scope_change_candidate"
        else:
            classification = "action_task"
        item = _cited_item(passage, classification, passage, source)
        if classification == "action_task":
            item["deadline"] = _meeting_deadline(source["excerpt"])
        items.append(item)
    return (
        "회의 기록에서 실행·질문·범위 변경 후보를 정리했습니다.",
        items,
        dict(meeting_notes=passages, scope_summary=mask_pii(scope.scope_summary)[:3000] if scope else ""),
    )


def _draft_json_schema(allowed_classes: tuple[str, ...], citation_key: str) -> dict[str, Any]:
    return {
        "type": "object",
        "properties": {
            "summary": {"type": "string"},
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "title": {"type": "string"},
                        "classification": {"type": "string", "enum": list(allowed_classes)},
                        "rationale": {"type": "string"},
                        "deadline": {"type": "string"},
                        citation_key: {"type": "string"},
                    },
                    "required": ["title", "classification", "rationale", citation_key],
                },
            },
        },
        "required": ["summary", "items"],
    }


def _resolve_ai_provider(user: User) -> LlmProvider | None:
    """사용자/서버 설정에서 실제 호출 가능한 LLM 공급자를 찾는다(fake 제외)."""
    status = provider_status(user)
    modes: tuple[Mode, ...] = ("local",) if user.default_llm_mode == "local" else ("commercial", "local")
    try:
        for mode in modes:
            if status[mode]["available"] and status[mode]["provider"] != "fake":
                return get_provider(mode, user)
    except LlmUnavailableError:
        return None
    return None


# USD per million tokens, using a fixed planning rate of 1,500 KRW/USD.
_GPT_4O_MINI_RATES = (Decimal("0.15"), Decimal("0.60"))
_DEFAULT_RATES = (Decimal("15"), Decimal("75"))


def estimate_cost_krw(
    model_id: str | None, mode: str, input_tokens: int | None, output_tokens: int | None
) -> Decimal | None:
    if mode in ("rule_fallback", "local"):
        return Decimal("0")
    if input_tokens is None and output_tokens is None:
        return None
    model = (model_id or "").lower().rsplit("/", 1)[-1]
    is_mini = model == "gpt-4o-mini" or bool(re.fullmatch(r"gpt-4o-mini-\d{4}-\d{2}-\d{2}", model))
    input_rate, output_rate = _GPT_4O_MINI_RATES if is_mini else _DEFAULT_RATES
    total_usd = (input_rate * (input_tokens or 0) + output_rate * (output_tokens or 0)) / 1_000_000
    return to_won(total_usd * Decimal("1500"))


@dataclass
class DraftCompletion:
    usage: LlmResult
    provider_mode: str
    summary: str = ""
    items: list[dict[str, Any]] | None = None


def _try_llm_draft(
    project: Project,
    user: User,
    event_kind: str,
    context_payload: dict[str, Any],
    citations: list[dict[str, Any]],
) -> DraftCompletion | None:
    """외부 AI 동의·예산·공급자가 모두 충족될 때만 실제 LLM을 호출하고 결과를 검증한다."""
    if not (project.ai_external_enabled and project.ai_calls_used < project.ai_call_budget):
        return None
    provider = _resolve_ai_provider(user)
    if provider is None:
        return None

    allowed = _ALLOWED_CLASSES.get(event_kind, ("billing_note",))
    system = _EVENT_SYSTEM_PROMPTS.get(event_kind, _EVENT_SYSTEM_PROMPTS["billing_readiness_explain"])
    user_prompt = mask_pii(json.dumps(context_payload, ensure_ascii=False, indent=2))
    requires_citation = event_kind in PRIVATE_EVENT_KINDS
    citation_instruction = ""
    if requires_citation:
        citation_instruction = " 각 항목에는 근거 자료에 제공된 source_id를 그대로 지정하세요."
    schema = _draft_json_schema(allowed, "source_id" if requires_citation else "source_ref")

    try:
        res = provider.generate_json(
            system=system,
            user=f"아래 프로젝트 기록만 근거로 한국어 초안을 JSON으로 작성하세요."
            f"{citation_instruction}\n\n{user_prompt}",
            schema=schema,
            max_output_tokens=1600,
        )
    except (LlmUnavailableError, LlmTransientError, LlmOutputError) as exc:
        logger.warning(
            "ai_assist llm fallback: event=%s project=%s error=%s",
            event_kind,
            project.id,
            type(exc).__name__,
        )
        return None
    except Exception as exc:  # pragma: no cover - defensive fallback for provider SDK errors
        logger.warning(
            "ai_assist unexpected llm fallback: event=%s project=%s error=%s",
            event_kind,
            project.id,
            type(exc).__name__,
        )
        return None

    project.ai_calls_used += 1
    completion = DraftCompletion(res, getattr(provider, "mode", "commercial"))
    raw_summary = str(res.data.get("summary") or "").strip()
    raw_items = res.data.get("items")
    if not raw_summary or not isinstance(raw_items, list):
        return completion

    sources = {source["source_id"]: source for source in citations}
    source_type = {
        "material_gap_check": "material_obligation",
        "meeting_notes_summary": "meeting_notes",
        "requirements_to_tasks": "requirements_brief",
    }.get(event_kind)
    sanitized_items: list[dict[str, Any]] = []
    for entry in raw_items[:20]:
        if not isinstance(entry, dict):
            continue
        title = str(entry.get("title") or "").strip()
        rationale = str(entry.get("rationale") or "").strip()
        cls = str(entry.get("classification") or "").strip()
        source_ref = str(entry.get("source_ref") or "").strip()[:120]
        raw_deadline = str(entry.get("deadline") or "").strip()
        if not title or cls not in allowed:
            continue
        if requires_citation:
            source_id = str(entry.get("source_id") or source_ref).strip()
            source = sources.get(source_id)
            if source is None or (source_type is not None and source["source_type"] != source_type):
                continue
            item = _cited_item(title, cls, rationale or title, source)
            if cls == "action_task":
                if event_kind == "requirements_to_tasks":
                    parsed = _parse_deadline_date(raw_deadline) or _parse_deadline_date(source["excerpt"])
                    item["deadline"] = parsed.isoformat() if parsed else ""
                else:
                    item["deadline"] = _meeting_deadline(source["excerpt"])
                    item["rationale"] = source["excerpt"]
            sanitized_items.append(item)
        else:
            sanitized_items.append(
                dict(
                    id=str(uuid.uuid4()),
                    title=title[:180],
                    classification=cls,
                    rationale=rationale[:2000] or title[:180],
                    source_ref=source_ref or project.name[:80],
                    selected=True,
                )
            )

    if not sanitized_items:
        return completion

    logger.info(
        "ai_assist llm draft generated: event=%s project=%s model=%s in_tokens=%s out_tokens=%s",
        event_kind,
        project.id,
        res.model_id,
        res.input_tokens,
        res.output_tokens,
    )
    completion.summary = (mask_pii(raw_summary) if requires_citation else raw_summary)[:2000]
    completion.items = sanitized_items
    return completion


def draft_is_stale(db: Session, project_id: UUID, draft: AiDraft) -> bool:
    if draft.status in ("applied", "dismissed"):
        return False
    cur = active_scope(db, project_id)
    if (
        (draft.source_scope_version_id is not None or draft.event_kind in PRIVATE_EVENT_KINDS)
        and cur is not None
        and cur.id != draft.source_scope_version_id
    ):
        return True
    return False


def draft_out(db: Session, draft: AiDraft) -> dict[str, Any]:
    stale = draft_is_stale(db, draft.project_id, draft)
    effective_status = "stale" if stale else draft.status
    return dict(
        id=draft.id,
        project_id=draft.project_id,
        event_kind=draft.event_kind,
        source_scope_version_id=draft.source_scope_version_id,
        source_delivery_version_id=draft.source_delivery_version_id,
        status=effective_status,
        mode=draft.mode,
        model_id=draft.model_id,
        input_tokens=draft.input_tokens,
        output_tokens=draft.output_tokens,
        estimated_cost_krw=str(draft.estimated_cost_krw) if draft.estimated_cost_krw is not None else None,
        summary=draft.summary,
        items=draft.items,
        citations=draft.citations,
        created_by=draft.created_by,
        applied_by=draft.applied_by,
        applied_at=draft.applied_at,
        created_at=draft.created_at,
    )


def generate_event_draft(
    db: Session,
    project: Project,
    user: User,
    event_kind: str,
    *,
    source_text: str | None = None,
) -> AiDraft:
    """Create a permission-scoped, source-cited HITL draft for a specific workflow event."""
    sv = active_scope(db, project.id)
    obligations = list(
        db.scalars(
            select(ProjectObligation)
            .where(ProjectObligation.project_id == project.id)
            .order_by(ProjectObligation.seq)
        )
    )
    proposals = list(db.scalars(select(ChangeProposal).where(ChangeProposal.project_id == project.id)))
    entitlements = list(
        db.scalars(
            select(BillingEntitlement)
            .where(BillingEntitlement.project_id == project.id)
            .order_by(BillingEntitlement.seq)
        )
    )

    # Deterministic rule-based baseline + citations (always computed as safe fallback & citation anchor)
    mode = "rule_fallback"
    items: list[dict[str, Any]] = []
    citations: list[dict[str, Any]] = []
    latest_dv_id: UUID | None = None
    llm_context: dict[str, Any] | None = None

    if sv is not None:
        citations.append(
            _source(
                "scope_version",
                sv.id,
                f"합의 범위 v{sv.seq} ({sv.source_kind})",
                sv.scope_summary or project.name,
            )
        )

    if event_kind == "material_gap_check":
        summary, items, llm_context = _material_gap_draft(db, project, obligations, citations)
    elif event_kind == "quote_draft":
        summary, items, llm_context = _quote_draft(db, project, sv, obligations, citations)
    elif event_kind == "meeting_notes_summary":
        summary, items, llm_context = _meeting_draft(source_text, sv, citations)
    elif event_kind == "requirements_to_tasks":
        summary, items, llm_context = _requirements_draft(source_text, sv, citations)
    elif event_kind == "feedback_scope_triage":
        # A-05 / A-06: Gather latest delivery comments & revision requests, classify vs ScopeVersion
        deliveries = list(db.scalars(select(ClientDelivery).where(ClientDelivery.project_id == project.id)))
        review_texts: list[tuple[str, str, str]] = []
        seen_bodies: set[str] = set()
        for d in deliveries:
            lv = db.scalar(
                select(ClientDeliveryVersion)
                .where(ClientDeliveryVersion.delivery_id == d.id)
                .order_by(ClientDeliveryVersion.seq.desc())
                .limit(1)
            )
            if lv is None:
                continue
            latest_dv_id = lv.id
            for ev in db.scalars(
                select(ClientReviewEvent)
                .where(
                    ClientReviewEvent.version_id == lv.id,
                    ClientReviewEvent.kind.in_(("comment", "changes")),
                )
                .order_by(ClientReviewEvent.created_at)
            ):
                txt = ev.body.strip()
                if txt and txt not in seen_bodies:
                    seen_bodies.add(txt)
                    review_texts.append((str(ev.id), f"{d.title} v{lv.seq}", txt))
        for rr in db.scalars(
            select(RevisionRequest)
            .where(RevisionRequest.project_id == project.id)
            .order_by(RevisionRequest.created_at.desc())
            .limit(5)
        ):
            txt = rr.body.strip()
            if txt and txt not in seen_bodies:
                seen_bodies.add(txt)
                review_texts.append((str(rr.id), f"수정 요청 #{rr.seq}", txt))

        scope_text = (sv.scope_summary if sv else "") + " " + (sv.exclusions if sv else "")
        for src_id, src_label, body in review_texts:
            is_oos = any(hint in body for hint in OUT_OF_SCOPE_HINTS) and body not in scope_text
            cls = "out_of_scope_change" if is_oos else "in_scope_task"
            citations.append(
                dict(source_type="feedback", source_id=src_id, label=src_label, excerpt=body[:160])
            )
            items.append(
                dict(
                    id=str(uuid.uuid4()),
                    title=body[:80],
                    classification=cls,
                    rationale=(
                        "합의 범위 원문과 비교 시 신규 기능/추가 범위 후보입니다. "
                        "가격·납기는 사람이 확정 후 고객 합의를 받아야 합니다."
                        if is_oos
                        else "기존 합의 범위 내 수정/보완 후보입니다."
                    ),
                    source_ref=src_label,
                    selected=True,
                )
            )
        summary = (
            f"피드백 {len(items)}건을 분류했습니다 "
            f"(범위 내 작업 {sum(1 for x in items if x['classification'] == 'in_scope_task')}건 · "
            f"추가 협의 후보 {sum(1 for x in items if x['classification'] == 'out_of_scope_change')}건)."
            if items
            else "현재 분류할 피드백이나 수정 요청이 없습니다."
        )
        if review_texts:
            llm_context = dict(
                project_name=project.name,
                scope_summary=sv.scope_summary if sv else "",
                scope_exclusions=sv.exclusions if sv else "",
                feedback_items=[dict(source_ref=lbl, body=body[:500]) for _, lbl, body in review_texts[:15]],
            )

    elif event_kind == "inquiry_questions":
        # A-01: Identify missing scope/material/acceptance details and generate clarification questions
        inq = db.scalar(select(ClientInquiry).where(ClientInquiry.project_id == project.id))
        if inq is not None:
            citations.append(
                dict(
                    source_type="inquiry",
                    source_id=str(inq.id),
                    label=f"의뢰서: {inq.payload.get('title', '')}",
                    excerpt=str(inq.payload.get("scope", ""))[:160],
                )
            )
        missing_checks = [
            (
                not any(o.kind == "material" for o in obligations),
                "사전 자료 목록 및 제공 기한 확인",
                "착수에 필요한 브랜드 자산·계정·문서의 제공 기한을 명확히 해 주세요.",
            ),
            (
                sv is None or not sv.exclusions.strip(),
                "제외 범위 및 추가 비용 기준 확인",
                "포함되지 않는 작업(외부 심사·추가 페이지 등)과 추가 단가 기준을 확인해 주세요.",
            ),
            (
                project.included_revisions is None,
                "포함 수정 횟수 및 1회 수정 기준 확인",
                "수정 라운드 포함 횟수와 묶음 제출 기준을 합의해 주세요.",
            ),
        ]
        for is_missing, q_title, q_body in missing_checks:
            if is_missing:
                items.append(
                    dict(
                        id=str(uuid.uuid4()),
                        title=q_title,
                        classification="question",
                        rationale=q_body,
                        source_ref=f"프로젝트 {project.name}",
                        selected=True,
                    )
                )
        summary = (
            f"착수·견적 전 확인이 필요한 누락 항목 {len(items)}건을 찾았습니다."
            if items
            else "핵심 범위·자료·수정 기준이 모두 기록되어 있습니다."
        )
        if items or inq is not None:
            llm_context = dict(
                project_name=project.name,
                inquiry_title=inq.payload.get("title", "") if inq else "",
                inquiry_scope=str(inq.payload.get("scope", ""))[:1000] if inq else "",
                scope_summary=sv.scope_summary if sv else "",
                scope_exclusions=sv.exclusions if sv else "",
                included_revisions=project.included_revisions,
                has_material_obligation=any(o.kind == "material" for o in obligations),
                rule_detected_gaps=[x["title"] for x in items],
            )

    elif event_kind == "schedule_status_report":
        # A-04 / A-07: Draft a client-facing progress & blocker report from verified records
        ent_ids = [e.id for e in entitlements]
        ent_rows = [
            compute_entitlement_eligibility(
                db,
                project,
                e,
                ent_issued=allocated_by_entitlement(db, ent_ids, ("issued",)),
                ent_drafted=allocated_by_entitlement(db, ent_ids, ("draft",)),
            )
            for e in entitlements
        ]
        states = compute_parallel_states(db, project, obligations, ent_rows, proposals)
        done_obs = [o.title for o in obligations if o.status in ("approved", "sufficient", "verified")]
        open_obs = [o.title for o in obligations if o.status not in ("approved", "sufficient", "verified")]
        report_lines = [
            f"[{project.name} 진행 현황 요약]",
            f"- 완료/확인된 의무: {', '.join(done_obs) if done_obs else '진행 중'}",
            f"- 남은 의무: {', '.join(open_obs) if open_obs else '없음'}",
        ]
        if states["derived_flags"]["materials_missing"]:
            report_lines.append("- 요청 사항: 착수/진행을 위해 사전 자료 제출 또는 보완 확인이 필요합니다.")
        if states["derived_flags"]["awaiting_review"]:
            report_lines.append("- 고객 확인 대기: 제출된 납품 버전 검수를 부탁드립니다.")
        items.append(
            dict(
                id=str(uuid.uuid4()),
                title="클라이언트 진행 상황 보고 초안",
                classification="status_report",
                rationale="\n".join(report_lines),
                source_ref=f"lifecycle={states['lifecycle']}",
                selected=True,
            )
        )
        summary = "프로젝트 의무·검수·자료 상태를 기반으로 진행 보고 초안을 작성했습니다."
        llm_context = dict(
            project_name=project.name,
            lifecycle=states["lifecycle"],
            completed_obligations=done_obs,
            remaining_obligations=open_obs,
            materials_missing=bool(states["derived_flags"]["materials_missing"]),
            awaiting_review=bool(states["derived_flags"]["awaiting_review"]),
            receivable_outstanding=bool(states["derived_flags"]["receivable_outstanding"]),
        )

    else:
        # A-08: Explain billing eligibility & blocked reasons cleanly
        ent_ids = [e.id for e in entitlements]
        issued_map = allocated_by_entitlement(db, ent_ids, ("issued",))
        drafted_map = allocated_by_entitlement(db, ent_ids, ("draft",))
        for e in entitlements:
            res = compute_entitlement_eligibility(
                db, project, e, ent_issued=issued_map, ent_drafted=drafted_map
            )
            if res["eligibility_status"] == "blocked":
                msg = res["block_reasons"][0]["message"] if res["block_reasons"] else "요건 미충족"
                citations.append(
                    dict(
                        source_type="billing_entitlement",
                        source_id=str(e.id),
                        label=e.label,
                        excerpt=msg,
                    )
                )
                items.append(
                    dict(
                        id=str(uuid.uuid4()),
                        title=f"차단됨 · {e.label} ({int(res['remaining_amount']):,}원)",
                        classification="billing_note",
                        rationale=msg,
                        source_ref=f"ent#{e.seq}",
                        selected=True,
                    )
                )
        summary = (
            f"현재 청구가 막힌 항목 {len(items)}건의 근거와 필요한 후속 행동을 정리했습니다."
            if items
            else "차단된 청구 항목이 없습니다."
        )
        if items:
            llm_context = dict(
                project_name=project.name,
                blocked_entitlements=[
                    dict(source_ref=x["source_ref"], title=x["title"], reason=x["rationale"]) for x in items
                ],
            )

    completion = None
    if llm_context is not None:
        if event_kind in ("material_gap_check", "quote_draft"):
            llm_context["sources"] = citations
        completion = _try_llm_draft(project, user, event_kind, llm_context, citations)
        if completion is not None and completion.items:
            summary, items = completion.summary, completion.items
            mode = "llm"

    usage = completion.usage if completion else None
    model_id = usage.model_id if usage else None
    input_tokens = usage.input_tokens if usage else None
    output_tokens = usage.output_tokens if usage else None
    cost_mode = completion.provider_mode if completion else mode
    draft = AiDraft(
        project_id=project.id,
        event_kind=event_kind,
        source_scope_version_id=sv.id if sv else None,
        source_delivery_version_id=latest_dv_id,
        status="suggested",
        mode=mode,
        model_id=model_id,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        estimated_cost_krw=estimate_cost_krw(model_id, cost_mode, input_tokens, output_tokens),
        summary=summary,
        items=items,
        citations=citations,
        created_by=user.id,
    )
    db.add(draft)
    db.flush()
    return draft


def apply_ai_draft(
    db: Session,
    project: Project,
    draft: AiDraft,
    user: User,
    selected_item_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Explicit HITL apply: creates ONLY user-selected tasks, proposed changes, or messages."""
    if draft.status in ("applied", "dismissed"):
        raise conflict("ai_draft_closed", "이미 반영되거나 닫힌 초안입니다.")
    if draft_is_stale(db, project.id, draft):
        draft.status = "stale"
        db.flush()
        raise conflict(
            "ai_draft_stale",
            "초안 생성 이후 합의 범위 버전이 변경되었습니다. 최신 기준으로 초안을 다시 생성해 주세요.",
        )

    selected_set = set(selected_item_ids) if selected_item_ids is not None else None
    chosen = [
        item
        for item in (draft.items or [])
        if (selected_set is None and item.get("selected", True))
        or (selected_set is not None and item.get("id") in selected_set)
    ]
    created_tasks: list[str] = []
    created_proposals: list[str] = []
    posted_messages: list[str] = []

    sv = ensure_baseline_scope(db, project, user.id) if draft.event_kind not in PRIVATE_EVENT_KINDS else None
    for item in chosen:
        cls = item.get("classification")
        if not isinstance(cls, str) or cls not in _ALLOWED_CLASSES.get(draft.event_kind, ()):
            continue
        raw_title = str(item.get("title", "")).strip()
        title = raw_title[:180] or "AI 초안 항목"
        rationale = str(item.get("rationale", "")).strip()
        if cls in ("in_scope_task", "quote_clause", "action_task", "scope_change_candidate"):
            if cls == "scope_change_candidate":
                title = f"[변경 검토] {title}"[:180]
            due_date = _parse_deadline_date(str(item.get("deadline") or ""))
            action_label = "요구서 작업" if draft.event_kind == "requirements_to_tasks" else "회의 후속 작업"
            t = Task(
                project_id=project.id,
                title=title,
                label={
                    "in_scope_task": "수정 반영",
                    "quote_clause": "견적 검토",
                    "action_task": action_label,
                    "scope_change_candidate": "변경 검토",
                }[cls],
                memo=(rationale or None) if cls != "in_scope_task" else None,
                client_visible=(cls == "in_scope_task"),
                due_date=due_date,
                source="manual",
                source_note=f"AI 초안 채택 ({item.get('source_ref', '')})"[:200],
            )
            db.add(t)
            db.flush()
            created_tasks.append(str(t.id))
        elif cls == "out_of_scope_change" and sv is not None:
            # NEVER auto-accepted: created as 'proposed' with amount_delta=0 for human pricing & consent
            from sqlalchemy import func

            next_seq = (
                int(
                    db.scalar(
                        select(func.max(ChangeProposal.seq)).where(ChangeProposal.project_id == project.id)
                    )
                    or 0
                )
                + 1
            )
            cp = ChangeProposal(
                project_id=project.id,
                seq=next_seq,
                base_scope_version_id=sv.id,
                title=title,
                reason=rationale[:1800],
                before_scope=sv.scope_summary,
                after_scope=f"{sv.scope_summary}\n+ {title}".strip(),
                amount_delta=Decimal(0),
                due_date_delta_days=0,
                source_kind="delivery_review",
                source_id=draft.id,
                status="proposed",
                proposed_by=user.id,
            )
            db.add(cp)
            db.flush()
            created_proposals.append(str(cp.id))
        elif cls in ("status_report", "question", "material_followup", "open_question"):
            body = rationale or title
            if cls == "open_question":
                body = mask_pii(rationale or raw_title or title)
            msg = ProjectMessage(
                project_id=project.id,
                actor_id=user.id,
                actor_name=user.name,
                actor_side="freelancer" if project.owner_id == user.id else "client",
                body=body[:5000],
            )
            db.add(msg)
            db.flush()
            posted_messages.append(str(msg.id))

    draft.status = "applied"
    draft.applied_by = user.id
    draft.applied_at = now_utc()
    db.flush()
    return dict(
        draft=draft_out(db, draft),
        created_task_ids=created_tasks,
        created_change_proposal_ids=created_proposals,
        posted_message_ids=posted_messages,
    )
