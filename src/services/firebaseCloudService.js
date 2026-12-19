/**
 * Cloud Firestore & Firebase Storage synchronization service for SmartScanner.
 * Process: persist document metadata/JSON in Cloud Firestore, upload attached
 * images/docs into date-wise Firebase Storage paths, maintain live Dashboard KPI
 * & category counts in smartscanner_dashboard/summary, and queue FCM-ready
 * event payloads containing live Dashboard counts.
 */
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { getDownloadURL, ref, uploadString } from "firebase/storage";
import { DOCUMENT_CATEGORIES } from "../constants/documentCategories";
import { get_today_iso_date } from "../constants/manualWorkflows";
import { logError, logInfo } from "../utils/common";
import { prepare_firestore_base64_images } from "../utils/imageHelpers";
import {
  firebase_config,
  firebase_db,
  firebase_storage,
  is_firebase_configured,
} from "./firebaseClient";
import { list_local_documents } from "./localStorageService";

const SYNC_PREF_KEY = "smartscanner_firebase_sync_enabled";
const DOCS_COLLECTION = "smartscanner_documents";
const DASHBOARD_COLLECTION = "smartscanner_dashboard";
const EVENTS_COLLECTION = "smartscanner_events";
const FCM_OUTBOX_COLLECTION = "smartscanner_fcm_outbox";

export const is_firebase_sync_enabled = () => {
  if (!is_firebase_configured() || !firebase_db) {
    return false;
  }
  try {
    const stored = localStorage.getItem(SYNC_PREF_KEY);
    if (stored !== null) {
      return stored === "true";
    }
  } catch {
    // Ignore storage access restrictions
  }
  return import.meta.env.VITE_ENABLE_FIREBASE_SYNC !== "false";
};

export const set_firebase_sync_enabled = (enabled) => {
  try {
    localStorage.setItem(SYNC_PREF_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage errors
  }
};

/**
 * Remove undefined values recursively so Firestore setDoc never rejects payloads.
 */
const strip_undefined = (value) => {
  if (Array.isArray(value)) {
    return value.map(strip_undefined);
  }
  if (value && typeof value === "object") {
    const clean_obj = {};
    Object.entries(value).forEach(([k, v]) => {
      if (v !== undefined) {
        clean_obj[k] = strip_undefined(v);
      }
    });
    return clean_obj;
  }
  return value;
};

/**
 * Compute Dashboard KPI counts, category totals, pending-scan counts, and RGP alerts.
 */
export const compute_dashboard_metrics = (document_list = []) => {
  const today_date = get_today_iso_date();
  const counts_by_category = {};
  const pending_scan_by_category = {};
  const counts_by_status = {};

  DOCUMENT_CATEGORIES.forEach((cat) => {
    counts_by_category[cat.category_key] = 0;
    pending_scan_by_category[cat.category_key] = 0;
  });

  let total_manual_entries = 0;
  let total_scanned = 0;
  let total_to_be_scanned = 0;
  let today_entries_count = 0;
  let overdue_returns_count = 0;
  let due_soon_returns_count = 0;

  const now_local = new Date();
  const today_start = new Date(
    now_local.getFullYear(),
    now_local.getMonth(),
    now_local.getDate()
  ).getTime();

  for (const item of document_list) {
    if (!item) continue;
    const cat_key = item.category_key || "manual_entries";
    counts_by_category[cat_key] = (counts_by_category[cat_key] || 0) + 1;

    const status_key = item.processing_status || "draft";
    counts_by_status[status_key] = (counts_by_status[status_key] || 0) + 1;

    if (item.entry_source === "manual") {
      total_manual_entries += 1;
    }

    const page_count = Number(item.page_count || 0);
    if (page_count > 0) {
      total_scanned += 1;
    } else {
      total_to_be_scanned += 1;
      pending_scan_by_category[cat_key] = (pending_scan_by_category[cat_key] || 0) + 1;
    }

    const item_date = item.date_folder || String(item.scan_date || "").slice(0, 10);
    if (item_date === today_date) {
      today_entries_count += 1;
    }

    const is_non_returnable =
      cat_key === "material_outwards_non_returnable" ||
      item.workflow_data?.pass_type === "non_returnable";
    const is_rgp =
      !is_non_returnable &&
      (cat_key === "returnable_gate_pass" || item.workflow_type === "returnable_gate_pass");

    if (is_rgp && !["returned", "closed", "rejected"].includes(String(status_key).toLowerCase())) {
      const expected_str =
        item.workflow_data?.expected_return_date || item.ocr_json?.expected_return_date || "";
      if (/^\d{4}-\d{2}-\d{2}/.test(String(expected_str))) {
        const [y, m, d] = String(expected_str).slice(0, 10).split("-").map(Number);
        const due_start = new Date(y, m - 1, d).getTime();
        const diff_days = Math.round((due_start - today_start) / (24 * 60 * 60 * 1000));
        if (diff_days < 0) {
          overdue_returns_count += 1;
        } else if (diff_days <= 2) {
          due_soon_returns_count += 1;
        }
      }
    }
  }

  const kpi_values = {
    total_to_be_scanned,
    material_inwards_pending: pending_scan_by_category.material_inwards || 0,
    vehicle_and_gate_pass_pending:
      (pending_scan_by_category.vehicle_entry || 0) +
      (pending_scan_by_category.returnable_gate_pass || 0),
    egg_inward_pending: pending_scan_by_category.egg_purchasing || 0,
  };

  return {
    today_date,
    total_entries: document_list.length,
    total_manual_entries,
    total_scanned,
    total_to_be_scanned,
    today_entries_count,
    overdue_returns_count,
    due_soon_returns_count,
    kpi_values,
    counts_by_category,
    pending_scan_by_category,
    counts_by_status,
  };
};

/**
 * List documents stored in Cloud Firestore (ordered newest first client-side).
 */
export const list_firestore_documents = async (max_count = 500) => {
  if (!is_firebase_configured() || !firebase_db) {
    return [];
  }
  const snapshot = await getDocs(
    query(collection(firebase_db, DOCS_COLLECTION), limit(max_count))
  );
  const docs = [];
  snapshot.forEach((doc_snap) => {
    docs.push(doc_snap.data());
  });
  docs.sort((a, b) => {
    const t_a = new Date(a.scan_date || a.updated_at || 0).getTime();
    const t_b = new Date(b.scan_date || b.updated_at || 0).getTime();
    return t_b - t_a;
  });
  return docs;
};

/**
 * Fetch a single full record directly from Cloud Firestore by document_id.
 */
export const get_firestore_document_by_id = async (document_id) => {
  if (!is_firebase_configured() || !firebase_db || !document_id) {
    return null;
  }
  const doc_snap = await getDoc(doc(firebase_db, DOCS_COLLECTION, String(document_id)));
  if (!doc_snap.exists()) {
    return null;
  }
  return {
    ...doc_snap.data(),
    _fetched_from: "firestore",
  };
};

/**
 * Fetch recent FCM outbox notification payloads stored in Cloud Firestore.
 */
export const list_fcm_outbox_events = async (max_count = 50) => {
  if (!is_firebase_configured() || !firebase_db) {
    return [];
  }
  const snapshot = await getDocs(
    query(collection(firebase_db, FCM_OUTBOX_COLLECTION), limit(max_count))
  );
  const events = [];
  snapshot.forEach((doc_snap) => {
    events.push({ id: doc_snap.id, ...doc_snap.data() });
  });
  events.sort((a, b) => {
    const t_a = a.created_at?.toMillis ? a.created_at.toMillis() : new Date(a.created_at || 0).getTime();
    const t_b = b.created_at?.toMillis ? b.created_at.toMillis() : new Date(b.created_at || 0).getTime();
    return t_b - t_a;
  });
  return events;
};

/**
 * Persist computed Dashboard KPI counts & totals into Cloud Firestore
 * (`smartscanner_dashboard/summary` and `smartscanner_dashboard/daily_<YYYY-MM-DD>`)
 * so both the Dashboard and FCM functions share identical live values.
 */
export const sync_dashboard_summary_to_firestore = async (
  document_list = [],
  latest_entry = null
) => {
  if (!is_firebase_configured() || !firebase_db) {
    return null;
  }
  const metrics = compute_dashboard_metrics(document_list);
  const summary_payload = strip_undefined({
    ...metrics,
    project_id: firebase_config.projectId,
    latest_entry: latest_entry
      ? {
          document_id: latest_entry.document_id || "",
          reference_number: latest_entry.reference_number || "",
          document_title: latest_entry.document_title || "",
          category_key: latest_entry.category_key || "",
          category_name: latest_entry.category_name || "",
          processing_status: latest_entry.processing_status || "",
          workflow_type: latest_entry.workflow_type || "",
          page_count: Number(latest_entry.page_count || 0),
          date_folder:
            latest_entry.date_folder ||
            String(latest_entry.scan_date || "").slice(0, 10) ||
            metrics.today_date,
        }
      : null,
    updated_at_iso: new Date().toISOString(),
    updated_at: serverTimestamp(),
  });

  await Promise.all([
    setDoc(doc(firebase_db, DASHBOARD_COLLECTION, "summary"), summary_payload, { merge: true }),
    setDoc(
      doc(firebase_db, DASHBOARD_COLLECTION, `daily_${metrics.today_date}`),
      summary_payload,
      { merge: true }
    ),
  ]);

  return summary_payload;
};

/**
 * Read the saved Dashboard summary document from Cloud Firestore (used by Dashboard & FCM).
 */
export const get_firestore_dashboard_summary = async () => {
  if (!is_firebase_configured() || !firebase_db) {
    return null;
  }
  const snap = await getDoc(doc(firebase_db, DASHBOARD_COLLECTION, "summary"));
  return snap.exists() ? snap.data() : null;
};

/**
 * Subscribe to real-time Cloud Firestore document list updates.
 */
export const subscribe_firestore_documents = (on_documents, max_count = 500) => {
  if (!is_firebase_configured() || !firebase_db) {
    return () => {};
  }
  const q = query(collection(firebase_db, DOCS_COLLECTION), limit(max_count));
  return onSnapshot(
    q,
    (snapshot) => {
      const docs = [];
      snapshot.forEach((doc_snap) => docs.push(doc_snap.data()));
      docs.sort((a, b) => {
        const t_a = new Date(a.scan_date || a.updated_at || 0).getTime();
        const t_b = new Date(b.scan_date || b.updated_at || 0).getTime();
        return t_b - t_a;
      });
      if (typeof on_documents === "function") {
        on_documents(docs);
      }
    },
    (error_data) => {
      logError("Firestore documents subscription error", {
        error_message: error_data?.message,
      });
    }
  );
};

/**
 * Subscribe to real-time Dashboard summary values from Cloud Firestore.
 */
export const subscribe_dashboard_summary = (on_summary) => {
  if (!is_firebase_configured() || !firebase_db) {
    return () => {};
  }
  return onSnapshot(
    doc(firebase_db, DASHBOARD_COLLECTION, "summary"),
    (doc_snap) => {
      if (doc_snap.exists() && typeof on_summary === "function") {
        on_summary(doc_snap.data());
      }
    },
    () => {}
  );
};

/**
 * Upload attached images & documents into date-wise Firebase Storage folders:
 * smartscanner/<category_key>/<YYYY-MM-DD>/<reference_number>/<file_name>
 */
export const upload_pages_to_firebase_storage = async (document_record = {}, raw_pages = []) => {
  if (!firebase_storage || !Array.isArray(raw_pages) || raw_pages.length === 0) {
    return [];
  }

  const category_key = document_record.category_key || "manual_entries";
  const date_folder =
    document_record.date_folder ||
    String(document_record.scan_date || "").slice(0, 10) ||
    get_today_iso_date();
  const safe_ref = String(document_record.reference_number || document_record.document_id || "DOC")
    .replace(/[^A-Za-z0-9_-]/g, "_");

  const cloud_files = [];
  for (let idx = 0; idx < raw_pages.length; idx += 1) {
    const page_item = raw_pages[idx] || {};
    const data_url = String(page_item.image_url || "");
    if (!data_url.startsWith("data:")) {
      continue;
    }
    const raw_name = page_item.file_name || page_item.original_name || `page_${idx + 1}.jpg`;
    const safe_name = String(raw_name).replace(/[^A-Za-z0-9._-]/g, "_");
    const cloud_path = `smartscanner/${category_key}/${date_folder}/${safe_ref}/${safe_name}`;

    try {
      const storage_ref = ref(firebase_storage, cloud_path);
      await uploadString(storage_ref, data_url, "data_url");
      const download_url = await getDownloadURL(storage_ref);
      cloud_files.push({
        page_id: page_item.page_id || `PAGE_${idx + 1}`,
        file_name: safe_name,
        original_name: page_item.original_name || safe_name,
        source: page_item.source || "upload",
        storage_path: cloud_path,
        download_url,
        uploaded_at: new Date().toISOString(),
      });
    } catch (upload_err) {
      logError("Firebase Storage upload skipped", {
        cloud_path,
        error_message: upload_err?.message,
      });
    }
  }

  return cloud_files;
};

/**
 * Merge Cloud Firestore and local D-drive records so Dashboard summary counts
 * always include both local and cloud entries.
 */
const get_combined_local_and_cloud_docs = async (extra_doc = null, exclude_id = "") => {
  const [cloud_docs_raw, local_res_raw] = await Promise.all([
    list_firestore_documents().catch(() => []),
    list_local_documents({}).catch(() => ({ documents: [] })),
  ]);
  const combined_by_id = new Map();
  const candidates = [...cloud_docs_raw, ...(local_res_raw?.documents || [])];
  if (extra_doc) {
    candidates.push(extra_doc);
  }
  candidates.forEach((item) => {
    if (!item?.document_id || item.document_id === exclude_id) return;
    const prev = combined_by_id.get(item.document_id);
    if (!prev) {
      combined_by_id.set(item.document_id, item);
      return;
    }
    const t_prev = new Date(prev.updated_at || prev.scan_date || 0).getTime();
    const t_next = new Date(item.updated_at || item.scan_date || 0).getTime();
    if (t_next >= t_prev) {
      combined_by_id.set(item.document_id, {
        ...prev,
        ...item,
        page_count: Math.max(Number(prev.page_count || 0), Number(item.page_count || 0)),
      });
    }
  });
  return Array.from(combined_by_id.values());
};

/**
 * Extract explicit Register column fields (Material Inward Register, Returnable Gate
 * Pass Register, Non-Returnable Goods Register) for Firestore & FCM payloads.
 */
const build_register_fields_for_cloud = (document_record = {}) => {
  const wf = document_record.workflow_data || {};
  const cat = document_record.category_key || "";
  const materials = Array.isArray(wf.materials) ? wf.materials : [];
  const total_packages = materials.reduce((acc, row) => {
    const pkg = Number(row?.packages);
    return Number.isFinite(pkg) && pkg > 0 ? acc + pkg : acc;
  }, 0);
  const total_quantity = materials.reduce((acc, row) => {
    const qty = Number(row?.quantity);
    return Number.isFinite(qty) && qty > 0 ? acc + qty : acc;
  }, 0);

  if (cat === "material_inwards") {
    return strip_undefined({
      register_type: "Material Inward Register",
      sl_no: wf.sl_no || "",
      inward_no: wf.inward_no || document_record.reference_number || "",
      gate_entry_no: wf.gate_entry_no || "",
      date: wf.register_date || wf.dc_invoice_date || document_record.date_folder || "",
      in_time: wf.in_time || "",
      purchase_no: wf.purchase_no || "",
      vehicle_no: wf.vehicle_number || "",
      sender_name: wf.supplier_name || "",
      sender_address: wf.sender_address || "",
      material_and_sender: [wf.supplier_name, wf.sender_address].filter(Boolean).join(", "),
      materials,
      no_of_packages: total_packages,
      total_quantity,
      dc_invoice_number: wf.dc_invoice_number || "",
      dc_invoice_date: wf.dc_invoice_date || "",
      out_time: wf.exit_time || "",
      approved_by: wf.verified_by || "",
      driver_name: wf.driver_name || "",
      driver_signature: wf.driver_signature || "",
      security_signature: wf.security_signature || "",
      remarks: wf.remarks || wf.notes || "",
    });
  }

  if (cat === "returnable_gate_pass" || cat === "material_outwards_non_returnable") {
    const is_nrgp =
      cat === "material_outwards_non_returnable" || wf.pass_type === "non_returnable";
    return strip_undefined({
      register_type: is_nrgp
        ? "Non Returnable Goods Register"
        : "Returnable Gate Pass Register",
      pass_type: is_nrgp ? "non_returnable" : "returnable",
      reference_no: wf.pass_number || document_record.reference_number || "",
      gate_pass_no: wf.gate_pass_no || "",
      gate_entry_no: wf.gate_entry_no || "",
      date: wf.gp_date || document_record.date_folder || "",
      vehicle_no: wf.vehicle_number || "",
      in_time: is_nrgp ? wf.in_time || "" : wf.return_in_time || "",
      out_time: wf.outward_time || "",
      from_location: wf.from_location || "",
      materials_sent_to: wf.issued_to || "",
      department_name: wf.department_name || document_record.department_name || "",
      purpose: wf.purpose || "",
      taken_by: wf.taken_by || "",
      expected_return_date: is_nrgp ? "" : wf.expected_return_date || "",
      materials,
      total_quantity,
      approval_status: wf.approval_status || "",
      approved_by: wf.approved_by || "",
      driver_signature: is_nrgp ? wf.driver_signature || "" : wf.out_carrier_signature || "",
      security_signature: is_nrgp ? wf.security_signature || "" : wf.out_security_signature || "",
      return_date: is_nrgp ? "" : wf.return_date || "",
      return_vehicle_no: is_nrgp ? "" : wf.return_vehicle_number || "",
      return_in_time: is_nrgp ? "" : wf.return_in_time || "",
      return_gate_pass_no: is_nrgp ? "" : wf.return_gate_pass_no || "",
      materials_received: is_nrgp ? "" : wf.materials_received_notes || "",
      in_carrier_signature: is_nrgp ? "" : wf.in_carrier_signature || "",
      in_security_signature: is_nrgp ? "" : wf.in_security_signature || "",
      remarks: wf.remarks || wf.notes || "",
    });
  }

  return null;
};

/**
 * Persist a document's metadata, workflow JSON, OCR JSON, Storage links,
 * Base64 image payloads, live Dashboard counts, and an FCM notification outbox payload to Firestore.
 */
export const sync_document_to_firestore = async (document_record = {}, raw_pages = []) => {
  if (!is_firebase_configured() || !firebase_db || !document_record?.document_id) {
    return { synced: false, reason: "firebase_not_configured" };
  }

  const date_folder =
    document_record.date_folder ||
    String(document_record.scan_date || "").slice(0, 10) ||
    get_today_iso_date();

  const pages_for_upload =
    Array.isArray(raw_pages) && raw_pages.length > 0
      ? raw_pages
      : Array.isArray(document_record.pages)
        ? document_record.pages
        : [];

  const [uploaded_files, base64_images] = await Promise.all([
    upload_pages_to_firebase_storage({ ...document_record, date_folder }, pages_for_upload),
    prepare_firestore_base64_images(pages_for_upload, 640000),
  ]);

  const register_fields = build_register_fields_for_cloud(document_record);
  const resolved_base64_images =
    base64_images.length > 0
      ? base64_images
      : Array.isArray(document_record.uploaded_images_base64)
        ? document_record.uploaded_images_base64
        : [];
  const primary_image_base64 =
    resolved_base64_images[0]?.image_base64_url || document_record.image_base64 || "";

  const doc_payload = strip_undefined({
    document_id: document_record.document_id,
    reference_number: document_record.reference_number || "",
    document_title: document_record.document_title || "",
    category_key: document_record.category_key || "manual_entries",
    category_name: document_record.category_name || "",
    folder_name: document_record.folder_name || "",
    date_folder,
    entry_source: document_record.entry_source || "manual",
    workflow_type: document_record.workflow_type || "",
    workflow_data: document_record.workflow_data || null,
    register_fields,
    department_name: document_record.department_name || "",
    processing_status: document_record.processing_status || "",
    page_count: Number(
      document_record.page_count ||
        resolved_base64_images.length ||
        uploaded_files.length ||
        0
    ),
    ocr_confidence: Number(document_record.ocr_confidence || 0),
    extracted_fields: document_record.extracted_fields || {},
    ocr_json: document_record.ocr_json || {},
    ocr_table: Array.isArray(document_record.ocr_table) ? document_record.ocr_table : [],
    extracted_text: document_record.extracted_text || "",
    pages_meta: Array.isArray(document_record.pages_meta) ? document_record.pages_meta : [],
    uploaded_images_base64: resolved_base64_images,
    image_base64: primary_image_base64,
    cloud_files:
      uploaded_files.length > 0
        ? uploaded_files
        : Array.isArray(document_record.cloud_files)
          ? document_record.cloud_files
          : [],
    local_storage_path: document_record.storage_path || "",
    scan_date: document_record.scan_date || new Date().toISOString(),
    updated_at: document_record.updated_at || new Date().toISOString(),
    audit_history: Array.isArray(document_record.audit_history)
      ? document_record.audit_history
      : [],
    synced_at: serverTimestamp(),
  });

  await setDoc(doc(firebase_db, DOCS_COLLECTION, document_record.document_id), doc_payload, {
    merge: true,
  });

  // Recompute and persist live Dashboard summary counts in Firestore (merging local + cloud)
  const all_merged_docs = await get_combined_local_and_cloud_docs(doc_payload);
  const dashboard_summary = await sync_dashboard_summary_to_firestore(
    all_merged_docs.length > 0 ? all_merged_docs : [doc_payload],
    doc_payload
  );

  // Build FCM-ready notification payload containing live Dashboard counts, register fields & Base64 images
  const event_id = `${document_record.document_id}_${Date.now()}`;
  const notif_title = `${doc_payload.reference_number || "Entry"} · ${doc_payload.category_name || "SmartScanner"}`;
  const notif_body = dashboard_summary
    ? `Total: ${dashboard_summary.total_entries} · To Scan: ${dashboard_summary.total_to_be_scanned} · Material: ${dashboard_summary.kpi_values?.material_inwards_pending ?? 0} · Vehicle/RGP: ${dashboard_summary.kpi_values?.vehicle_and_gate_pass_pending ?? 0} · Egg: ${dashboard_summary.kpi_values?.egg_inward_pending ?? 0}`
    : doc_payload.document_title || "Saved to Cloud Firestore";

  // Keep event/outbox Base64 payloads within ~450 KB cap so Firestore event writes always succeed
  const event_base64_images =
    resolved_base64_images.length > 0 &&
    resolved_base64_images.reduce((sum, img) => sum + (img.size_bytes || 0), 0) <= 450000
      ? resolved_base64_images
      : resolved_base64_images.slice(0, 1).filter((img) => (img.size_bytes || 0) <= 450000);

  const event_payload = strip_undefined({
    event_id,
    document_id: document_record.document_id,
    reference_number: doc_payload.reference_number,
    document_title: doc_payload.document_title,
    category_key: doc_payload.category_key,
    category_name: doc_payload.category_name,
    entry_source: doc_payload.entry_source,
    processing_status: doc_payload.processing_status,
    date_folder,
    register_fields,
    workflow_data: doc_payload.workflow_data || null,
    cloud_files_count: doc_payload.cloud_files.length,
    uploaded_images_count: resolved_base64_images.length,
    uploaded_images_meta: resolved_base64_images.map((img) => ({
      page_id: img.page_id,
      file_name: img.file_name,
      mime_type: img.mime_type,
      size_bytes: img.size_bytes,
    })),
    uploaded_images_base64: event_base64_images,
    image_base64: event_base64_images[0]?.image_base64_url || "",
    dashboard_counts: dashboard_summary
      ? {
          total_entries: dashboard_summary.total_entries,
          total_manual_entries: dashboard_summary.total_manual_entries,
          total_to_be_scanned: dashboard_summary.total_to_be_scanned,
          today_entries_count: dashboard_summary.today_entries_count,
          overdue_returns_count: dashboard_summary.overdue_returns_count,
          due_soon_returns_count: dashboard_summary.due_soon_returns_count,
          kpi_values: dashboard_summary.kpi_values,
          counts_by_category: dashboard_summary.counts_by_category,
          pending_scan_by_category: dashboard_summary.pending_scan_by_category,
        }
      : null,
    notification: {
      title: notif_title,
      body: notif_body,
    },
    created_at: serverTimestamp(),
  });

  await Promise.all([
    setDoc(doc(firebase_db, EVENTS_COLLECTION, event_id), event_payload).catch(() => {}),
    setDoc(doc(firebase_db, FCM_OUTBOX_COLLECTION, event_id), {
      ...event_payload,
      status: "queued",
      target_route: doc_payload.page_count > 0 ? "/manual-entry" : "/",
    }).catch(() => {}),
  ]);

  logInfo("Synced document and Dashboard counts to Cloud Firestore", {
    document_id: document_record.document_id,
    project_id: firebase_config.projectId,
    total_entries: dashboard_summary?.total_entries,
    total_to_be_scanned: dashboard_summary?.total_to_be_scanned,
  });

  return {
    synced: true,
    document_id: document_record.document_id,
    project_id: firebase_config.projectId,
    cloud_files_count: doc_payload.cloud_files.length,
    dashboard_summary,
    fcm_event: event_payload,
  };
};

/**
 * Remove a deleted document from Cloud Firestore and refresh Dashboard counts.
 */
export const delete_firestore_document = async (document_id) => {
  if (!is_firebase_configured() || !firebase_db || !document_id) {
    return false;
  }
  await deleteDoc(doc(firebase_db, DOCS_COLLECTION, document_id));
  const remaining = await get_combined_local_and_cloud_docs(null, document_id);
  const summary = await sync_dashboard_summary_to_firestore(remaining);

  const event_id = `del_${document_id}_${Date.now()}`;
  await setDoc(doc(firebase_db, FCM_OUTBOX_COLLECTION, event_id), {
    event_id,
    event_type: "document_deleted",
    document_id,
    dashboard_counts: summary
      ? {
          total_entries: summary.total_entries,
          total_manual_entries: summary.total_manual_entries,
          total_to_be_scanned: summary.total_to_be_scanned,
          today_entries_count: summary.today_entries_count,
          kpi_values: summary.kpi_values,
          counts_by_category: summary.counts_by_category,
          pending_scan_by_category: summary.pending_scan_by_category,
        }
      : null,
    notification: {
      title: "Entry Deleted · SmartScanner",
      body: summary
        ? `Total: ${summary.total_entries} · To Scan: ${summary.total_to_be_scanned}`
        : "Document deleted",
    },
    status: "queued",
    target_route: "/",
    created_at: serverTimestamp(),
  }).catch(() => {});

  return true;
};

/**
 * Test live Cloud Firestore reachability and count synced records.
 */
export const test_firestore_connection = async () => {
  if (!is_firebase_configured() || !firebase_db) {
    throw new Error("Firebase is not configured in .env");
  }
  const [docs_snap, summary_data] = await Promise.all([
    getDocs(query(collection(firebase_db, DOCS_COLLECTION), limit(100))),
    get_firestore_dashboard_summary().catch(() => null),
  ]);
  return {
    ok: true,
    project_id: firebase_config.projectId,
    document_count: docs_snap.size,
    dashboard_summary: summary_data,
  };
};

/**
 * Sync an array of local documents into Cloud Firestore and refresh Dashboard counts.
 */
export const sync_all_documents_to_firestore = async (document_list = []) => {
  let synced_count = 0;
  let failed_count = 0;
  for (const doc_item of document_list) {
    try {
      const res = await sync_document_to_firestore(doc_item, doc_item.pages || []);
      if (res.synced) {
        synced_count += 1;
      } else {
        failed_count += 1;
      }
    } catch {
      failed_count += 1;
    }
  }
  const all_merged_docs = await get_combined_local_and_cloud_docs();
  const dashboard_summary = await sync_dashboard_summary_to_firestore(
    all_merged_docs.length > 0 ? all_merged_docs : document_list
  ).catch(() => null);
  return { synced_count, failed_count, dashboard_summary };
};
