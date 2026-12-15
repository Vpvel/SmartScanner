/**
 * PageHeader — consistent title row for each route.
 * Process: show page title, subtitle, and optional action slot.
 */
export default function PageHeader({ title_text, subtitle_text, actions_slot = null }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title_text}</h1>
        {subtitle_text ? <p className="mt-1 text-sm text-slate-500">{subtitle_text}</p> : null}
      </div>
      {actions_slot ? <div className="flex flex-wrap items-center gap-2">{actions_slot}</div> : null}
    </div>
  );
}
