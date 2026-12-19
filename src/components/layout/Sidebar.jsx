/**
 * Sidebar — dark navy navigation for SmartScanner.
 * Process: render brand header and route links with active-state highlighting.
 */
import { NavLink } from "react-router-dom";
import {
  Camera,
  LayoutDashboard,
  ScanLine,
  Layers,
  FileSearch,
  Library,
  FilePenLine,
  LayoutList,
  ClipboardCheck,
  BarChart3,
  Settings,
  Scan,
} from "lucide-react";
import { useAppContext } from "../../context/AppContext";

// Navigation items mapped to routes and icons
const navigation_items = [
  { path_url: "/", label_text: "Dashboard", icon: LayoutDashboard },
  { path_url: "/new-scan", label_text: "New Scan", icon: ScanLine },
  { path_url: "/ocr-camera-capture", label_text: "OCR Camera Capture", icon: Camera, is_hidden: true },
  { path_url: "/batch-scanning", label_text: "Batch Scanning", icon: Layers, is_hidden: true },
  { path_url: "/ocr-processing", label_text: "OCR Processing", icon: FileSearch, is_hidden: true },
  { path_url: "/document-library", label_text: "Document Library", icon: Library, is_hidden: true },
  { path_url: "/manual-entry", label_text: "Manual Entry", icon: FilePenLine, is_hidden: true },
  { path_url: "/sap-format", label_text: "Entry Screen", icon: LayoutList },
  { path_url: "/validation-queue", label_text: "Validation Queue", icon: ClipboardCheck, is_hidden: true },
  { path_url: "/reports", label_text: "Reports & Analytics", icon: BarChart3, hide_for_gate: true },
  { path_url: "/settings", label_text: "Settings", icon: Settings, hide_for_gate: true },
];

export default function Sidebar({ is_open, on_close }) {
  const { is_gate_security } = useAppContext();
  const visible_nav_items = navigation_items.filter(
    (item) => !item.is_hidden && (!is_gate_security || !item.hide_for_gate)
  );
  return (
    <>
      {/* Mobile backdrop */}
      {is_open ? (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          aria-label="Close sidebar"
          onClick={on_close}
        />
      ) : null}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[260px] flex-col bg-[var(--color_navy)] text-white transition-transform duration-200 lg:translate-x-0 ${
          is_open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        {/* Brand block */}
        <div className="border-b border-white/10 px-5 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600">
              <Scan size={20} />
            </div>
            <div>
              <p className="text-lg font-semibold tracking-tight">SmartScanner</p>
              <p className="text-[11px] leading-tight text-slate-300">
                Intelligent Document Scanning
              </p>
            </div>
          </div>
        </div>

        {/* Navigation links */}
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {visible_nav_items.map((nav_item) => {
            const IconComponent = nav_item.icon;
            return (
              <NavLink
                key={nav_item.path_url}
                to={nav_item.path_url}
                end={nav_item.path_url === "/"}
                onClick={on_close}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                    isActive
                      ? "bg-blue-600 text-white shadow-sm"
                      : "text-slate-300 hover:bg-white/10 hover:text-white"
                  }`
                }
              >
                <IconComponent size={18} />
                <span>{nav_item.label_text}</span>
              </NavLink>
            );
          })}
        </nav>

        {/* Footer status */}
        <div className="border-t border-white/10 px-5 py-4 text-xs text-slate-400">
          <p>Canon CanoScan LiDE 300</p>
          <p className="mt-1 text-emerald-400">Local WIA bridge · :3920</p>
          <p className="mt-1 truncate text-[11px] text-slate-400" title="D:\SKM OCR Smart Scanner">
            D:\SKM OCR Smart Scanner
          </p>
        </div>
      </aside>
    </>
  );
}
