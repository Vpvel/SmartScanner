/**
 * Header — top bar with menu toggle, context title, and user role chip.
 * Process: expose mobile sidebar control and show current operator context.
 */
import { Bell, Menu, Search, UserRound } from "lucide-react";

export default function Header({ on_menu_click, page_title = "Dashboard" }) {
  return (
    <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={on_menu_click}
          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
          aria-label="Open navigation"
        >
          <Menu size={20} />
        </button>
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">Workspace</p>
          <p className="text-sm font-semibold text-slate-800">{page_title}</p>
        </div>
      </div>

      <div className="hidden max-w-md flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 md:flex">
        <Search size={16} className="text-slate-400" />
        <input
          type="search"
          placeholder="Search documents, references..."
          className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400"
          readOnly
          title="Use Document Library for full search"
        />
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100"
          aria-label="Notifications"
        >
          <Bell size={18} />
          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-blue-600" />
        </button>
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-navy bg-[var(--color_navy)] text-white">
            <UserRound size={16} />
          </div>
          <div className="hidden sm:block">
            <p className="text-xs font-semibold text-slate-800">Ops Reviewer</p>
            <p className="text-[11px] text-slate-500">Role: Validator</p>
          </div>
        </div>
      </div>
    </header>
  );
}
