import { useCallback, useEffect, useState } from "react";
import AlertBanner from "../components/AlertBanner";
import ConfirmModal from "../components/ConfirmModal";
import ManageBusesModal from "../components/ManageBusesModal";
import {
  createDailyIncome,
  deleteDailyIncome,
  extractErrorMessage,
  getBuses,
  getDailyIncomes,
  updateDailyIncome,
} from "../services/api";
import { formatDateDisplay, formatINR, getTodayISO } from "../utils/formatters";

const NEW_BUS_OPTION = "__new__";

const EMPTY_FORM = {
  income_date: getTodayISO(),
  bus_id: "",
  new_bus_number: "",
  new_route_name: "",
  total_amount: "",
  diesel_expense: "0",
  salary_expense: "0",
  other_expense: "0",
  gpay_amount: "0",
  remarks: "",
};

function toPaise(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export default function DailyDataEntry({ onDataChanged, refreshToken }) {
  const [buses, setBuses] = useState([]);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [alert, setAlert] = useState(null);

  // Filters
  const [filterDate, setFilterDate] = useState("");
  const [filterBusNumber, setFilterBusNumber] = useState("");

  // Modals
  const [manageBusesOpen, setManageBusesOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadBuses = useCallback(async () => {
    const data = await getBuses();
    setBuses(data);
    return data;
  }, []);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (filterDate) params.income_date = filterDate;
      if (filterBusNumber.trim()) params.bus_number = filterBusNumber.trim();
      const data = await getDailyIncomes(params);
      setRecords(data);
    } catch (err) {
      setAlert({ type: "error", message: extractErrorMessage(err, "Failed to load daily records.") });
    } finally {
      setLoading(false);
    }
  }, [filterDate, filterBusNumber]);

  useEffect(() => {
    loadBuses().catch((err) =>
      setAlert({ type: "error", message: extractErrorMessage(err, "Failed to load buses.") })
    );
  }, [loadBuses, refreshToken]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords, refreshToken]);

  const isAddingInlineBus = form.bus_id === NEW_BUS_OPTION;
  const selectedBus = !isAddingInlineBus
    ? buses.find((b) => String(b.id) === String(form.bus_id)) || null
    : null;

  // Live form preview: Total Remaining Amount = Total Amount - (Diesel + Salary + Other + GPay)
  const previewTotalPaise = toPaise(form.total_amount);
  const previewDieselPaise = toPaise(form.diesel_expense);
  const previewSalaryPaise = toPaise(form.salary_expense);
  const previewOtherPaise = toPaise(form.other_expense);
  const previewGpayPaise = toPaise(form.gpay_amount);
  const previewRemainingPaise =
    previewTotalPaise -
    previewDieselPaise -
    previewSalaryPaise -
    previewOtherPaise -
    previewGpayPaise;
  const previewRemainingCollectionPaise = previewRemainingPaise + previewGpayPaise;

  const handleFieldChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const resetForm = () => {
    setForm({ ...EMPTY_FORM, income_date: getTodayISO() });
    setEditingId(null);
  };

  const validateForm = () => {
    if (!form.income_date) return "Please select an income date.";
    if (!form.bus_id) return "Please select a bus or choose '+ Add New Bus'.";
    if (isAddingInlineBus) {
      if (!form.new_bus_number.trim()) return "Please enter the new Bus Number.";
      if (!form.new_route_name.trim()) return "Please enter the Route for the new bus.";
    }

    const moneyFields = [
      { label: "Total Amount", value: form.total_amount, required: true },
      { label: "Diesel", value: form.diesel_expense, required: false },
      { label: "Salary", value: form.salary_expense, required: false },
      { label: "Other Expenses", value: form.other_expense, required: false },
      { label: "GPay Amount", value: form.gpay_amount, required: false },
    ];

    for (const item of moneyFields) {
      if (item.required && (item.value === "" || item.value === null)) {
        return `${item.label} is required.`;
      }
      if (item.value !== "" && item.value !== null) {
        const num = Number(item.value);
        if (!Number.isFinite(num) || num < 0) {
          return `${item.label} must be a non-negative number.`;
        }
      }
    }
    return null;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const validationError = validateForm();
    if (validationError) {
      setAlert({ type: "error", message: validationError });
      return;
    }

    const payload = {
      income_date: form.income_date,
      ...(isAddingInlineBus
        ? {
            bus_number: form.new_bus_number.trim(),
            route_name: form.new_route_name.trim(),
          }
        : {
            bus_id: Number(form.bus_id),
          }),
      total_amount: form.total_amount === "" ? 0 : form.total_amount,
      diesel_expense: form.diesel_expense === "" ? 0 : form.diesel_expense,
      salary_expense: form.salary_expense === "" ? 0 : form.salary_expense,
      other_expense: form.other_expense === "" ? 0 : form.other_expense,
      gpay_amount: form.gpay_amount === "" ? 0 : form.gpay_amount,
      remarks: form.remarks.trim() || null,
    };

    setSubmitting(true);
    setAlert(null);
    try {
      let savedRecord;
      if (editingId !== null) {
        savedRecord = await updateDailyIncome(editingId, payload);
        setAlert({
          type: "success",
          message: `Daily record updated for ${savedRecord.bus_number} (${formatDateDisplay(
            savedRecord.income_date
          )}).`,
        });
      } else {
        savedRecord = await createDailyIncome(payload);
        setAlert({
          type: "success",
          message: `Daily record saved for ${savedRecord.bus_number} (${formatDateDisplay(
            savedRecord.income_date
          )}).`,
        });
      }
      resetForm();
      await Promise.all([loadBuses(), loadRecords()]);
      onDataChanged(savedRecord.income_date);
    } catch (err) {
      setAlert({ type: "error", message: extractErrorMessage(err, "Failed to save daily record.") });
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (record) => {
    setEditingId(record.id);
    setForm({
      income_date: record.income_date,
      bus_id: String(record.bus_id),
      new_bus_number: "",
      new_route_name: "",
      total_amount: String(record.total_amount ?? record.daily_income ?? 0),
      diesel_expense: String(record.diesel_expense ?? record.fuel_expense ?? 0),
      salary_expense: String(record.salary_expense ?? record.driver_expense ?? 0),
      other_expense: String(record.other_expense ?? record.other_daily_expense ?? 0),
      gpay_amount: String(record.gpay_amount ?? 0),
      remarks: record.remarks || "",
    });
    setAlert(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDailyIncome(deleteTarget.id);
      if (editingId === deleteTarget.id) {
        resetForm();
      }
      setAlert({
        type: "success",
        message: `Deleted record for ${deleteTarget.bus_number} on ${formatDateDisplay(deleteTarget.income_date)}.`,
      });
      setDeleteTarget(null);
      await Promise.all([loadBuses(), loadRecords()]);
      onDataChanged();
    } catch (err) {
      setAlert({ type: "error", message: extractErrorMessage(err, "Failed to delete daily record.") });
    } finally {
      setDeleting(false);
    }
  };

  const handleBusesChanged = async (updatedList, lastSavedBus) => {
    setBuses(updatedList);
    if (lastSavedBus) {
      setForm((prev) => ({
        ...prev,
        bus_id: String(lastSavedBus.id),
        new_bus_number: "",
        new_route_name: "",
      }));
    } else if (
      form.bus_id &&
      form.bus_id !== NEW_BUS_OPTION &&
      !updatedList.some((b) => String(b.id) === String(form.bus_id))
    ) {
      setForm((prev) => ({ ...prev, bus_id: "" }));
    }
    await loadRecords();
    onDataChanged();
  };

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
            <h1 className="page-title">Daily Data Entry</h1>
            <p className="page-subtitle">
              SRI ANNOOR AMMAN TRANSPORT MINI BUS &mdash; Record Total Amount, Diesel, Salary, and GPay Amount.
            </p>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setManageBusesOpen(true)}
        >
          Manage Buses ({buses.length})
        </button>
      </div>

      <AlertBanner alert={alert} onClose={() => setAlert(null)} />

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">
            {editingId !== null ? "Edit Daily Record" : "Add Daily Record"}
          </h2>
          {editingId !== null ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={resetForm}>
              Cancel Edit
            </button>
          ) : null}
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-field">
              <label className="form-label" htmlFor="income-date">
                Date <span className="required">*</span>
              </label>
              <input
                id="income-date"
                type="date"
                className="form-input"
                value={form.income_date}
                onChange={(e) => handleFieldChange("income_date", e.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="daily-bus">
                Bus Number <span className="required">*</span>
              </label>
              <div className="input-with-action">
                <select
                  id="daily-bus"
                  className="form-select"
                  value={form.bus_id}
                  onChange={(e) => handleFieldChange("bus_id", e.target.value)}
                  required
                >
                  <option value="">-- Select Bus --</option>
                  {buses.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bus_number}
                    </option>
                  ))}
                  <option value={NEW_BUS_OPTION}>+ Add New Bus (Enter Below)</option>
                </select>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setManageBusesOpen(true)}
                >
                  Manage
                </button>
              </div>
            </div>

            {isAddingInlineBus ? (
              <>
                <div className="form-field">
                  <label className="form-label" htmlFor="new-bus-number">
                    New Bus Number <span className="required">*</span>
                  </label>
                  <input
                    id="new-bus-number"
                    type="text"
                    className="form-input"
                    placeholder="e.g. KA-01-AB-1234"
                    value={form.new_bus_number}
                    onChange={(e) => handleFieldChange("new_bus_number", e.target.value)}
                    required
                  />
                </div>
                <div className="form-field">
                  <label className="form-label" htmlFor="new-route-name">
                    New Bus Route <span className="required">*</span>
                  </label>
                  <input
                    id="new-route-name"
                    type="text"
                    className="form-input"
                    placeholder="e.g. City Center - Airport"
                    value={form.new_route_name}
                    onChange={(e) => handleFieldChange("new_route_name", e.target.value)}
                    required
                  />
                </div>
              </>
            ) : (
              <div className="form-field span-2">
                <label className="form-label" htmlFor="daily-route">
                  Route
                </label>
                <input
                  id="daily-route"
                  type="text"
                  className="form-input"
                  value={selectedBus ? selectedBus.route_name : ""}
                  placeholder="Select a bus to auto-fill route"
                  readOnly
                />
              </div>
            )}

            <div className="form-field">
              <label className="form-label" htmlFor="total-amount-amt">
                Total Amount (&#8377;) <span className="required">*</span>
              </label>
              <input
                id="total-amount-amt"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                className="form-input"
                placeholder="0.00"
                value={form.total_amount}
                onChange={(e) => handleFieldChange("total_amount", e.target.value)}
                required
              />
            </div>

            <div className="mobile-two-col">
              <div className="form-field">
                <label className="form-label" htmlFor="diesel-expense">
                  Diesel (&#8377;)
                </label>
                <input
                  id="diesel-expense"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  className="form-input"
                  value={form.diesel_expense}
                  onChange={(e) => handleFieldChange("diesel_expense", e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="salary-expense">
                  Salary (&#8377;)
                </label>
                <input
                  id="salary-expense"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  className="form-input"
                  value={form.salary_expense}
                  onChange={(e) => handleFieldChange("salary_expense", e.target.value)}
                />
              </div>
            </div>

            <div className="mobile-two-col">
              <div className="form-field">
                <label className="form-label" htmlFor="other-expense">
                  Other Expenses (&#8377;)
                </label>
                <input
                  id="other-expense"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  className="form-input"
                  value={form.other_expense}
                  onChange={(e) => handleFieldChange("other_expense", e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="gpay-amount-amt">
                  GPay Amount (&#8377;)
                </label>
                <input
                  id="gpay-amount-amt"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  className="form-input"
                  placeholder="0.00"
                  value={form.gpay_amount}
                  onChange={(e) => handleFieldChange("gpay_amount", e.target.value)}
                />
              </div>
            </div>

            <div className="mobile-two-col">
              <div className="form-field">
                <label className="form-label" htmlFor="total-amount-remaining-ro">
                  Total Amount Remaining (&#8377;)
                </label>
                <input
                  id="total-amount-remaining-ro"
                  type="text"
                  className={`form-input ${previewRemainingPaise < 0 ? "text-negative" : "text-positive"}`}
                  style={{ fontWeight: 700 }}
                  value={formatINR(previewRemainingPaise / 100)}
                  readOnly
                  title="Total Amount - (Diesel + Salary + Other Expenses + GPay)"
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="total-rem-collection-ro">
                  Total Rem. Collection (&#8377;)
                </label>
                <input
                  id="total-rem-collection-ro"
                  type="text"
                  className={`form-input ${
                    previewRemainingCollectionPaise < 0 ? "text-negative" : "text-positive"
                  }`}
                  style={{ fontWeight: 700 }}
                  value={formatINR(previewRemainingCollectionPaise / 100)}
                  readOnly
                  title="Total Amount Remaining + GPay Amount"
                />
              </div>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="daily-remarks">
                Remarks
              </label>
              <input
                id="daily-remarks"
                type="text"
                className="form-input"
                placeholder="Optional trip or expense notes"
                value={form.remarks}
                onChange={(e) => handleFieldChange("remarks", e.target.value)}
              />
            </div>
          </div>

          <div className="live-preview-bar">
            <div className="live-preview-item">
              <span>Total Amount:</span>
              <strong className="text-positive">{formatINR(previewTotalPaise / 100)}</strong>
            </div>
            <div className="live-preview-item">
              <span>Diesel + Salary + Other:</span>
              <strong className="text-negative">
                {formatINR((previewDieselPaise + previewSalaryPaise + previewOtherPaise) / 100)}
              </strong>
            </div>
            <div className="live-preview-item">
              <span>Total Amount Remaining (Total - (Diesel + Salary + Other + GPay)):</span>
              <strong className={previewRemainingPaise < 0 ? "text-negative" : "text-positive"}>
                {formatINR(previewRemainingPaise / 100)}
              </strong>
            </div>
            <div className="live-preview-item">
              <span>GPay Amount:</span>
              <strong className="text-primary">{formatINR(previewGpayPaise / 100)}</strong>
            </div>
            <div className="live-preview-item">
              <span>Total Remaining Collection Today (Remaining + GPay):</span>
              <strong
                className={previewRemainingCollectionPaise < 0 ? "text-negative" : "text-positive"}
              >
                {formatINR(previewRemainingCollectionPaise / 100)}
              </strong>
            </div>
          </div>

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? "Saving..."
                : editingId !== null
                  ? "Update Daily Record"
                  : "Save Daily Record"}
            </button>
            <button type="button" className="btn btn-secondary" onClick={resetForm} disabled={submitting}>
              Reset Form
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Daily Records</h2>
          <div className="filter-bar">
            <div className="filter-group">
              <label htmlFor="filter-daily-date">Filter by Date</label>
              <input
                id="filter-daily-date"
                type="date"
                className="form-input"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
              />
            </div>
            <div className="filter-group">
              <label htmlFor="filter-daily-bus">Filter by Bus Number</label>
              <input
                id="filter-daily-bus"
                type="text"
                className="form-input"
                placeholder="Search bus number..."
                value={filterBusNumber}
                onChange={(e) => setFilterBusNumber(e.target.value)}
              />
            </div>
            {(filterDate || filterBusNumber) ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setFilterDate("");
                  setFilterBusNumber("");
                }}
              >
                Clear Filters
              </button>
            ) : null}
          </div>
        </div>

        {loading ? (
          <div className="empty-state">Loading daily records...</div>
        ) : records.length === 0 ? (
          <div className="empty-state">
            No daily records found. Add a record above or adjust your filters.
          </div>
        ) : (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Bus Number</th>
                  <th>Route</th>
                  <th className="num">Total Amount</th>
                  <th className="num">Diesel</th>
                  <th className="num">Salary</th>
                  <th className="num">Other Exp.</th>
                  <th className="num">GPay Amount</th>
                  <th className="num">Total Amount Remaining</th>
                  <th className="num">Total Rem. Collection</th>
                  <th>Remarks</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {records.map((rec) => {
                  const rem = Number(rec.remaining_amount);
                  const remCol = Number(rec.total_remaining_collection);
                  return (
                    <tr key={rec.id}>
                      <td data-label="Date" className="mobile-card-title">
                        {formatDateDisplay(rec.income_date)}
                      </td>
                      <td data-label="Bus Number">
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
                        data-label="Total Amount Remaining"
                        className={`num ${rem < 0 ? "text-negative" : "text-positive"}`}
                      >
                        <strong>{formatINR(rec.remaining_amount)}</strong>
                      </td>
                      <td
                        data-label="Total Rem. Collection"
                        className={`num ${remCol < 0 ? "text-negative" : "text-positive"}`}
                      >
                        <strong>{formatINR(rec.total_remaining_collection)}</strong>
                      </td>
                      <td data-label="Remarks">{rec.remarks || "-"}</td>
                      <td data-label="Actions">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleEdit(rec)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => setDeleteTarget(rec)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3} data-label="Summary" className="mobile-card-title">
                    Total ({records.length} record(s))
                  </td>
                  <td data-label="Total Amount" className="num text-positive">
                    {formatINR(
                      records.reduce((acc, r) => acc + toPaise(r.total_amount), 0) / 100
                    )}
                  </td>
                  <td data-label="Total Diesel" className="num text-negative">
                    {formatINR(
                      records.reduce((acc, r) => acc + toPaise(r.diesel_expense), 0) / 100
                    )}
                  </td>
                  <td data-label="Total Salary" className="num text-negative">
                    {formatINR(
                      records.reduce((acc, r) => acc + toPaise(r.salary_expense), 0) / 100
                    )}
                  </td>
                  <td data-label="Total Other Exp." className="num text-negative">
                    {formatINR(
                      records.reduce((acc, r) => acc + toPaise(r.other_expense), 0) / 100
                    )}
                  </td>
                  <td data-label="Total GPay Amount" className="num text-primary">
                    {formatINR(
                      records.reduce((acc, r) => acc + toPaise(r.gpay_amount), 0) / 100
                    )}
                  </td>
                  <td data-label="Total Amount Remaining" className="num text-positive">
                    {formatINR(
                      records.reduce((acc, r) => acc + Math.round(Number(r.remaining_amount || 0) * 100), 0) / 100
                    )}
                  </td>
                  <td data-label="Total Remaining Collection" className="num text-positive">
                    {formatINR(
                      records.reduce(
                        (acc, r) => acc + Math.round(Number(r.total_remaining_collection || 0) * 100),
                        0
                      ) / 100
                    )}
                  </td>
                  <td colSpan={2} className="mobile-hide" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      <ManageBusesModal
        isOpen={manageBusesOpen}
        onClose={() => setManageBusesOpen(false)}
        onBusesChanged={handleBusesChanged}
      />

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Daily Record"
        message={
          deleteTarget
            ? `Are you sure you want to delete the daily record for ${deleteTarget.bus_number} on ${formatDateDisplay(
                deleteTarget.income_date
              )}?`
            : ""
        }
        isSubmitting={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
