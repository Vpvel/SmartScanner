/**
 * KpiCard — dashboard metric summary card (supports optional click filter).
 * Process: render icon, label, value, and optional trend hint.
 */
import { format_number } from "../../utils/common";

export default function KpiCard({
  label_text,
  value_number,
  icon: IconComponent,
  accent_class = "bg-blue-50 text-blue-600",
  hint_text = "",
  on_click = null,
  is_active = false,
}) {
  const interactive_class = on_click
    ? `cursor-pointer text-left w-full ${
        is_active
          ? "border-blue-500 ring-2 ring-blue-200 shadow-md"
          : "border-slate-200 hover:border-blue-300 hover:shadow-md"
      }`
    : "border-slate-200 hover:shadow-md";

  const content = (
    <div className="flex items-start justify-between gap-3">
      <div>
        <p className="text-sm font-medium text-slate-500">{label_text}</p>
        <p className="mt-2 text-3xl font-semibold tracking-tight text-slate-900">
          {/* Keep one decimal for rates; otherwise use grouped integers */}
          {Number.isInteger(value_number)
            ? format_number(value_number)
            : Number(value_number).toLocaleString("en-IN", { maximumFractionDigits: 1 })}
        </p>
        {hint_text ? <p className="mt-2 text-xs text-slate-400">{hint_text}</p> : null}
      </div>
      <div className={`rounded-xl p-3 ${accent_class}`}>
        <IconComponent size={22} />
      </div>
    </div>
  );

  if (typeof on_click === "function") {
    return (
      <button
        type="button"
        onClick={on_click}
        className={`rounded-2xl border bg-white p-5 shadow-sm transition ${interactive_class}`}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={`rounded-2xl border bg-white p-5 shadow-sm transition ${interactive_class}`}>
      {content}
    </div>
  );
}
