from __future__ import annotations

from decimal import ROUND_CEILING, ROUND_HALF_UP, Decimal

MONEY_QUANTUM = Decimal("0.01")
RATE_QUANTUM = Decimal("0.000001")
ZERO_MONEY = Decimal("0.00")
ONE = Decimal("1")
MAX_MONEY = Decimal("9999999999999999.99")
MAX_RATE = Decimal("999999999999.999999")


def decimal_from_value(value: object) -> Decimal:
    """Convierte una entrada del API a Decimal sin operar nunca con float."""
    if isinstance(value, Decimal):
        return value
    if isinstance(value, bool):
        raise ValueError("Los valores booleanos no son montos validos")
    if value is None:
        raise ValueError("El valor decimal es obligatorio")
    return Decimal(str(value))


def quantize_money(value: Decimal) -> Decimal:
    return value.quantize(MONEY_QUANTUM, rounding=ROUND_HALF_UP)


def quantize_rate(value: Decimal) -> Decimal:
    return value.quantize(RATE_QUANTUM, rounding=ROUND_HALF_UP)


def to_minor_units(value: Decimal) -> int:
    """Convierte un monto cuantizado a centavos sin usar float."""
    return int(quantize_money(value) * 100)


def from_minor_units(value: int) -> Decimal:
    return (Decimal(value) / Decimal(100)).quantize(MONEY_QUANTUM)


def to_rate_micros(value: Decimal) -> int:
    """Guarda VES por USD con seis decimales como entero."""
    return int(quantize_rate(value) * 1_000_000)


def from_rate_micros(value: int) -> Decimal:
    return (Decimal(value) / Decimal(1_000_000)).quantize(RATE_QUANTUM)


def calculate_suggested_roundup(amount_usd: Decimal) -> Decimal:
    """Diferencia decimal hacia el siguiente dolar entero cuando hay centavos."""
    amount = quantize_money(amount_usd)
    if amount == amount.to_integral_value():
        return ZERO_MONEY
    next_dollar = amount.to_integral_value(rounding=ROUND_CEILING)
    return quantize_money(next_dollar - amount)