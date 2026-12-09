import os
from pathlib import Path
import sys

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

# Ensure unit tests never touch production .env / Supabase databases
os.environ["DATABASE_URL"] = "sqlite:///:memory:"

from app.database import Base, get_db  # noqa: E402
from app.main import app  # noqa: E402


@pytest.fixture()
def client(tmp_path):
    db_file = tmp_path / "test_bus.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        future=True,
    )

    @event.listens_for(engine, "connect")
    def _set_fk(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
    engine.dispose()


def test_empty_month_dashboard_and_bus_pdf(client):
    dash_res = client.get("/api/dashboard", params={"month": 12, "year": 2026})
    assert dash_res.status_code == 200
    data = dash_res.json()
    assert data["summary"]["total_monthly_income"] == 0.0
    assert data["summary"]["total_expenses"] == 0.0
    assert data["summary"]["final_monthly_balance"] == 0.0
    assert data["bus_summaries"] == []

    # Combined multi-bus PDF/preview is disallowed (bus_id is required)
    assert client.get("/api/reports/monthly-pdf", params={"month": 12, "year": 2026}).status_code == 422
    assert client.get("/api/reports/preview", params={"month": 12, "year": 2026}).status_code == 422

    # Individual bus with no records in Dec 2026 still generates valid empty-state PDF
    bus = client.post("/api/buses", json={"bus_number": "KA-01-EMPTY-1", "route_name": "Idle Route"}).json()
    pdf_res = client.get("/api/reports/monthly-pdf", params={"month": 12, "year": 2026, "bus_id": bus["id"]})
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"
    assert pdf_res.content.startswith(b"%PDF-")


def test_validation_and_duplicate_prevention(client):
    bus_res = client.post("/api/buses", json={"bus_number": "KA-01-AB-1001", "route_name": "Route A"})
    assert bus_res.status_code == 201
    bus_id = bus_res.json()["id"]

    # Negative daily income rejected
    bad_daily = client.post(
        "/api/daily-income",
        json={
            "income_date": "2026-12-01",
            "bus_id": bus_id,
            "daily_income": -100,
            "fuel_expense": 50,
        },
    )
    assert bad_daily.status_code == 422

    # Valid daily record
    ok_daily = client.post(
        "/api/daily-income",
        json={
            "income_date": "2026-12-01",
            "bus_id": bus_id,
            "daily_income": "5000.50",
            "fuel_expense": "1200.25",
            "driver_expense": "600.00",
            "conductor_expense": "400.00",
            "other_daily_expense": "100.25",
        },
    )
    assert ok_daily.status_code == 201
    rec = ok_daily.json()
    assert rec["daily_expenses"] == 2300.5
    assert rec["daily_balance"] == 2700.0

    # Duplicate (bus_id, income_date) rejected with 409
    dup_daily = client.post(
        "/api/daily-income",
        json={
            "income_date": "2026-12-01",
            "bus_id": bus_id,
            "daily_income": 1000,
        },
    )
    assert dup_daily.status_code == 409

    # Zero or negative additional expense rejected
    bad_exp = client.post(
        "/api/additional-expenses",
        json={
            "expense_date": "2026-12-02",
            "bus_id": None,
            "expense_category": "Office Expenses",
            "description": "Stationery",
            "amount": 0,
        },
    )
    assert bad_exp.status_code == 422


def test_full_financial_calculations_edit_delete_and_pdf_parity(client):
    # Create two buses
    b1 = client.post("/api/buses", json={"bus_number": "KA-01-F-1111", "route_name": "Majestic - Airport"}).json()
    b2 = client.post("/api/buses", json={"bus_number": "KA-01-F-2222", "route_name": "Silk Board - Whitefield"}).json()

    # Daily records in Dec 2026
    d1 = client.post(
        "/api/daily-income",
        json={
            "income_date": "2026-12-05",
            "bus_id": b1["id"],
            "daily_income": 10000,
            "fuel_expense": 3000,
            "driver_expense": 800,
            "conductor_expense": 600,
            "other_daily_expense": 100,
            "remarks": "Day 5 trip",
        },
    ).json()
    # d1 daily_exp = 4500, balance = 5500

    d2 = client.post(
        "/api/daily-income",
        json={
            "income_date": "2026-12-06",
            "bus_id": b2["id"],
            "daily_income": 8000,
            "fuel_expense": 2500,
            "driver_expense": 700,
            "conductor_expense": 500,
            "other_daily_expense": 300,
        },
    ).json()
    # d2 daily_exp = 4000, balance = 4000

    # Additional expenses: 1 bus-specific for b1, 1 general (bus_id=None)
    e1 = client.post(
        "/api/additional-expenses",
        json={
            "expense_date": "2026-12-07",
            "bus_id": b1["id"],
            "expense_category": "Repairs",
            "description": "Brake pad replacement",
            "amount": 1500,
            "payment_details": "UPI",
        },
    ).json()

    e_gen = client.post(
        "/api/additional-expenses",
        json={
            "expense_date": "2026-12-08",
            "bus_id": None,
            "expense_category": "Office Expenses",
            "description": "Depot rent",
            "amount": 2000,
            "payment_details": "Bank Transfer",
        },
    ).json()
    assert e_gen["is_general"] is True

    # Verify Dashboard calculations
    dash = client.get("/api/dashboard", params={"month": 12, "year": 2026}).json()
    summary = dash["summary"]
    assert summary["total_monthly_income"] == 18000.0
    assert summary["total_daily_expenses"] == 8500.0
    assert summary["bus_specific_additional_expenses"] == 1500.0
    assert summary["general_expenses"] == 2000.0
    assert summary["total_additional_expenses"] == 3500.0
    assert summary["total_expenses"] == 12000.0
    assert summary["final_monthly_balance"] == 6000.0

    bus_map = {row["bus_id"]: row for row in dash["bus_summaries"]}
    # Bus 1: 10000 - 4500 - 1500 = 4000 (General expense NOT included!)
    assert bus_map[b1["id"]]["total_income"] == 10000.0
    assert bus_map[b1["id"]]["daily_expenses"] == 4500.0
    assert bus_map[b1["id"]]["additional_expenses"] == 1500.0
    assert bus_map[b1["id"]]["total_expenses"] == 6000.0
    assert bus_map[b1["id"]]["final_balance"] == 4000.0

    # Bus 2: 8000 - 4000 - 0 = 4000
    assert bus_map[b2["id"]]["final_balance"] == 4000.0

    # Verify Individual Bus Report Preview & PDF match each bus's Dashboard row exactly
    # and exclude General Expenses and other buses
    preview_b1 = client.get(
        "/api/reports/preview", params={"month": 12, "year": 2026, "bus_id": b1["id"]}
    ).json()
    assert preview_b1["summary"]["total_monthly_income"] == bus_map[b1["id"]]["total_income"]
    assert preview_b1["summary"]["total_daily_expenses"] == bus_map[b1["id"]]["daily_expenses"]
    assert preview_b1["summary"]["total_additional_expenses"] == bus_map[b1["id"]]["additional_expenses"]
    assert preview_b1["summary"]["total_expenses"] == bus_map[b1["id"]]["total_expenses"]
    assert preview_b1["summary"]["final_monthly_balance"] == bus_map[b1["id"]]["final_balance"]
    assert preview_b1["summary"]["general_expenses"] == 0.0
    assert len(preview_b1["daily_records"]) == 1
    assert len(preview_b1["additional_expenses"]) == 1

    preview_b2 = client.get(
        "/api/reports/preview", params={"month": 12, "year": 2026, "bus_id": b2["id"]}
    ).json()
    assert preview_b2["summary"]["total_monthly_income"] == bus_map[b2["id"]]["total_income"]
    assert preview_b2["summary"]["total_daily_expenses"] == bus_map[b2["id"]]["daily_expenses"]
    assert preview_b2["summary"]["total_additional_expenses"] == bus_map[b2["id"]]["additional_expenses"]
    assert preview_b2["summary"]["total_expenses"] == bus_map[b2["id"]]["total_expenses"]
    assert preview_b2["summary"]["final_monthly_balance"] == bus_map[b2["id"]]["final_balance"]
    assert len(preview_b2["daily_records"]) == 1
    assert len(preview_b2["additional_expenses"]) == 0

    # Generate separate PDFs for Bus 1 and Bus 2
    pdf_b1 = client.get(
        "/api/reports/monthly-pdf", params={"month": 12, "year": 2026, "bus_id": b1["id"]}
    )
    assert pdf_b1.status_code == 200
    assert pdf_b1.content.startswith(b"%PDF-")

    pdf_b2 = client.get(
        "/api/reports/monthly-pdf", params={"month": 12, "year": 2026, "bus_id": b2["id"]}
    )
    assert pdf_b2.status_code == 200
    assert pdf_b2.content.startswith(b"%PDF-")

    # Edit Bus 1 daily income and delete Bus 1 additional expense -> verify totals update everywhere
    upd_res = client.put(
        f"/api/daily-income/{d1['id']}",
        json={
            "income_date": "2026-12-05",
            "bus_id": b1["id"],
            "daily_income": 12000,
            "fuel_expense": 3000,
            "driver_expense": 800,
            "conductor_expense": 600,
            "other_daily_expense": 100,
        },
    )
    assert upd_res.status_code == 200

    del_res = client.delete(f"/api/additional-expenses/{e1['id']}")
    assert del_res.status_code == 204

    dash_after = client.get("/api/dashboard", params={"month": 12, "year": 2026}).json()
    assert dash_after["summary"]["total_monthly_income"] == 20000.0
    assert dash_after["summary"]["total_daily_expenses"] == 8500.0
    assert dash_after["summary"]["total_additional_expenses"] == 2000.0
    assert dash_after["summary"]["total_expenses"] == 10500.0
    assert dash_after["summary"]["final_monthly_balance"] == 9500.0

    bus_map_after = {row["bus_id"]: row for row in dash_after["bus_summaries"]}
    assert bus_map_after[b1["id"]]["additional_expenses"] == 0.0
    assert bus_map_after[b1["id"]]["final_balance"] == 7500.0

    # Delete d2 and verify update
    assert client.delete(f"/api/daily-income/{d2['id']}").status_code == 204
    dash_final = client.get("/api/dashboard", params={"month": 12, "year": 2026}).json()
    assert dash_final["summary"]["total_monthly_income"] == 12000.0
    assert dash_final["summary"]["total_daily_expenses"] == 4500.0
    assert dash_final["summary"]["final_monthly_balance"] == 5500.0


def test_multipage_pdf_generation(client):
    bus = client.post("/api/buses", json={"bus_number": "KA-09-ZZ-9999", "route_name": "Long Express"}).json()
    for day in range(1, 31):
        res = client.post(
            "/api/daily-income",
            json={
                "income_date": f"2026-11-{day:02d}",
                "bus_id": bus["id"],
                "daily_income": 5000 + day * 10,
                "fuel_expense": 1500,
                "driver_expense": 500,
                "conductor_expense": 400,
                "other_daily_expense": 100,
                "remarks": f"Trip #{day}",
            },
        )
        assert res.status_code == 201

    for idx in range(1, 16):
        res = client.post(
            "/api/additional-expenses",
            json={
                "expense_date": f"2026-11-{idx:02d}",
                "bus_id": bus["id"] if idx % 2 == 0 else None,
                "expense_category": "Maintenance",
                "description": f"Scheduled service item #{idx}",
                "amount": 250.50,
                "payment_details": "Cash",
            },
        )
        assert res.status_code == 201

    pdf_res = client.get("/api/reports/monthly-pdf", params={"month": 11, "year": 2026, "bus_id": bus["id"]})
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF-")
    assert len(pdf_res.content) > 4000


def test_unlimited_buses_inline_creation_alteration_and_settlement(client):
    # 1. Create buses both via /api/buses and inline via /api/daily-income
    b1 = client.post("/api/buses", json={"bus_number": "KA-01-BUS-01", "route_name": "North Loop"}).json()
    d2_inline = client.post(
        "/api/daily-income",
        json={
            "income_date": "2026-10-10",
            "bus_number": "KA-02-BUS-02",
            "route_name": "South Express",
            "daily_income": 9000,
            "fuel_expense": 2000,
            "driver_expense": 500,
            "conductor_expense": 500,
            "other_daily_expense": 0,
        },
    )
    assert d2_inline.status_code == 201
    b2_id = d2_inline.json()["bus_id"]

    # Add an additional expense on bus 2 and a daily record on bus 1
    client.post(
        "/api/daily-income",
        json={
            "income_date": "2026-10-10",
            "bus_id": b1["id"],
            "daily_income": 6000,
            "fuel_expense": 1500,
        },
    )
    e2 = client.post(
        "/api/additional-expenses",
        json={
            "expense_date": "2026-10-12",
            "bus_id": b2_id,
            "expense_category": "Maintenance",
            "description": "Oil service",
            "amount": 1000,
        },
    ).json()

    # Verify bus counts returned by /api/buses
    buses_list = {b["id"]: b for b in client.get("/api/buses").json()}
    assert buses_list[b1["id"]]["daily_records_count"] == 1
    assert buses_list[b2_id]["daily_records_count"] == 1
    assert buses_list[b2_id]["additional_expenses_count"] == 1

    # 2. Alter bus 2's number and route -> verify all entries, dashboard & PDF preview reflect change
    upd_bus = client.put(
        f"/api/buses/{b2_id}",
        json={"bus_number": "KA-02-UPDATED-02", "route_name": "South Metro Express"},
    )
    assert upd_bus.status_code == 200

    daily_list = client.get("/api/daily-income", params={"month": 10, "year": 2026}).json()
    b2_daily = next(r for r in daily_list if r["bus_id"] == b2_id)
    assert b2_daily["bus_number"] == "KA-02-UPDATED-02"
    assert b2_daily["route_name"] == "South Metro Express"

    addl_list = client.get("/api/additional-expenses", params={"bus_id": b2_id}).json()
    assert addl_list[0]["bus_number"] == "KA-02-UPDATED-02"
    assert addl_list[0]["route_name"] == "South Metro Express"

    preview_b2 = client.get(
        "/api/reports/preview", params={"month": 10, "year": 2026, "bus_id": b2_id}
    ).json()
    assert preview_b2["selected_bus"]["bus_number"] == "KA-02-UPDATED-02"
    assert preview_b2["summary"]["final_monthly_balance"] == 5000.0

    # 3. Reassign additional expense e2 from bus 2 to bus 1 -> verify balances settle across both buses
    reassigned = client.put(
        f"/api/additional-expenses/{e2['id']}",
        json={
            "expense_date": "2026-10-12",
            "bus_id": b1["id"],
            "expense_category": "Maintenance",
            "description": "Oil service",
            "amount": 1000,
        },
    )
    assert reassigned.status_code == 200

    dash = client.get("/api/dashboard", params={"month": 10, "year": 2026}).json()
    bus_map = {row["bus_id"]: row for row in dash["bus_summaries"]}
    assert bus_map[b1["id"]]["additional_expenses"] == 1000.0
    assert bus_map[b1["id"]]["final_balance"] == 3500.0  # 6000 - 1500 - 1000
    assert bus_map[b2_id]["additional_expenses"] == 0.0
    assert bus_map[b2_id]["final_balance"] == 6000.0  # 9000 - 3000

    # 4. Cannot delete bus with records; can delete an unused bus
    assert client.delete(f"/api/buses/{b2_id}").status_code == 409
    unused = client.post("/api/buses", json={"bus_number": "KA-99-TEMP", "route_name": "Temp"}).json()
    assert client.delete(f"/api/buses/{unused['id']}").status_code == 204


def test_total_diesel_salary_gpay_remaining_and_migration(client, tmp_path):
    from sqlalchemy import text
    from app.database import ensure_schema_columns

    bus = client.post("/api/buses", json={"bus_number": "TN-33-AB-5555", "route_name": "Annoor - Mettupalayam"}).json()

    # Negative gpay rejected
    bad = client.post(
        "/api/daily-income",
        json={
            "income_date": "2026-12-09",
            "bus_id": bus["id"],
            "total_amount": 3000,
            "gpay_amount": -50,
        },
    )
    assert bad.status_code == 422

    # Remaining = Total Amount - (Diesel + Salary + Other Expenses + GPay Amount)
    created = client.post(
        "/api/daily-income",
        json={
            "income_date": "2026-12-09",
            "bus_id": bus["id"],
            "total_amount": "10000.00",
            "diesel_expense": "3000.00",
            "salary_expense": "1500.00",
            "other_expense": "500.00",
            "gpay_amount": "2000.00",
        },
    )
    assert created.status_code == 201
    rec = created.json()
    assert rec["total_amount"] == 10000.0
    assert rec["diesel_expense"] == 3000.0
    assert rec["salary_expense"] == 1500.0
    assert rec["other_expense"] == 500.0
    assert rec["gpay_amount"] == 2000.0
    assert rec["daily_expenses"] == 5000.0
    assert rec["remaining_amount"] == 3000.0
    assert rec["total_remaining_collection"] == 5000.0  # 3000 + 2000

    # Day 2 with negative remaining amount works cleanly
    day2 = client.post(
        "/api/daily-income",
        json={
            "income_date": "2026-12-10",
            "bus_id": bus["id"],
            "total_amount": "2000.00",
            "diesel_expense": "1800.00",
            "salary_expense": "500.00",
            "other_expense": "100.00",
            "gpay_amount": "200.00",
        },
    )
    assert day2.status_code == 201
    assert day2.json()["remaining_amount"] == -600.0
    assert day2.json()["total_remaining_collection"] == -400.0  # -600 + 200

    # Dashboard & Individual PDF preview reflect exact totals
    # Day 1 + Day 2: Total=12000, Diesel=4800, Salary=2000, Other=600, GPay=2200, Daily Remaining=2400, Total Rem. Coll.=4600
    dash = client.get("/api/dashboard", params={"month": 12, "year": 2026}).json()
    assert dash["summary"]["total_monthly_income"] == 12000.0
    assert dash["summary"]["total_diesel"] == 4800.0
    assert dash["summary"]["total_salary"] == 2000.0
    assert dash["summary"]["total_other_expense"] == 600.0
    assert dash["summary"]["total_gpay"] == 2200.0
    assert dash["summary"]["daily_remaining_total"] == 2400.0
    assert dash["summary"]["daily_remaining_collection_total"] == 4600.0
    assert dash["summary"]["final_monthly_balance"] == 2400.0
    assert dash["summary"]["total_remaining_collection"] == 4600.0

    # Edit Day 1 GPay from 2000 to 2500 -> Remaining drops by 500 to 2500 (Month total 1900),
    # while Total Remaining Collection stays 4600 (1900 + 2700)
    updated = client.put(
        f"/api/daily-income/{rec['id']}",
        json={
            "income_date": "2026-12-09",
            "bus_id": bus["id"],
            "total_amount": "10000.00",
            "diesel_expense": "3000.00",
            "salary_expense": "1500.00",
            "other_expense": "500.00",
            "gpay_amount": "2500.00",
        },
    )
    assert updated.status_code == 200
    assert updated.json()["remaining_amount"] == 2500.0
    assert updated.json()["total_remaining_collection"] == 5000.0

    preview = client.get("/api/reports/preview", params={"month": 12, "year": 2026, "bus_id": bus["id"]}).json()
    assert preview["summary"]["total_monthly_income"] == 12000.0
    assert preview["summary"]["total_other_expense"] == 600.0
    assert preview["summary"]["total_gpay"] == 2700.0
    assert preview["summary"]["daily_remaining_total"] == 1900.0
    assert preview["summary"]["daily_remaining_collection_total"] == 4600.0
    assert preview["summary"]["final_monthly_balance"] == 1900.0
    assert preview["summary"]["total_remaining_collection"] == 4600.0

    pdf_res = client.get("/api/reports/monthly-pdf", params={"month": 12, "year": 2026, "bus_id": bus["id"]})
    assert pdf_res.status_code == 200
    assert pdf_res.content.startswith(b"%PDF-")

    # Verify ensure_schema_columns backfills legacy SQLite daily_income table
    legacy_db = tmp_path / "legacy.db"
    legacy_engine = create_engine(f"sqlite:///{legacy_db}", future=True)
    with legacy_engine.begin() as conn:
        conn.execute(text("CREATE TABLE daily_income (id INTEGER PRIMARY KEY, daily_income NUMERIC(12, 2))"))
        conn.execute(text("INSERT INTO daily_income (id, daily_income) VALUES (1, 4200.00)"))
    ensure_schema_columns(legacy_engine)
    with legacy_engine.connect() as conn:
        row = conn.execute(text("SELECT cash_amount, gpay_amount, daily_income FROM daily_income WHERE id = 1")).fetchone()
        assert float(row[0]) == 4200.0
        assert float(row[1]) == 0.0
        assert float(row[2]) == 4200.0
    legacy_engine.dispose()

