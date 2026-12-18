/**
 * ManualEntry — professional, user-friendly gate & inward entry hub.
 * Process: generate unique sequential IDs (SGE/MIN/RGP/EGI/MAN) from D: drive
 * with lock/refresh controls, auto-fill vehicle/driver from existing SGE gate
 * entries, validate inline, save to D: folders/SQLite, and manage recent records
 * with collapsible JSON preview.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Egg,
  FilePenLine,
  FolderOpen,
  Library,
  Lock,
  LogOut,
  PackageCheck,
  Plus,
  Recycle,
  RefreshCw,
  Save,
  Search,
  Server,
  Trash2,
  Truck,
  Unlock,
} from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import StatusBadge from "../components/common/StatusBadge";
import VehicleEntryForm from "../components/manual/VehicleEntryForm";
import MaterialInwardForm from "../components/manual/MaterialInwardForm";
import ReturnableGatePassForm from "../components/manual/ReturnableGatePassForm";
import EggInwardForm from "../components/manual/EggInwardForm";
import AttachmentPicker from "../components/manual/AttachmentPicker";
import {
  DOCUMENT_CATEGORIES,
  get_category_folder_path,
  get_category_meta,
} from "../constants/documentCategories";
import {
  MANUAL_WORKFLOW_TABS,
  build_snapshot_from_fields,
  get_now_datetime_local,
  get_today_iso_date,
  get_workflow_active_step,
} from "../constants/manualWorkflows";
import {
  get_document_by_id,
  save_document,
  search_documents,
  update_extracted_fields,
} from "../services/documentService";
import {
  get_local_storage_info,
  get_next_reference_number,
  open_local_folder,
} from "../services/localStorageService";
import { get_unlimited_ocr_status } from "../services/ocrEngines/unlimitedOcr";
import {
  get_firestore_dashboard_summary,
  is_firebase_sync_enabled,
  subscribe_dashboard_summary,
} from "../services/firebaseCloudService";
import { useAppContext } from "../context/AppContext";
import { copy_text_to_clipboard, create_opaque_id, logError } from "../utils/common";
import { prepare_pages_for_storage } from "../utils/imageHelpers";
import { get_input_class, validate_workflow_fields } from "../utils/manualValidation";

const WORKFLOW_ICONS = {
  vehicle_entry: Truck,
  material_inwards: PackageCheck,
  returnable_gate_pass: Recycle,
  egg_purchasing: Egg,
  manual_entries: FilePenLine,
};

const create_empty_custom_row = () => ({
  row_id: create_opaque_id("row"),
  field_key: "",
  field_value: "",
});

/**
 * Initialize clean workflow form state with blank ID until live auto-ID loads.
 */
const get_default_form_state = (workflow_key, generated_ref = "") => {
  const today = get_today_iso_date();
  const now_dt = get_now_datetime_local();

  if (workflow_key === "vehicle_entry") {
    return {
      gate_entry_no: generated_ref,
      movement_type: "Inward",
      vehicle_number: "",
      driver_name: "",
      driver_phone: "",
      purpose: "",
      department_name: "Stores / Inward",
      entry_time: now_dt,
      exit_time: "",
      status: "registered",
      notes: "",
    };
  }
  if (workflow_key === "material_inwards") {
    return {
      inward_no: generated_ref,
      gate_entry_no: "",
      supplier_name: "",
      dc_invoice_number: "",
      dc_invoice_date: today,
      vehicle_number: "",
      driver_name: "",
      materials: [
        { row_id: create_opaque_id("mat"), material_name: "", quantity: "", unit: "Nos", packages: "" },
      ],
      verified_by: "",
      exit_time: "",
      status: "pending_verification",
      notes: "",
    };
  }
  if (workflow_key === "returnable_gate_pass") {
    return {
      pass_type: "returnable",
      pass_number: generated_ref,
      gate_entry_no: "",
      issued_to: "",
      department_name: "Stores / Dispatch",
      purpose: "",
      expected_return_date: today,
      vehicle_number: "",
      materials: [
        { row_id: create_opaque_id("rgp"), material_name: "", quantity: "", unit: "Nos", returned_qty: "0" },
      ],
      approval_status: "awaiting_approval",
      approved_by: "",
      outward_time: "",
      status: "awaiting_approval",
      notes: "",
    };
  }
  if (workflow_key === "egg_purchasing") {
    return {
      inward_no: generated_ref,
      gate_entry_no: "",
      supplier_name: "",
      vehicle_number: "",
      driver_name: "",
      driver_phone: "",
      egg_type: "Table Eggs - White",
      quantity_unit: "Trays",
      expected_quantity: "",
      inward_quantity: "",
      receiving_team: "Egg Receiving Team",
      verified_by: "",
      exit_time: "",
      status: "pending_verification",
      notes: "",
    };
  }
  return {
    target_category_key: "manual_entries",
    reference_number: generated_ref,
    document_title: "",
    entry_date: today,
    department_name: "Manual Entry",
    status: "approved",
    custom_rows: [
      create_empty_custom_row(),
      create_empty_custom_row(),
      create_empty_custom_row(),
    ],
  };
};

/**
 * Remove internal React row_id keys before persisting or previewing JSON.
 */
const strip_material_row_ids = (materials_list = []) =>
  materials_list
    .filter((row) => String(row.material_name || "").trim())
    .map((row_item) => {
      const clean_row = { ...row_item };
      delete clean_row.row_id;
      return clean_row;
    });

const fetch_next_ref_safe = async (prefix) => {
  try {
    const res = await get_next_reference_number(prefix);
    return res.reference_number;
  } catch {
    // Never invent a number: leave it blank so the bridge assigns it on save
    return "";
  }
};

const apply_ref_to_form = (workflow_key, previous_data, next_ref) => {
  if (workflow_key === "vehicle_entry") {
    return { ...previous_data, gate_entry_no: next_ref };
  }
  if (workflow_key === "material_inwards" || workflow_key === "egg_purchasing") {
    return { ...previous_data, inward_no: next_ref };
  }
  if (workflow_key === "returnable_gate_pass") {
    return { ...previous_data, pass_number: next_ref };
  }
  return { ...previous_data, reference_number: next_ref };
};

const get_active_id_value = (workflow_key, form_data) => {
  if (workflow_key === "vehicle_entry") return form_data.gate_entry_no || "";
  if (workflow_key === "material_inwards" || workflow_key === "egg_purchasing") {
    return form_data.inward_no || "";
  }
  if (workflow_key === "returnable_gate_pass") return form_data.pass_number || "";
  return form_data.reference_number || "";
};

export default function ManualEntry() {
  const navigate_to = useNavigate();
  const [search_params, set_search_params] = useSearchParams();
  const { show_toast, is_gate_security } = useAppContext();

  const initial_tab = useMemo(() => {
    const requested = search_params.get("tab") || "vehicle_entry";
    return MANUAL_WORKFLOW_TABS.some((tab) => tab.key === requested)
      ? requested
      : "vehicle_entry";
  }, [search_params]);

  const [active_tab, set_active_tab] = useState(initial_tab);
  const [form_data, set_form_data] = useState(() => get_default_form_state(initial_tab));
  const [attached_pages, set_attached_pages] = useState([]);
  const [editing_doc, set_editing_doc] = useState(null);
  const [field_errors, set_field_errors] = useState({});
  const [is_id_locked, set_is_id_locked] = useState(true);
  const [is_generating_id, set_is_generating_id] = useState(true);
  const [is_generating_sge, set_is_generating_sge] = useState(false);
  const [is_saving, set_is_saving] = useState(false);
  const [last_saved_doc, set_last_saved_doc] = useState(null);
  const [show_json_preview, set_show_json_preview] = useState(false);
  const [recent_search, set_recent_search] = useState("");

  const [storage_info, set_storage_info] = useState(null);
  const [unlimited_status, set_unlimited_status] = useState(null);
  const [cloud_summary, set_cloud_summary] = useState(null);
  const [recent_records, set_recent_records] = useState([]);
  const [vehicle_entries, set_vehicle_entries] = useState([]);
  const [return_alerts, set_return_alerts] = useState([]);
  const [is_loading_records, set_is_loading_records] = useState(false);

  const clear_field_error = (field_key) => {
    set_field_errors((previous_errors) => {
      if (Object.keys(previous_errors).length === 0) return previous_errors;
      const next_errors = { ...previous_errors };
      if (field_key.endsWith(".")) {
        Object.keys(next_errors).forEach((key_name) => {
          if (key_name.startsWith(field_key)) {
            delete next_errors[key_name];
          }
        });
      } else {
        delete next_errors[field_key];
      }
      return next_errors;
    });
  };

  const active_tab_meta = useMemo(
    () => MANUAL_WORKFLOW_TABS.find((item) => item.key === active_tab) || MANUAL_WORKFLOW_TABS[0],
    [active_tab]
  );

  const is_non_returnable_pass =
    active_tab === "returnable_gate_pass" && form_data.pass_type === "non_returnable";

  const effective_category_key =
    active_tab === "manual_entries"
      ? form_data.target_category_key || "manual_entries"
      : is_non_returnable_pass
        ? "material_outwards_non_returnable"
        : active_tab_meta.category_key;

  const active_ref_prefix = is_non_returnable_pass ? "NRGP" : active_tab_meta.reference_prefix;

  const target_folder_path = useMemo(
    () =>
      get_category_folder_path(
        effective_category_key,
        storage_info?.storage_root,
        get_today_iso_date()
      ),
    [effective_category_key, storage_info?.storage_root]
  );

  const active_id_value = get_active_id_value(active_tab, form_data);

  // Build live JSON preview & snapshot matching ocr.json format
  const snapshot_data = useMemo(() => {
    if (active_tab === "manual_entries") {
      const pairs = {};
      (form_data.custom_rows || []).forEach((row_item) => {
        const clean_key = String(row_item.field_key || "").trim();
        if (clean_key) {
          pairs[clean_key] = row_item.field_value;
        }
      });
      return build_snapshot_from_fields(pairs);
    }
    const clean_workflow = { ...form_data };
    if (Array.isArray(clean_workflow.materials)) {
      clean_workflow.materials = strip_material_row_ids(clean_workflow.materials);
    }
    return build_snapshot_from_fields(clean_workflow);
  }, [active_tab, form_data]);

  const fetch_tab_recent_records = async (tab_key) => {
    if (tab_key === "returnable_gate_pass") {
      const [rgp_list, nrgp_list] = await Promise.all([
        search_documents({ category_key: "returnable_gate_pass" }).catch(() => ({ documents: [] })),
        search_documents({ category_key: "material_outwards_non_returnable" }).catch(() => ({
          documents: [],
        })),
      ]);
      const combined = [...(rgp_list.documents || []), ...(nrgp_list.documents || [])];
      combined.sort(
        (a, b) =>
          new Date(b.scan_date || b.updated_at || 0).getTime() -
          new Date(a.scan_date || a.updated_at || 0).getTime()
      );
      return combined.slice(0, 25);
    }
    const docs_res = await search_documents({ category_key: tab_key }).catch(() => ({
      documents: [],
    }));
    return (docs_res.documents || []).slice(0, 25);
  };

  const refresh_sidebar_data = async (tab_key = active_tab) => {
    set_is_loading_records(true);
    try {
      const [info_res, recent_list, ve_res, rgp_res, uocr_res, cloud_res] = await Promise.all([
        get_local_storage_info().catch(() => null),
        fetch_tab_recent_records(tab_key),
        search_documents({ category_key: "vehicle_entry" }).catch(() => ({ documents: [] })),
        search_documents({ category_key: "returnable_gate_pass" }).catch(() => ({ documents: [] })),
        get_unlimited_ocr_status().catch(() => null),
        is_firebase_sync_enabled() ? get_firestore_dashboard_summary().catch(() => null) : Promise.resolve(null),
      ]);
      set_storage_info(info_res);
      set_unlimited_status(uocr_res);
      if (cloud_res) set_cloud_summary(cloud_res);
      set_recent_records(recent_list);
      set_vehicle_entries((ve_res.documents || []).slice(0, 25));
      set_return_alerts(
        (rgp_res.documents || []).filter(
          (item) => item.return_alert === "overdue" || item.return_alert === "due_soon"
        )
      );
    } finally {
      set_is_loading_records(false);
    }
  };

  // Load next sequential unique ID (+ SGE Gate Entry No.) & live sidebar data on tab change
  useEffect(() => {
    let is_cancelled = false;
    const needs_sge_auto =
      active_tab !== "vehicle_entry" && active_tab !== "manual_entries";
    const init = async () => {
      set_is_generating_id(true);
      if (needs_sge_auto) set_is_generating_sge(true);
      const [next_ref, next_sge, info_res, recent_list, ve_res, rgp_res, uocr_res, cloud_res] =
        await Promise.all([
          fetch_next_ref_safe(active_ref_prefix),
          needs_sge_auto ? fetch_next_ref_safe("SGE") : Promise.resolve(""),
          get_local_storage_info().catch(() => null),
          fetch_tab_recent_records(active_tab),
          search_documents({ category_key: "vehicle_entry" }).catch(() => ({ documents: [] })),
          search_documents({ category_key: "returnable_gate_pass" }).catch(() => ({
            documents: [],
          })),
          get_unlimited_ocr_status().catch(() => null),
          is_firebase_sync_enabled() ? get_firestore_dashboard_summary().catch(() => null) : Promise.resolve(null),
        ]);
      if (is_cancelled) return;
      set_storage_info(info_res);
      set_unlimited_status(uocr_res);
      if (cloud_res) set_cloud_summary(cloud_res);
      set_recent_records(recent_list);
      set_vehicle_entries((ve_res.documents || []).slice(0, 25));
      set_return_alerts(
        (rgp_res.documents || []).filter(
          (item) => item.return_alert === "overdue" || item.return_alert === "due_soon"
        )
      );
      set_form_data((previous_data) => {
        if (editing_doc) return previous_data;
        const with_main = apply_ref_to_form(active_tab, previous_data, next_ref);
        if (needs_sge_auto && next_sge && !String(with_main.gate_entry_no || "").trim()) {
          return { ...with_main, gate_entry_no: next_sge };
        }
        return with_main;
      });
      set_is_generating_id(false);
      set_is_generating_sge(false);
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
    // Only re-run when active tab changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active_tab]);

  const switch_tab = async (next_tab_key, prefill_data = null) => {
    const next_meta =
      MANUAL_WORKFLOW_TABS.find((item) => item.key === next_tab_key) || MANUAL_WORKFLOW_TABS[0];
    const needs_sge_auto =
      next_tab_key !== "vehicle_entry" &&
      next_tab_key !== "manual_entries" &&
      !String(prefill_data?.gate_entry_no || "").trim();
    set_active_tab(next_tab_key);
    set_search_params({ tab: next_tab_key });
    set_editing_doc(null);
    set_attached_pages([]);
    set_field_errors({});
    set_is_id_locked(true);
    set_is_generating_id(true);
    if (needs_sge_auto) set_is_generating_sge(true);
    set_recent_search("");
    const fresh_form = get_default_form_state(next_tab_key, "");
    set_form_data(prefill_data ? { ...fresh_form, ...prefill_data } : fresh_form);

    const [generated_ref, generated_sge] = await Promise.all([
      fetch_next_ref_safe(next_meta.reference_prefix),
      needs_sge_auto ? fetch_next_ref_safe("SGE") : Promise.resolve(""),
    ]);
    set_form_data((prev) => {
      const with_main = apply_ref_to_form(next_tab_key, prev, generated_ref);
      if (needs_sge_auto && generated_sge && !String(with_main.gate_entry_no || "").trim()) {
        return { ...with_main, gate_entry_no: generated_sge };
      }
      return with_main;
    });
    set_is_generating_id(false);
    set_is_generating_sge(false);
  };

  const handle_regenerate_id = async () => {
    if (editing_doc) {
      return;
    }
    set_is_generating_id(true);
    const next_ref = await fetch_next_ref_safe(active_ref_prefix);
    set_form_data((prev) => apply_ref_to_form(active_tab, prev, next_ref));
    set_is_generating_id(false);
    clear_field_error("gate_entry_no");
    clear_field_error("inward_no");
    show_toast(
      next_ref ? `Auto-generated ${next_ref}` : "Could not get a number — check the bridge and retry",
      next_ref ? "success" : "error"
    );
  };

  const handle_change_pass_type = async (next_pass_type) => {
    if (editing_doc || form_data.pass_type === next_pass_type) {
      return;
    }
    const next_prefix = next_pass_type === "non_returnable" ? "NRGP" : "RGP";
    set_field_errors((prev) => {
      const cleaned = { ...prev };
      delete cleaned.expected_return_date;
      Object.keys(cleaned).forEach((key_name) => {
        if (key_name.endsWith(".returned_qty")) {
          delete cleaned[key_name];
        }
      });
      return cleaned;
    });
    set_form_data((prev) => ({
      ...prev,
      pass_type: next_pass_type,
      status:
        next_pass_type === "non_returnable" &&
        ["partial", "returned", "overdue"].includes(prev.status)
          ? "awaiting_approval"
          : prev.status,
    }));
    set_is_generating_id(true);
    const next_pass_no = await fetch_next_ref_safe(next_prefix);
    set_form_data((prev) =>
      prev.pass_type === next_pass_type ? { ...prev, pass_number: next_pass_no } : prev
    );
    set_is_generating_id(false);
    show_toast(
      next_pass_type === "non_returnable"
        ? `Switched to Non-Returnable Gate Pass (${next_pass_no || "number assigned on save"})`
        : `Switched to Returnable Gate Pass (${next_pass_no || "number assigned on save"})`,
      "info"
    );
  };

  const handle_generate_gate_entry_no = async () => {
    set_is_generating_sge(true);
    const next_sge = await fetch_next_ref_safe("SGE");
    set_is_generating_sge(false);
    if (!next_sge) {
      show_toast("Could not get a number — check the bridge and retry", "error");
      return;
    }
    set_form_data((prev) => ({ ...prev, gate_entry_no: next_sge }));
    clear_field_error("gate_entry_no");
    show_toast(`Auto-generated Gate Entry No. ${next_sge}`, "success");
  };

  const handle_reset_form = async () => {
    const needs_sge_auto =
      active_tab !== "vehicle_entry" && active_tab !== "manual_entries";
    set_editing_doc(null);
    set_attached_pages([]);
    set_field_errors({});
    set_is_id_locked(true);
    set_is_generating_id(true);
    if (needs_sge_auto) set_is_generating_sge(true);
    const keep_pass_type =
      active_tab === "returnable_gate_pass" ? form_data.pass_type || "returnable" : "";
    const reset_prefix =
      keep_pass_type === "non_returnable" ? "NRGP" : active_tab_meta.reference_prefix;
    const default_state = get_default_form_state(active_tab, "");
    set_form_data(keep_pass_type ? { ...default_state, pass_type: keep_pass_type } : default_state);
    const [generated_ref, generated_sge] = await Promise.all([
      fetch_next_ref_safe(reset_prefix),
      needs_sge_auto ? fetch_next_ref_safe("SGE") : Promise.resolve(""),
    ]);
    set_form_data((prev) => {
      const with_main = apply_ref_to_form(active_tab, prev, generated_ref);
      if (needs_sge_auto && generated_sge) {
        return { ...with_main, gate_entry_no: generated_sge };
      }
      return with_main;
    });
    set_is_generating_id(false);
    set_is_generating_sge(false);
  };

  /**
   * Auto-fill vehicle & driver details when user selects an existing SGE gate entry.
   */
  const handle_select_gate_entry = (selected_sge) => {
    const clean_code = String(selected_sge || "").trim().toUpperCase();
    if (!clean_code) return;
    const matched = vehicle_entries.find(
      (entry_item) => String(entry_item.reference_number || "").toUpperCase() === clean_code
    );
    if (!matched?.workflow_data) return;
    const wf = matched.workflow_data;
    set_form_data((prev) => ({
      ...prev,
      gate_entry_no: matched.reference_number,
      vehicle_number: wf.vehicle_number || prev.vehicle_number || "",
      ...(active_tab === "material_inwards" || active_tab === "egg_purchasing"
        ? { driver_name: wf.driver_name || prev.driver_name || "" }
        : {}),
      ...(active_tab === "egg_purchasing"
        ? { driver_phone: wf.driver_phone || prev.driver_phone || "" }
        : {}),
    }));
    clear_field_error("vehicle_number");
    clear_field_error("driver_name");
    clear_field_error("driver_phone");
    show_toast(`Auto-filled details from ${matched.reference_number}`, "info");
  };

  const resolve_reference_and_title = () => {
    const fallback_id = active_id_value || "AUTO";
    if (active_tab === "vehicle_entry") {
      return {
        reference_number: fallback_id,
        document_title: `${form_data.movement_type || "Entry"} · ${form_data.vehicle_number || "Vehicle"} — ${form_data.driver_name || ""}`.trim(),
        department_name: form_data.department_name || "Security / Gate",
        processing_status: form_data.status || "registered",
      };
    }
    if (active_tab === "material_inwards") {
      return {
        reference_number: fallback_id,
        document_title: `${form_data.supplier_name || "Supplier"} — DC/Inv ${form_data.dc_invoice_number || ""}`.trim(),
        department_name: "Stores / Inward",
        processing_status: form_data.status || "pending_verification",
      };
    }
    if (active_tab === "returnable_gate_pass") {
      const pass_label =
        form_data.pass_type === "non_returnable" ? "Non-Returnable" : "Returnable";
      return {
        reference_number: fallback_id,
        document_title: `${form_data.issued_to || "Party"} — ${form_data.purpose || pass_label}`.trim(),
        department_name: form_data.department_name || "Stores / Dispatch",
        processing_status: form_data.status || "awaiting_approval",
      };
    }
    if (active_tab === "egg_purchasing") {
      return {
        reference_number: fallback_id,
        document_title: `${form_data.supplier_name || "Egg Supplier"} — ${form_data.vehicle_number || ""}`.trim(),
        department_name: form_data.receiving_team || "Egg Receiving Team",
        processing_status: form_data.status || "pending_verification",
      };
    }
    return {
      reference_number: fallback_id,
      document_title: form_data.document_title || "Manual Entry",
      department_name: form_data.department_name || "Manual Entry",
      processing_status: form_data.status || "approved",
    };
  };

  const handle_save = async (reset_after = false) => {
    const validation = validate_workflow_fields(active_tab, form_data, {
      is_editing: Boolean(editing_doc),
    });
    if (!validation.is_valid) {
      set_field_errors(validation.field_errors);
      show_toast(
        `Fix ${validation.error_list.length} validation issue(s): ${validation.first_error}`,
        "error"
      );
      const first_key = Object.keys(validation.field_errors)[0];
      if (first_key) {
        const target_el = document.querySelector(`[data-field-key="${first_key}"]`);
        if (target_el) {
          target_el.scrollIntoView({ behavior: "smooth", block: "center" });
          target_el.focus?.();
        }
      }
      return;
    }
    set_field_errors({});

    set_is_saving(true);
    try {
      const category_meta = get_category_meta(effective_category_key);
      const header_meta = resolve_reference_and_title();
      const prepared_pages =
        attached_pages.length > 0 ? await prepare_pages_for_storage(attached_pages) : [];
      if (prepared_pages.length > 0) {
        set_attached_pages(prepared_pages);
      }
      const workflow_data_clean =
        active_tab === "manual_entries"
          ? { entry_date: form_data.entry_date }
          : {
              ...form_data,
              materials: Array.isArray(form_data.materials)
                ? strip_material_row_ids(form_data.materials)
                : undefined,
            };

      const payload = {
        reference_number: header_meta.reference_number,
        document_title: header_meta.document_title,
        category_key: category_meta.category_key,
        category_name: category_meta.category_name,
        folder_name: category_meta.folder_name,
        entry_source: "manual",
        workflow_type: active_tab,
        workflow_data: workflow_data_clean,
        department_name: header_meta.department_name,
        processing_status: header_meta.processing_status,
        page_count: prepared_pages.length,
        pages: prepared_pages,
        extracted_fields: snapshot_data.ocr_json,
        ocr_json: snapshot_data.ocr_json,
        ocr_table: snapshot_data.ocr_table,
        extracted_text: snapshot_data.extracted_text,
        uploaded_by_label: active_tab_meta.title,
      };

      let saved_record;
      if (editing_doc) {
        saved_record = await update_extracted_fields(editing_doc.document_id, {
          ...payload,
          audit_history: [
            ...(editing_doc.audit_history || []),
            {
              event_time: new Date().toLocaleString(),
              event_text: `Updated ${active_tab_meta.short_title} (status: ${header_meta.processing_status})`,
            },
          ],
        });
        show_toast(`Updated ${saved_record.reference_number}`, "success");
      } else {
        saved_record = await save_document(payload);
        if (saved_record.using_mock) {
          show_toast("Bridge offline — saved in memory only (not on D: drive)", "error");
        } else if (saved_record.auto_id_reassigned) {
          show_toast(
            `Saved with fresh ID ${saved_record.reference_number} (previous ID already existed)`,
            "info"
          );
        } else {
          show_toast(
            `Saved ${saved_record.reference_number} to ${category_meta.folder_name}`,
            "success"
          );
        }
      }

      set_last_saved_doc(saved_record);
      await refresh_sidebar_data(active_tab);
      if (reset_after) {
        await handle_reset_form();
      } else {
        set_editing_doc(saved_record);
        set_form_data((prev) => apply_ref_to_form(active_tab, prev, saved_record.reference_number));
      }
    } catch (error_data) {
      logError("Workflow save failed", { error_message: error_data.message });
      show_toast(error_data.message || "Failed to save entry", "error");
    } finally {
      set_is_saving(false);
    }
  };

  const handle_load_record = async (record_item) => {
    try {
      const full_doc = await get_document_by_id(record_item.document_id);
      set_editing_doc(full_doc);
      set_attached_pages(full_doc.pages || []);
      set_field_errors({});
      set_is_id_locked(true);
      if (active_tab === "manual_entries") {
        const custom_rows = Object.entries(full_doc.ocr_json || full_doc.extracted_fields || {}).map(
          ([field_key, field_value]) => ({
            row_id: create_opaque_id("row"),
            field_key,
            field_value: String(field_value ?? ""),
          })
        );
        set_form_data({
          target_category_key: full_doc.category_key || "manual_entries",
          reference_number: full_doc.reference_number,
          document_title: full_doc.document_title,
          entry_date: String(full_doc.scan_date || "").slice(0, 10) || get_today_iso_date(),
          department_name: full_doc.department_name || "Manual Entry",
          status: full_doc.processing_status || "approved",
          custom_rows: custom_rows.length ? custom_rows : [create_empty_custom_row()],
        });
      } else {
        const loaded_wf = full_doc.workflow_data || {};
        const hydrated_materials = Array.isArray(loaded_wf.materials)
          ? loaded_wf.materials.map((row_item) => ({
              ...row_item,
              row_id: row_item.row_id || create_opaque_id("row"),
            }))
          : undefined;
        set_form_data({
          ...get_default_form_state(active_tab, full_doc.reference_number),
          ...loaded_wf,
          ...(active_tab === "returnable_gate_pass"
            ? {
                pass_type:
                  loaded_wf.pass_type ||
                  (full_doc.category_key === "material_outwards_non_returnable"
                    ? "non_returnable"
                    : "returnable"),
              }
            : {}),
          ...(hydrated_materials ? { materials: hydrated_materials } : {}),
          status: full_doc.processing_status || loaded_wf.status || "draft",
        });
      }
      show_toast(`Loaded ${full_doc.reference_number}`, "info");
    } catch (error_data) {
      show_toast(error_data.message || "Failed to load record", "error");
    }
  };

  /**
   * Execute 1-click workflow transitions directly on a saved D-drive record.
   */
  const handle_quick_transition = async (record_item, updates, audit_label) => {
    try {
      const next_workflow_data = {
        ...(record_item.workflow_data || {}),
        ...(updates.workflow_patch || {}),
        status: updates.processing_status,
      };
      const next_snapshot = build_snapshot_from_fields(next_workflow_data);
      const updated = await update_extracted_fields(record_item.document_id, {
        processing_status: updates.processing_status,
        workflow_data: next_workflow_data,
        ocr_json: next_snapshot.ocr_json,
        extracted_fields: next_snapshot.ocr_json,
        ocr_table: next_snapshot.ocr_table,
        extracted_text: next_snapshot.extracted_text,
        audit_history: [
          ...(record_item.audit_history || []),
          {
            event_time: new Date().toLocaleString(),
            event_text: audit_label,
          },
        ],
      });
      show_toast(`${record_item.reference_number}: ${audit_label}`, "success");
      if (editing_doc?.document_id === updated.document_id) {
        set_editing_doc(updated);
        set_form_data((prev) => ({
          ...prev,
          ...(updates.workflow_patch || {}),
          status: updates.processing_status,
        }));
      }
      await refresh_sidebar_data(active_tab);
    } catch (error_data) {
      show_toast(error_data.message || "Action failed", "error");
    }
  };

  const handle_proceed_from_vehicle = async (record_item, target_tab_key) => {
    const wf = record_item.workflow_data || {};
    await switch_tab(target_tab_key, {
      gate_entry_no: wf.gate_entry_no || record_item.reference_number,
      vehicle_number: wf.vehicle_number || "",
      driver_name: wf.driver_name || "",
      driver_phone: wf.driver_phone || "",
    });
    show_toast(`Linked ${wf.gate_entry_no || record_item.reference_number}`, "info");
  };

  const handle_open_folder = async (category_key = effective_category_key) => {
    try {
      await open_local_folder({ category_key });
    } catch {
      show_toast("Bridge offline — cannot open D: folder", "error");
    }
  };

  const filtered_recent_records = useMemo(() => {
    const query = recent_search.trim().toLowerCase();
    if (!query) return recent_records;
    return recent_records.filter(
      (item) =>
        String(item.reference_number || "").toLowerCase().includes(query) ||
        String(item.document_title || "").toLowerCase().includes(query) ||
        String(item.processing_status || "").toLowerCase().includes(query)
    );
  }, [recent_records, recent_search]);

  const scan_context = {
    category_key: effective_category_key,
    reference_number: active_id_value || active_tab_meta.reference_prefix || "SCAN",
    document_id: editing_doc?.document_id || "",
    on_toast: show_toast,
    on_persist_pages: async (next_pages) => {
      if (!editing_doc?.document_id) return null;
      const prepared_pages = await prepare_pages_for_storage(next_pages);
      const updated_doc = await update_extracted_fields(editing_doc.document_id, {
        pages: prepared_pages,
        page_count: prepared_pages.length,
      });
      set_editing_doc(updated_doc);
      set_last_saved_doc(updated_doc);
      await refresh_sidebar_data(active_tab);
      return updated_doc;
    },
  };

  const count_map = {};
  (storage_info?.categories || []).forEach((item) => {
    count_map[item.category_key] = item.document_count || 0;
  });

  const active_step_index = get_workflow_active_step(active_tab, form_data.status);
  const overdue_count = return_alerts.filter((item) => item.return_alert === "overdue").length;
  const save_mode_label =
    storage_info?.storage_mode === "mysql"
      ? "MySQL (Docker)"
      : storage_info?.storage_mode === "sqlite"
        ? "SQLite Only"
        : storage_info?.storage_mode === "folder"
          ? "D: Folder Only"
          : "D: Folder + SQLite";

  return (
    <div>
      <PageHeader
        title_text="Manual Entry"
        subtitle_text="Structured gate & inward entries with auto-generated unique IDs"
        actions_slot={
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <Button
              variant="secondary"
              icon={FolderOpen}
              class_name="w-full sm:w-auto"
              onClick={() => handle_open_folder()}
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
            <Button
              icon={Save}
              is_loading={is_saving}
              class_name="col-span-2 w-full sm:col-span-1 sm:w-auto"
              onClick={() => handle_save(false)}
            >
              {editing_doc ? "Update Entry" : "Save Entry"}
            </Button>
          </div>
        }
      />

      {/* Returnable Gate Pass auto overdue/due-soon alert banner */}
      {return_alerts.length > 0 ? (
        <section className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-orange-200 bg-orange-50 px-4 py-3 text-sm text-orange-900">
          <div className="flex items-center gap-2.5">
            <AlertTriangle size={18} className="shrink-0 text-orange-600" />
            <span>
              <strong>{return_alerts.length}</strong> returnable gate pass alert(s)
              {overdue_count > 0 ? ` — ${overdue_count} overdue` : " — due within 2 days"}.
            </span>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => switch_tab("returnable_gate_pass")}
          >
            Review Passes
          </Button>
        </section>
      ) : null}

      {/* Clean 5-tab workflow selector cards (horizontal snap-scroll on mobile) */}
      <section className="mb-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto pb-2 sm:mb-5 sm:grid sm:grid-cols-2 sm:gap-3 sm:overflow-visible sm:pb-0 lg:grid-cols-3 xl:grid-cols-5">
        {MANUAL_WORKFLOW_TABS.map((tab_item) => {
          const IconComp = WORKFLOW_ICONS[tab_item.key] || FilePenLine;
          const is_active = active_tab === tab_item.key;
          const doc_count = count_map[tab_item.category_key] || 0;
          return (
            <button
              key={tab_item.key}
              type="button"
              onClick={() => switch_tab(tab_item.key)}
              className={`group flex min-w-[210px] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border bg-white text-left shadow-sm transition sm:min-w-0 sm:shrink ${
                is_active
                  ? tab_item.active_ring_class
                  : "border-slate-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow"
              }`}
            >
              <div
                className={`flex items-center justify-between gap-2 bg-gradient-to-r px-3.5 py-2.5 text-white ${tab_item.header_class}`}
              >
                <span className="inline-flex min-w-0 items-center gap-2 text-xs font-semibold">
                  <IconComp size={15} className="shrink-0" />
                  <span className="truncate">
                    {tab_item.number_label}. {tab_item.short_title}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-white/25 px-2 py-0.5 text-[11px] font-semibold tabular-nums">
                  {doc_count}
                </span>
              </div>
              <div className="flex flex-1 items-center justify-between gap-2 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-slate-800">{tab_item.title}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {tab_item.key === "returnable_gate_pass" && overdue_count > 0
                      ? `${overdue_count} overdue return(s)`
                      : `${tab_item.steps.length} steps`}
                  </p>
                </div>
                <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                  {tab_item.reference_prefix}
                </span>
              </div>
            </button>
          );
        })}
      </section>

      {/* Main form (8 cols) + right panel (4 cols) */}
      <div className="grid gap-6 xl:grid-cols-12">
        <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm xl:col-span-8">
          {/* Auto-ID & Save Mode Header Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-3.5 py-3.5 sm:px-5 sm:py-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                    editing_doc
                      ? "bg-amber-100 text-amber-800"
                      : "bg-blue-600 text-white"
                  }`}
                >
                  {editing_doc ? "Editing Record" : "Auto ID"}
                </span>
                <span className="font-mono text-lg font-bold tracking-tight text-slate-900">
                  {is_generating_id ? "Generating..." : active_id_value || "—"}
                </span>
                {is_gate_security ? (
                  <span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200">
                    {save_mode_label}
                  </span>
                ) : (
                  <Link
                    to="/settings"
                    className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100"
                    title="Change local save mode in Settings"
                  >
                    {save_mode_label}
                  </Link>
                )}
                {is_gate_security ? (
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
                      unlimited_status?.online
                        ? "bg-indigo-50 text-indigo-700 ring-indigo-200"
                        : "bg-amber-50 text-amber-800 ring-amber-200"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        unlimited_status?.online ? "bg-emerald-500" : "bg-amber-500"
                      }`}
                    />
                    {unlimited_status?.online ? "Unlimited-OCR Online" : "Unlimited-OCR Offline"}
                  </span>
                ) : (
                  <Link
                    to="/settings"
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-inset transition ${
                      unlimited_status?.online
                        ? "bg-indigo-50 text-indigo-700 ring-indigo-200 hover:bg-indigo-100"
                        : "bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100"
                    }`}
                    title="Configure baidu/Unlimited-OCR server URL in Settings"
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        unlimited_status?.online ? "bg-emerald-500" : "bg-amber-500"
                      }`}
                    />
                    {unlimited_status?.online ? "Unlimited-OCR Online" : "Unlimited-OCR Offline"}
                  </Link>
                )}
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
                      title="View Firestore & FCM Dashboard count sync in Settings"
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

            <div className="flex flex-wrap items-center gap-2">
              {!editing_doc ? (
                <>
                  <button
                    type="button"
                    onClick={() => set_is_id_locked((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                    title={is_id_locked ? "Unlock to edit ID manually" : "Lock auto-generated ID"}
                  >
                    {is_id_locked ? <Lock size={13} /> : <Unlock size={13} />}
                    {is_id_locked ? "Locked" : "Manual ID"}
                  </button>
                  <button
                    type="button"
                    onClick={handle_regenerate_id}
                    disabled={is_generating_id}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                    title="Fetch next sequential unique ID"
                  >
                    <RefreshCw size={13} className={is_generating_id ? "animate-spin" : ""} />
                    Next ID
                  </button>
                </>
              ) : (
                <>
                  {(editing_doc.page_count || 0) > 0 ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Server}
                      onClick={() =>
                        navigate_to(
                          `/ocr-processing?doc_id=${editing_doc.document_id}&engine=unlimited_ocr`
                        )
                      }
                    >
                      Unlimited-OCR
                    </Button>
                  ) : null}
                  <Button size="sm" variant="secondary" icon={Plus} onClick={handle_reset_form}>
                    New Entry
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Compact connected Step Progress Rail */}
          <div className="border-b border-slate-100 px-3.5 py-3 sm:px-5">
            <div className="flex flex-col gap-1 text-[11px] text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
              <span className="font-semibold uppercase tracking-wide text-slate-600">
                {active_tab_meta.title}
              </span>
              <span>
                Step {Math.min(active_step_index + 1, active_tab_meta.steps.length)} of{" "}
                {active_tab_meta.steps.length}:{" "}
                <strong className="text-slate-700">
                  {active_tab_meta.steps[active_step_index] || active_tab_meta.steps[0]}
                </strong>
              </span>
            </div>
            <div className="mt-2.5 flex items-center gap-1.5">
              {active_tab_meta.steps.map((step_text, step_idx) => {
                const is_done = step_idx <= active_step_index;
                return (
                  <div
                    key={step_text}
                    title={`${step_idx + 1}. ${step_text}`}
                    className={`h-1.5 flex-1 rounded-full transition ${
                      is_done ? active_tab_meta.dot_class : "bg-slate-200"
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <div className="p-3.5 sm:p-5">
            {/* Inline validation summary banner */}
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
                    <li key={`err_${idx}`}>{msg}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {active_tab === "vehicle_entry" ? (
              <VehicleEntryForm
                form_data={form_data}
                on_change={set_form_data}
                errors={field_errors}
                on_clear_error={clear_field_error}
                on_refresh_gate_no={handle_regenerate_id}
                is_id_locked={is_id_locked || Boolean(editing_doc)}
                is_generating_id={is_generating_id}
                pages={attached_pages}
                on_pages_change={set_attached_pages}
                on_attachment_error={(msg) => show_toast(msg, "error")}
                scan_context={scan_context}
              />
            ) : active_tab === "material_inwards" ? (
              <MaterialInwardForm
                form_data={form_data}
                on_change={set_form_data}
                errors={field_errors}
                on_clear_error={clear_field_error}
                is_id_locked={is_id_locked || Boolean(editing_doc)}
                is_generating_id={is_generating_id}
                is_generating_sge={is_generating_sge}
                on_generate_gate_entry_no={handle_generate_gate_entry_no}
                vehicle_entries={vehicle_entries}
                on_select_gate_entry={handle_select_gate_entry}
                pages={attached_pages}
                on_pages_change={set_attached_pages}
                on_attachment_error={(msg) => show_toast(msg, "error")}
                scan_context={scan_context}
              />
            ) : active_tab === "returnable_gate_pass" ? (
              <ReturnableGatePassForm
                form_data={form_data}
                on_change={set_form_data}
                errors={field_errors}
                on_clear_error={clear_field_error}
                is_id_locked={is_id_locked || Boolean(editing_doc)}
                is_generating_id={is_generating_id}
                is_generating_sge={is_generating_sge}
                on_generate_gate_entry_no={handle_generate_gate_entry_no}
                on_change_pass_type={handle_change_pass_type}
                is_editing={Boolean(editing_doc)}
                vehicle_entries={vehicle_entries}
                on_select_gate_entry={handle_select_gate_entry}
                pages={attached_pages}
                on_pages_change={set_attached_pages}
                on_attachment_error={(msg) => show_toast(msg, "error")}
                scan_context={scan_context}
              />
            ) : active_tab === "egg_purchasing" ? (
              <EggInwardForm
                form_data={form_data}
                on_change={set_form_data}
                errors={field_errors}
                on_clear_error={clear_field_error}
                is_id_locked={is_id_locked || Boolean(editing_doc)}
                is_generating_id={is_generating_id}
                is_generating_sge={is_generating_sge}
                on_generate_gate_entry_no={handle_generate_gate_entry_no}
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
                    <label
                      htmlFor="custom-category"
                      className="mb-1 block text-xs font-medium text-slate-600"
                    >
                      Category / Folder
                    </label>
                    <select
                      id="custom-category"
                      className={get_input_class(false)}
                      value={form_data.target_category_key || "manual_entries"}
                      onChange={(event) => {
                        const next_key = event.target.value;
                        set_form_data((prev) => ({
                          ...prev,
                          target_category_key: next_key,
                          department_name: get_category_meta(next_key).default_department,
                        }));
                      }}
                    >
                      {DOCUMENT_CATEGORIES.map((category_item) => (
                        <option key={category_item.category_key} value={category_item.category_key}>
                          {category_item.category_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="custom-ref"
                      className="mb-1 block text-xs font-medium text-slate-600"
                    >
                      Entry ID (Auto)
                    </label>
                    <input
                      id="custom-ref"
                      readOnly={is_id_locked || Boolean(editing_doc)}
                      placeholder={is_generating_id ? "Generating..." : "MAN-0001"}
                      className={get_input_class(
                        false,
                        `bg-slate-50 font-mono font-semibold text-slate-800 ${
                          is_id_locked || editing_doc ? "cursor-not-allowed" : ""
                        }`
                      )}
                      value={form_data.reference_number || ""}
                      onChange={(event) =>
                        set_form_data((prev) => ({
                          ...prev,
                          reference_number: event.target.value.toUpperCase(),
                        }))
                      }
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="custom-title"
                      className="mb-1 block text-xs font-medium text-slate-600"
                    >
                      Entry title <span className="font-normal text-slate-400">(optional)</span>
                    </label>
                    <input
                      id="custom-title"
                      className={get_input_class(false)}
                      value={form_data.document_title || ""}
                      onChange={(event) =>
                        set_form_data((prev) => ({ ...prev, document_title: event.target.value }))
                      }
                      placeholder="e.g. Custom note"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="custom-status"
                      className="mb-1 block text-xs font-medium text-slate-600"
                    >
                      Status
                    </label>
                    <select
                      id="custom-status"
                      className={get_input_class(false)}
                      value={form_data.status || "approved"}
                      onChange={(event) =>
                        set_form_data((prev) => ({ ...prev, status: event.target.value }))
                      }
                    >
                      <option value="approved">Approved</option>
                      <option value="pending_validation">Pending Validation</option>
                      <option value="draft">Draft</option>
                    </select>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                      Free-form Key / Value Fields <span className="text-rose-500">*</span>
                    </p>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Plus}
                      onClick={() =>
                        set_form_data((prev) => ({
                          ...prev,
                          custom_rows: [...(prev.custom_rows || []), create_empty_custom_row()],
                        }))
                      }
                    >
                      Add Field
                    </Button>
                  </div>
                  <div className="space-y-2.5">
                    {(form_data.custom_rows || []).map((row_item, row_idx) => {
                      const row_err = field_errors[`custom_rows.${row_idx}.field_key`];
                      return (
                        <div key={row_item.row_id}>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
                            <input
                              data-field-key={`custom_rows.${row_idx}.field_key`}
                              className={get_input_class(Boolean(row_err))}
                              placeholder={`Field name ${row_idx + 1}`}
                              value={row_item.field_key}
                              onChange={(event) => {
                                clear_field_error(`custom_rows.${row_idx}.field_key`);
                                set_form_data((prev) => ({
                                  ...prev,
                                  custom_rows: (prev.custom_rows || []).map((item) =>
                                    item.row_id === row_item.row_id
                                      ? { ...item, field_key: event.target.value }
                                      : item
                                  ),
                                }));
                              }}
                            />
                            <input
                              className={get_input_class(false)}
                              placeholder="Value"
                              value={row_item.field_value}
                              onChange={(event) =>
                                set_form_data((prev) => ({
                                  ...prev,
                                  custom_rows: (prev.custom_rows || []).map((item) =>
                                    item.row_id === row_item.row_id
                                      ? { ...item, field_value: event.target.value }
                                      : item
                                  ),
                                }))
                              }
                            />
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={Trash2}
                              onClick={() => {
                                clear_field_error("custom_rows.");
                                set_form_data((prev) => {
                                  const next_rows = (prev.custom_rows || []).filter(
                                    (item) => item.row_id !== row_item.row_id
                                  );
                                  return {
                                    ...prev,
                                    custom_rows: next_rows.length
                                      ? next_rows
                                      : [create_empty_custom_row()],
                                  };
                                });
                              }}
                            >
                              Remove
                            </Button>
                          </div>
                          {row_err ? (
                            <p className="mt-1 text-[11px] font-medium text-rose-600">{row_err}</p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <AttachmentPicker
                  label_text="Scan / upload supporting document (optional)"
                  pages={attached_pages}
                  on_change={set_attached_pages}
                  on_error={(msg) => show_toast(msg, "error")}
                  scan_context={scan_context}
                />
              </div>
            )}
          </div>

          {/* Clean aligned Form Footer */}
          <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50/70 px-3.5 py-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5">
            <span className="text-xs text-slate-500">
              <span className="text-rose-500">*</span> Required fields · Unique IDs auto-assigned on save
            </span>
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
              <Button
                variant="ghost"
                class_name="min-h-[42px] w-full sm:min-h-0 sm:w-auto"
                onClick={handle_reset_form}
              >
                Clear
              </Button>
              <Button
                variant="secondary"
                is_loading={is_saving}
                is_disabled={is_generating_id}
                class_name="min-h-[42px] w-full sm:min-h-0 sm:w-auto"
                onClick={() => handle_save(true)}
              >
                Save & New
              </Button>
              <Button
                icon={Save}
                is_loading={is_saving}
                is_disabled={is_generating_id}
                class_name="col-span-2 min-h-[44px] w-full sm:col-span-1 sm:min-h-0 sm:w-auto"
                onClick={() => handle_save(false)}
              >
                {editing_doc ? "Update Entry" : "Save Entry"}
              </Button>
            </div>
          </div>
        </section>

        {/* Right panel — searchable Recent Records + collapsible JSON preview */}
        <section className="min-w-0 space-y-5 xl:col-span-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Recent {active_tab_meta.short_title}
              </h2>
              <button
                type="button"
                onClick={() => refresh_sidebar_data(active_tab)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
              >
                <RefreshCw size={12} /> Refresh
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
                onChange={(event) => set_recent_search(event.target.value)}
                placeholder="Search ID, supplier, vehicle..."
                className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-base outline-none focus:border-blue-500 focus:bg-white sm:h-9 sm:text-xs"
              />
            </div>

            {is_loading_records ? (
              <p className="py-8 text-center text-xs text-slate-400">Loading records...</p>
            ) : filtered_recent_records.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-8 text-center text-xs text-slate-500">
                {recent_search.trim()
                  ? "No matching records."
                  : "No entries saved in this folder yet."}
              </p>
            ) : (
              <div className="max-h-[480px] space-y-2.5 overflow-y-auto pr-1">
                {filtered_recent_records.map((record_item) => (
                  <div
                    key={record_item.document_id}
                    className={`rounded-xl border p-3 text-xs transition ${
                      editing_doc?.document_id === record_item.document_id
                        ? "border-blue-400 bg-blue-50/50"
                        : record_item.return_alert === "overdue"
                          ? "border-rose-300 bg-rose-50/50"
                          : record_item.return_alert === "due_soon"
                            ? "border-amber-300 bg-amber-50/50"
                            : "border-slate-200 bg-slate-50/60 hover:bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-mono font-bold text-slate-900">
                            {record_item.reference_number}
                          </p>
                          {active_tab === "returnable_gate_pass" ? (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${
                                record_item.category_key === "material_outwards_non_returnable" ||
                                record_item.workflow_data?.pass_type === "non_returnable"
                                  ? "bg-rose-50 text-rose-700 ring-rose-200"
                                  : "bg-orange-50 text-orange-700 ring-orange-200"
                              }`}
                            >
                              {record_item.category_key === "material_outwards_non_returnable" ||
                              record_item.workflow_data?.pass_type === "non_returnable"
                                ? "Non-Returnable"
                                : "Returnable"}
                            </span>
                          ) : null}
                          {record_item.recognition_version === "unlimited_ocr" ||
                          record_item.markdown_text ? (
                            <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">
                              Unlimited-OCR
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-slate-600">
                          {record_item.document_title}
                        </p>
                        {record_item.return_alert === "overdue" ? (
                          <p className="mt-1 font-semibold text-rose-700">
                            Overdue {Math.abs(record_item.days_to_return || 0)}d (Due:{" "}
                            {record_item.workflow_data?.expected_return_date})
                          </p>
                        ) : record_item.return_alert === "due_soon" ? (
                          <p className="mt-1 font-semibold text-amber-700">
                            Due in {record_item.days_to_return}d (
                            {record_item.workflow_data?.expected_return_date})
                          </p>
                        ) : null}
                      </div>
                      <StatusBadge status_key={record_item.processing_status} />
                    </div>

                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handle_load_record(record_item)}
                      >
                        Edit
                      </Button>

                      {(record_item.page_count || 0) > 0 ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={Server}
                          onClick={() =>
                            navigate_to(
                              `/ocr-processing?doc_id=${record_item.document_id}&engine=unlimited_ocr`
                            )
                          }
                        >
                          Unlimited-OCR
                        </Button>
                      ) : null}

                      {active_tab === "vehicle_entry" ? (
                        <>
                          {record_item.processing_status === "awaiting_approval" ? (
                            <Button
                              size="sm"
                              variant="success"
                              icon={CheckCircle2}
                              onClick={() =>
                                handle_quick_transition(
                                  record_item,
                                  { processing_status: "registered" },
                                  "Approved & marked Registered"
                                )
                              }
                            >
                              Approve
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={ArrowRight}
                            onClick={() =>
                              handle_proceed_from_vehicle(record_item, "material_inwards")
                            }
                          >
                            Inward
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={ArrowRight}
                            onClick={() =>
                              handle_proceed_from_vehicle(record_item, "returnable_gate_pass")
                            }
                          >
                            RGP
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={ArrowRight}
                            onClick={() =>
                              handle_proceed_from_vehicle(record_item, "egg_purchasing")
                            }
                          >
                            Egg
                          </Button>
                        </>
                      ) : null}

                      {active_tab === "material_inwards" &&
                      record_item.processing_status === "pending_verification" ? (
                        <Button
                          size="sm"
                          variant="success"
                          icon={CheckCircle2}
                          onClick={() =>
                            handle_quick_transition(
                              record_item,
                              { processing_status: "verified" },
                              "Stores verified & receipt confirmed"
                            )
                          }
                        >
                          Confirm Receipt
                        </Button>
                      ) : null}

                      {active_tab === "returnable_gate_pass" ? (
                        <>
                          {record_item.processing_status === "awaiting_approval" ? (
                            <Button
                              size="sm"
                              variant="success"
                              icon={CheckCircle2}
                              onClick={() =>
                                handle_quick_transition(
                                  record_item,
                                  {
                                    processing_status: "approved",
                                    workflow_patch: { approval_status: "approved" },
                                  },
                                  "Department approved (digital)"
                                )
                              }
                            >
                              Approve
                            </Button>
                          ) : null}
                          {record_item.processing_status === "approved" ? (
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() =>
                                handle_quick_transition(
                                  record_item,
                                  {
                                    processing_status: "outward_recorded",
                                    workflow_patch: { outward_time: get_now_datetime_local() },
                                  },
                                  "Outward movement recorded"
                                )
                              }
                            >
                              Outward
                            </Button>
                          ) : null}
                          {record_item.category_key !== "material_outwards_non_returnable" &&
                          record_item.workflow_data?.pass_type !== "non_returnable" &&
                          ["outward_recorded", "partial", "overdue"].includes(
                            record_item.processing_status
                          ) ? (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() =>
                                  handle_quick_transition(
                                    record_item,
                                    { processing_status: "partial" },
                                    "Marked Partial Return"
                                  )
                                }
                              >
                                Partial
                              </Button>
                              <Button
                                size="sm"
                                variant="success"
                                icon={CheckCircle2}
                                onClick={() =>
                                  handle_quick_transition(
                                    record_item,
                                    { processing_status: "returned" },
                                    "Marked Returned"
                                  )
                                }
                              >
                                Returned
                              </Button>
                            </>
                          ) : null}
                        </>
                      ) : null}

                      {active_tab === "egg_purchasing" ? (
                        <>
                          {record_item.processing_status === "registered" ? (
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() =>
                                handle_quick_transition(
                                  record_item,
                                  { processing_status: "pending_verification" },
                                  "Forwarded to Egg Receiving Team"
                                )
                              }
                            >
                              Forward
                            </Button>
                          ) : null}
                          {record_item.processing_status === "pending_verification" ? (
                            <Button
                              size="sm"
                              variant="success"
                              icon={CheckCircle2}
                              onClick={() =>
                                handle_quick_transition(
                                  record_item,
                                  { processing_status: "verified" },
                                  "Egg receiving confirmed"
                                )
                              }
                            >
                              Confirm
                            </Button>
                          ) : null}
                        </>
                      ) : null}

                      {active_tab !== "manual_entries" &&
                      record_item.processing_status !== "closed" &&
                      (["registered", "verified", "returned"].includes(
                        record_item.processing_status
                      ) ||
                        ((record_item.category_key === "material_outwards_non_returnable" ||
                          record_item.workflow_data?.pass_type === "non_returnable") &&
                          record_item.processing_status === "outward_recorded")) ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={LogOut}
                          onClick={() =>
                            handle_quick_transition(
                              record_item,
                              {
                                processing_status: "closed",
                                workflow_patch: { exit_time: get_now_datetime_local() },
                              },
                              "Exit time recorded & closed"
                            )
                          }
                        >
                          Close
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {last_saved_doc?.storage_path ? (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-800">
              <p className="font-semibold">
                Saved: <span className="font-mono">{last_saved_doc.reference_number}</span>
              </p>
              <p className="mt-1 break-all font-mono text-[11px]">{last_saved_doc.storage_path}</p>
              {(last_saved_doc.page_count || 0) > 0 ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    icon={Server}
                    onClick={() =>
                      navigate_to(
                        `/ocr-processing?doc_id=${last_saved_doc.document_id}&engine=unlimited_ocr`
                      )
                    }
                  >
                    Run Unlimited-OCR
                  </Button>
                </div>
              ) : (
                <p className="mt-2 text-[11px] text-emerald-700">
                  Attach an image to run Unlimited-OCR on this entry.
                </p>
              )}
            </div>
          ) : null}

          {/* Collapsible developer JSON preview — hidden by default for a cleaner entry screen */}
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <button
              type="button"
              onClick={() => set_show_json_preview((prev) => !prev)}
              className="flex w-full items-center justify-between px-5 py-3.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <span>Technical Preview (ocr.json)</span>
              <span className="inline-flex items-center gap-1 text-slate-400">
                {show_json_preview ? "Hide" : "Show"}
                {show_json_preview ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </span>
            </button>

            {show_json_preview ? (
              <div className="border-t border-slate-100 p-4">
                <div className="mb-2 flex justify-end">
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={Copy}
                    onClick={async () => {
                      const ok = await copy_text_to_clipboard(
                        JSON.stringify(snapshot_data.ocr_json, null, 2)
                      );
                      show_toast(ok ? "JSON copied" : "Unable to copy JSON", ok ? "success" : "error");
                    }}
                  >
                    Copy JSON
                  </Button>
                </div>
                <pre className="max-h-[240px] overflow-auto rounded-xl bg-slate-900 p-3.5 font-mono text-xs leading-5 text-emerald-300">
                  {JSON.stringify(snapshot_data.ocr_json, null, 2)}
                </pre>
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
