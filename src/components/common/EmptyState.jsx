/**
 * EmptyState — friendly placeholder when lists have no results.
 * Process: show icon, message, and optional call-to-action.
 */
export default function EmptyState({
  icon: IconComponent,
  title_text,
  message_text,
  action_slot = null,
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
      {IconComponent ? (
        <div className="mb-4 rounded-full bg-slate-100 p-4 text-slate-500">
          <IconComponent size={28} />
        </div>
      ) : null}
      <h3 className="text-lg font-semibold text-slate-800">{title_text}</h3>
      <p className="mt-2 max-w-md text-sm text-slate-500">{message_text}</p>
      {action_slot ? <div className="mt-5">{action_slot}</div> : null}
    </div>
  );
}
