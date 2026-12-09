from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .database import Base, engine, ensure_schema_columns
from .routers import additional_expenses, buses, daily_income, dashboard, reports


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Create database tables and apply column migrations on startup."""
    Base.metadata.create_all(bind=engine)
    ensure_schema_columns(engine)
    yield


app = FastAPI(
    title="Bus Daily Income and Expense Management System",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=settings.cors_origin_regex,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

app.include_router(buses.router)
app.include_router(daily_income.router)
app.include_router(additional_expenses.router)
app.include_router(dashboard.router)
app.include_router(reports.router)


@app.get("/api/health")
def health_check():
    """Simple health check endpoint."""
    return {"status": "ok", "company_name": settings.company_name}
