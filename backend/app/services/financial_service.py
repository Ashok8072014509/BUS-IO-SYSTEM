import calendar
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from ..models import AdditionalExpense, Bus, DailyIncome
from ..schemas import (
    AdditionalExpenseResponse,
    BusFinancialSummary,
    DailyIncomeResponse,
    MonthlyDashboardResponse,
    OverallFinancialSummary,
)

ZERO = Decimal("0.00")
TWO_PLACES = Decimal("0.01")


def to_money(value: Decimal | int | float | str | None) -> Decimal:
    """Normalize any numeric input to a 2-decimal-place Decimal."""
    if value is None:
        return ZERO
    return Decimal(str(value)).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def compute_daily_parts(
    record: DailyIncome,
) -> tuple[Decimal, Decimal, Decimal, Decimal, Decimal, Decimal, Decimal]:
    """
    Compute standardized daily financial breakdown:
      total_amount = daily_income
      diesel = fuel_expense
      salary = driver_expense + conductor_expense
      other_expense = other_daily_expense
      gpay = gpay_amount
      daily_expenses = diesel + salary + other_expense
      remaining_amount = total_amount - (diesel + salary + other_expense + gpay)
    """
    total_amount = to_money(record.daily_income)
    diesel = to_money(record.fuel_expense)
    salary = (
        to_money(record.driver_expense) + to_money(record.conductor_expense)
    ).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    other_expense = to_money(record.other_daily_expense)
    gpay = to_money(record.gpay_amount)
    daily_expenses = (diesel + salary + other_expense).quantize(
        TWO_PLACES, rounding=ROUND_HALF_UP
    )
    remaining_amount = (total_amount - diesel - salary - other_expense - gpay).quantize(
        TWO_PLACES, rounding=ROUND_HALF_UP
    )
    return total_amount, diesel, salary, other_expense, gpay, daily_expenses, remaining_amount


def serialize_daily_income(record: DailyIncome) -> DailyIncomeResponse:
    """Convert a DailyIncome ORM instance into its API response with computed totals."""
    (
        total_amount,
        diesel,
        salary,
        other_expense,
        gpay,
        daily_expenses,
        remaining_amount,
    ) = compute_daily_parts(record)
    total_remaining_collection = (remaining_amount + gpay).quantize(
        TWO_PLACES, rounding=ROUND_HALF_UP
    )
    return DailyIncomeResponse(
        id=record.id,
        bus_id=record.bus_id,
        bus_number=record.bus.bus_number,
        route_name=record.bus.route_name,
        income_date=record.income_date,
        total_amount=total_amount,
        diesel_expense=diesel,
        salary_expense=salary,
        other_expense=other_expense,
        gpay_amount=gpay,
        remaining_amount=remaining_amount,
        total_remaining_collection=total_remaining_collection,
        cash_amount=remaining_amount,
        daily_income=total_amount,
        fuel_expense=diesel,
        driver_expense=to_money(record.driver_expense),
        conductor_expense=to_money(record.conductor_expense),
        other_daily_expense=other_expense,
        daily_expenses=daily_expenses,
        daily_balance=remaining_amount,
        remarks=record.remarks,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


def serialize_additional_expense(record: AdditionalExpense) -> AdditionalExpenseResponse:
    """Convert an AdditionalExpense ORM instance into its API response."""
    return AdditionalExpenseResponse(
        id=record.id,
        bus_id=record.bus_id,
        bus_number=record.bus.bus_number if record.bus else None,
        route_name=record.bus.route_name if record.bus else None,
        is_general=record.bus_id is None,
        expense_date=record.expense_date,
        expense_category=record.expense_category,
        description=record.description,
        amount=to_money(record.amount),
        payment_details=record.payment_details,
        remarks=record.remarks,
        created_at=record.created_at,
        updated_at=record.updated_at,
    )


def get_month_date_range(month: int, year: int) -> tuple[date, date]:
    """Return inclusive (start_date, end_date) for a given month (1-12) and year."""
    if not (1 <= month <= 12):
        raise ValueError("Month must be between 1 and 12.")
    if not (1900 <= year <= 2100):
        raise ValueError("Year must be between 1900 and 2100.")
    last_day = calendar.monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last_day)


def format_period_label(month: int, year: int) -> str:
    return f"{calendar.month_name[month]} {year}"


def calculate_monthly_financials(
    db: Session,
    month: int,
    year: int,
    bus_id: int | None = None,
) -> dict:
    """
    Single centralized financial calculation service used by Dashboard and PDF Reports.

    Daily formula:
      remaining_amount = total_amount - (diesel + salary + other_expense + gpay_amount)
    Monthly formula:
      final_balance = remaining_amount - additional_expenses
    """
    start_date, end_date = get_month_date_range(month, year)

    bus_stmt = select(Bus).order_by(Bus.bus_number.asc())
    if bus_id is not None:
        bus_stmt = bus_stmt.where(Bus.id == bus_id)
    buses = list(db.scalars(bus_stmt).all())

    daily_stmt = (
        select(DailyIncome)
        .options(joinedload(DailyIncome.bus))
        .where(DailyIncome.income_date >= start_date, DailyIncome.income_date <= end_date)
        .order_by(DailyIncome.income_date.asc(), DailyIncome.id.asc())
    )
    if bus_id is not None:
        daily_stmt = daily_stmt.where(DailyIncome.bus_id == bus_id)
    daily_records = list(db.scalars(daily_stmt).all())

    expense_stmt = (
        select(AdditionalExpense)
        .options(joinedload(AdditionalExpense.bus))
        .where(
            AdditionalExpense.expense_date >= start_date,
            AdditionalExpense.expense_date <= end_date,
        )
        .order_by(AdditionalExpense.expense_date.asc(), AdditionalExpense.id.asc())
    )
    if bus_id is not None:
        expense_stmt = expense_stmt.where(AdditionalExpense.bus_id == bus_id)
    expense_records = list(db.scalars(expense_stmt).all())

    bus_totals: dict[int, dict[str, Decimal]] = {
        bus.id: {
            "income": ZERO,
            "diesel": ZERO,
            "salary": ZERO,
            "other": ZERO,
            "gpay": ZERO,
            "daily_expenses": ZERO,
            "daily_remaining": ZERO,
            "additional_expenses": ZERO,
        }
        for bus in buses
    }

    total_monthly_income = ZERO
    total_diesel = ZERO
    total_salary = ZERO
    total_other_expense = ZERO
    total_gpay = ZERO
    total_daily_expenses = ZERO
    daily_remaining_total = ZERO
    bus_specific_additional_expenses = ZERO
    general_expenses = ZERO

    for rec in daily_records:
        (
            total_amount,
            diesel,
            salary,
            other_exp,
            gpay,
            rec_daily_exp,
            rec_remaining,
        ) = compute_daily_parts(rec)
        total_monthly_income += total_amount
        total_diesel += diesel
        total_salary += salary
        total_other_expense += other_exp
        total_gpay += gpay
        total_daily_expenses += rec_daily_exp
        daily_remaining_total += rec_remaining
        if rec.bus_id in bus_totals:
            bus_totals[rec.bus_id]["income"] += total_amount
            bus_totals[rec.bus_id]["diesel"] += diesel
            bus_totals[rec.bus_id]["salary"] += salary
            bus_totals[rec.bus_id]["other"] += other_exp
            bus_totals[rec.bus_id]["gpay"] += gpay
            bus_totals[rec.bus_id]["daily_expenses"] += rec_daily_exp
            bus_totals[rec.bus_id]["daily_remaining"] += rec_remaining

    for exp in expense_records:
        exp_amount = to_money(exp.amount)
        if exp.bus_id is None:
            if bus_id is None:
                general_expenses += exp_amount
        else:
            bus_specific_additional_expenses += exp_amount
            if exp.bus_id in bus_totals:
                bus_totals[exp.bus_id]["additional_expenses"] += exp_amount

    bus_summaries: list[BusFinancialSummary] = []
    for bus in buses:
        totals = bus_totals[bus.id]
        b_income = totals["income"].quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        b_diesel = totals["diesel"].quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        b_salary = totals["salary"].quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        b_other = totals["other"].quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        b_gpay = totals["gpay"].quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        b_daily = totals["daily_expenses"].quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        b_daily_rem = totals["daily_remaining"].quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        b_daily_rem_col = (b_daily_rem + b_gpay).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        b_addl = totals["additional_expenses"].quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        b_total_exp = (b_daily + b_addl).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        b_balance = (b_daily_rem - b_addl).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        b_rem_collection = (b_balance + b_gpay).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
        bus_summaries.append(
            BusFinancialSummary(
                bus_id=bus.id,
                bus_number=bus.bus_number,
                route_name=bus.route_name,
                total_income=b_income,
                total_diesel=b_diesel,
                total_salary=b_salary,
                total_other_expense=b_other,
                total_gpay=b_gpay,
                daily_expenses=b_daily,
                daily_remaining_total=b_daily_rem,
                daily_remaining_collection_total=b_daily_rem_col,
                additional_expenses=b_addl,
                total_expenses=b_total_exp,
                final_balance=b_balance,
                total_remaining_collection=b_rem_collection,
            )
        )

    total_monthly_income = total_monthly_income.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    total_diesel = total_diesel.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    total_salary = total_salary.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    total_other_expense = total_other_expense.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    total_gpay = total_gpay.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    total_daily_expenses = total_daily_expenses.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    daily_remaining_total = daily_remaining_total.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    daily_remaining_collection_total = (daily_remaining_total + total_gpay).quantize(
        TWO_PLACES, rounding=ROUND_HALF_UP
    )
    bus_specific_additional_expenses = bus_specific_additional_expenses.quantize(
        TWO_PLACES, rounding=ROUND_HALF_UP
    )
    general_expenses = general_expenses.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    total_additional_expenses = (
        bus_specific_additional_expenses + general_expenses
    ).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)
    total_expenses = (total_daily_expenses + total_additional_expenses).quantize(
        TWO_PLACES, rounding=ROUND_HALF_UP
    )
    final_monthly_balance = (daily_remaining_total - total_additional_expenses).quantize(
        TWO_PLACES, rounding=ROUND_HALF_UP
    )
    total_remaining_collection = (final_monthly_balance + total_gpay).quantize(
        TWO_PLACES, rounding=ROUND_HALF_UP
    )

    overall_summary = OverallFinancialSummary(
        month=month,
        year=year,
        period_label=format_period_label(month, year),
        total_monthly_income=total_monthly_income,
        total_diesel=total_diesel,
        total_salary=total_salary,
        total_other_expense=total_other_expense,
        total_gpay=total_gpay,
        total_daily_expenses=total_daily_expenses,
        daily_remaining_total=daily_remaining_total,
        daily_remaining_collection_total=daily_remaining_collection_total,
        bus_specific_additional_expenses=bus_specific_additional_expenses,
        general_expenses=general_expenses,
        total_additional_expenses=total_additional_expenses,
        total_expenses=total_expenses,
        final_monthly_balance=final_monthly_balance,
        total_remaining_collection=total_remaining_collection,
    )

    return {
        "summary": overall_summary,
        "bus_summaries": bus_summaries,
        "daily_records": [serialize_daily_income(r) for r in daily_records],
        "additional_expenses": [serialize_additional_expense(e) for e in expense_records],
        "selected_bus": buses[0] if bus_id is not None and buses else None,
    }


def build_dashboard_response(db: Session, month: int, year: int) -> MonthlyDashboardResponse:
    """Build the Monthly Dashboard response payload from the centralized calculation service."""
    data = calculate_monthly_financials(db=db, month=month, year=year, bus_id=None)
    return MonthlyDashboardResponse(
        summary=data["summary"],
        bus_summaries=data["bus_summaries"],
        daily_records_count=len(data["daily_records"]),
        additional_expenses_count=len(data["additional_expenses"]),
    )
