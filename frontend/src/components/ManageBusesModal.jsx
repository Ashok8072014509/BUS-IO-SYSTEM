import { useEffect, useState } from "react";
import { createBus, deleteBus, extractErrorMessage, getBuses, updateBus } from "../services/api";

export default function ManageBusesModal({ isOpen, onClose, onBusesChanged }) {
  const [buses, setBuses] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busNumber, setBusNumber] = useState("");
  const [routeName, setRouteName] = useState("");
  const [editingBusId, setEditingBusId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const loadBusList = async () => {
    setLoading(true);
    try {
      const list = await getBuses();
      setBuses(list);
      return list;
    } catch (err) {
      setFeedback({ type: "error", message: extractErrorMessage(err, "Failed to load buses.") });
      return [];
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setBusNumber("");
      setRouteName("");
      setEditingBusId(null);
      setFeedback(null);
      loadBusList();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const resetForm = () => {
    setBusNumber("");
    setRouteName("");
    setEditingBusId(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!busNumber.trim() || !routeName.trim()) {
      setFeedback({ type: "error", message: "Both Bus Number and Route are required." });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const saved = editingBusId
        ? await updateBus(editingBusId, {
            bus_number: busNumber.trim(),
            route_name: routeName.trim(),
          })
        : await createBus({
            bus_number: busNumber.trim(),
            route_name: routeName.trim(),
          });

      const updatedList = await loadBusList();
      resetForm();
      setFeedback({
        type: "success",
        message: editingBusId
          ? `Updated ${saved.bus_number} (${saved.route_name}). All linked records and reports reflect this change.`
          : `Added ${saved.bus_number} (${saved.route_name}). You can add another bus or close.`,
      });
      onBusesChanged(updatedList, saved);
    } catch (err) {
      setFeedback({ type: "error", message: extractErrorMessage(err, "Failed to save bus.") });
    } finally {
      setSaving(false);
    }
  };

  const handleEditClick = (bus) => {
    setEditingBusId(bus.id);
    setBusNumber(bus.bus_number);
    setRouteName(bus.route_name);
    setFeedback(null);
  };

  const handleDeleteClick = async (bus) => {
    setDeletingId(bus.id);
    setFeedback(null);
    try {
      await deleteBus(bus.id);
      if (editingBusId === bus.id) {
        resetForm();
      }
      const updatedList = await loadBusList();
      setFeedback({ type: "success", message: `Deleted bus ${bus.bus_number}.` });
      onBusesChanged(updatedList, null);
    } catch (err) {
      setFeedback({ type: "error", message: extractErrorMessage(err, "Failed to delete bus.") });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="manage-buses-title">
      <div className="modal-box modal-box-lg">
        <div className="card-header" style={{ marginBottom: 14 }}>
          <div>
            <h3 id="manage-buses-title" className="modal-title" style={{ marginBottom: 2 }}>
              Manage Buses ({buses.length})
            </h3>
            <p className="page-subtitle" style={{ margin: 0, fontSize: 13 }}>
              Add any number of buses or update a bus number/route across all existing records.
            </p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        {feedback ? (
          <div className={`alert ${feedback.type === "success" ? "alert-success" : "alert-error"}`}>
            <span>{feedback.message}</span>
            <button type="button" className="alert-close" onClick={() => setFeedback(null)}>
              &times;
            </button>
          </div>
        ) : null}

        <form onSubmit={handleSubmit} style={{ marginBottom: 18 }}>
          <div className="form-grid-3">
            <div className="form-field">
              <label className="form-label" htmlFor="manage-bus-number">
                Bus Number <span className="required">*</span>
              </label>
              <input
                id="manage-bus-number"
                type="text"
                className="form-input"
                placeholder="e.g. KA-01-AB-1234"
                value={busNumber}
                onChange={(e) => setBusNumber(e.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="manage-route-name">
                Route <span className="required">*</span>
              </label>
              <input
                id="manage-route-name"
                type="text"
                className="form-input"
                placeholder="e.g. City Center - Airport"
                value={routeName}
                onChange={(e) => setRouteName(e.target.value)}
                required
              />
            </div>

            <div className="form-field" style={{ justifyContent: "flex-end" }}>
              <div className="row-actions">
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? "Saving..." : editingBusId ? "Update Bus" : "Add Bus"}
                </button>
                {editingBusId ? (
                  <button type="button" className="btn btn-secondary" onClick={resetForm} disabled={saving}>
                    Cancel
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </form>

        {loading && buses.length === 0 ? (
          <div className="empty-state">Loading buses...</div>
        ) : buses.length === 0 ? (
          <div className="empty-state">No buses registered yet. Add your first bus above.</div>
        ) : (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Bus Number</th>
                  <th>Route</th>
                  <th className="num">Daily Entries</th>
                  <th className="num">Addl. Expenses</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {buses.map((bus) => {
                  const hasRecords =
                    (bus.daily_records_count || 0) > 0 || (bus.additional_expenses_count || 0) > 0;
                  return (
                    <tr key={bus.id}>
                      <td data-label="Bus Number" className="mobile-card-title">
                        <strong>{bus.bus_number}</strong>
                      </td>
                      <td data-label="Route">{bus.route_name}</td>
                      <td data-label="Daily Entries" className="num">
                        {bus.daily_records_count || 0}
                      </td>
                      <td data-label="Addl. Expenses" className="num">
                        {bus.additional_expenses_count || 0}
                      </td>
                      <td data-label="Actions">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleEditClick(bus)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={deletingId === bus.id || hasRecords}
                            title={
                              hasRecords
                                ? "Delete linked daily entries and additional expenses first"
                                : "Delete unused bus"
                            }
                            onClick={() => handleDeleteClick(bus)}
                          >
                            {deletingId === bus.id ? "Deleting..." : "Delete"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
