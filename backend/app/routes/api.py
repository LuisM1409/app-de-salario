from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.errors import ApiError
from app.json_response import json_response
from app.schemas import (
    Category,
    Currency,
    DailyBudgetResponse,
    DashboardSummaryResponse,
    ExchangeRateCreate,
    ExchangeRateListResponse,
    FinancialConfig,
    GoalContributionCreate,
    GoalContributionResponse,
    GoalCreate,
    GoalResponse,
    GoalUpdate,
    HealthResponse,
    ParseExpenseRequest,
    ParseExpenseResponse,
    SummaryResponse,
    TransactionCreate,
    TransactionListResponse,
    TransactionResponse,
    TransactionType,
    WeeklySummaryResponse,
    utc_now,
)
from app.services import finance_service
from app.services.deepseek_service import (
    AIServiceError,
    ai_unavailable_message,
    deepseek_service,
)


router = APIRouter()


def _ai_unavailable(exc: Exception) -> ApiError:
    return ApiError(502, "AI_PARSE_UNAVAILABLE", ai_unavailable_message())


@router.get("/health")
def health(db: Session = Depends(get_db)):
    database = db.get_bind().url.get_backend_name()
    return json_response(
        HealthResponse(
            status="ok",
            app=settings.app_name,
            environment=settings.environment,
            database=database,
        )
    )


@router.get("/config")
def read_config(db: Session = Depends(get_db)):
    return json_response(finance_service.get_config(db))


@router.put("/config")
def replace_config(payload: FinancialConfig, db: Session = Depends(get_db)):
    return json_response(finance_service.update_config(db, payload))


@router.patch("/config")
def patch_config(payload: FinancialConfig, db: Session = Depends(get_db)):
    return json_response(finance_service.update_config(db, payload))


@router.get("/dashboard/summary")
def dashboard_summary(db: Session = Depends(get_db)):
    return json_response(finance_service.get_dashboard_summary(db))


@router.get("/summary")
def month_summary(
    month: str | None = Query(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$"),
    db: Session = Depends(get_db),
):
    return json_response(finance_service.get_month_summary(db, month))


@router.get("/budget/daily")
def daily_budget(
    month: str | None = Query(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$"),
    db: Session = Depends(get_db),
):
    return json_response(finance_service.get_daily_budget(db, month))


@router.get("/transactions")
def list_transactions(
    month: str | None = Query(default=None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$"),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    transaction_type: TransactionType | None = Query(default=None, alias="type"),
    category: Category | None = Query(default=None),
    currency: Currency | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    period = finance_service.date_range_bounds(
        month=month,
        date_from=date_from,
        date_to=date_to,
    )
    return json_response(
        finance_service.list_transactions(
            db,
            period=period,
            transaction_type=transaction_type,
            category=category,
            currency=currency,
            limit=limit,
            offset=offset,
        )
    )


@router.post("/transactions")
def create_transaction(payload: TransactionCreate, db: Session = Depends(get_db)):
    transaction, created = finance_service.create_transaction(db, payload)
    return json_response(
        finance_service.transaction_to_response(transaction),
        status_code=201 if created else 200,
    )


@router.get("/transactions/{transaction_id}")
def get_transaction(transaction_id: int, db: Session = Depends(get_db)):
    transaction = finance_service.get_transaction_or_404(db, transaction_id)
    return json_response(finance_service.transaction_to_response(transaction))


@router.delete("/transactions/{transaction_id}")
def delete_transaction(transaction_id: int, db: Session = Depends(get_db)):
    finance_service.delete_transaction(db, transaction_id)
    return json_response({"deleted": True, "id": transaction_id})


@router.get("/goals")
def list_goals(db: Session = Depends(get_db)):
    return json_response({"items": finance_service.list_goals(db)})


@router.post("/goals")
def create_goal(payload: GoalCreate, db: Session = Depends(get_db)):
    return json_response(finance_service.create_goal(db, payload), status_code=201)


@router.get("/goals/{goal_id}")
def get_goal(goal_id: int, db: Session = Depends(get_db)):
    goal = finance_service.get_goal_or_404(db, goal_id)
    rate = finance_service.get_effective_rate(db)
    return json_response(finance_service.serialize_goal(db, goal, ves_rate=rate))


@router.patch("/goals/{goal_id}")
def patch_goal(
    goal_id: int,
    payload: GoalUpdate,
    db: Session = Depends(get_db),
):
    return json_response(finance_service.update_goal(db, goal_id, payload))


@router.put("/goals/{goal_id}")
def replace_goal(
    goal_id: int,
    payload: GoalUpdate,
    db: Session = Depends(get_db),
):
    return json_response(finance_service.update_goal(db, goal_id, payload))


@router.delete("/goals/{goal_id}")
def delete_goal(goal_id: int, db: Session = Depends(get_db)):
    finance_service.delete_goal(db, goal_id)
    return json_response({"deleted": True, "id": goal_id})


@router.post("/goals/{goal_id}/contribute")
def contribute_to_goal(
    goal_id: int,
    payload: GoalContributionCreate,
    db: Session = Depends(get_db),
):
    transaction, goal, created = finance_service.create_goal_contribution(
        db, goal_id, payload
    )
    transaction_data = finance_service.transaction_to_response(transaction)
    response = GoalContributionResponse(
        **transaction_data.model_dump(),
        goal=goal,
    )
    return json_response(response, status_code=201 if created else 200)


@router.get("/exchange-rates")
def list_exchange_rates(
    limit: int = Query(default=30, ge=1, le=200),
    db: Session = Depends(get_db),
):
    return json_response(
        ExchangeRateListResponse(items=finance_service.list_exchange_rates(db, limit))
    )


@router.post("/exchange-rates")
def create_exchange_rate(payload: ExchangeRateCreate, db: Session = Depends(get_db)):
    return json_response(
        finance_service.create_exchange_rate(db, payload),
        status_code=201,
    )


@router.post("/ai/parse-expense")
async def parse_expense(payload: ParseExpenseRequest, db: Session = Depends(get_db)):
    try:
        raw_items = await deepseek_service.parse_expenses(
            text=payload.content,
            default_currency=payload.default_currency,
            today_iso=payload.reference_date.isoformat(),
        )
        items = finance_service.build_parsed_expense_items(
            db,
            raw_items,
            reference_date=payload.reference_date,
            default_currency=payload.default_currency,
            provided_rate=payload.exchange_rate,
        )
    except AIServiceError as exc:
        raise _ai_unavailable(exc) from exc
    return json_response(
        ParseExpenseResponse(items=items, generated_at=utc_now())
    )


@router.get("/ai/weekly-summary")
async def weekly_summary(db: Session = Depends(get_db)):
    metrics = finance_service.weekly_metrics(db)
    try:
        summary = await deepseek_service.weekly_summary(metrics)
    except AIServiceError as exc:
        raise _ai_unavailable(exc) from exc
    return json_response(
        WeeklySummaryResponse(
            summary=summary,
            generated_at=utc_now(),
            metrics=metrics,
        )
    )
