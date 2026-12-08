from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="FH_")

    database_url: str
    environment: str = "local"

    # 세션 쿠키 (설계서 9장: HttpOnly·Secure, 만료·로그아웃)
    session_cookie_name: str = "fh_session"
    session_ttl_hours: int = 12
    session_remember_days: int = 30
    cookie_secure: bool = True

    # 상태 변경 요청을 허용할 브라우저 Origin (CSRF 방어)
    allowed_origins: list[str] = ["http://localhost:5173"]

    # 로그인 시도 제한
    login_max_attempts: int = 5
    login_ip_max_attempts: int = 30
    login_window_seconds: int = 300
    registration_ip_max_attempts: int = 15
    ai_chat_user_max_attempts: int = 20
    ai_chat_ip_max_attempts: int = 60

    # E1: 이메일 인증 강제 플래그 (신규 초대/권한 부여/의뢰 생성 시). 기본 false로 기존 흐름과 호환
    require_email_verification_for_new_grants: bool = False
    email_verification_required: bool = False

    # 사용자 API 키 등 DB 저장 비밀값 암호화 키 (미설정 시 database_url에서 파생)
    secret_encryption_key: str | None = None

    # 비공개 파일 저장소 (웹 공개 경로 밖)
    storage_root: str = "/data/files"

    # "오늘", "이번 주", "이번 달" 계산 기준
    timezone: str = "Asia/Seoul"

    # 계약서 업로드 한도 (설계서 3장: 설정 가능한 한도)
    max_upload_mb: int = 200
    max_user_storage_mb: int = 500
    max_pdf_pages: int = 50

    # 작업자 (설계서 5장)
    worker_poll_seconds: float = 2.0
    job_lease_seconds: int = 240
    job_timeout_seconds: int = 600

    # 요청함 이메일 알림. 값은 .env에서만 설정하고, 미설정이면 발송하지 않는다.
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_from_email: str | None = None
    smtp_starttls: bool = True
    app_base_url: str | None = None

    # OCR: "tesseract" 또는 "none"(OCR 없이 텍스트 PDF만 처리)
    ocr_engine: str = "tesseract"
    ocr_languages: str = "kor+eng"
    ocr_dpi: int = 300
    # 페이지당 추출 글자 수가 이보다 적으면 스캔 페이지로 보고 OCR한다
    min_text_chars_per_page: int = 20

    # 서비스 공용 AI 설정 (유저는 본인 API 키를 입력하지 않고 기본 30크레딧으로 사용)
    # 1) 통합 설정: AI_MODEL + AI_API_KEY (Gemini · OpenAI · Claude · 커스텀 게이트웨이 모두 지원)
    ai_model: str | None = None
    ai_api_key: str | None = None
    ai_api_base: str | None = None
    # 2) 공급자별 단축 설정 (선택 · 위 통합 설정이 비어 있을 때 자동 인식)
    llm_commercial_provider: str = "gemini"
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-2.5-flash"
    openai_api_key: str | None = None
    openai_model: str = "gpt-4o-mini"
    anthropic_api_key: str | None = None
    anthropic_model: str = "claude-sonnet-4-5"
    # 로컬 LLM 기본값 (선택)
    local_llm_model: str | None = None
    local_llm_api_base: str | None = None
    local_llm_api_key: str | None = None
    allowed_llm_hosts: list[str] = []
    llm_timeout_seconds: int = 180
    # 한 번에 모델로 보내는 문서 글자 수 상한. 넘으면 페이지 단위로 나눠 보낸다
    analysis_chunk_chars: int = 60000


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]
