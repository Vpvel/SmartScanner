/**
 * AttachmentPicker — scan or upload photo / DC / invoice / slip for manual workflows.
 * Process: scan directly from the connected Windows WIA scanner (JPEG) or pick
 * image files, normalize every image to JPG (image/jpeg), auto-save scanned JPGs
 * locally to D: drive immediately, and show compact thumbnails with format badges.
 */
import { useState } from "react";
import { CheckCircle2, Loader2, Paperclip, ScanLine, Trash2 } from "lucide-react";
import { file_to_page_object } from "../../constants/manualWorkflows";
import { detect_scanner_devices, initiate_scan } from "../../services/scannerService";
import { save_local_image } from "../../services/localStorageService";
import { downscale_image_url } from "../../utils/imageHelpers";

export default function AttachmentPicker({
  label_text = "Attach photo / document (optional)",
  pages = [],
  on_change,
  on_error,
  scan_context = null,
}) {
  const [is_scanning, set_is_scanning] = useState(false);
  const [status_text, set_status_text] = useState("");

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

  const handle_file_select = async (event) => {
    const file_list = Array.from(event.target.files || []);
    event.target.value = "";
    if (file_list.length === 0) {
      return;
    }
    try {
      const converted_pages = [];
      for (let idx = 0; idx < file_list.length; idx += 1) {
        const file_item = file_list[idx];
        if (file_item.size > 12 * 1024 * 1024) {
          throw new Error(`${file_item.name} is larger than 12 MB`);
        }
        const raw_page = await file_to_page_object(file_item);
        const jpg_url = await convert_to_jpg_url(raw_page.image_url);
        const page_num = pages.length + idx + 1;
        converted_pages.push({
          ...raw_page,
          file_name: `page_${page_num}.jpg`,
          image_url: jpg_url,
        });
      }
      const next_pages = [...pages, ...converted_pages];
      on_change(next_pages);

      if (scan_context?.document_id && typeof scan_context.on_persist_pages === "function") {
        set_status_text("Saving JPG attachment to entry folder...");
        const saved_doc = await scan_context.on_persist_pages(next_pages);
        const folder_hint = saved_doc?.storage_path ? ` in ${saved_doc.storage_path}` : "";
        set_status_text(`Auto-saved ${converted_pages.length} JPG image(s)${folder_hint}`);
      } else {
        set_status_text(`${converted_pages.length} image(s) converted to JPG (saved on Save Entry)`);
      }
    } catch (error_data) {
      notify_error(error_data.message || "Unable to read attachment");
    }
  };

  /**
   * Scan directly via local WIA bridge as JPEG and auto-save locally to D: drive.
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

      set_status_text("Converting scan to JPG & auto-saving locally...");
      const jpg_url = await convert_to_jpg_url(scan_result.image_url);
      const next_page_num = pages.length + 1;
      let saved_path = "";
      let file_name = `page_${next_page_num}.jpg`;

      const scanned_page = {
        page_id: scan_result.page_id || `SCAN-${Date.now().toString(36).toUpperCase()}`,
        file_name,
        image_url: jpg_url,
        scanned_at: scan_result.scanned_at || new Date().toISOString(),
        source: scan_result.source || "wia_bridge",
      };

      const next_pages = [...pages, scanned_page];

      // Auto-save immediately: into the entry folder if already saved, else Scanned Images\ on D: drive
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
          });
          file_name = saved_image.file_name || file_name;
          saved_path = saved_image.file_path || "";
        } catch (save_err) {
          notify_error(
            `Scanned, but local auto-save failed: ${save_err.response?.data?.error_message || save_err.message}`
          );
        }
      }

      const final_pages = next_pages.map((item, idx) =>
        idx === next_pages.length - 1 ? { ...item, file_name, saved_path } : item
      );
      on_change(final_pages);

      if (saved_path) {
        set_status_text(`Auto-saved JPG: ${saved_path}`);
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

  const handle_remove = (page_id) => {
    on_change(pages.filter((item) => item.page_id !== page_id));
  };

  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-600">{label_text}</span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={is_scanning}
            onClick={handle_scan_document}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-60"
            title="Scan via WIA scanner and auto-save locally as JPG"
          >
            {is_scanning ? <Loader2 size={13} className="animate-spin" /> : <ScanLine size={13} />}
            {is_scanning ? "Scanning..." : "Scan (JPG)"}
          </button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
            <Paperclip size={13} />
            Choose Image(s)
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={handle_file_select}
            />
          </label>
        </div>
      </div>

      {status_text ? (
        <p className="mt-2 flex items-start gap-1.5 break-all rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
          <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-600" />
          <span>{status_text}</span>
        </p>
      ) : null}

      {pages.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {pages.map((page_item, index_number) => (
            <div
              key={page_item.page_id || index_number}
              className="relative h-20 w-20 overflow-hidden rounded-lg border border-slate-200 bg-white"
              title={page_item.saved_path || page_item.file_name || `page_${index_number + 1}.jpg`}
            >
              <img
                src={page_item.image_url}
                alt={`Attachment ${index_number + 1}`}
                className="h-full w-full object-cover"
              />
              <span className="absolute bottom-1 left-1 rounded bg-slate-900/75 px-1 py-0.5 text-[9px] font-semibold uppercase text-white">
                {page_item.saved_path ? "JPG ✓" : "JPG"}
              </span>
              <button
                type="button"
                className="absolute right-1 top-1 rounded-full bg-slate-900/75 p-1 text-white hover:bg-rose-600"
                title="Remove attachment"
                onClick={() => handle_remove(page_item.page_id)}
              >
                <Trash2 size={11} />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-1.5 text-[11px] text-slate-400">
          Scan auto-saves locally as <strong>.jpg</strong> in{" "}
          <span className="font-mono">D:\SKM OCR Smart Scanner</span>; uploaded images are also
          saved as <strong>.jpg</strong> (e.g. <span className="font-mono">page_1.jpg</span>).
        </p>
      )}
    </div>
  );
}
