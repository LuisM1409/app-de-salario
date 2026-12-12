from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from uuid import uuid4


def _today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def _expense(client_id: str, amount: str = "15.40", currency: str = "USD") -> dict:
    return {
        "client_id": client_id,
        "type": "expense",
        "amount": amount,
        "currency": currency,
        "category": "comida",
        "description": "Mercado semanal",
        "occurred_on": _today(),
    }


def test_expense_is_idempotent_and_returns_roundup(client, configure, decode_json):
    configure(client)
    client_id = str(uuid4())
    payload = _expense(client_id)

    first = client.post("/transactions", json=payload)
    assert first.status_code == 201, first.text
    first_body = decode_json(first)
    assert first_body["suggested_roundup_usd"] == Decimal("0.60")
    assert '"suggested_roundup_usd":0.60' in first.text

    replay = client.post("/transactions", json=payload)
    assert replay.status_code == 200, replay.text
    replay_body = decode_json(replay)
    assert replay_body["id"] == first_body["id"]

    listing = client.get("/transactions", params={"limit": 10})
    assert listing.status_code == 200
    listing_body = decode_json(listing)
    assert listing_body["total"] == 1
    assert len(listing_body["items"]) == 1


def test_ves_transaction_converts_with_saved_rate(client, configure, decode_json):
    configure(client, exchange_rate="36.50")
    client_id = str(uuid4())

    response = client.post("/transactions", json=_expense(client_id, "3650.00", "VES"))
    assert response.status_code == 201, response.text
    body = decode_json(response)
    assert body["amount"] == Decimal("3650.00")
    assert body["amount_usd"] == Decimal("100.00")
    assert body["amount_ves"] == Decimal("3650.00")
    assert body["exchange_rate"] == Decimal("36.500000")
    assert body["suggested_roundup_usd"] == Decimal("0.00")


def test_missing_ves_rate_returns_uniform_400(client, decode_json):
    response = client.post("/transactions", json=_expense(str(uuid4()), "100.00", "VES"))
    assert response.status_code == 400
    body = decode_json(response)
    assert set(body) == {"error"}
    assert set(body["error"]) == {"code", "message"}
    assert body["error"]["code"] == "EXCHANGE_RATE_REQUIRED"
    assert body["error"]["message"]


def test_same_client_id_with_different_data_returns_409(client, decode_json):
    client_id = str(uuid4())
    first = client.post("/transactions", json=_expense(client_id, "15.40"))
    assert first.status_code == 201, first.text

    conflict = client.post("/transactions", json=_expense(client_id, "15.41"))
    assert conflict.status_code == 409
    assert decode_json(conflict)["error"]["code"] == "IDEMPOTENCY_CONFLICT"


def test_transaction_listing_returns_exact_totals(client, configure, decode_json):
    configure(client)
    expense = client.post("/transactions", json=_expense(str(uuid4()), "10.25"))
    assert expense.status_code == 201, expense.text

    income_payload = {
        "client_id": str(uuid4()),
        "type": "income",
        "amount": "100.00",
        "currency": "USD",
        "category": "sueldo",
        "description": "Pago quincenal",
        "occurred_on": _today(),
    }
    income = client.post("/transactions", json=income_payload)
    assert income.status_code == 201, income.text

    body = decode_json(client.get("/transactions"))
    assert body["totals"]["income_usd"] == Decimal("100.00")
    assert body["totals"]["expenses_usd"] == Decimal("10.25")
    assert body["totals"]["net_usd"] == Decimal("89.75")