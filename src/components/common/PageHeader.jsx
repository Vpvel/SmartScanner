/**
 * PageHeader — consistent title row for each route.
 * Process: show page title, subtitle, and optional action slot.
 */
export default function PageHeader({ title_text, subtitle_text, actions_slot = null }) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">{title_text}</h1>
        {subtitle_text ? <p className="mt-1 text-xs text-slate-500 sm:text-sm">{subtitle_text}</p> : null}
      </div>
      {actions_slot ? <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">{actions_slot}</div> : null}
    </div>
  );
}
