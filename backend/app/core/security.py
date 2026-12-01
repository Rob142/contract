import base64
import hashlib
import logging
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from cryptography.fernet import Fernet, InvalidToken

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_SECRET_PREFIX = "enc:v1:"  # noqa: S105

_hasher = PasswordHasher()
# 존재하지 않는 이메일로 로그인해도 같은 시간이 걸리도록 비교용 해시를 둔다
_DUMMY_HASH = _hasher.hash("dummy-password-for-timing")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerificationError, InvalidHashError):
        return False


def password_needs_rehash(password_hash: str) -> bool:
    return _hasher.check_needs_rehash(password_hash)


def new_session_token() -> str:
    return secrets.token_urlsafe(32)


def token_digest(token: str) -> str:
    # DB에는 세션 토큰 원문 대신 해시만 저장한다
    return hashlib.sha256(token.encode()).hexdigest()


def _fernet(secret: str) -> Fernet:
    key = base64.urlsafe_b64encode(hashlib.sha256(secret.encode("utf-8")).digest())
    return Fernet(key)


def warn_if_default_encryption_key() -> None:
    s = get_settings()
    if s.environment != "local" and not s.secret_encryption_key:
        logger.warning(
            "FH_SECRET_ENCRYPTION_KEY is not set in non-local environment (%s); "
            "falling back to database_url for secret encryption",
            s.environment,
        )


def encrypt_secret(value: str | None) -> str | None:
    """민감한 문자열(예: LLM API 키)을 DB 저장 전 암호화한다."""
    if not value:
        return None
    if value.startswith(_SECRET_PREFIX):
        return value
    s = get_settings()
    secret = s.secret_encryption_key or s.database_url
    token = _fernet(secret).encrypt(value.encode("utf-8")).decode("ascii")
    return f"{_SECRET_PREFIX}{token}"


def decrypt_secret(value: str | None) -> str | None:
    """DB에서 읽은 암호화 문자열을 복호화한다. 기존 평문 값은 하위 호환을 위해 그대로 반환한다."""
    if not value:
        return None
    if not value.startswith(_SECRET_PREFIX):
        return value
    try:
        raw_token = value[len(_SECRET_PREFIX) :].encode("ascii")
    except UnicodeEncodeError:
        logger.warning("failed to decrypt stored secret; invalid non-ASCII ciphertext")
        return None
    s = get_settings()
    candidates: list[str] = []
    if s.secret_encryption_key:
        candidates.append(s.secret_encryption_key)
    if s.database_url and s.database_url not in candidates:
        candidates.append(s.database_url)
    for secret in candidates:
        try:
            return _fernet(secret).decrypt(raw_token).decode("utf-8")
        except InvalidToken:
            continue
    logger.warning("failed to decrypt stored secret; check FH_SECRET_ENCRYPTION_KEY")
    return None
