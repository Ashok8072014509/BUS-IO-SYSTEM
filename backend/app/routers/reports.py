from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db
from ..models import Bus
from ..services.financial_service import calculate_monthly_financials
from ..services.pdf_service import generate_monthly_pdf_report

router = APIRouter(prefix="/api/reports", tags=["Reports"])


@router.get("/preview")
def preview_monthly_report(
    month: int = Query(default_factory=lambda: date.today().month, ge=1, le=12),
    year: int = Query(default_factory=lambda: date.today().year, ge=1900, le=2100),
    bus_id: int = Query(..., description="ID of the individual bus for the report"),
    db: Session = Depends(get_db),
):
    """Return the exact calculated report dataset for a single bus."""
    if db.get(Bus, bus_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Selected bus not found.")

    data = calculate_monthly_financials(db=db, month=month, year=year, bus_id=bus_id)
    selected_bus = data["selected_bus"]
    return {
        "company_name": settings.company_name,
        "selected_bus": {
            "id": selected_bus.id,
            "bus_number": selected_bus.bus_number,
            "route_name": selected_bus.route_name,
        },
        "summary": data["summary"],
        "daily_records": data["daily_records"],
        "additional_expenses": data["additional_expenses"],
    }


@router.get("/monthly-pdf")
def download_monthly_pdf(
    month: int = Query(default_factory=lambda: date.today().month, ge=1, le=12),
    year: int = Query(default_factory=lambda: date.today().year, ge=1900, le=2100),
    bus_id: int = Query(..., description="ID of the individual bus for the PDF report"),
    db: Session = Depends(get_db),
):
    """Generate and download a formatted monthly PDF report for a single bus using ReportLab."""
    if db.get(Bus, bus_id) is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Selected bus not found.")

    pdf_bytes, filename = generate_monthly_pdf_report(
        db=db,
        month=month,
        year=year,
        bus_id=bus_id,
    )
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
