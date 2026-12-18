/**
 * SmartScanner local D-drive filesystem storage.
 * Process: create D:\SKM OCR Smart Scanner and 4 category subfolders, save
 * documents as human-browsable folders (document.json, ocr.json, page_N images),
 * and serve search, retrieval, update, delete, report, and Explorer actions.
 */
import fs from "fs/promises";
import path from "path";
import { spawn } from "child_process";
import {
  SQLITE_DB_PATH,
  delete_sqlite_document,
  get_app_setting,
  get_storage_mode,
  list_sqlite_documents,
  set_app_setting,
  upsert_sqlite_document,
} from "./sqliteStore.js";
import {
  delete_mysql_document,
  list_mysql_documents,
  upsert_mysql_document,
} from "./mysqlStore.js";

// Default root on D: drive; override via LOCAL_STORAGE_ROOT env var if needed
export const STORAGE_ROOT = path.resolve(
  process.env.LOCAL_STORAGE_ROOT || "D:\\SKM OCR Smart Scanner"
);

// Fixed 6-category folder structure matching the UI and image workflows
export const STORAGE_CATEGORIES = [
  {
    category_key: "vehicle_entry",
    category_name: "Vehicle Entry & Registration",
    folder_name: "Vehicle Entry & Registration",
  },
  {
    category_key: "material_inwards",
    category_name: "Material Inwards",
    folder_name: "Material Inwards",
  },
  {
    category_key: "returnable_gate_pass",
    category_name: "Returnable Gate Pass",
    folder_name: "Returnable Gate Pass",
  },
  {
    category_key: "egg_purchasing",
    category_name: "Egg Purchasing",
    folder_name: "Egg Purchasing",
  },
  {
    category_key: "material_outwards_non_returnable",
    category_name: "Material Outwards - Non-Returnable",
    folder_name: "Material Outwards - Non-Returnable",
  },
  {
    category_key: "eway_bill",
    category_name: "E-Way Bills",
    folder_name: "E-Way Bills",
  },
  {
    category_key: "manual_entries",
    category_name: "Manual Entries",
    folder_name: "Manual Entries",
  },
];

const RESERVED_WINDOWS_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

const MIME_TO_EXT = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/tiff": "tiff",
  "image/webp": "webp",
  "image/bmp": "bmp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/csv": "csv",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/rtf": "rtf",
};

const EXT_TO_MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".tiff": "image/tiff",
  ".tif": "image/tiff",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".rtf": "application/rtf",
};

const SAFE_DOC_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "tiff",
  "tif",
  "webp",
  "bmp",
  "gif",
  "svg",
  "pdf",
  "txt",
  "csv",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "rtf",
]);

/**
 * Format a date as local YYYY-MM-DD for date-wise folder organization.
 */
const get_local_date_folder = (date_input = null) => {
  const parsed = date_input ? new Date(date_input) : new Date();
  const safe_date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const year = safe_date.getFullYear();
  const month = String(safe_date.getMonth() + 1).padStart(2, "0");
  const day = String(safe_date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const is_date_folder_name = (folder_name = "") => /^\d{4}-\d{2}-\d{2}$/.test(folder_name);

/**
 * Look up category metadata by key; default to manual_entries if unknown.
 */
export const resolve_category = (category_key) => {
  const normalized_key = String(category_key || "").trim().toLowerCase();
  const matched = STORAGE_CATEGORIES.find(
    (item) =>
      item.category_key === normalized_key ||
      item.category_name.toLowerCase() === normalized_key ||
      item.folder_name.toLowerCase() === normalized_key
  );
  return matched || STORAGE_CATEGORIES[0];
};

/**
 * Verify a target path resides inside STORAGE_ROOT to prevent traversal.
 */
const ensure_inside_root = (target_path) => {
  const resolved_root = path.resolve(STORAGE_ROOT).toLowerCase();
  const resolved_target = path.resolve(target_path).toLowerCase();
  const root_prefix = resolved_root.endsWith(path.sep)
    ? resolved_root
    : `${resolved_root}${path.sep}`;

  if (resolved_target !== resolved_root && !resolved_target.startsWith(root_prefix)) {
    throw new Error("Invalid storage path outside configured root folder");
  }
  return path.resolve(target_path);
};

/**
 * Replace ASCII control characters (0-31) safely without control-char regexes.
 */
const replace_control_chars = (text_value) => {
  let output = "";
  for (let index_number = 0; index_number < text_value.length; index_number += 1) {
    const code = text_value.charCodeAt(index_number);
    output += code < 32 ? "_" : text_value[index_number];
  }
  return output;
};

/**
 * Make a string safe for use as a Windows folder or file name segment.
 */
const sanitize_segment = (raw_value, fallback_value = "item") => {
  const cleaned = replace_control_chars(String(raw_value || ""))
    .replace(/[<>:"/\\|?*]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "")
    .slice(0, 60);

  if (!cleaned || RESERVED_WINDOWS_NAMES.test(cleaned)) {
    return fallback_value;
  }
  return cleaned;
};

/**
 * Validate a document id so callers cannot inject path separators.
 */
const validate_document_id = (document_id) => {
  const cleaned_id = String(document_id || "").trim();
  if (!cleaned_id || !/^[A-Za-z0-9_-]{3,100}$/.test(cleaned_id)) {
    throw new Error("Invalid document_id format");
  }
  return cleaned_id;
};

/**
 * Generate a compact opaque document id matching frontend format.
 */
const create_document_id = (prefix_text = "doc") => {
  const time_part = Date.now().toString(36).toUpperCase();
  const random_part = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix_text}-${time_part}-${random_part}`;
};

/**
 * Create root folder and all 4 category folders if missing.
 */
export const ensure_storage_structure = async () => {
  await fs.mkdir(STORAGE_ROOT, { recursive: true });
  for (const category_item of STORAGE_CATEGORIES) {
    const category_dir = ensure_inside_root(path.join(STORAGE_ROOT, category_item.folder_name));
    await fs.mkdir(category_dir, { recursive: true });
  }
};

/**
 * Parse a base64 data URL into buffer, MIME type, and file extension.
 */
const parse_data_url = (data_url, fallback_name = "") => {
  const match_result = /^data:([^;,]+);base64,(.+)$/s.exec(String(data_url || ""));
  if (!match_result) {
    return null;
  }
  const mime_type = match_result[1].toLowerCase().trim();
  const image_buffer = Buffer.from(match_result[2], "base64");
  const name_ext = path.extname(String(fallback_name || "")).replace(".", "").toLowerCase();
  const file_ext =
    MIME_TO_EXT[mime_type] ||
    (SAFE_DOC_EXTENSIONS.has(name_ext) ? (name_ext === "jpeg" ? "jpg" : name_ext) : "bin");
  return { mime_type, image_buffer, file_ext };
};

/**
 * Check if a filesystem path exists.
 */
const path_exists = async (target_path) => {
  try {
    await fs.access(target_path);
    return true;
  } catch {
    return false;
  }
};

/**
 * Write JSON atomically (write temp file then rename) to avoid partial files.
 */
const write_json_file = async (target_path, data_object) => {
  const safe_target = ensure_inside_root(target_path);
  const temp_path = `${safe_target}.tmp`;
  await fs.writeFile(temp_path, JSON.stringify(data_object, null, 2), "utf8");
  await fs.rename(temp_path, safe_target);
};

/**
 * Persist page images and documentation files inside doc_dir.
 */
const write_page_files = async (doc_dir, pages = []) => {
  const pages_meta = [];

  for (let index_number = 0; index_number < pages.length; index_number += 1) {
    const page_item = pages[index_number] || {};
    const parsed = parse_data_url(
      page_item.image_url,
      page_item.original_name || page_item.file_name || ""
    );
    if (!parsed) {
      continue;
    }
    const is_image = parsed.mime_type.startsWith("image/");
    const raw_base = page_item.original_name
      ? path.basename(page_item.original_name, path.extname(page_item.original_name))
      : "";
    const file_name = is_image
      ? `page_${index_number + 1}.${parsed.file_ext}`
      : `doc_${index_number + 1}${raw_base ? `_${sanitize_segment(raw_base, "file")}` : ""}.${parsed.file_ext}`;
    const file_path = ensure_inside_root(path.join(doc_dir, file_name));
    await fs.writeFile(file_path, parsed.image_buffer);
    pages_meta.push({
      page_id: page_item.page_id || `PAGE_${index_number + 1}`,
      file_name,
      original_name: page_item.original_name || file_name,
      mime_type: parsed.mime_type,
      scanned_at: page_item.scanned_at || new Date().toISOString(),
      source: page_item.source || "wia_bridge",
    });
  }

  return pages_meta;
};

/**
 * Save a date-wise copy of attached images & documents under D:\SKM OCR Smart Scanner\Date-Wise Copies\<YYYY-MM-DD>\<Category>\.
 */
const save_date_wise_copies = async ({
  date_folder,
  category_item,
  reference_number,
  doc_dir,
  pages_meta = [],
}) => {
  if (!pages_meta || pages_meta.length === 0) {
    return "";
  }
  const safe_date = is_date_folder_name(date_folder) ? date_folder : get_local_date_folder();
  const safe_ref = sanitize_segment(reference_number, "DOC");
  const copy_dir = ensure_inside_root(
    path.join(STORAGE_ROOT, "Date-Wise Copies", safe_date, category_item.folder_name)
  );
  await fs.mkdir(copy_dir, { recursive: true });

  for (const meta_item of pages_meta) {
    if (!meta_item?.file_name) continue;
    const src_path = ensure_inside_root(path.join(doc_dir, path.basename(meta_item.file_name)));
    if (!(await path_exists(src_path))) continue;
    const dest_name = `${safe_ref}_${path.basename(meta_item.file_name)}`;
    const dest_path = ensure_inside_root(path.join(copy_dir, dest_name));
    await fs.copyFile(src_path, dest_path);
  }
  return copy_dir;
};

/**
 * Read saved page images back as data URLs for browser preview, crop, and OCR.
 */
const hydrate_pages = async (doc_dir, pages_meta = []) => {
  const hydrated = [];
  for (const meta_item of pages_meta) {
    if (!meta_item?.file_name) {
      continue;
    }
    const safe_file_name = path.basename(meta_item.file_name);
    const file_path = ensure_inside_root(path.join(doc_dir, safe_file_name));
    if (!(await path_exists(file_path))) {
      continue;
    }
    const file_buffer = await fs.readFile(file_path);
    const file_ext = path.extname(safe_file_name).toLowerCase();
    const mime_type = meta_item.mime_type || EXT_TO_MIME[file_ext] || "application/octet-stream";
    hydrated.push({
      page_id: meta_item.page_id,
      file_name: safe_file_name,
      original_name: meta_item.original_name || safe_file_name,
      mime_type,
      scanned_at: meta_item.scanned_at,
      source: meta_item.source,
      image_url: `data:${mime_type};base64,${file_buffer.toString("base64")}`,
    });
  }
  return hydrated;
};

/**
 * Compute automatic due / overdue return alert for Returnable Gate Pass records.
 */
const compute_return_alert = (document_data = {}) => {
  const is_non_returnable =
    document_data.category_key === "material_outwards_non_returnable" ||
    document_data.workflow_data?.pass_type === "non_returnable";
  const is_rgp =
    !is_non_returnable &&
    (document_data.category_key === "returnable_gate_pass" ||
      document_data.workflow_type === "returnable_gate_pass");
  if (!is_rgp) {
    return { return_alert: "", days_to_return: null };
  }
  const status_key = String(document_data.processing_status || "").toLowerCase();
  if (["returned", "closed", "rejected"].includes(status_key)) {
    return { return_alert: "", days_to_return: null };
  }
  const expected_date_str =
    document_data.workflow_data?.expected_return_date ||
    document_data.ocr_json?.expected_return_date ||
    "";
  if (!/^\d{4}-\d{2}-\d{2}/.test(String(expected_date_str))) {
    return { return_alert: "", days_to_return: null };
  }
  const now_local = new Date();
  const today_start = new Date(
    now_local.getFullYear(),
    now_local.getMonth(),
    now_local.getDate()
  ).getTime();
  const [year_num, month_num, day_num] = String(expected_date_str)
    .slice(0, 10)
    .split("-")
    .map(Number);
  const due_start = new Date(year_num, month_num - 1, day_num).getTime();
  const days_to_return = Math.round((due_start - today_start) / (24 * 60 * 60 * 1000));

  if (days_to_return < 0) {
    return { return_alert: "overdue", days_to_return };
  }
  if (days_to_return <= 2) {
    return { return_alert: "due_soon", days_to_return };
  }
  return { return_alert: "", days_to_return };
};

/**
 * Scan all category folders (including YYYY-MM-DD date subfolders) and read document.json records from disk.
 */
const read_folder_document_entries = async () => {
  await ensure_storage_structure();
  const entries = [];

  const try_push_doc_dir = async (doc_dir, category_item) => {
    const doc_json_path = ensure_inside_root(path.join(doc_dir, "document.json"));
    if (!(await path_exists(doc_json_path))) {
      return;
    }
    try {
      const raw_text = await fs.readFile(doc_json_path, "utf8");
      const parsed_doc = JSON.parse(raw_text);
      if (!parsed_doc?.document_id) {
        return;
      }
      const alert_meta = compute_return_alert({
        ...parsed_doc,
        category_key: parsed_doc.category_key || category_item.category_key,
      });
      entries.push({
        doc_dir,
        category_item,
        document: {
          ...parsed_doc,
          category_key: parsed_doc.category_key || category_item.category_key,
          category_name: parsed_doc.category_name || category_item.category_name,
          folder_name: category_item.folder_name,
          storage_path: doc_dir,
          return_alert: alert_meta.return_alert,
          days_to_return: alert_meta.days_to_return,
        },
      });
    } catch (error_data) {
      console.warn("[storage] skipping unreadable document.json:", doc_json_path, error_data.message);
    }
  };

  for (const category_item of STORAGE_CATEGORIES) {
    const category_dir = ensure_inside_root(path.join(STORAGE_ROOT, category_item.folder_name));
    const dir_items = await fs.readdir(category_dir, { withFileTypes: true }).catch(() => []);

    for (const dir_entry of dir_items) {
      if (!dir_entry.isDirectory()) {
        continue;
      }
      const candidate_dir = ensure_inside_root(path.join(category_dir, dir_entry.name));
      if (is_date_folder_name(dir_entry.name)) {
        const dated_items = await fs.readdir(candidate_dir, { withFileTypes: true }).catch(() => []);
        for (const sub_entry of dated_items) {
          if (!sub_entry.isDirectory()) continue;
          const dated_doc_dir = ensure_inside_root(path.join(candidate_dir, sub_entry.name));
          await try_push_doc_dir(dated_doc_dir, category_item);
        }
      } else {
        await try_push_doc_dir(candidate_dir, category_item);
      }
    }
  }

  return entries;
};

/**
 * Read entries using the active storage mode (SQLite DB or D-drive folders).
 */
const read_all_document_entries = async () => {
  const mode = get_storage_mode();
  let entries;

  if (mode === "mysql") {
    const mysql_docs = await list_mysql_documents();
    entries = mysql_docs.map((doc) => {
      const category_item = resolve_category(doc.category_key);
      const alert_meta = compute_return_alert({ ...doc, category_key: category_item.category_key });
      const fallback_dir = ensure_inside_root(
        path.join(STORAGE_ROOT, category_item.folder_name, `${sanitize_segment(doc.reference_number, "DOC")}__${doc.document_id}`)
      );
      return {
        doc_dir: doc.storage_path ? ensure_inside_root(doc.storage_path) : fallback_dir,
        category_item,
        document: {
          ...doc,
          category_key: category_item.category_key,
          category_name: doc.category_name || category_item.category_name,
          folder_name: category_item.folder_name,
          storage_path: doc.storage_path || fallback_dir,
          return_alert: alert_meta.return_alert,
          days_to_return: alert_meta.days_to_return,
        },
      };
    });
  } else if (mode === "sqlite") {
    const sqlite_docs = list_sqlite_documents();
    entries = sqlite_docs.map((doc) => {
      const category_item = resolve_category(doc.category_key);
      const alert_meta = compute_return_alert({ ...doc, category_key: category_item.category_key });
      const fallback_dir = ensure_inside_root(
        path.join(STORAGE_ROOT, category_item.folder_name, `${sanitize_segment(doc.reference_number, "DOC")}__${doc.document_id}`)
      );
      return {
        doc_dir: doc.storage_path ? ensure_inside_root(doc.storage_path) : fallback_dir,
        category_item,
        document: {
          ...doc,
          category_key: category_item.category_key,
          category_name: doc.category_name || category_item.category_name,
          folder_name: category_item.folder_name,
          storage_path: doc.storage_path || fallback_dir,
          return_alert: alert_meta.return_alert,
          days_to_return: alert_meta.days_to_return,
        },
      };
    });
  } else {
    entries = await read_folder_document_entries();
  }

  // Newest scans / entries first
  entries.sort((left_item, right_item) => {
    const left_time = new Date(left_item.document.scan_date || left_item.document.updated_at || 0).getTime();
    const right_time = new Date(right_item.document.scan_date || right_item.document.updated_at || 0).getTime();
    return right_time - left_time;
  });

  return entries;
};

/**
 * Sync all document.json records from D-drive folders into smartscanner.db.
 */
export const sync_folders_to_sqlite = async () => {
  const folder_entries = await read_folder_document_entries();
  for (const entry_item of folder_entries) {
    upsert_sqlite_document(entry_item.document);
  }
  return {
    synced_count: folder_entries.length,
    db_path: SQLITE_DB_PATH,
  };
};

/**
 * Sync all active documents (from folders/SQLite) into MySQL 8.4.
 */
export const sync_records_to_mysql = async () => {
  const current_mode = get_storage_mode();
  const source_entries =
    current_mode === "sqlite"
      ? await read_all_document_entries()
      : await read_folder_document_entries();
  for (const entry_item of source_entries) {
    await upsert_mysql_document(entry_item.document);
  }
  return {
    synced_count: source_entries.length,
    source_mode: current_mode,
  };
};

/**
 * Find a stored document entry by its document_id.
 */
const find_document_entry = async (document_id) => {
  const safe_id = validate_document_id(document_id);
  const all_entries = await read_all_document_entries();
  return all_entries.find((entry_item) => entry_item.document.document_id === safe_id) || null;
};

/**
 * Build a readable plain-text summary from key/value fields when text is blank.
 */
const format_fields_as_text = (field_map = {}) =>
  Object.entries(field_map)
    .filter(([key_name]) => String(key_name || "").trim())
    .map(([key_name, value_data]) => `${key_name}: ${value_data ?? ""}`)
    .join("\n");

/**
 * Persist ocr.json alongside document.json when fields exist.
 */
const sync_ocr_json_file = async (doc_dir, document_record) => {
  const ocr_payload =
    document_record.ocr_json && Object.keys(document_record.ocr_json).length > 0
      ? document_record.ocr_json
      : document_record.extracted_fields && Object.keys(document_record.extracted_fields).length > 0
        ? document_record.extracted_fields
        : null;

  if (ocr_payload) {
    await write_json_file(path.join(doc_dir, "ocr.json"), ocr_payload);
  }
};

/**
 * Run storage writes one at a time so two saves cannot claim the same number.
 */
let write_queue = Promise.resolve();
const run_exclusive = (task) => {
  const result = write_queue.then(task);
  write_queue = result.catch(() => {});
  return result;
};

const get_last_issued_number = (prefix) =>
  Number(get_app_setting(`last_issued_${prefix}`, "0")) || 0;

/**
 * Remember the highest number used per prefix so deleted numbers are not reused.
 */
const remember_issued_reference = (reference_number) => {
  const match_result = /^([A-Z0-9]{1,8})-(\d+)$/i.exec(String(reference_number || "").trim());
  if (!match_result) return;
  const prefix = match_result[1].toUpperCase();
  const issued_number = Number(match_result[2]);
  if (Number.isSafeInteger(issued_number) && issued_number > get_last_issued_number(prefix)) {
    set_app_setting(`last_issued_${prefix}`, String(issued_number));
  }
};

/**
 * Generate the next unique sequential reference number (e.g. SGE-0001, RGP-0001).
 */
export const get_next_reference_number = async (prefix_raw = "SGE") => {
  const safe_prefix = String(prefix_raw || "SGE")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8) || "SGE";
  const entries = await read_all_document_entries();
  const pattern = new RegExp(`^${safe_prefix}-(\\d+)$`, "i");
  let max_number = get_last_issued_number(safe_prefix);

  for (const entry_item of entries) {
    const candidates = [
      entry_item.document.reference_number,
      entry_item.document.workflow_data?.gate_entry_no,
      entry_item.document.workflow_data?.pass_number,
      entry_item.document.workflow_data?.inward_no,
    ];
    for (const candidate_text of candidates) {
      const match_result = pattern.exec(String(candidate_text || "").trim());
      if (match_result) {
        const parsed_num = Number(match_result[1]);
        if (Number.isFinite(parsed_num) && parsed_num > max_number) {
          max_number = parsed_num;
        }
      }
    }
  }

  const next_number = max_number + 1;
  return {
    prefix: safe_prefix,
    sequence_number: next_number,
    reference_number: `${safe_prefix}-${String(next_number).padStart(4, "0")}`,
  };
};

/**
 * Return storage root info and live per-category document counts.
 */
export const get_storage_info = async () => {
  const entries = await read_all_document_entries();
  const count_map = {};
  let overdue_returns_count = 0;
  let due_soon_returns_count = 0;
  for (const entry_item of entries) {
    const key_name = entry_item.category_item.category_key;
    count_map[key_name] = (count_map[key_name] || 0) + 1;
    if (entry_item.document.return_alert === "overdue") {
      overdue_returns_count += 1;
    } else if (entry_item.document.return_alert === "due_soon") {
      due_soon_returns_count += 1;
    }
  }

  return {
    storage_root: STORAGE_ROOT,
    storage_mode: get_storage_mode(),
    sqlite_db_path: SQLITE_DB_PATH,
    exists: await path_exists(STORAGE_ROOT),
    total_documents: entries.length,
    overdue_returns_count,
    due_soon_returns_count,
    categories: STORAGE_CATEGORIES.map((category_item) => ({
      ...category_item,
      folder_path: path.join(STORAGE_ROOT, category_item.folder_name),
      document_count: count_map[category_item.category_key] || 0,
    })),
  };
};

/**
 * Search and filter documents stored on D: drive (metadata only for speed).
 */
export const list_documents = async (filter_options = {}) => {
  const entries = await read_all_document_entries();
  let document_list = entries.map((entry_item) => entry_item.document);

  if (filter_options.search_text) {
    const search_lower = String(filter_options.search_text).toLowerCase().trim();
    document_list = document_list.filter((item) => {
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
    const target_category = resolve_category(filter_options.category_key).category_key;
    document_list = document_list.filter((item) => item.category_key === target_category);
  }
  if (filter_options.department_name) {
    document_list = document_list.filter(
      (item) => item.department_name === filter_options.department_name
    );
  }
  if (filter_options.processing_status) {
    document_list = document_list.filter(
      (item) => item.processing_status === filter_options.processing_status
    );
  }
  if (filter_options.return_alert) {
    document_list = document_list.filter(
      (item) => item.return_alert === filter_options.return_alert
    );
  }
  if (filter_options.entry_source) {
    document_list = document_list.filter(
      (item) => (item.entry_source || "scan") === filter_options.entry_source
    );
  }
  if (filter_options.date_from) {
    document_list = document_list.filter(
      (item) => String(item.scan_date || "").slice(0, 10) >= filter_options.date_from
    );
  }
  if (filter_options.date_to) {
    document_list = document_list.filter(
      (item) => String(item.scan_date || "").slice(0, 10) <= filter_options.date_to
    );
  }

  return {
    documents: document_list,
    total_count: document_list.length,
    storage_root: STORAGE_ROOT,
  };
};

/**
 * Retrieve a single document including hydrated base64 page images.
 */
export const get_document_by_id = async (document_id) => {
  const entry = await find_document_entry(document_id);
  if (!entry) {
    return null;
  }
  const hydrated_pages = await hydrate_pages(entry.doc_dir, entry.document.pages_meta || []);
  return {
    ...entry.document,
    pages: hydrated_pages,
  };
};

const CATEGORY_REF_PREFIX = {
  vehicle_entry: "SGE",
  material_inwards: "MIN",
  returnable_gate_pass: "RGP",
  egg_purchasing: "EGI",
  material_outwards_non_returnable: "NRGP",
  eway_bill: "EWB",
  manual_entries: "MAN",
};

/**
 * Create a new document folder under the chosen category on D: drive.
 */
export const save_document = (document_payload = {}) =>
  run_exclusive(() => save_document_unlocked(document_payload));

const save_document_unlocked = async (document_payload = {}) => {
  await ensure_storage_structure();

  const category_item = resolve_category(document_payload.category_key);
  const entry_source = document_payload.entry_source === "manual" ? "manual" : "scan";
  const prefix_text = entry_source === "manual" ? "man" : "doc";
  const document_id = document_payload.document_id
    ? validate_document_id(document_payload.document_id)
    : create_document_id(prefix_text);

  let raw_ref = String(document_payload.reference_number || "").trim();
  let auto_id_reassigned = false;
  const workflow_type = document_payload.workflow_type || "";
  const is_nrgp_entry =
    workflow_type === "returnable_gate_pass" &&
    (document_payload.workflow_data?.pass_type === "non_returnable" ||
      category_item.category_key === "material_outwards_non_returnable");
  const ref_prefix = is_nrgp_entry
    ? "NRGP"
    : CATEGORY_REF_PREFIX[workflow_type] ||
      CATEGORY_REF_PREFIX[category_item.category_key] ||
      (entry_source === "manual" ? "MAN" : "REF");

  // Enforce unique sequential auto-IDs for manual entries (prevents duplicate SGE/MIN/RGP/EGI/MAN)
  if (entry_source === "manual") {
    const existing_entries = await read_all_document_entries();
    const is_duplicate =
      raw_ref &&
      existing_entries.some(
        (entry_item) =>
          String(entry_item.document.reference_number || "").toLowerCase() === raw_ref.toLowerCase()
      );
    if (!raw_ref || raw_ref.toUpperCase() === "AUTO" || is_duplicate) {
      const next_seq = await get_next_reference_number(ref_prefix);
      raw_ref = next_seq.reference_number;
      auto_id_reassigned = Boolean(is_duplicate);
    }
  } else if (!raw_ref) {
    raw_ref = create_document_id("REF");
  }

  const reference_number = raw_ref;
  const date_folder = get_local_date_folder(document_payload.scan_date);
  const folder_label = `${sanitize_segment(reference_number, "DOC")}__${document_id}`;
  const category_dir = ensure_inside_root(path.join(STORAGE_ROOT, category_item.folder_name));
  const doc_dir = ensure_inside_root(path.join(category_dir, date_folder, folder_label));

  const mode = get_storage_mode();
  const should_write_folder_json = mode === "both" || mode === "folder";
  const should_write_sqlite = mode === "both" || mode === "sqlite";
  const should_write_mysql = mode === "mysql";

  const incoming_pages = Array.isArray(document_payload.pages) ? document_payload.pages : [];
  if (should_write_folder_json || incoming_pages.length > 0) {
    await fs.mkdir(doc_dir, { recursive: true });
  }
  const pages_meta = await write_page_files(doc_dir, incoming_pages);
  const date_copy_dir = await save_date_wise_copies({
    date_folder,
    category_item,
    reference_number,
    doc_dir,
    pages_meta,
  });

  // Keep workflow_data and ocr_json aligned if backend assigned a fresh sequential ID
  const synced_workflow_data =
    document_payload.workflow_data && typeof document_payload.workflow_data === "object"
      ? { ...document_payload.workflow_data }
      : null;
  const synced_fields =
    document_payload.extracted_fields && typeof document_payload.extracted_fields === "object"
      ? { ...document_payload.extracted_fields }
      : {};
  const synced_ocr_json =
    document_payload.ocr_json && typeof document_payload.ocr_json === "object"
      ? { ...document_payload.ocr_json }
      : { ...synced_fields };

  if (entry_source === "manual" && synced_workflow_data) {
    if (workflow_type === "vehicle_entry") {
      synced_workflow_data.gate_entry_no = reference_number;
      synced_fields.gate_entry_no = reference_number;
      synced_ocr_json.gate_entry_no = reference_number;
    } else if (workflow_type === "material_inwards" || workflow_type === "egg_purchasing") {
      synced_workflow_data.inward_no = reference_number;
      synced_fields.inward_no = reference_number;
      synced_ocr_json.inward_no = reference_number;
    } else if (workflow_type === "returnable_gate_pass") {
      synced_workflow_data.pass_number = reference_number;
      synced_fields.pass_number = reference_number;
      synced_ocr_json.pass_number = reference_number;
    }
  }

  const extracted_fields = synced_fields;
  const ocr_json = synced_ocr_json;
  const extracted_text =
    typeof document_payload.extracted_text === "string" && document_payload.extracted_text.trim()
      ? document_payload.extracted_text
      : entry_source === "manual"
        ? format_fields_as_text(ocr_json)
        : "";

  const now_iso = new Date().toISOString();
  const document_record = {
    document_id,
    reference_number,
    document_title:
      String(document_payload.document_title || "").trim() ||
      (entry_source === "manual" ? "Manual Entry" : "Untitled Scan"),
    category_key: category_item.category_key,
    category_name: category_item.category_name,
    folder_name: category_item.folder_name,
    entry_source,
    department_name:
      String(document_payload.department_name || "").trim() ||
      (entry_source === "manual" ? "Manual Entry" : "Unassigned"),
    scan_date: document_payload.scan_date || now_iso,
    updated_at: now_iso,
    uploaded_by_label:
      document_payload.uploaded_by_label ||
      (entry_source === "manual" ? "Manual Entry Form" : "Scanner Station 01"),
    processing_status:
      document_payload.processing_status ||
      (entry_source === "manual" ? "approved" : "scanned"),
    page_count: pages_meta.length || Number(document_payload.page_count || 0),
    ocr_confidence: Number(document_payload.ocr_confidence || 0),
    missing_fields: Array.isArray(document_payload.missing_fields)
      ? document_payload.missing_fields
      : [],
    validation_errors: Array.isArray(document_payload.validation_errors)
      ? document_payload.validation_errors
      : [],
    preview_color: "#dbeafe",
    extracted_fields,
    field_confidence: document_payload.field_confidence || {},
    field_labels: document_payload.field_labels || {},
    ocr_json,
    ocr_table: Array.isArray(document_payload.ocr_table) ? document_payload.ocr_table : [],
    ocr_table_json: document_payload.ocr_table_json || {},
    workflow_type,
    workflow_data: synced_workflow_data,
    extracted_text,
    ocr_engine: document_payload.ocr_engine || "",
    ocr_engine_version: document_payload.ocr_engine_version || "",
    recognition_version: document_payload.recognition_version || "",
    pages_meta,
    date_folder,
    date_copy_path: date_copy_dir,
    storage_path: doc_dir,
    audit_history: Array.isArray(document_payload.audit_history) && document_payload.audit_history.length
      ? document_payload.audit_history
      : [
          {
            event_time: new Date().toLocaleString(),
            event_text:
              entry_source === "manual"
                ? `Manual entry saved to ${category_item.folder_name}`
                : `Document saved to ${category_item.folder_name}`,
          },
        ],
  };

  if (should_write_folder_json) {
    await write_json_file(path.join(doc_dir, "document.json"), document_record);
    await sync_ocr_json_file(doc_dir, document_record);
  }
  if (should_write_sqlite) {
    upsert_sqlite_document(document_record);
  }
  if (should_write_mysql) {
    await upsert_mysql_document(document_record);
  }
  if (entry_source === "manual") {
    remember_issued_reference(reference_number);
  }

  const alert_meta = compute_return_alert(document_record);
  const hydrated_pages = await hydrate_pages(doc_dir, pages_meta);
  return {
    ...document_record,
    ...alert_meta,
    auto_id_reassigned,
    storage_mode: mode,
    pages: hydrated_pages,
  };
};

/**
 * Update an existing document on D: drive (OCR results, edits, status, category move).
 */
export const update_document = (document_id, update_payload = {}) =>
  run_exclusive(() => update_document_unlocked(document_id, update_payload));

const update_document_unlocked = async (document_id, update_payload = {}) => {
  const existing_entry = await find_document_entry(document_id);
  if (!existing_entry) {
    return null;
  }

  const existing_doc = existing_entry.document;
  let target_doc_dir = existing_entry.doc_dir;

  // Move folder safely if the caller explicitly changed category_key
  const requested_category = update_payload.category_key
    ? resolve_category(update_payload.category_key)
    : existing_entry.category_item;

  if (requested_category.category_key !== existing_entry.category_item.category_key) {
    const parent_name = path.basename(path.dirname(existing_entry.doc_dir));
    const date_segment = is_date_folder_name(parent_name)
      ? parent_name
      : get_local_date_folder(existing_doc.scan_date);
    const target_category_dir = ensure_inside_root(
      path.join(STORAGE_ROOT, requested_category.folder_name, date_segment)
    );
    const next_dir = ensure_inside_root(
      path.join(target_category_dir, path.basename(existing_entry.doc_dir))
    );
    if (await path_exists(existing_entry.doc_dir)) {
      await fs.mkdir(target_category_dir, { recursive: true });
      await fs.rename(existing_entry.doc_dir, next_dir);
    }
    target_doc_dir = next_dir;
  }

  // Strip UI meta keys if caller sent patch-style payload
  const has_meta_patch =
    "__extracted_text" in update_payload ||
    "__ocr_json" in update_payload ||
    "__field_labels" in update_payload ||
    "__field_confidence" in update_payload;

  const clean_payload = { ...update_payload };
  delete clean_payload.document_id;
  delete clean_payload.storage_path;
  delete clean_payload.pages;
  delete clean_payload.__extracted_text;
  delete clean_payload.__ocr_json;
  delete clean_payload.__field_labels;
  delete clean_payload.__field_confidence;

  const mode = get_storage_mode();
  const should_write_folder_json = mode === "both" || mode === "folder";
  const should_write_sqlite = mode === "both" || mode === "sqlite";
  const should_write_mysql = mode === "mysql";

  // Rewrite page files only when caller supplies image/document data URLs
  let next_pages_meta = existing_doc.pages_meta || [];
  if (
    Array.isArray(update_payload.pages) &&
    update_payload.pages.some((page_item) => String(page_item?.image_url || "").startsWith("data:"))
  ) {
    await fs.mkdir(target_doc_dir, { recursive: true });
    next_pages_meta = await write_page_files(target_doc_dir, update_payload.pages);
    const parent_name = path.basename(path.dirname(target_doc_dir));
    const date_folder = is_date_folder_name(parent_name)
      ? parent_name
      : existing_doc.date_folder || get_local_date_folder(existing_doc.scan_date);
    await save_date_wise_copies({
      date_folder,
      category_item: requested_category,
      reference_number: clean_payload.reference_number || existing_doc.reference_number,
      doc_dir: target_doc_dir,
      pages_meta: next_pages_meta,
    });
  }

  const updated_record = {
    ...existing_doc,
    ...(has_meta_patch ? {} : clean_payload),
    category_key: requested_category.category_key,
    category_name: requested_category.category_name,
    folder_name: requested_category.folder_name,
    storage_path: target_doc_dir,
    pages_meta: next_pages_meta,
    page_count: next_pages_meta.length || existing_doc.page_count || 0,
    updated_at: new Date().toISOString(),
  };

  if (typeof update_payload.__extracted_text === "string") {
    updated_record.extracted_text = update_payload.__extracted_text;
  }
  if (update_payload.__ocr_json && typeof update_payload.__ocr_json === "object") {
    updated_record.ocr_json = { ...update_payload.__ocr_json };
    updated_record.extracted_fields = { ...update_payload.__ocr_json };
  }
  if (update_payload.__field_labels && typeof update_payload.__field_labels === "object") {
    updated_record.field_labels = { ...update_payload.__field_labels };
  }
  if (update_payload.__field_confidence && typeof update_payload.__field_confidence === "object") {
    updated_record.field_confidence = { ...update_payload.__field_confidence };
  }

  if (update_payload.__extracted_text !== undefined || update_payload.__ocr_json) {
    const existing_history = Array.isArray(updated_record.audit_history)
      ? updated_record.audit_history
      : [];
    updated_record.audit_history = [
      ...existing_history,
      {
        event_time: new Date().toLocaleString(),
        event_text: "OCR text and JSON updated by reviewer",
      },
    ];
  }

  if (should_write_folder_json) {
    await fs.mkdir(target_doc_dir, { recursive: true });
    await write_json_file(path.join(target_doc_dir, "document.json"), updated_record);
    await sync_ocr_json_file(target_doc_dir, updated_record);
  }
  if (should_write_sqlite) {
    upsert_sqlite_document(updated_record);
  }
  if (should_write_mysql) {
    await upsert_mysql_document(updated_record);
  }

  const alert_meta = compute_return_alert(updated_record);
  const hydrated_pages = await hydrate_pages(target_doc_dir, next_pages_meta);
  return {
    ...updated_record,
    ...alert_meta,
    storage_mode: mode,
    pages: hydrated_pages,
  };
};

/**
 * Delete a document folder safely from D: drive.
 */
export const delete_document = (document_id) =>
  run_exclusive(() => delete_document_unlocked(document_id));

const delete_document_unlocked = async (document_id) => {
  const existing_entry = await find_document_entry(document_id);
  if (!existing_entry) {
    return false;
  }
  if (existing_entry.document.entry_source === "manual") {
    remember_issued_reference(existing_entry.document.reference_number);
  }
  const safe_dir = ensure_inside_root(existing_entry.doc_dir);
  // Extra guard: never allow deleting STORAGE_ROOT itself or a top-level category dir
  if (path.resolve(safe_dir) === path.resolve(STORAGE_ROOT)) {
    throw new Error("Refusing to delete storage root");
  }
  if (path.dirname(safe_dir).toLowerCase() === path.resolve(STORAGE_ROOT).toLowerCase()) {
    throw new Error("Refusing to delete category folder");
  }
  if (is_date_folder_name(path.basename(safe_dir))) {
    throw new Error("Refusing to delete date folder");
  }
  if (await path_exists(safe_dir)) {
    await fs.rm(safe_dir, { recursive: true, force: true });
  }
  const active_mode = get_storage_mode();
  if (active_mode === "sqlite" || active_mode === "both") {
    delete_sqlite_document(document_id);
  }
  if (active_mode === "mysql") {
    await delete_mysql_document(document_id);
  }
  return true;
};

/**
 * Auto-save a standalone scanned/captured/uploaded image or document copy into
 * <Category>\Scanned & Captured\<YYYY-MM-DD>\ and Date-Wise Copies\<YYYY-MM-DD>\<Category>\
 * (does not create a document.json, so listings and sequential auto-IDs stay clean).
 */
export const save_standalone_scan_image = async ({
  category_key = "manual_entries",
  reference_number = "SCAN",
  image_url = "",
  page_number = 1,
  original_name = "",
} = {}) => {
  await ensure_storage_structure();
  const category_item = resolve_category(category_key);
  const parsed = parse_data_url(image_url, original_name);
  if (!parsed || parsed.file_ext === "bin") {
    throw new Error("Unsupported image or document format");
  }
  const ext = parsed.file_ext === "jpeg" ? "jpg" : parsed.file_ext;
  const is_image = parsed.mime_type.startsWith("image/");
  const safe_ref = sanitize_segment(reference_number, "SCAN");
  const safe_page = Math.max(1, Number(page_number) || 1);
  const date_folder = get_local_date_folder();
  const scans_dir = ensure_inside_root(
    path.join(STORAGE_ROOT, category_item.folder_name, "Scanned & Captured", date_folder)
  );
  const date_copy_dir = ensure_inside_root(
    path.join(STORAGE_ROOT, "Date-Wise Copies", date_folder, category_item.folder_name)
  );
  await fs.mkdir(scans_dir, { recursive: true });
  await fs.mkdir(date_copy_dir, { recursive: true });

  const base_label =
    !is_image && original_name
      ? sanitize_segment(path.basename(original_name, path.extname(original_name)), `doc_${safe_page}`)
      : `page_${safe_page}`;
  const file_name = `${safe_ref}_${base_label}_${Date.now()}.${ext}`;
  const file_path = ensure_inside_root(path.join(scans_dir, file_name));
  const temp_path = `${file_path}.tmp`;
  await fs.writeFile(temp_path, parsed.image_buffer);
  await fs.rename(temp_path, file_path);

  const copy_path = ensure_inside_root(path.join(date_copy_dir, file_name));
  await fs.copyFile(file_path, copy_path);

  return {
    file_name,
    file_path,
    copy_path,
    date_folder,
    folder_path: scans_dir,
    category_key: category_item.category_key,
    category_name: category_item.category_name,
    mime_type: parsed.mime_type,
    size_bytes: parsed.image_buffer.length,
  };
};

/**
 * Resolve a stored page file path safely for direct HTTP image serving.
 */
export const resolve_page_file_path = async (document_id, file_name) => {
  const existing_entry = await find_document_entry(document_id);
  if (!existing_entry) {
    return null;
  }
  const safe_name = path.basename(String(file_name || ""));
  if (!safe_name) {
    return null;
  }
  const file_path = ensure_inside_root(path.join(existing_entry.doc_dir, safe_name));
  if (!(await path_exists(file_path))) {
    return null;
  }
  return file_path;
};

/**
 * Build dashboard KPIs and analytics directly from persisted D-drive documents.
 */
export const build_reports_from_disk = async () => {
  const entries = await read_all_document_entries();
  const documents = entries.map((entry_item) => entry_item.document);

  const total_documents_scanned = documents.length;
  const total_pages_scanned = documents.reduce(
    (sum_value, item) => sum_value + (item.page_count || 0),
    0
  );
  const ocr_processed = documents.filter((item) =>
    ["pending_validation", "approved", "rejected", "ocr_processing"].includes(item.processing_status)
  ).length;
  const pending_validation = documents.filter(
    (item) => item.processing_status === "pending_validation"
  ).length;
  const approved_documents = documents.filter(
    (item) => item.processing_status === "approved"
  ).length;
  const failed_processing = documents.filter(
    (item) => item.processing_status === "failed"
  ).length;
  const rejected_count = documents.filter(
    (item) => item.processing_status === "rejected"
  ).length;
  const processing_count = documents.filter(
    (item) => item.processing_status === "ocr_processing"
  ).length;

  const category_count_map = {};
  const department_count_map = {};
  const day_count_map = {};
  const month_count_map = {};
  const activity_list = [];

  for (const item of documents) {
    const category_name = item.category_name || "Unassigned";
    category_count_map[category_name] = (category_count_map[category_name] || 0) + 1;

    const department_name = item.department_name || "Unassigned";
    department_count_map[department_name] = (department_count_map[department_name] || 0) + 1;

    const scan_date = new Date(item.scan_date || item.updated_at || Date.now());
    const day_label = scan_date.toLocaleDateString("en-IN", { month: "short", day: "numeric" });
    day_count_map[day_label] = (day_count_map[day_label] || 0) + 1;

    const month_label = scan_date.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
    month_count_map[month_label] = (month_count_map[month_label] || 0) + 1;

    const latest_event = item.audit_history?.[item.audit_history.length - 1];
    if (latest_event) {
      activity_list.push({
        activity_id: `${item.document_id}_act`,
        activity_text: `${item.reference_number}: ${latest_event.event_text}`,
        activity_time: latest_event.event_time,
        activity_type: item.entry_source === "manual" ? "manual" : "scan",
      });
    }
  }

  const completed_ocr = approved_documents + rejected_count + pending_validation;
  const ocr_success_rate =
    completed_ocr > 0
      ? Number((((approved_documents + pending_validation) / completed_ocr) * 100).toFixed(1))
      : 0;

  // Automatic due / overdue alerts for Returnable Gate Passes
  const return_alerts = documents
    .filter((item) => item.return_alert === "overdue" || item.return_alert === "due_soon")
    .sort((left_item, right_item) => (left_item.days_to_return ?? 0) - (right_item.days_to_return ?? 0))
    .map((item) => ({
      document_id: item.document_id,
      reference_number: item.reference_number,
      document_title: item.document_title,
      department_name: item.department_name,
      expected_return_date: item.workflow_data?.expected_return_date || item.ocr_json?.expected_return_date || "",
      return_alert: item.return_alert,
      days_to_return: item.days_to_return,
      processing_status: item.processing_status,
    }));
  const overdue_returns_count = return_alerts.filter((item) => item.return_alert === "overdue").length;
  const due_soon_returns_count = return_alerts.filter((item) => item.return_alert === "due_soon").length;

  return {
    storage_root: STORAGE_ROOT,
    overdue_returns_count,
    due_soon_returns_count,
    return_alerts,
    kpi_data: {
      total_documents_scanned,
      total_pages_scanned,
      ocr_processed,
      pending_validation,
      approved_documents,
      failed_processing,
    },
    daily_scan_activity: Object.entries(day_count_map).map(([day_label, scan_count]) => ({
      day_label,
      scan_count,
    })),
    monthly_scan_volume: Object.entries(month_count_map).map(([month_label, scan_count]) => ({
      month_label,
      scan_count,
    })),
    category_distribution: Object.entries(category_count_map).map(
      ([category_name, document_count]) => ({ category_name, document_count })
    ),
    ocr_status_distribution: [
      { status_name: "Approved", status_count: approved_documents },
      { status_name: "Pending", status_count: pending_validation },
      { status_name: "Processing", status_count: processing_count },
      { status_name: "Failed", status_count: failed_processing },
      { status_name: "Rejected", status_count: rejected_count },
    ],
    department_volume: Object.entries(department_count_map).map(
      ([department_name, document_count]) => ({ department_name, document_count })
    ),
    ocr_success_rate,
    validation_pending_count: pending_validation,
    avg_processing_seconds: 0,
    recent_documents: documents.slice(0, 6),
    latest_activities: activity_list.slice(0, 8),
  };
};

/**
 * Open the storage root, a category folder, or a document folder in Explorer.
 */
export const open_storage_folder = async ({ category_key = "", document_id = "" } = {}) => {
  if (process.platform !== "win32") {
    throw new Error("Open folder is only available when the bridge runs on Windows");
  }
  await ensure_storage_structure();
  let target_dir = STORAGE_ROOT;

  if (document_id) {
    const entry = await find_document_entry(document_id);
    if (!entry) {
      throw new Error("Document folder not found");
    }
    target_dir = entry.doc_dir;
  } else if (category_key) {
    const category_item = resolve_category(category_key);
    target_dir = ensure_inside_root(path.join(STORAGE_ROOT, category_item.folder_name));
  }

  const safe_dir = ensure_inside_root(target_dir);
  const child = spawn("explorer.exe", [safe_dir], {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
  return { opened_path: safe_dir };
};
