/**
 * Shared utility helpers for SmartScanner.
 * Process: provide logging, id helpers, delays, downloads, and status maps
 * used across pages and service adapters.
 */

/**
 * Write an informational log entry to the console.
 * @param {string} message_text - Human-readable message
 * @param {object} [meta_data] - Optional structured context
 */
export const logInfo = (message_text, meta_data = {}) => {
  // Prefix logs so they are easy to filter in browser tooling
  console.info(`[SmartScanner][INFO] ${message_text}`, meta_data);
};

/**
 * Write an error log entry to the console.
 * @param {string} message_text - Human-readable error message
 * @param {object} [meta_data] - Optional structured error context
 */
export const logError = (message_text, meta_data = {}) => {
  // Keep error logs explicit for production diagnostics
  console.error(`[SmartScanner][ERROR] ${message_text}`, meta_data);
};

/**
 * Create an opaque document-style identifier for UI mock data.
 * @param {string} prefix_text - Short prefix such as DOC or INV
 * @returns {string} Opaque reference id
 */
export const create_opaque_id = (prefix_text = "DOC") => {
  // Combine prefix, timestamp fragment, and random suffix
  const time_part = Date.now().toString(36).toUpperCase();
  const random_part = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix_text}-${time_part}-${random_part}`;
};

/**
 * Simulate network latency for mock adapters.
 * @param {number} delay_ms - Milliseconds to wait
 * @returns {Promise<void>}
 */
export const wait_for = (delay_ms = 400) =>
  new Promise((resolve_fn) => {
    // Resolve after the configured delay
    setTimeout(resolve_fn, delay_ms);
  });

/**
 * Persist preferred OCR result view format (json | table).
 * @param {"json"|"table"} view_format
 */
export const set_ocr_view_format = (view_format = "json") => {
  const normalized_format = view_format === "table" ? "table" : "json";
  try {
    localStorage.setItem("smartscanner_ocr_view_format", normalized_format);
  } catch (error_data) {
    logError("Failed to save OCR view format", { error_message: error_data.message });
  }
  return normalized_format;
};

/**
 * Read preferred OCR result view format from local storage.
 * @returns {"json"|"table"}
 */
export const get_ocr_view_format = () => {
  try {
    const stored_format = localStorage.getItem("smartscanner_ocr_view_format");
    return stored_format === "table" ? "table" : "json";
  } catch (error_data) {
    logError("Failed to read OCR view format", { error_message: error_data.message });
    return "json";
  }
};

/**
 * Copy plain text to the system clipboard for JSON/OCR copy actions.
 * @param {string} text_value - Text to copy
 * @returns {Promise<boolean>} True when clipboard write succeeds
 */
export const copy_text_to_clipboard = async (text_value = "") => {
  const clipboard_text = String(text_value ?? "");
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(clipboard_text);
      logInfo("Clipboard copy succeeded", { text_length: clipboard_text.length });
      return true;
    }
    // Fallback for older browsers
    const text_area = document.createElement("textarea");
    text_area.value = clipboard_text;
    text_area.setAttribute("readonly", "");
    text_area.style.position = "fixed";
    text_area.style.left = "-9999px";
    document.body.appendChild(text_area);
    text_area.select();
    const copy_ok = document.execCommand("copy");
    document.body.removeChild(text_area);
    logInfo("Clipboard copy fallback used", { copy_ok });
    return Boolean(copy_ok);
  } catch (error_data) {
    logError("Clipboard copy failed", { error_message: error_data.message });
    return false;
  }
};

/**
 * Download a text blob as a file in the browser.
 * @param {string} file_name - Target download file name
 * @param {string} file_content - File body content
 * @param {string} mime_type - MIME type for the blob
 */
export const download_text_file = (file_name, file_content, mime_type = "text/plain") => {
  // Build a temporary object URL and trigger a click download
  const blob_data = new Blob([file_content], { type: mime_type });
  const object_url = URL.createObjectURL(blob_data);
  const link_element = document.createElement("a");
  link_element.href = object_url;
  link_element.download = file_name;
  document.body.appendChild(link_element);
  link_element.click();
  document.body.removeChild(link_element);
  URL.revokeObjectURL(object_url);
  logInfo("File download triggered", { file_name });
};

/**
 * Map processing status keys to display labels and badge colors.
 */
export const status_style_map = {
  registered: { label_text: "Registered", badge_class: "bg-blue-50 text-blue-700 ring-blue-200" },
  awaiting_approval: { label_text: "Awaiting Approval", badge_class: "bg-amber-50 text-amber-700 ring-amber-200" },
  pending_verification: { label_text: "Pending Verification", badge_class: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  verified: { label_text: "Verified", badge_class: "bg-teal-50 text-teal-700 ring-teal-200" },
  outward_recorded: { label_text: "Outward Recorded", badge_class: "bg-sky-50 text-sky-700 ring-sky-200" },
  partial: { label_text: "Partial Return", badge_class: "bg-orange-50 text-orange-700 ring-orange-200" },
  returned: { label_text: "Returned", badge_class: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  overdue: { label_text: "Overdue", badge_class: "bg-rose-50 text-rose-700 ring-rose-200" },
  closed: { label_text: "Closed", badge_class: "bg-slate-100 text-slate-700 ring-slate-300" },
  scanned: { label_text: "Scanned", badge_class: "bg-sky-50 text-sky-700 ring-sky-200" },
  ocr_processing: { label_text: "OCR Processing", badge_class: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  pending_validation: { label_text: "Pending Validation", badge_class: "bg-amber-50 text-amber-700 ring-amber-200" },
  approved: { label_text: "Approved", badge_class: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  rejected: { label_text: "Rejected", badge_class: "bg-rose-50 text-rose-700 ring-rose-200" },
  failed: { label_text: "Failed", badge_class: "bg-red-50 text-red-700 ring-red-200" },
  draft: { label_text: "Draft", badge_class: "bg-slate-50 text-slate-700 ring-slate-200" },
};

/**
 * Format a number with locale grouping for KPI cards.
 * @param {number} value_number - Numeric value
 * @returns {string}
 */
export const format_number = (value_number) =>
  new Intl.NumberFormat("en-IN").format(value_number ?? 0);

/**
 * Format a currency amount in INR for invoice-style fields.
 * @param {number} amount_value - Amount to format
 * @returns {string}
 */
export const format_currency = (amount_value) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(amount_value ?? 0);

/**
 * Clamp a zoom percentage into a safe preview range.
 * @param {number} zoom_value - Proposed zoom percent
 * @returns {number}
 */
export const clamp_zoom = (zoom_value) =>
  Math.min(300, Math.max(40, zoom_value));

/**
 * Resolve the scanner bridge URL; on LAN mobile/Android dev clients, route
 * through Vite's /bridge proxy instead of the phone's own localhost.
 * @returns {string}
 */
export const resolve_scanner_bridge_url = () => {
  const configured_url = import.meta.env.VITE_SCANNER_BRIDGE_URL || "http://localhost:3920";
  if (
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    !/^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname) &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configured_url)
  ) {
    return "/bridge";
  }
  return configured_url;
};
