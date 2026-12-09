import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AlertBanner from "../components/AlertBanner";
import MonthYearNavigator from "../components/MonthYearNavigator";
import SummaryCard from "../components/SummaryCard";
import {
  downloadMonthlyReportPdf,
  extractErrorMessage,
  getBuses,
  getMonthlyReportPreview,
} from "../services/api";
import { formatDateDisplay, formatINR } from "../utils/formatters";

export default function MonthlyReports({ month, year, onPeriodChange, refreshToken }) {
  const [buses, setBuses] = useState([]);
  const [busesLoaded, setBusesLoaded] = useState(false);
  const [selectedBusId, setSelectedBusId] = useState("");
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [alert, setAlert] = useState(null);

  useEffect(() => {
    getBuses()
      .then((busList) => {
        setBuses(busList);
        setSelectedBusId((prev) => {
          if (prev && busList.some((b) => String(b.id) === String(prev))) {
            return prev;
          }
          return busList.length > 0 ? String(busList[0].id) : "";
        });
      })
      .catch((err) =>
        setAlert({ type: "error", message: extractErrorMessage(err, "Failed to load buses.") })
      )
      .finally(() => setBusesLoaded(true));
  }, [refreshToken]);

  const loadPreview = useCallback(async () => {
    if (!selectedBusId) {
      setPreview(null);
      return;
    }

    setLoading(true);
    setAlert(null);
    try {
      const data = await getMonthlyReportPreview({
        month,
        year,
        bus_id: Number(selectedBusId),
      });
      setPreview(data);
    } catch (err) {
      setAlert({ type: "error", message: extractErrorMessage(err, "Failed to load report preview.") });
    } finally {
      setLoading(false);
    }
  }, [month, year, selectedBusId, refreshToken]);

  useEffect(() => {
    loadPreview();
  }, [loadPreview]);

  const handleGeneratePdf = async () => {
    if (!selectedBusId) {
      setAlert({ type: "error", message: "Please select a bus number to generate the PDF report." });
      return;
    }

    setDownloading(true);
    setAlert(null);
    try {
      const response = await downloadMonthlyReportPdf({
        month,
        year,
        bus_id: Number(selectedBusId),
      });
      const disposition = response.headers["content-disposition"] || "";
      const match = disposition.match(/filename="?([^"]+)"?/i);
      const filename = match
        ? match[1]
        : `Bus_Financial_Report_${year}_${String(month).padStart(2, "0")}.pdf`;

      const blobUrl = window.URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = blobUrl;
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);

      setAlert({ type: "success", message: `Generated and downloaded ${filename}.` });
    } catch (err) {
      setAlert({ type: "error", message: extractErrorMessage(err, "Failed to generate PDF report.") });
    } finally {
      setDownloading(false);
    }
  };

  const summary = preview?.summary;
  const selectedBus = preview?.selected_bus;
  const dailyRecords = preview?.daily_records || [];
  const additionalExpenses = preview?.additional_expenses || [];

  return (
    <div>
      <div className="page-header">
        <div className="brand-header-strip">
          <img
            src="/logo.png"
            alt="SRI ANNOOR AMMAN TRANSPORT MINI BUS"
            className="brand-header-logo"
          />
          <div>
            <h1 className="page-title">Monthly PDF Reports</h1>
            <p className="page-subtitle">
              SRI ANNOOR AMMAN TRANSPORT MINI BUS &mdash; Generate separate monthly PDF statements per bus.
            </p>
          </div>
        </div>
      </div>

      <AlertBanner alert={alert} onClose={() => setAlert(null)} />

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Report Selection</h2>
          <MonthYearNavigator
            month={month}
            year={year}
            onChange={onPeriodChange}
            idPrefix="report"
          />
        </div>

        <div className="form-grid-3">
          <div className="form-field">
            <label className="form-label" htmlFor="report-bus">
              Bus Number <span className="required">*</span>
            </label>
            <select
              id="report-bus"
              className="form-select"
              value={selectedBusId}
              onChange={(e) => setSelectedBusId(e.target.value)}
              disabled={buses.length === 0}
            >
              {buses.length === 0 ? (
                <option value="">-- No Buses Available --</option>
              ) : (
                buses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bus_number} - {b.route_name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="form-field" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleGeneratePdf}
              disabled={downloading || loading || !selectedBusId}
            >
              {downloading ? "Generating PDF..." : "Generate PDF"}
            </button>
          </div>
        </div>
      </div>

      {busesLoaded && buses.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            No buses registered yet. Go to{" "}
            <Link to="/daily-entry" className="text-primary">
              Daily Data Entry
            </Link>{" "}
            to add a bus before generating an individual bus PDF report.
          </div>
        </div>
      ) : loading && !preview ? (
        <div className="card">
          <div className="empty-state">Loading bus report preview...</div>
        </div>
      ) : summary && selectedBus ? (
        <>
          <div className="card">
            <div className="card-header">
              <div className="brand-header-strip">
                <img
                  src="/logo.png"
                  alt="SRI ANNOOR AMMAN TRANSPORT MINI BUS"
                  className="brand-header-logo"
                />
                <div>
                  <h2 className="card-title">{preview.company_name}</h2>
                  <div className="page-subtitle">
                    Period: <strong>{summary.period_label}</strong> &middot; Bus:{" "}
                    <strong>{selectedBus.bus_number}</strong> ({selectedBus.route_name})
                  </div>
                </div>
              </div>
              <span className="badge badge-blue">Individual Bus Report</span>
            </div>

            <div className="summary-grid" style={{ marginBottom: 0 }}>
              <SummaryCard label="Total Amount" amount={summary.total_monthly_income} tone="positive" />
              <SummaryCard
                label="Diesel + Salary + Other"
                amount={summary.total_daily_expenses}
                tone="negative"
                caption={`Diesel: ${formatINR(summary.total_diesel)} | Sal: ${formatINR(
                  summary.total_salary
                )} | Other: ${formatINR(summary.total_other_expense)}`}
              />
              <SummaryCard
                label="Additional Expenses"
                amount={summary.total_additional_expenses}
                tone="negative"
                caption="Assigned to this bus only"
              />
              <SummaryCard
                label="Total Amount Remaining"
                amount={summary.daily_remaining_total}
                tone={Number(summary.daily_remaining_total) < 0 ? "negative" : "positive"}
                caption="Total - (Diesel + Salary + Other + GPay)"
              />
              <SummaryCard label="Total GPay Amount" amount={summary.total_gpay} tone="neutral" />
              <SummaryCard
                label="Total Remaining Collection"
                amount={summary.daily_remaining_collection_total}
                tone={Number(summary.daily_remaining_collection_total) < 0 ? "negative" : "positive"}
                caption={
                  Number(summary.total_additional_expenses) > 0
                    ? `Net after Addl. Exp.: ${formatINR(summary.final_monthly_balance)}`
                    : "Total Amount Remaining + GPay"
                }
              />
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">
                Daily Amount, Diesel, Salary, GPay &amp; Remaining ({dailyRecords.length})
              </h2>
            </div>
            {dailyRecords.length === 0 ? (
              <div className="empty-state">
                No daily income records found for {selectedBus.bus_number} in {summary.period_label}.
              </div>
            ) : (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Bus</th>
                      <th>Route</th>
                      <th className="num">Total Amount</th>
                      <th className="num">Diesel</th>
                      <th className="num">Salary</th>
                      <th className="num">Other Exp.</th>
                      <th className="num">GPay Amount</th>
                      <th className="num">Amount Remaining</th>
                      <th className="num">Total Rem. Collection</th>
                      <th>Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dailyRecords.map((rec) => (
                      <tr key={rec.id}>
                        <td data-label="Date" className="mobile-card-title">
                          {formatDateDisplay(rec.income_date)}
                        </td>
                        <td data-label="Bus">
                          <strong>{rec.bus_number}</strong>
                        </td>
                        <td data-label="Route">{rec.route_name}</td>
                        <td data-label="Total Amount" className="num text-positive">
                          {formatINR(rec.total_amount)}
                        </td>
                        <td data-label="Diesel" className="num text-negative">
                          {formatINR(rec.diesel_expense)}
                        </td>
                        <td data-label="Salary" className="num text-negative">
                          {formatINR(rec.salary_expense)}
                        </td>
                        <td data-label="Other Exp." className="num text-negative">
                          {formatINR(rec.other_expense)}
                        </td>
                        <td data-label="GPay Amount" className="num text-primary">
                          <strong>{formatINR(rec.gpay_amount)}</strong>
                        </td>
                        <td
                          data-label="Amount Remaining"
                          className={`num ${
                            Number(rec.remaining_amount) < 0 ? "text-negative" : "text-positive"
                          }`}
                        >
                          <strong>{formatINR(rec.remaining_amount)}</strong>
                        </td>
                        <td
                          data-label="Total Rem. Collection"
                          className={`num ${
                            Number(rec.total_remaining_collection) < 0 ? "text-negative" : "text-positive"
                          }`}
                        >
                          <strong>{formatINR(rec.total_remaining_collection)}</strong>
                        </td>
                        <td data-label="Remarks">{rec.remarks || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3} data-label="Summary" className="mobile-card-title">
                        Total ({dailyRecords.length} record(s))
                      </td>
                      <td data-label="Total Amount" className="num text-positive">
                        {formatINR(summary.total_monthly_income)}
                      </td>
                      <td data-label="Total Diesel" className="num text-negative">
                        {formatINR(summary.total_diesel)}
                      </td>
                      <td data-label="Total Salary" className="num text-negative">
                        {formatINR(summary.total_salary)}
                      </td>
                      <td data-label="Total Other Exp." className="num text-negative">
                        {formatINR(summary.total_other_expense)}
                      </td>
                      <td data-label="Total GPay Amount" className="num text-primary">
                        {formatINR(summary.total_gpay)}
                      </td>
                      <td
                        data-label="Total Amount Remaining"
                        className={`num ${
                          Number(summary.daily_remaining_total) < 0 ? "text-negative" : "text-positive"
                        }`}
                      >
                        {formatINR(summary.daily_remaining_total)}
                      </td>
                      <td
                        data-label="Total Remaining Collection"
                        className={`num ${
                          Number(summary.daily_remaining_collection_total) < 0
                            ? "text-negative"
                            : "text-positive"
                        }`}
                      >
                        {formatINR(summary.daily_remaining_collection_total)}
                      </td>
                      <td className="mobile-hide" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">
                Bus Additional Expenses ({additionalExpenses.length})
              </h2>
            </div>
            {additionalExpenses.length === 0 ? (
              <div className="empty-state">
                No additional expenses assigned to {selectedBus.bus_number} in {summary.period_label}.
              </div>
            ) : (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Bus</th>
                      <th>Category</th>
                      <th>Description</th>
                      <th>Payment Details</th>
                      <th className="num">Amount</th>
                      <th>Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {additionalExpenses.map((exp) => (
                      <tr key={exp.id}>
                        <td data-label="Date" className="mobile-card-title">
                          {formatDateDisplay(exp.expense_date)}
                        </td>
                        <td data-label="Bus">
                          <span className="badge badge-blue">
                            {exp.bus_number} ({exp.route_name})
                          </span>
                        </td>
                        <td data-label="Category">{exp.expense_category}</td>
                        <td data-label="Description">{exp.description}</td>
                        <td data-label="Payment Details">{exp.payment_details || "-"}</td>
                        <td data-label="Amount" className="num text-negative">
                          <strong>{formatINR(exp.amount)}</strong>
                        </td>
                        <td data-label="Remarks">{exp.remarks || "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={5} data-label="Summary" className="mobile-card-title">
                        Total Additional Expenses
                      </td>
                      <td data-label="Total Amount" className="num text-negative">
                        {formatINR(summary.total_additional_expenses)}
                      </td>
                      <td className="mobile-hide" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
