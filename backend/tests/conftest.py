from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import models  # noqa: F401
from app.database import Base, get_db
from app.main import create_app


def decode_response(response):
    """Decodifica numeros JSON como Decimal para comprobar precision exacta."""
    return json.loads(response.text, parse_float=Decimal)


@pytest.fixture()
def client():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    testing_session = sessionmaker(
        bind=engine,
        autoflush=False,
        expire_on_commit=False,
    )
    Base.metadata.create_all(bind=engine)

    application = create_app(init_database=False)

    def override_get_db():
        db = testing_session()
        try:
            yield db
        finally:
            db.close()

    application.dependency_overrides[get_db] = override_get_db
    with TestClient(application) as test_client:
        yield test_client
    application.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


@pytest.fixture()
def decode_json():
    return decode_response


@pytest.fixture()
def configure():
    def configure_client(
        test_client,
        *,
        base_salary="1000.00",
        salary_currency="USD",
        pay_cycle="biweekly",
        next_payday=None,
        exchange_rate="36.50",
        fixed_reserve="0.00",
    ):
        if next_payday is None:
            next_payday = (
                datetime.now(timezone.utc).date() + timedelta(days=10)
            ).isoformat()
        response = test_client.put(
            "/config",
            json={
                "base_salary": base_salary,
                "salary_currency": salary_currency,
                "pay_cycle": pay_cycle,
                "next_payday": next_payday,
                "exchange_rate_ves_per_usd": exchange_rate,
                "fixed_payments_reserve_usd": fixed_reserve,
            },
        )
        assert response.status_code == 200, response.text
        return response

    return configure_client