/**
 * Dashboard — entry-only "Materials to Be Scanned" queue for SmartScanner.
 * Process: load live D-drive entry summaries and return alerts, display counts
 * per category and a compact entry-only table (Ref, Category, Material/Entry,
 * Date, Scan Status) with 1-click Scan Now — without showing detailed records.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Egg,
  Eye,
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
import FcmRecordDetailsModal from "../components/dashboard/FcmRecordDetailsModal";
import { DOCUMENT_CATEGORIES, LOCAL_STORAGE_ROOT } from "../constants/documentCategories";
import { get_document_by_id, search_documents } from "../services/documentService";
import { get_dashboard_data } from "../services/reportService";
import { open_local_folder } from "../services/localStorageService";
import {
  compute_dashboard_metrics,
  get_firestore_dashboard_summary,
  get_firestore_document_by_id,
  is_firebase_sync_enabled,
  list_fcm_outbox_events,
  list_firestore_documents,
  subscribe_firestore_documents,
  sync_all_documents_to_firestore,
  sync_dashboard_summary_to_firestore,
} from "../services/firebaseCloudService";
import { useAppContext } from "../context/AppContext";
import { logError } from "../utils/common";

/**
 * Merge local D-drive/mock records with Cloud Firestore records by document_id,
 * preferring whichever copy was updated most recently.
 */
const merge_local_and_cloud_docs = (local_docs = [], cloud_docs = []) => {
  const by_id = new Map();
  [...cloud_docs, ...local_docs].forEach((doc_item) => {
    if (!doc_item?.document_id) return;
    const prev = by_id.get(doc_item.document_id);
    if (!prev) {
      by_id.set(doc_item.document_id, doc_item);
      return;
    }
    const prev_time = new Date(prev.updated_at || prev.scan_date || 0).getTime();
    const next_time = new Date(doc_item.updated_at || doc_item.scan_date || 0).getTime();
    if (next_time >= prev_time) {
      by_id.set(doc_item.document_id, {
        ...prev,
        ...doc_item,
        page_count: Math.max(Number(prev.page_count || 0), Number(doc_item.page_count || 0)),
      });
    }
  });
  return Array.from(by_id.values()).sort((a, b) => {
    const t_a = new Date(a.scan_date || a.updated_at || 0).getTime();
    const t_b = new Date(b.scan_date || b.updated_at || 0).getTime();
    return t_b - t_a;
  });
};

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
  const { show_toast, is_gate_security } = useAppContext();
  const [is_loading, set_is_loading] = useState(true);
  const [entry_list, set_entry_list] = useState([]);
  const [storage_root, set_storage_root] = useState(LOCAL_STORAGE_ROOT);
  const [return_alerts, set_return_alerts] = useState([]);
  const [overdue_count, set_overdue_count] = useState(0);
  const [due_soon_count, set_due_soon_count] = useState(0);

  const [selected_category, set_selected_category] = useState("");
  const [view_mode, set_view_mode] = useState("pending_scan");
  const [search_text, set_search_text] = useState("");
  const [is_cloud_syncing, set_is_cloud_syncing] = useState(false);
  const [cloud_summary, set_cloud_summary] = useState(null);
  const [fcm_outbox_events, set_fcm_outbox_events] = useState([]);

  const [details_open, set_details_open] = useState(false);
  const [details_loading, set_details_loading] = useState(false);
  const [selected_record, set_selected_record] = useState(null);
  const [selected_fcm_event, set_selected_fcm_event] = useState(null);
  const table_section_ref = useRef(null);
  const firebase_enabled = is_firebase_sync_enabled();

  const apply_loaded_entries = (merged_docs, report_res = null) => {
    set_entry_list(merged_docs);
    const live_metrics = compute_dashboard_metrics(merged_docs);
    set_overdue_count(report_res?.overdue_returns_count ?? live_metrics.overdue_returns_count);
    set_due_soon_count(report_res?.due_soon_returns_count ?? live_metrics.due_soon_returns_count);
    if (report_res?.return_alerts) {
      set_return_alerts(report_res.return_alerts);
    }
    return live_metrics;
  };

  const load_entries = async () => {
    set_is_loading(true);
    try {
      const [docs_res, report_res, cloud_docs, remote_summary, outbox_list] = await Promise.all([
        search_documents({}),
        get_dashboard_data().catch(() => null),
        firebase_enabled ? list_firestore_documents(500).catch(() => []) : Promise.resolve([]),
        firebase_enabled ? get_firestore_dashboard_summary().catch(() => null) : Promise.resolve(null),
        firebase_enabled ? list_fcm_outbox_events(50).catch(() => []) : Promise.resolve([]),
      ]);
      const merged_docs = merge_local_and_cloud_docs(docs_res.documents || [], cloud_docs);
      apply_loaded_entries(merged_docs, report_res);
      set_storage_root(docs_res.storage_root || report_res?.storage_root || LOCAL_STORAGE_ROOT);
      set_fcm_outbox_events(outbox_list);
      if (remote_summary) {
        set_cloud_summary(remote_summary);
      }

      if (firebase_enabled && merged_docs.length > 0) {
        sync_dashboard_summary_to_firestore(merged_docs)
          .then((saved_summary) => {
            if (saved_summary) set_cloud_summary(saved_summary);
          })
          .catch(() => {});
      }
    } catch (error_data) {
      logError("Failed to load dashboard entries", { error_message: error_data.message });
      show_toast("Failed to load entries to scan", "error");
    } finally {
      set_is_loading(false);
    }
  };

  /**
   * Fetch fresh records from Cloud Firestore and filter the Dashboard table to the
   * clicked FCM count slice ("all" | "manual" | "pending_scan").
   */
  const handle_select_fcm_slice = async (next_mode, next_category = "") => {
    set_view_mode(next_mode);
    set_selected_category(next_category);
    if (firebase_enabled) {
      set_is_cloud_syncing(true);
      try {
        const [cloud_docs, outbox_list] = await Promise.all([
          list_firestore_documents(500).catch(() => []),
          list_fcm_outbox_events(50).catch(() => []),
        ]);
        if (cloud_docs.length > 0) {
          const merged_docs = merge_local_and_cloud_docs(entry_list, cloud_docs);
          apply_loaded_entries(merged_docs);
        }
        set_fcm_outbox_events(outbox_list);
      } finally {
        set_is_cloud_syncing(false);
      }
    }
    table_section_ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  /**
   * Open the FCM Record Details Modal and fetch full saved record data from Cloud Firestore
   * (merging with local hydrated pages if available).
   */
  const handle_open_record_details = async (item_row) => {
    if (!item_row?.document_id) return;
    set_details_open(true);
    set_details_loading(true);
    set_selected_record(item_row);

    const matched_outbox = fcm_outbox_events.find(
      (ev) => ev.document_id === item_row.document_id
    );
    set_selected_fcm_event(matched_outbox || null);

    try {
      const [cloud_doc, local_doc, outbox_list] = await Promise.all([
        firebase_enabled
          ? get_firestore_document_by_id(item_row.document_id).catch(() => null)
          : Promise.resolve(null),
        get_document_by_id(item_row.document_id).catch(() => null),
        firebase_enabled && !matched_outbox
          ? list_fcm_outbox_events(50).catch(() => [])
          : Promise.resolve([]),
      ]);

      if (outbox_list.length > 0) {
        set_fcm_outbox_events(outbox_list);
        const found_ev = outbox_list.find((ev) => ev.document_id === item_row.document_id);
        if (found_ev) set_selected_fcm_event(found_ev);
      }

      const resolved = cloud_doc
        ? {
            ...(local_doc || {}),
            ...cloud_doc,
            pages:
              Array.isArray(local_doc?.pages) && local_doc.pages.length > 0
                ? local_doc.pages
                : cloud_doc.pages || [],
            _fetched_from: "firestore",
          }
        : local_doc || item_row;

      set_selected_record(resolved);
    } catch (error_data) {
      logError("Failed to fetch FCM record details", { error_message: error_data?.message });
      show_toast("Showing cached entry (unable to reach Firestore)", "info");
    } finally {
      set_details_loading(false);
    }
  };

  const handle_sync_dashboard_to_firebase = async () => {
    if (!firebase_enabled) {
      show_toast("Enable Firebase sync in Settings first", "info");
      return;
    }
    set_is_cloud_syncing(true);
    try {
      const res = await sync_all_documents_to_firestore(entry_list);
      if (res.dashboard_summary) {
        set_cloud_summary(res.dashboard_summary);
      }
      show_toast(
        `Saved ${res.synced_count} entries & Dashboard counts to Firebase`,
        res.failed_count > 0 ? "info" : "success"
      );
    } catch (error_data) {
      show_toast(error_data?.message || "Firebase sync failed", "error");
    } finally {
      set_is_cloud_syncing(false);
    }
  };

  useEffect(() => {
    let is_cancelled = false;
    let local_docs_cache = [];

    const init = async () => {
      try {
        const [docs_res, report_res, cloud_docs, remote_summary, outbox_list] = await Promise.all([
          search_documents({}),
          get_dashboard_data().catch(() => null),
          firebase_enabled ? list_firestore_documents(500).catch(() => []) : Promise.resolve([]),
          firebase_enabled ? get_firestore_dashboard_summary().catch(() => null) : Promise.resolve(null),
          firebase_enabled ? list_fcm_outbox_events(50).catch(() => []) : Promise.resolve([]),
        ]);
        if (is_cancelled) return;
        local_docs_cache = docs_res.documents || [];
        const merged_docs = merge_local_and_cloud_docs(local_docs_cache, cloud_docs);
        apply_loaded_entries(merged_docs, report_res);
        set_storage_root(docs_res.storage_root || report_res?.storage_root || LOCAL_STORAGE_ROOT);
        set_fcm_outbox_events(outbox_list);
        if (remote_summary) {
          set_cloud_summary(remote_summary);
        }

        if (firebase_enabled && merged_docs.length > 0) {
          sync_dashboard_summary_to_firestore(merged_docs)
            .then((saved_summary) => {
              if (!is_cancelled && saved_summary) set_cloud_summary(saved_summary);
            })
            .catch(() => {});
        }
      } catch (error_data) {
        logError("Failed to load dashboard entries", { error_message: error_data.message });
      } finally {
        if (!is_cancelled) set_is_loading(false);
      }
    };
    init();

    const unsubscribe_docs = firebase_enabled
      ? subscribe_firestore_documents((cloud_docs) => {
          if (is_cancelled) return;
          const merged_docs = merge_local_and_cloud_docs(local_docs_cache, cloud_docs);
          const metrics = apply_loaded_entries(merged_docs);
          set_cloud_summary(metrics);
        })
      : () => {};

    return () => {
      is_cancelled = true;
      unsubscribe_docs();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Derived pending-scan & manual counts per category
  const { pending_entries, manual_entries, pending_by_category, total_pending, total_manual } =
    useMemo(() => {
      const pending = entry_list.filter((item) => (item.page_count || 0) === 0);
      const manual = entry_list.filter((item) => item.entry_source === "manual");
      const by_cat = {};
      pending.forEach((item) => {
        const key = item.category_key || "manual_entries";
        by_cat[key] = (by_cat[key] || 0) + 1;
      });
      return {
        pending_entries: pending,
        manual_entries: manual,
        pending_by_category: by_cat,
        total_pending: pending.length,
        total_manual: manual.length,
      };
    }, [entry_list]);

  const active_mode_list = useMemo(() => {
    if (view_mode === "pending_scan") return pending_entries;
    if (view_mode === "manual") return manual_entries;
    return entry_list;
  }, [view_mode, pending_entries, manual_entries, entry_list]);

  // Filter table rows based on toggle, category pill, and search text
  const visible_rows = useMemo(() => {
    const query_lower = search_text.trim().toLowerCase();

    return active_mode_list.filter((item) => {
      if (selected_category === "vehicle_and_pass") {
        if (
          item.category_key !== "vehicle_entry" &&
          item.category_key !== "returnable_gate_pass"
        ) {
          return false;
        }
      } else if (selected_category && item.category_key !== selected_category) {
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
  }, [active_mode_list, selected_category, search_text]);

  if (is_loading) {
    return <LoadingSpinner message_text="Loading entries to be scanned..." />;
  }

  return (
    <div>
      <PageHeader
        title_text="Materials to Be Scanned"
        subtitle_text={`Entry summary only · ${storage_root}`}
        actions_slot={
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <Button
              variant="ghost"
              icon={RefreshCw}
              class_name="w-full sm:w-auto"
              onClick={load_entries}
            >
              Refresh
            </Button>
            {firebase_enabled ? (
              <Button
                variant="secondary"
                icon={Cloud}
                is_loading={is_cloud_syncing}
                class_name="w-full sm:w-auto"
                onClick={handle_sync_dashboard_to_firebase}
              >
                Sync Firebase
              </Button>
            ) : null}
            <Button
              variant="secondary"
              icon={FolderOpen}
              class_name="w-full sm:w-auto"
              onClick={() =>
                open_local_folder().catch(() =>
                  show_toast("Scanner bridge offline — cannot open D: folder", "error")
                )
              }
            >
              Open D: Folder
            </Button>
            <Link to="/manual-entry" className="w-full sm:w-auto">
              <Button variant="secondary" icon={FilePenLine} class_name="w-full sm:w-auto">
                New Entry
              </Button>
            </Link>
            <Link to="/new-scan" className="col-span-2 w-full sm:col-span-1 sm:w-auto">
              <Button icon={ScanLine} class_name="w-full sm:w-auto">
                New Scan
              </Button>
            </Link>
          </div>
        }
      />

      {firebase_enabled ? (
        <section className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-2.5 text-xs text-indigo-900">
          <div className="flex flex-wrap items-center gap-2">
            <Cloud size={15} className="shrink-0 text-indigo-600" />
            <strong className="mr-1">Firebase Live Sync:</strong>
            <button
              type="button"
              onClick={() => handle_select_fcm_slice("all", "")}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                view_mode === "all" && !selected_category
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-white text-indigo-800 ring-1 ring-indigo-200 hover:bg-indigo-100"
              }`}
              title="Click to fetch and show all FCM/Firestore records"
            >
              Total: {cloud_summary?.total_entries ?? entry_list.length}
            </button>
            <button
              type="button"
              onClick={() => handle_select_fcm_slice("manual", "")}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                view_mode === "manual" && !selected_category
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-white text-indigo-800 ring-1 ring-indigo-200 hover:bg-indigo-100"
              }`}
              title="Click to fetch and show all Manual Entries saved in FCM"
            >
              Manual: {cloud_summary?.total_manual_entries ?? total_manual}
            </button>
            <button
              type="button"
              onClick={() => handle_select_fcm_slice("pending_scan", "")}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                view_mode === "pending_scan" && !selected_category
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-white text-indigo-800 ring-1 ring-indigo-200 hover:bg-indigo-100"
              }`}
              title="Click to show entries pending scan"
            >
              To Scan: {cloud_summary?.total_to_be_scanned ?? total_pending}
            </button>
            <span className="text-[11px] text-indigo-700/80">
              (Click any count or row to view FCM details)
            </span>
          </div>
          {!is_gate_security ? (
            <Link to="/settings" className="font-semibold text-indigo-700 hover:underline">
              Firestore & FCM Settings →
            </Link>
          ) : null}
        </section>
      ) : null}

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

      {/* 4 compact clickable KPI counters */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label_text="Total To Be Scanned"
          value_number={total_pending}
          icon={ScanLine}
          hint_text="Click to filter pending scans"
          accent_class="bg-amber-50 text-amber-600"
          is_active={view_mode === "pending_scan" && selected_category === ""}
          on_click={() => handle_select_fcm_slice("pending_scan", "")}
        />
        <KpiCard
          label_text="Material Inwards"
          value_number={pending_by_category.material_inwards || 0}
          icon={PackageCheck}
          hint_text="Pending DC / Invoice scan"
          accent_class="bg-emerald-50 text-emerald-600"
          is_active={selected_category === "material_inwards"}
          on_click={() => handle_select_fcm_slice("pending_scan", "material_inwards")}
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
          is_active={selected_category === "vehicle_and_pass"}
          on_click={() => handle_select_fcm_slice("pending_scan", "vehicle_and_pass")}
        />
        <KpiCard
          label_text="Egg Inward"
          value_number={pending_by_category.egg_purchasing || 0}
          icon={Egg}
          hint_text="Pending slip / bill scan"
          accent_class="bg-purple-50 text-purple-600"
          is_active={selected_category === "egg_purchasing"}
          on_click={() => handle_select_fcm_slice("pending_scan", "egg_purchasing")}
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
            {active_mode_list.length}
          </span>
        </button>

        {DOCUMENT_CATEGORIES.map((category_item) => {
          const is_active = selected_category === category_item.category_key;
          const cat_count = active_mode_list.filter(
            (item) => item.category_key === category_item.category_key
          ).length;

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

      {/* Interactive entries table with FCM Details modal */}
      <section
        ref={table_section_ref}
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => handle_select_fcm_slice("pending_scan", selected_category)}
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
              onClick={() => handle_select_fcm_slice("manual", selected_category)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                view_mode === "manual"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Manual Entries ({total_manual})
            </button>
            <button
              type="button"
              onClick={() => handle_select_fcm_slice("all", selected_category)}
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
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-blue-700">
                        <button
                          type="button"
                          onClick={() => handle_open_record_details(item)}
                          className="hover:underline"
                          title="Fetch & view full FCM record details"
                        >
                          {item.reference_number}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {item.category_name}
                      </td>
                      <td className="max-w-xs truncate px-4 py-3 text-sm text-slate-800">
                        <button
                          type="button"
                          onClick={() => handle_open_record_details(item)}
                          className="max-w-full truncate text-left hover:text-blue-700"
                        >
                          {summary_label}
                        </button>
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
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={Eye}
                            onClick={() => handle_open_record_details(item)}
                          >
                            Details
                          </Button>
                          <Link to={`/new-scan?${scan_params}`}>
                            <Button
                              size="sm"
                              variant={is_scanned ? "ghost" : "primary"}
                              icon={ScanLine}
                            >
                              {is_scanned ? "Rescan" : "Scan Now"}
                            </Button>
                          </Link>
                        </div>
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
        <span>Click any count chip or row Details button to fetch saved FCM record data.</span>
        <div className="flex gap-4">
          <Link to="/manual-entry?tab=returnable_gate_pass" className="inline-flex items-center gap-1 hover:text-slate-600">
            <Recycle size={12} /> Returnable Passes
          </Link>
          <Link to="/document-library" className="hover:text-slate-600">
            Full records in Document Library →
          </Link>
          {!is_gate_security ? (
            <Link to="/reports" className="hover:text-slate-600">
              Charts in Reports →
            </Link>
          ) : null}
        </div>
      </div>

      <FcmRecordDetailsModal
        is_open={details_open}
        is_loading={details_loading}
        record={selected_record}
        fcm_event={selected_fcm_event}
        on_close={() => set_details_open(false)}
        on_refresh={handle_open_record_details}
        on_toast={show_toast}
      />
    </div>
  );
}
