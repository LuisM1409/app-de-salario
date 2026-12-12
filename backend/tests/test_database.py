from __future__ import annotations

from app.database import _engine_options, normalize_database_url


def test_sqlite_engine_options_only_enable_thread_sharing_for_sqlite():
    options = _engine_options("sqlite:///./finanzas.db")

    assert options["connect_args"]["check_same_thread"] is False


def test_postgresql_engine_options_do_not_use_sqlite_connect_args():
    options = _engine_options("postgresql+psycopg://user:pass@db:5432/finanzas")

    assert options == {"pool_pre_ping": True}


def test_standard_postgresql_urls_are_normalized_to_psycopg3():
    assert normalize_database_url(
        "postgresql://user:pass@db:5432/finanzas"
    ) == "postgresql+psycopg://user:pass@db:5432/finanzas"
    assert normalize_database_url(
        "postgres://user:pass@db:5432/finanzas"
    ) == "postgresql+psycopg://user:pass@db:5432/finanzas"
    assert normalize_database_url("sqlite:///./finanzas.db") == "sqlite:///./finanzas.db"
