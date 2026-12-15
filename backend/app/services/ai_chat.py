"""DB-grounded free-form AI Manager chat with service credit deduction and rule fallback."""

from __future__ import annotations

import json
import logging
import re
from datetime import date, time, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session, aliased

from app.analysis.llm import LlmOutputError, LlmTransientError, LlmUnavailableError
from app.core.clock import today as today_kst
from app.core.errors import not_found
from app.db.models import (
    Client,
    Contract,
    ContractVersion,
    Invoice,
    Payment,
    PaymentTerm,
    PersonalCalendarEvent,
    Project,
    RevisionRequest,
    Task,
    User,
)
from app.services.ai_assist import (
    _resolve_ai_provider,
    claim_project_ai_call,
    is_rejected_ai_call,
    mask_pii,
    release_project_ai_call,
    requests_project_creation,
)
from app.services.ai_credits import can_use_paid_ai, refund_credits, reserve_credits
from app.services.ai_persona import (
    GONGJA_CHAT_SYSTEM_PROMPT,
    INTRO_REPLY,
    MODEL_IDENTITY_REPLY,
    PUBLIC_FALLBACK_LABEL,
    PUBLIC_MODEL_LABEL,
    is_hallucinated_action_reply,
    is_model_probe,
    sanitize_model_leak,
)
from app.services.contracts import summary_select

logger = logging.getLogger(__name__)

_WEEKDAY_KO = ("월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일")

_SAFE_HREF = re.compile(
    r"^/(dashboard|projects|contracts|invoices|settlement|portfolio|client-requests|settings)"
    r"(/[A-Za-z0-9_/?=&%-]*)?(#[A-Za-z0-9_-]+)?$"
)
_CONTRACT_LOOKUP = re.compile(r"계약서(?:[\s.!?]*$|[^\n]*?(?:보여|찾아|열어|알려|조회|목록|어디|있어|확인))")
_SIMPLE_GREETING = re.compile(
    r"^(?:안녕(?:하세요|하십니까|히)?|하이|헬로|hello|hi|반가워(?:요)?|"
    r"고마워(?:요)?|감사(?:해|해요|합니다)|수고(?:해|해요|하세요)|"
    r"네|예|응|ㅇㅇ|ㅋㅋ+|ㅎㅎ+)[!?.~\s]*$",
    re.I,
)
_FREE_GUIDE_QUERY = re.compile(
    r"^(?:(?:너|당신|공자)(?:는|가)?\s*)?(?:누구(?:야|세요|인가요)?|자기소개(?:해\s*줘)?|"
    r"(?:할\s*수\s*있는\s*(?:게|것|일)(?:이)?|뭐\s*할\s*수)\s*(?:뭐야|있어|있나요|알려\s*줘)?|"
    r"(?:기능|사용법|도움말)(?:\s*(?:알려\s*줘|보여\s*줘|뭐야))?|"
    r"(?:크레딧|잔여\s*크레딧|남은\s*크레딧|요금제?)(?:\s*(?:얼마|몇\s*개|기준|안내|알려|확인|보여).*)?)[!?.?\s]*$",
    re.I,
)


def _free_local_chat_reply(message: str, remaining_credits: int) -> tuple[str, list[dict[str, str]]] | None:
    """AI 호출 없이 즉시 답할 수 있는 단순 인사·자기소개·크레딧 안내는 0크레딧으로 처리한다."""
    trimmed = message.strip()
    if _SIMPLE_GREETING.fullmatch(trimmed):
        return (
            "안녕하세요! 일정 등록, 미수금·마감 확인, 요구서 정리 등 필요한 작업을 말씀해 주세요.",
            [{"label": "대시보드 보기", "href": "/dashboard"}],
        )
    if _FREE_GUIDE_QUERY.fullmatch(trimmed):
        lower = trimmed.lower()
        if any(k in lower for k in ("크레딧", "요금")):
            return (
                f"현재 남은 AI 크레딧은 {remaining_credits}개예요. "
                "실제 AI 답변·요구서 추출·계약서 분석을 수행할 때만 차감(질문 1·추출 2·분석 3)되며, "
                "기본 일정 등록과 조회·안내는 0크레딧 무료예요.",
                [{"label": "AI 크레딧·내역 보기", "href": "/settings#ai"}],
            )
        return (
            INTRO_REPLY,
            [
                {"label": "대시보드 보기", "href": "/dashboard"},
                {"label": "AI 크레딧 보기", "href": "/settings#ai"},
            ],
        )
    return None


def _fmt_won(amount: Decimal | int) -> str:
    return f"{int(amount):,}원"


def _contract_project_links() -> Select[tuple[UUID]]:
    return (
        select(Project.id)
        .join(ContractVersion, ContractVersion.id == Project.contract_version_id)
        .where(ContractVersion.contract_id == Contract.id, Project.owner_id == Contract.owner_id)
        .correlate(Contract)
    )


def _collect_user_context(
    db: Session, user: User, project_id: UUID | None, *, consented_only: bool = False
) -> dict[str, Any]:
    today = today_kst()
    project_scope = [Project.owner_id == user.id]
    private_link = None
    if consented_only:
        project_scope.append(Project.ai_external_enabled.is_(True))
        # A project can still use an older version of the same contract.
        private_link = _contract_project_links().where(Project.ai_external_enabled.is_(False)).exists()

    contract_summary, latest_version = summary_select(user.id)
    linked_project = aliased(Project)
    contract_query = contract_summary.with_only_columns(
        Contract.id, Contract.title, latest_version.status, linked_project.id, linked_project.name
    ).outerjoin(
        linked_project,
        (linked_project.id == contract_summary.selected_columns.project_id)
        & (linked_project.owner_id == Contract.owner_id),
    )
    if private_link is not None:
        contract_query = contract_query.where(linked_project.ai_external_enabled.is_(True), ~private_link)
    contract_rows = db.execute(
        contract_query.order_by(Contract.created_at.desc(), Contract.id.desc()).limit(10)
    ).all()
    contracts = [
        {
            "id": str(contract_id),
            "title": title,
            "status": status,
            "linked_project_id": str(linked_id) if linked_id else None,
            "linked_project_name": linked_name,
        }
        for contract_id, title, status, linked_id, linked_name in contract_rows
    ]

    active_rows = db.execute(
        select(Project, Client.name)
        .join(Client, Client.id == Project.client_id)
        .where(*project_scope, Project.status == "active")
        .order_by(Project.due_date.asc().nulls_last(), Project.created_at.desc())
        .limit(10)
    ).all()

    projects_ctx: list[dict[str, Any]] = []
    for proj, client_name in active_rows:
        total_t = int(
            db.scalar(select(func.count()).select_from(Task).where(Task.project_id == proj.id)) or 0
        )
        done_t = int(
            db.scalar(
                select(func.count())
                .select_from(Task)
                .where(Task.project_id == proj.id, Task.status == "done")
            )
            or 0
        )
        used_rev = int(
            db.scalar(
                select(func.count(func.distinct(RevisionRequest.round_no)))
                .select_from(RevisionRequest)
                .where(
                    RevisionRequest.project_id == proj.id,
                    RevisionRequest.excluded_at.is_(None),
                    RevisionRequest.round_no.is_not(None),
                )
            )
            or 0
        )
        projects_ctx.append(
            {
                "id": str(proj.id),
                "name": proj.name,
                "client": client_name,
                "due_date": proj.due_date.isoformat() if proj.due_date else None,
                "contract_amount": int(proj.contract_amount),
                "done_tasks": done_t,
                "total_tasks": total_t,
                "included_revisions": proj.included_revisions,
                "revision_policy": proj.revision_policy,
                "used_revisions": used_rev,
                "contract_version_id": str(proj.contract_version_id) if proj.contract_version_id else None,
            }
        )

    selected_ctx: dict[str, Any] | None = None
    if project_id is not None:
        sel_row = db.execute(
            select(Project, Client.name)
            .join(Client, Client.id == Project.client_id)
            .where(Project.id == project_id, *project_scope)
        ).one_or_none()
        if sel_row is None:
            raise not_found("project")
        sel_proj, sel_client = sel_row
        terms: list[PaymentTerm] = []
        contract_id: UUID | None = None
        contract_title: str | None = None
        if sel_proj.contract_version_id is not None:
            linked_contract = (
                select(Contract.id, Contract.title)
                .join(ContractVersion, ContractVersion.contract_id == Contract.id)
                .where(ContractVersion.id == sel_proj.contract_version_id, Contract.owner_id == user.id)
            )
            if private_link is not None:
                linked_contract = linked_contract.where(~private_link)
            cv_row = db.execute(linked_contract).one_or_none()
            if cv_row is not None:
                contract_id, contract_title = cv_row
                terms = list(
                    db.scalars(
                        select(PaymentTerm)
                        .where(PaymentTerm.contract_version_id == sel_proj.contract_version_id)
                        .order_by(PaymentTerm.seq.asc())
                    )
                )
        used_rev = int(
            db.scalar(
                select(func.count(func.distinct(RevisionRequest.round_no)))
                .select_from(RevisionRequest)
                .where(
                    RevisionRequest.project_id == sel_proj.id,
                    RevisionRequest.excluded_at.is_(None),
                    RevisionRequest.round_no.is_not(None),
                )
            )
            or 0
        )
        selected_ctx = {
            "id": str(sel_proj.id),
            "name": sel_proj.name,
            "client": sel_client,
            "status": sel_proj.status,
            "due_date": sel_proj.due_date.isoformat() if sel_proj.due_date else None,
            "contract_amount": int(sel_proj.contract_amount),
            "included_revisions": sel_proj.included_revisions,
            "revision_policy": sel_proj.revision_policy,
            "used_revisions": used_rev,
            "contract_id": str(contract_id) if contract_id else None,
            "contract_title": contract_title,
            "payment_terms": [
                {
                    "label": t.label,
                    "amount": int(t.amount),
                    "requirement": t.requirement,
                }
                for t in terms
            ],
        }

    # Unpaid issued invoices
    issued_invoices = list(
        db.scalars(
            select(Invoice)
            .join(Project, Project.id == Invoice.project_id)
            .where(
                *project_scope,
                Invoice.owner_id == user.id,
                Invoice.status == "issued",
            )
            .order_by(Invoice.due_date.asc().nulls_last())
        )
    )
    unpaid_items: list[dict[str, Any]] = []
    unpaid_total = Decimal("0")
    overdue_invoice_count = 0
    for inv in issued_invoices:
        paid_sum = db.scalar(
            select(func.coalesce(func.sum(Payment.amount), 0)).where(
                Payment.invoice_id == inv.id,
                Payment.voided_at.is_(None),
            )
        ) or Decimal("0")
        balance = max(Decimal("0"), inv.total - Decimal(paid_sum))
        if balance <= 0:
            continue
        is_overdue = bool(inv.due_date and inv.due_date < today)
        if is_overdue:
            overdue_invoice_count += 1
        unpaid_total += balance
        unpaid_items.append(
            {
                "id": str(inv.id),
                "title": inv.title,
                "balance": int(balance),
                "due_date": inv.due_date.isoformat() if inv.due_date else None,
                "overdue": is_overdue,
            }
        )

    # Upcoming and overdue tasks
    task_rows = db.execute(
        select(Task, Project.name)
        .join(Project, Project.id == Task.project_id)
        .where(
            *project_scope,
            Project.status == "active",
            Task.status != "done",
            Task.due_date.is_not(None),
        )
        .order_by(Task.due_date.asc())
        .limit(8)
    ).all()
    upcoming_tasks = [
        {
            "project_id": str(t.project_id),
            "project_name": pname,
            "title": t.title,
            "due_date": t.due_date.isoformat() if t.due_date else None,
            "overdue": bool(t.due_date and t.due_date < today),
        }
        for t, pname in task_rows
    ]

    # Upcoming personal calendar events
    personal_rows = list(
        db.scalars(
            select(PersonalCalendarEvent)
            .where(
                PersonalCalendarEvent.owner_id == user.id,
                PersonalCalendarEvent.archived_at.is_(None),
                PersonalCalendarEvent.is_done.is_(False),
                PersonalCalendarEvent.scheduled_on >= today,
            )
            .order_by(PersonalCalendarEvent.scheduled_on.asc(), PersonalCalendarEvent.created_at.asc())
            .limit(8)
        )
    )
    personal_events = [
        {
            "title": ev.title,
            "date": ev.scheduled_on.isoformat(),
            "notes": ev.notes[:120] if ev.notes else "",
        }
        for ev in personal_rows
    ]

    return {
        "today": today.isoformat(),
        "today_weekday": _WEEKDAY_KO[today.weekday()],
        "user_name": user.name,
        "active_projects": projects_ctx,
        "selected_project": selected_ctx,
        "contracts": contracts,
        "unpaid_invoices": {
            "count": len(unpaid_items),
            "overdue_count": overdue_invoice_count,
            "total_amount": int(unpaid_total),
            "items": unpaid_items[:5],
        },
        "upcoming_tasks": upcoming_tasks,
        "upcoming_personal_events": personal_events,
    }


def _selected_contract_reply(sel: dict[str, Any]) -> tuple[str, list[dict[str, str]]]:
    terms = ", ".join(
        f"{term['label']} {_fmt_won(term['amount'])}"
        + (f" ({term['requirement']})" if term["requirement"] else "")
        for term in sel["payment_terms"]
    ) or "등록된 지급 단계 없음"
    links = [{"label": f"{sel['name']} 열기", "href": f"/projects/{sel['id']}"}]
    subject = f"{sel['name']} 계약"
    if sel["contract_id"]:
        title = sel["contract_title"]
        subject = f"‘{title}’"
        links.insert(0, {"label": title, "href": f"/contracts/{sel['contract_id']}"})
    return f"{subject} 금액은 {_fmt_won(sel['contract_amount'])}이며 지급 조건은 {terms}입니다.", links


def _rule_based_chat_reply(message: str, ctx: dict[str, Any]) -> tuple[str, list[dict[str, str]]]:
    if ctx["selected_project"] is None and requests_project_creation(message):
        return (
            "요구서 파일을 채팅창에 끌어다 놓거나 작업 초안에서 내용과 함께 보내면 "
            "새 프로젝트 초안을 바로 만들어 드려요.",
            [{"label": "프로젝트 보기", "href": "/projects"}],
        )
    lower = message.lower()
    sel = ctx["selected_project"]
    if "계약서" in lower:
        if sel and sel["contract_id"]:
            return _selected_contract_reply(sel)
        if contracts := ctx["contracts"]:
            titles = ", ".join(f"‘{contract['title']}’" for contract in contracts)
            links = [
                {"label": contract["title"], "href": f"/contracts/{contract['id']}"} for contract in contracts
            ]
            return f"최근 올린 계약서입니다. {titles}", links
        return "아직 올린 계약서가 없어요.", [{"label": "계약서 목록", "href": "/contracts"}]

    unpaid = ctx["unpaid_invoices"]
    tasks = ctx["upcoming_tasks"]
    active = ctx["active_projects"]

    if any(k in lower for k in ("누구", "자기소개", "소개", "공자", "뭐 할 수", "기능")):
        return (
            INTRO_REPLY,
            [
                {"label": "대시보드 보기", "href": "/dashboard"},
                {"label": "AI 크레딧 보기", "href": "/settings#ai"},
            ],
        )

    if any(k in lower for k in ("크레딧", "요금", "충전", "무료")):
        return (
            "가입 시 기본 30크레딧이 제공되며 질문 1크레딧, 요구서 추출 2크레딧, "
            "계약서 분석 3크레딧이 차감돼요. 크레딧을 모두 써도 기본 조회와 규칙 추출은 "
            "0크레딧 무료로 계속 이용할 수 있어요.",
            [{"label": "AI 크레딧·내역 보기", "href": "/settings#ai"}],
        )

    if any(k in lower for k in ("포트폴리오", "공개 링크", "후기")):
        return (
            "완료된 프로젝트를 바탕으로 포트폴리오 카드를 만들고 공개 링크(/p/주소)를 "
            "발행할 수 있어요. 클라이언트 후기를 연결하면 '고객 확인 이력' 배지가 함께 표시돼요.",
            [{"label": "포트폴리오 관리", "href": "/portfolio"}],
        )

    if any(k in lower for k in ("공유", "셀렉", "사진", "시안", "핀")):
        links = [{"label": "프로젝트 목록", "href": "/projects"}]
        if sel:
            links = [{"label": f"{sel['name']} 열기", "href": f"/projects/{sel['id']}"}]
        return (
            "프로젝트 상세에서 클라이언트 공유 링크를 발급하면 상대방이 로그인 없이 진행도 확인, "
            "시안 핀 피드백, 사진 600px 프리뷰 셀렉, 인보이스 PDF 다운로드를 바로 할 수 있어요.",
            links,
        )

    if any(k in lower for k in ("미수", "청구", "인보이스", "입금", "돈", "정산", "받")):
        if unpaid["count"] == 0:
            return (
                "현재 미수 인보이스가 없습니다. 발행된 청구 건이 모두 입금 완료되었거나 "
                "아직 발행 전 상태예요.",
                [{"label": "청구·인보이스 보기", "href": "/invoices"}],
            )
        details = ", ".join(
            f"{it['title']} {_fmt_won(it['balance'])}"
            + (f" (기한 {it['due_date']})" if it["due_date"] else "")
            for it in unpaid["items"][:3]
        )
        overdue_note = (
            f" 이 중 {unpaid['overdue_count']}건은 기한이 지났어요." if unpaid["overdue_count"] else ""
        )
        return (
            f"현재 미수 인보이스는 총 {unpaid['count']}건, {_fmt_won(unpaid['total_amount'])}입니다."
            f"{overdue_note} 주요 항목은 {details}입니다.",
            [
                {"label": "청구·인보이스 보기", "href": "/invoices"},
                {"label": "서류·정산 보기", "href": "/settlement"},
            ],
        )

    if any(k in lower for k in ("수정", "횟수", "범위", "리비전", "추가")):
        target = sel or (active[0] if active else None)
        if not target:
            return (
                "확인할 진행 중 프로젝트가 없습니다. 먼저 프로젝트를 생성하거나 선택해 주세요.",
                [{"label": "프로젝트 보기", "href": "/projects"}],
            )
        inc = target["included_revisions"]
        used = target["used_revisions"]
        if target.get("revision_policy") == "per_request":
            reply = (
                f"{target['name']} 프로젝트는 수정 요청마다 범위와 조건을 협의하기로 기록돼 있습니다. "
                f"현재 {used}차 수정이 정리됐어요."
            )
        elif inc is None:
            reply = (
                f"{target['name']} 프로젝트에는 포함 수정 회차가 정해져 있지 않습니다. "
                f"현재 {used}차 수정이 정리됐어요. "
                "새 의견이 들어오면 기존 작업 범위에 포함되는지 확인할 수 있어요."
            )
        else:
            rem = max(0, inc - used)
            if used > inc:
                reply = (
                    f"{target['name']} 프로젝트의 포함 수정 {inc}회를 이미 초과해 "
                    f"현재 {used}차 수정이 정리됐습니다. 새 의견은 기존 범위와 비교해 "
                    "추가 합의가 필요한지 확인해 주세요."
                )
            else:
                reply = (
                    f"{target['name']} 프로젝트는 포함 수정 {inc}회 중 "
                    f"{used}회를 사용해 {rem}회 남았습니다."
                )
        return reply, [{"label": f"{target['name']} 열기", "href": f"/projects/{target['id']}"}]

    if any(k in lower for k in ("일정", "마감", "이번 주", "오늘", "할 일", "작업", "스케줄")):
        if not tasks:
            return (
                "마감일이 잡힌 미완료 작업이 없습니다. 프로젝트 칸반에서 주요 작업에 "
                "마감일을 넣어 두면 일정이 자동으로 정리돼요.",
                [{"label": "대시보드 보기", "href": "/dashboard"}],
            )
        lines = ", ".join(
            f"{t['project_name']} · {t['title']}({t['due_date']}{' 지남' if t['overdue'] else ''})"
            for t in tasks[:4]
        )
        return (
            f"가장 가까운 미완료 마감 일정 {min(len(tasks), 4)}건입니다. {lines}",
            [{"label": "대시보드 주간 일정", "href": "/dashboard"}],
        )

    if any(k in lower for k in ("계약", "지급", "선금", "잔금", "조건")):
        if sel:
            return _selected_contract_reply(sel)
        return (
            "계약 조건을 확인하려면 대상 프로젝트를 선택하거나 계약서 목록에서 열어 주세요.",
            [{"label": "계약서 목록", "href": "/contracts"}],
        )

    # Default concise overview
    proj_count = len(active)
    task_count = len(tasks)
    reply = (
        f"현재 진행 중 프로젝트는 {proj_count}건, 마감 예정 작업은 {task_count}건, "
        f"미수 금액은 {_fmt_won(unpaid['total_amount'])}입니다. "
        "미수금, 마감 일정, 수정 횟수, 계약 조건 중 궁금한 항목을 물어보세요."
    )
    links = [{"label": "대시보드", "href": "/dashboard"}]
    if sel:
        links.append({"label": f"{sel['name']} 열기", "href": f"/projects/{sel['id']}"})
    return reply, links


def _chat_json_schema() -> dict[str, Any]:
    return {
        "type": "object",
        "additionalProperties": False,
        "required": ["reply", "links", "action"],
        "properties": {
            "reply": {"type": "string"},
            "links": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["label", "href"],
                    "properties": {
                        "label": {"type": "string"},
                        "href": {"type": "string"},
                    },
                },
            },
            "action": {
                "type": "object",
                "additionalProperties": False,
                "required": ["type", "title", "date", "memo", "project_id"],
                "properties": {
                    "type": {
                        "type": "string",
                        "enum": ["none", "create_calendar_event", "create_task"],
                    },
                    "title": {"type": "string"},
                    "date": {"type": "string"},
                    "memo": {"type": "string"},
                    "project_id": {"type": "string"},
                },
            },
        },
    }


def _parse_iso_date(raw: str) -> date | None:
    s = (raw or "").strip()
    if not s:
        return None
    m = re.search(r"(\d{4}-\d{2}-\d{2})", s)
    if not m:
        return None
    try:
        return date.fromisoformat(m.group(1))
    except ValueError:
        return None


def _parse_schedule_time(raw: str) -> time | None:
    match = re.search(r"(?:(오전|오후)\s*)?(\d{1,2})(?::(\d{2})|시\s*(\d{1,2})?분?)", raw)
    if not match:
        return None
    hour = int(match.group(2))
    minute = int(match.group(3) or match.group(4) or 0)
    period = match.group(1)
    if period and not 1 <= hour <= 12:
        return None
    if period == "오후" and hour < 12:
        hour += 12
    if period == "오전" and hour == 12:
        hour = 0
    try:
        return time(hour, minute)
    except ValueError:
        return None


_WRITE_REQUESTS = {
    "create_calendar_event": r"(?:일정|달력|캘린더)(?:을|에|으로)?",
    "create_task": r"(?:할\s*일|작업|태스크)(?:을|에|로|으로)?",
}
_WRITE_DESTINATION = re.compile(
    r"^(?:(?P<create_calendar_event>달력|캘린더)|(?P<create_task>작업\s*보드|칸반(?:\s*보드)?))에(?:도)?\s*"
)
_WRITE_QUESTION = re.compile(r"(?<![가-힣])(?:어떻게|방법|뭐야|알려|보여)")
_WRITE_MODIFIERS = r"(?:(?:좀|하나|새로)\s*)*"
_WRITE_COMMAND = r"(?:추가|등록|만들어?|넣어?)\s*(?:(?:해\s*)?(?:줘|주세요|주시겠어요)[.!?]*|해?[.!]*)"


def _write_request_details(message: str, action_type: str) -> str | None:
    message = message.strip()
    subject = _WRITE_REQUESTS.get(action_type)
    if subject is None or _WRITE_QUESTION.search(message):
        return None
    target = _WRITE_DESTINATION.match(message)
    subject = rf"{subject}(?:도)?\s*"
    if target is not None:
        if target.lastgroup != action_type:
            return None
        message = message[target.end():]
        subject = rf"(?:{subject})?"
    request = re.fullmatch(rf"(.*?){subject}\s*{_WRITE_MODIFIERS}{_WRITE_COMMAND}", message, re.DOTALL)
    return request.group(1) if request is not None else None


def _requests_action(message: str, action_type: str) -> bool:
    return _write_request_details(message, action_type) is not None


def _direct_schedule_request(message: str) -> tuple[str, date, time | None] | None:
    details = _write_request_details(message, "create_calendar_event")
    if details is None:
        return None
    today = today_kst()
    day_match = re.search(
        r"(오늘|내일|모레|(?:(\d{4})년\s*)?(\d{1,2})월\s*(\d{1,2})일|\d{4}-\d{2}-\d{2})",
        details,
    )
    if not day_match:
        return None
    day_text = day_match.group(1)
    if day_text in ("오늘", "내일", "모레"):
        scheduled_on = today + timedelta(days={"오늘": 0, "내일": 1, "모레": 2}[day_text])
    elif "-" in day_text:
        parsed_iso = _parse_iso_date(day_text)
        if parsed_iso is None:
            return None
        scheduled_on = parsed_iso
    else:
        year, month, day = day_match.group(2, 3, 4)
        try:
            scheduled_on = date(int(year) if year else today.year, int(month), int(day))
            if not year and scheduled_on < today:
                scheduled_on = scheduled_on.replace(year=today.year + 1)
        except ValueError:
            return None
    if scheduled_on is None:
        return None
    time_match = re.search(r"(?:(?:오전|오후)\s*)?\d{1,2}(?::\d{2}|시(?:\s*\d{1,2}분)?)", details)
    scheduled_time = _parse_schedule_time(time_match.group(0)) if time_match else None
    title = details[:day_match.start()] + " " + details[day_match.end():]
    if time_match:
        title = title.replace(time_match.group(0), " ", 1)
    title = re.sub(r"\b일정\b|[.!?]", " ", title)
    title = re.sub(r"\s+", " ", title).strip()
    if not title or len(title) > 180:
        return None
    return title, scheduled_on, scheduled_time


def _calendar_action(
    db: Session, user: User, title: str, scheduled_on: date, scheduled_time: time | None, memo: str
) -> dict[str, Any]:
    # Serialize lookup and insertion for the same account without changing the calendar schema.
    db.scalar(select(User.id).where(User.id == user.id).with_for_update())
    event = db.scalar(
        select(PersonalCalendarEvent)
        .where(
            PersonalCalendarEvent.owner_id == user.id,
            PersonalCalendarEvent.title == title,
            PersonalCalendarEvent.scheduled_on == scheduled_on,
            PersonalCalendarEvent.scheduled_time.is_not_distinct_from(scheduled_time),
            PersonalCalendarEvent.archived_at.is_(None),
        )
        .limit(1)
    )
    created = event is None
    if event is None:
        event = PersonalCalendarEvent(
            owner_id=user.id, title=title, notes=memo, scheduled_on=scheduled_on,
            scheduled_time=scheduled_time, is_done=False,
        )
        db.add(event)
        db.flush()
    return {
        "type": "create_calendar_event", "id": str(event.id), "title": event.title,
        "date": scheduled_on.isoformat(),
        "time": scheduled_time.strftime("%H:%M") if scheduled_time else None,
        "memo": event.notes, "project_id": None, "href": "/dashboard", "created": created,
    }


def _execute_chat_action(
    db: Session,
    user: User,
    action: Any,
    default_project_id: UUID | None,
    request_message: str,
) -> dict[str, Any] | None:
    if not isinstance(action, dict):
        return None
    action_type = str(action.get("type") or "none").strip()
    if not _requests_action(request_message, action_type):
        return None
    title = str(action.get("title") or "").strip()[:180]
    memo = str(action.get("memo") or "").strip()[:1000]
    parsed_date = _parse_iso_date(str(action.get("date") or ""))

    if action_type == "create_calendar_event":
        if not title or parsed_date is None:
            return None
        scheduled_time = _parse_schedule_time(request_message) or _parse_schedule_time(memo)
        return _calendar_action(db, user, title, parsed_date, scheduled_time, memo)

    if action_type == "create_task":
        if not title:
            return None
        target_pid = default_project_id
        raw_pid = str(action.get("project_id") or "").strip()
        if raw_pid:
            try:
                proposed_pid = UUID(raw_pid)
            except ValueError:
                return None
            if target_pid is not None and target_pid != proposed_pid:
                return None
            target_pid = proposed_pid
        if target_pid is None:
            return None
        proj = db.scalar(
            select(Project).where(
                Project.id == target_pid,
                Project.owner_id == user.id,
                Project.ai_external_enabled,
                Project.work_closed_at.is_(None),
            ).with_for_update()
        )
        if proj is None:
            return None

        max_pos = db.scalar(
            select(func.coalesce(func.max(Task.position), 0)).where(
                Task.project_id == proj.id,
                Task.status == "todo",
            )
        )
        task = Task(
            project_id=proj.id,
            title=title,
            memo=memo or None,
            due_date=parsed_date,
            status="todo",
            position=int(max_pos or 0) + 1000,
            source="manual",
            source_note="공자 AI 등록",
        )
        db.add(task)
        db.flush()
        return {
            "type": "create_task",
            "id": str(task.id),
            "title": task.title,
            "date": task.due_date.isoformat() if task.due_date else None,
            "project_id": str(proj.id),
            "href": f"/projects/{proj.id}",
            "created": True,
        }

    return None


def _mask_prompt_value(value: Any) -> Any:
    if isinstance(value, str):
        return mask_pii(value)
    if isinstance(value, list):
        return [_mask_prompt_value(item) for item in value]
    if isinstance(value, dict):
        return {key: _mask_prompt_value(item) for key, item in value.items()}
    return value


def answer_manager_question(
    db: Session,
    user: User,
    *,
    message: str,
    project_id: UUID | None = None,
    history: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    if is_model_probe(message):
        fresh_rem = db.scalar(select(User.ai_credits_balance).where(User.id == user.id))
        remaining = int(fresh_rem if fresh_rem is not None else user.ai_credits_balance)
        return {
            "reply": MODEL_IDENTITY_REPLY,
            "mode": "rule_fallback",
            "model_id": PUBLIC_FALLBACK_LABEL,
            "credits_used": 0,
            "credits_remaining": remaining,
            "links": [],
            "executed_actions": [],
        }

    fresh_rem_pre = db.scalar(select(User.ai_credits_balance).where(User.id == user.id))
    pre_remaining = int(fresh_rem_pre if fresh_rem_pre is not None else user.ai_credits_balance)
    if (free_reply := _free_local_chat_reply(message, pre_remaining)) is not None:
        reply_text, reply_links = free_reply
        return {
            "reply": reply_text,
            "mode": "rule_fallback",
            "model_id": PUBLIC_FALLBACK_LABEL,
            "credits_used": 0,
            "credits_remaining": pre_remaining,
            "links": reply_links,
            "executed_actions": [],
        }

    selected_project = None
    if project_id is not None:
        selected_project = db.scalar(
            select(Project).where(Project.id == project_id, Project.owner_id == user.id)
        )
        if selected_project is None:
            raise not_found("project")
    if project_id is None and requests_project_creation(message):
        reply, draft_links = _rule_based_chat_reply(message, {"selected_project": None})
        return {
            "reply": reply,
            "mode": "rule_fallback",
            "model_id": PUBLIC_FALLBACK_LABEL,
            "credits_used": 0,
            "credits_remaining": user.ai_credits_balance,
            "links": draft_links,
            "executed_actions": [],
        }
    direct_schedule = _direct_schedule_request(message)
    if direct_schedule is not None:
        title, scheduled_on, scheduled_time = direct_schedule
        action = _calendar_action(db, user, title, scheduled_on, scheduled_time, "")
        remaining = int(db.scalar(select(User.ai_credits_balance).where(User.id == user.id)) or 0)
        saved = "등록했어요" if action["created"] else "이미 등록해 두었어요"
        return {
            "reply": f"{title} 일정을 {saved}.",
            "mode": "rule_fallback", "model_id": PUBLIC_FALLBACK_LABEL,
            "credits_used": 0, "credits_remaining": remaining,
            "links": [{"label": "대시보드 달력 보기", "href": "/dashboard"}],
            "executed_actions": [action],
        }
    provider = (
        _resolve_ai_provider(user)
        if not _CONTRACT_LOOKUP.search(message)
        and (selected_project is None or selected_project.ai_external_enabled)
        else None
    )
    user_id = user.id
    if (
        provider is not None
        and getattr(provider, "mode", "commercial") != "local"
        and not can_use_paid_ai(user)
    ):
        provider = None
    external_ctx = None
    has_private_projects = False
    if provider is not None:
        has_private_projects = db.scalar(
            select(Project.id)
            .where(Project.owner_id == user_id, Project.ai_external_enabled.is_(False))
            .limit(1)
        ) is not None
        external_ctx = _collect_user_context(db, user, project_id, consented_only=True)
        if has_private_projects and project_id is None and not external_ctx["active_projects"]:
            provider = None
    reservation_id = None
    if provider is not None:
        if getattr(provider, "mode", "commercial") != "local":
            reservation_id = uuid4()
        if project_id is not None:
            if not claim_project_ai_call(db, project_id, user_id, "ai_chat", reservation_id):
                provider = None
        elif reservation_id is not None:
            reserved = reserve_credits(
                db, user_id, action_kind="ai_chat", reference_id=reservation_id,
                project_id=None, note=f"공자 질문: {message.strip()[:40]}",
            )
            db.commit()
            if not reserved:
                provider = None

    if provider is not None:
        has_unlinked_contracts = bool(history) and db.scalar(
            select(Contract.id)
            .where(Contract.owner_id == user_id, ~_contract_project_links().exists())
            .limit(1)
        ) is not None
        recent_history = [
            {"role": h.get("role", "user"), "content": str(h.get("content", ""))[:400]}
            # Client-supplied history can echo earlier private, rule-based answers.
            for h in ([] if has_private_projects or has_unlinked_contracts else (history or [])[-6:])
        ]
        prompt_payload = {
            "context": external_ctx,
            "recent_history": recent_history,
            "question": message.strip(),
        }
        rejected = False
        delivered_paid_llm = False
        try:
            res = provider.generate_json(
                system=GONGJA_CHAT_SYSTEM_PROMPT,
                user=json.dumps(_mask_prompt_value(prompt_payload), ensure_ascii=False),
                schema=_chat_json_schema(),
                max_output_tokens=700,
            )
            raw_reply = str(res.data.get("reply") or "").strip()
            reply = sanitize_model_leak(raw_reply)
            if reply:
                executed_actions: list[dict[str, Any]] = []
                proposed_action = res.data.get("action")
                raw_type = proposed_action.get("type") if isinstance(proposed_action, dict) else None
                proposed_type = str(raw_type or "").strip()
                done_action = _execute_chat_action(db, user, proposed_action, project_id, message)
                replaced_by_guard = reply != raw_reply
                if done_action is not None:
                    executed_actions.append(done_action)
                    if not done_action["created"]:
                        reply = f'{done_action["title"]} 일정은 이미 등록되어 있어요.'
                elif proposed_type == "create_task" and _requests_action(message, proposed_type):
                    reply = "할 일을 추가할 프로젝트를 확인해 주세요. 아직 저장되지 않았어요."
                    replaced_by_guard = True
                elif proposed_type in _WRITE_REQUESTS and not _requests_action(message, proposed_type):
                    reply = "아직 저장되지 않았어요."
                    replaced_by_guard = True
                elif proposed_type == "create_calendar_event" or is_hallucinated_action_reply(reply):
                    reply = (
                        "일정이나 할 일을 바로 등록하려면 제목과 날짜(예: 12월 15일 클라이언트 미팅)를 "
                        "함께 알려 주세요. 아직 저장되지 않았어요."
                    )
                    replaced_by_guard = True

                raw_links = res.data.get("links") or []
                links: list[dict[str, str]] = []
                if isinstance(raw_links, list):
                    for item in raw_links[:2]:
                        if not isinstance(item, dict):
                            continue
                        lbl = str(item.get("label") or "").strip()[:40]
                        href = str(item.get("href") or "").strip()
                        if lbl and _SAFE_HREF.match(href):
                            links.append({"label": lbl, "href": href})

                for act in executed_actions:
                    if not any(lk["href"] == act["href"] for lk in links):
                        act_label = (
                            "대시보드 달력 보기"
                            if act["type"] == "create_calendar_event"
                            else "프로젝트 칸반 보기"
                        )
                        links = [{"label": act_label, "href": act["href"]}, *links][:2]

                if replaced_by_guard:
                    # 가드레일이 LLM 응답을 정적 안내로 대체한 경우 크레딧을 환불한다.
                    if reservation_id is not None:
                        refund_credits(db, user_id, reference_id=reservation_id, action_kind="ai_chat")
                    db.commit()
                    delivered_paid_llm = True
                    fresh = db.scalar(select(User.ai_credits_balance).where(User.id == user_id))
                    balance_after = int(fresh if fresh is not None else user.ai_credits_balance)
                    return {
                        "reply": reply,
                        "mode": "llm",
                        "model_id": PUBLIC_MODEL_LABEL,
                        "credits_used": 0,
                        "credits_remaining": balance_after,
                        "links": links,
                        "executed_actions": executed_actions,
                    }

                delivered_paid_llm = True
                fresh = db.scalar(select(User.ai_credits_balance).where(User.id == user_id))
                balance_after = int(fresh if fresh is not None else user.ai_credits_balance)
                return {
                    "reply": reply,
                    "mode": "llm",
                    "model_id": PUBLIC_MODEL_LABEL,
                    "credits_used": int(reservation_id is not None),
                    "credits_remaining": balance_after,
                    "links": links,
                    "executed_actions": executed_actions,
                }
        except (LlmUnavailableError, LlmTransientError, LlmOutputError) as exc:
            rejected = is_rejected_ai_call(exc)
            logger.warning("ai_chat llm fallback: user=%s error=%s", user_id, type(exc).__name__)
        except Exception as exc:  # pragma: no cover
            logger.warning("ai_chat unexpected fallback: user=%s error=%s", user_id, type(exc).__name__)
        finally:
            if not delivered_paid_llm:
                db.rollback()
                if reservation_id is not None:
                    refund_credits(db, user_id, reference_id=reservation_id, action_kind="ai_chat")
                if project_id is not None and rejected:
                    release_project_ai_call(db, project_id)
                db.commit()

    reply, links = _rule_based_chat_reply(message, _collect_user_context(db, user, project_id))
    fresh_rem = db.scalar(select(User.ai_credits_balance).where(User.id == user_id))
    remaining = int(fresh_rem if fresh_rem is not None else user.ai_credits_balance)
    return {
        "reply": reply,
        "mode": "rule_fallback",
        "model_id": PUBLIC_FALLBACK_LABEL,
        "credits_used": 0,
        "credits_remaining": remaining,
        "links": links,
        "executed_actions": [],
    }
