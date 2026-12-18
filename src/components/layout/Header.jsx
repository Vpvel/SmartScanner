/**
 * Header — top bar with menu toggle, context title, and user role chip.
 * Process: expose mobile sidebar control and show current operator context.
 */
import { Bell, LogOut, Menu, Search, UserRound } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAppContext } from "../../context/AppContext";

export default function Header({ on_menu_click, page_title = "Dashboard" }) {
  const { current_user, logout, show_toast } = useAppContext();
  const navigate_to = useNavigate();

  const handle_logout = () => {
    logout();
    show_toast("Signed out", "info");
    navigate_to("/login", { replace: true });
  };
  return (
    <header className="sticky top-0 z-20 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 py-2.5 backdrop-blur sm:gap-4 sm:px-6 sm:py-3">
      <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
        <button
          type="button"
          onClick={on_menu_click}
          className="shrink-0 rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
          aria-label="Open navigation"
        >
          <Menu size={20} />
        </button>
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Workspace</p>
          <p className="truncate text-sm font-semibold text-slate-800">{page_title}</p>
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
            <p className="text-xs font-semibold text-slate-800">
              {current_user?.display_name || "Administrator"}
            </p>
            <p className="text-[11px] capitalize text-slate-500">
              Role:{" "}
              {current_user?.role === "gate_security"
                ? "Gate Security"
                : current_user?.role || "admin"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handle_logout}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-rose-50 hover:text-rose-700"
          title="Sign out"
        >
          <LogOut size={15} />
          <span className="hidden sm:inline">Logout</span>
        </button>
      </div>
    </header>
  );
}
