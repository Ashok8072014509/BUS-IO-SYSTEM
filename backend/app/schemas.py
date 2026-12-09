from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, field_validator, model_validator

EXPENSE_CATEGORIES = (
    "Maintenance",
    "Repairs",
    "Spare Parts",
    "Insurance",
    "Tax",
    "Permit",
    "Office Expenses",
    "Other Expenses",
)

ExpenseCategoryType = Literal[
    "Maintenance",
    "Repairs",
    "Spare Parts",
    "Insurance",
    "Tax",
    "Permit",
    "Office Expenses",
    "Other Expenses",
]

TWO_PLACES = Decimal("0.01")


def _serialize_money(value: Decimal) -> float:
    return float(value.quantize(TWO_PLACES, rounding=ROUND_HALF_UP))


MoneyOut = Annotated[
    Decimal,
    PlainSerializer(_serialize_money, return_type=float, when_used="json"),
]


def _validate_non_negative_decimal(value: Decimal | int | float | str) -> Decimal:
    try:
        dec = Decimal(str(value))
    except Exception as exc:
        raise ValueError("Invalid monetary amount.") from exc
    if not dec.is_finite():
        raise ValueError("Monetary amount must be finite.")
    if dec < Decimal("0"):
        raise ValueError("Monetary amount cannot be negative.")
    return dec.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


class BusBase(BaseModel):
    bus_number: str = Field(..., min_length=1, max_length=50)
    route_name: str = Field(..., min_length=1, max_length=150)

    @field_validator("bus_number", "route_name")
    @classmethod
    def strip_required_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be blank.")
        return cleaned


class BusCreate(BusBase):
    pass


class BusUpdate(BusBase):
    pass


class BusResponse(BusBase):
    id: int
    created_at: datetime
    daily_records_count: int = 0
    additional_expenses_count: int = 0

    model_config = ConfigDict(from_attributes=True)


class DailyIncomePayload(BaseModel):
    """Input payload for Total Amount, Diesel, Salary, and GPay Amount."""

    income_date: date
    bus_id: int | None = None
    bus_number: str | None = Field(default=None, max_length=50)
    route_name: str | None = Field(default=None, max_length=150)
    total_amount: Decimal | None = None
    diesel_expense: Decimal | None = None
    salary_expense: Decimal | None = None
    other_expense: Decimal | None = None
    gpay_amount: Decimal = Decimal("0.00")
    # Backward-compatible aliases
    cash_amount: Decimal | None = None
    daily_income: Decimal | None = None
    fuel_expense: Decimal | None = None
    driver_expense: Decimal | None = None
    conductor_expense: Decimal = Decimal("0.00")
    other_daily_expense: Decimal = Decimal("0.00")
    remarks: str | None = Field(default=None, max_length=1000)

    @field_validator(
        "total_amount",
        "diesel_expense",
        "salary_expense",
        "other_expense",
        "cash_amount",
        "daily_income",
        "fuel_expense",
        "driver_expense",
        mode="before",
    )
    @classmethod
    def validate_optional_money_fields(cls, value):
        if value is None or value == "":
            return None
        return _validate_non_negative_decimal(value)

    @field_validator(
        "gpay_amount",
        "conductor_expense",
        "other_daily_expense",
        mode="before",
    )
    @classmethod
    def validate_money_fields(cls, value):
        if value is None or value == "":
            return Decimal("0.00")
        return _validate_non_negative_decimal(value)

    @field_validator("bus_number", "route_name", "remarks")
    @classmethod
    def normalize_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None

    @model_validator(mode="after")
    def validate_bus_and_amounts(self):
        if self.bus_id is None and not self.bus_number:
            raise ValueError("Either bus_id or bus_number must be provided.")
        if self.bus_id is None and self.bus_number and not self.route_name:
            raise ValueError("Route name is required when creating or identifying a bus by number.")

        # Resolve Total Amount, Diesel, and Salary cleanly
        if self.total_amount is not None:
            resolved_total = self.total_amount
        elif self.daily_income is not None:
            resolved_total = self.daily_income
        elif self.cash_amount is not None:
            resolved_total = (self.cash_amount + self.gpay_amount).quantize(
                TWO_PLACES, rounding=ROUND_HALF_UP
            )
        else:
            resolved_total = Decimal("0.00")

        resolved_diesel = (
            self.diesel_expense
            if self.diesel_expense is not None
            else (self.fuel_expense if self.fuel_expense is not None else Decimal("0.00"))
        )
        resolved_salary = (
            self.salary_expense
            if self.salary_expense is not None
            else (self.driver_expense if self.driver_expense is not None else Decimal("0.00"))
        )

        self.daily_income = resolved_total
        self.total_amount = resolved_total
        self.fuel_expense = resolved_diesel
        self.diesel_expense = resolved_diesel
        self.driver_expense = resolved_salary
        self.salary_expense = resolved_salary
        if self.other_expense is not None:
            self.other_daily_expense = self.other_expense
        else:
            self.other_expense = self.other_daily_expense
        self.cash_amount = Decimal("0.00")
        return self


class DailyIncomeResponse(BaseModel):
    id: int
    bus_id: int
    bus_number: str
    route_name: str
    income_date: date
    total_amount: MoneyOut
    diesel_expense: MoneyOut
    salary_expense: MoneyOut
    other_expense: MoneyOut
    gpay_amount: MoneyOut
    remaining_amount: MoneyOut
    total_remaining_collection: MoneyOut
    # Aliases preserved for consistency
    cash_amount: MoneyOut
    daily_income: MoneyOut
    fuel_expense: MoneyOut
    driver_expense: MoneyOut
    conductor_expense: MoneyOut
    other_daily_expense: MoneyOut
    daily_expenses: MoneyOut
    daily_balance: MoneyOut
    remarks: str | None = None
    created_at: datetime
    updated_at: datetime


class AdditionalExpensePayload(BaseModel):
    expense_date: date
    bus_id: int | None = None
    expense_category: ExpenseCategoryType
    description: str = Field(..., min_length=1, max_length=255)
    amount: Decimal
    payment_details: str | None = Field(default=None, max_length=150)
    remarks: str | None = Field(default=None, max_length=1000)

    @field_validator("amount", mode="before")
    @classmethod
    def validate_positive_amount(cls, value):
        dec = _validate_non_negative_decimal(value)
        if dec <= Decimal("0.00"):
            raise ValueError("Expense amount must be greater than zero.")
        return dec

    @field_validator("description")
    @classmethod
    def strip_description(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Expense description cannot be blank.")
        return cleaned

    @field_validator("payment_details", "remarks")
    @classmethod
    def normalize_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        return cleaned or None


class AdditionalExpenseResponse(BaseModel):
    id: int
    bus_id: int | None
    bus_number: str | None
    route_name: str | None
    is_general: bool
    expense_date: date
    expense_category: str
    description: str
    amount: MoneyOut
    payment_details: str | None = None
    remarks: str | None = None
    created_at: datetime
    updated_at: datetime


class BusFinancialSummary(BaseModel):
    bus_id: int
    bus_number: str
    route_name: str
    total_income: MoneyOut
    total_diesel: MoneyOut
    total_salary: MoneyOut
    total_other_expense: MoneyOut
    total_gpay: MoneyOut
    daily_expenses: MoneyOut
    daily_remaining_total: MoneyOut
    daily_remaining_collection_total: MoneyOut
    additional_expenses: MoneyOut
    total_expenses: MoneyOut
    final_balance: MoneyOut
    total_remaining_collection: MoneyOut


class OverallFinancialSummary(BaseModel):
    month: int
    year: int
    period_label: str
    total_monthly_income: MoneyOut
    total_diesel: MoneyOut
    total_salary: MoneyOut
    total_other_expense: MoneyOut
    total_gpay: MoneyOut
    total_daily_expenses: MoneyOut
    daily_remaining_total: MoneyOut
    daily_remaining_collection_total: MoneyOut
    bus_specific_additional_expenses: MoneyOut
    general_expenses: MoneyOut
    total_additional_expenses: MoneyOut
    total_expenses: MoneyOut
    final_monthly_balance: MoneyOut
    total_remaining_collection: MoneyOut


class MonthlyDashboardResponse(BaseModel):
    summary: OverallFinancialSummary
    bus_summaries: list[BusFinancialSummary]
    daily_records_count: int
    additional_expenses_count: int
