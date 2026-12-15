/**
 * KpiCard — dashboard metric summary card.
 * Process: render icon, label, value, and optional trend hint.
 */
import { format_number } from "../../utils/common";

export default function KpiCard({
  label_text,
  value_number,
  icon: IconComponent,
  accent_class = "bg-blue-50 text-blue-600",
  hint_text = "",
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md">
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
    </div>
  );
}
