from __future__ import annotations

from collections.abc import Generator
from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings


class Base(DeclarativeBase):
    pass


def normalize_database_url(database_url: str) -> str:
    """Usa psycopg 3 para URLs PostgreSQL estándar y de proveedores cloud."""
    normalized = database_url.strip()
    lowered = normalized.lower()
    for prefix in ("postgres://", "postgresql://"):
        if lowered.startswith(prefix):
            return f"postgresql+psycopg://{normalized[len(prefix):]}"
    return normalized


def _engine_options(database_url: str) -> dict[str, object]:
    if database_url.lower().startswith("sqlite"):
        return {"connect_args": {"check_same_thread": False, "timeout": 30}}
    return {"pool_pre_ping": True}


def _prepare_sqlite_directory(database_url: str) -> None:
    if not database_url.lower().startswith("sqlite"):
        return
    database = make_url(database_url).database
    if not database or database == ":memory:":
        return
    Path(database).expanduser().resolve().parent.mkdir(parents=True, exist_ok=True)


database_url = normalize_database_url(settings.database_url)
_prepare_sqlite_directory(database_url)
engine = create_engine(database_url, **_engine_options(database_url))
SessionLocal = sessionmaker(
    bind=engine,
    class_=Session,
    autoflush=False,
    expire_on_commit=False,
)


@event.listens_for(Engine, "connect")
def _enable_sqlite_foreign_keys(dbapi_connection, _connection_record) -> None:
    module_name = type(dbapi_connection).__module__
    if "sqlite" not in module_name:
        return
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def init_db() -> None:
    from app import models  # noqa: F401

    Base.metadata.create_all(bind=engine)
