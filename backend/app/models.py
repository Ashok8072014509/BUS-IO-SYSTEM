from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utc_now() -> datetime:
    """Return timezone-naive UTC timestamp for SQLite consistency."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Bus(Base):
    """Registered bus and its assigned route."""

    __tablename__ = "buses"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    bus_number: Mapped[str] = mapped_column(String(50), unique=True, nullable=False, index=True)
    route_name: Mapped[str] = mapped_column(String(150), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now, nullable=False)

    daily_incomes: Mapped[list["DailyIncome"]] = relationship(
        "DailyIncome",
        back_populates="bus",
        passive_deletes=True,
    )
    additional_expenses: Mapped[list["AdditionalExpense"]] = relationship(
        "AdditionalExpense",
        back_populates="bus",
        passive_deletes=True,
    )


class DailyIncome(Base):
    """Daily operating income and daily operating expenses for a single bus."""

    __tablename__ = "daily_income"
    __table_args__ = (
        UniqueConstraint("bus_id", "income_date", name="uq_daily_income_bus_date"),
        CheckConstraint("cash_amount >= 0", name="ck_cash_amount_non_negative"),
        CheckConstraint("gpay_amount >= 0", name="ck_gpay_amount_non_negative"),
        CheckConstraint("daily_income >= 0", name="ck_daily_income_non_negative"),
        CheckConstraint("fuel_expense >= 0", name="ck_fuel_expense_non_negative"),
        CheckConstraint("driver_expense >= 0", name="ck_driver_expense_non_negative"),
        CheckConstraint("conductor_expense >= 0", name="ck_conductor_expense_non_negative"),
        CheckConstraint("other_daily_expense >= 0", name="ck_other_daily_expense_non_negative"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    bus_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("buses.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    income_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    cash_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    gpay_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    daily_income: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    fuel_expense: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    driver_expense: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    conductor_expense: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    other_daily_expense: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal("0.00"))
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    bus: Mapped["Bus"] = relationship("Bus", back_populates="daily_incomes")


class AdditionalExpense(Base):
    """Bus-specific or general additional expenses independent of daily income."""

    __tablename__ = "additional_expenses"
    __table_args__ = (
        CheckConstraint("amount >= 0", name="ck_additional_expense_amount_non_negative"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    bus_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("buses.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    expense_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    expense_category: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    description: Mapped[str] = mapped_column(String(255), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    payment_details: Mapped[str | None] = mapped_column(String(150), nullable=True)
    remarks: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)

    bus: Mapped["Bus | None"] = relationship("Bus", back_populates="additional_expenses")
