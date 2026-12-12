from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

from app.services.deepseek_service import AIServiceError, deepseek_service


def _today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def test_ai_parse_is_completed_with_python_decimal(client, configure, decode_json, monkeypatch):
    configure(client, exchange_rate="36.50")

    async def fake_parse_expenses(*, text, default_currency, today_iso):
        return [
            {
                "description": "Mercado",
                "amount": "365.00",
                "currency": "VES",
                "category": "comida",
                "occurred_on": today_iso,
            }
        ]

    monkeypatch.setattr(deepseek_service, "parse_expenses", fake_parse_expenses)
    response = client.post(
        "/ai/parse-expense",
        json={
            "text": "Pague 365 bolivares en el mercado",
            "reference_date": _today(),
            "default_currency": "VES",
        },
    )
    assert response.status_code == 200, response.text
    body = decode_json(response)
    item = body["items"][0]
    assert item["amount"] == Decimal("365.00")
    assert item["amount_usd"] == Decimal("10.00")
    assert item["exchange_rate_used"] == Decimal("36.500000")
    assert item["suggested_roundup_usd"] == Decimal("0.00")
    assert body["generated_at"].endswith("Z")


def test_ai_failure_returns_502_uniform_error(client, decode_json, monkeypatch):
    async def fail_parse_expenses(**_kwargs):
        raise AIServiceError("JSON invalido")

    monkeypatch.setattr(deepseek_service, "parse_expenses", fail_parse_expenses)
    response = client.post(
        "/ai/parse-expense",
        json={"text": "Gaste 10 dolares en transporte"},
    )
    assert response.status_code == 502
    body = decode_json(response)
    assert set(body) == {"error"}
    assert body["error"]["code"] == "AI_PARSE_UNAVAILABLE"
    assert "manual" in body["error"]["message"].lower()


def test_weekly_summary_uses_metrics_and_utc_timestamp(client, decode_json, monkeypatch):
    async def fake_weekly_summary(metrics):
        return "Esta semana gastaste poco y mantuviste el ahorro."

    monkeypatch.setattr(deepseek_service, "weekly_summary", fake_weekly_summary)
    response = client.get("/ai/weekly-summary")
    assert response.status_code == 200, response.text
    body = decode_json(response)
    assert body["summary"].startswith("Esta semana")
    assert body["generated_at"].endswith("Z")
    assert "metrics" in body


def test_validation_and_not_found_errors_have_uniform_shape(client, decode_json):
    invalid = client.post(
        "/transactions",
        json={"type": "expense", "amount": "10.00", "currency": "USD"},
    )
    assert invalid.status_code == 422
    invalid_body = decode_json(invalid)
    assert set(invalid_body) == {"error"}
    assert set(invalid_body["error"]) == {"code", "message"}
    assert invalid_body["error"]["code"] == "VALIDATION_ERROR"

    missing = client.get("/transactions/999999")
    assert missing.status_code == 404
    missing_body = decode_json(missing)
    assert missing_body["error"]["code"] == "TRANSACTION_NOT_FOUND"