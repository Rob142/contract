"""핵심 항목 후보 찾기: 계약 금액, 최종 납기, 지급 조건, 수정 횟수.

규칙 기반으로 "후보"만 찾는다. 결과는 항상 미확정이며 사용자가 원문과 비교해 확정한다
(설계서 3장: OCR이 1,000,000원을 100,000원으로 읽어도 확인 전에는 어디에도 반영하지 않는다).
"""

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

FIELD_KEYS = ("contract_amount", "final_due_date", "payment_terms", "revision_count")
REQUIRED_FIELD_KEYS = ("contract_amount", "final_due_date", "payment_terms")


@dataclass(frozen=True)
class TextLine:
    key: str  # 블록 식별자 (p1-b007)
    text: str


@dataclass(frozen=True)
class FieldCandidate:
    key: str
    value: str
    block_key: str


def _spaced(*words: str) -> str:
    """OCR은 단어 중간에 공백을 넣는다 ("선 금"). 글자 사이 공백을 허용하는 대안 패턴."""
    return "(?:" + "|".join(r"\s*".join(map(re.escape, w)) for w in words) + ")"


# 금액은 쉼표 구분(1,000,000) 또는 구분 없는 숫자만 받는다.
# "1.000,000"처럼 구분자가 섞인 값은 오인식일 수 있어 후보로 내지 않는다 (사용자가 원문으로 확인).
AMOUNT = re.compile(
    _spaced("총 계약 금액", "계약 금액", "용역 대금", "총 금액", "대금", "금액")
    + r"[^0-9\n]{0,15}(?:금\s*)?([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{4,})\s*원"
)
# 한글/혼합 금액 표기: "총계약 금액은 금 일억원으로 한다", "계약금액: 금 삼백오십만원정", "1억 5천만원"
AMOUNT_KO = re.compile(
    _spaced("총 계약 금액", "계약 금액", "용역 대금", "총 금액", "대금", "금액")
    + r"[^\n]{0,15}?(?:금\s*)?([0-9일이삼사오육칠팔구십백천만억조\s]{1,25}?)\s*원"
)

_KO_DIGITS = {"일": 1, "이": 2, "삼": 3, "사": 4, "오": 5, "육": 6, "칠": 7, "팔": 8, "구": 9}
_KO_SMALL = {"십": 10, "백": 100, "천": 1000}
_KO_LARGE = {"만": 10_000, "억": 100_000_000, "조": 1_000_000_000_000}


def _parse_korean_amount(raw: str) -> str | None:
    """'일억', '삼백오십만', '1억 5천만' 같은 한글·혼합 금액 문자열을 원 단위 정수로 변환한다."""
    s = re.sub(r"\s+", "", raw)
    if not s or not any(ch in _KO_SMALL or ch in _KO_LARGE for ch in s):
        return None
    total = 0
    section = 0
    num = 0
    i = 0
    while i < len(s):
        ch = s[i]
        if ch.isdigit():
            j = i
            while j < len(s) and s[j].isdigit():
                j += 1
            num = int(s[i:j])
            i = j
            continue
        if ch in _KO_DIGITS:
            num = _KO_DIGITS[ch]
        elif ch in _KO_SMALL:
            section += (num or 1) * _KO_SMALL[ch]
            num = 0
        elif ch in _KO_LARGE:
            section += num
            total += (section or 1) * _KO_LARGE[ch]
            section = 0
            num = 0
        else:
            return None
        i += 1
    result = total + section + num
    return str(result) if result >= 1000 else None
DATE = r"(20\d{2})\s*[년.\-/]\s*(\d{1,2})\s*[월.\-/]\s*(\d{1,2})\s*일?"
# 최종 납기: "최종 납품일은 …", "최종 산출물은 2026년 12월 4일까지 전달한다"
DUE = re.compile(
    r"(?:최\s*종\s*)?"
    + _spaced("납품", "납기", "인도", "산출물", "결과물", "납품물", "제출", "완료")
    + r"\s*(?:일|기한|일정|일자)?[^0-9\n]{0,20}"
    + DATE
)
# 대안: 계약 기간의 끝 날짜 ("계약 기간은 2026년 11월 16일부터 2026년 12월 4일까지")
PERIOD_END = re.compile(
    _spaced("계약 기간", "용역 기간", "수행 기간") + r"[^\n]{0,40}?" + DATE + r"[^\n]{0,8}?" + DATE
)
# 단계 이름과 비율 사이에 다른 말이 끼어도 된다: "선금은 총 계약 금액의 50%인"
# "계약 금액의 300%" 같은 문장이 "계약금"으로 오인식되지 않도록 뒤에 "액"이 붙는 경우는 제외한다.
STAGE_RATIO = re.compile(
    "("
    + _spaced("선급금", "선금", "계약금", "착수금", "중도금", "잔금")
    + r")(?!\s*액)(?:(?![+−-]\d)[^0-9%\n]){0,20}?([+−-]?\d+(?:\.\d+)?)\s*%"
)
REVISION = re.compile(_spaced("수정") + r"\s*(?:횟수|요청)?[^0-9\n]{0,10}(\d{1,2})\s*회")

STAGE_NAMES = {"선급금": "선금", "계약금": "선금", "착수금": "선금"}


def _iso(y: str, m: str, d: str) -> str | None:
    try:
        return date(int(y), int(m), int(d)).isoformat()
    except ValueError:
        return None


# 쉼표·가운뎃점으로 나누되 금액 안의 쉼표(500,000)는 나누지 않는다
TERM_PARTS = re.compile(r"(?<!\d),|,(?!\d)|[·ㆍ]")
NUMBERING = re.compile(r"^\s*(?:\(?\d{1,2}[.)]|[①-⑳]|[-•])\s*")
PAY_CLAUSE = re.compile(r"^\s*(.*?)\s*(?:에|까지)?\s*(?:지급|지불|입금)")
COLON_CLAUSE = re.compile(r"^\s*\)?\s*[:：]\s*(.+)$")
TRAILING_AMOUNT_PAREN = re.compile(r"\s*\([^)]*(?:원|₩|￦)[^)]*\)\s*$")
MAX_REQUIREMENT_CHARS = 30
FULL_PAYMENT = re.compile(r"^\s*(.*?)\s*전\s*액\s*(?:지\s*급|지\s*불|입\s*금)(?:한다|합니다)?[.!]?\s*$")


def _stage_terms(text: str) -> list[tuple[str, str, Decimal]]:
    """한 줄에서 단계 이름, 지급 문구, 부호를 포함한 비율을 찾는다.

    "계약 체결 후 선금 50%, 검수 완료 후 잔금 50%를 지급한다." → 요건이 단계 앞에 있다.
    "선금은 총 계약 금액의 50%인 500,000원으로 하며, 계약 체결일로부터 3영업일 이내에 지급한다."
    → 요건이 단계 뒤의 지급 문구에 있다.
    "선급금 (30%): 계약 체결 후 7일 이내 (금 3,000만 원)" → 콜론 뒤 요건을 가져온다.
    """
    parts = TERM_PARTS.split(text)
    terms: list[tuple[str, str, Decimal]] = []
    for i, part in enumerate(parts):
        last = 0
        for m in STAGE_RATIO.finditer(part):
            requirement = NUMBERING.sub("", part[last : m.start()]).strip(" .:;")
            last = m.end()
            if not requirement:
                if colon := COLON_CLAUSE.match(part[m.end() :]):
                    requirement = TRAILING_AMOUNT_PAREN.sub("", colon.group(1)).strip(" .:;")
            if not requirement:
                # 같은 줄 뒤쪽의 "… 이내에 지급한다"에서 요건을 가져온다
                for later in parts[i + 1 :]:
                    if STAGE_RATIO.search(later):
                        break
                    if clause := PAY_CLAUSE.search(later):
                        requirement = clause.group(1).strip(" .:;")
                        break
            if len(requirement) > MAX_REQUIREMENT_CHARS:
                requirement = ""
            pct = Decimal(re.sub(r"\s+", "", m.group(2)).replace("−", "-"))
            name = re.sub(r"\s+", "", m.group(1))
            name = STAGE_NAMES.get(name, name)
            pct_text = f"{pct.normalize():f}"
            terms.append((name, f"{requirement} {name} {pct_text}%".strip(), pct))
    return terms


def _payment_terms(text: str) -> str | None:
    """한 줄의 지급 조건 (요건 포함). 여러 줄에 걸친 경우는 find_fields가 모은다."""
    terms = _stage_terms(text)
    if not any(0 < ratio <= 100 for _, _, ratio in terms):
        return None
    return " · ".join(term for _, term, _ in terms)


def find_fields(lines: Sequence[TextLine]) -> list[FieldCandidate]:
    found: dict[str, FieldCandidate] = {}
    period_end: FieldCandidate | None = None
    full_payment: FieldCandidate | None = None
    stages: dict[str, tuple[str, Decimal]] = {}
    stage_block: str | None = None

    for line in lines:
        text = line.text
        if "contract_amount" not in found:
            if m := AMOUNT.search(text):
                found["contract_amount"] = FieldCandidate(
                    "contract_amount", m.group(1).replace(",", ""), line.key
                )
            elif m := AMOUNT_KO.search(text):
                if parsed := _parse_korean_amount(m.group(1)):
                    found["contract_amount"] = FieldCandidate("contract_amount", parsed, line.key)
        if "final_due_date" not in found and (m := DUE.search(text)):
            if iso := _iso(*m.group(1, 2, 3)):
                found["final_due_date"] = FieldCandidate("final_due_date", iso, line.key)
        if period_end is None and (m := PERIOD_END.search(text)):
            if iso := _iso(*m.group(4, 5, 6)):
                period_end = FieldCandidate("final_due_date", iso, line.key)
        if full_payment is None and FULL_PAYMENT.fullmatch(text):
            full_payment = FieldCandidate("payment_terms", text.strip(), line.key)
        for name, term, ratio in _stage_terms(text):
            if not (0 < ratio <= 100):
                continue
            if name not in stages:
                stages[name] = (term, ratio)
                stage_block = stage_block or line.key
        if "revision_count" not in found and (m := REVISION.search(text)):
            found["revision_count"] = FieldCandidate("revision_count", f"{int(m.group(1))}회", line.key)

    # 납품 문장이 없으면 계약 기간의 끝 날짜를 후보로 (사용자가 원문으로 확인)
    if "final_due_date" not in found and period_end is not None:
        found["final_due_date"] = period_end
    if stage_block and any(0 < ratio <= 100 for _, ratio in stages.values()):
        found["payment_terms"] = FieldCandidate(
            "payment_terms", " · ".join(term for term, _ in stages.values()), stage_block
        )
    elif not stages and full_payment is not None:
        found["payment_terms"] = full_payment
    return [found[k] for k in FIELD_KEYS if k in found]
