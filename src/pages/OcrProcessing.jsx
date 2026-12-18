/**
 * OCR Processing — Tesseract (fast) + SmolDocling-256M-preview buttons.
 * Process: select a document, run chosen OCR engine, show text + optional
 * Description/Details table or key1/key2/key3 JSON, then open OCR review.
 */
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle2, Circle, Copy, FileSearch, Server, Sparkles, Table2 } from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import ConfidenceBar from "../components/common/ConfidenceBar";
import LoadingSpinner from "../components/common/LoadingSpinner";
import { search_documents } from "../services/documentService";
import {
  get_ocr_history,
  prewarm_tesseract_worker,
  process_document_ocr,
} from "../services/ocrService";
import { get_unlimited_ocr_status } from "../services/ocrEngines/unlimitedOcr";
import { useAppContext } from "../context/AppContext";
import {
  copy_text_to_clipboard,
  get_ocr_view_format,
  logError,
  set_ocr_view_format,
} from "../utils/common";
import {
  build_ocr_table_from_text,
  format_ocr_table_copy_text,
} from "../utils/dynamicFieldExtractor";

const tesseract_stages = [
  "Receive image",
  "Load Tesseract OCR engine",
  "Prepare OCR image",
  "Tesseract OCR pass",
  "Build JSON key1 key2 key3",
  "Text Recognition complete",
];

const smol_docling_stages = [
  "Receive image",
  "Load SmolDocling-256M engine",
  "Download SmolDocling-256M-preview (~265MB first run)",
  "SmolDocling convert page to DocTags",
  "Build JSON key1 key2 key3",
  "Text Recognition complete",
];

const unlimited_ocr_stages = [
  "Receive image",
  "Check Unlimited-OCR server",
  "Prepare pages for Unlimited-OCR",
  "Unlimited-OCR multi-page pass",
  "Build JSON key1 key2 key3",
  "Text Recognition complete",
];

const ALLOWED_ENGINES = new Set(["tesseract", "smoldocling", "unlimited_ocr"]);

export default function OcrProcessing() {
  const navigate_to = useNavigate();
  const [search_params] = useSearchParams();
  const { show_toast, is_gate_security } = useAppContext();
  const requested_doc_id = search_params.get("doc_id") || "";
  const requested_engine_raw = String(search_params.get("engine") || "").toLowerCase();
  const requested_engine = ALLOWED_ENGINES.has(requested_engine_raw)
    ? requested_engine_raw
    : "tesseract";
  const [is_loading, set_is_loading] = useState(true);
  const [document_list, set_document_list] = useState([]);
  const [selected_document_id, set_selected_document_id] = useState("");
  const [active_stage, set_active_stage] = useState("");
  const [progress_percent, set_progress_percent] = useState(0);
  const [completed_stages, set_completed_stages] = useState([]);
  const [is_processing, set_is_processing] = useState(false);
  const [active_engine_name, set_active_engine_name] = useState(requested_engine);
  const [result_document, set_result_document] = useState(null);
  const [error_message, set_error_message] = useState("");
  const [history_list, set_history_list] = useState([]);
  const [unlimited_status, set_unlimited_status] = useState(null);
  // Optional result view: json (default) or Description/Details table
  const [view_format, set_view_format] = useState(get_ocr_view_format);

  const selected_doc_meta =
    document_list.find((document_item) => document_item.document_id === selected_document_id) ||
    null;

  const stage_list =
    active_engine_name === "unlimited_ocr"
      ? unlimited_ocr_stages
      : active_engine_name === "smoldocling"
        ? smol_docling_stages
        : tesseract_stages;

  /**
   * Resolve table rows from result document (saved or rebuilt).
   */
  const get_result_table_rows = () => {
    if (Array.isArray(result_document?.ocr_table) && result_document.ocr_table.length) {
      return result_document.ocr_table;
    }
    return build_ocr_table_from_text(result_document?.extracted_text || "").table_rows;
  };

  /**
   * Switch result format and remember preference for OCR Review / New Scan.
   */
  const handle_view_format_change = (next_format) => {
    const saved_format = set_ocr_view_format(next_format);
    set_view_format(saved_format);
  };

  // Load candidate documents and OCR history; prewarm fast Tesseract only
  useEffect(() => {
    const load_page = async () => {
      try {
        const [documents_response, history_response, uocr_status] = await Promise.all([
          search_documents({}),
          get_ocr_history(),
          get_unlimited_ocr_status().catch(() => null),
        ]);
        const loaded_docs = documents_response.documents || [];
        set_document_list(loaded_docs);
        const matched_requested = requested_doc_id
          ? loaded_docs.find((item) => item.document_id === requested_doc_id)
          : null;
        set_selected_document_id(
          matched_requested?.document_id || loaded_docs[0]?.document_id || ""
        );
        if (ALLOWED_ENGINES.has(requested_engine_raw)) {
          set_active_engine_name(requested_engine_raw);
        }
        set_history_list(history_response);
        set_unlimited_status(uocr_status);
        prewarm_tesseract_worker();
      } catch (error_data) {
        logError("Failed to load OCR processing page", { error_message: error_data.message });
      } finally {
        set_is_loading(false);
      }
    };
    load_page();
  }, [requested_doc_id, requested_engine_raw]);

  /**
   * Build pretty JSON string for preview / copy actions.
   */
  const get_result_json_text = () =>
    JSON.stringify(
      result_document?.ocr_json || result_document?.extracted_fields || {},
      null,
      2
    );

  /**
   * Copy OCR JSON (key1/key2/key3) to clipboard.
   */
  const handle_copy_json = async () => {
    const json_payload_text = get_result_json_text();
    const copy_ok = await copy_text_to_clipboard(json_payload_text);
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
    const table_copy_text = format_ocr_table_copy_text(get_result_table_rows());
    const copy_ok = await copy_text_to_clipboard(table_copy_text);
    if (copy_ok) {
      show_toast("Table copied to clipboard", "success");
    } else {
      show_toast("Unable to copy table", "error");
    }
  };

  /**
   * Copy extracted plain text to clipboard.
   */
  const handle_copy_text = async () => {
    const copy_ok = await copy_text_to_clipboard(result_document?.extracted_text || "");
    if (copy_ok) {
      show_toast("OCR text copied", "success");
    } else {
      show_toast("Unable to copy text", "error");
    }
  };

  /**
   * Execute OCR with the selected engine and live stage updates.
   */
  const handle_start_ocr = async (engine_name = "tesseract") => {
    if (!selected_document_id) {
      show_toast("Select a document first", "error");
      return;
    }
    set_active_engine_name(engine_name);
    set_is_processing(true);
    set_error_message("");
    set_result_document(null);
    set_completed_stages([]);
    set_progress_percent(0);
    try {
      const processed_document = await process_document_ocr(
        selected_document_id,
        (stage_item) => {
          set_active_stage(stage_item.stage_name);
          set_progress_percent(stage_item.progress_percent);
          set_completed_stages((previous_list) =>
            previous_list.includes(stage_item.stage_name)
              ? previous_list
              : [...previous_list, stage_item.stage_name]
          );
        },
        { engine_name }
      );
      set_result_document(processed_document);
      set_document_list((previous_list) =>
        previous_list.map((item) =>
          item.document_id === processed_document.document_id ? processed_document : item
        )
      );
      const history_response = await get_ocr_history();
      set_history_list(history_response);
      show_toast(
        engine_name === "unlimited_ocr"
          ? "Unlimited-OCR completed"
          : engine_name === "smoldocling"
            ? "SmolDocling OCR completed"
            : "OCR processing completed",
        "success"
      );
    } catch (error_data) {
      set_error_message(error_data.message || "OCR processing failed");
      show_toast(error_data.message || "OCR processing failed", "error");
    } finally {
      set_is_processing(false);
    }
  };

  if (is_loading) {
    return <LoadingSpinner message_text="Loading OCR queue..." />;
  }

  return (
    <div>
      <PageHeader
        title_text="OCR Processing"
        subtitle_text="Tesseract (fast), SmolDocling (browser), or baidu/Unlimited-OCR (multi-page server)"
        actions_slot={
          <>
            <Button
              variant="secondary"
              icon={FileSearch}
              is_loading={is_processing && active_engine_name === "tesseract"}
              is_disabled={is_processing}
              onClick={() => handle_start_ocr("tesseract")}
            >
              Start OCR
            </Button>
            <Button
              variant="secondary"
              icon={Sparkles}
              is_loading={is_processing && active_engine_name === "smoldocling"}
              is_disabled={is_processing}
              onClick={() => handle_start_ocr("smoldocling")}
            >
              SmolDocling OCR
            </Button>
            <Button
              icon={Server}
              is_loading={is_processing && active_engine_name === "unlimited_ocr"}
              is_disabled={is_processing}
              onClick={() => handle_start_ocr("unlimited_ocr")}
            >
              Unlimited-OCR
            </Button>
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Select Document</h2>
          <select
            className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={selected_document_id}
            onChange={(event) => set_selected_document_id(event.target.value)}
          >
            {document_list.map((document_item) => (
              <option key={document_item.document_id} value={document_item.document_id}>
                {document_item.reference_number} — {document_item.document_title}
              </option>
            ))}
          </select>

          <div className="mb-4 space-y-2 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <p>
              <strong>Start OCR</strong> = fast Tesseract.{" "}
              <strong>SmolDocling OCR</strong> = browser VLM (~265MB).{" "}
              <strong>Unlimited-OCR</strong> = multi-page <code>baidu/Unlimited-OCR</code> GPU server.
            </p>
            <p className="flex flex-wrap items-center gap-1.5 font-medium">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  unlimited_status?.online ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              {unlimited_status?.online ? (
                <span>Unlimited-OCR online ({unlimited_status.endpoint_url})</span>
              ) : (
                <span>
                  Unlimited-OCR server offline
                  {!is_gate_security ? (
                    <>
                      {" "}
                      —{" "}
                      <Link to="/settings" className="underline hover:text-slate-900">
                        configure URL in Settings
                      </Link>
                    </>
                  ) : null}
                </span>
              )}
            </p>
            {selected_doc_meta && (selected_doc_meta.page_count || 0) === 0 ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-amber-800">
                No page image attached to <strong>{selected_doc_meta.reference_number}</strong>.{" "}
                <Link
                  to={
                    selected_doc_meta.entry_source === "manual" &&
                    selected_doc_meta.workflow_type &&
                    selected_doc_meta.workflow_type !== "manual_entries"
                      ? `/manual-entry?tab=${selected_doc_meta.workflow_type}`
                      : `/new-scan?doc_id=${selected_doc_meta.document_id}&category=${selected_doc_meta.category_key || ""}&ref=${encodeURIComponent(selected_doc_meta.reference_number || "")}`
                  }
                  className="font-semibold underline"
                >
                  Attach / scan image
                </Link>
              </p>
            ) : selected_doc_meta ? (
              <p className="text-[11px] text-slate-500">
                Selected: <strong>{selected_doc_meta.reference_number}</strong> ·{" "}
                {selected_doc_meta.page_count || 0} page(s)
                {selected_doc_meta.entry_source === "manual" ? " · Manual Entry" : ""}
              </p>
            ) : null}
          </div>

          <div className="mb-4 rounded-xl border border-slate-200 bg-white p-3">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              Result format (optional)
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={view_format === "json" ? "primary" : "secondary"}
                onClick={() => handle_view_format_change("json")}
              >
                JSON (key1…)
              </Button>
              <Button
                size="sm"
                variant={view_format === "table" ? "primary" : "secondary"}
                icon={Table2}
                onClick={() => handle_view_format_change("table")}
              >
                Table (Description / Details)
              </Button>
            </div>
          </div>

          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Processing Stages
          </h3>
          <div className="space-y-2">
            {stage_list.map((stage_name, stage_index) => {
              const stage_threshold_list = [6, 18, 30, 70, 94, 100];
              const is_done =
                progress_percent >= stage_threshold_list[stage_index] ||
                completed_stages.some(
                  (completed_name) =>
                    completed_name === stage_name || completed_name.startsWith(stage_name)
                );
              const is_active =
                active_stage === stage_name ||
                (active_stage && active_stage.startsWith(stage_name)) ||
                (progress_percent > (stage_threshold_list[stage_index - 1] || 0) &&
                  progress_percent < stage_threshold_list[stage_index] &&
                  !is_done);
              return (
                <div
                  key={stage_name}
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm ${
                    is_active
                      ? "bg-blue-50 text-blue-700"
                      : is_done
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-slate-50 text-slate-600"
                  }`}
                >
                  {is_done ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                  <span>{stage_name}</span>
                </div>
              );
            })}
          </div>

          {active_stage ? (
            <p className="mt-3 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700">
              {active_stage}
            </p>
          ) : null}

          <div className="mt-5">
            <div className="mb-1 flex justify-between text-xs text-slate-500">
              <span>OCR Progress</span>
              <span>{progress_percent}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-blue-600 transition-all"
                style={{ width: `${progress_percent}%` }}
              />
            </div>
          </div>

          {error_message ? (
            <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error_message}
            </p>
          ) : null}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Extraction Preview</h2>
          {result_document ? (
            <div className="space-y-4">
              <p className="text-xs text-slate-500">
                Engine: {result_document.ocr_engine || result_document.recognition_version || "ocr"}
              </p>
              <ConfidenceBar confidence_percent={result_document.ocr_confidence} />
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Extracted Text
                  </p>
                  <Button size="sm" variant="ghost" icon={Copy} onClick={handle_copy_text}>
                    Copy Text
                  </Button>
                </div>
                <pre className="max-h-[220px] overflow-auto whitespace-pre-wrap text-sm leading-6 text-slate-700">
                  {result_document.extracted_text || "No text extracted"}
                </pre>
              </div>
              {view_format === "table" ? (
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Table — Description | Details
                    </p>
                    <Button size="sm" variant="secondary" icon={Copy} onClick={handle_copy_table}>
                      Copy Table
                    </Button>
                  </div>
                  <div className="max-h-[320px] overflow-auto">
                    <table className="min-w-full text-left text-sm">
                      <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2">Description</th>
                          <th className="px-3 py-2">Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {get_result_table_rows().length ? (
                          get_result_table_rows().map((row_item, row_index) => (
                            <tr
                              key={`ocr_row_${row_index}`}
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
                              No table rows extracted
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-900 p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                      JSON (key1, key2, key3…) — no region/loc tokens
                    </p>
                    <Button size="sm" variant="secondary" icon={Copy} onClick={handle_copy_json}>
                      Copy JSON
                    </Button>
                  </div>
                  <pre className="max-h-[260px] overflow-auto whitespace-pre-wrap font-mono text-sm leading-6 text-emerald-300">
                    {get_result_json_text()}
                  </pre>
                </div>
              )}
              {result_document.markdown_text ? (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-indigo-700">
                    Unlimited-OCR Markdown Output
                  </p>
                  <pre className="max-h-[220px] overflow-auto whitespace-pre-wrap font-mono text-xs leading-5 text-slate-800">
                    {result_document.markdown_text}
                  </pre>
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {view_format === "table" ? (
                  <Button variant="secondary" icon={Copy} onClick={handle_copy_table}>
                    Copy Table
                  </Button>
                ) : (
                  <Button variant="secondary" icon={Copy} onClick={handle_copy_json}>
                    Copy JSON
                  </Button>
                )}
                <Button onClick={() => navigate_to(`/ocr-review/${result_document.document_id}`)}>
                  Open OCR Review
                </Button>
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-16 text-center text-sm text-slate-500">
              Choose <strong>Start OCR</strong> (fast), <strong>SmolDocling OCR</strong> (browser
              DocTags → key1/key2/key3), or <strong>Unlimited-OCR</strong> (multi-page{" "}
              <code>baidu/Unlimited-OCR</code> Markdown → JSON/table).
            </p>
          )}
        </section>
      </div>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-sm font-semibold text-slate-800">Processing History</h2>
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-2 py-2">Reference</th>
                <th className="px-2 py-2">Stage</th>
                <th className="px-2 py-2">Confidence</th>
                <th className="px-2 py-2">Processed At</th>
              </tr>
            </thead>
            <tbody>
              {history_list.map((history_item) => (
                <tr key={history_item.history_id} className="border-b border-slate-100 last:border-0">
                  <td className="px-2 py-3 font-medium text-slate-800">
                    {history_item.reference_number}
                  </td>
                  <td className="px-2 py-3 text-slate-600">{history_item.stage_name}</td>
                  <td className="px-2 py-3 text-slate-600">
                    {history_item.confidence_percent}%
                  </td>
                  <td className="px-2 py-3 text-slate-600">{history_item.processed_at}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
