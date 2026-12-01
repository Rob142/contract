from collections.abc import Iterator
from functools import lru_cache
from zoneinfo import ZoneInfo

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings


@lru_cache
def get_engine() -> Engine:
    settings = get_settings()
    tz = ZoneInfo(settings.timezone).key
    return create_engine(
        settings.database_url,
        pool_pre_ping=True,
        connect_args={"options": f"-c timezone={tz}"},
    )


@lru_cache
def get_sessionmaker() -> sessionmaker[Session]:
    return sessionmaker(bind=get_engine(), autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    """요청마다 세션 하나. 커밋은 라우트·서비스가 명시적으로 하고, 커밋 안 된 변경은 버린다."""
    db = get_sessionmaker()()
    try:
        yield db
    finally:
        db.close()
