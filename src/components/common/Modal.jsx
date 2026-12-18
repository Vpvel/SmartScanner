/**
 * Modal — centered dialog overlay for forms and confirmations.
 * Process: render backdrop, title, body slot, and footer actions when open.
 */
import { X } from "lucide-react";

export default function Modal({
  is_open,
  title_text,
  children,
  on_close,
  footer_slot = null,
  width_class = "max-w-xl",
}) {
  // Hide completely when closed to avoid focus traps
  if (!is_open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <button
        type="button"
        className="absolute inset-0 bg-slate-900/40"
        aria-label="Close dialog backdrop"
        onClick={on_close}
      />
      <div className={`relative z-10 w-full ${width_class} rounded-2xl bg-white shadow-xl`}>
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 sm:px-5 sm:py-4">
          <h3 className="text-base font-semibold text-slate-900 sm:text-lg">{title_text}</h3>
          <button
            type="button"
            onClick={on_close}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <div className="max-h-[80vh] overflow-y-auto px-4 py-3 sm:max-h-[70vh] sm:px-5 sm:py-4">{children}</div>
        {footer_slot ? (
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-4 py-3 sm:px-5 sm:py-4">{footer_slot}</div>
        ) : null}
      </div>
    </div>
  );
}
