import { MONTHS, getYearOptions } from "../utils/formatters";

export default function MonthYearNavigator({
  month,
  year,
  onChange,
  idPrefix = "period",
  showCurrentButton = true,
}) {
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const isCurrentPeriod = month === currentMonth && year === currentYear;

  const handlePrevMonth = () => {
    if (month === 1) {
      onChange(12, year - 1);
    } else {
      onChange(month - 1, year);
    }
  };

  const handleNextMonth = () => {
    if (month === 12) {
      onChange(1, year + 1);
    } else {
      onChange(month + 1, year);
    }
  };

  const handleCurrentMonth = () => {
    onChange(currentMonth, currentYear);
  };

  return (
    <div className="filter-bar" style={{ alignItems: "flex-end" }}>
      <button
        type="button"
        className="btn btn-secondary"
        onClick={handlePrevMonth}
        title="Previous Month"
        aria-label="Previous Month"
      >
        &lsaquo; Prev
      </button>

      <div className="filter-group">
        <label htmlFor={`${idPrefix}-month`}>Month</label>
        <select
          id={`${idPrefix}-month`}
          className="form-select"
          value={month}
          onChange={(e) => onChange(Number(e.target.value), year)}
        >
          {MONTHS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
      </div>

      <div className="filter-group">
        <label htmlFor={`${idPrefix}-year`}>Year</label>
        <select
          id={`${idPrefix}-year`}
          className="form-select"
          value={year}
          onChange={(e) => onChange(month, Number(e.target.value))}
        >
          {getYearOptions(year).map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>

      <button
        type="button"
        className="btn btn-secondary"
        onClick={handleNextMonth}
        title="Next Month"
        aria-label="Next Month"
      >
        Next &rsaquo;
      </button>

      {showCurrentButton && !isCurrentPeriod ? (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={handleCurrentMonth}
          title="Jump to current calendar month"
        >
          Current Month
        </button>
      ) : null}
    </div>
  );
}
