/**
 * OcrReview — crop-select OCR with JSON or Description/Details table output.
 * Process: drag a crop box on the scan, OCR only that region, show
 * extracted text plus optional table or key1/key2/key3 JSON.
 */
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Check, Copy, Crop, Download, FolderOpen, ScanText, Table2, X, ZoomIn, ZoomOut } from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import ConfidenceBar from "../components/common/ConfidenceBar";
import LoadingSpinner from "../components/common/LoadingSpinner";
import ImageCropSelector from "../components/common/ImageCropSelector";
import {
  get_document_by_id,
  set_document_review_status,
  update_extracted_fields,
  update_extracted_text,
} from "../services/documentService";
import { open_local_folder } from "../services/localStorageService";
import { process_cropped_region_ocr } from "../services/ocrService";
import { useAppContext } from "../context/AppContext";
import {
  clamp_zoom,
  copy_text_to_clipboard,
  download_text_file,
  get_ocr_view_format,
  logError,
  logInfo,
  set_ocr_view_format,
} from "../utils/common";
import {
  build_ocr_json_from_text,
  build_ocr_table_from_text,
  format_ocr_table_copy_text,
} from "../utils/dynamicFieldExtractor";
import { crop_image_region } from "../utils/imageHelpers";

export default function OcrReview() {
  const { document_id } = useParams();
  const navigate_to = useNavigate();
  const { show_toast, can_approve_documents } = useAppContext();

  const [is_loading, set_is_loading] = useState(true);
  const [document_data, set_document_data] = useState(null);
  const [ocr_text, set_ocr_text] = useState("");
  const [json_text, set_json_text] = useState("{\n  \"fields\": {}\n}");
  const [table_rows, set_table_rows] = useState([]);
  const [view_format, set_view_format] = useState(get_ocr_view_format);
  const [zoom_percent, set_zoom_percent] = useState(100);
  const [is_saving, set_is_saving] = useState(false);
  const [is_crop_enabled, set_is_crop_enabled] = useState(true);
  const [crop_box, set_crop_box] = useState(null);
  const [cropped_preview_url, set_cropped_preview_url] = useState("");
  const [is_region_ocr_running, set_is_region_ocr_running] = useState(false);
  const [region_status_text, set_region_status_text] = useState("");
  const [region_confidence, set_region_confidence] = useState(0);

  // Load document
  useEffect(() => {
    const load_review = async () => {
      try {
        const loaded_document = await get_document_by_id(document_id);
        set_document_data(loaded_document);
        const loaded_text = loaded_document.extracted_text || "";
        set_ocr_text(loaded_text);
        // Prefer saved key1/key2/key3 JSON; rebuild from text if store is empty
        let saved_json =
          loaded_document.ocr_json && Object.keys(loaded_document.ocr_json).length
            ? loaded_document.ocr_json
            : loaded_document.extracted_fields &&
                Object.keys(loaded_document.extracted_fields).length
              ? loaded_document.extracted_fields
              : null;
        if (!saved_json && loaded_text.trim()) {
          saved_json = build_ocr_json_from_text(loaded_text).json_data;
          logInfo("OCR Review rebuilt key1/key2/key3 JSON from text", {
            key_count: Object.keys(saved_json || {}).length,
          });
        }
        if (saved_json && Object.keys(saved_json).length) {
          set_json_text(JSON.stringify(saved_json, null, 2));
        } else {
          set_json_text("{\n}");
        }
        // Load Description/Details table rows for optional table view
        if (Array.isArray(loaded_document.ocr_table) && loaded_document.ocr_table.length) {
          set_table_rows(loaded_document.ocr_table);
        } else if (loaded_text.trim()) {
          set_table_rows(build_ocr_table_from_text(loaded_text).table_rows);
        } else {
          set_table_rows([]);
        }
      } catch (error_data) {
        logError("Failed to load OCR review", { error_message: error_data.message });
        show_toast("Document not found for review", "error");
      } finally {
        set_is_loading(false);
      }
    };
    load_review();
  }, [document_id, show_toast]);

  /**
   * OCR only the selected crop area and build JSON.
   */
  const handle_ocr_selected_area = async () => {
    const image_url = document_data?.pages?.[0]?.image_url;
    if (!image_url) {
      show_toast("No scan image available", "error");
      return;
    }
    if (!crop_box || crop_box.width < 0.02 || crop_box.height < 0.02) {
      show_toast("Drag on the image to select a crop area first", "error");
      return;
    }

    set_is_region_ocr_running(true);
    set_region_status_text("Cropping selected area...");
    try {
      const { cropped_image_url } = await crop_image_region(image_url, crop_box);
      set_cropped_preview_url(cropped_image_url);

      const ocr_result = await process_cropped_region_ocr(cropped_image_url, (stage_item) => {
        set_region_status_text(`${stage_item.stage_name} (${stage_item.progress_percent}%)`);
      });

      // Flat key1/key2/key3 JSON + Description/Details table rows
      const json_payload = ocr_result.json_data || {};
      const next_table_rows =
        Array.isArray(ocr_result.table_rows) && ocr_result.table_rows.length
          ? ocr_result.table_rows
          : build_ocr_table_from_text(ocr_result.ocr_text || "").table_rows;

      set_ocr_text(ocr_result.ocr_text);
      set_json_text(JSON.stringify(json_payload, null, 2));
      set_table_rows(next_table_rows);
      set_region_confidence(ocr_result.confidence || 0);
      set_region_status_text("Selected-area OCR completed");
      show_toast("OCR completed for selected area", "success");
    } catch (error_data) {
      logError("Selected-area OCR failed", { error_message: error_data.message });
      set_region_status_text(error_data.message || "Selected-area OCR failed");
      show_toast(error_data.message || "Selected-area OCR failed", "error");
    } finally {
      set_is_region_ocr_running(false);
    }
  };

  /**
   * Persist OCR text + JSON snapshot into document record.
   */
  const handle_save_corrections = async () => {
    set_is_saving(true);
    try {
      let parsed_fields = {};
      try {
        const parsed_json = JSON.parse(json_text);
        // Support flat key1/key2/key3 or legacy { fields: {...} }
        parsed_fields =
          parsed_json.fields && typeof parsed_json.fields === "object"
            ? parsed_json.fields
            : parsed_json || {};
        // Strip nested metadata keys if any lingered in older saves
        delete parsed_fields.crop_box;
        delete parsed_fields.raw_text;
        delete parsed_fields.ocr_engine;
        delete parsed_fields.title;
        delete parsed_fields.confidence;
      } catch {
        parsed_fields = {};
      }

      // Save OCR text and JSON together in one update to avoid duplicate audit entries
      const with_fields = await update_extracted_fields(document_id, {
        __extracted_text: ocr_text,
        __ocr_json: parsed_fields,
      });
      set_document_data(with_fields);
      show_toast("OCR text and JSON saved to D: drive", "success");
    } catch (error_data) {
      logError("Failed to save OCR result", { error_message: error_data.message });
      show_toast("Unable to save OCR result", "error");
    } finally {
      set_is_saving(false);
    }
  };

  /**
   * Download JSON result file.
   */
  const handle_download_json = () => {
    download_text_file(
      `${document_data.reference_number || "ocr_result"}.json`,
      json_text,
      "application/json"
    );
    show_toast("JSON downloaded", "success");
  };

  /**
   * Switch optional result view format and remember preference.
   */
  const handle_view_format_change = (next_format) => {
    const saved_format = set_ocr_view_format(next_format);
    set_view_format(saved_format);
  };

  /**
   * Copy JSON (key1/key2/key3) to clipboard.
   */
  const handle_copy_json = async () => {
    const copy_ok = await copy_text_to_clipboard(json_text);
    if (copy_ok) {
      show_toast("JSON copied to clipboard", "success");
    } else {
      show_toast("Unable to copy JSON", "error");
    }
  };

  /**
   * Copy Description | Details table (TSV) to clipboard.
   */
  const handle_copy_table = async () => {
    const copy_ok = await copy_text_to_clipboard(format_ocr_table_copy_text(table_rows));
    if (copy_ok) {
      show_toast("Table copied to clipboard", "success");
    } else {
      show_toast("Unable to copy table", "error");
    }
  };

  /**
   * Download table as JSON file ({ table: [...] }).
   */
  const handle_download_table = () => {
    download_text_file(
      `${document_data.reference_number || "ocr_table"}.json`,
      JSON.stringify({ table: table_rows }, null, 2),
      "application/json"
    );
    show_toast("Table JSON downloaded", "success");
  };

  /**
   * Copy extracted OCR text to clipboard.
   */
  const handle_copy_text = async () => {
    const copy_ok = await copy_text_to_clipboard(ocr_text);
    if (copy_ok) {
      show_toast("OCR text copied", "success");
    } else {
      show_toast("Unable to copy text", "error");
    }
  };

  /**
   * Approve or reject after saving.
   */
  const handle_review = async (review_status) => {
    if (!can_approve_documents) {
      show_toast("Your role cannot approve documents", "error");
      return;
    }
    set_is_saving(true);
    try {
      await update_extracted_text(document_id, ocr_text);
      await set_document_review_status(
        document_id,
        review_status,
        review_status === "rejected" ? "Rejected by reviewer" : ""
      );
      show_toast(`Document ${review_status}`, "success");
      navigate_to("/validation-queue");
    } catch (error_data) {
      logError("Review action failed", { error_message: error_data.message });
      show_toast("Review action failed", "error");
    } finally {
      set_is_saving(false);
    }
  };

  if (is_loading || !document_data) {
    return <LoadingSpinner message_text="Loading OCR review..." />;
  }

  const has_scan_image = Boolean(document_data.pages?.[0]?.image_url);
  const is_manual_entry = document_data.entry_source === "manual";

  return (
    <div>
      <PageHeader
        title_text={is_manual_entry ? "Review Manual Entry" : "OCR Review"}
        subtitle_text={`${document_data.reference_number} · ${document_data.category_name || "Uncategorized"}${document_data.storage_path ? ` · ${document_data.storage_path}` : ""}`}
        actions_slot={
          <>
            {document_data.storage_path ? (
              <Button
                variant="secondary"
                icon={FolderOpen}
                onClick={() =>
                  open_local_folder({ document_id: document_data.document_id }).catch(() =>
                    show_toast("Bridge offline — cannot open folder", "error")
                  )
                }
              >
                Open Folder
              </Button>
            ) : null}
            <Button
              variant="secondary"
              icon={Crop}
              is_disabled={!has_scan_image}
              onClick={() => {
                set_is_crop_enabled((value) => !value);
                if (is_crop_enabled) {
                  set_crop_box(null);
                }
              }}
            >
              {is_crop_enabled ? "Crop On" : "Crop Off"}
            </Button>
            <Button
              icon={ScanText}
              is_disabled={!has_scan_image}
              is_loading={is_region_ocr_running}
              onClick={handle_ocr_selected_area}
            >
              OCR Selected Area
            </Button>
            <Button
              variant="secondary"
              icon={Copy}
              onClick={view_format === "table" ? handle_copy_table : handle_copy_json}
            >
              {view_format === "table" ? "Copy Table" : "Copy JSON"}
            </Button>
            <Button
              variant="secondary"
              icon={Download}
              onClick={view_format === "table" ? handle_download_table : handle_download_json}
            >
              {view_format === "table" ? "Download Table" : "Download JSON"}
            </Button>
            <Button variant="danger" icon={X} is_loading={is_saving} onClick={() => handle_review("rejected")}>
              Reject
            </Button>
            <Button variant="success" icon={Check} is_loading={is_saving} onClick={() => handle_review("approved")}>
              Approve
            </Button>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-2">
        {/* Left — image with crop selection */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-800">Scanned Document</h2>
              <p className="text-xs text-slate-500">
                Drag a tight box around the text. High-accuracy OCR upscales, sharpens, and multi-pass reads the selection.
              </p>
            </div>
            <div className="flex items-center gap-1">
              <Button size="sm" variant="ghost" icon={ZoomOut} onClick={() => set_zoom_percent((value) => clamp_zoom(value - 10))} />
              <span className="text-xs text-slate-500">{zoom_percent}%</span>
              <Button size="sm" variant="ghost" icon={ZoomIn} onClick={() => set_zoom_percent((value) => clamp_zoom(value + 10))} />
            </div>
          </div>

          <div className="relative min-h-[420px] overflow-auto rounded-xl border border-slate-200 bg-slate-100 p-4">
            {has_scan_image ? (
              <ImageCropSelector
                image_url={document_data.pages[0].image_url}
                zoom_percent={zoom_percent}
                crop_box={crop_box}
                on_crop_change={set_crop_box}
                is_crop_enabled={is_crop_enabled && !is_region_ocr_running}
              />
            ) : (
              <div className="py-20 text-center text-sm text-slate-500">
                <p className="font-medium text-slate-700">
                  {is_manual_entry ? "Manual Entry Record" : "No scan image available."}
                </p>
                <p className="mt-1 text-xs">
                  {is_manual_entry
                    ? "No scanned image is attached. Edit the text or JSON fields on the right and click Save Corrections."
                    : "Scan a page and save the document to enable crop OCR."}
                </p>
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              icon={ScanText}
              is_disabled={!has_scan_image}
              is_loading={is_region_ocr_running}
              onClick={handle_ocr_selected_area}
            >
              OCR Selected Area
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                set_crop_box(null);
                set_cropped_preview_url("");
              }}
            >
              Clear Selection
            </Button>
            {region_status_text ? (
              <span className="text-xs text-blue-700">{region_status_text}</span>
            ) : null}
          </div>

          {cropped_preview_url ? (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Selected crop preview
              </p>
              <img
                src={cropped_preview_url}
                alt="Selected OCR crop"
                className="max-h-48 rounded border border-slate-200 bg-white"
              />
            </div>
          ) : null}
        </section>

        {/* Right — OCR text + JSON */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-800">OCR Result</h2>
            <p className="mt-1 text-xs text-slate-500">
              Optional: view as Description/Details table or key1/key2/key3 JSON.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={view_format === "json" ? "primary" : "secondary"}
                onClick={() => handle_view_format_change("json")}
              >
                JSON
              </Button>
              <Button
                size="sm"
                variant={view_format === "table" ? "primary" : "secondary"}
                icon={Table2}
                onClick={() => handle_view_format_change("table")}
              >
                Table
              </Button>
            </div>
            <div className="mt-3">
              <ConfidenceBar
                confidence_percent={region_confidence || document_data.ocr_confidence || 0}
              />
            </div>
          </div>

          <div className="mb-1 flex items-center justify-between gap-2">
            <label className="block text-xs font-medium text-slate-500">Extracted text</label>
            <Button size="sm" variant="ghost" icon={Copy} onClick={handle_copy_text}>
              Copy Text
            </Button>
          </div>
          <textarea
            className="mb-4 min-h-[160px] w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-3 font-mono text-sm leading-6 text-slate-800 outline-none focus:border-blue-500 focus:bg-white"
            value={ocr_text}
            onChange={(event) => {
              const next_text = event.target.value;
              set_ocr_text(next_text);
              // Keep table preview in sync while editing text
              set_table_rows(build_ocr_table_from_text(next_text).table_rows);
            }}
            placeholder="Select an area and click OCR Selected Area..."
          />

          {view_format === "table" ? (
            <>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-500">
                  Table output (Description | Details)
                </label>
                <Button size="sm" variant="ghost" icon={Copy} onClick={handle_copy_table}>
                  Copy Table
                </Button>
              </div>
              <div className="mb-2 max-h-[280px] overflow-auto rounded-xl border border-slate-200">
                <table className="min-w-full text-left text-sm">
                  <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Description</th>
                      <th className="px-3 py-2">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {table_rows.length ? (
                      table_rows.map((row_item, row_index) => (
                        <tr
                          key={`review_row_${row_index}`}
                          className="border-b border-slate-100 last:border-0"
                        >
                          <td className="px-3 py-2 font-medium text-slate-800">
                            {row_item.description}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{row_item.details}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td className="px-3 py-6 text-slate-500" colSpan={2}>
                          No table rows yet — run OCR or edit extracted text
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <>
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-slate-500">
                  JSON output (key1/key2/key3 — no region/loc)
                </label>
                <Button size="sm" variant="ghost" icon={Copy} onClick={handle_copy_json}>
                  Copy JSON
                </Button>
              </div>
              <textarea
                className="min-h-[260px] w-full rounded-xl border border-slate-300 bg-slate-900 px-4 py-3 font-mono text-sm leading-6 text-emerald-300 outline-none focus:border-blue-500"
                value={json_text}
                onChange={(event) => set_json_text(event.target.value)}
                spellCheck={false}
              />
            </>
          )}

          <div className="mt-6 flex flex-wrap gap-2">
            <Button variant="secondary" is_loading={is_saving} onClick={handle_save_corrections}>
              Save Corrections
            </Button>
            <Button
              variant="secondary"
              icon={Copy}
              onClick={view_format === "table" ? handle_copy_table : handle_copy_json}
            >
              {view_format === "table" ? "Copy Table" : "Copy JSON"}
            </Button>
            <Button
              variant="secondary"
              icon={Download}
              onClick={view_format === "table" ? handle_download_table : handle_download_json}
            >
              {view_format === "table" ? "Download Table" : "Download JSON"}
            </Button>
            <Button variant="danger" icon={X} is_loading={is_saving} onClick={() => handle_review("rejected")}>
              Reject
            </Button>
            <Button variant="success" icon={Check} is_loading={is_saving} onClick={() => handle_review("approved")}>
              Approve
            </Button>
          </div>
        </section>
      </div>
    </div>
  );
}
