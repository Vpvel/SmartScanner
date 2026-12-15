/**
 * Dashboard — entry-only "Materials to Be Scanned" queue for SmartScanner.
 * Process: load live D-drive entry summaries and return alerts, display counts
 * per category and a compact entry-only table (Ref, Category, Material/Entry,
 * Date, Scan Status) with 1-click Scan Now — without showing detailed records.
 */
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Egg,
  FilePenLine,
  FolderOpen,
  PackageCheck,
  Recycle,
  RefreshCw,
  ScanLine,
  Search,
  Truck,
} from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import KpiCard from "../components/common/KpiCard";
import LoadingSpinner from "../components/common/LoadingSpinner";
import Button from "../components/common/Button";
import { DOCUMENT_CATEGORIES, LOCAL_STORAGE_ROOT } from "../constants/documentCategories";
import { search_documents } from "../services/documentService";
import { get_dashboard_data } from "../services/reportService";
import { open_local_folder } from "../services/localStorageService";
import { useAppContext } from "../context/AppContext";
import { logError } from "../utils/common";

/**
 * Build a short 1-line material/entry label without exposing full record details.
 */
const get_entry_summary_label = (document_item) => {
  const wf = document_item.workflow_data;
  if (wf?.materials && Array.isArray(wf.materials)) {
    const mat_names = wf.materials
      .map((item) => {
        const name_text = String(item.material_name || "").trim();
        if (!name_text) return "";
        const qty_text = [item.quantity, item.unit].filter(Boolean).join(" ").trim();
        return qty_text ? `${name_text} (${qty_text})` : name_text;
      })
      .filter(Boolean);
    if (mat_names.length > 0) {
      return mat_names.slice(0, 3).join(", ") + (mat_names.length > 3 ? ` +${mat_names.length - 3}` : "");
    }
  }
  if (document_item.category_key === "egg_purchasing" && wf?.expected_quantity) {
    const egg_label = wf.egg_type || "Eggs";
    return `${egg_label} · ${wf.expected_quantity} ${wf.quantity_unit || "Trays"}`;
  }
  if (document_item.category_key === "vehicle_entry" && wf?.vehicle_number) {
    return [wf.movement_type, wf.vehicle_number, wf.purpose].filter(Boolean).join(" · ");
  }
  return document_item.document_title || document_item.category_name || "Entry";
};

/**
 * Format scan/entry date as compact day-month-year only.
 */
const format_short_date = (iso_date) => {
  if (!iso_date) return "—";
  const date_obj = new Date(iso_date);
  if (Number.isNaN(date_obj.getTime())) return "—";
  return date_obj.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

export default function Dashboard() {
  const { show_toast } = useAppContext();
  const [is_loading, set_is_loading] = useState(true);
  const [entry_list, set_entry_list] = useState([]);
  const [storage_root, set_storage_root] = useState(LOCAL_STORAGE_ROOT);
  const [return_alerts, set_return_alerts] = useState([]);
  const [overdue_count, set_overdue_count] = useState(0);
  const [due_soon_count, set_due_soon_count] = useState(0);

  const [selected_category, set_selected_category] = useState("");
  const [view_mode, set_view_mode] = useState("pending_scan");
  const [search_text, set_search_text] = useState("");

  const load_entries = async () => {
    set_is_loading(true);
    try {
      const [docs_res, report_res] = await Promise.all([
        search_documents({}),
        get_dashboard_data().catch(() => null),
      ]);
      set_entry_list(docs_res.documents || []);
      set_storage_root(docs_res.storage_root || report_res?.storage_root || LOCAL_STORAGE_ROOT);
      set_return_alerts(report_res?.return_alerts || []);
      set_overdue_count(report_res?.overdue_returns_count || 0);
      set_due_soon_count(report_res?.due_soon_returns_count || 0);
    } catch (error_data) {
      logError("Failed to load dashboard entries", { error_message: error_data.message });
      show_toast("Failed to load entries to scan", "error");
    } finally {
      set_is_loading(false);
    }
  };

  useEffect(() => {
    let is_cancelled = false;
    const init = async () => {
      try {
        const [docs_res, report_res] = await Promise.all([
          search_documents({}),
          get_dashboard_data().catch(() => null),
        ]);
        if (is_cancelled) return;
        set_entry_list(docs_res.documents || []);
        set_storage_root(docs_res.storage_root || report_res?.storage_root || LOCAL_STORAGE_ROOT);
        set_return_alerts(report_res?.return_alerts || []);
        set_overdue_count(report_res?.overdue_returns_count || 0);
        set_due_soon_count(report_res?.due_soon_returns_count || 0);
      } catch (error_data) {
        logError("Failed to load dashboard entries", { error_message: error_data.message });
      } finally {
        if (!is_cancelled) set_is_loading(false);
      }
    };
    init();
    return () => {
      is_cancelled = true;
    };
  }, []);

  // Derived pending-scan counts per category
  const { pending_entries, pending_by_category, total_pending } = useMemo(() => {
    const pending = entry_list.filter((item) => (item.page_count || 0) === 0);
    const by_cat = {};
    pending.forEach((item) => {
      const key = item.category_key || "manual_entries";
      by_cat[key] = (by_cat[key] || 0) + 1;
    });
    return {
      pending_entries: pending,
      pending_by_category: by_cat,
      total_pending: pending.length,
    };
  }, [entry_list]);

  // Filter table rows based on toggle, category pill, and search text
  const visible_rows = useMemo(() => {
    const source_list = view_mode === "pending_scan" ? pending_entries : entry_list;
    const query_lower = search_text.trim().toLowerCase();

    return source_list.filter((item) => {
      if (selected_category && item.category_key !== selected_category) {
        return false;
      }
      if (!query_lower) return true;
      const summary = get_entry_summary_label(item).toLowerCase();
      return (
        String(item.reference_number || "").toLowerCase().includes(query_lower) ||
        String(item.category_name || "").toLowerCase().includes(query_lower) ||
        summary.includes(query_lower)
      );
    });
  }, [view_mode, pending_entries, entry_list, selected_category, search_text]);

  if (is_loading) {
    return <LoadingSpinner message_text="Loading entries to be scanned..." />;
  }

  return (
    <div>
      <PageHeader
        title_text="Materials to Be Scanned"
        subtitle_text={`Entry summary only · ${storage_root}`}
        actions_slot={
          <>
            <Button variant="ghost" icon={RefreshCw} onClick={load_entries}>
              Refresh
            </Button>
            <Button
              variant="secondary"
              icon={FolderOpen}
              onClick={() =>
                open_local_folder().catch(() =>
                  show_toast("Scanner bridge offline — cannot open D: folder", "error")
                )
              }
            >
              Open D: Folder
            </Button>
            <Link to="/manual-entry">
              <Button variant="secondary" icon={FilePenLine}>
                New Entry
              </Button>
            </Link>
            <Link to="/new-scan">
              <Button icon={ScanLine}>New Scan</Button>
            </Link>
          </>
        }
      />

      {/* Compact Returnable Gate Pass due / overdue alert strip */}
      {return_alerts.length > 0 ? (
        <section className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle size={16} className="text-orange-600" />
            <span>
              Returnable Pass Alerts: {overdue_count} overdue · {due_soon_count} due soon
            </span>
          </div>
          <Link to="/manual-entry?tab=returnable_gate_pass">
            <Button size="sm" variant="secondary">
              Open Returnable Passes
            </Button>
          </Link>
        </section>
      ) : null}

      {/* 4 compact entry-only KPI counters */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label_text="Total To Be Scanned"
          value_number={total_pending}
          icon={ScanLine}
          hint_text="Entries without a scanned file"
          accent_class="bg-amber-50 text-amber-600"
        />
        <KpiCard
          label_text="Material Inwards"
          value_number={pending_by_category.material_inwards || 0}
          icon={PackageCheck}
          hint_text="Pending DC / Invoice scan"
          accent_class="bg-emerald-50 text-emerald-600"
        />
        <KpiCard
          label_text="Vehicle & Gate Pass"
          value_number={
            (pending_by_category.vehicle_entry || 0) +
            (pending_by_category.returnable_gate_pass || 0)
          }
          icon={Truck}
          hint_text="Pending photo / pass scan"
          accent_class="bg-blue-50 text-blue-600"
        />
        <KpiCard
          label_text="Egg Inward"
          value_number={pending_by_category.egg_purchasing || 0}
          icon={Egg}
          hint_text="Pending slip / bill scan"
          accent_class="bg-purple-50 text-purple-600"
        />
      </div>

      {/* Category filter strip */}
      <section className="mb-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => set_selected_category("")}
          className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
            selected_category === ""
              ? "border-blue-600 bg-blue-600 text-white"
              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          All Categories
          <span
            className={`rounded-full px-1.5 py-0.5 text-[11px] ${
              selected_category === ""
                ? "bg-white/20 text-white"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            {view_mode === "pending_scan" ? total_pending : entry_list.length}
          </span>
        </button>

        {DOCUMENT_CATEGORIES.map((category_item) => {
          const is_active = selected_category === category_item.category_key;
          const cat_count =
            view_mode === "pending_scan"
              ? pending_by_category[category_item.category_key] || 0
              : entry_list.filter((item) => item.category_key === category_item.category_key).length;

          return (
            <button
              key={category_item.category_key}
              type="button"
              onClick={() => set_selected_category(category_item.category_key)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                is_active
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {category_item.category_name}
              <span
                className={`rounded-full px-1.5 py-0.5 text-[11px] ${
                  is_active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                {cat_count}
              </span>
            </button>
          );
        })}
      </section>

      {/* Entry-data-only table (no detailed records, JSON, OCR text, or audit logs) */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => set_view_mode("pending_scan")}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                view_mode === "pending_scan"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              To Be Scanned ({total_pending})
            </button>
            <button
              type="button"
              onClick={() => set_view_mode("all")}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                view_mode === "all"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              All Entries ({entry_list.length})
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              placeholder="Filter ref or material..."
              value={search_text}
              onChange={(event) => set_search_text(event.target.value)}
              className="w-full rounded-xl border border-slate-300 py-1.5 pl-9 pr-3 text-sm outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3 font-medium">Ref No.</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Material / Entry</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Scan Status</th>
                <th className="px-5 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {visible_rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-sm text-slate-500">
                    {view_mode === "pending_scan"
                      ? "All entries have been scanned — nothing pending right now."
                      : "No entries found for the selected filter."}
                  </td>
                </tr>
              ) : (
                visible_rows.map((item) => {
                  const is_scanned = (item.page_count || 0) > 0;
                  const summary_label = get_entry_summary_label(item);
                  const scan_params = new URLSearchParams({
                    doc_id: item.document_id,
                    category: item.category_key || "material_inwards",
                    ref: item.reference_number || "",
                    title: item.document_title || "",
                  }).toString();

                  return (
                    <tr
                      key={item.document_id}
                      className="border-t border-slate-100 hover:bg-slate-50/70"
                    >
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-800">
                        {item.reference_number}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {item.category_name}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 text-sm text-slate-800">
                        {summary_label}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                        {format_short_date(item.scan_date)}
                      </td>
                      <td className="px-4 py-3">
                        {is_scanned ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                            <CheckCircle2 size={12} /> Scanned
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-inset ring-amber-200">
                            <ScanLine size={12} /> To Be Scanned
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <Link to={`/new-scan?${scan_params}`}>
                          <Button
                            size="sm"
                            variant={is_scanned ? "ghost" : "primary"}
                            icon={ScanLine}
                          >
                            {is_scanned ? "Rescan" : "Scan Now"}
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <span>Showing entry data only — no detailed records on Dashboard.</span>
        <div className="flex gap-4">
          <Link to="/manual-entry?tab=returnable_gate_pass" className="inline-flex items-center gap-1 hover:text-slate-600">
            <Recycle size={12} /> Returnable Passes
          </Link>
          <Link to="/document-library" className="hover:text-slate-600">
            Full records in Document Library →
          </Link>
          <Link to="/reports" className="hover:text-slate-600">
            Charts in Reports →
          </Link>
        </div>
      </div>
    </div>
  );
}
