/**
 * NewScan — three-column scanner workspace for Canon LiDE 300.
 * Process: configure device via local bridge mock, scan pages sequentially,
 * preview/edit images, capture document metadata, then save or send to OCR.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Crop,
  FilePlus2,
  FolderOpen,
  Maximize,
  RotateCcw,
  RotateCw,
  ScanLine,
  Trash2,
  ZoomIn,
  ZoomOut,
  Wifi,
  WifiOff,
} from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import StatusBadge from "../components/common/StatusBadge";
import {
  DOCUMENT_CATEGORIES,
  get_category_folder_path,
  get_category_meta,
} from "../constants/documentCategories";
import { detect_scanner_devices, initiate_scan, check_scanner_bridge_status } from "../services/scannerService";
import {
  generate_document_pdf,
  save_document,
  update_extracted_fields,
} from "../services/documentService";
import { open_local_folder } from "../services/localStorageService";
import { process_document_ocr } from "../services/ocrService";
import { useAppContext } from "../context/AppContext";
import {
  clamp_zoom,
  create_opaque_id,
  get_ocr_view_format,
  logError,
  logInfo,
  set_ocr_view_format,
} from "../utils/common";
import { downscale_image_url, prepare_pages_for_storage } from "../utils/imageHelpers";

export default function NewScan() {
  const navigate_to = useNavigate();
  const [search_params] = useSearchParams();
  const { show_toast } = useAppContext();

  const linked_document_id = search_params.get("doc_id") || "";
  const prefill_category = search_params.get("category") || "";
  const prefill_ref = search_params.get("ref") || "";
  const prefill_title = search_params.get("title") || "";

  // Scanner bridge & device state
  const [device_list, set_device_list] = useState([]);
  const [selected_device_id, set_selected_device_id] = useState("");
  const [bridge_online, set_bridge_online] = useState(false);
  const [using_mock_bridge, set_using_mock_bridge] = useState(true);
  const [scan_status_text, set_scan_status_text] = useState("");
  // 200 DPI + JPEG keeps LiDE 300 scans fast enough for the UI
  const [resolution_dpi, set_resolution_dpi] = useState(200);
  const [color_mode, set_color_mode] = useState("Color");
  const [paper_size, set_paper_size] = useState("A4");
  const [image_format, set_image_format] = useState("JPEG");
  const [is_scanning, set_is_scanning] = useState(false);
  // Prevent double-clicks and recover if a scan hang leaves the button stuck
  const is_scan_locked_ref = useRef(false);
  const scan_watchdog_ref = useRef(null);

  // Multi-page preview state
  const [page_list, set_page_list] = useState([]);
  const [current_page_index, set_current_page_index] = useState(0);
  const [zoom_percent, set_zoom_percent] = useState(100);
  const [rotation_degrees, set_rotation_degrees] = useState(0);
  const [is_crop_mode, set_is_crop_mode] = useState(false);

  // Document metadata — category controls which D: drive subfolder is used on save
  const [category_key, set_category_key] = useState(() =>
    DOCUMENT_CATEGORIES.some((item) => item.category_key === prefill_category)
      ? prefill_category
      : "material_inwards"
  );
  const [department_name, set_department_name] = useState("");
  const [reference_number, set_reference_number] = useState(prefill_ref);
  const [document_title, set_document_title] = useState(prefill_title);
  const [processing_status, set_processing_status] = useState("draft");
  const [active_document_id, set_active_document_id] = useState(linked_document_id);
  const [is_saving, set_is_saving] = useState(false);
  const [is_ocr_running, set_is_ocr_running] = useState(false);
  const [ocr_engine, set_ocr_engine] = useState("tesseract");
  // Optional: after OCR open review in Description/Details table view
  const [prefer_table_format, set_prefer_table_format] = useState(
    () => get_ocr_view_format() === "table"
  );

  const selected_category = useMemo(() => get_category_meta(category_key), [category_key]);
  const target_folder_path = useMemo(
    () => get_category_folder_path(category_key),
    [category_key]
  );

  // Load scanners and bridge health only (no template/category bootstrap)
  useEffect(() => {
    const bootstrap_workspace = async () => {
      try {
        const [devices_response, bridge_response] = await Promise.all([
          detect_scanner_devices(),
          check_scanner_bridge_status(),
        ]);
        const loaded_devices = devices_response.devices || [];
        set_device_list(loaded_devices);
        // Prefer classic WIA LiDE 300 (type 1), not the ESCL HTTP twin
        const classic_wia_device = loaded_devices.find(
          (device_item) =>
            device_item.connection_status === "connected" &&
            (device_item.device_type === 1 || device_item.interface_type === "WIA")
        );
        const connected_device = loaded_devices.find(
          (device_item) => device_item.connection_status === "connected"
        );
        set_selected_device_id(
          classic_wia_device?.device_id ||
            connected_device?.device_id ||
            loaded_devices[0]?.device_id ||
            ""
        );
        set_bridge_online(Boolean(bridge_response.is_online));
        set_using_mock_bridge(
          Boolean(bridge_response.using_mock || devices_response.using_mock)
        );
        set_reference_number((prev_ref) => prev_ref || create_opaque_id("REF"));
        if (bridge_response.using_mock || devices_response.using_mock) {
          set_scan_status_text("Mock mode — start scanner-bridge for real LiDE 300 scans");
        } else {
          set_scan_status_text("Live WIA bridge ready — click Scan (about 15–30s)");
        }
        // Do NOT prewarm PP-OCRv6/OpenCV here — it freezes the first Scan click
      } catch (error_data) {
        logError("Failed to bootstrap scanner workspace", { error_message: error_data.message });
        show_toast("Unable to initialize scanner workspace", "error");
      }
    };
    bootstrap_workspace();
    return () => {
      if (scan_watchdog_ref.current) {
        clearTimeout(scan_watchdog_ref.current);
      }
    };
  }, [show_toast]);

  const selected_device = useMemo(
    () => device_list.find((item) => item.device_id === selected_device_id),
    [device_list, selected_device_id]
  );

  const current_page = page_list[current_page_index] || null;

  /**
   * Perform a sequential flatbed scan (one page at a time — no ADF).
   */
  const handle_scan = async (replace_current = false) => {
    // Ignore duplicate clicks while a scan is already running
    if (is_scan_locked_ref.current || is_scanning) {
      show_toast("Scan already running — please wait", "info");
      return;
    }
    if (!selected_device_id || !selected_device) {
      show_toast("Scanner still loading — wait 1 second and click Scan again", "error");
      set_scan_status_text("No scanner selected yet — wait for device list, then click Scan");
      return;
    }
    if (!using_mock_bridge && selected_device.connection_status !== "connected") {
      show_toast("Scanner is not connected", "error");
      return;
    }

    is_scan_locked_ref.current = true;
    set_is_scanning(true);
    logInfo("Scan button clicked", {
      device_id: selected_device.device_id,
      resolution_dpi,
      image_format,
      replace_current,
    });
    set_scan_status_text(
      using_mock_bridge
        ? "Running mock scan..."
        : "Scanning now — keep lid closed (usually 15–30s)..."
    );

    // Unlock the button if WIA hangs longer than expected
    if (scan_watchdog_ref.current) {
      clearTimeout(scan_watchdog_ref.current);
    }
    scan_watchdog_ref.current = setTimeout(() => {
      if (!is_scan_locked_ref.current) {
        return;
      }
      is_scan_locked_ref.current = false;
      set_is_scanning(false);
      set_scan_status_text("Scan timed out — click Scan again (check USB / lid / bridge)");
      show_toast("Scan timed out — try again", "error");
      logError("Scan watchdog unlocked stuck button");
    }, 90000);

    try {
      // Always use classic WIA LiDE id when available (skip ESCL HTTP twin)
      const scan_device_id =
        selected_device.device_type === 1 || selected_device.interface_type === "WIA"
          ? selected_device.device_id
          : device_list.find((item) => item.device_type === 1)?.device_id ||
            selected_device.device_id;

      const scan_result = await initiate_scan({
        device_id: scan_device_id,
        device_name: selected_device.device_name,
        resolution_dpi,
        color_mode,
        paper_size,
        image_format: image_format || "JPEG",
      });

      set_scan_status_text("Preparing preview...");
      // Cap preview size so React does not freeze after WIA returns
      const preview_image_url = await downscale_image_url(
        scan_result.image_url,
        1600,
        0.82
      );
      const preview_page = {
        ...scan_result,
        image_url: preview_image_url,
      };

      if (replace_current && current_page) {
        set_page_list((previous_list) =>
          previous_list.map((page_item, index_number) =>
            index_number === current_page_index ? preview_page : page_item
          )
        );
        show_toast("Page rescanned successfully", "success");
      } else {
        set_page_list((previous_list) => {
          const next_list = [...previous_list, preview_page];
          set_current_page_index(next_list.length - 1);
          return next_list;
        });
        set_processing_status("scanned");
        show_toast("Page scanned", "success");
      }
      if (scan_result.source === "mock_fallback") {
        set_scan_status_text(`Bridge failed — used mock preview (${scan_result.bridge_error || "offline"})`);
        show_toast("Hardware scan failed; showing mock preview", "info");
      } else if (scan_result.source === "wia_bridge") {
        set_scan_status_text("Live scan ready");
      } else {
        set_scan_status_text("Mock scan preview ready");
      }
      set_rotation_degrees(0);
      set_zoom_percent(100);
    } catch (error_data) {
      logError("Scan failed", { error_message: error_data.message });
      set_scan_status_text(error_data.message || "Scan failed");
      show_toast(error_data.message || "Scan failed — check scanner bridge", "error");
    } finally {
      if (scan_watchdog_ref.current) {
        clearTimeout(scan_watchdog_ref.current);
        scan_watchdog_ref.current = null;
      }
      is_scan_locked_ref.current = false;
      set_is_scanning(false);
    }
  };

  /**
   * Manually unlock Scan if the UI stays stuck after a hang.
   */
  const handle_unlock_scan_button = () => {
    if (scan_watchdog_ref.current) {
      clearTimeout(scan_watchdog_ref.current);
      scan_watchdog_ref.current = null;
    }
    is_scan_locked_ref.current = false;
    set_is_scanning(false);
    set_scan_status_text("Scan button unlocked — click Scan again");
    show_toast("Scan button unlocked", "success");
  };

  /**
   * Persist the current multi-page document to the library.
   */
  const handle_save_document = async () => {
    if (page_list.length === 0) {
      show_toast("Scan at least one page before saving", "error");
      return null;
    }
    set_is_saving(true);
    set_scan_status_text("Compressing scan and saving document...");
    try {
      // Downscale large WIA PNGs so save/OCR does not freeze the browser
      const prepared_pages = await prepare_pages_for_storage(page_list);
      set_page_list(prepared_pages);

      const existing_doc_id = linked_document_id || active_document_id;
      // Reuse the existing document id so clicking Save Document then Process OCR never duplicates folders
      const saved_document = existing_doc_id
        ? await update_extracted_fields(
            existing_doc_id,
            linked_document_id
              ? {
                  pages: prepared_pages,
                  page_count: prepared_pages.length,
                }
              : {
                  reference_number,
                  document_title: document_title || "Scanned Document",
                  category_key: selected_category.category_key,
                  category_name: selected_category.category_name,
                  folder_name: selected_category.folder_name,
                  department_name: department_name || selected_category.default_department,
                  pages: prepared_pages,
                  page_count: prepared_pages.length,
                }
          )
        : await save_document({
            reference_number,
            document_title: document_title || "Scanned Document",
            category_key: selected_category.category_key,
            category_name: selected_category.category_name,
            folder_name: selected_category.folder_name,
            entry_source: "scan",
            department_name: department_name || selected_category.default_department,
            page_count: prepared_pages.length,
            pages: prepared_pages,
            processing_status: "scanned",
            uploaded_by_label: "Scanner Station 01",
          });
      if (saved_document?.document_id) {
        set_active_document_id(saved_document.document_id);
      }
      set_processing_status(existing_doc_id ? saved_document.processing_status || "scanned" : "scanned");
      if (saved_document.using_mock) {
        set_scan_status_text("Bridge offline — saved in memory only (not written to D: drive)");
        show_toast("Bridge offline — not saved to D: drive", "error");
      } else {
        set_scan_status_text(
          linked_document_id
            ? `Attached scan to ${saved_document.reference_number}`
            : existing_doc_id
              ? `Updated ${saved_document.reference_number} in ${selected_category.folder_name}`
              : `Saved ${saved_document.reference_number} to ${selected_category.folder_name}`
        );
        show_toast(
          linked_document_id
            ? `Scan attached to ${saved_document.reference_number}`
            : existing_doc_id
              ? `Updated ${saved_document.reference_number}`
              : `Saved ${saved_document.reference_number} to D:\\SKM OCR Smart Scanner\\${selected_category.folder_name}`,
          "success"
        );
      }
      return saved_document;
    } catch (error_data) {
      logError("Save document failed", { error_message: error_data.message });
      set_scan_status_text(error_data.message || "Save failed");
      show_toast("Failed to save document", "error");
      return null;
    } finally {
      set_is_saving(false);
    }
  };

  /**
   * Save then kick off OCR processing for the document.
   */
  const handle_process_ocr = async () => {
    if (page_list.length === 0) {
      show_toast("Scan at least one page before OCR", "error");
      return;
    }

    set_is_ocr_running(true);
    set_processing_status("ocr_processing");
    set_scan_status_text("Saving document, then running OCR...");

    try {
      const saved_document = await handle_save_document();
      if (!saved_document) {
        set_processing_status("scanned");
        return;
      }

      set_scan_status_text(
        ocr_engine === "unlimited_ocr"
          ? "Sending page(s) to Unlimited-OCR server..."
          : ocr_engine === "smoldocling"
            ? "Running SmolDocling OCR..."
            : "Running fast OCR on scanned image..."
      );
      await process_document_ocr(
        saved_document.document_id,
        (stage_item) => {
          set_scan_status_text(`OCR: ${stage_item.stage_name} (${stage_item.progress_percent}%)`);
        },
        { engine_name: ocr_engine }
      );

      // Remember optional table format preference before opening OCR review
      set_ocr_view_format(prefer_table_format ? "table" : "json");
      set_processing_status("pending_validation");
      set_scan_status_text("OCR completed — opening review");
      show_toast(
        prefer_table_format
          ? "OCR completed — opening table view"
          : "OCR completed — opening review",
        "success"
      );
      navigate_to(`/ocr-review/${saved_document.document_id}`);
    } catch (error_data) {
      logError("OCR failed", { error_message: error_data.message });
      set_processing_status("failed");
      set_scan_status_text(error_data.message || "OCR processing failed");
      show_toast(error_data.message || "OCR processing failed", "error");
    } finally {
      set_is_ocr_running(false);
    }
  };

  /**
   * Open a printable PDF for the current workspace metadata.
   */
  const handle_generate_pdf = () => {
    generate_document_pdf({
      reference_number,
      document_title: document_title || "Untitled Scan",
      category_name: selected_category.category_name,
      department_name: department_name || selected_category.default_department,
      processing_status,
      extracted_fields: {},
    });
    show_toast("PDF preview opened", "success");
  };

  return (
    <div>
      <PageHeader
        title_text="New Scan"
        subtitle_text="Canon CanoScan LiDE 300 · sequential flatbed scanning via local bridge"
        actions_slot={
          <>
            <Button variant="secondary" icon={ScanLine} is_loading={is_scanning} onClick={() => handle_scan(false)}>
              Scan Document
            </Button>
            <Button variant="secondary" is_loading={is_ocr_running} onClick={handle_process_ocr}>
              Process OCR
            </Button>
            <Button variant="secondary" is_loading={is_saving} onClick={handle_save_document}>
              Save Document
            </Button>
            <Button icon={FilePlus2} onClick={handle_generate_pdf}>
              Generate PDF
            </Button>
          </>
        }
      />

      {linked_document_id ? (
        <div className="mb-4 rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
          Attaching scan to existing entry{" "}
          <span className="font-mono font-semibold">{prefill_ref || linked_document_id}</span>{" "}
          in <strong>{selected_category.category_name}</strong>. Clicking Save Document or Process OCR attaches the scanned page directly to that entry.
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-12">
        {/* Left — scanner configuration */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-3">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Scanner Configuration</h2>

          <div className="mb-4 space-y-2">
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
              {bridge_online ? <Wifi size={16} className="text-emerald-600" /> : <WifiOff size={16} className="text-rose-500" />}
              <span className={bridge_online ? "text-emerald-700" : "text-rose-600"}>
                {using_mock_bridge
                  ? "Mock bridge (no hardware)"
                  : bridge_online
                    ? "Live WIA bridge connected"
                    : "Bridge offline"}
              </span>
            </div>
            {scan_status_text ? (
              <p className="rounded-xl bg-blue-50 px-3 py-2 text-xs text-blue-700">{scan_status_text}</p>
            ) : null}
          </div>

          <label className="mb-1 block text-xs font-medium text-slate-500">Scanner device</label>
          <select
            className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={selected_device_id}
            onChange={(event) => set_selected_device_id(event.target.value)}
          >
            {device_list.map((device_item) => (
              <option key={device_item.device_id} value={device_item.device_id}>
                {device_item.device_name} ({device_item.connection_status})
              </option>
            ))}
          </select>

          <label className="mb-1 block text-xs font-medium text-slate-500">Resolution (DPI)</label>
          <select className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" value={resolution_dpi} onChange={(event) => set_resolution_dpi(Number(event.target.value))}>
            {[150, 200, 300, 600].map((dpi_value) => (
              <option key={dpi_value} value={dpi_value}>{dpi_value} DPI</option>
            ))}
          </select>

          <label className="mb-1 block text-xs font-medium text-slate-500">Color mode</label>
          <select className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" value={color_mode} onChange={(event) => set_color_mode(event.target.value)}>
            {["Color", "Grayscale", "Black & White"].map((mode_text) => (
              <option key={mode_text} value={mode_text}>{mode_text}</option>
            ))}
          </select>

          <label className="mb-1 block text-xs font-medium text-slate-500">Paper size</label>
          <select className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" value={paper_size} onChange={(event) => set_paper_size(event.target.value)}>
            {["A4", "A5", "Letter", "Custom"].map((size_text) => (
              <option key={size_text} value={size_text}>{size_text}</option>
            ))}
          </select>

          <label className="mb-1 block text-xs font-medium text-slate-500">Image format</label>
          <select className="mb-5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" value={image_format} onChange={(event) => set_image_format(event.target.value)}>
            {["PNG", "JPEG", "TIFF"].map((format_text) => (
              <option key={format_text} value={format_text}>{format_text}</option>
            ))}
          </select>

          <div className="space-y-2">
            <Button class_name="w-full" icon={ScanLine} is_loading={is_scanning} onClick={() => handle_scan(false)}>
              {is_scanning ? "Scanning..." : "Scan"}
            </Button>
            <Button class_name="w-full" variant="secondary" is_disabled={!current_page || is_scanning} onClick={() => handle_scan(true)}>
              Rescan Page
            </Button>
            {is_scanning ? (
              <Button class_name="w-full" variant="ghost" onClick={handle_unlock_scan_button}>
                Unlock stuck Scan button
              </Button>
            ) : null}
          </div>

          <p className="mt-4 text-xs leading-relaxed text-slate-500">
            LiDE 300 has no automatic document feeder. Scan pages one by one, then use thumbnails to navigate the multi-page document.
          </p>
        </section>

        {/* Center — document preview */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-800">Document Preview</h2>
            <div className="flex flex-wrap items-center gap-1">
              <Button size="sm" variant="ghost" icon={ZoomOut} onClick={() => set_zoom_percent((value) => clamp_zoom(value - 10))} />
              <span className="min-w-12 text-center text-xs text-slate-500">{zoom_percent}%</span>
              <Button size="sm" variant="ghost" icon={ZoomIn} onClick={() => set_zoom_percent((value) => clamp_zoom(value + 10))} />
              <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => set_rotation_degrees((value) => value - 90)} />
              <Button size="sm" variant="ghost" icon={RotateCw} onClick={() => set_rotation_degrees((value) => value + 90)} />
              <Button size="sm" variant={is_crop_mode ? "primary" : "ghost"} icon={Crop} onClick={() => set_is_crop_mode((value) => !value)} />
              <Button size="sm" variant="ghost" icon={Maximize} onClick={() => { set_zoom_percent(100); set_rotation_degrees(0); }} />
              <Button
                size="sm"
                variant="ghost"
                icon={Trash2}
                is_disabled={!current_page}
                onClick={() => {
                  set_page_list((previous_list) => previous_list.filter((_, index_number) => index_number !== current_page_index));
                  set_current_page_index((value) => Math.max(0, value - 1));
                  show_toast("Page deleted", "success");
                }}
              />
            </div>
          </div>

          <div className="scan_preview_grid flex min-h-[420px] items-center justify-center overflow-auto rounded-xl border border-slate-200 bg-slate-100 p-4">
            {is_scanning || is_ocr_running ? (
              <div className="text-center text-slate-600">
                <div className="mx-auto mb-3 h-10 w-10 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />
                <p className="font-medium">{is_ocr_running ? "OCR in progress" : "Scanning in progress"}</p>
                <p className="mt-1 max-w-sm text-sm text-slate-500">{scan_status_text}</p>
              </div>
            ) : current_page ? (
              <div className="relative">
                <img
                  src={current_page.image_url}
                  alt={`Scanned page ${current_page_index + 1}`}
                  className="max-h-[520px] rounded shadow-md transition"
                  style={{
                    transform: `scale(${zoom_percent / 100}) rotate(${rotation_degrees}deg)`,
                    outline: is_crop_mode ? "2px dashed #2563eb" : "none",
                  }}
                />
                {is_crop_mode ? (
                  <div className="pointer-events-none absolute inset-8 rounded border-2 border-blue-500/80 bg-blue-500/5" />
                ) : null}
              </div>
            ) : (
              <div className="text-center text-slate-500">
                <ScanLine className="mx-auto mb-3 text-slate-400" size={36} />
                <p className="font-medium">No pages scanned yet</p>
                <p className="mt-1 text-sm">Configure the scanner and click Scan to preview.</p>
              </div>
            )}
          </div>

          <div className="mt-4 flex items-center justify-between gap-3">
            <Button size="sm" variant="secondary" icon={ChevronLeft} is_disabled={current_page_index <= 0} onClick={() => set_current_page_index((value) => value - 1)}>
              Previous
            </Button>
            <p className="text-sm text-slate-500">
              Page {page_list.length ? current_page_index + 1 : 0} of {page_list.length}
            </p>
            <Button size="sm" variant="secondary" icon={ChevronRight} is_disabled={current_page_index >= page_list.length - 1} onClick={() => set_current_page_index((value) => value + 1)}>
              Next
            </Button>
          </div>

          {page_list.length > 0 ? (
            <div className="mt-4 flex gap-2 overflow-x-auto pb-1">
              {page_list.map((page_item, index_number) => (
                <button
                  key={page_item.page_id}
                  type="button"
                  onClick={() => set_current_page_index(index_number)}
                  className={`h-20 w-14 shrink-0 overflow-hidden rounded-lg border-2 ${
                    index_number === current_page_index ? "border-blue-600" : "border-slate-200"
                  }`}
                >
                  <img src={page_item.image_url} alt={`Thumbnail ${index_number + 1}`} className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          ) : null}
        </section>

        {/* Right — document details & category folder */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-3">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Document Details</h2>

          <label className="mb-1 block text-xs font-medium text-slate-500">Category / Folder</label>
          <select
            className="mb-2 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={category_key}
            onChange={(event) => set_category_key(event.target.value)}
          >
            {DOCUMENT_CATEGORIES.map((category_item) => (
              <option key={category_item.category_key} value={category_item.category_key}>
                {category_item.category_name}
              </option>
            ))}
          </select>

          <div className="mb-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
            <p className="font-medium text-slate-700">Local save folder (on Save / OCR):</p>
            <p className="mt-0.5 break-all font-mono text-slate-600">{target_folder_path}</p>
            <button
              type="button"
              className="mt-1.5 inline-flex items-center gap-1 font-medium text-blue-600 hover:text-blue-700"
              onClick={() =>
                open_local_folder({ category_key }).catch(() =>
                  show_toast("Bridge offline — cannot open D: folder", "error")
                )
              }
            >
              <FolderOpen size={12} /> Open folder
            </button>
          </div>

          <div className="mb-3 rounded-xl bg-blue-50 px-3 py-2 text-xs text-blue-700">
            OCR detects fields automatically from any form layout. Files are saved to D: drive when you click Save Document or Process OCR.
          </div>

          <label className="mb-1 block text-xs font-medium text-slate-500">Department (optional)</label>
          <input className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" value={department_name} onChange={(event) => set_department_name(event.target.value)} placeholder="Auto-filled from OCR when available" />

          <label className="mb-1 block text-xs font-medium text-slate-500">Reference number</label>
          <input className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" value={reference_number} onChange={(event) => set_reference_number(event.target.value)} />

          <label className="mb-1 block text-xs font-medium text-slate-500">Document title (optional)</label>
          <input className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" value={document_title} onChange={(event) => set_document_title(event.target.value)} placeholder="Auto-detected from scan if blank" />

          <label className="mb-1 block text-xs font-medium text-slate-500">Scan date</label>
          <input className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" value={new Date().toLocaleString()} readOnly />

          <label className="mb-1 block text-xs font-medium text-slate-500">Uploaded by</label>
          <input className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" value="Scanner Station 01" readOnly />

          <div className="mb-4">
            <p className="mb-2 text-xs font-medium text-slate-500">Processing status</p>
            <StatusBadge status_key={processing_status} />
          </div>

          <label className="mb-1 block text-xs font-medium text-slate-500">OCR Engine</label>
          <select
            className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={ocr_engine}
            onChange={(event) => set_ocr_engine(event.target.value)}
          >
            <option value="tesseract">Tesseract (Fast, Local)</option>
            <option value="unlimited_ocr">Unlimited-OCR (baidu/Unlimited-OCR Server)</option>
            <option value="smoldocling">SmolDocling-256M (Browser)</option>
          </select>

          <label className="mb-4 flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={prefer_table_format}
              onChange={(event) => {
                const is_checked = event.target.checked;
                set_prefer_table_format(is_checked);
                set_ocr_view_format(is_checked ? "table" : "json");
              }}
            />
            <span>
              <span className="font-medium">Table format (optional)</span>
              <span className="mt-0.5 block text-xs text-slate-500">
                After OCR, show Description | Details table instead of JSON
              </span>
            </span>
          </label>

          <div className="space-y-2 border-t border-slate-100 pt-4">
            <Button class_name="w-full" icon={ScanLine} is_loading={is_scanning} onClick={() => handle_scan(false)}>Scan Document</Button>
            <Button class_name="w-full" variant="secondary" is_loading={is_ocr_running} onClick={handle_process_ocr}>Process OCR</Button>
            <Button class_name="w-full" variant="secondary" is_loading={is_saving} onClick={handle_save_document}>Save Document</Button>
            <Button class_name="w-full" variant="ghost" onClick={handle_generate_pdf}>Generate PDF</Button>
          </div>
        </section>
      </div>
    </div>
  );
}
