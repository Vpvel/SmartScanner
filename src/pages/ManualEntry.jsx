/**
 * ManualEntry — 4-workflow gate & inward hub matching the reference image,
 * plus free-form Custom Key/Value entries.
 * Process: pick workflow tab (1. Vehicle Entry SGE-xxxx, 2. Material Inward,
 * 3. Returnable Gate Pass w/ overdue alerts, 4. Egg Inward, + Custom),
 * persist structured workflow_data + ocr.json + optional photos to D: drive,
 * and run 1-click stage transitions on saved records.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  Egg,
  FilePenLine,
  FolderOpen,
  Library,
  LogOut,
  PackageCheck,
  Plus,
  Recycle,
  RefreshCw,
  Save,
  Trash2,
  Truck,
} from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import StatusBadge from "../components/common/StatusBadge";
import VehicleEntryForm from "../components/manual/VehicleEntryForm";
import MaterialInwardForm from "../components/manual/MaterialInwardForm";
import ReturnableGatePassForm from "../components/manual/ReturnableGatePassForm";
import EggInwardForm from "../components/manual/EggInwardForm";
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
import { useAppContext } from "../context/AppContext";
import { copy_text_to_clipboard, create_opaque_id, logError } from "../utils/common";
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

const get_default_form_state = (workflow_key, generated_ref = "") => {
  const today = get_today_iso_date();
  const now_dt = get_now_datetime_local();

  if (workflow_key === "vehicle_entry") {
    return {
      gate_entry_no: generated_ref || "SGE-0001",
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
      inward_no: generated_ref || "MIN-0001",
      gate_entry_no: "",
      supplier_name: "",
      dc_invoice_number: "",
      dc_invoice_date: today,
      vehicle_number: "",
      driver_name: "",
      materials: [{ row_id: create_opaque_id("mat"), material_name: "", quantity: "", unit: "Nos", packages: "" }],
      verified_by: "",
      exit_time: "",
      status: "pending_verification",
      notes: "",
    };
  }
  if (workflow_key === "returnable_gate_pass") {
    return {
      pass_number: generated_ref || "RGP-0001",
      gate_entry_no: "",
      issued_to: "",
      department_name: "Stores / Dispatch",
      purpose: "",
      expected_return_date: today,
      vehicle_number: "",
      materials: [{ row_id: create_opaque_id("rgp"), material_name: "", quantity: "", unit: "Nos", returned_qty: "0" }],
      approval_status: "awaiting_approval",
      approved_by: "",
      outward_time: "",
      status: "awaiting_approval",
      notes: "",
    };
  }
  if (workflow_key === "egg_purchasing") {
    return {
      inward_no: generated_ref || "EGI-0001",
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
    reference_number: generated_ref || create_opaque_id("MAN"),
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
    return `${prefix}-${Date.now().toString().slice(-4)}`;
  }
};

export default function ManualEntry() {
  const navigate_to = useNavigate();
  const [search_params, set_search_params] = useSearchParams();
  const { show_toast } = useAppContext();

  const initial_tab = useMemo(() => {
    const requested = search_params.get("tab") || "vehicle_entry";
    return MANUAL_WORKFLOW_TABS.some((tab) => tab.key === requested)
      ? requested
      : "vehicle_entry";
  }, [search_params]);

  const [active_tab, set_active_tab] = useState(initial_tab);
  const [form_data, set_form_data] = useState(() => get_default_form_state(initial_tab));
  const [attached_pages, set_attached_pages] = useState([]);
  const [editing_doc, setEditingDoc] = useState(null);
  const [field_errors, set_field_errors] = useState({});
  const [is_saving, set_is_saving] = useState(false);
  const [last_saved_doc, set_last_saved_doc] = useState(null);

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

  const [storage_info, set_storage_info] = useState(null);
  const [recent_records, set_recent_records] = useState([]);
  const [return_alerts, set_return_alerts] = useState([]);
  const [is_loading_records, set_is_loading_records] = useState(false);

  const active_tab_meta = useMemo(
    () => MANUAL_WORKFLOW_TABS.find((item) => item.key === active_tab) || MANUAL_WORKFLOW_TABS[0],
    [active_tab]
  );

  const effective_category_key =
    active_tab === "manual_entries"
      ? form_data.target_category_key || "manual_entries"
      : active_tab_meta.category_key;

  const target_folder_path = useMemo(
    () => get_category_folder_path(effective_category_key, storage_info?.storage_root),
    [effective_category_key, storage_info?.storage_root]
  );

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

  const refresh_sidebar_data = async (tab_key = active_tab) => {
    set_is_loading_records(true);
    try {
      const [info_res, docs_res, rgp_res] = await Promise.all([
        get_local_storage_info().catch(() => null),
        search_documents({ category_key: tab_key }).catch(() => ({ documents: [] })),
        search_documents({ category_key: "returnable_gate_pass" }).catch(() => ({ documents: [] })),
      ]);
      set_storage_info(info_res);
      set_recent_records((docs_res.documents || []).slice(0, 12));
      set_return_alerts(
        (rgp_res.documents || []).filter(
          (item) => item.return_alert === "overdue" || item.return_alert === "due_soon"
        )
      );
    } finally {
      set_is_loading_records(false);
    }
  };

  // Bootstrap initial tab ref number + live records
  useEffect(() => {
    let is_cancelled = false;
    const init = async () => {
      const prefix =
        active_tab === "manual_entries" ? "MAN" : active_tab_meta.reference_prefix;
      const [next_ref, info_res, docs_res, rgp_res] = await Promise.all([
        prefix === "MAN" ? Promise.resolve(create_opaque_id("MAN")) : fetch_next_ref_safe(prefix),
        get_local_storage_info().catch(() => null),
        search_documents({ category_key: active_tab }).catch(() => ({ documents: [] })),
        search_documents({ category_key: "returnable_gate_pass" }).catch(() => ({ documents: [] })),
      ]);
      if (is_cancelled) return;
      set_storage_info(info_res);
      set_recent_records((docs_res.documents || []).slice(0, 12));
      set_return_alerts(
        (rgp_res.documents || []).filter(
          (item) => item.return_alert === "overdue" || item.return_alert === "due_soon"
        )
      );
      set_form_data((previous_data) => {
        if (editing_doc) return previous_data;
        if (active_tab === "vehicle_entry") {
          return { ...previous_data, gate_entry_no: next_ref };
        }
        if (active_tab === "material_inwards" || active_tab === "egg_purchasing") {
          return { ...previous_data, inward_no: next_ref };
        }
        if (active_tab === "returnable_gate_pass") {
          return { ...previous_data, pass_number: next_ref };
        }
        return previous_data;
      });
    };
    init();
    return () => {
      is_cancelled = true;
    };
    // Only re-run when active tab changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active_tab]);

  const switch_tab = async (next_tab_key, prefill_data = null) => {
    const next_meta =
      MANUAL_WORKFLOW_TABS.find((item) => item.key === next_tab_key) || MANUAL_WORKFLOW_TABS[0];
    set_active_tab(next_tab_key);
    set_search_params({ tab: next_tab_key });
    setEditingDoc(null);
    set_attached_pages([]);
    set_field_errors({});
    const generated_ref =
      next_tab_key === "manual_entries"
        ? create_opaque_id("MAN")
        : await fetch_next_ref_safe(next_meta.reference_prefix);
    const fresh_form = get_default_form_state(next_tab_key, generated_ref);
    set_form_data(prefill_data ? { ...fresh_form, ...prefill_data } : fresh_form);
  };

  const handle_refresh_gate_no = async () => {
    const next_ref = await fetch_next_ref_safe("SGE");
    set_form_data((prev) => ({ ...prev, gate_entry_no: next_ref }));
    show_toast(`Generated ${next_ref}`, "success");
  };

  const handle_reset_form = async () => {
    setEditingDoc(null);
    set_attached_pages([]);
    set_field_errors({});
    const generated_ref =
      active_tab === "manual_entries"
        ? create_opaque_id("MAN")
        : await fetch_next_ref_safe(active_tab_meta.reference_prefix);
    set_form_data(get_default_form_state(active_tab, generated_ref));
  };

  const resolve_reference_and_title = () => {
    if (active_tab === "vehicle_entry") {
      return {
        reference_number: form_data.gate_entry_no || "SGE-0001",
        document_title: `${form_data.movement_type || "Entry"} · ${form_data.vehicle_number || "Vehicle"} — ${form_data.driver_name || ""}`.trim(),
        department_name: form_data.department_name || "Security / Gate",
        processing_status: form_data.status || "registered",
      };
    }
    if (active_tab === "material_inwards") {
      return {
        reference_number: form_data.inward_no || "MIN-0001",
        document_title: `${form_data.supplier_name || "Supplier"} — DC/Inv ${form_data.dc_invoice_number || ""}`.trim(),
        department_name: "Stores / Inward",
        processing_status: form_data.status || "pending_verification",
      };
    }
    if (active_tab === "returnable_gate_pass") {
      return {
        reference_number: form_data.pass_number || "RGP-0001",
        document_title: `${form_data.issued_to || "Party"} — ${form_data.purpose || "Returnable"}`.trim(),
        department_name: form_data.department_name || "Stores / Dispatch",
        processing_status: form_data.status || "awaiting_approval",
      };
    }
    if (active_tab === "egg_purchasing") {
      return {
        reference_number: form_data.inward_no || "EGI-0001",
        document_title: `${form_data.supplier_name || "Egg Supplier"} — ${form_data.vehicle_number || ""}`.trim(),
        department_name: form_data.receiving_team || "Egg Receiving Team",
        processing_status: form_data.status || "pending_verification",
      };
    }
    return {
      reference_number: form_data.reference_number || create_opaque_id("MAN"),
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
        page_count: attached_pages.length,
        pages: attached_pages,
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
      } else if (!editing_doc) {
        setEditingDoc(saved_record);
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
      setEditingDoc(full_doc);
      set_attached_pages(full_doc.pages || []);
      set_field_errors({});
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
          ...(hydrated_materials ? { materials: hydrated_materials } : {}),
          status: full_doc.processing_status || loaded_wf.status || "draft",
        });
      }
      show_toast(`Loaded ${full_doc.reference_number} for editing`, "info");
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
        setEditingDoc(updated);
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

  const count_map = {};
  (storage_info?.categories || []).forEach((item) => {
    count_map[item.category_key] = item.document_count || 0;
  });

  const active_step_index = get_workflow_active_step(active_tab, form_data.status);
  const overdue_count = return_alerts.filter((item) => item.return_alert === "overdue").length;

  return (
    <div>
      <PageHeader
        title_text="Manual Entry & Gate Workflows"
        subtitle_text="Vehicle Entry (SGE-xxxx), Material Inward, Returnable Gate Pass, Egg Inward, and Custom Entry"
        actions_slot={
          <>
            <Button variant="secondary" icon={FolderOpen} onClick={() => handle_open_folder()}>
              Open Folder
            </Button>
            <Button
              variant="secondary"
              icon={Library}
              onClick={() => navigate_to("/document-library")}
            >
              Document Library
            </Button>
            <Button icon={Save} is_loading={is_saving} onClick={() => handle_save(false)}>
              {editing_doc ? "Update Record" : "Save to D: Drive"}
            </Button>
          </>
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
            View Returnable Passes
          </Button>
        </section>
      ) : null}

      {/* 4 image workflow cards + custom key/value tab */}
      <section className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {MANUAL_WORKFLOW_TABS.map((tab_item) => {
          const IconComp = WORKFLOW_ICONS[tab_item.key] || FilePenLine;
          const is_active = active_tab === tab_item.key;
          const doc_count = count_map[tab_item.category_key] || 0;
          return (
            <button
              key={tab_item.key}
              type="button"
              onClick={() => switch_tab(tab_item.key)}
              className={`flex flex-col overflow-hidden rounded-2xl border bg-white text-left shadow-sm transition ${
                is_active
                  ? tab_item.active_ring_class
                  : "border-slate-200 hover:border-slate-300"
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
              <div className="flex-1 px-3.5 py-2.5">
                <p className="truncate text-xs font-medium text-slate-700">{tab_item.title}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {tab_item.key === "returnable_gate_pass" && overdue_count > 0
                    ? `${overdue_count} overdue return(s)`
                    : `${tab_item.steps.length} workflow steps`}
                </p>
              </div>
            </button>
          );
        })}
      </section>

      {/* Numbered step checklist from the reference image */}
      <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
          {active_tab_meta.number_label}. {active_tab_meta.title} — Process Flow
        </p>
        <div className="flex flex-wrap gap-2">
          {active_tab_meta.steps.map((step_text, step_idx) => {
            const is_done = step_idx <= active_step_index;
            return (
              <div
                key={step_text}
                className={`inline-flex items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${
                  is_done
                    ? `${active_tab_meta.badge_class} border-transparent font-medium`
                    : "border-slate-200 bg-slate-50 text-slate-600"
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    is_done ? active_tab_meta.dot_class : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {step_idx + 1}
                </span>
                <span>{step_text}</span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Main form (wider 8 cols for line-item alignment) + right panel */}
      <div className="grid gap-6 xl:grid-cols-12">
        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  {editing_doc
                    ? `Editing ${editing_doc.reference_number}`
                    : `New ${active_tab_meta.title}`}
                </h2>
                <Link
                  to="/settings"
                  className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100"
                  title="Change local save mode in Settings"
                >
                  {storage_info?.storage_mode === "sqlite"
                    ? "Save: SQLite Only"
                    : storage_info?.storage_mode === "folder"
                      ? "Save: D: Folder Only"
                      : "Save: D: Folder + SQLite"}
                </Link>
              </div>
              <p className="mt-0.5 break-all font-mono text-[11px] text-slate-500">
                {target_folder_path}
              </p>
            </div>
            {editing_doc ? (
              <Button size="sm" variant="ghost" onClick={handle_reset_form}>
                + Switch to New Entry
              </Button>
            ) : null}
          </div>

          {/* Inline validation summary banner */}
          {Object.keys(field_errors).length > 0 ? (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
            >
              <p className="flex items-center gap-2 font-semibold">
                <AlertTriangle size={14} className="shrink-0 text-rose-600" />
                Please fix {Object.keys(field_errors).length} required/invalid field(s) before saving:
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
              on_refresh_gate_no={handle_refresh_gate_no}
              pages={attached_pages}
              on_pages_change={set_attached_pages}
              on_attachment_error={(msg) => show_toast(msg, "error")}
            />
          ) : active_tab === "material_inwards" ? (
            <MaterialInwardForm
              form_data={form_data}
              on_change={set_form_data}
              errors={field_errors}
              on_clear_error={clear_field_error}
              pages={attached_pages}
              on_pages_change={set_attached_pages}
              on_attachment_error={(msg) => show_toast(msg, "error")}
            />
          ) : active_tab === "returnable_gate_pass" ? (
            <ReturnableGatePassForm
              form_data={form_data}
              on_change={set_form_data}
              errors={field_errors}
              on_clear_error={clear_field_error}
              pages={attached_pages}
              on_pages_change={set_attached_pages}
              on_attachment_error={(msg) => show_toast(msg, "error")}
            />
          ) : active_tab === "egg_purchasing" ? (
            <EggInwardForm
              form_data={form_data}
              on_change={set_form_data}
              errors={field_errors}
              on_clear_error={clear_field_error}
              pages={attached_pages}
              on_pages_change={set_attached_pages}
              on_attachment_error={(msg) => show_toast(msg, "error")}
            />
          ) : (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500">
                    Category / Folder
                  </label>
                  <select
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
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
                  <label className="mb-1 block text-xs font-medium text-slate-500">
                    Reference number
                  </label>
                  <input
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    value={form_data.reference_number || ""}
                    onChange={(event) =>
                      set_form_data((prev) => ({ ...prev, reference_number: event.target.value }))
                    }
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500">
                    Entry title (optional)
                  </label>
                  <input
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    value={form_data.document_title || ""}
                    onChange={(event) =>
                      set_form_data((prev) => ({ ...prev, document_title: event.target.value }))
                    }
                    placeholder="e.g. Custom note"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-500">Status</label>
                  <select
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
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

              <div className="border-t border-slate-100 pt-4">
                <div className="mb-2 flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700">Free-form Key / Value Fields</p>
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
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            <Button icon={Save} is_loading={is_saving} onClick={() => handle_save(false)}>
              {editing_doc ? "Update Record" : "Save to D: Drive"}
            </Button>
            <Button variant="secondary" is_loading={is_saving} onClick={() => handle_save(true)}>
              Save & New Entry
            </Button>
            <Button variant="ghost" onClick={handle_reset_form}>
              Clear Form
            </Button>
          </div>
        </section>

        {/* Right column — live records with 1-click workflow actions + JSON preview */}
        <section className="min-w-0 space-y-5 xl:col-span-4">
          {/* Active & Recent Records */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-800">
                Recent {active_tab_meta.short_title} Records
              </h2>
              <button
                type="button"
                onClick={() => refresh_sidebar_data(active_tab)}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
              >
                <RefreshCw size={12} /> Refresh
              </button>
            </div>

            {is_loading_records ? (
              <p className="py-6 text-center text-xs text-slate-400">Loading records...</p>
            ) : recent_records.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-6 text-center text-xs text-slate-500">
                No records in this folder yet.
              </p>
            ) : (
              <div className="max-h-[430px] space-y-2.5 overflow-y-auto pr-1">
                {recent_records.map((record_item) => (
                  <div
                    key={record_item.document_id}
                    className={`rounded-xl border p-3 text-xs ${
                      record_item.return_alert === "overdue"
                        ? "border-rose-300 bg-rose-50/50"
                        : record_item.return_alert === "due_soon"
                          ? "border-amber-300 bg-amber-50/50"
                          : "border-slate-200 bg-slate-50/60"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-mono font-semibold text-slate-900">
                          {record_item.reference_number}
                        </p>
                        <p className="mt-0.5 text-slate-600">{record_item.document_title}</p>
                        {record_item.return_alert === "overdue" ? (
                          <p className="mt-1 font-semibold text-rose-700">
                            Overdue by {Math.abs(record_item.days_to_return || 0)} day(s)
                            (Due: {record_item.workflow_data?.expected_return_date})
                          </p>
                        ) : record_item.return_alert === "due_soon" ? (
                          <p className="mt-1 font-semibold text-amber-700">
                            Due in {record_item.days_to_return} day(s)
                            ({record_item.workflow_data?.expected_return_date})
                          </p>
                        ) : null}
                      </div>
                      <StatusBadge status_key={record_item.processing_status} />
                    </div>

                    {/* 1-click stage actions matching the reference image */}
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <Button size="sm" variant="secondary" onClick={() => handle_load_record(record_item)}>
                        Edit
                      </Button>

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
                            Material Inward
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={ArrowRight}
                            onClick={() =>
                              handle_proceed_from_vehicle(record_item, "returnable_gate_pass")
                            }
                          >
                            Returnable Pass
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={ArrowRight}
                            onClick={() =>
                              handle_proceed_from_vehicle(record_item, "egg_purchasing")
                            }
                          >
                            Egg Inward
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
                              Record Outward
                            </Button>
                          ) : null}
                          {["outward_recorded", "partial", "overdue"].includes(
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
                              Forward to Receiving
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
                              Confirm Receiving
                            </Button>
                          ) : null}
                        </>
                      ) : null}

                      {active_tab !== "manual_entries" &&
                      record_item.processing_status !== "closed" &&
                      ["registered", "verified", "returned"].includes(
                        record_item.processing_status
                      ) ? (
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
                          Exit & Close
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Live JSON preview */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-800">JSON Preview (ocr.json)</h2>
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
                Copy
              </Button>
            </div>
            <p className="mb-3 text-xs text-slate-500">
              Saved inside the document folder alongside document.json and any attached images.
            </p>
            <pre className="max-h-[260px] overflow-auto rounded-xl bg-slate-900 p-3.5 font-mono text-xs leading-5 text-emerald-300">
              {JSON.stringify(snapshot_data.ocr_json, null, 2)}
            </pre>

            {last_saved_doc?.storage_path ? (
              <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                <p className="font-semibold">Last saved: {last_saved_doc.reference_number}</p>
                <p className="mt-1 break-all font-mono text-[11px]">{last_saved_doc.storage_path}</p>
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
