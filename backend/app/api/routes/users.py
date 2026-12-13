import struct
import uuid
from io import BytesIO
from pathlib import Path

from fastapi import APIRouter, Depends, File, Response, UploadFile
from PIL import Image, UnidentifiedImageError
from sqlalchemy import distinct, func, select, update
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_session_token
from app.core.audit import record_audit
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import decrypt_secret, encrypt_secret, hash_password, token_digest, verify_password
from app.core.storage import user_storage_bytes
from app.core.url_safety import validate_api_base
from app.db.models import (
    Attachment,
    ClientProjectLink,
    Project,
    StoredFile,
    User,
    UserSession,
    WorkspaceMember,
)
from app.db.session import get_db
from app.schemas.users import LlmModelCreate, PasswordChangeIn, ResidentNumberOut, UserOut, UserUpdate

router = APIRouter(prefix="/users", tags=["users"])

# null로 비울 수 없는 필드
_REQUIRED_FIELDS = {"name", "job_type", "default_llm_mode", "preferred_mode"}

# 프로필 사진: JPG/PNG만, 2MB·4천만 화소까지
_AVATAR_MAX_BYTES = 2 * 1024 * 1024
_AVATAR_MAX_PIXELS = 40_000_000
_AVATAR_MEDIA_TYPES = {"PNG": "image/png", "JPEG": "image/jpeg"}


def _sync_active_llm_fields(user: User) -> None:
    """llm_models 목록에서 모드별 활성 모델을 기존 컬럼과 동기화한다."""
    models = [dict(m) for m in (user.llm_models or []) if isinstance(m, dict)]
    for mode, prefix in (("commercial", "commercial_llm"), ("local", "local_llm")):
        mode_items = [m for m in models if m.get("mode") == mode]
        active = next((m for m in mode_items if m.get("is_active")), mode_items[0] if mode_items else None)
        if active is not None:
            for m in models:
                if m.get("mode") == mode:
                    m["is_active"] = m.get("id") == active.get("id")
            setattr(user, f"{prefix}_model", active.get("model"))
            setattr(user, f"{prefix}_api_base", active.get("api_base"))
            setattr(user, f"{prefix}_api_key", active.get("api_key"))
        else:
            setattr(user, f"{prefix}_model", None)
            setattr(user, f"{prefix}_api_base", None)
            setattr(user, f"{prefix}_api_key", None)
    user.llm_models = models


@router.get("/me", response_model=UserOut)
def read_me(user: User = Depends(get_current_user)) -> User:
    return user


def _avatar_path(user: User) -> Path:
    return Path(get_settings().storage_root) / "avatars" / str(user.id)


def _avatar_media_type(data: bytes) -> str:
    for signature, media_type in ((b"\x89PNG\r\n\x1a\n", "image/png"), (b"\xff\xd8\xff", "image/jpeg")):
        if data.startswith(signature):
            return media_type
    raise AppError(404, "not_found", "profile image not found")


def _check_avatar_image(data: bytes) -> None:
    """사진을 실제로 열어 보고 손상되었거나 JPG/PNG가 아니면 거부한다."""
    try:
        with Image.open(BytesIO(data)) as image:
            if image.format not in _AVATAR_MEDIA_TYPES:
                raise AppError(422, "invalid_avatar", "JPG 또는 PNG 사진을 올려 주세요.")
            if image.width * image.height > _AVATAR_MAX_PIXELS:
                raise AppError(422, "invalid_avatar", "사진이 너무 큽니다. 더 작은 사진을 올려 주세요.")
            image.verify()
        with Image.open(BytesIO(data)) as image:
            image.load()
    except AppError:
        raise
    except Image.DecompressionBombError:
        raise AppError(422, "invalid_avatar", "사진이 너무 큽니다. 더 작은 사진을 올려 주세요.") from None
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, struct.error):
        raise AppError(
            422, "invalid_avatar", "사진 파일이 손상되었습니다. 다른 JPG 또는 PNG 사진을 올려 주세요."
        ) from None


@router.get("/me/avatar")
def read_avatar(user: User = Depends(get_current_user)) -> Response:
    path = _avatar_path(user)
    # 존재 확인과 열기를 따로 하지 않고 한 번만 읽어, 읽는 중 삭제돼도 500이 나지 않게 한다
    try:
        with path.open("rb") as stored:
            data = stored.read(_AVATAR_MAX_BYTES + 1)
    except FileNotFoundError:
        raise AppError(404, "not_found", "profile image not found") from None
    if len(data) > _AVATAR_MAX_BYTES:
        raise AppError(404, "not_found", "profile image not found")
    return Response(
        data,
        media_type=_avatar_media_type(data),
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.put("/me/avatar", status_code=204, response_class=Response)
async def update_avatar(file: UploadFile = File(...), user: User = Depends(get_current_user)) -> None:
    data = await file.read(_AVATAR_MAX_BYTES + 1)
    if len(data) > _AVATAR_MAX_BYTES:
        raise AppError(413, "avatar_too_large", "사진은 2MB 이하로 올려 주세요.")
    _check_avatar_image(data)
    path = _avatar_path(user)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f"{path.name}-{uuid.uuid4().hex}.tmp")
    try:
        temporary.write_bytes(data)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


@router.delete("/me/avatar", status_code=204, response_class=Response)
def delete_avatar(user: User = Depends(get_current_user)) -> None:
    _avatar_path(user).unlink(missing_ok=True)


@router.get("/me/plan-usage")
def plan_usage(
    workspace: uuid.UUID | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, object]:
    """요금제 화면에 보여 줄 실제 사용량. 남의 작업공간·다른 사람 파일은 세지 않는다."""
    if workspace is not None:
        is_owner = db.scalar(
            select(func.count())
            .select_from(WorkspaceMember)
            .where(
                WorkspaceMember.workspace_id == workspace,
                WorkspaceMember.user_id == user.id,
                WorkspaceMember.role == "owner",
            )
        )
        if not is_owner:
            raise AppError(404, "not_found", "workspace not found")
        projects = db.scalar(
            select(func.count(distinct(Project.id)))
            .join(ClientProjectLink, ClientProjectLink.project_id == Project.id)
            .where(ClientProjectLink.workspace_id == workspace, Project.status == "active")
        )
        seats = db.scalar(
            select(func.count()).select_from(WorkspaceMember).where(WorkspaceMember.workspace_id == workspace)
        )
        return {"projects": int(projects or 0), "seats": int(seats or 0)}

    owned = (StoredFile.owner_id == user.id, StoredFile.deleted_at.is_(None))
    project_id = (
        select(Attachment.project_id)
        .where(Attachment.file_id == StoredFile.id, Attachment.owner_id == user.id)
        .order_by(Attachment.created_at)
        .limit(1)
        .scalar_subquery()
    )
    largest = db.execute(
        select(StoredFile.original_name, StoredFile.size_bytes, project_id)
        .where(*owned)
        .order_by(StoredFile.size_bytes.desc(), StoredFile.id)
        .limit(10)
    )
    used = user_storage_bytes(db, user.id)
    projects = db.scalar(
        select(func.count(Project.id)).where(Project.owner_id == user.id, Project.status == "active")
    )
    return {
        "projects": int(projects or 0),
        "used": used,
        "limit": get_settings().max_user_storage_mb * 1024 * 1024,
        "files": [{"name": name, "size": size, "project": pid} for name, size, pid in largest],
    }


@router.get("/me/resident-number", response_model=ResidentNumberOut)
def read_resident_number(
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """암호화 저장된 주민등록번호를 복호화해 단건 조회한다. 캐시 금지 헤더와 감사 로그를 남긴다."""
    number = decrypt_secret(user.resident_number_encrypted) if user.resident_number_encrypted else None
    if not number or len(number) != 13 or not number.isdigit():
        raise AppError(404, "not_found", "resident number not found")
    record_audit(
        db,
        actor_id=user.id,
        action="user.read_resident_number",
        target_type="user",
        target_id=user.id,
    )
    db.commit()
    response.headers["Cache-Control"] = "no-store, private"
    response.headers["Pragma"] = "no-cache"
    return {"resident_number": number}


@router.delete("/me/resident-number", status_code=204, response_class=Response)
def delete_resident_number(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    if user.resident_number_encrypted is not None:
        user.resident_number_encrypted = None
        record_audit(
            db,
            actor_id=user.id,
            action="user.delete_resident_number",
            target_type="user",
            target_id=user.id,
        )
        db.commit()


@router.post("/me/llm-models", response_model=UserOut, status_code=201)
def add_llm_model(
    body: LlmModelCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> User:
    model_str = body.model.strip()
    if not model_str:
        raise AppError(422, "validation_error", "model is required", {"fields": ["model"]})
    api_base = validate_api_base(body.api_base, mode=body.mode)
    api_key = encrypt_secret((body.api_key or "").strip() or None)

    existing = [dict(m) for m in (user.llm_models or []) if isinstance(m, dict)]
    for m in existing:
        if m.get("mode") == body.mode:
            m["is_active"] = False
    new_item = {
        "id": str(uuid.uuid4()),
        "mode": body.mode,
        "model": model_str,
        "api_base": api_base,
        "api_key": api_key,
        "is_active": True,
    }
    existing.append(new_item)
    user.llm_models = existing
    _sync_active_llm_fields(user)
    if user.default_llm_mode == "ask":
        user.default_llm_mode = body.mode
    db.commit()
    return user


@router.patch("/me/llm-models/{model_id}/activate", response_model=UserOut)
def activate_llm_model(
    model_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> User:
    existing = [dict(m) for m in (user.llm_models or []) if isinstance(m, dict)]
    target = next((m for m in existing if m.get("id") == model_id), None)
    if target is None:
        raise AppError(404, "not_found", "model not found")
    mode = target.get("mode")
    for m in existing:
        if m.get("mode") == mode:
            m["is_active"] = m.get("id") == model_id
    user.llm_models = existing
    _sync_active_llm_fields(user)
    db.commit()
    return user


@router.delete("/me/llm-models/{model_id}", response_model=UserOut)
def delete_llm_model(
    model_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> User:
    existing = [dict(m) for m in (user.llm_models or []) if isinstance(m, dict)]
    next_models = [m for m in existing if m.get("id") != model_id]
    if len(next_models) == len(existing):
        raise AppError(404, "not_found", "model not found")
    user.llm_models = next_models
    _sync_active_llm_fields(user)
    db.commit()
    return user


@router.patch("/me", response_model=UserOut)
def update_me(
    body: UserUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> User:
    changes = body.model_dump(exclude_unset=True)
    cleared = sorted(k for k, v in changes.items() if v is None and k in _REQUIRED_FIELDS)
    if cleared:
        raise AppError(422, "validation_error", "these fields cannot be empty", {"fields": cleared})
    has_resident_update = "resident_number" in changes
    resident_number = changes.pop("resident_number", None)
    if "issuer_email" in changes or "issuer_phone" in changes:
        next_email = (
            (changes["issuer_email"] or "").strip() or None
            if "issuer_email" in changes
            else user.issuer_email
        )
        next_phone = (
            (changes["issuer_phone"] or "").strip() or None
            if "issuer_phone" in changes
            else user.issuer_phone
        )
        changes["issuer_contact"] = next_email or next_phone
    elif "issuer_contact" in changes:
        contact = (changes["issuer_contact"] or "").strip()
        changes["issuer_email"] = contact if "@" in contact else None
        changes["issuer_phone"] = contact if contact and "@" not in contact else None
    if "commercial_llm_api_base" in changes:
        changes["commercial_llm_api_base"] = validate_api_base(
            changes["commercial_llm_api_base"], mode="commercial", field="commercial_llm_api_base"
        )
    if "local_llm_api_base" in changes:
        changes["local_llm_api_base"] = validate_api_base(
            changes["local_llm_api_base"], mode="local", field="local_llm_api_base"
        )
    if "job_type" in changes:
        db.scalar(select(User).where(User.id == user.id).with_for_update())
    if has_resident_update:
        user.resident_number_encrypted = encrypt_secret(resident_number) if resident_number else None
        record_audit(
            db,
            actor_id=user.id,
            action="user.update_resident_number" if resident_number else "user.delete_resident_number",
            target_type="user",
            target_id=user.id,
        )
    for field, value in changes.items():
        if isinstance(value, str):
            stripped = value.strip()
            cleaned = stripped or None if field not in _REQUIRED_FIELDS else stripped
            if field in ("commercial_llm_api_key", "local_llm_api_key"):
                cleaned = encrypt_secret(cleaned)
            setattr(user, field, cleaned)
        else:
            setattr(user, field, value)

    llm_touched = [
        mode
        for mode, prefix in (("commercial", "commercial_llm"), ("local", "local_llm"))
        if any(f"{prefix}_{suffix}" in changes for suffix in ("model", "api_base", "api_key"))
    ]
    if llm_touched:
        models = [dict(m) for m in (user.llm_models or []) if isinstance(m, dict)]
        for mode in llm_touched:
            prefix = f"{mode}_llm"
            mode_items = [m for m in models if m.get("mode") == mode]
            active = next(
                (m for m in mode_items if m.get("is_active")),
                mode_items[0] if mode_items else None,
            )
            if active is not None:
                if f"{prefix}_model" in changes:
                    active["model"] = getattr(user, f"{prefix}_model") or ""
                if f"{prefix}_api_base" in changes:
                    active["api_base"] = getattr(user, f"{prefix}_api_base")
                if f"{prefix}_api_key" in changes:
                    active["api_key"] = getattr(user, f"{prefix}_api_key")
                if not (active.get("model") or active.get("api_base") or active.get("api_key")):
                    models = [m for m in models if m.get("id") != active.get("id")]
            else:
                model_val = getattr(user, f"{prefix}_model")
                base_val = getattr(user, f"{prefix}_api_base")
                key_val = getattr(user, f"{prefix}_api_key")
                if model_val or base_val or key_val:
                    models.append(
                        {
                            "id": str(uuid.uuid4()),
                            "mode": mode,
                            "model": model_val or "",
                            "api_base": base_val,
                            "api_key": key_val,
                            "is_active": True,
                        }
                    )
        user.llm_models = models
        _sync_active_llm_fields(user)

    db.commit()
    return user


@router.patch("/me/password", status_code=204)
def change_password(
    body: PasswordChangeIn,
    user: User = Depends(get_current_user),
    current_token: str | None = Depends(get_session_token),
    db: Session = Depends(get_db),
) -> None:
    """비밀번호 변경. 현재 비밀번호를 확인하고, 이 요청에 쓴 세션만 남긴 채 다른 세션은 무효화한다."""
    if not verify_password(user.password_hash, body.current_password):
        raise AppError(422, "wrong_password", "the current password is incorrect")
    if body.current_password == body.new_password:
        raise AppError(422, "same_password", "the new password must be different from the current one")

    user.password_hash = hash_password(body.new_password)
    if current_token:
        db.execute(
            update(UserSession)
            .where(
                UserSession.user_id == user.id,
                UserSession.token_hash != token_digest(current_token),
                UserSession.revoked_at.is_(None),
            )
            .values(revoked_at=func.now())
        )
    db.commit()
