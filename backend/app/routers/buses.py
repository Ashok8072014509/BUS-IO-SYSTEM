from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import AdditionalExpense, Bus, DailyIncome
from ..schemas import BusCreate, BusResponse, BusUpdate

router = APIRouter(prefix="/api/buses", tags=["Buses"])


def _serialize_bus(db: Session, bus: Bus) -> BusResponse:
    daily_count = db.scalar(
        select(func.count(DailyIncome.id)).where(DailyIncome.bus_id == bus.id)
    ) or 0
    expense_count = db.scalar(
        select(func.count(AdditionalExpense.id)).where(AdditionalExpense.bus_id == bus.id)
    ) or 0
    return BusResponse(
        id=bus.id,
        bus_number=bus.bus_number,
        route_name=bus.route_name,
        created_at=bus.created_at,
        daily_records_count=daily_count,
        additional_expenses_count=expense_count,
    )


@router.get("", response_model=list[BusResponse])
def list_buses(db: Session = Depends(get_db)):
    """Return all registered buses ordered by bus number with linked entry counts."""
    buses = list(db.scalars(select(Bus).order_by(Bus.bus_number.asc())).all())
    daily_counts = dict(
        db.execute(
            select(DailyIncome.bus_id, func.count(DailyIncome.id)).group_by(DailyIncome.bus_id)
        ).all()
    )
    expense_counts = dict(
        db.execute(
            select(AdditionalExpense.bus_id, func.count(AdditionalExpense.id))
            .where(AdditionalExpense.bus_id.is_not(None))
            .group_by(AdditionalExpense.bus_id)
        ).all()
    )
    return [
        BusResponse(
            id=bus.id,
            bus_number=bus.bus_number,
            route_name=bus.route_name,
            created_at=bus.created_at,
            daily_records_count=daily_counts.get(bus.id, 0),
            additional_expenses_count=expense_counts.get(bus.id, 0),
        )
        for bus in buses
    ]


@router.post("", response_model=BusResponse, status_code=status.HTTP_201_CREATED)
def create_bus(payload: BusCreate, db: Session = Depends(get_db)):
    """Register a new bus with its route."""
    existing = db.scalar(
        select(Bus).where(func.lower(Bus.bus_number) == payload.bus_number.lower())
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Bus '{payload.bus_number}' already exists.",
        )

    bus = Bus(bus_number=payload.bus_number, route_name=payload.route_name)
    db.add(bus)
    db.commit()
    db.refresh(bus)
    return _serialize_bus(db, bus)


@router.put("/{bus_id}", response_model=BusResponse)
def update_bus(bus_id: int, payload: BusUpdate, db: Session = Depends(get_db)):
    """Update an existing bus number or route across all linked records."""
    bus = db.get(Bus, bus_id)
    if not bus:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bus not found.")

    conflict = db.scalar(
        select(Bus).where(
            func.lower(Bus.bus_number) == payload.bus_number.lower(),
            Bus.id != bus_id,
        )
    )
    if conflict:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Another bus with number '{payload.bus_number}' already exists.",
        )

    bus.bus_number = payload.bus_number
    bus.route_name = payload.route_name
    db.commit()
    db.refresh(bus)
    return _serialize_bus(db, bus)


@router.delete("/{bus_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_bus(bus_id: int, db: Session = Depends(get_db)):
    """Delete a bus if it has no associated daily income or additional expense records."""
    bus = db.get(Bus, bus_id)
    if not bus:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Bus not found.")

    daily_count = db.scalar(
        select(func.count(DailyIncome.id)).where(DailyIncome.bus_id == bus_id)
    ) or 0
    addl_count = db.scalar(
        select(func.count(AdditionalExpense.id)).where(AdditionalExpense.bus_id == bus_id)
    ) or 0
    if daily_count > 0 or addl_count > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Cannot delete bus {bus.bus_number} because it has {daily_count} daily record(s) "
                f"and {addl_count} additional expense(s). Delete or reassign those records first."
            ),
        )

    try:
        db.delete(bus)
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete bus due to existing related records.",
        ) from exc
