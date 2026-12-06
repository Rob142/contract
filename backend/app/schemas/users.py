import base64
import binascii
from datetime import datetime
from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.schemas.common import JobType

LlmMode = Literal["ask", "commercial", "local"]


class RegisterIn(BaseModel):
    name: str = Field(min_length=1, max_length=50)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    job_type: JobType
    agree_terms: bool


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    remember: bool = False


class LlmModelOut(BaseModel):
    id: str
    mode: Literal["commercial", "local"]
    model: str
    api_base: str | None = None
    has_api_key: bool = False
    is_active: bool = False


class LlmModelCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: Literal["commercial", "local"] = "commercial"
    model: str = Field(min_length=1, max_length=200)
    api_base: str | None = Field(default=None, max_length=500)
    api_key: str | None = Field(default=None, max_length=500)


class ProfessionalProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=100)
    label: str = Field(min_length=1, max_length=50)
    name: str = Field(min_length=1, max_length=50)
    job_type: JobType
    issuer_name: str | None = Field(default=None, max_length=100)
    issuer_display_name: str | None = Field(default=None, max_length=100)
    issuer_display_name_auto: bool | None = None
    issuer_contact: str | None = Field(default=None, max_length=200)
    issuer_email: str | None = Field(default=None, max_length=200)
    issuer_phone: str | None = Field(default=None, max_length=50)
    bank_name: str | None = Field(default=None, max_length=50)
    bank_account: str | None = Field(default=None, max_length=100)
    bank_account_holder: str | None = Field(default=None, max_length=100)
    photo_data_url: str | None = Field(default=None, max_length=200_000)
    profile_urls: list[str] = Field(default_factory=list)
    has_resident_number: bool = False
    resident_first_six: str | None = None
    resident_seventh: str | None = None
    resident_number_conflict: bool = False

    @field_validator("profile_urls")
    @classmethod
    def validate_profile_urls(cls, values: list[str]) -> list[str]:
        result = []
        for value in values:
            url = value.strip()
            try:
                parsed = urlsplit(url)
                port = parsed.port
            except ValueError as exc:
                raise ValueError("invalid profile URL") from exc
            if (
                len(url) > 2048 or any(char.isspace() for char in url)
                or parsed.scheme not in {"http", "https"} or not parsed.hostname
                or parsed.username or parsed.password or port == 0
            ):
                raise ValueError("invalid profile URL")
            result.append(url)
        return result

    @field_validator("photo_data_url")
    @classmethod
    def validate_photo(cls, value: str | None) -> str | None:
        if value is None:
            return None
        prefix = "data:image/jpeg;base64,"
        if not value.startswith(prefix):
            raise ValueError("invalid profile image")
        try:
            image = base64.b64decode(value[len(prefix):], validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("invalid profile image") from exc
        if not image.startswith(b"\xff\xd8\xff") or not image.endswith(b"\xff\xd9"):
            raise ValueError("invalid profile image")
        return value


class ProfessionalProfileUpdate(ProfessionalProfile):
    resident_number: str | None = Field(default=None, pattern=r"^[0-9]{13}$")


class ResidentNumberOut(BaseModel):
    resident_number: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    email: str
    name: str
    legal_name: str | None
    personal_phone: str | None
    job_type: JobType
    profiles: list[ProfessionalProfile] = Field(validation_alias="profiles_public")
    primary_profile_id: str
    updated_at: datetime
    default_llm_mode: LlmMode
    commercial_llm_model: str | None = None
    commercial_llm_api_base: str | None = None
    has_commercial_llm_api_key: bool = False
    local_llm_model: str | None = None
    local_llm_api_base: str | None = None
    has_local_llm_api_key: bool = False
    llm_models: list[LlmModelOut] = Field(default_factory=list, validation_alias="llm_models_public")
    issuer_name: str | None
    issuer_display_name: str | None
    issuer_contact: str | None
    issuer_email: str | None
    issuer_phone: str | None
    bank_name: str | None
    bank_account: str | None
    bank_account_holder: str | None


class UserUpdate(BaseModel):
    """내 정보와 설정. 이메일 변경은 확인 절차가 필요해 MVP에서 제외한다."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=50)
    legal_name: str | None = Field(default=None, max_length=50)
    personal_phone: str | None = Field(default=None, max_length=50)
    profiles: list[ProfessionalProfileUpdate] | None = Field(default=None, min_length=1, max_length=20)
    primary_profile_id: str | None = Field(default=None, min_length=1, max_length=100)
    profiles_version: datetime | None = None
    job_type: JobType | None = None
    default_llm_mode: LlmMode | None = None
    commercial_llm_model: str | None = Field(default=None, max_length=200)
    commercial_llm_api_key: str | None = Field(default=None, max_length=500)
    commercial_llm_api_base: str | None = Field(default=None, max_length=500)
    local_llm_model: str | None = Field(default=None, max_length=200)
    local_llm_api_base: str | None = Field(default=None, max_length=500)
    local_llm_api_key: str | None = Field(default=None, max_length=500)
    issuer_name: str | None = Field(default=None, max_length=100)
    issuer_display_name: str | None = Field(default=None, max_length=100)
    issuer_contact: str | None = Field(default=None, max_length=200)
    issuer_email: str | None = Field(default=None, max_length=200)
    issuer_phone: str | None = Field(default=None, max_length=50)
    bank_name: str | None = Field(default=None, max_length=50)
    bank_account: str | None = Field(default=None, max_length=100)
    bank_account_holder: str | None = Field(default=None, max_length=100)


class PasswordChangeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)
