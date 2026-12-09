export default function AlertBanner({ alert, onClose }) {
  if (!alert || !alert.message) return null;

  const isSuccess = alert.type === "success";
  return (
    <div className={`alert ${isSuccess ? "alert-success" : "alert-error"}`} role="alert">
      <span>{alert.message}</span>
      {onClose ? (
        <button type="button" className="alert-close" onClick={onClose} aria-label="Dismiss message">
          &times;
        </button>
      ) : null}
    </div>
  );
}
