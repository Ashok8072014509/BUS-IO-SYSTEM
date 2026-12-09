const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatINR(value) {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) {
    return inrFormatter.format(0);
  }
  return inrFormatter.format(num);
}

export function formatDateDisplay(isoDate) {
  if (!isoDate) return "-";
  const parts = String(isoDate).split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export function getTodayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export const MONTHS = [
  { value: 1, label: "January" },
  { value: 2, label: "February" },
  { value: 3, label: "March" },
  { value: 4, label: "April" },
  { value: 5, label: "May" },
  { value: 6, label: "June" },
  { value: 7, label: "July" },
  { value: 8, label: "August" },
  { value: 9, label: "September" },
  { value: 10, label: "October" },
  { value: 11, label: "November" },
  { value: 12, label: "December" },
];

export function getYearOptions(activeYear = new Date().getFullYear()) {
  const currentYear = new Date().getFullYear();
  const minYear = Math.min(currentYear - 5, activeYear - 2);
  const maxYear = Math.max(currentYear + 5, activeYear + 2);
  const years = [];
  for (let y = minYear; y <= maxYear; y += 1) {
    years.push(y);
  }
  return years;
}
