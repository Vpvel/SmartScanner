/**
 * Mock adapters that simulate backend, OCR, and scanner-bridge APIs.
 * Process: keep in-memory stores empty by default; only reflect real session
 * scans/OCR/saves — no static demo documents or fake KPI charts.
 */
import { sample_documents, latest_activities, ocr_processing_history, scanner_devices } from "../../data/sampleDocuments";
import { sample_templates, get_template_by_category } from "../../data/sampleTemplates";
import { create_opaque_id, logInfo, wait_for } from "../../utils/common";

// Mutable in-memory stores — start cleared (no static seed data)
let document_store = [...sample_documents];
let template_store = structuredClone(sample_templates);
let activity_store = [...latest_activities];
let ocr_history_store = [...ocr_processing_history];

/**
 * Build live KPI/chart stats from the current document store only.
 */
const build_live_stats = () => {
  const total_documents_scanned = document_store.length;
  const total_pages_scanned = document_store.reduce(
    (sum_value, item) => sum_value + (item.page_count || 0),
    0
  );
  const ocr_processed = document_store.filter((item) =>
    ["pending_validation", "approved", "rejected", "ocr_processing"].includes(item.processing_status)
  ).length;
  const pending_validation = document_store.filter(
    (item) => item.processing_status === "pending_validation"
  ).length;
  const approved_documents = document_store.filter(
    (item) => item.processing_status === "approved"
  ).length;
  const failed_processing = document_store.filter(
    (item) => item.processing_status === "failed"
  ).length;
  const rejected_count = document_store.filter(
    (item) => item.processing_status === "rejected"
  ).length;
  const processing_count = document_store.filter(
    (item) => item.processing_status === "ocr_processing"
  ).length;

  // Category distribution from real documents only
  const category_count_map = {};
  document_store.forEach((item) => {
    const category_name = item.category_name || "Unknown";
    category_count_map[category_name] = (category_count_map[category_name] || 0) + 1;
  });
  const category_distribution = Object.entries(category_count_map).map(
    ([category_name, document_count]) => ({ category_name, document_count })
  );

  // Department volume from real documents only
  const department_count_map = {};
  document_store.forEach((item) => {
    const department_name = item.department_name || "Unknown";
    department_count_map[department_name] = (department_count_map[department_name] || 0) + 1;
  });
  const department_volume = Object.entries(department_count_map).map(
    ([department_name, document_count]) => ({ department_name, document_count })
  );

  // Daily activity from real scan dates
  const day_count_map = {};
  document_store.forEach((item) => {
    const day_label = new Date(item.scan_date).toLocaleDateString("en-IN", {
      month: "short",
      day: "numeric",
    });
    day_count_map[day_label] = (day_count_map[day_label] || 0) + 1;
  });
  const daily_scan_activity = Object.entries(day_count_map).map(([day_label, scan_count]) => ({
    day_label,
    scan_count,
  }));

  const completed_ocr = approved_documents + rejected_count + pending_validation;
  const ocr_success_rate =
    completed_ocr > 0
      ? Number((((approved_documents + pending_validation) / completed_ocr) * 100).toFixed(1))
      : 0;

  return {
    kpi_data: {
      total_documents_scanned,
      total_pages_scanned,
      ocr_processed,
      pending_validation,
      approved_documents,
      failed_processing,
    },
    daily_scan_activity,
    monthly_scan_volume: [],
    category_distribution,
    ocr_status_distribution: [
      { status_name: "Approved", status_count: approved_documents },
      { status_name: "Pending", status_count: pending_validation },
      { status_name: "Processing", status_count: processing_count },
      { status_name: "Failed", status_count: failed_processing },
      { status_name: "Rejected", status_count: rejected_count },
    ],
    department_volume,
    ocr_success_rate,
    validation_pending_count: pending_validation,
    avg_processing_seconds: document_store.length ? 0 : 0,
  };
};

/**
 * Clone current document store for safe external consumption.
 */
export const get_document_store = () => structuredClone(document_store);

/**
 * Detect scanners via the local bridge mock.
 */
export const mock_detect_scanners = async () => {
  await wait_for(350);
  logInfo("Mock scanner detection completed");
  // Prefer configured devices; otherwise provide a disconnected placeholder
  const device_list =
    scanner_devices.length > 0
      ? structuredClone(scanner_devices)
      : [
          {
            device_id: "mock_lide_300",
            device_name: "Canon CanoScan LiDE 300 (mock)",
            connection_status: "connected",
            interface_type: "WIA",
            supports_adf: false,
          },
        ];
  return { devices: device_list };
};

/**
 * Initiate a single-page scan and return a generated preview page.
 */
export const mock_initiate_scan = async (scan_options) => {
  await wait_for(700);
  const page_id = create_opaque_id("PAGE");
  // Escape text for safe SVG embedding
  const safe_device = String(scan_options.device_name || "Canon CanoScan LiDE 300")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const safe_color = String(scan_options.color_mode || "Color")
    .replace(/&/g, "&amp;");
  const preview_svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="600" height="800">
      <rect width="100%" height="100%" fill="#f8fafc"/>
      <rect x="40" y="40" width="520" height="720" fill="#ffffff" stroke="#94a3b8" stroke-width="2"/>
      <text x="70" y="100" font-family="Arial" font-size="22" fill="#0f172a">SmartScanner Preview</text>
      <text x="70" y="140" font-family="Arial" font-size="14" fill="#64748b">Device: ${safe_device}</text>
      <text x="70" y="170" font-family="Arial" font-size="14" fill="#64748b">DPI: ${scan_options.resolution_dpi} / ${safe_color}</text>
      <text x="70" y="200" font-family="Arial" font-size="14" fill="#64748b">Paper: ${scan_options.paper_size} / ${scan_options.image_format}</text>
      <rect x="70" y="240" width="460" height="12" rx="4" fill="#cbd5e1"/>
      <rect x="70" y="270" width="400" height="12" rx="4" fill="#e2e8f0"/>
      <rect x="70" y="300" width="430" height="12" rx="4" fill="#e2e8f0"/>
      <rect x="70" y="360" width="460" height="180" rx="8" fill="#eff6ff" stroke="#93c5fd"/>
      <text x="90" y="410" font-family="Arial" font-size="16" fill="#1d4ed8">Scanned page ${page_id}</text>
      <text x="90" y="445" font-family="Arial" font-size="13" fill="#334155">Mock scan (bridge offline or fallback)</text>
    </svg>
  `.trim();
  // Use base64 data URL for broad browser compatibility
  const image_url = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(preview_svg)))}`;
  logInfo("Mock scan completed", { page_id, scan_options });
  return {
    page_id,
    image_url,
    scanned_at: new Date().toISOString(),
    source: "mock",
  };
};

/**
 * Save a scanned document into the in-memory library.
 */
export const mock_save_document = async (document_payload) => {
  await wait_for(450);
  const entry_source = document_payload.entry_source === "manual" ? "manual" : "scan";
  const document_id = create_opaque_id(entry_source === "manual" ? "man" : "doc");
  const extracted_fields =
    document_payload.extracted_fields && typeof document_payload.extracted_fields === "object"
      ? { ...document_payload.extracted_fields }
      : {};
  const ocr_json =
    document_payload.ocr_json && typeof document_payload.ocr_json === "object"
      ? { ...document_payload.ocr_json }
      : { ...extracted_fields };
  const saved_document = {
    document_id,
    reference_number: document_payload.reference_number || create_opaque_id(entry_source === "manual" ? "MAN" : "REF"),
    document_title: document_payload.document_title || (entry_source === "manual" ? "Manual Entry" : "Untitled Scan"),
    category_key: document_payload.category_key || "material_inwards",
    category_name: document_payload.category_name || "Material Inwards",
    folder_name: document_payload.folder_name || document_payload.category_name || "Material Inwards",
    entry_source,
    department_name: document_payload.department_name || (entry_source === "manual" ? "Manual Entry" : "Unassigned"),
    scan_date: document_payload.scan_date || new Date().toISOString(),
    uploaded_by_label: document_payload.uploaded_by_label || (entry_source === "manual" ? "Manual Entry Form" : "Scanner Station 01"),
    processing_status: document_payload.processing_status || (entry_source === "manual" ? "approved" : "scanned"),
    page_count: Array.isArray(document_payload.pages) ? document_payload.pages.length : Number(document_payload.page_count || 0),
    ocr_confidence: Number(document_payload.ocr_confidence || 0),
    missing_fields: [],
    validation_errors: [],
    preview_color: "#dbeafe",
    extracted_fields,
    field_confidence: document_payload.field_confidence || {},
    field_labels: document_payload.field_labels || {},
    ocr_json,
    ocr_table: Array.isArray(document_payload.ocr_table) ? document_payload.ocr_table : [],
    workflow_type: document_payload.workflow_type || "",
    workflow_data:
      document_payload.workflow_data && typeof document_payload.workflow_data === "object"
        ? document_payload.workflow_data
        : null,
    extracted_text: document_payload.extracted_text || "",
    pages: document_payload.pages || [],
    storage_mode: "memory_fallback",
    audit_history: [
      {
        event_time: new Date().toLocaleString(),
        event_text: entry_source === "manual"
          ? "Manual entry saved (in-memory fallback — bridge offline)"
          : "Document saved (in-memory fallback — bridge offline)",
      },
    ],
  };
  document_store = [saved_document, ...document_store];
  activity_store = [
    {
      activity_id: create_opaque_id("act"),
      activity_text: `Document ${saved_document.reference_number} saved`,
      activity_time: "Just now",
      activity_type: entry_source === "manual" ? "manual" : "scan",
    },
    ...activity_store,
  ];
  logInfo("Mock document saved", { document_id });
  return saved_document;
};

/**
 * Persist OCR result payload produced by the OCR service (Tesseract).
 */
export const mock_update_document_ocr_result = async (document_id, ocr_result) => {
  const document_index = document_store.findIndex((item) => item.document_id === document_id);
  if (document_index < 0) {
    throw new Error("Document not found for OCR processing");
  }

  const updated_document = {
    ...document_store[document_index],
    ...ocr_result,
    document_id,
  };
  document_store[document_index] = updated_document;

  ocr_history_store = [
    {
      history_id: create_opaque_id("ocr"),
      reference_number: updated_document.reference_number,
      stage_name: "Completed",
      confidence_percent: updated_document.ocr_confidence || 0,
      processed_at: new Date().toLocaleString(),
    },
    ...ocr_history_store,
  ];

  activity_store = [
    {
      activity_id: create_opaque_id("act"),
      activity_text: `OCR completed for ${updated_document.reference_number}`,
      activity_time: "Just now",
      activity_type: "ocr",
    },
    ...activity_store,
  ];

  logInfo("OCR result saved to document store", { document_id });
  return structuredClone(updated_document);
};

/**
 * Legacy staged mock OCR kept for BatchScanning callers that only pass document_id.
 * Prefer process_document_ocr in ocrService which runs Tesseract on the scan image.
 */
export const mock_process_ocr = async (document_id, on_progress) => {
  // Delegate to a minimal empty-result update when used directly
  const stages = [
    { stage_name: "Receive image", progress_percent: 10 },
    { stage_name: "OpenCV preprocess", progress_percent: 30 },
    { stage_name: "Tesseract extract", progress_percent: 60 },
    { stage_name: "Ready for validation", progress_percent: 100 },
  ];
  for (const stage_item of stages) {
    await wait_for(250);
    if (typeof on_progress === "function") {
      on_progress(stage_item);
    }
  }

  const source_document = await mock_get_document(document_id);
  const template_data = get_template_by_category(source_document.category_key) || template_store[0];
  const extracted_fields = {};
  const field_confidence = {};
  (template_data?.field_definitions || []).forEach((field_item) => {
    extracted_fields[field_item.field_key] = "";
    field_confidence[field_item.field_key] = 0;
  });

  return mock_update_document_ocr_result(document_id, {
    ...source_document,
    processing_status: "pending_validation",
    ocr_confidence: 0,
    extracted_fields,
    field_confidence,
    extracted_text: source_document.extracted_text || "",
    missing_fields: (template_data?.field_definitions || [])
      .filter((field_item) => field_item.is_mandatory)
      .map((field_item) => field_item.field_key),
    audit_history: [
      ...(source_document.audit_history || []),
      { event_time: new Date().toLocaleString(), event_text: "OCR placeholder completed — use Process OCR for Tesseract" },
    ],
  });
};

/**
 * Search and filter documents from the mock store.
 */
export const mock_search_documents = async (filter_options = {}) => {
  await wait_for(300);
  let filtered_list = [...document_store];

  if (filter_options.search_text) {
    const search_lower = filter_options.search_text.toLowerCase();
    filtered_list = filtered_list.filter((item) => {
      const fields_text = JSON.stringify(item.ocr_json || item.extracted_fields || {}).toLowerCase();
      return (
        String(item.reference_number || "").toLowerCase().includes(search_lower) ||
        String(item.document_title || "").toLowerCase().includes(search_lower) ||
        String(item.category_name || "").toLowerCase().includes(search_lower) ||
        String(item.department_name || "").toLowerCase().includes(search_lower) ||
        String(item.extracted_text || "").toLowerCase().includes(search_lower) ||
        fields_text.includes(search_lower)
      );
    });
  }
  if (filter_options.category_key) {
    filtered_list = filtered_list.filter((item) => item.category_key === filter_options.category_key);
  }
  if (filter_options.department_name) {
    filtered_list = filtered_list.filter((item) => item.department_name === filter_options.department_name);
  }
  if (filter_options.processing_status) {
    filtered_list = filtered_list.filter((item) => item.processing_status === filter_options.processing_status);
  }
  if (filter_options.entry_source) {
    filtered_list = filtered_list.filter((item) => (item.entry_source || "scan") === filter_options.entry_source);
  }
  if (filter_options.date_from) {
    filtered_list = filtered_list.filter((item) => item.scan_date.slice(0, 10) >= filter_options.date_from);
  }
  if (filter_options.date_to) {
    filtered_list = filtered_list.filter((item) => item.scan_date.slice(0, 10) <= filter_options.date_to);
  }

  return { documents: filtered_list, total_count: filtered_list.length };
};

/**
 * Retrieve a single document by opaque id.
 */
export const mock_get_document = async (document_id) => {
  await wait_for(200);
  const found_document = document_store.find((item) => item.document_id === document_id);
  if (!found_document) {
    throw new Error("Document not found");
  }
  return structuredClone(found_document);
};

/**
 * Update extracted fields after manual review (supports dynamic labels).
 */
export const mock_update_extracted_fields = async (document_id, field_values) => {
  await wait_for(350);
  // Strip meta keys used by the review UI
  const next_field_labels = field_values?.__field_labels;
  const next_field_confidence = field_values?.__field_confidence;
  const next_extracted_text = field_values?.__extracted_text;
  const next_ocr_json = field_values?.__ocr_json;
  const clean_field_values = { ...(field_values || {}) };
  delete clean_field_values.__field_labels;
  delete clean_field_values.__field_confidence;
  delete clean_field_values.__extracted_text;
  delete clean_field_values.__ocr_json;

  document_store = document_store.map((item) =>
    item.document_id === document_id
      ? {
          ...item,
          extracted_fields:
            Object.keys(clean_field_values).length > 0
              ? { ...clean_field_values }
              : item.extracted_fields || {},
          // Persist flat key1/key2/key3 JSON snapshot when provided
          ocr_json:
            next_ocr_json && typeof next_ocr_json === "object"
              ? { ...next_ocr_json }
              : Object.keys(clean_field_values).length > 0
                ? { ...clean_field_values }
                : item.ocr_json || {},
          field_labels: next_field_labels || item.field_labels || {},
          field_confidence: next_field_confidence || item.field_confidence || {},
          extracted_text:
            typeof next_extracted_text === "string" ? next_extracted_text : item.extracted_text,
          audit_history: [
            ...(item.audit_history || []),
            { event_time: new Date().toLocaleString(), event_text: "OCR JSON (key1/key2/key3) updated by reviewer" },
          ],
        }
      : item
  );
  return mock_get_document(document_id);
};

/**
 * Approve or reject a document in the validation queue.
 */
export const mock_set_review_status = async (document_id, review_status, review_notes = "") => {
  await wait_for(400);
  document_store = document_store.map((item) =>
    item.document_id === document_id
      ? {
          ...item,
          processing_status: review_status,
          validation_errors: review_status === "rejected" && review_notes ? [review_notes] : item.validation_errors,
          audit_history: [
            ...(item.audit_history || []),
            {
              event_time: new Date().toLocaleString(),
              event_text: `Document ${review_status}${review_notes ? ` — ${review_notes}` : ""}`,
            },
          ],
        }
      : item
  );
  logInfo("Mock review status updated", { document_id, review_status });
  return mock_get_document(document_id);
};

/**
 * List and mutate templates.
 */
export const mock_list_templates = async () => {
  await wait_for(250);
  return structuredClone(template_store);
};

export const mock_save_template = async (template_payload) => {
  await wait_for(400);
  if (template_payload.template_id) {
    template_store = template_store.map((item) =>
      item.template_id === template_payload.template_id ? { ...item, ...template_payload } : item
    );
  } else {
    const new_template = {
      ...template_payload,
      template_id: create_opaque_id("tpl"),
      is_active: true,
    };
    template_store = [...template_store, new_template];
  }
  logInfo("Mock template saved");
  return structuredClone(template_store);
};

/**
 * Dashboard and report payloads — derived only from live session data.
 */
export const mock_get_dashboard = async () => {
  await wait_for(250);
  const live_stats = build_live_stats();
  return {
    kpi_data: live_stats.kpi_data,
    daily_scan_activity: live_stats.daily_scan_activity,
    category_distribution: live_stats.category_distribution,
    ocr_status_distribution: live_stats.ocr_status_distribution,
    recent_documents: document_store.slice(0, 6),
    latest_activities: activity_store.slice(0, 8),
  };
};

export const mock_get_reports = async () => {
  await wait_for(300);
  const live_stats = build_live_stats();
  return {
    daily_scan_activity: live_stats.daily_scan_activity,
    monthly_scan_volume: live_stats.monthly_scan_volume,
    category_distribution: live_stats.category_distribution,
    ocr_status_distribution: live_stats.ocr_status_distribution,
    department_volume: live_stats.department_volume,
    ocr_success_rate: live_stats.ocr_success_rate,
    validation_pending_count: live_stats.validation_pending_count,
    avg_processing_seconds: live_stats.avg_processing_seconds,
  };
};

export const mock_get_ocr_history = async () => {
  await wait_for(200);
  return structuredClone(ocr_history_store);
};

export const mock_delete_document = async (document_id) => {
  await wait_for(200);
  document_store = document_store.filter((item) => item.document_id !== document_id);
  return { deleted: true, document_id };
};

export const mock_get_validation_queue = async () => {
  await wait_for(250);
  return document_store.filter((item) =>
    ["pending_validation", "rejected"].includes(item.processing_status)
  );
};
