import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import AlertBanner from "../components/AlertBanner";
import MonthYearNavigator from "../components/MonthYearNavigator";
import SummaryCard from "../components/SummaryCard";
import {
  downloadMonthlyReportPdf,
  extractErrorMessage,
  getDashboardSummary,
  getMonthlyReportPreview,
} from "../services/api";
import { formatDateDisplay, formatINR } from "../utils/formatters";

export default function MonthlyDashboard({ month, year, onPeriodChange, refreshToken }) {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState(null);

  // Per-bus separate report state on the dashboard
  const [activeBusId, setActiveBusId] = useState(null);
  const [busReport, setBusReport] = useState(null);
  const [loadingBusReport, setLoadingBusReport] = useState(false);
  const [downloadingBusId, setDownloadingBusId] = useState(null);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getDashboardSummary(month, year);
      setDashboard(data);
    } catch (err) {
      setAlert({ type: "error", message: extractErrorMessage(err, "Failed to load monthly dashboard.") });
    } finally {
      setLoading(false);
    }
  }, [month, year, refreshToken]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const fetchBusReport = useCallback(
    async (busId) => {
      if (!busId) {
        setBusReport(null);
        return;
      }
      setLoadingBusReport(true);
      try {
        const data = await getMonthlyReportPreview({ month, year, bus_id: busId });
        setBusReport(data);
      } catch (err) {
        setAlert({
          type: "error",
          message: extractErrorMessage(err, "Failed to load individual bus report."),
        });
      } finally {
        setLoadingBusReport(false);
      }
    },
    [month, year, refreshToken]
  );

  useEffect(() => {
    if (activeBusId !== null) {
      fetchBusReport(activeBusId);
    }
  }, [activeBusId, fetchBusReport]);

  const handleToggleBusReport = (busId) => {
    if (activeBusId === busId) {
      setActiveBusId(null);
      setBusReport(null);
    } else {
      setActiveBusId(busId);
    }
  };

  const handleDownloadBusPdf = async (bus) => {
    setDownloadingBusId(bus.bus_id);
    setAlert(null);
    try {
      const response = await downloadMonthlyReportPdf({
        month,
        year,
        bus_id: bus.bus_id,
      });
      const disposition = response.headers["content-disposition"] || "";
      const match = disposition.match(/filename="?([^"]+)"?/i);
      const filename = match
        ? match[1]
        : `Bus_Financial_Report_${bus.bus_number}_${year}_${String(month).padStart(2, "0")}.pdf`;

      const blobUrl = window.URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = blobUrl;
      link.setAttribute("download", filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);

      setAlert({ type: "success", message: `Downloaded separate report for ${bus.bus_number} (${filename}).` });
    } catch (err) {
      setAlert({
        type: "error",
        message: extractErrorMessage(err, `Failed to download PDF for ${bus.bus_number}.`),
      });
    } finally {
      setDownloadingBusId(null);
    }
  };

  const summary = dashboard?.summary;
  const busSummaries = dashboard?.bus_summaries || [];
  const finalBalanceTone =
    summary && Number(summary.final_monthly_balance) < 0 ? "negative" : "positive";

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
            <h1 className="page-title">SRI ANNOOR AMMAN TRANSPORT MINI BUS</h1>
            <p className="page-subtitle">
              Monthly Dashboard &mdash; Financial overview across all buses and general expenses
              {summary ? ` for ${summary.period_label}` : ""}.
            </p>
          </div>
        </div>

        <MonthYearNavigator
          month={month}
          year={year}
          onChange={onPeriodChange}
          idPrefix="dash"
        />
      </div>

      <AlertBanner alert={alert} onClose={() => setAlert(null)} />

      {loading && !dashboard ? (
        <div className="card">
          <div className="empty-state">Loading monthly financial summary...</div>
        </div>
      ) : summary ? (
        <>
          <div className="summary-grid">
            <SummaryCard
              label="Total Amount"
              amount={summary.total_monthly_income}
              tone="positive"
              caption={`${dashboard.daily_records_count} daily record(s)`}
            />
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
              caption={`Bus: ${formatINR(summary.bus_specific_additional_expenses)} | General: ${formatINR(summary.general_expenses)}`}
            />
            <SummaryCard
              label="Total Amount Remaining"
              amount={summary.daily_remaining_total}
              tone={Number(summary.daily_remaining_total) < 0 ? "negative" : "positive"}
              caption="Total - (Diesel + Salary + Other + GPay)"
            />
            <SummaryCard
              label="Total GPay Amount"
              amount={summary.total_gpay}
              tone="neutral"
              caption="Online GPay received"
            />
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

          <div className="card">
            <div className="card-header">
              <h2 className="card-title">Bus-Wise Financial Summary ({summary.period_label})</h2>
              <div className="quick-actions-row">
                <span className="badge badge-blue">
                  {busSummaries.length} {busSummaries.length === 1 ? "Bus" : "Buses"}
                </span>
                <Link to="/daily-entry" className="btn btn-primary btn-sm">
                  + Daily Entry
                </Link>
                <Link to="/additional-expenses" className="btn btn-secondary btn-sm">
                  + Expense
                </Link>
              </div>
            </div>

            {busSummaries.length === 0 ? (
              <div className="empty-state">
                No buses registered yet. Go to{" "}
                <Link to="/daily-entry" className="text-primary">
                  Daily Data Entry
                </Link>{" "}
                to add your first bus and daily record.
              </div>
            ) : (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Bus Number</th>
                      <th>Route</th>
                      <th className="num">Total Amount</th>
                      <th className="num">Diesel</th>
                      <th className="num">Salary</th>
                      <th className="num">Other Exp.</th>
                      <th className="num">GPay Amount</th>
                      <th className="num">Total Amount Remaining</th>
                      <th className="num">Total Rem. Collection</th>
                      <th className="num">Additional Exp.</th>
                      <th className="num">Net Balance</th>
                      <th>Separate Bus Report</th>
                    </tr>
                  </thead>
                  <tbody>
                    {busSummaries.map((bus) => {
                      const rem = Number(bus.daily_remaining_total);
                      const remCol = Number(bus.daily_remaining_collection_total);
                      const bal = Number(bus.final_balance);
                      const isViewing = activeBusId === bus.bus_id;
                      return (
                        <tr key={bus.bus_id}>
                          <td data-label="Bus Number" className="mobile-card-title">
                            <strong>{bus.bus_number}</strong>
                          </td>
                          <td data-label="Route">{bus.route_name}</td>
                          <td data-label="Total Amount" className="num text-positive">
                            {formatINR(bus.total_income)}
                          </td>
                          <td data-label="Diesel" className="num text-negative">
                            {formatINR(bus.total_diesel)}
                          </td>
                          <td data-label="Salary" className="num text-negative">
                            {formatINR(bus.total_salary)}
                          </td>
                          <td data-label="Other Exp." className="num text-negative">
                            {formatINR(bus.total_other_expense)}
                          </td>
                          <td data-label="GPay Amount" className="num text-primary">
                            {formatINR(bus.total_gpay)}
                          </td>
                          <td
                            data-label="Total Amount Remaining"
                            className={`num ${rem < 0 ? "text-negative" : "text-positive"}`}
                          >
                            <strong>{formatINR(bus.daily_remaining_total)}</strong>
                          </td>
                          <td
                            data-label="Total Rem. Collection"
                            className={`num ${remCol < 0 ? "text-negative" : "text-positive"}`}
                          >
                            <strong>{formatINR(bus.daily_remaining_collection_total)}</strong>
                          </td>
                          <td data-label="Additional Expenses" className="num text-negative">
                            {formatINR(bus.additional_expenses)}
                          </td>
                          <td
                            data-label="Net Balance"
                            className={`num ${bal < 0 ? "text-negative" : "text-positive"}`}
                          >
                            <strong>{formatINR(bus.final_balance)}</strong>
                          </td>
                          <td data-label="Separate Bus Report">
                            <div className="row-actions">
                              <button
                                type="button"
                                className={`btn btn-sm ${isViewing ? "btn-primary" : "btn-secondary"}`}
                                onClick={() => handleToggleBusReport(bus.bus_id)}
                              >
                                {isViewing ? "Hide Report" : "View Report"}
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={downloadingBusId === bus.bus_id}
                                onClick={() => handleDownloadBusPdf(bus)}
                              >
                                {downloadingBusId === bus.bus_id ? "Generating..." : "Download PDF"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    <tr>
                      <td data-label="Scope" className="mobile-card-title">
                        <span className="badge badge-gray">General Expenses</span>
                      </td>
                      <td data-label="Details">Overall fleet / office overhead (not assigned to a bus)</td>
                      <td data-label="Total Amount" className="num">
                        {formatINR(0)}
                      </td>
                      <td data-label="Diesel" className="num">
                        {formatINR(0)}
                      </td>
                      <td data-label="Salary" className="num">
                        {formatINR(0)}
                      </td>
                      <td data-label="Other Exp." className="num">
                        {formatINR(0)}
                      </td>
                      <td data-label="GPay Amount" className="num">
                        {formatINR(0)}
                      </td>
                      <td data-label="Total Amount Remaining" className="num">
                        {formatINR(0)}
                      </td>
                      <td data-label="Total Rem. Collection" className="num">
                        {formatINR(0)}
                      </td>
                      <td data-label="Additional Expenses" className="num text-negative">
                        {formatINR(summary.general_expenses)}
                      </td>
                      <td data-label="Net Balance" className="num text-negative">
                        <strong>{formatINR(-Number(summary.general_expenses))}</strong>
                      </td>
                      <td data-label="Report Scope">
                        <span className="badge badge-gray">Overall Only</span>
                      </td>
                    </tr>
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={2} data-label="Summary" className="mobile-card-title">
                        Overall Total ({summary.period_label})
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
                      <td data-label="Total Additional Expenses" className="num text-negative">
                        {formatINR(summary.total_additional_expenses)}
                      </td>
                      <td
                        data-label="Net Final Balance"
                        className={`num ${
                          Number(summary.final_monthly_balance) < 0 ? "text-negative" : "text-positive"
                        }`}
                      >
                        {formatINR(summary.final_monthly_balance)}
                      </td>
                      <td className="mobile-hide" />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {activeBusId !== null ? (
            <div className="card">
              <div className="card-header">
                <div className="brand-header-strip">
                  <img
                    src="/logo.png"
                    alt="SRI ANNOOR AMMAN TRANSPORT MINI BUS"
                    className="mobile-brand-logo"
                  />
                  <div>
                    <h2 className="card-title">
                      SRI ANNOOR AMMAN TRANSPORT MINI BUS &mdash;{" "}
                      {busReport?.selected_bus
                        ? `${busReport.selected_bus.bus_number} (${busReport.selected_bus.route_name})`
                        : "Separate Bus Report"}
                    </h2>
                    <div className="page-subtitle">
                      Individual statement for {summary.period_label} (excludes other buses and general expenses).
                    </div>
                  </div>
                </div>
                <div className="row-actions">
                  {busReport?.selected_bus ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={downloadingBusId === busReport.selected_bus.id}
                      onClick={() =>
                        handleDownloadBusPdf({
                          bus_id: busReport.selected_bus.id,
                          bus_number: busReport.selected_bus.bus_number,
                        })
                      }
                    >
                      {downloadingBusId === busReport.selected_bus.id ? "Generating..." : "Download PDF"}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setActiveBusId(null);
                      setBusReport(null);
                    }}
                  >
                    Close
                  </button>
                </div>
              </div>

              {loadingBusReport || !busReport ? (
                <div className="empty-state">Loading separate bus report...</div>
              ) : (
                <>
                  <div className="summary-grid" style={{ marginBottom: 18 }}>
                    <SummaryCard
                      label="Total Amount"
                      amount={busReport.summary.total_monthly_income}
                      tone="positive"
                    />
                    <SummaryCard
                      label="Diesel + Salary + Other"
                      amount={busReport.summary.total_daily_expenses}
                      tone="negative"
                      caption={`Diesel: ${formatINR(busReport.summary.total_diesel)} | Sal: ${formatINR(
                        busReport.summary.total_salary
                      )} | Other: ${formatINR(busReport.summary.total_other_expense)}`}
                    />
                    <SummaryCard
                      label="Additional Expenses"
                      amount={busReport.summary.total_additional_expenses}
                      tone="negative"
                    />
                    <SummaryCard
                      label="Total Amount Remaining"
                      amount={busReport.summary.daily_remaining_total}
                      tone={Number(busReport.summary.daily_remaining_total) < 0 ? "negative" : "positive"}
                      caption="Total - (Diesel + Salary + Other + GPay)"
                    />
                    <SummaryCard
                      label="Total GPay Amount"
                      amount={busReport.summary.total_gpay}
                      tone="neutral"
                    />
                    <SummaryCard
                      label="Total Remaining Collection"
                      amount={busReport.summary.daily_remaining_collection_total}
                      tone={
                        Number(busReport.summary.daily_remaining_collection_total) < 0
                          ? "negative"
                          : "positive"
                      }
                      caption={
                        Number(busReport.summary.total_additional_expenses) > 0
                          ? `Net after Addl. Exp.: ${formatINR(busReport.summary.final_monthly_balance)}`
                          : "Total Amount Remaining + GPay"
                      }
                    />
                  </div>

                  <h3 className="card-title" style={{ marginBottom: 10, fontSize: 15 }}>
                    Daily Amount, Diesel, Salary, GPay &amp; Remaining ({busReport.daily_records.length})
                  </h3>
                  {busReport.daily_records.length === 0 ? (
                    <div className="empty-state" style={{ padding: "16px 0" }}>
                      No daily records for this bus in {busReport.summary.period_label}.
                    </div>
                  ) : (
                    <div className="table-responsive" style={{ marginBottom: 20 }}>
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Date</th>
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
                          {busReport.daily_records.map((rec) => (
                            <tr key={rec.id}>
                              <td data-label="Date" className="mobile-card-title">
                                {formatDateDisplay(rec.income_date)}
                              </td>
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
                                  Number(rec.total_remaining_collection) < 0
                                    ? "text-negative"
                                    : "text-positive"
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
                            <td data-label="Summary" className="mobile-card-title">
                              Total ({busReport.daily_records.length} record(s))
                            </td>
                            <td data-label="Total Amount" className="num text-positive">
                              {formatINR(busReport.summary.total_monthly_income)}
                            </td>
                            <td data-label="Total Diesel" className="num text-negative">
                              {formatINR(busReport.summary.total_diesel)}
                            </td>
                            <td data-label="Total Salary" className="num text-negative">
                              {formatINR(busReport.summary.total_salary)}
                            </td>
                            <td data-label="Total Other Exp." className="num text-negative">
                              {formatINR(busReport.summary.total_other_expense)}
                            </td>
                            <td data-label="Total GPay Amount" className="num text-primary">
                              {formatINR(busReport.summary.total_gpay)}
                            </td>
                            <td
                              data-label="Total Amount Remaining"
                              className={`num ${
                                Number(busReport.summary.daily_remaining_total) < 0
                                  ? "text-negative"
                                  : "text-positive"
                              }`}
                            >
                              {formatINR(busReport.summary.daily_remaining_total)}
                            </td>
                            <td
                              data-label="Total Remaining Collection"
                              className={`num ${
                                Number(busReport.summary.daily_remaining_collection_total) < 0
                                  ? "text-negative"
                                  : "text-positive"
                              }`}
                            >
                              {formatINR(busReport.summary.daily_remaining_collection_total)}
                            </td>
                            <td className="mobile-hide" />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}

                  <h3 className="card-title" style={{ marginBottom: 10, fontSize: 15 }}>
                    Bus Additional Expenses ({busReport.additional_expenses.length})
                  </h3>
                  {busReport.additional_expenses.length === 0 ? (
                    <div className="empty-state" style={{ padding: "16px 0" }}>
                      No additional expenses assigned to this bus in {busReport.summary.period_label}.
                    </div>
                  ) : (
                    <div className="table-responsive">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Category</th>
                            <th>Description</th>
                            <th>Payment Details</th>
                            <th className="num">Amount</th>
                            <th>Remarks</th>
                          </tr>
                        </thead>
                        <tbody>
                          {busReport.additional_expenses.map((exp) => (
                            <tr key={exp.id}>
                              <td data-label="Date" className="mobile-card-title">
                                {formatDateDisplay(exp.expense_date)}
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
                            <td colSpan={4} data-label="Summary" className="mobile-card-title">
                              Total Additional Expenses
                            </td>
                            <td data-label="Total Amount" className="num text-negative">
                              {formatINR(busReport.summary.total_additional_expenses)}
                            </td>
                            <td className="mobile-hide" />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
