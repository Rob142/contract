import uuid

from fastapi import APIRouter, Depends, Response
from sqlalchemy import func, update
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_session_token
from app.core.errors import AppError
from app.core.security import decrypt_secret, encrypt_secret, hash_password, token_digest, verify_password
from app.core.url_safety import validate_api_base
from app.core.versioning import assert_version
from app.db.models import User, UserSession
from app.db.session import get_db
from app.schemas.users import LlmModelCreate, PasswordChangeIn, ResidentNumberOut, UserOut, UserUpdate

router = APIRouter(prefix="/users", tags=["users"])

# null로 비울 수 없는 필드
_REQUIRED_FIELDS = {"name", "job_type", "default_llm_mode"}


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


@router.get("/me/profiles/{profile_id}/resident-number", response_model=ResidentNumberOut)
def read_resident_number(
    profile_id: str, response: Response, user: User = Depends(get_current_user)
) -> dict[str, str]:
    profile = next((item for item in user.profiles_public if item.get("id") == profile_id), None)
    if not profile:
        raise AppError(404, "not_found", "profile not found")
    legacy = [item.get("resident_number_encrypted") for item in (user.profiles or [])
              if item.get("resident_number_encrypted")]
    encrypted = user.resident_number_encrypted or (legacy[0] if len(legacy) == 1 else None)
    number = decrypt_secret(encrypted) if encrypted else None
    if not number:
        raise AppError(404, "not_found", "resident number not found")
    response.headers["Cache-Control"] = "no-store, private"
    response.headers["Pragma"] = "no-cache"
    return {"resident_number": number}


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
    profiles = changes.pop("profiles", None)
    primary_id = changes.pop("primary_profile_id", None)
    profiles_version = changes.pop("profiles_version", None)
    if profiles is not None or primary_id is not None:
        if profiles is None or primary_id is None:
            raise AppError(422, "validation_error", "profiles and primary profile are required together")
        if profiles_version is None:
            raise AppError(422, "validation_error", "profile version is required")
        db.refresh(user, with_for_update=True)
        assert_version(user.updated_at, profiles_version)
        ids = [profile["id"] for profile in profiles]
        if len(ids) != len(set(ids)) or primary_id not in ids:
            raise AppError(422, "validation_error", "invalid profile selection")
        if (user.primary_profile_id or "default") not in ids:
            raise AppError(422, "validation_error", "the main profile cannot be deleted")
        if any(not profile["name"].strip() or not profile["label"].strip() for profile in profiles):
            raise AppError(422, "validation_error", "profile name and label are required")
        existing = {profile["id"]: profile for profile in user.profiles_public}
        stored_profiles = {profile["id"]: profile for profile in (user.profiles or [])}
        supplied_numbers = [
            profile.pop("resident_number") for profile in profiles if "resident_number" in profile
        ]
        if len(set(supplied_numbers)) > 1:
            raise AppError(422, "validation_error", "profiles must share one resident number")
        if supplied_numbers:
            user.resident_number_encrypted = encrypt_secret(supplied_numbers[0])
        for profile in profiles:
            previous_number = stored_profiles.get(profile["id"], {}).get("resident_number_encrypted")
            if previous_number and not supplied_numbers and not user.resident_number_encrypted:
                profile["resident_number_encrypted"] = previous_number
            for field in (
                "has_resident_number", "resident_first_six", "resident_seventh", "resident_number_conflict"
            ):
                profile.pop(field, None)
            if "issuer_email" not in profile and "issuer_phone" not in profile:
                previous = existing.get(profile["id"], {})
                if profile.get("issuer_contact") == previous.get("issuer_contact"):
                    profile["issuer_email"] = previous.get("issuer_email")
                    profile["issuer_phone"] = previous.get("issuer_phone")
                else:
                    contact = profile.get("issuer_contact") or ""
                    profile["issuer_email"] = contact if "@" in contact else None
                    profile["issuer_phone"] = contact if contact and "@" not in contact else None
            else:
                profile["issuer_contact"] = profile.get("issuer_email") or profile.get("issuer_phone")
            if "bank_account_holder" not in profile and profile["id"] in existing:
                profile["bank_account_holder"] = existing[profile["id"]].get("bank_account_holder")
            if "photo_data_url" not in profile and profile["id"] in existing:
                profile["photo_data_url"] = existing[profile["id"]].get("photo_data_url")
            if "profile_urls" not in profile and profile["id"] in existing:
                profile["profile_urls"] = existing[profile["id"]].get("profile_urls", [])
            if "issuer_display_name_auto" not in profile and profile["id"] in existing:
                previous = existing[profile["id"]]
                if profile.get("issuer_display_name") != previous.get("issuer_display_name"):
                    profile["issuer_display_name_auto"] = False
                else:
                    profile["issuer_display_name_auto"] = previous.get("issuer_display_name_auto")
        main = next(profile for profile in profiles if profile["id"] == primary_id)
        for field in (
            "name", "job_type", "issuer_name", "issuer_display_name", "issuer_contact",
            "bank_name", "bank_account", "bank_account_holder", "issuer_email", "issuer_phone",
        ):
            changes[field] = main[field]
        user.profiles = profiles
        user.primary_profile_id = primary_id
    elif "issuer_display_name" in changes and user.profiles:
        user.profiles = [
            {**profile, "issuer_display_name_auto": False}
            if profile.get("id") == user.primary_profile_id else profile
            for profile in user.profiles
        ]
    if (
        profiles is None
        and "issuer_contact" in changes
        and not ({"issuer_email", "issuer_phone"} & changes.keys())
    ):
        contact = changes["issuer_contact"] or ""
        changes["issuer_email"] = contact if "@" in contact else None
        changes["issuer_phone"] = contact if contact and "@" not in contact else None
    elif profiles is None and ({"issuer_email", "issuer_phone"} & changes.keys()):
        email = changes.get("issuer_email", user.issuer_email)
        phone = changes.get("issuer_phone", user.issuer_phone)
        changes["issuer_contact"] = email or phone
    cleared = sorted(k for k, v in changes.items() if v is None and k in _REQUIRED_FIELDS)
    if cleared:
        raise AppError(422, "validation_error", "these fields cannot be empty", {"fields": cleared})
    if "commercial_llm_api_base" in changes:
        changes["commercial_llm_api_base"] = validate_api_base(
            changes["commercial_llm_api_base"], mode="commercial", field="commercial_llm_api_base"
        )
    if "local_llm_api_base" in changes:
        changes["local_llm_api_base"] = validate_api_base(
            changes["local_llm_api_base"], mode="local", field="local_llm_api_base"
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
