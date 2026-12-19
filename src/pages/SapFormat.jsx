/**
 * SapFormat — Dedicated SAP Format Gate & Material screen (`/sap-format`).
 * Process: render all 10 SAP menu titles directly as Android-style colorful
 * card tabs (horizontal snap-scroll on mobile, clean grid on desktop) without
 * the old Manual Entry tabs or radio-button wrapper, open each title's form
 * on tap with camera/scan/upload attachments, save locally (D: drive + SQLite)
 * & sync to Cloud Firestore/FCM, and provide an Out Time Update closing view.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Boxes,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  Egg,
  FileCheck2,
  FolderOpen,
  Library,
  LogOut,
  PackageCheck,
  Recycle,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Truck,
} from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import StatusBadge from "../components/common/StatusBadge";
import VehicleEntryForm from "../components/manual/VehicleEntryForm";
import MaterialInwardForm from "../components/manual/MaterialInwardForm";
import ReturnableGatePassForm from "../components/manual/ReturnableGatePassForm";
import EggInwardForm from "../components/manual/EggInwardForm";
import AttachmentPicker from "../components/manual/AttachmentPicker";
import { get_category_folder_path, get_category_meta } from "../constants/documentCategories";
import {
  UNIT_OPTIONS,
  build_snapshot_from_fields,
  get_now_datetime_local,
  get_today_iso_date,
} from "../constants/manualWorkflows";
import {
  SAP_FORMAT_TITLES,
  build_sap_title_default_state,
  get_sap_title_meta,
} from "../constants/sapFormatTitles";
import { save_document, search_documents, update_extracted_fields } from "../services/documentService";
import {
  get_local_storage_info,
  get_next_reference_number,
  open_local_folder,
} from "../services/localStorageService";
import {
  get_firestore_dashboard_summary,
  is_firebase_sync_enabled,
  subscribe_dashboard_summary,
} from "../services/firebaseCloudService";
import { useAppContext } from "../context/AppContext";
import { prepare_pages_for_storage } from "../utils/imageHelpers";
import { get_input_class, validate_workflow_fields } from "../utils/manualValidation";

const SAP_TAB_ICONS = {
  sap_material_inward: PackageCheck,
  sap_returnable_non_returnable: Recycle,
  sap_non_returnable_goods: LogOut,
  sap_transportation_material: Truck,
  sap_tray_outward: Boxes,
  sap_other_material_cash_purchase: ShoppingCart,
  sap_egg_entry: Egg,
  sap_gate_pass: ShieldCheck,
  sap_rental_vehicle_tracing: Car,
  sap_egg_entry_receipt: FileCheck2,
  sap_egg_entry_sales_most: TrendingUp,
};

const fetch_next_ref_safe = async (prefix) => {
  try {
    const res = await get_next_reference_number(prefix);
    return res.reference_number;
  } catch {
    return `${prefix}-${Date.now().toString().slice(-4)}`;
  }
};

const validate_custom_sap_form = (sap_key, form_data = {}) => {
  const errors = {};
  const set_err = (key, msg) => {
    if (!errors[key]) errors[key] = msg;
  };

  if (sap_key === "sap_transportation_material") {
    if (!String(form_data.transporter_name || "").trim()) {
      set_err("transporter_name", "Transporter name is required.");
    }
    if (!String(form_data.vehicle_number || "").trim()) {
      set_err("vehicle_number", "Vehicle number is required.");
    }
    if (!String(form_data.material_description || "").trim()) {
      set_err("material_description", "Material description is required.");
    }
  } else if (sap_key === "sap_tray_outward") {
    if (!String(form_data.party_name || "").trim()) {
      set_err("party_name", "Party / farm name is required.");
    }
    const qty = Number(form_data.tray_quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      set_err("tray_quantity", "Enter valid tray quantity (> 0).");
    }
  } else if (sap_key === "sap_other_material_cash_purchase") {
    if (!String(form_data.vendor_name || "").trim()) {
      set_err("vendor_name", "Vendor / shop name is required.");
    }
    if (!String(form_data.material_description || "").trim()) {
      set_err("material_description", "Material / item details required.");
    }
    const amt = Number(form_data.cash_amount);
    if (String(form_data.cash_amount || "").trim() && (!Number.isFinite(amt) || amt < 0)) {
      set_err("cash_amount", "Cash amount cannot be negative.");
    }
  } else if (sap_key === "sap_rental_vehicle_tracing") {
    if (!String(form_data.rental_agency || "").trim()) {
      set_err("rental_agency", "Rental agency / owner is required.");
    }
    if (!String(form_data.vehicle_number || "").trim()) {
      set_err("vehicle_number", "Vehicle number is required.");
    }
  }

  const error_list = Object.values(errors);
  return {
    is_valid: error_list.length === 0,
    field_errors: errors,
    error_list,
    first_error: error_list[0] || "",
  };
};

export default function SapFormat() {
  const navigate_to = useNavigate();
  const { show_toast, is_gate_security } = useAppContext();
  const tabs_scroll_ref = useRef(null);

  const [active_sap_key, set_active_sap_key] = useState("sap_material_inward");
  const [panel_mode, set_panel_mode] = useState("entry"); // "entry" | "out_time"
  const [form_data, set_form_data] = useState(() =>
    build_sap_title_default_state("sap_material_inward", "MIN-0001", "SGE-0001")
  );
  const [attached_pages, set_attached_pages] = useState([]);
  const [field_errors, set_field_errors] = useState({});
  const [is_generating_id, set_is_generating_id] = useState(true);
  const [is_saving, set_is_saving] = useState(false);
  const [last_saved_doc, set_last_saved_doc] = useState(null);

  const [storage_info, set_storage_info] = useState(null);
  const [cloud_summary, set_cloud_summary] = useState(null);
  const [vehicle_entries, set_vehicle_entries] = useState([]);
  const [recent_records, set_recent_records] = useState([]);
  const [recent_search, set_recent_search] = useState("");
  const [is_loading_records, set_is_loading_records] = useState(false);

  // Out Time update state
  const [open_entries, set_open_entries] = useState([]);
  const [is_loading_open, set_is_loading_open] = useState(false);
  const [out_time_search, set_out_time_search] = useState("");
  const [out_time_value, set_out_time_value] = useState(get_now_datetime_local);
  const [out_time_remarks, set_out_time_remarks] = useState("");
  const [updating_doc_id, set_updating_doc_id] = useState("");

  const active_meta = useMemo(() => get_sap_title_meta(active_sap_key), [active_sap_key]);

  const is_non_returnable =
    active_meta.form_mode === "returnable_gate_pass" &&
    form_data.pass_type === "non_returnable";

  const effective_category_key = is_non_returnable
    ? "material_outwards_non_returnable"
    : active_meta.category_key;

  const target_folder_path = useMemo(
    () =>
      get_category_folder_path(
        effective_category_key,
        storage_info?.storage_root,
        get_today_iso_date()
      ),
    [effective_category_key, storage_info?.storage_root]
  );

  const fetch_sap_sidebar_records = async (meta = active_meta) => {
    const docs_res = await search_documents({ category_key: meta.category_key }).catch(() => ({
      documents: [],
    }));
    const list = (docs_res.documents || []).filter((doc) => {
      if (meta.form_mode === "custom_sap") {
        return doc.workflow_type === meta.workflow_type || doc.workflow_data?.sap_key === meta.sap_key;
      }
      return true;
    });
    return list.slice(0, 25);
  };

  const refresh_sidebar_data = async (target_meta = active_meta) => {
    set_is_loading_records(true);
    try {
      const [info_res, ve_res, recent_list, cloud_res] = await Promise.all([
        get_local_storage_info().catch(() => null),
        search_documents({ category_key: "vehicle_entry" }).catch(() => ({ documents: [] })),
        fetch_sap_sidebar_records(target_meta),
        is_firebase_sync_enabled()
          ? get_firestore_dashboard_summary().catch(() => null)
          : Promise.resolve(null),
      ]);
      set_storage_info(info_res);
      set_vehicle_entries((ve_res.documents || []).slice(0, 25));
      set_recent_records(recent_list);
      if (cloud_res) set_cloud_summary(cloud_res);
    } finally {
      set_is_loading_records(false);
    }
  };

  useEffect(() => {
    let is_cancelled = false;
    const init = async () => {
      set_is_generating_id(true);
      const initial_meta = get_sap_title_meta("sap_material_inward");
      const [next_ref, next_sge, info_res, ve_res, recent_list, cloud_res] = await Promise.all([
        fetch_next_ref_safe(initial_meta.reference_prefix),
        fetch_next_ref_safe("SGE"),
        get_local_storage_info().catch(() => null),
        search_documents({ category_key: "vehicle_entry" }).catch(() => ({ documents: [] })),
        search_documents({ category_key: initial_meta.category_key }).catch(() => ({ documents: [] })),
        is_firebase_sync_enabled()
          ? get_firestore_dashboard_summary().catch(() => null)
          : Promise.resolve(null),
      ]);
      if (is_cancelled) return;
      set_form_data(build_sap_title_default_state("sap_material_inward", next_ref, next_sge));
      set_storage_info(info_res);
      set_vehicle_entries((ve_res.documents || []).slice(0, 25));
      set_recent_records((recent_list.documents || []).slice(0, 25));
      if (cloud_res) set_cloud_summary(cloud_res);
      set_is_generating_id(false);
    };
    init();

    const unsub_summary = is_firebase_sync_enabled()
      ? subscribe_dashboard_summary((summary) => {
          if (!is_cancelled && summary) {
            set_cloud_summary(summary);
          }
        })
      : () => {};

    return () => {
      is_cancelled = true;
      unsub_summary();
    };
  }, []);

  const load_sap_form = async (target_sap_key, pass_type_override = "") => {
    const meta = get_sap_title_meta(target_sap_key);
    set_active_sap_key(target_sap_key);
    set_panel_mode("entry");
    set_field_errors({});
    set_attached_pages([]);
    set_last_saved_doc(null);
    set_is_generating_id(true);

    const effective_prefix =
      meta.form_mode === "returnable_gate_pass" && pass_type_override === "non_returnable"
        ? "NRGP"
        : meta.reference_prefix;

    const [next_ref, next_sge, recent_list] = await Promise.all([
      fetch_next_ref_safe(effective_prefix),
      meta.form_mode !== "vehicle_entry" ? fetch_next_ref_safe("SGE") : Promise.resolve(""),
      fetch_sap_sidebar_records(meta),
    ]);

    const next_state = build_sap_title_default_state(target_sap_key, next_ref, next_sge);
    if (pass_type_override && meta.form_mode === "returnable_gate_pass") {
      next_state.pass_type = pass_type_override;
    }
    set_form_data(next_state);
    set_recent_records(recent_list);
    set_is_generating_id(false);
  };

  const load_open_entries_for_out_time = async () => {
    set_is_loading_open(true);
    try {
      const res = await search_documents({});
      const open_list = (res.documents || []).filter(
        (doc) => String(doc.processing_status || "").toLowerCase() !== "closed"
      );
      set_open_entries(open_list.slice(0, 60));
    } catch {
      set_open_entries([]);
    } finally {
      set_is_loading_open(false);
    }
  };

  const handle_toggle_out_time = async () => {
    if (panel_mode === "out_time") {
      set_panel_mode("entry");
      return;
    }
    set_panel_mode("out_time");
    set_out_time_value(get_now_datetime_local());
    await load_open_entries_for_out_time();
  };

  const handle_close_with_out_time = async (record_item) => {
    if (!out_time_value) {
      show_toast("Select an Out Time first", "error");
      return;
    }
    set_updating_doc_id(record_item.document_id);
    try {
      const next_wf = {
        ...(record_item.workflow_data || {}),
        exit_time: out_time_value,
        out_time_remarks: out_time_remarks || record_item.workflow_data?.out_time_remarks || "",
        status: "closed",
      };
      const snapshot = build_snapshot_from_fields(next_wf);
      await update_extracted_fields(record_item.document_id, {
        processing_status: "closed",
        workflow_data: next_wf,
        ocr_json: snapshot.ocr_json,
        extracted_fields: snapshot.ocr_json,
        ocr_table: snapshot.ocr_table,
        extracted_text: snapshot.extracted_text,
        audit_history: [
          ...(record_item.audit_history || []),
          {
            event_time: new Date().toLocaleString(),
            event_text: `SAP Out Time updated (${out_time_value}) & closed`,
          },
        ],
      });
      show_toast(`${record_item.reference_number}: Out Time updated & closed`, "success");
      await Promise.all([load_open_entries_for_out_time(), refresh_sidebar_data()]);
    } catch (error_data) {
      show_toast(error_data?.message || "Failed to update Out Time", "error");
    } finally {
      set_updating_doc_id("");
    }
  };

  const clear_field_error = (field_key) => {
    set_field_errors((prev) => {
      if (!Object.keys(prev).length) return prev;
      const next = { ...prev };
      if (field_key.endsWith(".")) {
        Object.keys(next).forEach((k) => {
          if (k.startsWith(field_key)) delete next[k];
        });
      } else {
        delete next[field_key];
      }
      return next;
    });
  };

  const set_custom_field = (key_name, value) => {
    set_form_data((prev) => ({ ...prev, [key_name]: value }));
    clear_field_error(key_name);
  };

  const handle_generate_sge = async () => {
    const next_sge = await fetch_next_ref_safe("SGE");
    set_form_data((prev) => ({ ...prev, gate_entry_no: next_sge }));
    clear_field_error("gate_entry_no");
  };

  const handle_select_gate_entry = (selected_sge) => {
    const clean_code = String(selected_sge || "").trim().toUpperCase();
    const matched = vehicle_entries.find(
      (item) => String(item.reference_number || "").toUpperCase() === clean_code
    );
    if (!matched?.workflow_data) return;
    const wf = matched.workflow_data;
    set_form_data((prev) => ({
      ...prev,
      gate_entry_no: matched.reference_number,
      vehicle_number: wf.vehicle_number || prev.vehicle_number || "",
      driver_name: wf.driver_name || prev.driver_name || "",
      driver_phone: wf.driver_phone || prev.driver_phone || "",
    }));
  };

  const handle_open_folder = async () => {
    try {
      await open_local_folder(effective_category_key);
      show_toast("Opened local folder", "info");
    } catch (error_data) {
      show_toast(error_data?.message || "Bridge offline — folder cannot auto-open", "info");
    }
  };

  const resolve_ref_and_category = () => {
    const reference_number =
      form_data.gate_entry_no && active_meta.form_mode === "vehicle_entry"
        ? form_data.gate_entry_no
        : form_data.inward_no || form_data.pass_number || form_data.reference_number || "SAP";
    const title_detail =
      form_data.supplier_name ||
      form_data.issued_to ||
      form_data.transporter_name ||
      form_data.party_name ||
      form_data.vendor_name ||
      form_data.rental_agency ||
      form_data.vehicle_number ||
      form_data.driver_name ||
      "Entry";

    return {
      category_key: effective_category_key,
      reference_number,
      document_title: `${active_meta.label} · ${title_detail}`.trim(),
      processing_status: form_data.status || "registered",
    };
  };

  const handle_save_sap_entry = async (reset_after = false) => {
    const validation =
      active_meta.form_mode === "custom_sap"
        ? validate_custom_sap_form(active_sap_key, form_data)
        : validate_workflow_fields(active_meta.workflow_type, form_data);

    if (!validation.is_valid) {
      set_field_errors(validation.field_errors);
      show_toast(
        `Fix ${validation.error_list.length} field(s): ${validation.first_error}`,
        "error"
      );
      return;
    }

    set_field_errors({});
    set_is_saving(true);

    try {
      const resolved = resolve_ref_and_category();
      const category_meta = get_category_meta(resolved.category_key);
      const prepared_pages =
        attached_pages.length > 0 ? await prepare_pages_for_storage(attached_pages) : [];
      const clean_wf = { ...form_data, sap_title: active_meta.label, sap_key: active_sap_key };
      if (Array.isArray(clean_wf.materials)) {
        clean_wf.materials = clean_wf.materials
          .filter((r) => String(r.material_name || "").trim())
          .map(({ row_id: _omit, ...rest }) => rest);
      }
      const snapshot = build_snapshot_from_fields(clean_wf);

      const saved = await save_document({
        reference_number: resolved.reference_number,
        document_title: resolved.document_title,
        category_key: category_meta.category_key,
        category_name: category_meta.category_name,
        folder_name: category_meta.folder_name,
        entry_source: "manual",
        workflow_type: active_meta.workflow_type,
        workflow_data: clean_wf,
        department_name: active_meta.department,
        processing_status: resolved.processing_status,
        page_count: prepared_pages.length,
        pages: prepared_pages,
        extracted_fields: snapshot.ocr_json,
        ocr_json: snapshot.ocr_json,
        ocr_table: snapshot.ocr_table,
        extracted_text: snapshot.extracted_text,
        uploaded_by_label: `Entry Screen (${active_meta.label})`,
      });

      set_last_saved_doc(saved);
      show_toast(
        saved.using_mock
          ? `Saved ${saved.reference_number} locally & synced to Firebase/FCM`
          : `Saved ${saved.reference_number} (${active_meta.label}) & synced to FCM`,
        "success"
      );
      await refresh_sidebar_data(active_meta);
      if (reset_after) {
        await load_sap_form(active_sap_key);
      }
    } catch (error_data) {
      show_toast(error_data?.message || "Failed to save SAP entry", "error");
    } finally {
      set_is_saving(false);
    }
  };

  const count_map = useMemo(() => {
    const map = {};
    (storage_info?.categories || []).forEach((item) => {
      map[item.category_key] = item.document_count || 0;
    });
    return map;
  }, [storage_info]);

  const filtered_open_entries = useMemo(() => {
    const q = out_time_search.trim().toLowerCase();
    if (!q) return open_entries;
    return open_entries.filter(
      (item) =>
        String(item.reference_number || "").toLowerCase().includes(q) ||
        String(item.document_title || "").toLowerCase().includes(q) ||
        String(item.workflow_data?.vehicle_number || "").toLowerCase().includes(q) ||
        String(item.workflow_data?.gate_entry_no || "").toLowerCase().includes(q)
    );
  }, [open_entries, out_time_search]);

  const filtered_recent_records = useMemo(() => {
    const q = recent_search.trim().toLowerCase();
    if (!q) return recent_records;
    return recent_records.filter(
      (item) =>
        String(item.reference_number || "").toLowerCase().includes(q) ||
        String(item.document_title || "").toLowerCase().includes(q) ||
        String(item.workflow_data?.vehicle_number || "").toLowerCase().includes(q)
    );
  }, [recent_records, recent_search]);

  const scroll_tabs_by = (delta_x) => {
    tabs_scroll_ref.current?.scrollBy({ left: delta_x, behavior: "smooth" });
  };

  const handle_select_sap_tab = (tab_key, event_obj) => {
    event_obj?.currentTarget?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
    load_sap_form(tab_key);
  };

  const active_id_value =
    active_meta.form_mode === "vehicle_entry"
      ? form_data.gate_entry_no || ""
      : form_data.inward_no || form_data.pass_number || form_data.reference_number || "";

  const scan_context = {
    category_key: effective_category_key,
    reference_number: active_id_value || active_meta.reference_prefix,
    on_toast: show_toast,
  };

  return (
    <div>
      <PageHeader
        title_text="Entry Screen"
        subtitle_text="Android-style gate & material entry tabs synced to D: drive and Firebase/FCM"
        actions_slot={
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <Button
              variant={panel_mode === "out_time" ? "primary" : "secondary"}
              icon={Clock}
              class_name="w-full sm:w-auto"
              onClick={handle_toggle_out_time}
            >
              {panel_mode === "out_time" ? "Back to Form" : "Out Time update"}
            </Button>
            <Button
              variant="secondary"
              icon={FolderOpen}
              class_name="w-full sm:w-auto"
              onClick={handle_open_folder}
            >
              Open Folder
            </Button>
            <Button
              variant="secondary"
              icon={Library}
              class_name="w-full sm:w-auto"
              onClick={() => navigate_to("/document-library")}
            >
              Library
            </Button>
            {panel_mode === "entry" ? (
              <Button
                icon={Save}
                is_loading={is_saving}
                is_disabled={is_generating_id}
                class_name="w-full sm:w-auto"
                onClick={() => handle_save_sap_entry(false)}
              >
                Save SAP Entry
              </Button>
            ) : null}
          </div>
        }
      />

      {/* Android-style Horizontally Scrollable Icon + Title Tab Bar */}
      <section
        aria-label="Entry Screen Menu Tabs"
        className="mb-5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm"
      >
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => scroll_tabs_by(-260)}
            aria-label="Scroll SAP tabs left"
            className="hidden h-10 w-8 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 sm:inline-flex"
          >
            <ChevronLeft size={18} />
          </button>

          <div
            ref={tabs_scroll_ref}
            role="tablist"
            aria-label="SAP Title Tabs"
            className="flex flex-1 snap-x snap-mandatory items-stretch gap-1.5 overflow-x-auto scroll-smooth pb-1.5 pt-0.5 [scrollbar-width:thin] [&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-300 [&::-webkit-scrollbar-track]:bg-transparent"
          >
            {SAP_FORMAT_TITLES.map((tab_item) => {
              const IconComp = SAP_TAB_ICONS[tab_item.sap_key] || PackageCheck;
              const is_active = panel_mode === "entry" && active_sap_key === tab_item.sap_key;
              const tab_count = count_map[tab_item.category_key] || 0;
              return (
                <button
                  key={tab_item.sap_key}
                  type="button"
                  role="tab"
                  aria-selected={is_active}
                  onClick={(e) => handle_select_sap_tab(tab_item.sap_key, e)}
                  className={`group relative flex min-w-[136px] max-w-[168px] shrink-0 snap-start flex-col items-center justify-between gap-1.5 rounded-xl px-3 py-2.5 text-center transition ${
                    is_active
                      ? "bg-slate-50 text-slate-900 shadow-xs ring-1 ring-slate-200"
                      : "text-slate-600 hover:bg-slate-50/80 hover:text-slate-900"
                  } ${tab_item.is_dimmed && !is_active ? "opacity-80 hover:opacity-100" : ""}`}
                >
                  <div className="relative flex items-center justify-center">
                    <span
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-xs transition-transform group-hover:scale-105 ${tab_item.header_class} ${
                        is_active ? "ring-2 ring-white ring-offset-2 ring-offset-slate-100" : ""
                      }`}
                    >
                      <IconComp size={18} />
                    </span>
                    {tab_count > 0 ? (
                      <span className="absolute -right-2 -top-1.5 rounded-full bg-slate-900 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white ring-2 ring-white tabular-nums">
                        {tab_count}
                      </span>
                    ) : null}
                  </div>

                  <div className="min-w-0 w-full">
                    <p
                      className={`line-clamp-2 text-[11px] leading-tight sm:text-xs ${
                        is_active ? "font-bold text-slate-900" : "font-semibold text-slate-700"
                      }`}
                    >
                      {tab_item.short_label}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] font-medium text-slate-400">
                      {tab_item.reference_prefix}
                    </p>
                  </div>

                  <span
                    className={`mt-0.5 h-[3px] w-full rounded-full transition-opacity ${
                      is_active
                        ? `bg-gradient-to-r opacity-100 ${tab_item.header_class}`
                        : "bg-transparent opacity-0"
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => scroll_tabs_by(260)}
            aria-label="Scroll SAP tabs right"
            className="hidden h-10 w-8 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 sm:inline-flex"
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </section>

      {/* Main SAP Workspace (8 cols) + Recent Records Sidebar (4 cols) */}
      <div className="grid gap-6 xl:grid-cols-12">
        <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm xl:col-span-8">
          {panel_mode === "out_time" ? (
            <div className="p-4 sm:p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Clock size={16} className="text-orange-600" />
                    SAP Out Time Update (Close Open Entries)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Set vehicle/material Out Time and close open entries locally & in Firebase/FCM
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={RefreshCw}
                  onClick={load_open_entries_for_out_time}
                >
                  Refresh Open
                </Button>
              </div>

              <div className="mb-4 grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">Out Time</label>
                  <input
                    type="datetime-local"
                    value={out_time_value}
                    onChange={(e) => set_out_time_value(e.target.value)}
                    className={get_input_class(false)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Exit Remarks (optional)
                  </label>
                  <input
                    type="text"
                    value={out_time_remarks}
                    onChange={(e) => set_out_time_remarks(e.target.value)}
                    placeholder="e.g. Security gate cleared"
                    className={get_input_class(false)}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Search Open Entry
                  </label>
                  <div className="relative">
                    <Search
                      size={14}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                    <input
                      type="search"
                      value={out_time_search}
                      onChange={(e) => set_out_time_search(e.target.value)}
                      placeholder="Ref No., SGE, Vehicle..."
                      className="h-11 w-full rounded-xl border border-slate-300 bg-white pl-8 pr-3 text-sm outline-none focus:border-blue-500 sm:h-10"
                    />
                  </div>
                </div>
              </div>

              {is_loading_open ? (
                <p className="py-8 text-center text-xs text-slate-400">Loading open entries...</p>
              ) : filtered_open_entries.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-8 text-center text-xs text-slate-500">
                  No open entries found.
                </p>
              ) : (
                <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
                  {filtered_open_entries.map((entry_item) => (
                    <div
                      key={entry_item.document_id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-slate-900">
                            {entry_item.reference_number}
                          </span>
                          <StatusBadge status_key={entry_item.processing_status} />
                          {entry_item.workflow_data?.vehicle_number ? (
                            <span className="rounded bg-white px-2 py-0.5 font-mono text-[11px] ring-1 ring-slate-200">
                              {entry_item.workflow_data.vehicle_number}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-slate-600">{entry_item.document_title}</p>
                      </div>
                      <Button
                        size="sm"
                        icon={LogOut}
                        is_loading={updating_doc_id === entry_item.document_id}
                        onClick={() => handle_close_with_out_time(entry_item)}
                      >
                        Update Out Time
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Active Tab ID & Firebase/FCM Status Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-3.5 py-3.5 sm:px-5 sm:py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-md bg-blue-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                      {active_meta.number_label}. {active_meta.short_label}
                    </span>
                    <span className="font-mono text-lg font-bold tracking-tight text-slate-900">
                      {is_generating_id ? "Generating..." : active_id_value || "—"}
                    </span>
                    {is_firebase_sync_enabled() ? (
                      is_gate_security ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700 ring-1 ring-inset ring-indigo-200">
                          <Cloud size={11} />
                          Firebase{cloud_summary ? ` (${cloud_summary.total_entries ?? 0})` : " Sync"}
                        </span>
                      ) : (
                        <Link
                          to="/settings"
                          className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-100"
                        >
                          <Cloud size={11} />
                          Firebase{cloud_summary ? ` (${cloud_summary.total_entries ?? 0})` : " Sync"}
                        </Link>
                      )
                    ) : null}
                  </div>
                  <p className="mt-1 break-all font-mono text-[11px] text-slate-500">
                    {target_folder_path}
                  </p>
                </div>

                <Button
                  size="sm"
                  variant="secondary"
                  icon={RefreshCw}
                  is_loading={is_generating_id}
                  onClick={() => load_sap_form(active_sap_key)}
                >
                  Reset / Next ID
                </Button>
              </div>

              <div className="p-3.5 sm:p-5">
                {Object.keys(field_errors).length > 0 ? (
                  <div
                    role="alert"
                    className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
                  >
                    <p className="flex items-center gap-2 font-semibold">
                      <AlertTriangle size={14} className="shrink-0 text-rose-600" />
                      Please fix {Object.keys(field_errors).length} field(s) before saving:
                    </p>
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-6 text-rose-700">
                      {Object.values(field_errors).slice(0, 6).map((msg, idx) => (
                        <li key={`sap_err_${idx}`}>{msg}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {active_meta.form_mode === "material_inwards" ? (
                  <MaterialInwardForm
                    form_data={form_data}
                    on_change={set_form_data}
                    errors={field_errors}
                    on_clear_error={clear_field_error}
                    is_id_locked={false}
                    is_generating_id={is_generating_id}
                    on_generate_gate_entry_no={handle_generate_sge}
                    vehicle_entries={vehicle_entries}
                    on_select_gate_entry={handle_select_gate_entry}
                    pages={attached_pages}
                    on_pages_change={set_attached_pages}
                    on_attachment_error={(msg) => show_toast(msg, "error")}
                    scan_context={scan_context}
                  />
                ) : active_meta.form_mode === "returnable_gate_pass" ||
                  active_meta.form_mode === "non_returnable_goods" ? (
                  <ReturnableGatePassForm
                    form_data={form_data}
                    on_change={set_form_data}
                    errors={field_errors}
                    on_clear_error={clear_field_error}
                    is_id_locked={false}
                    is_generating_id={is_generating_id}
                    on_generate_gate_entry_no={handle_generate_sge}
                    hide_pass_type_toggle={true}
                    on_change_pass_type={(next_type) =>
                      load_sap_form(
                        next_type === "non_returnable"
                          ? "sap_non_returnable_goods"
                          : "sap_returnable_non_returnable",
                        next_type
                      )
                    }
                    vehicle_entries={vehicle_entries}
                    on_select_gate_entry={handle_select_gate_entry}
                    pages={attached_pages}
                    on_pages_change={set_attached_pages}
                    on_attachment_error={(msg) => show_toast(msg, "error")}
                    scan_context={scan_context}
                  />
                ) : active_meta.form_mode === "vehicle_entry" ? (
                  <VehicleEntryForm
                    form_data={form_data}
                    on_change={set_form_data}
                    errors={field_errors}
                    on_clear_error={clear_field_error}
                    on_refresh_gate_no={() => load_sap_form("sap_gate_pass")}
                    is_id_locked={false}
                    is_generating_id={is_generating_id}
                    pages={attached_pages}
                    on_pages_change={set_attached_pages}
                    on_attachment_error={(msg) => show_toast(msg, "error")}
                    scan_context={scan_context}
                  />
                ) : active_meta.form_mode === "egg_purchasing" ? (
                  <EggInwardForm
                    form_data={form_data}
                    on_change={set_form_data}
                    errors={field_errors}
                    on_clear_error={clear_field_error}
                    is_id_locked={false}
                    is_generating_id={is_generating_id}
                    on_generate_gate_entry_no={handle_generate_sge}
                    vehicle_entries={vehicle_entries}
                    on_select_gate_entry={handle_select_gate_entry}
                    pages={attached_pages}
                    on_pages_change={set_attached_pages}
                    on_attachment_error={(msg) => show_toast(msg, "error")}
                    scan_context={scan_context}
                  />
                ) : (
                  <div className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600">
                          SAP Reference No.
                        </label>
                        <input
                          className={get_input_class(false, "font-mono font-semibold uppercase")}
                          value={form_data.reference_number || ""}
                          onChange={(e) =>
                            set_custom_field("reference_number", e.target.value.toUpperCase())
                          }
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600">
                          Gate Entry No. (SGE)
                        </label>
                        <div className="flex gap-2">
                          <input
                            className={get_input_class(false, "font-mono uppercase")}
                            value={form_data.gate_entry_no || ""}
                            onChange={(e) => {
                              const val = e.target.value.toUpperCase();
                              set_custom_field("gate_entry_no", val);
                              handle_select_gate_entry(val);
                            }}
                          />
                          <button
                            type="button"
                            onClick={handle_generate_sge}
                            className="inline-flex h-11 shrink-0 items-center rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 sm:h-10"
                          >
                            Auto
                          </button>
                        </div>
                      </div>

                      {active_sap_key === "sap_transportation_material" ? (
                        <>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Transporter Name <span className="text-rose-500">*</span>
                            </label>
                            <input
                              className={get_input_class(Boolean(field_errors.transporter_name))}
                              placeholder="Transport company name"
                              value={form_data.transporter_name || ""}
                              onChange={(e) => set_custom_field("transporter_name", e.target.value)}
                            />
                            {field_errors.transporter_name ? (
                              <p className="mt-1 text-[11px] text-rose-600">
                                {field_errors.transporter_name}
                              </p>
                            ) : null}
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              LR / Consignment No.
                            </label>
                            <input
                              className={get_input_class(false)}
                              placeholder="e.g. LR-45821"
                              value={form_data.lr_number || ""}
                              onChange={(e) => set_custom_field("lr_number", e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Vehicle Number <span className="text-rose-500">*</span>
                            </label>
                            <input
                              className={get_input_class(
                                Boolean(field_errors.vehicle_number),
                                "uppercase"
                              )}
                              placeholder="e.g. TN 38 AB 1234"
                              value={form_data.vehicle_number || ""}
                              onChange={(e) =>
                                set_custom_field("vehicle_number", e.target.value.toUpperCase())
                              }
                            />
                            {field_errors.vehicle_number ? (
                              <p className="mt-1 text-[11px] text-rose-600">
                                {field_errors.vehicle_number}
                              </p>
                            ) : null}
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Driver Name
                            </label>
                            <input
                              className={get_input_class(false)}
                              value={form_data.driver_name || ""}
                              onChange={(e) => set_custom_field("driver_name", e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              From Location
                            </label>
                            <input
                              className={get_input_class(false)}
                              value={form_data.from_location || ""}
                              onChange={(e) => set_custom_field("from_location", e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              To Location
                            </label>
                            <input
                              className={get_input_class(false)}
                              value={form_data.to_location || ""}
                              onChange={(e) => set_custom_field("to_location", e.target.value)}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Material Description <span className="text-rose-500">*</span>
                            </label>
                            <input
                              className={get_input_class(Boolean(field_errors.material_description))}
                              placeholder="Material being transported"
                              value={form_data.material_description || ""}
                              onChange={(e) =>
                                set_custom_field("material_description", e.target.value)
                              }
                            />
                            {field_errors.material_description ? (
                              <p className="mt-1 text-[11px] text-rose-600">
                                {field_errors.material_description}
                              </p>
                            ) : null}
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Quantity
                            </label>
                            <input
                              type="number"
                              className={get_input_class(false)}
                              value={form_data.quantity || ""}
                              onChange={(e) => set_custom_field("quantity", e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Freight Amount (INR)
                            </label>
                            <input
                              type="number"
                              className={get_input_class(false)}
                              value={form_data.freight_amount || ""}
                              onChange={(e) => set_custom_field("freight_amount", e.target.value)}
                            />
                          </div>
                        </>
                      ) : active_sap_key === "sap_tray_outward" ? (
                        <>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Party / Farm / Branch <span className="text-rose-500">*</span>
                            </label>
                            <input
                              className={get_input_class(Boolean(field_errors.party_name))}
                              value={form_data.party_name || ""}
                              onChange={(e) => set_custom_field("party_name", e.target.value)}
                            />
                            {field_errors.party_name ? (
                              <p className="mt-1 text-[11px] text-rose-600">
                                {field_errors.party_name}
                              </p>
                            ) : null}
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Tray Type
                            </label>
                            <select
                              className={get_input_class(false)}
                              value={form_data.tray_type || "Plastic Egg Trays"}
                              onChange={(e) => set_custom_field("tray_type", e.target.value)}
                            >
                              <option value="Plastic Egg Trays">Plastic Egg Trays</option>
                              <option value="Pulp Trays">Pulp Trays</option>
                              <option value="Egg Crates">Egg Crates</option>
                              <option value="Other">Other</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Tray Quantity <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="number"
                              className={get_input_class(Boolean(field_errors.tray_quantity))}
                              value={form_data.tray_quantity || ""}
                              onChange={(e) => set_custom_field("tray_quantity", e.target.value)}
                            />
                            {field_errors.tray_quantity ? (
                              <p className="mt-1 text-[11px] text-rose-600">
                                {field_errors.tray_quantity}
                              </p>
                            ) : null}
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Vehicle Number
                            </label>
                            <input
                              className={get_input_class(false, "uppercase")}
                              value={form_data.vehicle_number || ""}
                              onChange={(e) =>
                                set_custom_field("vehicle_number", e.target.value.toUpperCase())
                              }
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Driver Name
                            </label>
                            <input
                              className={get_input_class(false)}
                              value={form_data.driver_name || ""}
                              onChange={(e) => set_custom_field("driver_name", e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Outward Time
                            </label>
                            <input
                              type="datetime-local"
                              className={get_input_class(false)}
                              value={form_data.outward_time || ""}
                              onChange={(e) => set_custom_field("outward_time", e.target.value)}
                            />
                          </div>
                        </>
                      ) : active_sap_key === "sap_other_material_cash_purchase" ? (
                        <>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Vendor / Shop Name <span className="text-rose-500">*</span>
                            </label>
                            <input
                              className={get_input_class(Boolean(field_errors.vendor_name))}
                              value={form_data.vendor_name || ""}
                              onChange={(e) => set_custom_field("vendor_name", e.target.value)}
                            />
                            {field_errors.vendor_name ? (
                              <p className="mt-1 text-[11px] text-rose-600">
                                {field_errors.vendor_name}
                              </p>
                            ) : null}
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Cash Memo / Bill No.
                            </label>
                            <input
                              className={get_input_class(false)}
                              value={form_data.bill_number || ""}
                              onChange={(e) => set_custom_field("bill_number", e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Bill Date
                            </label>
                            <input
                              type="date"
                              className={get_input_class(false)}
                              value={form_data.bill_date || ""}
                              onChange={(e) => set_custom_field("bill_date", e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Total Cash Amount (INR)
                            </label>
                            <input
                              type="number"
                              className={get_input_class(Boolean(field_errors.cash_amount))}
                              value={form_data.cash_amount || ""}
                              onChange={(e) => set_custom_field("cash_amount", e.target.value)}
                            />
                            {field_errors.cash_amount ? (
                              <p className="mt-1 text-[11px] text-rose-600">
                                {field_errors.cash_amount}
                              </p>
                            ) : null}
                          </div>
                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Material / Item Details <span className="text-rose-500">*</span>
                            </label>
                            <input
                              className={get_input_class(Boolean(field_errors.material_description))}
                              value={form_data.material_description || ""}
                              onChange={(e) =>
                                set_custom_field("material_description", e.target.value)
                              }
                            />
                            {field_errors.material_description ? (
                              <p className="mt-1 text-[11px] text-rose-600">
                                {field_errors.material_description}
                              </p>
                            ) : null}
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Quantity
                            </label>
                            <input
                              type="number"
                              className={get_input_class(false)}
                              value={form_data.quantity || ""}
                              onChange={(e) => set_custom_field("quantity", e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Unit
                            </label>
                            <select
                              className={get_input_class(false)}
                              value={form_data.unit || "Nos"}
                              onChange={(e) => set_custom_field("unit", e.target.value)}
                            >
                              {UNIT_OPTIONS.map((unit_name) => (
                                <option key={unit_name} value={unit_name}>
                                  {unit_name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Rental Agency / Owner <span className="text-rose-500">*</span>
                            </label>
                            <input
                              className={get_input_class(Boolean(field_errors.rental_agency))}
                              value={form_data.rental_agency || ""}
                              onChange={(e) => set_custom_field("rental_agency", e.target.value)}
                            />
                            {field_errors.rental_agency ? (
                              <p className="mt-1 text-[11px] text-rose-600">
                                {field_errors.rental_agency}
                              </p>
                            ) : null}
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Vehicle Type
                            </label>
                            <select
                              className={get_input_class(false)}
                              value={form_data.vehicle_type || "Truck"}
                              onChange={(e) => set_custom_field("vehicle_type", e.target.value)}
                            >
                              <option value="Truck">Truck</option>
                              <option value="Pickup">Pickup</option>
                              <option value="Van">Van</option>
                              <option value="Car">Car</option>
                              <option value="Crane / Forklift">Crane / Forklift</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Vehicle Number <span className="text-rose-500">*</span>
                            </label>
                            <input
                              className={get_input_class(
                                Boolean(field_errors.vehicle_number),
                                "uppercase"
                              )}
                              value={form_data.vehicle_number || ""}
                              onChange={(e) =>
                                set_custom_field("vehicle_number", e.target.value.toUpperCase())
                              }
                            />
                            {field_errors.vehicle_number ? (
                              <p className="mt-1 text-[11px] text-rose-600">
                                {field_errors.vehicle_number}
                              </p>
                            ) : null}
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Driver Name
                            </label>
                            <input
                              className={get_input_class(false)}
                              value={form_data.driver_name || ""}
                              onChange={(e) => set_custom_field("driver_name", e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              Start Km / Odometer
                            </label>
                            <input
                              type="number"
                              className={get_input_class(false)}
                              value={form_data.start_km || ""}
                              onChange={(e) => set_custom_field("start_km", e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-slate-600">
                              End Km / Odometer
                            </label>
                            <input
                              type="number"
                              className={get_input_class(false)}
                              value={form_data.end_km || ""}
                              onChange={(e) => set_custom_field("end_km", e.target.value)}
                            />
                          </div>
                        </>
                      )}

                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-xs font-medium text-slate-600">
                          Notes / Remarks
                        </label>
                        <input
                          className={get_input_class(false)}
                          value={form_data.notes || ""}
                          onChange={(e) => set_custom_field("notes", e.target.value)}
                        />
                      </div>
                    </div>

                    <AttachmentPicker
                      label_text={`Capture / upload ${active_meta.label} photo or document (optional)`}
                      pages={attached_pages}
                      on_change={set_attached_pages}
                      on_error={(msg) => show_toast(msg, "error")}
                      scan_context={scan_context}
                    />
                  </div>
                )}

                {last_saved_doc ? (
                  <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                    <CheckCircle2 size={15} className="shrink-0 text-emerald-600" />
                    <span>
                      Saved <strong className="font-mono">{last_saved_doc.reference_number}</strong> (
                      {active_meta.label}) locally & synced to Firebase/FCM.
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50/70 px-3.5 py-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5">
                <span className="text-xs text-slate-500">
                  <span className="text-rose-500">*</span> Required fields · Unique SAP IDs auto-assigned
                </span>
                <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
                  <Button
                    variant="ghost"
                    class_name="min-h-[42px] w-full sm:min-h-0 sm:w-auto"
                    onClick={() => load_sap_form(active_sap_key)}
                  >
                    Clear
                  </Button>
                  <Button
                    variant="secondary"
                    is_loading={is_saving}
                    is_disabled={is_generating_id}
                    class_name="min-h-[42px] w-full sm:min-h-0 sm:w-auto"
                    onClick={() => handle_save_sap_entry(true)}
                  >
                    Save & New
                  </Button>
                  <Button
                    icon={Save}
                    is_loading={is_saving}
                    is_disabled={is_generating_id}
                    class_name="col-span-2 min-h-[44px] w-full sm:col-span-1 sm:min-h-0 sm:w-auto"
                    onClick={() => handle_save_sap_entry(false)}
                  >
                    Save SAP Entry
                  </Button>
                </div>
              </div>
            </>
          )}
        </section>

        {/* Right Panel: Recent Records for active SAP Title */}
        <section className="min-w-0 space-y-5 xl:col-span-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Recent {active_meta.short_label}
              </h2>
              <button
                type="button"
                onClick={() => refresh_sidebar_data(active_meta)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
              >
                <RefreshCw size={12} className={is_loading_records ? "animate-spin" : ""} />
                Refresh
              </button>
            </div>

            <div className="relative mb-3">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="search"
                value={recent_search}
                onChange={(e) => set_recent_search(e.target.value)}
                placeholder="Search Ref No., Title, Vehicle..."
                className="h-9 w-full rounded-xl border border-slate-300 bg-white pl-8 pr-3 text-xs outline-none focus:border-blue-500"
              />
            </div>

            {filtered_recent_records.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-8 text-center text-xs text-slate-500">
                No saved records for {active_meta.label} yet.
              </p>
            ) : (
              <div className="max-h-[480px] space-y-2.5 overflow-y-auto pr-1">
                {filtered_recent_records.map((record_item) => (
                  <div
                    key={record_item.document_id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs transition hover:border-blue-200 hover:bg-white"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono font-bold text-slate-900">
                        {record_item.reference_number}
                      </span>
                      <StatusBadge status_key={record_item.processing_status} />
                    </div>
                    <p className="mt-1 truncate font-medium text-slate-700">
                      {record_item.document_title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {record_item.scan_date
                        ? new Date(record_item.scan_date).toLocaleString()
                        : ""}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
