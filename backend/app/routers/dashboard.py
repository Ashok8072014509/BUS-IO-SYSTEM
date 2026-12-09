from datetime import date

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..schemas import MonthlyDashboardResponse
from ..services.financial_service import build_dashboard_response

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get("", response_model=MonthlyDashboardResponse)
def get_monthly_dashboard(
    month: int = Query(default_factory=lambda: date.today().month, ge=1, le=12),
    year: int = Query(default_factory=lambda: date.today().year, ge=1900, le=2100),
    db: Session = Depends(get_db),
):
    """Return monthly financial summary cards and bus-wise summary table."""
    return build_dashboard_response(db=db, month=month, year=year)
