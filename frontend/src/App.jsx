import { useCallback, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import MobileBottomNav from "./components/MobileBottomNav";
import Sidebar from "./components/Sidebar";
import AdditionalExpenses from "./pages/AdditionalExpenses";
import DailyDataEntry from "./pages/DailyDataEntry";
import MonthlyDashboard from "./pages/MonthlyDashboard";
import MonthlyReports from "./pages/MonthlyReports";

function isSameAsToday(month, year) {
  const now = new Date();
  return month === now.getMonth() + 1 && year === now.getFullYear();
}

export default function App() {
  const now = new Date();
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth() + 1);
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [followCalendarMonth, setFollowCalendarMonth] = useState(true);
  const [refreshToken, setRefreshToken] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const handlePeriodChange = useCallback((month, year) => {
    setSelectedMonth(month);
    setSelectedYear(year);
    setFollowCalendarMonth(isSameAsToday(month, year));
  }, []);

  const handleDataChanged = useCallback((isoDate = null) => {
    if (typeof isoDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
      const [yStr, mStr] = isoDate.split("-");
      const entryYear = Number(yStr);
      const entryMonth = Number(mStr);
      setSelectedMonth(entryMonth);
      setSelectedYear(entryYear);
      setFollowCalendarMonth(isSameAsToday(entryMonth, entryYear));
    }
    setRefreshToken((prev) => prev + 1);
  }, []);

  // Automatically roll over to the new month when calendar date changes or tab regains focus
  useEffect(() => {
    const syncMonthRollover = () => {
      if (!followCalendarMonth) return;
      const current = new Date();
      const curMonth = current.getMonth() + 1;
      const curYear = current.getFullYear();
      if (curMonth !== selectedMonth || curYear !== selectedYear) {
        setSelectedMonth(curMonth);
        setSelectedYear(curYear);
        setRefreshToken((prev) => prev + 1);
      }
    };

    const intervalId = window.setInterval(syncMonthRollover, 30000);
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        syncMonthRollover();
      }
    };

    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [followCalendarMonth, selectedMonth, selectedYear]);

  return (
    <BrowserRouter>
      <div className="app-layout">
        <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

        <div className="main-wrapper">
          <header className="mobile-topbar">
            <div className="mobile-brand">
              <img
                src="/logo.png"
                alt="SRI ANNOOR AMMAN TRANSPORT MINI BUS"
                className="mobile-brand-logo"
              />
              <span className="mobile-brand-text">SRI ANNOOR AMMAN TRANSPORT MINI BUS</span>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setSidebarOpen((open) => !open)}
            >
              Menu
            </button>
          </header>

          <main className="main-content">
            <Routes>
              <Route
                path="/"
                element={
                  <MonthlyDashboard
                    month={selectedMonth}
                    year={selectedYear}
                    onPeriodChange={handlePeriodChange}
                    refreshToken={refreshToken}
                  />
                }
              />
              <Route
                path="/daily-entry"
                element={
                  <DailyDataEntry
                    onDataChanged={handleDataChanged}
                    refreshToken={refreshToken}
                  />
                }
              />
              <Route
                path="/additional-expenses"
                element={
                  <AdditionalExpenses
                    onDataChanged={handleDataChanged}
                    refreshToken={refreshToken}
                  />
                }
              />
              <Route
                path="/reports"
                element={
                  <MonthlyReports
                    month={selectedMonth}
                    year={selectedYear}
                    onPeriodChange={handlePeriodChange}
                    refreshToken={refreshToken}
                  />
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>

        <MobileBottomNav />
      </div>
    </BrowserRouter>
  );
}
