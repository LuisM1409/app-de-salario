from __future__ import annotations

from decimal import Decimal

from app.json_response import exact_json_dumps
from app.money import calculate_suggested_roundup, from_minor_units, to_minor_units
from app.schemas import Currency
from app.services.finance_service import convert_to_usd, convert_usd_to_ves


def test_ves_to_usd_uses_decimal_exactly():
    result = convert_to_usd(Decimal("3650.00"), Currency.VES, Decimal("36.50"))
    assert result == Decimal("100.00")


def test_conversion_uses_round_half_up():
    result = convert_to_usd(Decimal("1.00"), Currency.VES, Decimal("8.00"))
    assert result == Decimal("0.13")


def test_usd_to_ves_uses_decimal_exactly():
    result = convert_usd_to_ves(Decimal("125.50"), Decimal("36.50"))
    assert result == Decimal("4580.75")


def test_minor_units_round_trip():
    assert to_minor_units(Decimal("15.40")) == 1540
    assert from_minor_units(1540) == Decimal("15.40")


def test_suggested_roundup_cases():
    assert calculate_suggested_roundup(Decimal("15.40")) == Decimal("0.60")
    assert calculate_suggested_roundup(Decimal("15.00")) == Decimal("0.00")
    assert calculate_suggested_roundup(Decimal("0.01")) == Decimal("0.99")


def test_exact_json_keeps_decimal_scale_without_float():
    assert exact_json_dumps({"amount": Decimal("15.50")}) == '{"amount":15.50}'
    assert exact_json_dumps({"amount": Decimal("0.60")}) == '{"amount":0.60}'