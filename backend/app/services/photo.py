"""사진가 기능: 파일 번호 셀렉, 촬영일 기준 일정."""

import mimetypes
import os
import re
import uuid
from datetime import date, timedelta
from uuid import UUID

from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError, not_found
from app.core.file_validation import validate_attachment_bytes
from app.core.storage import FileStorage, FileTooLargeError, enforce_user_storage_quota
from app.db.models import PhotoSelection, PhotoSourceCatalog, Project, StoredFile, Task
from app.schemas.sharing import SelectionOut, SelectionPreview, SelectionState

PHOTO_JOB = "photography"
PREVIEW_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
MAX_PREVIEW_BYTES = 5 * 1024 * 1024
MAX_PREVIEW_BATCH = 60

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


def _public_catalog_entry(item: dict) -> dict:
    return {
        "id": item["id"],
        "source": item["source"],
        "filename": item["filename"],
        "number": item.get("number"),
        "has_preview": bool(item.get("preview_file_id")),
        "preview_size_bytes": item.get("preview_size_bytes"),
    }


def catalog_files(db: Session, project_id: UUID) -> list[dict]:
    row = db.get(PhotoSourceCatalog, project_id)
    return [_public_catalog_entry(item) for item in row.files] if row else []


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
        {(item["source"].casefold(), item["filename"].casefold()): item for item in row.files}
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
        prev = previous.get(key)
        entry: dict = dict(
            id=prev["id"] if prev else str(uuid.uuid4()),
            source=source,
            filename=filename,
            number=int(number_match.group(1)) if number_match else None,
        )
        if prev and prev.get("preview_file_id"):
            entry["preview_file_id"] = prev["preview_file_id"]
            if prev.get("preview_size_bytes") is not None:
                entry["preview_size_bytes"] = prev["preview_size_bytes"]
        files.append(entry)
    if row is None:
        row = PhotoSourceCatalog(project_id=project.id, files=files)
        db.add(row)
    else:
        row.files = files
    return [_public_catalog_entry(item) for item in files]


def attach_preview_files(
    db: Session,
    project: Project,
    user_id: UUID,
    source_name: str,
    uploads: list[UploadFile],
    storage: FileStorage,
) -> tuple[list[dict], list[str]]:
    """경량 미리보기 이미지를 저장하고 사진 카탈로그 항목에 연결한다.

    같은 카메라·폴더와 파일명(또는 확장자를 뺀 동일 이름)이 이미 있으면 기존 항목에 미리보기만 연결하고,
    없으면 새 카탈로그 항목으로 자동 추가한다.
    """
    if project.job_type != PHOTO_JOB:
        raise AppError(409, "selection_not_available", "사진 프로젝트에서만 미리보기 사진을 올릴 수 있습니다")
    if not uploads or len(uploads) > MAX_PREVIEW_BATCH:
        raise _invalid(
            f"미리보기 사진은 한 번에 1~{MAX_PREVIEW_BATCH}장까지 올릴 수 있습니다",
            "preview_batch_size",
        )

    clean_source = source_name.strip().replace("\\", "/").strip("/") or "원본"
    if len(clean_source) > 120:
        raise _invalid("카메라·폴더 이름이 너무 깁니다", "invalid_source")

    row = db.scalar(
        select(PhotoSourceCatalog).where(PhotoSourceCatalog.project_id == project.id).with_for_update()
    )
    entries: list[dict] = [dict(item) for item in row.files] if row else []
    new_keys: list[str] = []
    replaced_keys: list[str] = []

    try:
        for upload in uploads:
            raw_name = os.path.basename((upload.filename or "").replace("\\", "/")).strip()[:200]
            if not raw_name or raw_name in (".", ".."):
                raise _invalid("올바른 이미지 파일명이 필요합니다", "invalid_preview_name")
            ext = os.path.splitext(raw_name)[1].lower()
            if ext not in PREVIEW_EXTENSIONS:
                raise AppError(422, "file_type_not_allowed", "미리보기 사진은 JPG, PNG, WebP만 지원합니다")

            head = upload.file.read(4096)
            upload.file.seek(0)
            validate_attachment_bytes(ext, head)

            try:
                stored = storage.put(user_id, upload.file, MAX_PREVIEW_BYTES)
            except FileTooLargeError as exc:
                raise AppError(413, "file_too_large", "미리보기 이미지가 5MB를 넘습니다") from exc
            new_keys.append(stored.object_key)
            enforce_user_storage_quota(db, user_id, stored.size_bytes)

            mime = mimetypes.guess_type(raw_name)[0] or "image/jpeg"
            file_row = StoredFile(
                owner_id=user_id,
                storage_kind=stored.storage_kind,
                object_key=stored.object_key,
                size_bytes=stored.size_bytes,
                sha256=stored.sha256,
                mime_type=mime,
                original_name=raw_name,
            )
            db.add(file_row)
            db.flush()

            stem = os.path.splitext(raw_name)[0].casefold()
            target = next(
                (
                    item
                    for item in entries
                    if item["source"].casefold() == clean_source.casefold()
                    and item["filename"].casefold() == raw_name.casefold()
                ),
                None,
            )
            if target is None:
                target = next(
                    (
                        item
                        for item in entries
                        if item["source"].casefold() == clean_source.casefold()
                        and os.path.splitext(item["filename"])[0].casefold() == stem
                    ),
                    None,
                )

            if target is not None:
                old_file_id = target.get("preview_file_id")
                if old_file_id:
                    old_stored = db.get(StoredFile, UUID(str(old_file_id)))
                    if old_stored is not None:
                        replaced_keys.append(old_stored.object_key)
                        db.delete(old_stored)
                target["preview_file_id"] = str(file_row.id)
                target["preview_size_bytes"] = stored.size_bytes
            else:
                if len(entries) >= MAX_SHOTS:
                    raise _invalid("원본 파일은 최대 2000개까지 등록할 수 있습니다", "catalog_size")
                number_match = _SOURCE_NUMBER.search(raw_name)
                if number_match and int(number_match.group(1)) > MAX_NUMBER:
                    raise _invalid("파일 번호가 너무 큽니다", "number_too_large")
                entries.append(
                    {
                        "id": str(uuid.uuid4()),
                        "source": clean_source,
                        "filename": raw_name,
                        "number": int(number_match.group(1)) if number_match else None,
                        "preview_file_id": str(file_row.id),
                        "preview_size_bytes": stored.size_bytes,
                    }
                )

        if row is None:
            row = PhotoSourceCatalog(project_id=project.id, files=entries)
            db.add(row)
        else:
            row.files = entries
        db.flush()
    except Exception:
        for key in new_keys:
            storage.delete(key)
        raise

    return [_public_catalog_entry(item) for item in entries], replaced_keys


def get_preview_file(db: Session, project_id: UUID, source_id: UUID) -> StoredFile:
    row = db.get(PhotoSourceCatalog, project_id)
    if row is None:
        raise not_found("file")
    entry = next((item for item in row.files if str(item.get("id")) == str(source_id)), None)
    if entry is None or not entry.get("preview_file_id"):
        raise not_found("file")
    stored = db.get(StoredFile, UUID(str(entry["preview_file_id"])))
    if stored is None or not stored.mime_type.startswith("image/"):
        raise not_found("file")
    return stored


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
