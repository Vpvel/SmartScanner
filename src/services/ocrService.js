/**
 * SmartScanner OCR orchestrator — fast Tesseract.js by default.
 * Process: prepare a small OCR image, one recognize pass, build key1/key2/key3
 * JSON. Optional PP-OCRv6 (v2) only when VITE_OCR_ENGINE=v2.
 */
import { io } from "socket.io-client";
import { createWorker } from "tesseract.js";
import { api_client, should_use_mock_api } from "./api";
import {
  get_local_document,
  is_bridge_unreachable_error,
  list_local_documents,
  update_local_document,
} from "./localStorageService";
import {
  mock_get_document,
  mock_get_ocr_history,
  mock_update_document_ocr_result,
} from "./mock/mockAdapters";
import {
  build_ocr_json_from_text,
  build_ocr_table_from_text,
} from "../utils/dynamicFieldExtractor";
import { prepare_fast_ocr_image } from "../utils/imageHelpers";
import { logError, logInfo } from "../utils/common";
import { sync_to_firebase_non_blocking } from "./documentService";

// Socket URL for live OCR progress when a real backend is present
const socket_url = import.meta.env.VITE_SOCKET_URL || "http://localhost:4000";
// Default tesseract for speed; set VITE_OCR_ENGINE=v2 for PP-OCRv6
const preferred_ocr_engine = String(import.meta.env.VITE_OCR_ENGINE || "tesseract").toLowerCase();

// Reused Tesseract worker for fallback / v1 path
let tesseract_worker = null;
let tesseract_worker_loading = null;

/**
 * Emit progress to UI callbacks.
 */
const emit_progress = (on_progress, stage_name, progress_percent) => {
  if (typeof on_progress === "function") {
    on_progress({ stage_name, progress_percent });
  }
};

/**
 * Create or reuse a single English Tesseract worker (fallback).
 */
const get_tesseract_worker = async (on_progress) => {
  if (tesseract_worker) {
    return tesseract_worker;
  }
  if (tesseract_worker_loading) {
    return tesseract_worker_loading;
  }

  emit_progress(on_progress, "Load Tesseract OCR engine", 15);
  tesseract_worker_loading = (async () => {
    const worker = await createWorker("eng", 1);
    await worker.setParameters({
      preserve_interword_spaces: "1",
      user_defined_dpi: "200",
      tessedit_pageseg_mode: "6",
    });
    tesseract_worker = worker;
    tesseract_worker_loading = null;
    logInfo("Tesseract OCR worker ready");
    return worker;
  })();

  return tesseract_worker_loading;
};

/**
 * Prewarm fast Tesseract only (never heavy PP-OCRv6 on page load).
 */
export const prewarm_tesseract_worker = async () => {
  try {
    await get_tesseract_worker(() => {});
    logInfo("Tesseract OCR prewarmed");
  } catch (error_data) {
    logError("Tesseract prewarm failed", { error_message: error_data.message });
  }
};

/**
 * Average word-level confidence from a Tesseract recognize result.
 */
const average_word_confidence = (recognize_result) => {
  const word_list = recognize_result?.data?.words || [];
  const scored_words = word_list.filter(
    (word_item) => typeof word_item.confidence === "number" && String(word_item.text || "").trim()
  );
  if (scored_words.length === 0) {
    return Number(recognize_result?.data?.confidence || 0);
  }
  const sum_value = scored_words.reduce(
    (total_value, word_item) => total_value + word_item.confidence,
    0
  );
  return sum_value / scored_words.length;
};

/**
 * Fast Tesseract fallback pass.
 */
const run_tesseract_fast = async (source_image_url, on_progress, options = {}) => {
  const {
    progress_start = 20,
    progress_end = 90,
    max_width = 1600,
    psm_mode = 6,
  } = options;

  const worker = await get_tesseract_worker(on_progress);
  emit_progress(on_progress, "Prepare OCR image", progress_start);
  // Smaller image = much faster browser OCR
  const prepared_image = await prepare_fast_ocr_image(source_image_url, {
    max_width,
    jpeg_quality: 0.8,
  });

  emit_progress(on_progress, "Tesseract OCR pass", Math.round((progress_start + progress_end) / 2));
  await worker.setParameters({
    tessedit_pageseg_mode: String(psm_mode),
    preserve_interword_spaces: "1",
    user_defined_dpi: "200",
  });
  const recognize_result = await worker.recognize(prepared_image.image_url);
  const ocr_text = (recognize_result?.data?.text || "").trim();
  const confidence = average_word_confidence(recognize_result);
  emit_progress(on_progress, "Tesseract OCR done", progress_end);

  return {
    ocr_text,
    confidence: Number(confidence.toFixed(1)),
    engine: "tesseract.js",
    engine_version: "fast",
    recognition_version: "v1",
  };
};

/**
 * Run preferred recognition engine (Tesseract fast by default).
 */
const run_text_recognition = async (source_image_url, on_progress, options = {}) => {
  // Optional heavy path only when explicitly enabled
  if (preferred_ocr_engine === "v2") {
    try {
      emit_progress(on_progress, "Text Recognition v2 (PP-OCRv6)", 18);
      const { run_paddle_ocr_v2 } = await import("./ocrEngines/paddleOcrV2");
      return await run_paddle_ocr_v2(source_image_url, on_progress, options);
    } catch (error_data) {
      logError("Text Recognition v2 failed — falling back to Tesseract", {
        error_message: error_data.message,
      });
      emit_progress(on_progress, "Fallback to Tesseract", 35);
    }
  }

  return run_tesseract_fast(source_image_url, on_progress, options);
};

/**
 * Attach key1/key2/key3 JSON + metadata onto a document after recognition.
 */
const finalize_document_ocr = (document_data, recognition_result) => {
  const json_build = build_ocr_json_from_text(recognition_result.ocr_text, {
    fallback_title: document_data.document_title,
  });
  // Also build Description | Details table rows (optional UI format)
  const table_build = build_ocr_table_from_text(recognition_result.ocr_text);

  if (Object.keys(json_build.json_data).length === 0) {
    logError("OCR JSON empty after build — check OCR text quality", {
      document_id: document_data.document_id,
      preview_text: String(recognition_result.ocr_text || "").slice(0, 200),
      engine: recognition_result.engine,
    });
  }

  const resolved_title =
    json_build.detected_title || document_data.document_title || "Scanned Document";
  const engine_label =
    recognition_result.recognition_version === "unlimited_ocr"
      ? "Unlimited-OCR (baidu/Unlimited-OCR)"
      : recognition_result.recognition_version === "smoldocling"
        ? "SmolDocling-256M-preview"
        : recognition_result.recognition_version === "v2"
          ? `Text Recognition v2 (${recognition_result.engine_version || "PP-OCRv6"})`
          : `Tesseract ${recognition_result.engine_version || "fast"}`;

  return {
    ...document_data,
    document_title:
      !document_data.document_title || document_data.document_title === "Untitled Scan"
        ? resolved_title
        : document_data.document_title,
    // Preserve the chosen D-drive folder/category instead of overwriting with "dynamic"
    category_key: document_data.category_key || "material_inwards",
    category_name: document_data.category_name || "Material Inwards",
    detected_title: json_build.detected_title || "",
    processing_status: "pending_validation",
    ocr_confidence: recognition_result.confidence,
    extracted_text: recognition_result.ocr_text || "No text detected.",
    extracted_fields: json_build.json_data,
    field_confidence: json_build.field_confidence,
    field_labels: json_build.field_labels,
    ocr_json: json_build.json_data,
    ocr_table: table_build.table_rows,
    ocr_table_json: table_build.table_json,
    missing_fields: [],
    ocr_engine: recognition_result.engine,
    ocr_engine_version: recognition_result.engine_version || "",
    recognition_version: recognition_result.recognition_version || "v2",
    audit_history: [
      ...(document_data.audit_history || []),
      {
        event_time: new Date().toLocaleString(),
        event_text: `${engine_label} completed (${recognition_result.confidence}% · ${Object.keys(json_build.json_data).length} keys · ${table_build.table_rows.length} table rows)`,
      },
    ],
  };
};

/**
 * Full-document OCR via selected engine (tesseract | smoldocling | unlimited_ocr | v2).
 */
const run_ocr_on_document = async (document_data, on_progress, engine_name = "tesseract") => {
  emit_progress(on_progress, "Receive image", 6);

  const page_urls = (document_data.pages || [])
    .map((page_item) => page_item?.image_url)
    .filter(Boolean);
  const first_page_url = page_urls[0];
  if (!first_page_url) {
    throw new Error("No scanned page image found for OCR");
  }

  let recognition_result;
  if (engine_name === "unlimited_ocr") {
    emit_progress(on_progress, "Unlimited-OCR (baidu/Unlimited-OCR)", 12);
    const { run_unlimited_ocr } = await import("./ocrEngines/unlimitedOcr");
    // Pass all pages in one shot to leverage Unlimited-OCR long-horizon parsing
    recognition_result = await run_unlimited_ocr(page_urls, on_progress, {
      progress_start: 16,
      progress_end: 90,
      max_width: 1600,
    });
  } else if (engine_name === "smoldocling") {
    emit_progress(on_progress, "SmolDocling-256M-preview", 15);
    const { run_smol_docling_ocr } = await import("./ocrEngines/smolDoclingOcr");
    recognition_result = await run_smol_docling_ocr(first_page_url, on_progress, {
      progress_start: 20,
      progress_end: 90,
      max_width: 1280,
    });
  } else {
    recognition_result = await run_text_recognition(first_page_url, on_progress, {
      progress_start: 20,
      progress_end: 90,
      max_width: 1200,
    });
  }

  emit_progress(on_progress, "Build JSON key1 key2 key3", 94);
  const finalized_document = finalize_document_ocr(document_data, recognition_result);
  if (recognition_result.doctags_text) {
    finalized_document.doctags_text = recognition_result.doctags_text;
  }
  if (recognition_result.markdown_text) {
    finalized_document.markdown_text = recognition_result.markdown_text;
  }
  emit_progress(on_progress, "Text Recognition complete", 100);
  return finalized_document;
};

/**
 * Crop-region OCR → text + key1/key2/key3 JSON.
 */
export const process_cropped_region_ocr = async (cropped_image_url, on_progress) => {
  if (!cropped_image_url) {
    throw new Error("No cropped image provided for OCR");
  }

  emit_progress(on_progress, "Receive crop for OCR", 8);
  const recognition_result = await run_text_recognition(cropped_image_url, on_progress, {
    progress_start: 16,
    progress_end: 90,
    max_width: 1200,
  });

  emit_progress(on_progress, "Build JSON key1 key2 key3", 94);
  const json_build = build_ocr_json_from_text(recognition_result.ocr_text);
  const table_build = build_ocr_table_from_text(recognition_result.ocr_text);
  emit_progress(on_progress, "Text Recognition done", 100);

  logInfo("Cropped OCR completed", {
    engine: recognition_result.engine,
    recognition_version: recognition_result.recognition_version,
    field_count: Object.keys(json_build.json_data).length,
    table_row_count: table_build.table_rows.length,
    confidence: recognition_result.confidence,
  });

  return {
    ocr_text: recognition_result.ocr_text,
    json_data: json_build.json_data,
    table_rows: table_build.table_rows,
    table_json: table_build.table_json,
    confidence: recognition_result.confidence,
    recognition_version: recognition_result.recognition_version,
    engine: recognition_result.engine,
  };
};

/**
 * Run OCR directly on captured image URL(s) using any available engine
 * ("tesseract" | "v2" | "smoldocling" | "unlimited_ocr") without requiring pre-save.
 */
export const run_ocr_on_image_url = async (
  image_url_or_list,
  on_progress,
  options = {}
) => {
  const engine_name = String(options.engine_name || "tesseract").toLowerCase();
  const page_urls = (Array.isArray(image_url_or_list) ? image_url_or_list : [image_url_or_list]).filter(
    Boolean
  );
  const first_page_url = page_urls[0];
  if (!first_page_url) {
    throw new Error("No captured image provided for OCR");
  }

  emit_progress(on_progress, "Receive image", 8);
  let recognition_result;

  if (engine_name === "unlimited_ocr") {
    emit_progress(on_progress, "Unlimited-OCR (baidu/Unlimited-OCR)", 14);
    const { run_unlimited_ocr } = await import("./ocrEngines/unlimitedOcr");
    recognition_result = await run_unlimited_ocr(page_urls, on_progress, {
      progress_start: 18,
      progress_end: 90,
      max_width: 1600,
    });
  } else if (engine_name === "smoldocling") {
    emit_progress(on_progress, "SmolDocling-256M-preview", 15);
    const { run_smol_docling_ocr } = await import("./ocrEngines/smolDoclingOcr");
    recognition_result = await run_smol_docling_ocr(first_page_url, on_progress, {
      progress_start: 20,
      progress_end: 90,
      max_width: 1280,
    });
  } else if (engine_name === "v2") {
    emit_progress(on_progress, "Text Recognition v2 (PP-OCRv6)", 18);
    const { run_paddle_ocr_v2 } = await import("./ocrEngines/paddleOcrV2");
    recognition_result = await run_paddle_ocr_v2(first_page_url, on_progress, {
      progress_start: 22,
      progress_end: 90,
      max_width: 1400,
    });
  } else {
    recognition_result = await run_tesseract_fast(first_page_url, on_progress, {
      progress_start: 20,
      progress_end: 90,
      max_width: 1400,
    });
  }

  emit_progress(on_progress, "Build JSON & extract fields", 94);
  const json_build = build_ocr_json_from_text(recognition_result.ocr_text, {
    fallback_title: options.fallback_title || "",
  });
  const table_build = build_ocr_table_from_text(recognition_result.ocr_text);
  emit_progress(on_progress, "Text Recognition complete", 100);

  return {
    ocr_text: recognition_result.ocr_text || "",
    confidence: recognition_result.confidence || 0,
    engine: recognition_result.engine || engine_name,
    engine_version: recognition_result.engine_version || "",
    recognition_version: recognition_result.recognition_version || engine_name,
    json_data: json_build.json_data,
    field_confidence: json_build.field_confidence,
    field_labels: json_build.field_labels,
    table_rows: table_build.table_rows,
    table_json: table_build.table_json,
    detected_title: json_build.detected_title || "",
    doctags_text: recognition_result.doctags_text || "",
    markdown_text: recognition_result.markdown_text || "",
  };
};

/**
 * Start OCR for a saved document.
 * @param {string} document_id
 * @param {function} [on_progress]
 * @param {{engine_name?: "tesseract"|"smoldocling"|"v2"}} [options]
 */
export const process_document_ocr = async (document_id, on_progress, options = {}) => {
  const engine_name = String(options.engine_name || "tesseract").toLowerCase();
  let source_document;
  let storage_mode = "local";

  try {
    source_document = await get_local_document(document_id);
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      throw error_data;
    }
    if (should_use_mock_api()) {
      storage_mode = "mock";
      source_document = await mock_get_document(document_id);
    } else {
      storage_mode = "api";
      const response_data = await api_client.get(`/documents/${document_id}`);
      source_document = response_data.data;
    }
  }

  try {
    const ocr_result = await run_ocr_on_document(source_document, on_progress, engine_name);
    let updated_record;
    if (storage_mode === "local") {
      updated_record = await update_local_document(document_id, ocr_result);
    } else if (storage_mode === "mock") {
      updated_record = await mock_update_document_ocr_result(document_id, ocr_result);
    } else {
      const response_data = await api_client.post(`/ocr/process`, {
        document_id,
        ocr_result,
      });
      updated_record = response_data.data;
    }
    sync_to_firebase_non_blocking(updated_record, []);
    return updated_record;
  } catch (error_data) {
    logError("OCR processing failed", {
      error_message: error_data.message,
      document_id,
      engine_name,
    });
    throw error_data;
  }
};

export const get_ocr_result = async (document_id) => {
  try {
    return await get_local_document(document_id);
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      throw error_data;
    }
    if (should_use_mock_api()) {
      return mock_get_document(document_id);
    }
    const response_data = await api_client.get(`/ocr/results/${document_id}`);
    return response_data.data;
  }
};

export const get_ocr_history = async () => {
  try {
    const result = await list_local_documents({});
    return (result.documents || [])
      .filter((item) => item.ocr_engine || item.ocr_confidence > 0 || item.entry_source === "manual")
      .slice(0, 20)
      .map((item) => ({
        history_id: `ocr_${item.document_id}`,
        reference_number: item.reference_number,
        stage_name:
          item.entry_source === "manual" && item.ocr_engine
            ? `Manual Entry · ${item.ocr_engine}`
            : item.entry_source === "manual"
              ? "Manual Entry"
              : item.ocr_engine || "OCR Completed",
        confidence_percent: item.ocr_confidence || 0,
        processed_at: new Date(item.updated_at || item.scan_date).toLocaleString(),
      }));
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      throw error_data;
    }
    if (should_use_mock_api()) {
      return mock_get_ocr_history();
    }
    const response_data = await api_client.get("/ocr/history");
    return response_data.data;
  }
};

export const subscribe_ocr_progress = (document_id, on_progress) => {
  if (should_use_mock_api()) {
    logInfo("Socket.IO mock mode — OCR progress via callback");
    return () => {};
  }

  const socket_client = io(socket_url, { transports: ["websocket"] });
  socket_client.emit("ocr:subscribe", { document_id });
  socket_client.on("ocr:progress", (progress_payload) => {
    if (typeof on_progress === "function") {
      on_progress(progress_payload);
    }
  });
  socket_client.on("connect_error", (error_data) => {
    logError("Socket.IO connection failed", { error_message: error_data.message });
  });

  return () => {
    socket_client.emit("ocr:unsubscribe", { document_id });
    socket_client.disconnect();
  };
};
