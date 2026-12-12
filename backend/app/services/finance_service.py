from __future__ import annotations

import calendar
import re
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP, localcontext
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import settings
from app.errors import ApiError
from app.models import AppConfig, ExchangeRate, Goal, Transaction
from app.money import (
    MAX_MONEY,
    ONE,
    ZERO_MONEY,
    calculate_suggested_roundup,
    decimal_from_value,
    from_minor_units,
    from_rate_micros,
    quantize_money,
    quantize_rate,
    to_minor_units,
    to_rate_micros,
)
from app.schemas import (
    Category,
    CategoryBreakdownItem,
    Currency,
    DailyBudgetResponse,
    DashboardSummaryResponse,
    FinancialConfig,
    ExchangeRateCreate,
    ExchangeRateResponse,
    GoalContributionCreate,
    GoalCreate,
    GoalResponse,
    GoalUpdate,
    PayCycle,
    ParsedExpenseItem,
    SummaryResponse,
    TransactionCreate,
    TransactionListResponse,
    TransactionResponse,
    TransactionTotals,
    TransactionType,
    WeeklyMetrics,
    utc_now,
    utc_today,
)
from app.services.deepseek_service import AIServiceError

MONTH_PATTERN = re.compile(r"^(?P<year>\d{4})-(?P<month>0[1-9]|1[0-2])$")


def ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def month_bounds(value: str | None = None) -> tuple[date, date]:
    if value is None:
        today = utc_today()
        year, month = today.year, today.month
    else:
        match = MONTH_PATTERN.fullmatch(value)
        if not match:
            raise ApiError(
                400,
                "INVALID_MONTH",
                "El parámetro month debe tener el formato YYYY-MM.",
            )
        year, month = int(match.group("year")), int(match.group("month"))
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last_day)


def date_range_bounds(
    *,
    month: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> tuple[date, date] | None:
    if month and (date_from or date_to):
        raise ApiError(
            400,
            "INVALID_DATE_RANGE",
            "Usa month o date_from/date_to, pero no ambos a la vez.",
        )
    if month:
        return month_bounds(month)
    if date_from and date_to and date_from > date_to:
        raise ApiError(
            400,
            "INVALID_DATE_RANGE",
            "date_from no puede ser posterior a date_to.",
        )
    if date_from or date_to:
        return date_from or date_to, date_to or date_from  # type: ignore[return-value]
    return None


def get_latest_exchange_rate(db: Session, on_date: date | None = None) -> ExchangeRate | None:
    effective_on = on_date or utc_today()
    statement = (
        select(ExchangeRate)
        .where(ExchangeRate.effective_date <= effective_on)
        .order_by(
            ExchangeRate.effective_date.desc(),
            ExchangeRate.created_at.desc(),
            ExchangeRate.id.desc(),
        )
        .limit(1)
    )
    return db.scalar(statement)


def get_effective_rate(db: Session, on_date: date | None = None) -> Decimal:
    """Devuelve la tasa vigente: historial, configuración y respaldo local."""
    latest = get_latest_exchange_rate(db, on_date)
    if latest is not None:
        return from_rate_micros(latest.rate_micros)
    config = db.get(AppConfig, 1)
    if config is not None:
        return from_rate_micros(config.exchange_rate_micros)
    return quantize_rate(settings.default_exchange_rate_ves_per_usd)


def resolve_exchange_rate(
    db: Session,
    currency: Currency,
    provided_rate: Decimal | None,
    on_date: date | None = None,
) -> Decimal:
    if currency == Currency.USD:
        return quantize_rate(ONE)
    if provided_rate is not None:
        return quantize_rate(provided_rate)
    latest = get_latest_exchange_rate(db, on_date)
    if latest is not None:
        return from_rate_micros(latest.rate_micros)
    config = db.get(AppConfig, 1)
    if config is not None:
        return from_rate_micros(config.exchange_rate_micros)
    raise ApiError(
        400,
        "EXCHANGE_RATE_REQUIRED",
        "Debes indicar una tasa de cambio VES/USD o guardarla en la configuracion.",
    )


def convert_to_usd(amount: Decimal, currency: Currency | str, exchange_rate: Decimal) -> Decimal:
    currency_value = currency.value if isinstance(currency, Currency) else currency
    if currency_value == Currency.USD.value:
        return quantize_money(amount)
    rate = quantize_rate(exchange_rate)
    if rate <= 0:
        raise ApiError(400, "INVALID_EXCHANGE_RATE", "La tasa de cambio debe ser mayor que cero.")
    with localcontext() as context:
        context.prec = 38
        converted = amount / rate
    normalized = quantize_money(converted)
    if normalized > MAX_MONEY:
        raise ApiError(400, "AMOUNT_TOO_LARGE", "El monto convertido excede el máximo permitido.")
    return normalized


def convert_usd_to_ves(amount_usd: Decimal, exchange_rate: Decimal) -> Decimal:
    with localcontext() as context:
        context.prec = 38
        converted = amount_usd * exchange_rate
    return quantize_money(converted)


def calculate_suggested_roundup(amount_usd: Decimal) -> Decimal:  # re-export explícito
    from app.money import calculate_suggested_roundup as _calculate

    return _calculate(amount_usd)


def transaction_to_response(transaction: Transaction) -> TransactionResponse:
    currency = Currency(transaction.currency)
    amount = from_minor_units(transaction.amount_minor)
    amount_usd = from_minor_units(transaction.amount_usd_minor)
    exchange_rate = from_rate_micros(transaction.exchange_rate_micros)
    amount_ves = amount if currency == Currency.VES else convert_usd_to_ves(amount_usd, exchange_rate)
    return TransactionResponse(
        id=transaction.id,
        client_id=UUID(transaction.client_id),
        type=TransactionType(transaction.type),
        amount=amount,
        currency=currency,
        amount_usd=amount_usd,
        amount_ves=amount_ves,
        exchange_rate=exchange_rate,
        category=Category(transaction.category),
        description=transaction.description,
        occurred_on=transaction.occurred_on,
        goal_id=transaction.goal_id,
        suggested_roundup_usd=from_minor_units(transaction.suggested_roundup_minor),
        created_at=ensure_utc(transaction.created_at),
    )


def exchange_rate_to_response(exchange_rate: ExchangeRate) -> ExchangeRateResponse:
    return ExchangeRateResponse(
        id=exchange_rate.id,
        rate=from_rate_micros(exchange_rate.rate_micros),
        source=exchange_rate.source,
        effective_date=exchange_rate.effective_date,
        created_at=ensure_utc(exchange_rate.created_at),
    )


def get_transaction_by_client_id(db: Session, client_id: UUID | str) -> Transaction | None:
    return db.scalar(select(Transaction).where(Transaction.client_id == str(client_id)))


def get_transaction_or_404(db: Session, transaction_id: int) -> Transaction:
    transaction = db.get(Transaction, transaction_id)
    if transaction is None:
        raise ApiError(404, "TRANSACTION_NOT_FOUND", "La transacción no existe.")
    return transaction


def get_goal_or_404(db: Session, goal_id: int) -> Goal:
    goal = db.get(Goal, goal_id)
    if goal is None:
        raise ApiError(404, "GOAL_NOT_FOUND", "La meta de ahorro no existe.")
    return goal


def _goal_saved_minor(db: Session, goal_id: int) -> int:
    saved = db.scalar(
        select(func.coalesce(func.sum(Transaction.amount_usd_minor), 0)).where(
            Transaction.goal_id == goal_id,
            Transaction.type == TransactionType.GOAL_CONTRIBUTION.value,
        )
    )
    return int(saved or 0)


def goal_to_response(
    goal: Goal,
    *,
    current_minor: int | None = None,
    ves_rate: Decimal | None = None,
) -> GoalResponse:
    if current_minor is None:
        raise ValueError("current_minor es obligatorio para serializar una meta")
    target = from_minor_units(goal.target_amount_minor)
    current = from_minor_units(current_minor)
    remaining = max(target - current, ZERO_MONEY)
    completed = current >= target
    if target > 0:
        with localcontext() as context:
            context.prec = 38
            raw_progress = current * Decimal(100) / target
        progress = min(raw_progress.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP), Decimal("100.00"))
    else:
        progress = ZERO_MONEY
    target_ves = convert_usd_to_ves(target, ves_rate) if ves_rate is not None else None
    current_ves = convert_usd_to_ves(current, ves_rate) if ves_rate is not None else None
    return GoalResponse(
        id=goal.id,
        name=goal.name,
        target_amount_usd=target,
        current_amount_usd=current,
        remaining_amount_usd=remaining,
        progress_percent=progress,
        completed=completed,
        target_amount_ves=target_ves,
        current_amount_ves=current_ves,
        target_date=goal.target_date,
        note=goal.note,
        created_at=ensure_utc(goal.created_at),
        updated_at=ensure_utc(goal.updated_at),
    )


def serialize_goal(db: Session, goal: Goal, *, ves_rate: Decimal | None = None) -> GoalResponse:
    return goal_to_response(
        goal,
        current_minor=_goal_saved_minor(db, goal.id),
        ves_rate=ves_rate,
    )


def create_goal(db: Session, payload: GoalCreate) -> GoalResponse:
    goal = Goal(
        name=payload.name,
        target_amount_minor=to_minor_units(payload.target_amount),
        target_date=payload.target_date,
        note=payload.note,
    )
    db.add(goal)
    db.commit()
    db.refresh(goal)
    rate = get_effective_rate(db)
    return goal_to_response(goal, current_minor=0, ves_rate=rate)


def list_goals(db: Session) -> list[GoalResponse]:
    goals = list(db.scalars(select(Goal).order_by(Goal.created_at.desc(), Goal.id.desc())))
    if not goals:
        return []
    sums = {
        int(goal_id): int(total or 0)
        for goal_id, total in db.execute(
            select(
                Transaction.goal_id,
                func.coalesce(func.sum(Transaction.amount_usd_minor), 0),
            )
            .where(
                Transaction.goal_id.is_not(None),
                Transaction.type == TransactionType.GOAL_CONTRIBUTION.value,
            )
            .group_by(Transaction.goal_id)
        )
    }
    rate = get_effective_rate(db)
    return [
        goal_to_response(goal, current_minor=sums.get(goal.id, 0), ves_rate=rate)
        for goal in goals
    ]


def update_goal(db: Session, goal_id: int, payload: GoalUpdate) -> GoalResponse:
    goal = get_goal_or_404(db, goal_id)
    changes = payload.model_dump(exclude_unset=True)
    if "name" in changes and changes["name"] is None:
        raise ApiError(400, "INVALID_GOAL_NAME", "El nombre de la meta no puede estar vacío.")
    if "target_amount" in changes:
        if changes["target_amount"] is None:
            raise ApiError(400, "INVALID_GOAL_TARGET", "El monto objetivo no puede estar vacío.")
        goal.target_amount_minor = to_minor_units(changes["target_amount"])
    if "name" in changes:
        goal.name = changes["name"]
    if "target_date" in changes:
        goal.target_date = changes["target_date"]
    if "note" in changes:
        goal.note = changes["note"]
    goal.updated_at = utc_now()
    db.commit()
    db.refresh(goal)
    rate = get_effective_rate(db)
    return serialize_goal(db, goal, ves_rate=rate)


def delete_goal(db: Session, goal_id: int) -> None:
    goal = get_goal_or_404(db, goal_id)
    contribution_count = db.scalar(
        select(func.count(Transaction.id)).where(Transaction.goal_id == goal.id)
    )
    if contribution_count:
        raise ApiError(
            409,
            "GOAL_HAS_CONTRIBUTIONS",
            "No se puede eliminar una meta con aportes registrados. Conserva el historial financiero.",
        )
    db.delete(goal)
    db.commit()


def _build_transaction(
    db: Session,
    payload: TransactionCreate,
) -> Transaction:
    if payload.type == TransactionType.GOAL_CONTRIBUTION:
        get_goal_or_404(db, payload.goal_id or 0)

    rate = resolve_exchange_rate(
        db,
        payload.currency,
        payload.exchange_rate,
        payload.occurred_on,
    )
    amount_usd = convert_to_usd(payload.amount, payload.currency, rate)
    roundup = (
        calculate_suggested_roundup(amount_usd)
        if payload.type == TransactionType.EXPENSE
        else ZERO_MONEY
    )
    return Transaction(
        client_id=str(payload.client_id),
        type=payload.type.value,
        amount_minor=to_minor_units(payload.amount),
        currency=payload.currency.value,
        exchange_rate_micros=to_rate_micros(rate),
        amount_usd_minor=to_minor_units(amount_usd),
        category=payload.category.value,
        description=payload.description,
        occurred_on=payload.occurred_on,
        goal_id=payload.goal_id,
        suggested_roundup_minor=to_minor_units(roundup),
    )


def _transaction_matches(existing: Transaction, payload: TransactionCreate) -> bool:
    if existing.type != payload.type.value:
        return False
    if existing.amount_minor != to_minor_units(payload.amount):
        return False
    if existing.currency != payload.currency.value:
        return False
    if existing.category != payload.category.value:
        return False
    if existing.description != payload.description:
        return False
    if existing.occurred_on != payload.occurred_on:
        return False
    if existing.goal_id != payload.goal_id:
        return False
    if payload.currency == Currency.VES and payload.exchange_rate is not None:
        if existing.exchange_rate_micros != to_rate_micros(payload.exchange_rate):
            return False
    return True


def create_transaction(
    db: Session,
    payload: TransactionCreate,
) -> tuple[Transaction, bool]:
    existing = get_transaction_by_client_id(db, payload.client_id)
    if existing is not None:
        if not _transaction_matches(existing, payload):
            raise ApiError(
                409,
                "IDEMPOTENCY_CONFLICT",
                "Ese client_id ya fue usado con datos diferentes. Usa un client_id nuevo.",
            )
        return existing, False

    transaction = _build_transaction(db, payload)
    db.add(transaction)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = get_transaction_by_client_id(db, payload.client_id)
        if existing is not None:
            if not _transaction_matches(existing, payload):
                raise ApiError(
                    409,
                    "IDEMPOTENCY_CONFLICT",
                    "Ese client_id ya fue usado con datos diferentes. Usa un client_id nuevo.",
                ) from None
            return existing, False
        raise ApiError(
            409,
            "CONFLICT",
            "No se pudo guardar la transacción. Verifica la meta y vuelve a intentarlo.",
        ) from None
    db.refresh(transaction)
    return transaction, True


def create_goal_contribution(
    db: Session,
    goal_id: int,
    payload: GoalContributionCreate,
) -> tuple[Transaction, GoalResponse, bool]:
    goal = get_goal_or_404(db, goal_id)
    transaction_payload = TransactionCreate(
        client_id=payload.client_id,
        type=TransactionType.GOAL_CONTRIBUTION,
        amount=payload.amount,
        currency=payload.currency,
        category=Category.OTROS,
        description=payload.note,
        occurred_on=payload.occurred_on,
        exchange_rate=payload.exchange_rate,
        goal_id=goal_id,
    )
    existing = get_transaction_by_client_id(db, payload.client_id)
    if existing is not None:
        if existing.type != TransactionType.GOAL_CONTRIBUTION.value or existing.goal_id != goal_id or not _transaction_matches(existing, transaction_payload):
            raise ApiError(
                409,
                "IDEMPOTENCY_CONFLICT",
                "Ese client_id ya fue usado para otra operación o con datos diferentes.",
            )
        rate = get_effective_rate(db)
        return existing, serialize_goal(db, goal, ves_rate=rate), False

    transaction, created = create_transaction(db, transaction_payload)
    rate = get_effective_rate(db)
    return transaction, serialize_goal(db, goal, ves_rate=rate), created


def list_transactions(
    db: Session,
    *,
    period: tuple[date, date] | None,
    transaction_type: TransactionType | None,
    category: Category | None,
    currency: Currency | None,
    limit: int,
    offset: int,
) -> TransactionListResponse:
    filters = []
    if period is not None:
        filters.extend(
            [Transaction.occurred_on >= period[0], Transaction.occurred_on <= period[1]]
        )
    if transaction_type is not None:
        filters.append(Transaction.type == transaction_type.value)
    if category is not None:
        filters.append(Transaction.category == category.value)
    if currency is not None:
        filters.append(Transaction.currency == currency.value)

    total = int(db.scalar(select(func.count(Transaction.id)).where(*filters)) or 0)
    items = list(
        db.scalars(
            select(Transaction)
            .where(*filters)
            .order_by(
                Transaction.occurred_on.desc(),
                Transaction.created_at.desc(),
                Transaction.id.desc(),
            )
            .limit(limit)
            .offset(offset)
        )
    )
    grouped = {
        row_type: int(row_total or 0)
        for row_type, row_total in db.execute(
            select(
                Transaction.type,
                func.coalesce(func.sum(Transaction.amount_usd_minor), 0),
            )
            .where(*filters)
            .group_by(Transaction.type)
        )
    }
    income = grouped.get(TransactionType.INCOME.value, 0)
    expenses = grouped.get(TransactionType.EXPENSE.value, 0)
    contributions = grouped.get(TransactionType.GOAL_CONTRIBUTION.value, 0)
    return TransactionListResponse(
        items=[transaction_to_response(item) for item in items],
        total=total,
        offset=offset,
        limit=limit,
        totals=TransactionTotals(
            income_usd=from_minor_units(income),
            expenses_usd=from_minor_units(expenses),
            goal_contributions_usd=from_minor_units(contributions),
            net_usd=from_minor_units(income - expenses - contributions),
        ),
    )


def delete_transaction(db: Session, transaction_id: int) -> None:
    transaction = get_transaction_or_404(db, transaction_id)
    db.delete(transaction)
    db.commit()


def _days_remaining(start: date, end: date, today: date) -> int:
    if start <= today <= end:
        return max((end - today).days + 1, 0)
    if today < start:
        return (end - start).days + 1
    return 0


def _month_totals(db: Session, start: date, end: date) -> tuple[int, int, int]:
    grouped = {
        row_type: int(row_total or 0)
        for row_type, row_total in db.execute(
            select(
                Transaction.type,
                func.coalesce(func.sum(Transaction.amount_usd_minor), 0),
            )
            .where(Transaction.occurred_on >= start, Transaction.occurred_on <= end)
            .group_by(Transaction.type)
        )
    }
    return (
        grouped.get(TransactionType.INCOME.value, 0),
        grouped.get(TransactionType.EXPENSE.value, 0),
        grouped.get(TransactionType.GOAL_CONTRIBUTION.value, 0),
    )


def _daily_budget(balance_minor: int, days_remaining: int) -> Decimal:
    if days_remaining <= 0 or balance_minor <= 0:
        return ZERO_MONEY
    with localcontext() as context:
        context.prec = 38
        budget = Decimal(balance_minor) / Decimal(100) / Decimal(days_remaining)
    return quantize_money(budget)


def get_month_summary(db: Session, month: str | None = None) -> SummaryResponse:
    start, end = month_bounds(month)
    today = utc_today()
    income, expenses, contributions = _month_totals(db, start, end)
    balance = income - expenses - contributions
    remaining_days = _days_remaining(start, end, today)
    daily_budget = _daily_budget(balance, remaining_days)

    category_rows = db.execute(
        select(
            Transaction.category,
            func.coalesce(func.sum(Transaction.amount_usd_minor), 0),
            func.count(Transaction.id),
        )
        .where(
            Transaction.occurred_on >= start,
            Transaction.occurred_on <= end,
            Transaction.type == TransactionType.EXPENSE.value,
        )
        .group_by(Transaction.category)
        .order_by(func.coalesce(func.sum(Transaction.amount_usd_minor), 0).desc())
    )
    category_breakdown = [
        CategoryBreakdownItem(
            category=Category(category_value),
            total_usd=from_minor_units(int(total or 0)),
            count=int(count or 0),
        )
        for category_value, total, count in category_rows
    ]
    recent = list(
        db.scalars(
            select(Transaction)
            .where(Transaction.occurred_on >= start, Transaction.occurred_on <= end)
            .order_by(
                Transaction.occurred_on.desc(),
                Transaction.created_at.desc(),
                Transaction.id.desc(),
            )
            .limit(8)
        )
    )
    total_saved = db.scalar(
        select(func.coalesce(func.sum(Transaction.amount_usd_minor), 0)).where(
            Transaction.type == TransactionType.GOAL_CONTRIBUTION.value
        )
    )
    return SummaryResponse(
        period_start=start,
        period_end=end,
        generated_at=utc_now(),
        income_usd=from_minor_units(income),
        expenses_usd=from_minor_units(expenses),
        goal_contributions_usd=from_minor_units(contributions),
        balance_usd=from_minor_units(balance),
        goals_saved_total_usd=from_minor_units(int(total_saved or 0)),
        daily_budget_usd=daily_budget,
        days_remaining=remaining_days,
        category_breakdown=category_breakdown,
        recent_transactions=[transaction_to_response(item) for item in recent],
    )


def get_daily_budget(db: Session, month: str | None = None) -> DailyBudgetResponse:
    start, end = month_bounds(month)
    today = utc_today()
    income, expenses, contributions = _month_totals(db, start, end)
    balance = income - expenses - contributions
    remaining_days = _days_remaining(start, end, today)
    daily_budget = _daily_budget(balance, remaining_days)
    spent_today_minor = 0
    if start <= today <= end:
        spent_today_minor = int(
            db.scalar(
                select(func.coalesce(func.sum(Transaction.amount_usd_minor), 0)).where(
                    Transaction.occurred_on == today,
                    Transaction.type == TransactionType.EXPENSE.value,
                )
            )
            or 0
        )
    spent_today = from_minor_units(spent_today_minor)
    available_today = max(daily_budget - spent_today, ZERO_MONEY)
    return DailyBudgetResponse(
        date=today,
        month_start=start,
        month_end=end,
        income_usd=from_minor_units(income),
        expenses_usd=from_minor_units(expenses),
        goal_contributions_usd=from_minor_units(contributions),
        remaining_balance_usd=from_minor_units(balance),
        days_remaining=remaining_days,
        daily_budget_usd=daily_budget,
        spent_today_usd=spent_today,
        available_today_usd=available_today,
    )


def weekly_metrics(db: Session, end_date: date | None = None) -> WeeklyMetrics:
    end = end_date or utc_today()
    start = end - timedelta(days=6)
    income, expenses, contributions = _month_totals(db, start, end)
    count = int(
        db.scalar(
            select(func.count(Transaction.id)).where(
                Transaction.occurred_on >= start,
                Transaction.occurred_on <= end,
            )
        )
        or 0
    )
    top_row = db.execute(
        select(
            Transaction.category,
            func.coalesce(func.sum(Transaction.amount_usd_minor), 0),
        )
        .where(
            Transaction.occurred_on >= start,
            Transaction.occurred_on <= end,
            Transaction.type == TransactionType.EXPENSE.value,
        )
        .group_by(Transaction.category)
        .order_by(func.coalesce(func.sum(Transaction.amount_usd_minor), 0).desc())
        .limit(1)
    ).first()
    top_category = Category(top_row[0]) if top_row is not None else None
    top_category_minor = int(top_row[1] or 0) if top_row is not None else 0
    return WeeklyMetrics(
        start_date=start,
        end_date=end,
        income_usd=from_minor_units(income),
        expenses_usd=from_minor_units(expenses),
        goal_contributions_usd=from_minor_units(contributions),
        net_usd=from_minor_units(income - expenses - contributions),
        transaction_count=count,
        top_category=top_category,
        top_category_usd=from_minor_units(top_category_minor),
    )


def create_exchange_rate(db: Session, payload: ExchangeRateCreate) -> ExchangeRateResponse:
    exchange_rate = ExchangeRate(
        rate_micros=to_rate_micros(payload.rate),
        source=payload.source,
        effective_date=payload.effective_date,
    )
    db.add(exchange_rate)
    db.commit()
    db.refresh(exchange_rate)
    return exchange_rate_to_response(exchange_rate)


def list_exchange_rates(db: Session, limit: int = 30) -> list[ExchangeRateResponse]:
    rows = db.scalars(
        select(ExchangeRate)
        .order_by(
            ExchangeRate.effective_date.desc(),
            ExchangeRate.created_at.desc(),
            ExchangeRate.id.desc(),
        )
        .limit(limit)
    )
    return [exchange_rate_to_response(row) for row in rows]


def get_config(db: Session) -> FinancialConfig:
    row = db.get(AppConfig, 1)
    if row is None:
        return FinancialConfig(
            base_salary=ZERO_MONEY,
            salary_currency=Currency.USD,
            pay_cycle=PayCycle.BIWEEKLY,
            next_payday=utc_today(),
            exchange_rate_ves_per_usd=quantize_rate(
                settings.default_exchange_rate_ves_per_usd
            ),
            fixed_payments_reserve_usd=ZERO_MONEY,
        )
    return FinancialConfig(
        base_salary=from_minor_units(row.base_salary_minor),
        salary_currency=Currency(row.salary_currency),
        pay_cycle=PayCycle(row.pay_cycle),
        next_payday=row.next_payday,
        exchange_rate_ves_per_usd=from_rate_micros(row.exchange_rate_micros),
        fixed_payments_reserve_usd=from_minor_units(row.fixed_reserve_minor),
    )


def update_config(db: Session, payload: FinancialConfig) -> FinancialConfig:
    row = db.get(AppConfig, 1)
    if row is None:
        row = AppConfig(id=1)
        db.add(row)
    row.base_salary_minor = to_minor_units(payload.base_salary)
    row.salary_currency = payload.salary_currency.value
    row.pay_cycle = payload.pay_cycle.value
    row.next_payday = payload.next_payday
    row.exchange_rate_micros = to_rate_micros(payload.exchange_rate_ves_per_usd)
    row.fixed_reserve_minor = to_minor_units(payload.fixed_payments_reserve_usd)
    row.updated_at = utc_now()
    db.add(
        ExchangeRate(
            rate_micros=to_rate_micros(payload.exchange_rate_ves_per_usd),
            source="config",
            effective_date=utc_today(),
        )
    )
    db.commit()
    db.refresh(row)
    return get_config(db)


def _add_one_month(value: date) -> date:
    year = value.year + (1 if value.month == 12 else 0)
    month = 1 if value.month == 12 else value.month + 1
    day = min(value.day, calendar.monthrange(year, month)[1])
    return date(year, month, day)


def _roll_next_payday(value: date, cycle: PayCycle, today: date) -> date:
    current = value
    while current < today:
        if cycle == PayCycle.WEEKLY:
            current += timedelta(days=7)
        elif cycle == PayCycle.BIWEEKLY:
            current += timedelta(days=14)
        else:
            current = _add_one_month(current)
    return current


def get_dashboard_summary(db: Session) -> DashboardSummaryResponse:
    start, end = month_bounds()
    today = utc_today()
    income, expenses, contributions = _month_totals(db, start, end)
    config = db.get(AppConfig, 1)
    fixed_reserve_minor = int(config.fixed_reserve_minor if config is not None else 0)
    pay_cycle = PayCycle(config.pay_cycle) if config is not None else PayCycle.BIWEEKLY
    stored_payday = config.next_payday if config is not None else today
    next_payday = _roll_next_payday(stored_payday, pay_cycle, today)
    days_until = max((next_payday - today).days, 0)
    available_minor = income - expenses - contributions - fixed_reserve_minor
    goals_saved_minor = int(
        db.scalar(
            select(func.coalesce(func.sum(Transaction.amount_usd_minor), 0)).where(
                Transaction.type == TransactionType.GOAL_CONTRIBUTION.value
            )
        )
        or 0
    )
    rate = get_effective_rate(db, today)
    safe_budget = _daily_budget(max(available_minor, 0), max(days_until, 1))
    available = from_minor_units(available_minor)
    recent = list(
        db.scalars(
            select(Transaction)
            .where(Transaction.occurred_on >= start, Transaction.occurred_on <= end)
            .order_by(
                Transaction.occurred_on.desc(),
                Transaction.created_at.desc(),
                Transaction.id.desc(),
            )
            .limit(8)
        )
    )
    return DashboardSummaryResponse(
        available_balance_usd=available,
        available_balance_ves=convert_usd_to_ves(available, rate),
        safe_daily_budget_usd=safe_budget,
        safe_daily_budget_ves=convert_usd_to_ves(safe_budget, rate),
        days_until_next_payday=days_until,
        exchange_rate_ves_per_usd=rate,
        income_usd=from_minor_units(income),
        expenses_usd=from_minor_units(expenses),
        goal_contributions_usd=from_minor_units(contributions),
        goals_saved_total_usd=from_minor_units(goals_saved_minor),
        fixed_payments_reserve_usd=from_minor_units(fixed_reserve_minor),
        next_payday=next_payday,
        recent_transactions=[transaction_to_response(item) for item in recent],
        generated_at=utc_now(),
    )


def build_parsed_expense_items(
    db: Session,
    raw_items: list[dict[str, object]],
    *,
    reference_date: date,
    default_currency: Currency,
    provided_rate: Decimal | None = None,
) -> list[ParsedExpenseItem]:
    result: list[ParsedExpenseItem] = []
    for raw in raw_items:
        if not isinstance(raw, dict):
            raise AIServiceError("DeepSeek devolvio un elemento invalido.")
        raw_type = raw.get("type")
        if raw_type is not None:
            try:
                parsed_type = TransactionType(str(raw_type).lower())
            except ValueError as exc:
                raise AIServiceError("DeepSeek devolvio un tipo invalido.") from exc
            if parsed_type != TransactionType.EXPENSE:
                raise AIServiceError("DeepSeek devolvio un movimiento que no es un gasto.")
        try:
            amount = quantize_money(decimal_from_value(raw.get("amount")))
        except (InvalidOperation, TypeError, ValueError) as exc:
            raise AIServiceError("DeepSeek devolvio un monto invalido.") from exc
        if amount <= 0:
            raise AIServiceError("DeepSeek devolvio un monto invalido.")

        raw_currency = raw.get("currency") or default_currency
        try:
            currency = (
                raw_currency
                if isinstance(raw_currency, Currency)
                else Currency(str(raw_currency).upper())
            )
        except ValueError as exc:
            raise AIServiceError("DeepSeek devolvio una moneda invalida.") from exc

        raw_category = raw.get("category") or Category.OTROS
        try:
            category = (
                raw_category
                if isinstance(raw_category, Category)
                else Category(str(raw_category).lower())
            )
        except ValueError as exc:
            raise AIServiceError("DeepSeek devolvio una categoria invalida.") from exc

        raw_date = raw.get("occurred_on")
        if raw_date is None:
            occurred_on = reference_date
        elif isinstance(raw_date, datetime):
            occurred_on = raw_date.date()
        elif isinstance(raw_date, date):
            occurred_on = raw_date
        else:
            try:
                occurred_on = date.fromisoformat(str(raw_date)[:10])
            except ValueError as exc:
                raise AIServiceError("DeepSeek devolvio una fecha invalida.") from exc

        raw_description = raw.get("description")
        description = str(raw_description).strip() if raw_description is not None else ""
        if not description:
            description = f"Gasto de {category.value}"
        description = description[:300]

        rate = resolve_exchange_rate(db, currency, provided_rate, occurred_on)
        amount_usd = convert_to_usd(amount, currency, rate)
        roundup = calculate_suggested_roundup(amount_usd)
        result.append(
            ParsedExpenseItem(
                type=TransactionType.EXPENSE,
                description=description,
                amount=amount,
                currency=currency,
                category=category,
                occurred_on=occurred_on,
                amount_usd=amount_usd,
                exchange_rate_used=rate,
                suggested_roundup_usd=roundup,
            )
        )
    if not result:
        raise AIServiceError("DeepSeek no identifico gastos en el mensaje.")
    return result


def enrich_ai_expense(
    db: Session,
    *,
    amount: Decimal,
    currency: Currency,
    occurred_on: date,
    provided_rate: Decimal | None,
) -> tuple[Decimal | None, Decimal | None, Decimal | None]:
    rate = resolve_exchange_rate(db, currency, provided_rate, occurred_on)
    amount_usd = convert_to_usd(amount, currency, rate)
    roundup = calculate_suggested_roundup(amount_usd)
    return amount_usd, rate, roundup

