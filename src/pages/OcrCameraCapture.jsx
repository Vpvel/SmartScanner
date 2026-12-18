/**
 * OcrCameraCapture — separated camera-first OCR capture & conversion workspace.
 * Process:
 *  1) Capture document/photo via device camera (Android runtime permissions +
 *     native fallback) or upload images/PDFs; auto-save date-wise copies locally.
 *  2) Run OCR using any available repo engine (Tesseract.js, PaddleOCR v2,
 *     SmolDocling-256M, or Unlimited-OCR) on full page or cropped region.
 *  3) Convert OCR text/JSON onto the captured document into Bill of Materials /
 *     Material Inward, Vehicle Entry, Returnable Gate Pass, Non-Returnable Pass,
 *     or E-Way Bill; save locally (D: drive + SQLite) and sync parallelly with
 *     Cloud Firestore + live FCM values.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  BellRing,
  Camera,
  CheckCircle2,
  Cloud,
  Crop,
  FileCheck2,
  FolderOpen,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import ImageCropSelector from "../components/common/ImageCropSelector";
import AttachmentPicker from "../components/manual/AttachmentPicker";
import VehicleEntryForm from "../components/manual/VehicleEntryForm";
import MaterialInwardForm from "../components/manual/MaterialInwardForm";
import ReturnableGatePassForm from "../components/manual/ReturnableGatePassForm";
import EwayBillForm from "../components/manual/EwayBillForm";
import {
  get_category_folder_path,
  get_category_meta,
} from "../constants/documentCategories";
import {
  build_snapshot_from_fields,
  get_today_iso_date,
} from "../constants/manualWorkflows";
import { save_document, search_documents } from "../services/documentService";
import {
  get_local_storage_info,
  get_next_reference_number,
  open_local_folder,
} from "../services/localStorageService";
import { get_unlimited_ocr_status } from "../services/ocrEngines/unlimitedOcr";
import { process_cropped_region_ocr, run_ocr_on_image_url } from "../services/ocrService";
import {
  get_firestore_dashboard_summary,
  is_firebase_sync_enabled,
  subscribe_dashboard_summary,
} from "../services/firebaseCloudService";
import {
  enable_fcm_notifications,
  get_fcm_dashboard_payload,
  get_fcm_environment_status,
  subscribe_foreground_fcm,
} from "../services/fcmService";
import { useAppContext } from "../context/AppContext";
import { crop_image_region, prepare_pages_for_storage } from "../utils/imageHelpers";
import {
  CAPTURE_CONVERSION_TARGETS,
  convert_ocr_to_workflow_form,
  detect_document_conversion_target,
} from "../utils/ocrDocumentConverter";
import { validate_workflow_fields } from "../utils/manualValidation";

const OCR_ENGINE_OPTIONS = [
  { key: "tesseract", label: "Tesseract.js (Fast)" },
  { key: "v2", label: "PaddleOCR v2 (PP-OCRv6)" },
  { key: "smoldocling", label: "SmolDocling-256M" },
  { key: "unlimited_ocr", label: "Unlimited-OCR" },
];

const fetch_next_ref_safe = async (prefix) => {
  try {
    const res = await get_next_reference_number(prefix);
    return res.reference_number;
  } catch {
    return `${prefix}-${Date.now().toString().slice(-4)}`;
  }
};

export default function OcrCameraCapture() {
  const navigate_to = useNavigate();
  const { show_toast, is_gate_security } = useAppContext();

  const [captured_pages, set_captured_pages] = useState([]);
  const [active_page_idx, set_active_page_idx] = useState(0);
  const [is_crop_mode, set_is_crop_mode] = useState(false);
  const [crop_box, set_crop_box] = useState(null);

  const [selected_engine, set_selected_engine] = useState("tesseract");
  const [is_running_ocr, set_is_running_ocr] = useState(false);
  const [ocr_progress, set_ocr_progress] = useState({ stage_name: "", progress_percent: 0 });
  const [ocr_result, set_ocr_result] = useState(null);
  const [ocr_text_draft, set_ocr_text_draft] = useState("");

  const [target_key, set_target_key] = useState("material_inwards");
  const [form_data, set_form_data] = useState(() =>
    convert_ocr_to_workflow_form("material_inwards", { generated_ref: "MIN-0001" })
  );
  const [field_errors, set_field_errors] = useState({});
  const [is_generating_id, set_is_generating_id] = useState(false);
  const [is_saving, set_is_saving] = useState(false);
  const [last_saved_doc, set_last_saved_doc] = useState(null);

  const [storage_info, set_storage_info] = useState(null);
  const [unlimited_status, set_unlimited_status] = useState(null);
  const [vehicle_entries, set_vehicle_entries] = useState([]);

  const [fcm_dashboard, set_fcm_dashboard] = useState(null);
  const [latest_fcm_message, set_latest_fcm_message] = useState(null);
  const [fcm_status, set_fcm_status] = useState(get_fcm_environment_status);

  const target_meta = useMemo(
    () =>
      CAPTURE_CONVERSION_TARGETS.find((item) => item.key === target_key) ||
      CAPTURE_CONVERSION_TARGETS[0],
    [target_key]
  );

  const active_page = captured_pages[active_page_idx] || captured_pages[0] || null;
  const active_page_is_image = Boolean(
    active_page?.image_url && /^data:image\//i.test(active_page.image_url)
  );

  const target_folder_path = useMemo(
    () =>
      get_category_folder_path(
        target_meta.category_key,
        storage_info?.storage_root,
        get_today_iso_date()
      ),
    [target_meta.category_key, storage_info?.storage_root]
  );

  // Load storage metadata, sequential IDs, vehicle entries, and live FCM/Firestore dashboard values
  useEffect(() => {
    let is_cancelled = false;
    const init = async () => {
      set_is_generating_id(true);
      const [info_res, uocr_res, ve_res, next_ref, next_sge, fcm_payload] = await Promise.all([
        get_local_storage_info().catch(() => null),
        get_unlimited_ocr_status().catch(() => null),
        search_documents({ category_key: "vehicle_entry" }).catch(() => ({ documents: [] })),
        fetch_next_ref_safe(target_meta.reference_prefix),
        target_meta.workflow_type !== "vehicle_entry" && target_meta.workflow_type !== "eway_bill"
          ? fetch_next_ref_safe("SGE")
          : Promise.resolve(""),
        get_fcm_dashboard_payload().catch(() => null),
      ]);
      if (is_cancelled) return;
      set_storage_info(info_res);
      set_unlimited_status(uocr_res);
      set_vehicle_entries((ve_res.documents || []).slice(0, 25));
      if (fcm_payload) set_fcm_dashboard(fcm_payload);
      set_form_data(
        convert_ocr_to_workflow_form(target_key, {
          ocr_text: ocr_text_draft,
          ocr_json: ocr_result?.json_data || {},
          generated_ref: next_ref,
          generated_sge: next_sge,
        })
      );
      set_is_generating_id(false);
    };
    init();

    const unsub_summary = is_firebase_sync_enabled()
      ? subscribe_dashboard_summary((summary) => {
          if (!is_cancelled && summary) set_fcm_dashboard(summary);
        })
      : () => {};

    let unsub_fcm = () => {};
    subscribe_foreground_fcm((payload) => {
      if (is_cancelled) return;
      set_latest_fcm_message({
        title: payload?.notification?.title || payload?.data?.title || "FCM Push",
        body: payload?.notification?.body || payload?.data?.body || "",
        received_at: new Date().toLocaleTimeString(),
      });
      get_firestore_dashboard_summary()
        .then((summary) => {
          if (!is_cancelled && summary) set_fcm_dashboard(summary);
        })
        .catch(() => {});
    }).then((unsub) => {
      if (is_cancelled) {
        unsub?.();
      } else {
        unsub_fcm = unsub || (() => {});
      }
    });

    return () => {
      is_cancelled = true;
      unsub_summary();
      unsub_fcm();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply_conversion = async (next_target_key, text_override = ocr_text_draft, json_override = ocr_result?.json_data || {}) => {
    const next_meta =
      CAPTURE_CONVERSION_TARGETS.find((item) => item.key === next_target_key) ||
      CAPTURE_CONVERSION_TARGETS[0];
    set_target_key(next_target_key);
    set_field_errors({});
    set_is_generating_id(true);
    const [next_ref, next_sge] = await Promise.all([
      fetch_next_ref_safe(next_meta.reference_prefix),
      next_meta.workflow_type !== "vehicle_entry" && next_meta.workflow_type !== "eway_bill"
        ? fetch_next_ref_safe("SGE")
        : Promise.resolve(""),
    ]);
    set_form_data(
      convert_ocr_to_workflow_form(next_target_key, {
        ocr_text: text_override,
        ocr_json: json_override,
        generated_ref: next_ref,
        generated_sge: next_sge,
      })
    );
    set_is_generating_id(false);
  };

  const handle_run_ocr = async () => {
    if (captured_pages.length === 0) {
      show_toast("Capture or upload a document image first", "error");
      return;
    }
    if (!active_page_is_image) {
      show_toast("Selected attachment is a PDF/document; enter or paste text below to convert", "info");
      return;
    }

    set_is_running_ocr(true);
    set_ocr_progress({ stage_name: "Starting OCR...", progress_percent: 5 });

    try {
      let result;
      if (is_crop_mode && crop_box && crop_box.width > 0.02 && crop_box.height > 0.02) {
        const cropped = await crop_image_region(active_page.image_url, crop_box);
        result = await process_cropped_region_ocr(cropped.cropped_image_url, (prog) => {
          set_ocr_progress(prog);
        });
      } else {
        const image_urls = captured_pages
          .filter((p) => /^data:image\//i.test(p?.image_url || ""))
          .map((p) => p.image_url);
        result = await run_ocr_on_image_url(
          selected_engine === "unlimited_ocr" ? image_urls : active_page.image_url,
          (prog) => set_ocr_progress(prog),
          { engine_name: selected_engine }
        );
      }

      set_ocr_result(result);
      const next_text = result.ocr_text || "";
      set_ocr_text_draft(next_text);

      const detected_target = detect_document_conversion_target(next_text);
      await apply_conversion(detected_target, next_text, result.json_data || {});
      show_toast(
        `OCR complete (${result.confidence}% · converted to ${
          CAPTURE_CONVERSION_TARGETS.find((t) => t.key === detected_target)?.short_label || detected_target
        })`,
        "success"
      );
    } catch (error_data) {
      show_toast(error_data?.message || "OCR failed — try another engine or crop tighter", "error");
    } finally {
      set_is_running_ocr(false);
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

  const handle_refresh_main_id = async () => {
    set_is_generating_id(true);
    const next_ref = await fetch_next_ref_safe(target_meta.reference_prefix);
    set_form_data((prev) => {
      if (target_meta.workflow_type === "vehicle_entry") {
        return { ...prev, gate_entry_no: next_ref };
      }
      if (target_meta.workflow_type === "material_inwards") {
        return { ...prev, inward_no: next_ref };
      }
      if (target_meta.workflow_type === "returnable_gate_pass") {
        return { ...prev, pass_number: next_ref };
      }
      return { ...prev, reference_number: next_ref };
    });
    set_is_generating_id(false);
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
      ...(target_meta.workflow_type === "material_inwards"
        ? { driver_name: wf.driver_name || prev.driver_name || "" }
        : {}),
    }));
  };

  const resolve_save_meta = () => {
    if (target_meta.workflow_type === "vehicle_entry") {
      return {
        reference_number: form_data.gate_entry_no || "SGE",
        document_title: `${form_data.movement_type || "Entry"} · ${form_data.vehicle_number || "Vehicle"} — ${form_data.driver_name || ""}`.trim(),
        department_name: form_data.department_name || "Security / Gate",
        processing_status: form_data.status || "registered",
      };
    }
    if (target_meta.workflow_type === "material_inwards") {
      return {
        reference_number: form_data.inward_no || "MIN",
        document_title: `${form_data.supplier_name || "Supplier"} — DC/Inv ${form_data.dc_invoice_number || ""}`.trim(),
        department_name: "Stores / Inward",
        processing_status: form_data.status || "pending_verification",
      };
    }
    if (target_meta.workflow_type === "returnable_gate_pass") {
      return {
        reference_number: form_data.pass_number || target_meta.reference_prefix,
        document_title: `${form_data.issued_to || "Party"} — ${form_data.purpose || target_meta.label}`.trim(),
        department_name: form_data.department_name || "Stores / Dispatch",
        processing_status: form_data.status || "awaiting_approval",
      };
    }
    return {
      reference_number: form_data.reference_number || "EWB",
      document_title: `EWB ${form_data.ewb_number || ""} · ${form_data.supplier_name || "Consignor"}`.trim(),
      department_name: "Accounts / Logistics",
      processing_status: form_data.status || "verified",
    };
  };

  const handle_save_entry = async (reset_after = false) => {
    const validation = validate_workflow_fields(target_meta.workflow_type, form_data);
    if (!validation.is_valid) {
      set_field_errors(validation.field_errors);
      show_toast(`Fix ${validation.error_list.length} field(s): ${validation.first_error}`, "error");
      return;
    }
    set_field_errors({});
    set_is_saving(true);
    try {
      const category_meta = get_category_meta(target_meta.category_key);
      const save_meta = resolve_save_meta();
      const prepared_pages =
        captured_pages.length > 0 ? await prepare_pages_for_storage(captured_pages) : [];
      const clean_workflow = { ...form_data };
      if (Array.isArray(clean_workflow.materials)) {
        clean_workflow.materials = clean_workflow.materials
          .filter((r) => String(r.material_name || "").trim())
          .map(({ row_id: _omit, ...rest }) => rest);
      }
      const snapshot = build_snapshot_from_fields(clean_workflow);

      const saved = await save_document({
        reference_number: save_meta.reference_number,
        document_title: save_meta.document_title,
        category_key: category_meta.category_key,
        category_name: category_meta.category_name,
        folder_name: category_meta.folder_name,
        entry_source: "manual",
        workflow_type: target_meta.workflow_type,
        workflow_data: clean_workflow,
        department_name: save_meta.department_name,
        processing_status: save_meta.processing_status,
        page_count: prepared_pages.length,
        pages: prepared_pages,
        ocr_confidence: ocr_result?.confidence || 0,
        ocr_engine: ocr_result?.engine || selected_engine,
        ocr_engine_version: ocr_result?.engine_version || "",
        recognition_version: ocr_result?.recognition_version || "",
        extracted_fields: snapshot.ocr_json,
        ocr_json: snapshot.ocr_json,
        ocr_table: snapshot.ocr_table,
        extracted_text: ocr_text_draft || snapshot.extracted_text,
        uploaded_by_label: `OCR Camera Capture (${target_meta.short_label})`,
      });

      set_last_saved_doc(saved);
      show_toast(
        saved.using_mock
          ? "Saved in memory + synced to Firebase (local bridge offline)"
          : `Saved ${saved.reference_number} locally & synced to Firebase/FCM`,
        "success"
      );

      // Refresh live FCM dashboard summary after short delay for Firestore write
      setTimeout(() => {
        get_fcm_dashboard_payload()
          .then((payload) => {
            if (payload) set_fcm_dashboard(payload);
          })
          .catch(() => {});
      }, 900);

      if (reset_after) {
        set_captured_pages([]);
        set_active_page_idx(0);
        set_crop_box(null);
        set_is_crop_mode(false);
        set_ocr_result(null);
        set_ocr_text_draft("");
        await apply_conversion(target_key, "", {});
      }
    } catch (error_data) {
      show_toast(error_data?.message || "Failed to save converted entry", "error");
    } finally {
      set_is_saving(false);
    }
  };

  const handle_enable_fcm_quick = async () => {
    try {
      const res = await enable_fcm_notifications();
      set_fcm_status(get_fcm_environment_status());
      show_toast(`FCM connected (${res.token.slice(0, 10)}...)`, "success");
    } catch (error_data) {
      set_fcm_status(get_fcm_environment_status());
      show_toast(error_data?.message || "Configure VAPID key in Settings for Web Push", "info");
    }
  };

  const scan_context = {
    category_key: target_meta.category_key,
    reference_number:
      form_data.gate_entry_no ||
      form_data.inward_no ||
      form_data.pass_number ||
      form_data.reference_number ||
      target_meta.reference_prefix,
    on_toast: show_toast,
  };

  return (
    <div>
      <PageHeader
        title_text="OCR Camera Capture"
        subtitle_text="Capture documents first, run OCR, and convert into BOM, Vehicle Entry, Gate Pass, or E-Way Bill"
        actions_slot={
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
            <Button
              variant="secondary"
              icon={FolderOpen}
              class_name="w-full sm:w-auto"
              onClick={() =>
                open_local_folder({ category_key: target_meta.category_key }).catch(() =>
                  show_toast("Bridge offline — cannot open D: folder", "error")
                )
              }
            >
              Open Folder
            </Button>
            <Button
              variant="secondary"
              class_name="w-full sm:w-auto"
              onClick={() => navigate_to("/manual-entry")}
            >
              Manual Entry Hub
            </Button>
            <Button
              icon={Save}
              is_loading={is_saving}
              class_name="col-span-2 w-full sm:col-span-1 sm:w-auto"
              onClick={() => handle_save_entry(false)}
            >
              Save Converted Entry
            </Button>
          </div>
        }
      />

      {/* Live FCM & Cloud Firestore Values Bar */}
      <section className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-4 py-2.5 text-xs text-indigo-950">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-700">
            <Cloud size={14} />
            FCM & Cloud Values:
          </span>
          <span>
            Total <strong>{fcm_dashboard?.total_entries ?? 0}</strong>
          </span>
          <span>
            · To Scan <strong>{fcm_dashboard?.total_to_be_scanned ?? 0}</strong>
          </span>
          <span>
            · BOM/Inward <strong>{fcm_dashboard?.counts_by_category?.material_inwards ?? 0}</strong>
          </span>
          <span>
            · Vehicle <strong>{fcm_dashboard?.counts_by_category?.vehicle_entry ?? 0}</strong>
          </span>
          <span>
            · E-Way Bills <strong>{fcm_dashboard?.counts_by_category?.eway_bill ?? 0}</strong>
          </span>
          {latest_fcm_message ? (
            <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200">
              FCM ({latest_fcm_message.received_at}): {latest_fcm_message.title}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {fcm_status.notification_permission !== "granted" ? (
            <button
              type="button"
              onClick={handle_enable_fcm_quick}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
            >
              <BellRing size={12} />
              Enable FCM
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
              <CheckCircle2 size={11} />
              FCM Active
            </span>
          )}
          {!is_gate_security ? (
            <Link to="/settings" className="font-semibold text-indigo-700 hover:underline">
              Settings →
            </Link>
          ) : null}
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-12">
        {/* Left column (5 cols): Step 1 Capture + Step 2 OCR */}
        <section className="space-y-4 xl:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Camera size={16} className="text-blue-600" />
                  1. Capture or Upload Document
                </h2>
                <p className="text-[11px] text-slate-500">
                  Saves date-wise copy locally and syncs to Firebase
                </p>
              </div>
              {active_page_is_image ? (
                <button
                  type="button"
                  onClick={() => {
                    set_is_crop_mode((prev) => !prev);
                    set_crop_box(null);
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                    is_crop_mode
                      ? "border-blue-600 bg-blue-50 text-blue-700"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <Crop size={13} />
                  {is_crop_mode ? "Crop On" : "Crop Area"}
                </button>
              ) : null}
            </div>

            <AttachmentPicker
              label_text="Capture photo or upload bill / e-way bill / gate pass"
              pages={captured_pages}
              on_change={(next_pages) => {
                set_captured_pages(next_pages);
                if (active_page_idx >= next_pages.length) {
                  set_active_page_idx(Math.max(0, next_pages.length - 1));
                }
              }}
              on_error={(msg) => show_toast(msg, "error")}
              scan_context={scan_context}
            />

            {active_page ? (
              <div className="mt-4">
                {captured_pages.length > 1 ? (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {captured_pages.map((p, idx) => (
                      <button
                        key={p.page_id || idx}
                        type="button"
                        onClick={() => set_active_page_idx(idx)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                          idx === active_page_idx
                            ? "bg-blue-600 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        Page {idx + 1}
                      </button>
                    ))}
                  </div>
                ) : null}

                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-950/95 p-2">
                  {active_page_is_image ? (
                    <ImageCropSelector
                      image_url={active_page.image_url}
                      crop_box={crop_box}
                      on_crop_change={set_crop_box}
                      is_crop_enabled={is_crop_mode}
                    />
                  ) : (
                    <p className="py-6 text-center text-xs text-slate-300">
                      Attached document: {active_page.original_name || active_page.file_name}
                    </p>
                  )}
                </div>
              </div>
            ) : null}
          </div>

          {/* Step 2: OCR Engine & Extracted Text */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Sparkles size={16} className="text-indigo-600" />
              2. Run OCR Engine on Captured Document
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Uses repository engines (Tesseract.js, PaddleOCR v2, SmolDocling, Unlimited-OCR)
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2">
              {OCR_ENGINE_OPTIONS.map((eng) => {
                const disabled = eng.key === "unlimited_ocr" && unlimited_status?.online === false;
                return (
                  <button
                    key={eng.key}
                    type="button"
                    disabled={disabled}
                    onClick={() => set_selected_engine(eng.key)}
                    className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition disabled:opacity-50 ${
                      selected_engine === eng.key
                        ? "border-indigo-600 bg-indigo-50 text-indigo-800 ring-1 ring-indigo-500"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {eng.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                icon={is_running_ocr ? Loader2 : Sparkles}
                is_loading={is_running_ocr}
                is_disabled={captured_pages.length === 0}
                class_name="flex-1"
                onClick={handle_run_ocr}
              >
                {is_running_ocr
                  ? `${ocr_progress.stage_name || "Extracting"} (${ocr_progress.progress_percent}%)`
                  : "Extract OCR & Auto-Convert"}
              </Button>
            </div>

            {is_running_ocr ? (
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full bg-indigo-600 transition-all"
                  style={{ width: `${ocr_progress.progress_percent || 10}%` }}
                />
              </div>
            ) : null}

            <div className="mt-3">
              <div className="mb-1 flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-600">
                  OCR Text {ocr_result ? `(${ocr_result.confidence}% · ${ocr_result.engine})` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => apply_conversion(target_key, ocr_text_draft, ocr_result?.json_data || {})}
                  className="font-semibold text-blue-600 hover:underline"
                >
                  Re-map Fields →
                </button>
              </div>
              <textarea
                rows={5}
                value={ocr_text_draft}
                onChange={(event) => set_ocr_text_draft(event.target.value)}
                placeholder="Extracted OCR text appears here (or paste document text to convert)..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
              />
            </div>
          </div>
        </section>

        {/* Right column (7 cols): Step 3 Convert onto Captured Document & Save */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm xl:col-span-7">
          <div className="border-b border-slate-200 bg-slate-50/80 px-4 py-3.5 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <FileCheck2 size={16} className="text-emerald-600" />
                  3. Convert Document Into Structured Entry
                </h2>
                <p className="mt-0.5 break-all font-mono text-[11px] text-slate-500">
                  {target_folder_path}
                </p>
              </div>
              <button
                type="button"
                onClick={handle_refresh_main_id}
                disabled={is_generating_id}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw size={13} className={is_generating_id ? "animate-spin" : ""} />
                Next {target_meta.reference_prefix} ID
              </button>
            </div>

            {/* 5 Conversion Target Pills */}
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
              {CAPTURE_CONVERSION_TARGETS.map((item) => {
                const is_selected = target_key === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => apply_conversion(item.key)}
                    className={`shrink-0 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      is_selected
                        ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                        : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    {item.short_label} ({item.reference_prefix})
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 sm:p-5">
            {target_key === "vehicle_entry" ? (
              <VehicleEntryForm
                form_data={form_data}
                on_change={set_form_data}
                errors={field_errors}
                on_clear_error={clear_field_error}
                on_refresh_gate_no={handle_refresh_main_id}
                is_id_locked={false}
                is_generating_id={is_generating_id}
                hide_attachments
              />
            ) : target_key === "material_inwards" ? (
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
                hide_attachments
              />
            ) : target_key === "returnable_gate_pass" || target_key === "non_returnable_gate_pass" ? (
              <ReturnableGatePassForm
                form_data={form_data}
                on_change={set_form_data}
                errors={field_errors}
                on_clear_error={clear_field_error}
                is_id_locked={false}
                is_generating_id={is_generating_id}
                on_generate_gate_entry_no={handle_generate_sge}
                on_change_pass_type={(next_type) =>
                  apply_conversion(
                    next_type === "non_returnable"
                      ? "non_returnable_gate_pass"
                      : "returnable_gate_pass"
                  )
                }
                vehicle_entries={vehicle_entries}
                on_select_gate_entry={handle_select_gate_entry}
                hide_attachments
              />
            ) : (
              <EwayBillForm
                form_data={form_data}
                on_change={set_form_data}
                errors={field_errors}
                on_clear_error={clear_field_error}
                is_id_locked={false}
                is_generating_id={is_generating_id}
                hide_attachments
              />
            )}

            {last_saved_doc ? (
              <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900">
                <p className="font-semibold">
                  Saved <span className="font-mono">{last_saved_doc.reference_number}</span> locally
                  & synced to Cloud Firestore / FCM
                </p>
                {last_saved_doc.storage_path ? (
                  <p className="mt-1 break-all font-mono text-[11px]">{last_saved_doc.storage_path}</p>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <span className="text-xs text-slate-500">
              Saves locally (D: + SQLite) and parallelly updates Firestore & FCM
            </span>
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
              <Button
                variant="ghost"
                icon={Trash2}
                class_name="w-full sm:w-auto"
                onClick={() => {
                  set_captured_pages([]);
                  set_ocr_result(null);
                  set_ocr_text_draft("");
                  apply_conversion(target_key, "", {});
                }}
              >
                Reset
              </Button>
              <Button
                variant="secondary"
                is_loading={is_saving}
                class_name="w-full sm:w-auto"
                onClick={() => handle_save_entry(true)}
              >
                Save & Next
              </Button>
              <Button
                icon={Save}
                is_loading={is_saving}
                class_name="col-span-2 w-full sm:col-span-1 sm:w-auto"
                onClick={() => handle_save_entry(false)}
              >
                Save Entry
              </Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
