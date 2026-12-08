"""테스트 실행마다 별도 데이터베이스에 마이그레이션을 적용한다."""

import os
from collections.abc import Iterator
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, make_url, text

_dev_url = make_url(os.environ["FH_DATABASE_URL"])
TEST_DB_NAME = f"fh_test_{uuid4().hex}"
TEST_DB_URL = _dev_url.set(database=TEST_DB_NAME).render_as_string(hide_password=False)

# 앱 설정을 읽기 전에 테스트 DB로 바꾼다
os.environ["FH_DATABASE_URL"] = TEST_DB_URL
os.environ["FH_COOKIE_SECURE"] = "false"
os.environ["FH_ENVIRONMENT"] = "test"
os.environ["FH_SMTP_HOST"] = ""
os.environ["FH_REQUIRE_EMAIL_VERIFICATION_FOR_NEW_GRANTS"] = "false"
os.environ["FH_ALLOWED_ORIGINS"] = '["http://localhost:5173"]'
os.environ["FH_STORAGE_ROOT"] = "/tmp/fh-test-files"
os.environ["FH_OCR_ENGINE"] = "none"  # OCR 테스트에서만 켠다
os.environ["FH_LLM_COMMERCIAL_PROVIDER"] = "fake"  # 테스트는 외부 모델을 부르지 않는다
os.environ["FH_AI_API_KEY"] = ""
os.environ["FH_GEMINI_API_KEY"] = ""
os.environ["FH_OPENAI_API_KEY"] = ""
os.environ["FH_ANTHROPIC_API_KEY"] = ""

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.api.routes.ai_assist import get_chat_limiter  # noqa: E402
from app.api.routes.auth import get_login_limiter, get_registration_limiter  # noqa: E402
from app.api.routes.public import get_read_limiter, get_view_event_limiter, get_write_limiter  # noqa: E402
from app.db.session import get_engine  # noqa: E402
from app.main import create_app  # noqa: E402

BACKEND_DIR = Path(__file__).resolve().parent.parent


@pytest.fixture(scope="session", autouse=True)
def test_database() -> Iterator[None]:
    admin = create_engine(
        _dev_url.set(database="postgres").render_as_string(hide_password=False), isolation_level="AUTOCOMMIT"
    )
    with admin.connect() as conn:
        conn.execute(text(f'CREATE DATABASE "{TEST_DB_NAME}"'))

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", TEST_DB_URL)
    command.upgrade(cfg, "head")

    yield

    get_engine().dispose()
    with admin.connect() as conn:
        conn.execute(text(f'DROP DATABASE IF EXISTS "{TEST_DB_NAME}" WITH (FORCE)'))
    admin.dispose()


@pytest.fixture(autouse=True)
def clean_tables() -> Iterator[None]:
    yield
    with get_engine().begin() as conn:
        conn.execute(text("TRUNCATE users, idempotency_keys, audit_events CASCADE"))
    get_login_limiter().reset()
    get_registration_limiter().reset()
    get_chat_limiter().reset()
    get_write_limiter().reset()
    get_read_limiter().reset()
    get_view_event_limiter().reset()


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app()) as c:
        yield c


def register(client: TestClient, email: str = "jiyoon@example.com", password: str = "password123") -> dict:
    res = client.post(
        "/api/v1/auth/register",
        json={
            "name": "김지윤",
            "email": email,
            "password": password,
            "job_type": "design",
            "agree_terms": True,
        },
    )
    assert res.status_code == 201, res.text
    return res.json()
