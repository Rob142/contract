"""사진가 기능: 파일 번호 셀렉, 촬영일 기준 일정."""

import re
import uuid
from datetime import date, timedelta
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.db.models import PhotoSelection, PhotoSourceCatalog, Project, Task
from app.schemas.sharing import SelectionOut, SelectionPreview, SelectionState

PHOTO_JOB = "photography"

# 사진 기본 단계의 촬영일 기준 마감 (촬영일로부터 며칠 뒤, 음수는 며칠 전)
PHOTO_TEMPLATE_OFFSETS: dict[str, int] = {
    "촬영 협의": -7,
    "촬영": 0,
    "보정·검수": 10,
    "최종 납품": 14,
}

MAX_SHOTS = 2000  # 한 번에 받는 셀렉 번호 수
MAX_RANGE = 1000  # "10-25" 같은 범위 하나의 최대 길이
MAX_NUMBER = 9_999_999

_RANGE = re.compile(r"^\D*?(\d+)\s*[-~]\s*\D*?(\d+)\D*$")
_DIGITS = re.compile(r"\d+")
_SPLIT = re.compile(r"[,\s;/]+")
_SOURCE_NUMBER = re.compile(r"(\d+)(?=\.[^.]+$)")


def _invalid(message: str, detail: str) -> AppError:
    return AppError(422, "invalid_selection", message, {"reason": detail})


def parse_shot_numbers(raw: str) -> list[int]:
    """붙여 넣은 셀렉 목록을 파일 번호 목록으로 바꾼다.

    - 쉼표·공백·줄바꿈으로 나눈다: "3, 17 22\\n45"
    - 파일명이면 마지막 숫자를 번호로 본다: "IMG_0234.jpg" → 234, "DSC01234.ARW" → 1234
    - 범위를 펼친다: "10-12", "IMG_0010~IMG_0012" → 10, 11, 12
    중복을 빼고 오름차순으로 돌려준다.
    """
    numbers: set[int] = set()
    # "10 - 12"처럼 범위 기호 양옆의 공백을 붙여야 범위 하나로 읽힌다
    joined = re.sub(r"\s*([-~])\s*", r"\1", raw.strip())
    for token in _SPLIT.split(joined):
        if not token:
            continue
        if m := _RANGE.match(token):
            start, end = int(m.group(1)), int(m.group(2))
            if start > end:
                start, end = end, start
            if end - start + 1 > MAX_RANGE:
                raise _invalid("range is too large", "range_too_large")
            numbers.update(range(start, end + 1))
        else:
            digits = _DIGITS.findall(token)
            if not digits:
                continue  # "사진", "번" 같은 말은 건너뛴다
            numbers.add(int(digits[-1]))
        if len(numbers) > MAX_SHOTS:
            raise _invalid("too many numbers", "too_many")
    if not numbers:
        raise _invalid("no file numbers found", "empty")
    if max(numbers) > MAX_NUMBER:
        raise _invalid("file number is too large", "number_too_large")
    return sorted(numbers)


def catalog_files(db: Session, project_id: UUID) -> list[dict]:
    row = db.get(PhotoSourceCatalog, project_id)
    return list(row.files) if row else []


def save_catalog(db: Session, project: Project, raw: str) -> list[dict]:
    if project.job_type != PHOTO_JOB:
        raise AppError(409, "selection_not_available", "사진 프로젝트에서만 원본 목록을 등록할 수 있습니다")
    lines = [line.strip().replace("\\", "/") for line in raw.splitlines() if line.strip()]
    if not lines or len(lines) > MAX_SHOTS:
        raise _invalid("원본 파일은 1~2000개를 등록할 수 있습니다", "catalog_size")
    row = db.scalar(
        select(PhotoSourceCatalog).where(PhotoSourceCatalog.project_id == project.id).with_for_update()
    )
    previous = (
        {(item["source"].casefold(), item["filename"].casefold()): item["id"] for item in row.files}
        if row
        else {}
    )
    seen: set[tuple[str, str]] = set()
    files: list[dict] = []
    for line in lines:
        source, filename = line.rsplit("/", 1) if "/" in line else ("원본", line)
        source, filename = source.strip(), filename.strip()
        if not source or not filename or len(line) > 500 or filename in (".", ".."):
            raise _invalid("원본 파일명과 카메라·폴더명을 확인하세요", "invalid_catalog_file")
        key = (source.casefold(), filename.casefold())
        if key in seen:
            raise _invalid("같은 카메라·폴더에 중복된 파일명이 있습니다", "duplicate_catalog_file")
        seen.add(key)
        number_match = _SOURCE_NUMBER.search(filename)
        if number_match and int(number_match.group(1)) > MAX_NUMBER:
            raise _invalid("파일 번호가 너무 큽니다", "number_too_large")
        files.append(
            dict(
                id=previous.get(key) or str(uuid.uuid4()),
                source=source,
                filename=filename,
                number=int(number_match.group(1)) if number_match else None,
            )
        )
    if row is None:
        row = PhotoSourceCatalog(project_id=project.id, files=files)
        db.add(row)
    else:
        row.files = files
    return files


def _tokens(raw: str) -> list[str]:
    tokens: list[str] = []
    for line in raw.splitlines():
        for part in re.split(r"[,;]+", line):
            part = part.strip()
            if not part:
                continue
            # Preserve filenames containing spaces; plain number lists may use whitespace.
            tokens.extend(part.split() if "." not in part and "/" not in part else [part])
    return tokens


def resolve_selection(db: Session, project: Project, raw: str) -> SelectionPreview:
    if project.job_type != PHOTO_JOB:
        raise AppError(409, "selection_not_available", "photo selection is only for photography projects")
    catalog = catalog_files(db, project.id)
    if not catalog:
        return SelectionPreview.model_validate(
            dict(files=[], issues=[dict(token="", reason="catalog_missing")], count=0, over=0, valid=False)
        )
    selected: list[dict] = []
    seen: set[str] = set()
    issues: list[dict] = []
    tokens = _tokens(raw)
    if not tokens or len(tokens) > MAX_SHOTS:
        return SelectionPreview.model_validate(
            dict(files=[], issues=[dict(token="", reason="invalid")], count=0, over=0, valid=False)
        )
    for token in tokens:
        joined = re.sub(r"\s*([-~])\s*", r"\1", token)
        m = _RANGE.match(joined)
        if m:
            start, end = sorted((int(m.group(1)), int(m.group(2))))
            if end - start + 1 > MAX_RANGE or end > MAX_NUMBER:
                issues.append(dict(token=token, reason="invalid"))
                continue
            values = [str(number) for number in range(start, end + 1)]
        else:
            values = [token]
        for value in values:
            normalized = value.replace("\\", "/").casefold()
            exact = [
                f
                for f in catalog
                if normalized in (f["filename"].casefold(), f"{f['source']}/{f['filename']}".casefold())
            ]
            if not exact:
                exact = [
                    f for f in catalog
                    if normalized in (
                        f["filename"].rsplit(".", 1)[0].casefold(),
                        f"{f['source']}/{f['filename'].rsplit('.', 1)[0]}".casefold(),
                    )
                ]
            if exact:
                candidates = exact
            else:
                digits = _DIGITS.findall(value)
                if not digits or not re.fullmatch(r"\d+", value):
                    issues.append(dict(token=value, reason="unregistered"))
                    continue
                candidates = [f for f in catalog if f["number"] == int(value)]
            if not candidates:
                issues.append(dict(token=value, reason="unregistered"))
            elif len(candidates) > 1:
                issues.append(
                    dict(
                        token=value,
                        reason="ambiguous",
                        candidates=[f"{f['source']}/{f['filename']}" for f in candidates],
                    )
                )
            elif candidates[0]["id"] in seen:
                issues.append(dict(token=value, reason="duplicate"))
            else:
                selected.append(candidates[0])
                seen.add(candidates[0]["id"])
    over = max(len(selected) - project.included_shots, 0) if project.included_shots is not None else 0
    return SelectionPreview.model_validate(
        dict(
            files=selected, issues=issues, count=len(selected), over=over, valid=bool(selected) and not issues
        )
    )


# ---------------------------------------------------------------- 셀렉
def _selection_out(row: PhotoSelection) -> SelectionOut:
    return SelectionOut(
        id=row.id,
        requester_name=row.requester_name,
        numbers=list(row.numbers),
        files=list(row.files),
        count=len(row.files) if row.files else len(row.numbers),
        note=row.note,
        created_at=row.created_at,
    )


def selection_state(db: Session, project: Project, *, with_history: bool) -> SelectionState:
    rows = (
        db.execute(
            select(PhotoSelection)
            .where(PhotoSelection.project_id == project.id)
            .order_by(PhotoSelection.created_at.desc(), PhotoSelection.id.desc())
            .limit(20 if with_history else 1)
        )
        .scalars()
        .all()
    )
    current = _selection_out(rows[0]) if rows else None
    included = project.included_shots
    over = max(current.count - included, 0) if current is not None and included is not None else 0
    return SelectionState(
        included=included,
        current=current,
        over=over,
        history=[_selection_out(r) for r in rows[1:]] if with_history else [],
    )


def add_selection(
    db: Session,
    project_id: UUID,
    raw: str,
    requester_name: str,
    note: str | None,
    expected_file_ids: list[UUID] | None = None,
    confirm_overage: bool = False,
) -> PhotoSelection:
    project = db.execute(select(Project).where(Project.id == project_id)).scalar_one()
    if project.job_type != PHOTO_JOB:
        raise AppError(409, "selection_not_available", "photo selection is only for photography projects")
    db.scalar(
        select(PhotoSourceCatalog).where(PhotoSourceCatalog.project_id == project_id).with_for_update()
    )
    row = PhotoSelection(
        project_id=project_id,
        requester_name=requester_name,
        numbers=[],
        files=[],
        note=(note or "").strip() or None,
    )
    preview = resolve_selection(db, project, raw)
    if not preview.valid:
        raise AppError(
            422,
            "invalid_selection",
            "등록된 원본 파일과 셀렉 내용을 대조해 주세요",
            {"issues": [issue.model_dump() for issue in preview.issues]},
        )
    if expected_file_ids is not None and [str(file_id) for file_id in expected_file_ids] != [
        str(item.id) for item in preview.files
    ]:
        raise AppError(409, "selection_catalog_changed", "원본 목록이 바뀌었습니다. 다시 대조해 주세요")
    if preview.over and not confirm_overage:
        raise AppError(409, "selection_overage_unconfirmed", "포함 컷을 초과한 셀렉을 확인해 주세요")
    row.files = [item.model_dump(mode="json") for item in preview.files]
    row.numbers = [item.number for item in preview.files if item.number is not None]
    db.add(row)
    db.flush()
    return row


# ---------------------------------------------------------------- 촬영일 기준 일정
def shoot_due(shoot_date: date | None, offset: int | None) -> date | None:
    if shoot_date is None or offset is None:
        return None
    return shoot_date + timedelta(days=offset)


def sync_shoot_schedule(db: Session, project: Project) -> int:
    """촬영일 기준 작업의 마감일을 촬영일에 맞춘다. 바꾼 작업 수를 돌려준다.

    촬영일이 비어 있으면 마감일은 그대로 둔다 (기준만 남겨 두고, 촬영일이 정해지면 다시 맞춘다).
    """
    if project.shoot_date is None:
        return 0
    tasks = (
        db.execute(select(Task).where(Task.project_id == project.id, Task.shoot_offset_days.is_not(None)))
        .scalars()
        .all()
    )
    changed = 0
    for task in tasks:
        if task.status == "done":
            continue
        due = shoot_due(project.shoot_date, task.shoot_offset_days)
        if task.due_date != due:
            task.due_date = due
            changed += 1
    return changed
