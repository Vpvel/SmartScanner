/**
 * LoadingSpinner — centered loading indicator for async pages.
 * Process: animate a ring and optionally show a status message.
 */
export default function LoadingSpinner({ message_text = "Loading..." }) {
  return (
    <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 text-slate-500">
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
      <p className="text-sm">{message_text}</p>
    </div>
  );
}
