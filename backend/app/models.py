from __future__ import annotations

from datetime import date, datetime, timezone

from sqlalchemy import BigInteger, CheckConstraint, Date, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class AppConfig(Base):
    __tablename__ = "app_config"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    base_salary_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    salary_currency: Mapped[str] = mapped_column(String(3), nullable=False, default="USD")
    pay_cycle: Mapped[str] = mapped_column(String(16), nullable=False, default="biweekly")
    next_payday: Mapped[date] = mapped_column(Date, nullable=False)
    exchange_rate_micros: Mapped[int] = mapped_column(BigInteger, nullable=False)
    fixed_reserve_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    __table_args__ = (
        CheckConstraint("base_salary_minor >= 0", name="ck_app_config_salary_non_negative"),
        CheckConstraint(
            "salary_currency IN ('USD', 'VES')", name="ck_app_config_salary_currency"
        ),
        CheckConstraint(
            "pay_cycle IN ('weekly', 'biweekly', 'monthly')",
            name="ck_app_config_pay_cycle",
        ),
        CheckConstraint("exchange_rate_micros > 0", name="ck_app_config_rate_positive"),
        CheckConstraint(
            "fixed_reserve_minor >= 0", name="ck_app_config_reserve_non_negative"
        ),
    )


class Goal(Base):
    __tablename__ = "goals"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    target_amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    target_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    note: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    transactions: Mapped[list["Transaction"]] = relationship(back_populates="goal")

    __table_args__ = (
        CheckConstraint("target_amount_minor > 0", name="ck_goals_target_positive"),
    )


class ExchangeRate(Base):
    __tablename__ = "exchange_rates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    rate_micros: Mapped[int] = mapped_column(BigInteger, nullable=False)
    source: Mapped[str | None] = mapped_column(String(80), nullable=True)
    effective_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    __table_args__ = (
        CheckConstraint("rate_micros > 0", name="ck_exchange_rates_rate_positive"),
        Index("ix_exchange_rates_effective_created", "effective_date", "created_at"),
    )


class Transaction(Base):
    __tablename__ = "transactions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    client_id: Mapped[str] = mapped_column(
        String(36), nullable=False, unique=True, index=True
    )
    type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    exchange_rate_micros: Mapped[int] = mapped_column(BigInteger, nullable=False)
    amount_usd_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    category: Mapped[str] = mapped_column(String(32), nullable=False, default="otros")
    description: Mapped[str | None] = mapped_column(String(300), nullable=True)
    occurred_on: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    goal_id: Mapped[int | None] = mapped_column(
        ForeignKey("goals.id", ondelete="RESTRICT"), nullable=True, index=True
    )
    suggested_roundup_minor: Mapped[int] = mapped_column(
        BigInteger, default=0, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False, index=True
    )

    goal: Mapped[Goal | None] = relationship(back_populates="transactions")

    __table_args__ = (
        CheckConstraint(
            "type IN ('income', 'expense', 'goal_contribution')",
            name="ck_transactions_type",
        ),
        CheckConstraint("currency IN ('USD', 'VES')", name="ck_transactions_currency"),
        CheckConstraint("amount_minor > 0", name="ck_transactions_amount_positive"),
        CheckConstraint(
            "exchange_rate_micros > 0", name="ck_transactions_rate_positive"
        ),
        CheckConstraint(
            "amount_usd_minor >= 0", name="ck_transactions_usd_non_negative"
        ),
        CheckConstraint(
            "suggested_roundup_minor >= 0", name="ck_transactions_roundup_non_negative"
        ),
        Index("ix_transactions_period_type", "occurred_on", "type"),
        Index("ix_transactions_goal_type", "goal_id", "type"),
    )