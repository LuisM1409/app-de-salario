from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
from enum import Enum
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.money import (
    MAX_MONEY,
    MAX_RATE,
    decimal_from_value,
    quantize_money,
    quantize_rate,
)


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def utc_today() -> date:
    return utc_now().date()


def _as_decimal(value: Any) -> Decimal:
    try:
        return decimal_from_value(value)
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError("El valor debe ser un numero decimal valido") from exc


def _positive_money(value: Any) -> Decimal:
    amount = _as_decimal(value)
    if not amount.is_finite():
        raise ValueError("El monto debe ser un numero finito")
    if amount <= 0:
        raise ValueError("El monto debe ser mayor que cero")
    normalized = quantize_money(amount)
    if normalized <= 0:
        raise ValueError("El monto debe ser mayor o igual a 0.01")
    if normalized > MAX_MONEY:
        raise ValueError("El monto excede el maximo permitido")
    return normalized


def _non_negative_money(value: Any) -> Decimal:
    amount = _as_decimal(value)
    if not amount.is_finite():
        raise ValueError("El monto debe ser un numero finito")
    normalized = quantize_money(amount)
    if normalized < 0:
        raise ValueError("El monto no puede ser negativo")
    if normalized > MAX_MONEY:
        raise ValueError("El monto excede el maximo permitido")
    return normalized


def _positive_rate(value: Any) -> Decimal:
    rate = _as_decimal(value)
    if not rate.is_finite():
        raise ValueError("La tasa de cambio debe ser un numero finito")
    if rate <= 0:
        raise ValueError("La tasa de cambio debe ser mayor que cero")
    normalized = quantize_rate(rate)
    if normalized <= 0:
        raise ValueError("La tasa de cambio es demasiado pequena")
    if normalized > MAX_RATE:
        raise ValueError("La tasa de cambio excede el maximo permitido")
    return normalized


class Currency(str, Enum):
    USD = "USD"
    VES = "VES"


class TransactionType(str, Enum):
    INCOME = "income"
    EXPENSE = "expense"
    GOAL_CONTRIBUTION = "goal_contribution"


class Category(str, Enum):
    COMIDA = "comida"
    TRANSPORTE = "transporte"
    SERVICIOS = "servicios"
    SALUD = "salud"
    HOGAR = "hogar"
    PERSONAL = "personal"
    SUELDO = "sueldo"
    OTROS = "otros"


class PayCycle(str, Enum):
    WEEKLY = "weekly"
    BIWEEKLY = "biweekly"
    MONTHLY = "monthly"


class APIModel(BaseModel):
    model_config = ConfigDict(
        from_attributes=True,
        str_strip_whitespace=True,
        use_enum_values=False,
    )


class ErrorInfo(APIModel):
    code: str
    message: str


class ErrorResponse(APIModel):
    error: ErrorInfo


class FinancialConfig(APIModel):
    base_salary: Decimal = Decimal("0.00")
    salary_currency: Currency = Currency.USD
    pay_cycle: PayCycle = PayCycle.BIWEEKLY
    next_payday: date
    exchange_rate_ves_per_usd: Decimal
    fixed_payments_reserve_usd: Decimal = Decimal("0.00")

    @field_validator("base_salary", "fixed_payments_reserve_usd", mode="before")
    @classmethod
    def validate_non_negative(cls, value: Any) -> Decimal:
        return _non_negative_money(value)

    @field_validator("exchange_rate_ves_per_usd", mode="before")
    @classmethod
    def validate_rate(cls, value: Any) -> Decimal:
        return _positive_rate(value)


class TransactionCreate(APIModel):
    client_id: UUID
    type: TransactionType
    amount: Decimal
    currency: Currency
    category: Category = Category.OTROS
    description: str | None = Field(default=None, max_length=300)
    occurred_on: date = Field(default_factory=utc_today)
    exchange_rate: Decimal | None = None
    goal_id: int | None = Field(default=None, gt=0)

    @field_validator("amount", mode="before")
    @classmethod
    def validate_amount(cls, value: Any) -> Decimal:
        return _positive_money(value)

    @field_validator("exchange_rate", mode="before")
    @classmethod
    def validate_exchange_rate(cls, value: Any) -> Decimal | None:
        return _positive_rate(value) if value is not None else None

    @field_validator("description")
    @classmethod
    def normalize_description(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @model_validator(mode="after")
    def validate_goal_reference(self) -> "TransactionCreate":
        if self.type == TransactionType.GOAL_CONTRIBUTION and self.goal_id is None:
            raise ValueError("goal_id es obligatorio para un aporte a meta")
        if self.type != TransactionType.GOAL_CONTRIBUTION and self.goal_id is not None:
            raise ValueError("goal_id solo puede usarse con type=goal_contribution")
        return self


class TransactionResponse(APIModel):
    id: int
    client_id: UUID
    type: TransactionType
    amount: Decimal
    currency: Currency
    amount_usd: Decimal
    amount_ves: Decimal
    exchange_rate: Decimal
    category: Category
    description: str | None
    occurred_on: date
    goal_id: int | None
    suggested_roundup_usd: Decimal
    created_at: datetime


class TransactionTotals(APIModel):
    income_usd: Decimal
    expenses_usd: Decimal
    goal_contributions_usd: Decimal
    net_usd: Decimal


class TransactionListResponse(APIModel):
    items: list[TransactionResponse]
    total: int
    offset: int
    limit: int
    totals: TransactionTotals


class GoalCreate(APIModel):
    name: str = Field(min_length=2, max_length=120)
    target_amount: Decimal
    target_date: date | None = None
    note: str | None = Field(default=None, max_length=500)

    @field_validator("target_amount", mode="before")
    @classmethod
    def validate_target_amount(cls, value: Any) -> Decimal:
        return _positive_money(value)

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("El nombre de la meta debe tener al menos 2 caracteres")
        return cleaned

    @field_validator("note")
    @classmethod
    def normalize_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class GoalUpdate(APIModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    target_amount: Decimal | None = None
    target_date: date | None = None
    note: str | None = Field(default=None, max_length=500)

    @field_validator("target_amount", mode="before")
    @classmethod
    def validate_target_amount(cls, value: Any) -> Decimal | None:
        return _positive_money(value) if value is not None else None

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) < 2:
            raise ValueError("El nombre de la meta debe tener al menos 2 caracteres")
        return cleaned

    @field_validator("note")
    @classmethod
    def normalize_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class GoalResponse(APIModel):
    id: int
    name: str
    target_amount_usd: Decimal
    current_amount_usd: Decimal
    remaining_amount_usd: Decimal
    progress_percent: Decimal
    completed: bool
    target_amount_ves: Decimal
    current_amount_ves: Decimal
    target_date: date | None
    note: str | None
    created_at: datetime
    updated_at: datetime


class GoalContributionCreate(APIModel):
    client_id: UUID
    amount: Decimal
    currency: Currency = Currency.USD
    exchange_rate: Decimal | None = None
    note: str | None = Field(default=None, max_length=300)
    occurred_on: date = Field(default_factory=utc_today)
    is_roundup: bool = False

    @field_validator("amount", mode="before")
    @classmethod
    def validate_amount(cls, value: Any) -> Decimal:
        return _positive_money(value)

    @field_validator("exchange_rate", mode="before")
    @classmethod
    def validate_exchange_rate(cls, value: Any) -> Decimal | None:
        return _positive_rate(value) if value is not None else None

    @field_validator("note")
    @classmethod
    def normalize_note(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class GoalContributionResponse(TransactionResponse):
    goal: GoalResponse


class ExchangeRateCreate(APIModel):
    rate: Decimal
    source: str | None = Field(default=None, max_length=80)
    effective_date: date = Field(default_factory=utc_today)

    @field_validator("rate", mode="before")
    @classmethod
    def validate_rate(cls, value: Any) -> Decimal:
        return _positive_rate(value)

    @field_validator("source")
    @classmethod
    def normalize_source(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class ExchangeRateResponse(APIModel):
    id: int
    rate: Decimal
    source: str | None
    effective_date: date
    created_at: datetime


class ExchangeRateListResponse(APIModel):
    items: list[ExchangeRateResponse]


class CategoryBreakdownItem(APIModel):
    category: Category
    total_usd: Decimal
    count: int


class SummaryResponse(APIModel):
    period_start: date
    period_end: date
    generated_at: datetime
    income_usd: Decimal
    expenses_usd: Decimal
    goal_contributions_usd: Decimal
    balance_usd: Decimal
    goals_saved_total_usd: Decimal
    daily_budget_usd: Decimal
    days_remaining: int
    category_breakdown: list[CategoryBreakdownItem]
    recent_transactions: list[TransactionResponse]


class DailyBudgetResponse(APIModel):
    date: date
    month_start: date
    month_end: date
    income_usd: Decimal
    expenses_usd: Decimal
    goal_contributions_usd: Decimal
    remaining_balance_usd: Decimal
    days_remaining: int
    daily_budget_usd: Decimal
    spent_today_usd: Decimal
    available_today_usd: Decimal


class ParseExpenseRequest(APIModel):
    text: str | None = Field(default=None, max_length=2000)
    message: str | None = Field(default=None, max_length=2000)
    reference_date: date = Field(default_factory=utc_today)
    exchange_rate: Decimal | None = None
    default_currency: Currency = Currency.USD

    @field_validator("exchange_rate", mode="before")
    @classmethod
    def validate_exchange_rate(cls, value: Any) -> Decimal | None:
        return _positive_rate(value) if value is not None else None

    @property
    def content(self) -> str:
        return (self.text or self.message or "").strip()

    @model_validator(mode="after")
    def ensure_content(self) -> "ParseExpenseRequest":
        if len(self.content) < 2:
            raise ValueError("Debes enviar un texto o mensaje para interpretar")
        return self


class ParsedExpenseItem(APIModel):
    type: TransactionType = TransactionType.EXPENSE
    description: str
    amount: Decimal
    currency: Currency
    category: Category
    occurred_on: date
    amount_usd: Decimal | None = None
    exchange_rate_used: Decimal | None = None
    suggested_roundup_usd: Decimal | None = None

    @field_validator("amount", mode="before")
    @classmethod
    def validate_amount(cls, value: Any) -> Decimal:
        return _positive_money(value)

    @field_validator("amount_usd", "suggested_roundup_usd", mode="before")
    @classmethod
    def validate_optional_money(cls, value: Any) -> Decimal | None:
        return _non_negative_money(value) if value is not None else None

    @field_validator("exchange_rate_used", mode="before")
    @classmethod
    def validate_optional_rate(cls, value: Any) -> Decimal | None:
        return _positive_rate(value) if value is not None else None


class ParseExpenseResponse(APIModel):
    items: list[ParsedExpenseItem]
    generated_at: datetime


class WeeklyMetrics(APIModel):
    start_date: date
    end_date: date
    income_usd: Decimal
    expenses_usd: Decimal
    goal_contributions_usd: Decimal
    net_usd: Decimal
    transaction_count: int
    top_category: Category | None
    top_category_usd: Decimal


class WeeklySummaryResponse(APIModel):
    summary: str
    generated_at: datetime
    metrics: WeeklyMetrics


class DashboardSummaryResponse(APIModel):
    available_balance_usd: Decimal
    available_balance_ves: Decimal
    safe_daily_budget_usd: Decimal
    safe_daily_budget_ves: Decimal
    days_until_next_payday: int
    exchange_rate_ves_per_usd: Decimal
    income_usd: Decimal
    expenses_usd: Decimal
    goal_contributions_usd: Decimal
    goals_saved_total_usd: Decimal
    fixed_payments_reserve_usd: Decimal
    next_payday: date
    recent_transactions: list[TransactionResponse]
    generated_at: datetime


class HealthResponse(APIModel):
    status: str
    app: str
    environment: str
    database: str


class DeletedResponse(APIModel):
    deleted: bool
    id: int