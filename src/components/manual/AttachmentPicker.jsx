/**
 * AttachmentPicker — camera capture, WIA scan, and image/documentation upload.
 * Process: accept both images (normalized to .jpg) and documentation files
 * (.pdf, .doc, .docx, .xls, .xlsx, .csv, .txt), auto-save date-wise copies
 * (YYYY-MM-DD) to D: drive via bridge AND to the local desktop/mobile device
 * folder (File System Access API) or Downloads/Share sheet.
 */
import { useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  Loader2,
  Paperclip,
  ScanLine,
  Share2,
  Trash2,
  X,
} from "lucide-react";
import { file_to_page_object, get_today_iso_date } from "../../constants/manualWorkflows";
import { detect_scanner_devices, initiate_scan } from "../../services/scannerService";
import { save_local_image } from "../../services/localStorageService";
import { downscale_image_url } from "../../utils/imageHelpers";
import { get_camera_permission_state } from "../../utils/androidPermissions";
import {
  clear_device_folder_handle,
  download_date_wise_copy,
  get_auto_device_copy_pref,
  get_saved_device_folder_handle,
  pick_device_copy_folder,
  set_auto_device_copy_pref,
  share_date_wise_copy,
  supports_directory_picker,
  supports_file_share,
  write_copy_to_device_folder,
} from "../../utils/deviceStorage";
import CameraCaptureModal from "./CameraCaptureModal";

const DOC_EXTENSION_REGEX = /\.(pdf|doc|docx|xls|xlsx|csv|txt|rtf)$/i;

const is_image_attachment = (page_item = {}) => {
  const url = String(page_item.image_url || "");
  if (/^data:image\//i.test(url)) return true;
  if (/^data:(application|text)\//i.test(url)) return false;
  return !DOC_EXTENSION_REGEX.test(String(page_item.file_name || page_item.original_name || ""));
};

const get_file_badge = (page_item = {}) => {
  if (page_item.source === "camera_capture") {
    return page_item.saved_path ? "CAM ✓" : "CAM";
  }
  const name_or_url = String(page_item.file_name || page_item.original_name || "");
  const ext_match = /\.([a-z0-9]+)$/i.exec(name_or_url);
  if (ext_match) {
    const ext = ext_match[1].toUpperCase();
    return page_item.saved_path ? `${ext} ✓` : ext;
  }
  return page_item.saved_path ? "JPG ✓" : "JPG";
};

const sanitize_doc_filename = (raw_name = "", page_num = 1) => {
  const clean = String(raw_name || `document_${page_num}`)
    .replace(/[<>:"/\\|?*]/g, "_")
    .replace(/\s+/g, "_")
    .trim();
  return clean || `document_${page_num}`;
};

export default function AttachmentPicker({
  label_text = "Attach photo / document (optional)",
  pages = [],
  on_change,
  on_error,
  scan_context = null,
}) {
  const [is_scanning, set_is_scanning] = useState(false);
  const [is_camera_open, set_is_camera_open] = useState(false);
  const [preview_page, set_preview_page] = useState(null);
  const [status_text, set_status_text] = useState("");
  const [device_folder_handle, set_device_folder_handle] = useState(null);
  const [auto_download_copy, set_auto_download_copy] = useState(get_auto_device_copy_pref);

  const native_camera_input_ref = useRef(null);
  const pages_ref = useRef(pages);
  const today_folder = get_today_iso_date();
  const has_dir_picker = supports_directory_picker();
  const has_share_api = supports_file_share();

  useEffect(() => {
    pages_ref.current = pages;
  }, [pages]);

  useEffect(() => {
    let cancelled = false;
    if (!has_dir_picker) return undefined;
    get_saved_device_folder_handle().then((saved_handle) => {
      if (!cancelled && saved_handle) {
        set_device_folder_handle(saved_handle);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [has_dir_picker]);

  const notify_error = (message_text) => {
    set_status_text("");
    if (typeof on_error === "function") {
      on_error(message_text);
    }
  };

  /**
   * Normalize any data URL image into high-quality JPEG so D: drive always stores .jpg.
   */
  const convert_to_jpg_url = async (raw_url) =>
    downscale_image_url(raw_url, 2400, 0.92, { force_jpeg: true });

  /**
   * Save a date-wise copy onto the local desktop or mobile device (picked YYYY-MM-DD folder
   * when connected, or Downloads when auto-copy is enabled).
   */
  const save_device_date_copy = async ({ file_name, data_url, allow_prompt = false }) => {
    const ref_no = scan_context?.reference_number || "DOC";
    if (device_folder_handle) {
      try {
        return await write_copy_to_device_folder(device_folder_handle, {
          date_folder: today_folder,
          reference_number: ref_no,
          file_name,
          data_url,
          allow_prompt,
        });
      } catch {
        // Fall through to download if auto-download is enabled
      }
    }
    if (auto_download_copy) {
      const downloaded_name = download_date_wise_copy({
        date_folder: today_folder,
        reference_number: ref_no,
        file_name,
        data_url,
      });
      if (downloaded_name) {
        return { display_path: `Downloads/${downloaded_name}` };
      }
    }
    return null;
  };

  /**
   * Save a date-wise copy onto PC D: drive via bridge when creating a new unsaved entry.
   */
  const try_bridge_date_copy = async ({ page_number, data_url, original_name = "" }) => {
    try {
      const saved = await save_local_image({
        category_key: scan_context?.category_key || "manual_entries",
        reference_number: scan_context?.reference_number || "DOC",
        image_url: data_url,
        page_number,
        original_name,
      });
      return saved;
    } catch {
      return null;
    }
  };

  const handle_pick_device_folder = async () => {
    try {
      const handle = await pick_device_copy_folder();
      set_device_folder_handle(handle);
      set_status_text(
        `Device date folder ready: ${handle.name}/${today_folder} (auto-saves uploads & captures)`
      );
      if (typeof scan_context?.on_toast === "function") {
        scan_context.on_toast(`Connected device folder "${handle.name}"`, "success");
      }
    } catch (error_data) {
      if (error_data?.name !== "AbortError") {
        notify_error(error_data?.message || "Unable to select local device folder");
      }
    }
  };

  const handle_clear_device_folder = async () => {
    await clear_device_folder_handle();
    set_device_folder_handle(null);
  };

  const handle_toggle_auto_download = () => {
    const next_val = !auto_download_copy;
    set_auto_download_copy(next_val);
    set_auto_device_copy_pref(next_val);
  };

  const process_selected_files = async (file_list, source_label = "manual_upload") => {
    if (!file_list || file_list.length === 0) {
      return;
    }
    try {
      const current_pages = pages_ref.current || [];
      const converted_pages = [];
      let last_device_path = "";
      let last_bridge_path = "";

      for (let idx = 0; idx < file_list.length; idx += 1) {
        const file_item = file_list[idx];
        if (file_item.size > 25 * 1024 * 1024) {
          throw new Error(`${file_item.name} is larger than 25 MB`);
        }
        const raw_page = await file_to_page_object(file_item);
        const page_num = current_pages.length + idx + 1;
        const is_img =
          /^image\//i.test(file_item.type || "") ||
          /^data:image\//i.test(raw_page.image_url) ||
          (!DOC_EXTENSION_REGEX.test(file_item.name || "") && source_label === "camera_capture");

        const processed_url = is_img
          ? await convert_to_jpg_url(raw_page.image_url)
          : raw_page.image_url;

        let file_name = is_img
          ? `page_${page_num}.jpg`
          : sanitize_doc_filename(file_item.name, page_num);
        let saved_path = "";

        if (!scan_context?.document_id) {
          const bridge_saved = await try_bridge_date_copy({
            page_number: page_num,
            data_url: processed_url,
            original_name: file_item.name || file_name,
          });
          if (bridge_saved?.file_path) {
            saved_path = bridge_saved.copy_path || bridge_saved.file_path;
            last_bridge_path = saved_path;
          }
        }

        const device_copy = await save_device_date_copy({
          file_name,
          data_url: processed_url,
          allow_prompt: true,
        });
        if (device_copy?.display_path) {
          last_device_path = device_copy.display_path;
        }

        converted_pages.push({
          ...raw_page,
          source: source_label,
          original_name: file_item.name || file_name,
          file_name,
          saved_path,
          image_url: processed_url,
        });
      }

      const next_pages = [...current_pages, ...converted_pages];
      pages_ref.current = next_pages;
      on_change(next_pages);

      if (scan_context?.document_id && typeof scan_context.on_persist_pages === "function") {
        set_status_text("Saving date-wise attachment(s) to entry folder...");
        const saved_doc = await scan_context.on_persist_pages(next_pages);
        const folder_hint = saved_doc?.storage_path ? ` in ${saved_doc.storage_path}` : "";
        set_status_text(
          `Saved ${converted_pages.length} file(s)${folder_hint}${
            last_device_path ? ` · Device copy: ${last_device_path}` : ""
          }`
        );
      } else if (last_bridge_path || last_device_path) {
        const parts = [];
        if (last_bridge_path) parts.push(`Date copy (${today_folder}): ${last_bridge_path}`);
        if (last_device_path) parts.push(`Device copy: ${last_device_path}`);
        set_status_text(parts.join(" · "));
      } else {
        set_status_text(
          `${converted_pages.length} file(s) ready (date folder ${today_folder} created on Save Entry)`
        );
      }
    } catch (error_data) {
      notify_error(error_data.message || "Unable to read attachment");
    }
  };

  const handle_file_select = async (event) => {
    const file_list = Array.from(event.target.files || []);
    event.target.value = "";
    await process_selected_files(file_list, "manual_upload");
  };

  const handle_native_camera_select = async (event) => {
    const file_list = Array.from(event.target.files || []);
    event.target.value = "";
    await process_selected_files(file_list, "camera_capture");
  };

  /**
   * Check Android/browser runtime camera permission, open CameraCaptureModal when
   * supported, or launch Android's native camera intent directly on HTTP origins.
   */
  const handle_open_camera = async () => {
    const { has_media_devices, is_secure_context, permission_state } =
      await get_camera_permission_state();

    if (has_media_devices && is_secure_context) {
      if (permission_state === "denied" && typeof scan_context?.on_toast === "function") {
        scan_context.on_toast(
          "Camera permission is blocked — grant access in modal or use Android Camera",
          "info"
        );
      }
      set_is_camera_open(true);
      return;
    }
    native_camera_input_ref.current?.click();
  };

  /**
   * Save a captured camera frame as JPEG and write date-wise copies on PC + local device.
   */
  const handle_camera_capture = async (raw_capture_url) => {
    try {
      set_status_text("Processing captured photo as JPG...");
      const jpg_url = await convert_to_jpg_url(raw_capture_url);
      const current_pages = pages_ref.current || [];
      const next_page_num = current_pages.length + 1;
      let file_name = `page_${next_page_num}.jpg`;
      let saved_path = "";

      const captured_page = {
        page_id: `CAM-${Date.now().toString(36).toUpperCase()}`,
        file_name,
        original_name: file_name,
        image_url: jpg_url,
        scanned_at: new Date().toISOString(),
        source: "camera_capture",
      };

      const next_pages = [...current_pages, captured_page];

      if (scan_context?.document_id && typeof scan_context.on_persist_pages === "function") {
        const updated_doc = await scan_context.on_persist_pages(next_pages);
        const saved_meta = updated_doc?.pages_meta?.[updated_doc.pages_meta.length - 1];
        if (saved_meta?.file_name) {
          file_name = saved_meta.file_name;
        }
        saved_path = updated_doc?.storage_path
          ? `${updated_doc.storage_path}\\${file_name}`
          : "";
      } else {
        const bridge_saved = await try_bridge_date_copy({
          page_number: next_page_num,
          data_url: jpg_url,
          original_name: file_name,
        });
        if (bridge_saved) {
          file_name = bridge_saved.file_name || file_name;
          saved_path = bridge_saved.copy_path || bridge_saved.file_path || "";
        }
      }

      const device_copy = await save_device_date_copy({
        file_name,
        data_url: jpg_url,
        allow_prompt: true,
      });

      const final_pages = next_pages.map((item, idx) =>
        idx === next_pages.length - 1 ? { ...item, file_name, saved_path } : item
      );
      pages_ref.current = final_pages;
      on_change(final_pages);

      const status_parts = [];
      if (saved_path) status_parts.push(`Date copy (${today_folder}): ${saved_path}`);
      if (device_copy?.display_path) status_parts.push(`Device copy: ${device_copy.display_path}`);

      if (status_parts.length > 0) {
        set_status_text(status_parts.join(" · "));
        if (typeof scan_context?.on_toast === "function") {
          scan_context.on_toast(`Captured & saved ${file_name}`, "success");
        }
      } else {
        set_status_text(`Captured ${file_name} (saved in ${today_folder} folder on Save Entry)`);
        if (typeof scan_context?.on_toast === "function") {
          scan_context.on_toast(`Captured ${file_name}`, "success");
        }
      }
    } catch (error_data) {
      notify_error(error_data.message || "Unable to save camera photo");
    }
  };

  /**
   * Scan directly via local WIA bridge as JPEG and auto-save date-wise copy locally.
   */
  const handle_scan_document = async () => {
    if (is_scanning) {
      return;
    }
    set_is_scanning(true);
    set_status_text("Detecting scanner...");
    try {
      const { devices = [] } = await detect_scanner_devices();
      const preferred_device =
        devices.find((item) => item.device_type === 1 || item.interface_type === "WIA") ||
        devices[0];
      if (!preferred_device) {
        throw new Error(
          "No scanner detected. Check USB/power or use the scanner bridge on localhost:3920."
        );
      }

      set_status_text(`Scanning from ${preferred_device.device_name || "scanner"}...`);
      const scan_result = await initiate_scan({
        device_id: preferred_device.device_id,
        device_name: preferred_device.device_name,
        resolution_dpi: 200,
        color_mode: "Color",
        paper_size: "A4",
        image_format: "JPEG",
      });

      set_status_text("Converting scan to JPG & saving date-wise copy...");
      const jpg_url = await convert_to_jpg_url(scan_result.image_url);
      const current_pages = pages_ref.current || [];
      const next_page_num = current_pages.length + 1;
      let saved_path = "";
      let file_name = `page_${next_page_num}.jpg`;

      const scanned_page = {
        page_id: scan_result.page_id || `SCAN-${Date.now().toString(36).toUpperCase()}`,
        file_name,
        original_name: file_name,
        image_url: jpg_url,
        scanned_at: scan_result.scanned_at || new Date().toISOString(),
        source: scan_result.source || "wia_bridge",
      };

      const next_pages = [...current_pages, scanned_page];

      if (scan_context?.document_id && typeof scan_context.on_persist_pages === "function") {
        const updated_doc = await scan_context.on_persist_pages(next_pages);
        const saved_meta = updated_doc?.pages_meta?.[updated_doc.pages_meta.length - 1];
        if (saved_meta?.file_name) {
          file_name = saved_meta.file_name;
        }
        saved_path = updated_doc?.storage_path
          ? `${updated_doc.storage_path}\\${file_name}`
          : "";
      } else {
        try {
          const saved_image = await save_local_image({
            category_key: scan_context?.category_key || "manual_entries",
            reference_number: scan_context?.reference_number || "SCAN",
            image_url: jpg_url,
            page_number: next_page_num,
            original_name: file_name,
          });
          file_name = saved_image.file_name || file_name;
          saved_path = saved_image.copy_path || saved_image.file_path || "";
        } catch (save_err) {
          notify_error(
            `Scanned, but local auto-save failed: ${save_err.response?.data?.error_message || save_err.message}`
          );
        }
      }

      const device_copy = await save_device_date_copy({
        file_name,
        data_url: jpg_url,
        allow_prompt: true,
      });

      const final_pages = next_pages.map((item, idx) =>
        idx === next_pages.length - 1 ? { ...item, file_name, saved_path } : item
      );
      pages_ref.current = final_pages;
      on_change(final_pages);

      if (saved_path || device_copy?.display_path) {
        const msg_parts = [];
        if (saved_path) msg_parts.push(`Date copy (${today_folder}): ${saved_path}`);
        if (device_copy?.display_path) msg_parts.push(`Device copy: ${device_copy.display_path}`);
        set_status_text(msg_parts.join(" · "));
        if (typeof scan_context?.on_toast === "function") {
          scan_context.on_toast(`Scanned & auto-saved ${file_name}`, "success");
        }
      } else if (scan_result.source === "mock" || scan_result.source === "mock_fallback") {
        set_status_text("Mock preview scanned as JPG (click Save Entry to persist)");
      } else {
        set_status_text("Scanned as JPG (click Save Entry to persist to entry folder)");
      }
    } catch (error_data) {
      notify_error(error_data.message || "Scan failed — check scanner connection");
    } finally {
      set_is_scanning(false);
    }
  };

  const handle_save_single_device_copy = async (page_item) => {
    const file_name = page_item.original_name || page_item.file_name || "attachment.jpg";
    const ref_no = scan_context?.reference_number || "DOC";
    if (device_folder_handle) {
      try {
        const res = await write_copy_to_device_folder(device_folder_handle, {
          date_folder: today_folder,
          reference_number: ref_no,
          file_name,
          data_url: page_item.image_url,
          allow_prompt: true,
        });
        if (res?.display_path) {
          set_status_text(`Saved copy to ${res.display_path}`);
          if (typeof scan_context?.on_toast === "function") {
            scan_context.on_toast(`Saved copy to ${res.display_path}`, "success");
          }
          return;
        }
      } catch {
        // Fallback to download
      }
    }
    const downloaded_name = download_date_wise_copy({
      date_folder: today_folder,
      reference_number: ref_no,
      file_name,
      data_url: page_item.image_url,
    });
    if (downloaded_name && typeof scan_context?.on_toast === "function") {
      scan_context.on_toast(`Downloaded ${downloaded_name}`, "success");
    }
  };

  const handle_share_single_copy = async (page_item) => {
    try {
      const shared = await share_date_wise_copy({
        date_folder: today_folder,
        reference_number: scan_context?.reference_number || "DOC",
        file_name: page_item.original_name || page_item.file_name || "attachment.jpg",
        data_url: page_item.image_url,
      });
      if (!shared) {
        await handle_save_single_device_copy(page_item);
      }
    } catch (error_data) {
      if (error_data?.name !== "AbortError") {
        await handle_save_single_device_copy(page_item);
      }
    }
  };

  const handle_remove = (page_id) => {
    const remaining = pages.filter((item) => item.page_id !== page_id);
    pages_ref.current = remaining;
    on_change(remaining);
    if (preview_page?.page_id === page_id) {
      set_preview_page(null);
    }
  };

  return (
    <>
      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 sm:p-3.5">
        <div className="flex flex-col items-stretch justify-between gap-2.5 sm:flex-row sm:items-center">
          <span className="text-xs font-medium text-slate-700">{label_text}</span>
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <button
              type="button"
              onClick={handle_open_camera}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 sm:min-h-0"
              title="Capture vehicle photo or document with device camera"
            >
              <Camera size={14} />
              Camera
            </button>
            <button
              type="button"
              disabled={is_scanning}
              onClick={handle_scan_document}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-0"
              title="Scan via WIA scanner and auto-save locally as JPG"
            >
              {is_scanning ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <ScanLine size={13} />
              )}
              {is_scanning ? "Scanning..." : "Scan (JPG)"}
            </button>
            <label className="col-span-2 inline-flex min-h-[40px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 sm:col-span-1 sm:min-h-0">
              <Paperclip size={13} />
              Upload Doc / Image
              <input
                type="file"
                accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.rtf"
                multiple
                className="hidden"
                onChange={handle_file_select}
              />
            </label>
          </div>
        </div>

        {/* Local Device Date-Wise Copy Bar (Desktop & Mobile) */}
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 text-[11px]">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {has_dir_picker ? (
              device_folder_handle ? (
                <div className="flex items-center gap-1.5 text-emerald-700">
                  <FolderPlus size={13} className="shrink-0" />
                  <span className="truncate font-medium">
                    Device copy: <span className="font-mono">{device_folder_handle.name}/{today_folder}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handle_clear_device_folder}
                    className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                    title="Disconnect local device folder"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handle_pick_device_folder}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-medium text-slate-700 transition hover:bg-slate-100"
                  title={`Choose a local folder on this device to auto-create ${today_folder} date-wise copies`}
                >
                  <FolderPlus size={13} className="text-blue-600" />
                  Set Device Folder ({today_folder})
                </button>
              )
            ) : (
              <span className="text-slate-500">
                Date folder: <span className="font-mono font-medium text-slate-700">{today_folder}</span>
              </span>
            )}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-600">
            <input
              type="checkbox"
              checked={auto_download_copy}
              onChange={handle_toggle_auto_download}
              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>Auto-save copy to device</span>
          </label>
        </div>

        {/* Hidden native camera input for mobile HTTP or direct device camera launch */}
        <input
          ref={native_camera_input_ref}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={handle_native_camera_select}
        />

        {status_text ? (
          <p className="mt-2.5 flex items-start gap-1.5 break-all rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
            <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-600" />
            <span>{status_text}</span>
          </p>
        ) : null}

        {pages.length > 0 ? (
          <div className="mt-3 grid grid-cols-3 gap-2.5 sm:flex sm:flex-wrap sm:gap-2">
            {pages.map((page_item, index_number) => {
              const is_img = is_image_attachment(page_item);
              const badge_label = get_file_badge(page_item);
              const is_sheet = /\.(xls|xlsx|csv)$/i.test(
                page_item.original_name || page_item.file_name || ""
              );
              const DocIcon = is_sheet ? FileSpreadsheet : FileText;

              return (
                <div
                  key={page_item.page_id || index_number}
                  className="group relative aspect-square overflow-hidden rounded-lg border border-slate-200 bg-white sm:h-20 sm:w-20 sm:aspect-auto"
                  title={
                    page_item.saved_path ||
                    page_item.original_name ||
                    page_item.file_name ||
                    `page_${index_number + 1}`
                  }
                >
                  <button
                    type="button"
                    onClick={() => set_preview_page({ ...page_item, index_number })}
                    className="flex h-full w-full flex-col items-center justify-center text-left"
                    title="Tap to preview or save copy"
                  >
                    {is_img ? (
                      <img
                        src={page_item.image_url}
                        alt={`Attachment ${index_number + 1}`}
                        className="h-full w-full object-cover transition group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center bg-slate-50 px-1.5 text-center">
                        <DocIcon size={22} className="text-blue-600" />
                        <span className="mt-1 w-full truncate text-[9px] font-medium text-slate-700">
                          {page_item.original_name || page_item.file_name}
                        </span>
                      </div>
                    )}
                  </button>
                  <span className="pointer-events-none absolute bottom-1 left-1 rounded bg-slate-900/75 px-1 py-0.5 text-[9px] font-semibold uppercase text-white">
                    {badge_label}
                  </span>
                  <button
                    type="button"
                    className="absolute left-1 top-1 rounded-full bg-slate-900/70 p-1 text-white opacity-90 hover:bg-blue-600 sm:opacity-0 sm:group-hover:opacity-100"
                    title="Preview / Save copy"
                    onClick={() => set_preview_page({ ...page_item, index_number })}
                  >
                    <Eye size={11} />
                  </button>
                  <button
                    type="button"
                    className="absolute right-1 top-1 rounded-full bg-slate-900/75 p-1.5 text-white hover:bg-rose-600 sm:p-1"
                    title="Remove attachment"
                    onClick={() => handle_remove(page_item.page_id)}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-2 text-[11px] leading-relaxed text-slate-400">
            Supports <strong>Camera</strong>, <strong>Scan (JPG)</strong>, and{" "}
            <strong>Images / PDF / Office Docs</strong>. Copies save automatically in date-wise
            folders (<span className="font-mono">{today_folder}</span>) under{" "}
            <span className="font-mono">D:\SKM OCR Smart Scanner</span> and optionally on your
            device.
          </p>
        )}
      </div>

      <CameraCaptureModal
        is_open={is_camera_open}
        on_close={() => set_is_camera_open(false)}
        on_capture={handle_camera_capture}
        on_native_file_select={(files) => process_selected_files(files, "camera_capture")}
      />

      {preview_page ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
          <button
            type="button"
            className="absolute inset-0 bg-slate-950/80 backdrop-blur-xs"
            aria-label="Close attachment preview"
            onClick={() => set_preview_page(null)}
          />
          <div className="relative z-10 flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-slate-900 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3 text-white">
              <span className="min-w-0 flex-1 truncate font-mono text-xs">
                {preview_page.original_name ||
                  preview_page.file_name ||
                  `attachment_${preview_page.index_number + 1}`}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handle_save_single_device_copy(preview_page)}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Download size={13} />
                  Save Copy
                </button>
                {has_share_api ? (
                  <button
                    type="button"
                    onClick={() => handle_share_single_copy(preview_page)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
                  >
                    <Share2 size={13} />
                    Share
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => set_preview_page(null)}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
                  aria-label="Close preview"
                >
                  <X size={18} />
                </button>
              </div>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto bg-black p-2">
              {is_image_attachment(preview_page) ? (
                <img
                  src={preview_page.image_url}
                  alt="Attachment preview"
                  className="max-h-[75dvh] w-auto max-w-full rounded object-contain"
                />
              ) : /^data:application\/pdf/i.test(preview_page.image_url || "") ? (
                <iframe
                  src={preview_page.image_url}
                  title="PDF preview"
                  className="h-[75dvh] w-full rounded bg-white"
                />
              ) : (
                <div className="max-w-md px-6 py-10 text-center text-white">
                  <FileText size={42} className="mx-auto mb-3 text-blue-400" />
                  <p className="text-sm font-semibold">
                    {preview_page.original_name || preview_page.file_name}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    Document attached and saved in date folder{" "}
                    <span className="font-mono text-slate-200">{today_folder}</span>.
                  </p>
                  <button
                    type="button"
                    onClick={() => handle_save_single_device_copy(preview_page)}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Download size={14} />
                    Download Copy ({today_folder})
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
