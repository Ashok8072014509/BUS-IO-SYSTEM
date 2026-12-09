# Bus Daily Income and Expense Management System

A full-stack financial management web application for bus fleet operators to track daily trip income, daily operating expenses, bus-specific and general additional expenses, and generate formatted monthly PDF reports in INR.

## Technology Stack

- **Frontend:** React.js (ES6+), Vite, React Router, Axios, HTML5, CSS3
- **Backend:** Python, FastAPI, REST API, Pydantic
- **Database:** PostgreSQL (Supabase) or SQLite with SQLAlchemy ORM
- **PDF Generation:** Python ReportLab

## Project Structure

```text
BUS INCOME AND OUTGOING/
├── backend/
│   ├── app/
│   │   ├── main.py
│   │   ├── config.py
│   │   ├── database.py
│   │   ├── models.py
│   │   ├── schemas.py
│   │   ├── routers/
│   │   │   ├── buses.py
│   │   │   ├── daily_income.py
│   │   │   ├── additional_expenses.py
│   │   │   ├── dashboard.py
│   │   │   └── reports.py
│   │   └── services/
│   │       ├── financial_service.py
│   │       └── pdf_service.py
│   ├── tests/
│   │   └── test_financial_and_api.py
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   ├── styles/global.css
│   │   ├── services/api.js
│   │   ├── utils/formatters.js
│   │   ├── components/
│   │   │   ├── Sidebar.jsx
│   │   │   ├── SummaryCard.jsx
│   │   │   ├── ConfirmModal.jsx
│   │   │   ├── AlertBanner.jsx
│   │   │   └── BusFormModal.jsx
│   │   └── pages/
│   │       ├── MonthlyDashboard.jsx
│   │       ├── DailyDataEntry.jsx
│   │       ├── AdditionalExpenses.jsx
│   │       └── MonthlyReports.jsx
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── .env.example
└── README.md
```

## Features & Pages

1. **Monthly Dashboard (`/`)**
   - Month and year selector.
   - Five financial summary cards: Total Monthly Income, Total Daily Expenses, Total Additional Expenses (showing bus-specific vs. general breakdown), Total Expenses, and Final Monthly Balance.
   - Bus-wise financial summary table with individual bus totals, general expenses row, and overall total.

2. **Daily Data Entry (`/daily-entry`)**
   - Add, edit, and delete daily records with inline bus creation/editing.
   - Automatically calculates `Daily Expenses = Fuel + Driver + Conductor + Other Expenses` and `Daily Balance = Daily Income - Daily Expenses`.
   - Enforces uniqueness per `(bus, income_date)` and validates non-negative monetary inputs.
   - Filter records by date and bus number.

3. **Additional Expenses (`/additional-expenses`)**
   - Independent entry for bus-specific or General Expenses (overall only).
   - Supports categories: Maintenance, Repairs, Spare Parts, Insurance, Tax, Permit, Office Expenses, Other Expenses.
   - Filter by month/year, exact date, bus or general scope, and category.

4. **Monthly PDF Reports (`/reports`)**
   - Select Month, Year, and an individual Bus Number (generates separate reports per bus; never combines multiple buses).
   - Live preview matching that bus's Monthly Dashboard row identically via the centralized `financial_service`.
   - Downloadable ReportLab PDF containing company header, report period, bus details, daily income/operating expense table, bus-specific additional expense table, monthly summary totals, repeated headers across pages, page numbers, and INR currency formatting.

## Setup & Running Locally

### 1. Backend Setup (FastAPI + SQLite)

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Backend API docs will be available at `http://127.0.0.1:8000/docs`.

### 2. Frontend Setup (React + Vite)

Open a second terminal:

```powershell
cd frontend
npm install
copy .env.example .env
npm run dev
```

Open `http://127.0.0.1:5173` in your browser.

### 3. Running Backend Tests

```powershell
cd backend
pytest -v
```

## Production Deployment (Render + Vercel + Supabase)

### 1. Backend on Render (`backend/`)

You can deploy directly using the included [render.yaml](render.yaml) Blueprint or create a **Web Service** manually:

- **Root Directory:** `backend`
- **Runtime:** Python (`3.12.8`, pinned in `backend/runtime.txt`)
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
- **Health Check Path:** `/api/health`
- **Environment Variables:**
  - `DATABASE_URL`: Your Supabase PostgreSQL URI (URL-encode special characters like `@` as `%40` in the password, and include `?sslmode=require`; if Render cannot reach direct IPv6 host `db.<ref>.supabase.co`, use Supabase's **Session Pooler** URI from Supabase Dashboard → Connect → Session pooler).
  - `COMPANY_NAME`: `SRI ANNOOR AMMAN TRANSPORT MINI BUS`
  - `CORS_ORIGINS`: Your Vercel production URL, e.g. `https://your-app.vercel.app`
  - `CORS_ORIGIN_REGEX`: `https://.*\.vercel\.app`

### 2. Frontend on Vercel (`frontend/`)

- **Root Directory:** `frontend`
- **Framework Preset:** Vite
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **SPA Routing:** Handled automatically by `frontend/vercel.json`
- **Environment Variables:**
  - `VITE_API_BASE_URL`: Your Render backend URL (no trailing slash), e.g. `https://your-api.onrender.com`
