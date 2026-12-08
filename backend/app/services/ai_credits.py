"""Service-managed AI credit balance and immutable usage ledger."""

from __future__ import annotations

from typing import Any
from uuid import UUID, uuid5

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.analysis.llm import provider_status
from app.core.config import get_settings
from app.core.errors import AppError
from app.db.models import AiCreditLedger, User
from app.services.ai_persona import PUBLIC_MODEL_LABEL

DEFAULT_INITIAL_CREDITS = 30

CREDIT_COSTS: dict[str, int] = {
    "ai_chat": 1,
    "extract_brief": 2,
    "project_draft": 2,
    "contract_analysis": 3,
}

ACTION_LABELS: dict[str, str] = {
    "signup_bonus": "가입 기본 지급",
    "ai_chat": "공자 질문",
    "extract_brief": "요구서 할 일 추출",
    "project_draft": "프로젝트 AI 초안",
    "contract_analysis": "계약서 독소조항 분석",
    "refund": "AI 크레딧 환불",
}


def has_personal_api_key(_user: User) -> bool:
    """서비스 공용 AI + 크레딧 단일 모델: 모든 실제 AI 호출은 서비스 크레딧으로 정산한다."""
    return False


def credit_cost_for(action_kind: str) -> int:
    return CREDIT_COSTS.get(action_kind, 1)


def can_use_paid_ai(user: User) -> bool:
    settings = get_settings()
    return user.email_verified or (
        settings.environment in ("local", "test") and not settings.require_email_verification_for_new_grants
    )


def consume_credits(
    db: Session,
    user_id: UUID,
    *,
    action_kind: str,
    project_id: UUID | None = None,
    note: str | None = None,
    reference_id: UUID | None = None,
) -> tuple[bool, int]:
    """Atomically deduct credits.

    Returns (deducted, balance_after). If balance is insufficient, does not deduct
    and returns (False, current_balance).
    """
    cost = credit_cost_for(action_kind)
    locked = db.scalar(
        select(User).where(User.id == user_id).with_for_update().execution_options(populate_existing=True)
    )
    if locked is None:
        return False, 0
    if not can_use_paid_ai(locked):
        raise AppError(403, "email_verification_required", "AI를 사용하려면 먼저 이메일을 인증해 주세요.")
    if reference_id is not None and (reservation := db.get(AiCreditLedger, reference_id)) is not None:
        matches = reservation.user_id == user_id and reservation.action_kind == action_kind
        return matches, locked.ai_credits_balance
    if locked.ai_credits_balance < cost:
        return False, locked.ai_credits_balance

    locked.ai_credits_balance -= cost
    ledger = AiCreditLedger(
        id=reference_id,
        user_id=user_id,
        delta=-cost,
        balance_after=locked.ai_credits_balance,
        action_kind=action_kind,
        project_id=project_id,
        note=(note or ACTION_LABELS.get(action_kind, action_kind))[:200],
    )
    db.add(ledger)
    db.flush()
    return True, locked.ai_credits_balance


def reserve_credits(
    db: Session,
    user_id: UUID,
    reference_id: UUID,
    *,
    action_kind: str = "contract_analysis",
    project_id: UUID | None = None,
    note: str | None = None,
) -> bool:
    reserved, _ = consume_credits(
        db, user_id, action_kind=action_kind, project_id=project_id, note=note, reference_id=reference_id
    )
    return reserved


def refund_credits(
    db: Session, user_id: UUID, reference_id: UUID, *, action_kind: str = "contract_analysis"
) -> None:
    reservation = db.get(AiCreditLedger, reference_id)
    if (
        reservation is None
        or reservation.user_id != user_id
        or reservation.action_kind != action_kind
        or reservation.delta >= 0
    ):
        return
    locked = db.scalar(
        select(User).where(User.id == user_id).with_for_update().execution_options(populate_existing=True)
    )
    refund_id = uuid5(reference_id, "ai-credit-refund")
    if locked is None or db.get(AiCreditLedger, refund_id) is not None:
        return
    locked.ai_credits_balance -= reservation.delta
    db.add(
        AiCreditLedger(
            id=refund_id,
            user_id=user_id,
            delta=-reservation.delta,
            balance_after=locked.ai_credits_balance,
            action_kind="refund",
            project_id=reservation.project_id,
            note=ACTION_LABELS.get(action_kind, action_kind),
        )
    )
    db.flush()


def get_credit_summary(db: Session, user: User) -> dict[str, Any]:
    fresh_balance = db.scalar(select(User.ai_credits_balance).where(User.id == user.id))
    balance = int(fresh_balance if fresh_balance is not None else user.ai_credits_balance)
    status = provider_status(user)
    commercial = status.get("commercial", {})
    has_server_ai = bool(commercial.get("available") and commercial.get("provider") != "fake")
    active_model = PUBLIC_MODEL_LABEL if has_server_ai else None

    rows = list(
        db.scalars(
            select(AiCreditLedger)
            .where(AiCreditLedger.user_id == user.id)
            .order_by(AiCreditLedger.created_at.desc(), AiCreditLedger.id.desc())
            .limit(30)
        )
    )
    return {
        "balance": balance,
        "initial_grant": DEFAULT_INITIAL_CREDITS,
        "costs": dict(CREDIT_COSTS),
        "has_server_ai": has_server_ai,
        "active_model": active_model,
        "using_personal_key": has_personal_api_key(user),
        "ledger": [
            {
                "id": str(r.id),
                "delta": r.delta,
                "balance_after": r.balance_after,
                "action_kind": r.action_kind,
                "label": ACTION_LABELS.get(r.action_kind, r.action_kind),
                "project_id": str(r.project_id) if r.project_id else None,
                "note": r.note,
                "created_at": r.created_at.isoformat(),
            }
            for r in rows
        ],
    }
