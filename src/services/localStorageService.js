/**
 * Local D-drive storage API client (via SmartScanner bridge on :3920).
 * Process: call /storage/* endpoints to persist and retrieve scans, OCR JSON,
 * manual entries, and reports directly from D:\SKM OCR Smart Scanner.
 */
import axios from "axios";
import { watch_session } from "./authService";
import { logError, logInfo, resolve_scanner_bridge_url } from "../utils/common";

const scanner_bridge_url = resolve_scanner_bridge_url();

const storage_client = watch_session(axios.create({
  baseURL: scanner_bridge_url,
  timeout: 60000,
  maxContentLength: Infinity,
  maxBodyLength: Infinity,
  headers: {
    "Content-Type": "application/json",
  },
}));

/**
 * Return true when an Axios failure means the local bridge itself is unreachable.
 */
export const is_bridge_unreachable_error = (error_data) => {
  if (!error_data) {
    return false;
  }
  if (error_data.response) {
    return false;
  }
  return (
    error_data.code === "ECONNREFUSED" ||
    error_data.code === "ERR_NETWORK" ||
    /network|econnrefused|failed to fetch/i.test(String(error_data.message || ""))
  );
};

/**
 * Get D-drive storage root status and live category counts.
 */
export const get_local_storage_info = async () => {
  const response_data = await storage_client.get("/storage/info", { timeout: 4000 });
  return response_data.data;
};

/**
 * Generate the next unique sequential reference number (e.g. SGE-0001, RGP-0001).
 */
export const get_next_reference_number = async (prefix = "SGE") => {
  const response_data = await storage_client.get("/storage/next-reference", {
    params: { prefix },
    timeout: 4000,
  });
  return response_data.data;
};

/**
 * List/filter documents persisted on D: drive.
 */
export const list_local_documents = async (filter_options = {}) => {
  const clean_params = {};
  Object.entries(filter_options || {}).forEach(([param_key, param_value]) => {
    if (param_value !== undefined && param_value !== null && String(param_value).trim() !== "") {
      clean_params[param_key] = param_value;
    }
  });
  const response_data = await storage_client.get("/storage/documents", { params: clean_params });
  return response_data.data;
};

/**
 * Load a single document (with hydrated page images) from D: drive.
 */
export const get_local_document = async (document_id) => {
  const response_data = await storage_client.get(`/storage/documents/${encodeURIComponent(document_id)}`);
  return response_data.data;
};

/**
 * Save a new scanned document or manual entry to D: drive.
 */
export const save_local_document = async (document_payload) => {
  const response_data = await storage_client.post("/storage/documents", document_payload);
  logInfo("Saved document to local D-drive storage", {
    document_id: response_data.data?.document_id,
    storage_path: response_data.data?.storage_path,
  });
  return response_data.data;
};

/**
 * Auto-save a scanned JPG image immediately to D:\SKM OCR Smart Scanner\<Category>\Scanned Images\.
 */
export const save_local_image = async ({
  category_key = "manual_entries",
  reference_number = "SCAN",
  image_url,
  page_number = 1,
  original_name = "",
}) => {
  const response_data = await storage_client.post("/storage/save-image", {
    category_key,
    reference_number,
    image_url,
    page_number,
    original_name,
  });
  logInfo("Auto-saved scanned image locally", {
    file_path: response_data.data?.file_path,
  });
  return response_data.data;
};

/**
 * Update an existing document on D: drive.
 */
export const update_local_document = async (document_id, update_payload) => {
  const response_data = await storage_client.put(
    `/storage/documents/${encodeURIComponent(document_id)}`,
    update_payload
  );
  logInfo("Updated document on local D-drive storage", {
    document_id,
    storage_path: response_data.data?.storage_path,
  });
  return response_data.data;
};

/**
 * Delete a document folder from D: drive.
 */
export const delete_local_document = async (document_id) => {
  const response_data = await storage_client.delete(
    `/storage/documents/${encodeURIComponent(document_id)}`
  );
  return response_data.data;
};

/**
 * Load live KPI/chart reports derived from D: drive documents.
 */
export const get_local_reports = async () => {
  const response_data = await storage_client.get("/storage/reports");
  return response_data.data;
};

/**
 * Open the storage root, a category subfolder, or a document folder in Windows Explorer.
 */
export const open_local_folder = async ({ category_key = "", document_id = "" } = {}) => {
  try {
    const response_data = await storage_client.post("/storage/open-folder", {
      category_key,
      document_id,
    });
    return response_data.data;
  } catch (error_data) {
    logError("Failed to open local folder", { error_message: error_data.message });
    throw error_data;
  }
};

/**
 * Build a direct HTTP URL for a saved page image served by the bridge.
 */
export const get_local_page_url = (document_id, file_name) =>
  `${scanner_bridge_url}/storage/documents/${encodeURIComponent(document_id)}/pages/${encodeURIComponent(file_name)}`;

/**
 * Get live SQLite database status, file size, counts, and active storage mode.
 */
export const get_sqlite_status = async () => {
  const response_data = await storage_client.get("/storage/sqlite/status", { timeout: 4000 });
  return response_data.data;
};

/**
 * Switch local save mode ("both" | "sqlite" | "folder").
 */
export const update_storage_mode = async (storage_mode) => {
  const response_data = await storage_client.put("/storage/settings", { storage_mode });
  return response_data.data;
};

/**
 * Sync all document.json records from D-drive folders into smartscanner.db.
 */
export const sync_folders_to_sqlite = async () => {
  const response_data = await storage_client.post("/storage/sqlite/sync");
  return response_data.data;
};

/**
 * Direct download URL for a WAL-checkpointed backup of smartscanner.db.
 */
export const get_sqlite_export_url = () => `${scanner_bridge_url}/storage/sqlite/export`;

/**
 * Check live Docker MySQL connection status, schema version, and row counts.
 */
export const get_mysql_status = async () => {
  const response_data = await storage_client.get("/storage/mysql/status", { timeout: 6000 });
  return response_data.data;
};

/**
 * Save MySQL connection settings (optional password goes strictly to .env.local).
 */
export const update_mysql_config = async (payload) => {
  const response_data = await storage_client.put("/storage/mysql/config", payload, {
    timeout: 8000,
  });
  return response_data.data;
};

/**
 * Test live MySQL connectivity via the bridge.
 */
export const test_mysql_connection = async () => {
  const response_data = await storage_client.post("/storage/mysql/test", {}, { timeout: 10000 });
  return response_data.data;
};

/**
 * Copy all current D-drive / SQLite records into MySQL.
 */
export const sync_records_to_mysql = async () => {
  const response_data = await storage_client.post("/storage/mysql/sync", {}, { timeout: 30000 });
  return response_data.data;
};
