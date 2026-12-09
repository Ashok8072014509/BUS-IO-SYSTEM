import { useCallback, useEffect, useState } from "react";
import AlertBanner from "../components/AlertBanner";
import ConfirmModal from "../components/ConfirmModal";
import ManageBusesModal from "../components/ManageBusesModal";
import {
  createAdditionalExpense,
  deleteAdditionalExpense,
  extractErrorMessage,
  getAdditionalExpenses,
  getBuses,
  getExpenseCategories,
  updateAdditionalExpense,
} from "../services/api";
import { MONTHS, formatDateDisplay, formatINR, getTodayISO, getYearOptions } from "../utils/formatters";

const DEFAULT_CATEGORIES = [
  "Maintenance",
  "Repairs",
  "Spare Parts",
  "Insurance",
  "Tax",
  "Permit",
  "Office Expenses",
  "Other Expenses",
];

const EMPTY_FORM = {
  expense_date: getTodayISO(),
  bus_id: "",
  expense_category: "Maintenance",
  description: "",
  amount: "",
  payment_details: "",
  remarks: "",
};

export default function AdditionalExpenses({ onDataChanged, refreshToken }) {
  const [buses, setBuses] = useState([]);
  const [categories, setCategories] = useState(DEFAULT_CATEGORIES);
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState(EMPTY_FORM);
  const [editingId, setEditingId] = useState(null);
  const [alert, setAlert] = useState(null);

  // Filters
  const [filterMonth, setFilterMonth] = useState("");
  const [filterYear, setFilterYear] = useState(String(new Date().getFullYear()));
  const [filterDate, setFilterDate] = useState("");
  const [filterBus, setFilterBus] = useState("all");
  const [filterCategory, setFilterCategory] = useState("");

  // Modals
  const [manageBusesOpen, setManageBusesOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    Promise.all([getBuses(), getExpenseCategories()])
      .then(([busList, catList]) => {
        setBuses(busList);
        if (Array.isArray(catList) && catList.length > 0) {
          setCategories(catList);
        }
      })
      .catch((err) => {
        setAlert({ type: "error", message: extractErrorMessage(err, "Failed to load form options.") });
      });
  }, [refreshToken]);

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (filterDate) {
        params.expense_date = filterDate;
      } else if (filterMonth && filterYear) {
        params.month = Number(filterMonth);
        params.year = Number(filterYear);
      }

      if (filterBus === "general") {
        params.general_only = true;
      } else if (filterBus !== "all") {
        params.bus_id = Number(filterBus);
      }

      if (filterCategory) {
        params.expense_category = filterCategory;
      }

      const data = await getAdditionalExpenses(params);
      setExpenses(data);
    } catch (err) {
      setAlert({ type: "error", message: extractErrorMessage(err, "Failed to load additional expenses.") });
    } finally {
      setLoading(false);
    }
  }, [filterMonth, filterYear, filterDate, filterBus, filterCategory]);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  const handleFieldChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const resetForm = () => {
    setForm({ ...EMPTY_FORM, expense_date: getTodayISO() });
    setEditingId(null);
  };

  const validateForm = () => {
    if (!form.expense_date) return "Please select an expense date.";
    if (!form.expense_category) return "Please select an expense category.";
    if (!form.description.trim()) return "Expense description is required.";
    const amountNum = Number(form.amount);
    if (form.amount === "" || !Number.isFinite(amountNum) || amountNum <= 0) {
      return "Expense amount must be greater than zero.";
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
      expense_date: form.expense_date,
      bus_id: form.bus_id === "" ? null : Number(form.bus_id),
      expense_category: form.expense_category,
      description: form.description.trim(),
      amount: form.amount,
      payment_details: form.payment_details.trim() || null,
      remarks: form.remarks.trim() || null,
    };

    setSubmitting(true);
    setAlert(null);
    try {
      let savedExpense;
      if (editingId !== null) {
        savedExpense = await updateAdditionalExpense(editingId, payload);
        setAlert({ type: "success", message: "Additional expense updated successfully." });
      } else {
        savedExpense = await createAdditionalExpense(payload);
        setAlert({ type: "success", message: "Additional expense saved successfully." });
      }
      resetForm();
      await loadExpenses();
      onDataChanged(savedExpense.expense_date);
    } catch (err) {
      setAlert({ type: "error", message: extractErrorMessage(err, "Failed to save additional expense.") });
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (item) => {
    setEditingId(item.id);
    setForm({
      expense_date: item.expense_date,
      bus_id: item.bus_id === null ? "" : String(item.bus_id),
      expense_category: item.expense_category,
      description: item.description,
      amount: String(item.amount),
      payment_details: item.payment_details || "",
      remarks: item.remarks || "",
    });
    setAlert(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteAdditionalExpense(deleteTarget.id);
      if (editingId === deleteTarget.id) {
        resetForm();
      }
      setAlert({
        type: "success",
        message: `Deleted expense "${deleteTarget.description}" (${formatINR(deleteTarget.amount)}).`,
      });
      setDeleteTarget(null);
      await loadExpenses();
      onDataChanged();
    } catch (err) {
      setAlert({ type: "error", message: extractErrorMessage(err, "Failed to delete expense.") });
    } finally {
      setDeleting(false);
    }
  };

  const clearFilters = () => {
    setFilterMonth("");
    setFilterYear(String(new Date().getFullYear()));
    setFilterDate("");
    setFilterBus("all");
    setFilterCategory("");
  };

  const hasActiveFilters = Boolean(filterMonth || filterDate || filterBus !== "all" || filterCategory);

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
            <h1 className="page-title">Additional Expenses</h1>
            <p className="page-subtitle">
              SRI ANNOOR AMMAN TRANSPORT MINI BUS &mdash; Track bus-specific or general overhead expenses independently.
            </p>
          </div>
        </div>
      </div>

      <AlertBanner alert={alert} onClose={() => setAlert(null)} />

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">
            {editingId !== null ? "Edit Additional Expense" : "Add Additional Expense"}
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
              <label className="form-label" htmlFor="exp-date">
                Expense Date <span className="required">*</span>
              </label>
              <input
                id="exp-date"
                type="date"
                className="form-input"
                value={form.expense_date}
                onChange={(e) => handleFieldChange("expense_date", e.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="exp-bus">
                Bus Number / Scope
              </label>
              <div className="input-with-action">
                <select
                  id="exp-bus"
                  className="form-select"
                  value={form.bus_id}
                  onChange={(e) => handleFieldChange("bus_id", e.target.value)}
                >
                  <option value="">General Expense (Overall Only)</option>
                  {buses.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bus_number} - {b.route_name}
                    </option>
                  ))}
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

            <div className="form-field">
              <label className="form-label" htmlFor="exp-category">
                Expense Category <span className="required">*</span>
              </label>
              <select
                id="exp-category"
                className="form-select"
                value={form.expense_category}
                onChange={(e) => handleFieldChange("expense_category", e.target.value)}
                required
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="exp-amount">
                Expense Amount (&#8377;) <span className="required">*</span>
              </label>
              <input
                id="exp-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                className="form-input"
                placeholder="0.00"
                value={form.amount}
                onChange={(e) => handleFieldChange("amount", e.target.value)}
                required
              />
            </div>

            <div className="form-field span-2">
              <label className="form-label" htmlFor="exp-description">
                Expense Description <span className="required">*</span>
              </label>
              <input
                id="exp-description"
                type="text"
                className="form-input"
                placeholder="e.g. Rear tyre replacement / Annual insurance renewal"
                value={form.description}
                onChange={(e) => handleFieldChange("description", e.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="exp-payment">
                Payment Details
              </label>
              <input
                id="exp-payment"
                type="text"
                className="form-input"
                placeholder="e.g. UPI / Cash / Bank Transfer"
                value={form.payment_details}
                onChange={(e) => handleFieldChange("payment_details", e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="exp-remarks">
                Remarks
              </label>
              <input
                id="exp-remarks"
                type="text"
                className="form-input"
                placeholder="Optional invoice or vendor note"
                value={form.remarks}
                onChange={(e) => handleFieldChange("remarks", e.target.value)}
              />
            </div>
          </div>

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? "Saving..."
                : editingId !== null
                  ? "Update Additional Expense"
                  : "Save Additional Expense"}
            </button>
            <button type="button" className="btn btn-secondary" onClick={resetForm} disabled={submitting}>
              Reset Form
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Additional Expense Records</h2>
          <div className="filter-bar">
            <div className="filter-group">
              <label htmlFor="exp-filter-month">Month</label>
              <select
                id="exp-filter-month"
                className="form-select"
                value={filterMonth}
                disabled={Boolean(filterDate)}
                onChange={(e) => setFilterMonth(e.target.value)}
              >
                <option value="">All Months</option>
                {MONTHS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="filter-group">
              <label htmlFor="exp-filter-year">Year</label>
              <select
                id="exp-filter-year"
                className="form-select"
                value={filterYear}
                disabled={Boolean(filterDate) || !filterMonth}
                onChange={(e) => setFilterYear(e.target.value)}
              >
                {getYearOptions(Number(filterYear)).map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <div className="filter-group">
              <label htmlFor="exp-filter-date">Exact Date</label>
              <input
                id="exp-filter-date"
                type="date"
                className="form-input"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
              />
            </div>
            <div className="filter-group">
              <label htmlFor="exp-filter-bus">Bus / General</label>
              <select
                id="exp-filter-bus"
                className="form-select"
                value={filterBus}
                onChange={(e) => setFilterBus(e.target.value)}
              >
                <option value="all">All Buses & General</option>
                <option value="general">General Expenses Only</option>
                {buses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bus_number}
                  </option>
                ))}
              </select>
            </div>
            <div className="filter-group">
              <label htmlFor="exp-filter-cat">Category</label>
              <select
                id="exp-filter-cat"
                className="form-select"
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
              >
                <option value="">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            {hasActiveFilters ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={clearFilters}>
                Clear Filters
              </button>
            ) : null}
          </div>
        </div>

        {loading ? (
          <div className="empty-state">Loading additional expenses...</div>
        ) : expenses.length === 0 ? (
          <div className="empty-state">
            No additional expenses found. Add an expense above or adjust your filters.
          </div>
        ) : (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Bus / Scope</th>
                  <th>Category</th>
                  <th>Description</th>
                  <th>Payment Details</th>
                  <th className="num">Amount</th>
                  <th>Remarks</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((exp) => (
                  <tr key={exp.id}>
                    <td data-label="Date" className="mobile-card-title">
                      {formatDateDisplay(exp.expense_date)}
                    </td>
                    <td data-label="Bus / Scope">
                      {exp.is_general ? (
                        <span className="badge badge-gray">General Expense</span>
                      ) : (
                        <span className="badge badge-blue">
                          {exp.bus_number} ({exp.route_name})
                        </span>
                      )}
                    </td>
                    <td data-label="Category">{exp.expense_category}</td>
                    <td data-label="Description">{exp.description}</td>
                    <td data-label="Payment Details">{exp.payment_details || "-"}</td>
                    <td data-label="Amount" className="num text-negative">
                      <strong>{formatINR(exp.amount)}</strong>
                    </td>
                    <td data-label="Remarks">{exp.remarks || "-"}</td>
                    <td data-label="Actions">
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleEdit(exp)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => setDeleteTarget(exp)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ManageBusesModal
        isOpen={manageBusesOpen}
        onClose={() => setManageBusesOpen(false)}
        onBusesChanged={async (updatedList, lastSavedBus) => {
          setBuses(updatedList);
          if (lastSavedBus) {
            setForm((prev) => ({ ...prev, bus_id: String(lastSavedBus.id) }));
          }
          await loadExpenses();
          onDataChanged();
        }}
      />

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Additional Expense"
        message={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.description}" (${formatINR(
                deleteTarget.amount
              )})?`
            : ""
        }
        isSubmitting={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
