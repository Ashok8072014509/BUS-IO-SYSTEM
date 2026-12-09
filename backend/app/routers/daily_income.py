from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from ..database import get_db
from ..models import Bus, DailyIncome
from ..schemas import DailyIncomePayload, DailyIncomeResponse
from ..services.financial_service import get_month_date_range, serialize_daily_income

router = APIRouter(prefix="/api/daily-income", tags=["Daily Income"])


def _resolve_bus(db: Session, payload: DailyIncomePayload) -> Bus:
    """Resolve an existing bus by ID or look up/create by bus_number + route_name."""
    if payload.bus_id is not None:
        bus = db.get(Bus, payload.bus_id)
        if not bus:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Selected bus not found.")
        return bus

    assert payload.bus_number is not None
    existing = db.scalar(
        select(Bus).where(func.lower(Bus.bus_number) == payload.bus_number.lower())
    )
    if existing:
        return existing

    assert payload.route_name is not None
    bus = Bus(bus_number=payload.bus_number, route_name=payload.route_name)
    db.add(bus)
    db.flush()
    return bus


@router.get("", response_model=list[DailyIncomeResponse])
def list_daily_income(
    income_date: date | None = Query(default=None),
    bus_id: int | None = Query(default=None),
    bus_number: str | None = Query(default=None),
    month: int | None = Query(default=None, ge=1, le=12),
    year: int | None = Query(default=None, ge=1900, le=2100),
    db: Session = Depends(get_db),
):
    """List daily income and operating expense records with optional filters."""
    stmt = (
        select(DailyIncome)
        .join(DailyIncome.bus)
        .options(joinedload(DailyIncome.bus))
        .order_by(DailyIncome.income_date.desc(), DailyIncome.id.desc())
    )

    if income_date is not None:
        stmt = stmt.where(DailyIncome.income_date == income_date)
    elif month is not None and year is not None:
        start_date, end_date = get_month_date_range(month, year)
        stmt = stmt.where(DailyIncome.income_date >= start_date, DailyIncome.income_date <= end_date)

    if bus_id is not None:
        stmt = stmt.where(DailyIncome.bus_id == bus_id)
    if bus_number and bus_number.strip():
        term = f"%{bus_number.strip().lower()}%"
        stmt = stmt.where(func.lower(Bus.bus_number).like(term))

    records = list(db.scalars(stmt).all())
    return [serialize_daily_income(rec) for rec in records]


@router.post("", response_model=DailyIncomeResponse, status_code=status.HTTP_201_CREATED)
def create_daily_income(payload: DailyIncomePayload, db: Session = Depends(get_db)):
    """Create a new daily income record, preventing duplicate entries for the same bus and date."""
    bus = _resolve_bus(db, payload)

    duplicate = db.scalar(
        select(DailyIncome).where(
            DailyIncome.bus_id == bus.id,
            DailyIncome.income_date == payload.income_date,
        )
    )
    if duplicate:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"A daily record already exists for bus {bus.bus_number} on "
                f"{payload.income_date.strftime('%d-%m-%Y')}. Edit the existing record instead."
            ),
        )

    record = DailyIncome(
        bus_id=bus.id,
        income_date=payload.income_date,
        cash_amount=payload.cash_amount,
        gpay_amount=payload.gpay_amount,
        daily_income=payload.daily_income,
        fuel_expense=payload.fuel_expense,
        driver_expense=payload.driver_expense,
        conductor_expense=payload.conductor_expense,
        other_daily_expense=payload.other_daily_expense,
        remarks=payload.remarks,
    )
    db.add(record)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Duplicate daily record for the same bus and date is not allowed.",
        ) from exc

    db.refresh(record)
    record.bus = bus
    return serialize_daily_income(record)


@router.put("/{record_id}", response_model=DailyIncomeResponse)
def update_daily_income(record_id: int, payload: DailyIncomePayload, db: Session = Depends(get_db)):
    """Update an existing daily income record while preserving unique (bus, date) constraint."""
    record = db.scalar(
        select(DailyIncome).options(joinedload(DailyIncome.bus)).where(DailyIncome.id == record_id)
    )
    if not record:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Daily income record not found.")

    bus = _resolve_bus(db, payload)

    duplicate = db.scalar(
        select(DailyIncome).where(
            DailyIncome.bus_id == bus.id,
            DailyIncome.income_date == payload.income_date,
            DailyIncome.id != record_id,
        )
    )
    if duplicate:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Another daily record already exists for bus {bus.bus_number} on "
                f"{payload.income_date.strftime('%d-%m-%Y')}."
            ),
        )

    record.bus_id = bus.id
    record.income_date = payload.income_date
    record.cash_amount = payload.cash_amount
    record.gpay_amount = payload.gpay_amount
    record.daily_income = payload.daily_income
    record.fuel_expense = payload.fuel_expense
    record.driver_expense = payload.driver_expense
    record.conductor_expense = payload.conductor_expense
    record.other_daily_expense = payload.other_daily_expense
    record.remarks = payload.remarks

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Duplicate daily record for the same bus and date is not allowed.",
        ) from exc

    db.refresh(record)
    record.bus = bus
    return serialize_daily_income(record)


@router.delete("/{record_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_daily_income(record_id: int, db: Session = Depends(get_db)):
    """Delete a daily income record."""
    record = db.get(DailyIncome, record_id)
    if not record:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Daily income record not found.")

    db.delete(record)
    db.commit()
