from __future__ import annotations

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import uuid4


def _today():
    return datetime.now(timezone.utc).date()


def _post_transaction(client, *, transaction_type, amount, category, currency="USD"):
    response = client.post(
        "/transactions",
        json={
            "client_id": str(uuid4()),
            "type": transaction_type,
            "amount": amount,
            "currency": currency,
            "category": category,
            "occurred_on": _today().isoformat(),
        },
    )
    assert response.status_code == 201, response.text
    return response


def test_config_round_trip_persists_decimal_values(client, configure, decode_json):
    next_payday = (_today() + timedelta(days=12)).isoformat()
    configure(
        client,
        base_salary="850.75",
        salary_currency="USD",
        pay_cycle="biweekly",
        next_payday=next_payday,
        exchange_rate="42.125",
        fixed_reserve="75.50",
    )

    response = client.get("/config")
    assert response.status_code == 200
    body = decode_json(response)
    assert body["base_salary"] == Decimal("850.75")
    assert body["exchange_rate_ves_per_usd"] == Decimal("42.125000")
    assert body["fixed_payments_reserve_usd"] == Decimal("75.50")
    assert body["next_payday"] == next_payday

    rates = decode_json(client.get("/exchange-rates"))
    assert rates["items"][0]["rate"] == Decimal("42.125000")
    assert rates["items"][0]["source"] == "config"


def test_dashboard_arithmetic_is_calculated_in_python(client, configure, decode_json):
    next_payday = (_today() + timedelta(days=10)).isoformat()
    configure(
        client,
        base_salary="1000.00",
        next_payday=next_payday,
        exchange_rate="36.50",
        fixed_reserve="100.00",
    )
    _post_transaction(
        client, transaction_type="income", amount="1000.00", category="sueldo"
    )
    _post_transaction(
        client, transaction_type="expense", amount="100.00", category="comida"
    )
    goal = client.post(
        "/goals",
        json={"name": "Emergencias", "target_amount": "500.00"},
    )
    assert goal.status_code == 201, goal.text
    contribution = client.post(
        f"/goals/{goal.json()['id']}/contribute",
        json={
            "client_id": str(uuid4()),
            "amount": "50.00",
            "currency": "USD",
            "occurred_on": _today().isoformat(),
        },
    )
    assert contribution.status_code == 201, contribution.text

    response = client.get("/dashboard/summary")
    assert response.status_code == 200
    body = decode_json(response)
    assert body["income_usd"] == Decimal("1000.00")
    assert body["expenses_usd"] == Decimal("100.00")
    assert body["goal_contributions_usd"] == Decimal("50.00")
    assert body["fixed_payments_reserve_usd"] == Decimal("100.00")
    assert body["available_balance_usd"] == Decimal("750.00")
    assert body["days_until_next_payday"] == 10
    assert body["safe_daily_budget_usd"] == Decimal("75.00")
    assert body["available_balance_ves"] == Decimal("27375.00")
    assert body["safe_daily_budget_ves"] == Decimal("2737.50")
    assert body["goals_saved_total_usd"] == Decimal("50.00")
    assert body["generated_at"].endswith("Z")