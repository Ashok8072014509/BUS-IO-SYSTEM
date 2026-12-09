import { formatINR } from "../utils/formatters";

export default function SummaryCard({ label, amount, tone = "neutral", caption }) {
  const toneClass =
    tone === "positive"
      ? "tone-positive"
      : tone === "negative"
        ? "tone-negative"
        : "";

  const valueClass =
    tone === "positive"
      ? "text-positive"
      : tone === "negative"
        ? "text-negative"
        : "text-primary";

  return (
    <div className={`summary-card ${toneClass}`}>
      <div className="summary-label">{label}</div>
      <div className={`summary-value ${valueClass}`}>{formatINR(amount)}</div>
      {caption ? <div className="summary-caption">{caption}</div> : null}
    </div>
  );
}
