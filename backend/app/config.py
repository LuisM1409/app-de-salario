from __future__ import annotations

import os
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from functools import lru_cache
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]
PROJECT_ROOT = BASE_DIR.parent


def _load_dotenv() -> None:
    try:
        from dotenv import load_dotenv
    except ImportError:
        return
    for candidate in (BASE_DIR / ".env", PROJECT_ROOT / ".env"):
        if candidate.exists():
            load_dotenv(candidate, override=False)


def _env(name: str, default: str) -> str:
    value = os.getenv(name)
    if value is None or not value.strip():
        return default
    return value.strip()


def _env_decimal(name: str, default: str) -> Decimal:
    try:
        value = Decimal(_env(name, default))
    except (InvalidOperation, ValueError):
        return Decimal(default)
    return value if value > 0 else Decimal(default)


def _env_float(name: str, default: str) -> float:
    try:
        return float(_env(name, default))
    except ValueError:
        return float(default)


def _env_list(name: str, default: str) -> list[str]:
    raw = _env(name, default)
    values = [item.strip() for item in raw.split(",") if item.strip()]
    return values or [default]


@dataclass
class Settings:
    app_name: str
    environment: str
    debug: bool
    database_url: str
    api_key: str | None
    deepseek_api_key: str | None
    deepseek_base_url: str
    deepseek_model: str
    deepseek_timeout_seconds: float
    cors_origins: list[str]
    default_exchange_rate_ves_per_usd: Decimal


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    _load_dotenv()
    default_database = f"sqlite:///{(BASE_DIR / 'finanzas.db').as_posix()}"
    database_url = _env("DATABASE_URL", default_database)
    api_key = _env("API_KEY", "")
    deepseek_api_key = _env("DEEPSEEK_API_KEY", "")
    return Settings(
        app_name=_env("APP_NAME", "Finanzas Mama API"),
        environment=_env("ENVIRONMENT", "development"),
        debug=_env("DEBUG", "false").lower() in {"1", "true", "yes", "on"},
        database_url=database_url,
        api_key=api_key or None,
        deepseek_api_key=deepseek_api_key or None,
        deepseek_base_url=_env("DEEPSEEK_BASE_URL", "https://api.deepseek.com"),
        deepseek_model=_env("DEEPSEEK_MODEL", "deepseek-chat"),
        deepseek_timeout_seconds=_env_float("DEEPSEEK_TIMEOUT_SECONDS", "20"),
        cors_origins=_env_list("CORS_ORIGINS", "*"),
        default_exchange_rate_ves_per_usd=_env_decimal(
            "DEFAULT_EXCHANGE_RATE_VES_PER_USD", "1.00"
        ),
    )


settings = get_settings()