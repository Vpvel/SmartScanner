/**
 * Local desktop & mobile device storage helpers for date-wise copy saving.
 * Process: allow desktop/supported Android browsers to pick a local folder once
 * (persisted via IndexedDB), automatically create a YYYY-MM-DD subfolder, write
 * copies of captured/uploaded documents and images directly into it, and offer
 * date-prefixed download / Web Share fallbacks for mobile devices.
 */
import { get_today_iso_date } from "../constants/manualWorkflows";

const IDB_NAME = "smartscanner_device_storage";
const IDB_STORE = "handles";
const DIR_HANDLE_KEY = "date_copy_directory";
const AUTO_DOWNLOAD_PREF_KEY = "smartscanner_auto_device_copy";

const sanitize_filename_segment = (raw_text = "", fallback = "file") =>
  String(raw_text || "")
    .replace(/[<>:"/\\|?*]/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._]+|[._]+$/g, "")
    .slice(0, 80) || fallback;

/**
 * Convert a base64 data URL into a Blob for local file writing or download.
 */
export const data_url_to_blob = async (data_url) => {
  const response = await fetch(data_url);
  return response.blob();
};

export const supports_directory_picker = () =>
  typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";

export const supports_file_share = () =>
  typeof navigator !== "undefined" &&
  typeof navigator.share === "function" &&
  typeof navigator.canShare === "function";

export const get_auto_device_copy_pref = () => {
  try {
    return localStorage.getItem(AUTO_DOWNLOAD_PREF_KEY) === "true";
  } catch {
    return false;
  }
};

export const set_auto_device_copy_pref = (enabled) => {
  try {
    localStorage.setItem(AUTO_DOWNLOAD_PREF_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage quota / privacy mode errors
  }
};

const open_handles_db = () =>
  new Promise((resolve_fn, reject_fn) => {
    if (typeof indexedDB === "undefined") {
      reject_fn(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(IDB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    request.onsuccess = () => resolve_fn(request.result);
    request.onerror = () => reject_fn(request.error || new Error("Failed to open IndexedDB"));
  });

export const save_device_folder_handle = async (dir_handle) => {
  try {
    const db = await open_handles_db();
    await new Promise((resolve_fn, reject_fn) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).put(dir_handle, DIR_HANDLE_KEY);
      tx.oncomplete = () => resolve_fn();
      tx.onerror = () => reject_fn(tx.error);
    });
    db.close();
  } catch {
    // Ignore IDB errors on restricted browsers
  }
};

export const get_saved_device_folder_handle = async () => {
  try {
    const db = await open_handles_db();
    const handle = await new Promise((resolve_fn, reject_fn) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(DIR_HANDLE_KEY);
      req.onsuccess = () => resolve_fn(req.result || null);
      req.onerror = () => reject_fn(req.error);
    });
    db.close();
    return handle;
  } catch {
    return null;
  }
};

export const clear_device_folder_handle = async () => {
  try {
    const db = await open_handles_db();
    await new Promise((resolve_fn, reject_fn) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(DIR_HANDLE_KEY);
      tx.oncomplete = () => resolve_fn();
      tx.onerror = () => reject_fn(tx.error);
    });
    db.close();
  } catch {
    // Ignore IDB errors
  }
};

/**
 * Prompt the user to choose a local folder on desktop/supported mobile for date-wise copies.
 */
export const pick_device_copy_folder = async () => {
  if (!supports_directory_picker()) {
    throw new Error("Folder picker is unavailable in this browser");
  }
  const dir_handle = await window.showDirectoryPicker({
    id: "smartscanner_date_copies",
    mode: "readwrite",
  });
  await save_device_folder_handle(dir_handle);
  return dir_handle;
};

const ensure_rw_permission = async (dir_handle, allow_prompt = false) => {
  if (!dir_handle || typeof dir_handle.queryPermission !== "function") {
    return false;
  }
  const current = await dir_handle.queryPermission({ mode: "readwrite" });
  if (current === "granted") {
    return true;
  }
  if (allow_prompt && typeof dir_handle.requestPermission === "function") {
    const requested = await dir_handle.requestPermission({ mode: "readwrite" });
    return requested === "granted";
  }
  return false;
};

/**
 * Write a copy of a document or image into <PickedFolder>/<YYYY-MM-DD>/<REF>_<file_name>.
 */
export const write_copy_to_device_folder = async (
  dir_handle,
  {
    date_folder = get_today_iso_date(),
    reference_number = "DOC",
    file_name = "file.jpg",
    data_url = "",
    allow_prompt = true,
  }
) => {
  if (!dir_handle || !data_url) {
    return null;
  }
  const has_permission = await ensure_rw_permission(dir_handle, allow_prompt);
  if (!has_permission) {
    throw new Error("Folder write permission was not granted");
  }

  const date_dir_handle = await dir_handle.getDirectoryHandle(date_folder, { create: true });
  const safe_ref = sanitize_filename_segment(reference_number, "DOC");
  const safe_file = sanitize_filename_segment(file_name, "file");
  const target_name = `${safe_ref}_${safe_file}`;

  const file_handle = await date_dir_handle.getFileHandle(target_name, { create: true });
  const writable = await file_handle.createWritable();
  const blob_data = await data_url_to_blob(data_url);
  await writable.write(blob_data);
  await writable.close();

  return {
    folder_name: dir_handle.name,
    date_folder,
    file_name: target_name,
    display_path: `${dir_handle.name}/${date_folder}/${target_name}`,
  };
};

/**
 * Download a date-prefixed copy directly to the device's Downloads folder (works on Android & Desktop).
 */
export const download_date_wise_copy = ({
  date_folder = get_today_iso_date(),
  reference_number = "DOC",
  file_name = "file.jpg",
  data_url = "",
}) => {
  if (!data_url || typeof document === "undefined") {
    return "";
  }
  const safe_ref = sanitize_filename_segment(reference_number, "DOC");
  const safe_file = sanitize_filename_segment(file_name, "file");
  const download_name = `${date_folder}_${safe_ref}_${safe_file}`;

  const anchor = document.createElement("a");
  anchor.href = data_url;
  anchor.download = download_name;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  return download_name;
};

/**
 * Share or save a copy using the native mobile share sheet when supported.
 */
export const share_date_wise_copy = async ({
  date_folder = get_today_iso_date(),
  reference_number = "DOC",
  file_name = "file.jpg",
  data_url = "",
}) => {
  if (!supports_file_share() || !data_url) {
    return false;
  }
  const blob_data = await data_url_to_blob(data_url);
  const safe_ref = sanitize_filename_segment(reference_number, "DOC");
  const safe_file = sanitize_filename_segment(file_name, "file");
  const share_name = `${date_folder}_${safe_ref}_${safe_file}`;
  const file_obj = new File([blob_data], share_name, {
    type: blob_data.type || "application/octet-stream",
  });
  if (!navigator.canShare({ files: [file_obj] })) {
    return false;
  }
  await navigator.share({
    title: share_name,
    files: [file_obj],
  });
  return true;
};
