"""확인된 지급 조건 문장을 지급 단계로 나눈다 (예: "계약 체결 후 선금 50%, 검수 완료 후 잔금 50%").

결과는 프로젝트 생성 화면의 초안일 뿐이고, 사용자가 단계·금액·요건을 고쳐서 저장한다.
비율 합이 100%면 원 단위 나머지를 마지막 단계에 붙여 합계가 계약 금액과 정확히 같게 만든다.
"""

import re
from dataclasses import dataclass
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal

from app.extraction.fields import FULL_PAYMENT, STAGE_RATIO

STAGE_KIND = {
    "선급금": "deposit",
    "선금": "deposit",
    "계약금": "deposit",
    "착수금": "deposit",
    "중도금": "interim",
    "잔금": "balance",
}
DISPLAY_NAME = {"선급금": "선금", "계약금": "선금", "착수금": "선금"}
SEPARATORS = re.compile(r"[,·ㆍ/\n]|그리고")
TAX_RATIO = re.compile(
    r"(?:부가\s*(?:가치)?\s*세|VAT|원천\s*징수|세금)[^0-9%\n]{0,12}[+−-]?\d+(?:\.\d+)?\s*(?:%|프로|퍼센트)",
    re.IGNORECASE,
)
GENERIC_RATIO = re.compile(r"(?<![\d.])([+−-]?\d+(?:\.\d+)?)\s*(?:%|프로|퍼센트)")
STAGE_KEYWORD_RE = re.compile(
    r"(선\s*급\s*금|선\s*금|계\s*약\s*금|착\s*수\s*금|중\s*도\s*금|잔\s*금)(?!\s*액)"
)
LEADING_SEP_RE = re.compile(r"^[\s,·ㆍ/+:;()\-•]+|(?:^(?:그리고|및)\s+)")
TRAILING_SEP_RE = re.compile(r"[\s,·ㆍ/+:;()\-•]+$")


@dataclass(frozen=True)
class TermDraft:
    seq: int
    stage: str  # deposit | interim | balance | other
    label: str  # 선금 50%
    ratio: Decimal | None
    amount: Decimal
    requirement: str | None  # 계약 체결 후


def split_amount(total: Decimal, ratios: list[Decimal]) -> list[Decimal]:
    """비율대로 원 단위로 나눈다. 비율 합이 100이면 나머지는 마지막 단계에."""
    amounts = [(total * r / 100).quantize(Decimal(1), rounding=ROUND_DOWN) for r in ratios]
    if ratios and sum(ratios) == 100:
        amounts[-1] = total - sum(amounts[:-1])
    return amounts


def _db_ratio(ratio: Decimal) -> Decimal | None:
    norm = ratio.normalize()
    exp = norm.as_tuple().exponent
    if isinstance(exp, int) and exp < -2:
        rounded = ratio.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        return rounded if rounded > 0 else None
    if isinstance(exp, int) and exp > 0:
        return Decimal(f"{norm:f}")
    return norm if norm > 0 else None


def _parse_generic_terms(text: str, total: Decimal) -> list[TermDraft]:
    """자유 형식 비율 문자열('선급금 30%,중도금40%마지막 착수급 30%' 등)을 단계로 분할한다."""
    cleaned = TAX_RATIO.sub(" ", text)
    matches = list(GENERIC_RATIO.finditer(cleaned))
    if not matches:
        return []
    ratios = [Decimal(m.group(1).replace("−", "-")) for m in matches]
    if any(r <= 0 for r in ratios) or sum(ratios) != 100:
        return []

    amounts = split_amount(total, ratios)
    count = len(matches)
    drafts: list[TermDraft] = []
    prev_end = 0
    for idx, (match, ratio, amount) in enumerate(zip(matches, ratios, amounts, strict=True), start=1):
        raw_prefix = cleaned[prev_end : match.start()]
        prev_end = match.end()
        prefix = TRAILING_SEP_RE.sub("", LEADING_SEP_RE.sub("", raw_prefix)).strip()
        kw = STAGE_KEYWORD_RE.search(prefix)
        if kw:
            matched_name = re.sub(r"\s+", "", kw.group(1))
            stage = STAGE_KIND.get(matched_name, "other")
            display = DISPLAY_NAME.get(matched_name, matched_name)
            requirement = TRAILING_SEP_RE.sub("", prefix[: kw.start()]).strip() or None
        else:
            if count == 1:
                stage = "other"
                display = prefix[:20] if prefix else "일시불"
            elif idx == 1:
                stage = "deposit"
                display = prefix[:20] if prefix else "선금"
            elif idx == count:
                stage = "balance"
                display = prefix[:20] if prefix else "잔금"
            else:
                stage = "interim"
                display = prefix[:20] if prefix else f"{idx}차"
            requirement = None
        drafts.append(
            TermDraft(
                seq=idx,
                stage=stage,
                label=f"{display} {ratio.normalize():f}%",
                ratio=_db_ratio(ratio),
                amount=amount,
                requirement=requirement,
            )
        )
    return drafts


def parse_payment_terms(text: str | None, total: Decimal) -> list[TermDraft]:
    if not text:
        return []
    found: list[tuple[str, Decimal, str | None]] = []
    for part in SEPARATORS.split(text):
        last = 0
        for match in STAGE_RATIO.finditer(part):
            name = re.sub(r"\s+", "", match.group(1))
            ratio = Decimal(re.sub(r"\s+", "", match.group(2)).replace("−", "-"))
            requirement = part[last : match.start()].strip(" ,.:;") or None
            found.append((name, ratio, requirement))
            last = match.end()
    if not found and (payment := FULL_PAYMENT.fullmatch(text)):
        return [TermDraft(1, "other", "일시불 100%", Decimal(100), total, payment[1].strip() or None)]

    ratios = [ratio for _, ratio, _ in found]
    if any(ratio <= 0 for ratio in ratios) or sum(ratios) != 100:
        return _parse_generic_terms(text, total)
    amounts = split_amount(total, ratios)
    return [
        TermDraft(
            seq=i,
            stage=STAGE_KIND.get(name, "other"),
            label=f"{DISPLAY_NAME.get(name, name)} {ratio.normalize():f}%",
            ratio=_db_ratio(ratio),
            amount=amount,
            requirement=requirement,
        )
        for i, ((name, ratio, requirement), amount) in enumerate(zip(found, amounts, strict=True), start=1)
    ]
