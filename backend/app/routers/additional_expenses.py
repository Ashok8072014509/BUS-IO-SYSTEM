from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from ..database import get_db
from ..models import AdditionalExpense, Bus
from ..schemas import (
    AdditionalExpensePayload,
    AdditionalExpenseResponse,
    EXPENSE_CATEGORIES,
)
from ..services.financial_service import get_month_date_range, serialize_additional_expense

router = APIRouter(prefix="/api/additional-expenses", tags=["Additional Expenses"])


@router.get("/categories", response_model=list[str])
def list_categories():
    """Return the supported additional expense categories."""
    return list(EXPENSE_CATEGORIES)


@router.get("", response_model=list[AdditionalExpenseResponse])
def list_additional_expenses(
    expense_date: date | None = Query(default=None),
    month: int | None = Query(default=None, ge=1, le=12),
    year: int | None = Query(default=None, ge=1900, le=2100),
    bus_id: int | None = Query(default=None),
    general_only: bool = Query(default=False),
    expense_category: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    """List additional expenses filtered by date, month/year, bus or general, and category."""
    stmt = (
        select(AdditionalExpense)
        .options(joinedload(AdditionalExpense.bus))
        .order_by(AdditionalExpense.expense_date.desc(), AdditionalExpense.id.desc())
    )

    if expense_date is not None:
        stmt = stmt.where(AdditionalExpense.expense_date == expense_date)
    elif month is not None and year is not None:
        start_date, end_date = get_month_date_range(month, year)
        stmt = stmt.where(
            AdditionalExpense.expense_date >= start_date,
            AdditionalExpense.expense_date <= end_date,
        )

    if general_only:
        stmt = stmt.where(AdditionalExpense.bus_id.is_(None))
    elif bus_id is not None:
        stmt = stmt.where(AdditionalExpense.bus_id == bus_id)

    if expense_category and expense_category.strip():
        stmt = stmt.where(AdditionalExpense.expense_category == expense_category.strip())

    records = list(db.scalars(stmt).all())
    return [serialize_additional_expense(rec) for rec in records]


@router.post("", response_model=AdditionalExpenseResponse, status_code=status.HTTP_201_CREATED)
def create_additional_expense(payload: AdditionalExpensePayload, db: Session = Depends(get_db)):
    """Create a bus-specific or general additional expense."""
    bus: Bus | None = None
    if payload.bus_id is not None:
        bus = db.get(Bus, payload.bus_id)
        if not bus:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Selected bus not found.")

    expense = AdditionalExpense(
        bus_id=payload.bus_id,
        expense_date=payload.expense_date,
        expense_category=payload.expense_category,
        description=payload.description,
        amount=payload.amount,
        payment_details=payload.payment_details,
        remarks=payload.remarks,
    )
    db.add(expense)
    db.commit()
    db.refresh(expense)
    expense.bus = bus
    return serialize_additional_expense(expense)


@router.put("/{expense_id}", response_model=AdditionalExpenseResponse)
def update_additional_expense(
    expense_id: int,
    payload: AdditionalExpensePayload,
    db: Session = Depends(get_db),
):
    """Update an existing additional expense."""
    expense = db.scalar(
        select(AdditionalExpense)
        .options(joinedload(AdditionalExpense.bus))
        .where(AdditionalExpense.id == expense_id)
    )
    if not expense:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Additional expense not found.")

    bus: Bus | None = None
    if payload.bus_id is not None:
        bus = db.get(Bus, payload.bus_id)
        if not bus:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Selected bus not found.")

    expense.bus_id = payload.bus_id
    expense.expense_date = payload.expense_date
    expense.expense_category = payload.expense_category
    expense.description = payload.description
    expense.amount = payload.amount
    expense.payment_details = payload.payment_details
    expense.remarks = payload.remarks

    db.commit()
    db.refresh(expense)
    expense.bus = bus
    return serialize_additional_expense(expense)


@router.delete("/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_additional_expense(expense_id: int, db: Session = Depends(get_db)):
    """Delete an additional expense."""
    expense = db.get(AdditionalExpense, expense_id)
    if not expense:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Additional expense not found.")

    db.delete(expense)
    db.commit()
