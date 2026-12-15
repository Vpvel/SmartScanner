/**
 * ConfidenceBar — visual OCR confidence indicator.
 * Process: color the bar by threshold and show percentage text.
 */
export default function ConfidenceBar({ confidence_percent = 0, show_label = true }) {
  // Choose color based on confidence thresholds
  const bar_color =
    confidence_percent >= 90
      ? "bg-emerald-500"
      : confidence_percent >= 75
        ? "bg-amber-500"
        : "bg-rose-500";

  return (
    <div className="w-full">
      {show_label ? (
        <div className="mb-1 flex items-center justify-between text-xs text-slate-500">
          <span>Confidence</span>
          <span className="font-medium text-slate-700">{Number(confidence_percent).toFixed(1)}%</span>
        </div>
      ) : null}
      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full transition-all ${bar_color}`}
          style={{ width: `${Math.min(100, Math.max(0, confidence_percent))}%` }}
        />
      </div>
    </div>
  );
}
