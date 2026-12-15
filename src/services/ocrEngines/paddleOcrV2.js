/**
 * Text Recognition v2 — PaddleOCR.js PP-OCRv6 browser engine.
 * Process: lazy-load @paddleocr/paddleocr-js, create/reuse one English
 * PP-OCRv6 session (ONNX Runtime Web / WebGPU), predict on image blobs,
 * sort boxes into reading order, return plain text + confidence.
 */
import { logError, logInfo } from "../../utils/common";
import { prepare_fast_ocr_image } from "../../utils/imageHelpers";

// Shared PP-OCRv6 engine instance for the browser session
let paddle_v2_engine = null;
// In-flight create promise shared by concurrent callers
let paddle_v2_loading = null;

/**
 * Convert an image URL into a Blob for PaddleOCR.predict.
 */
const image_url_to_blob = async (image_url) => {
  const response_data = await fetch(image_url);
  if (!response_data.ok) {
    throw new Error("Failed to load image bytes for Text Recognition v2");
  }
  return response_data.blob();
};

/**
 * Sort detected lines top-to-bottom, then left-to-right.
 */
const sort_ocr_items = (item_list = []) =>
  [...item_list].sort((left_item, right_item) => {
    const left_y = Math.min(
      ...(left_item.poly || []).map((point) => point[1] ?? point.y ?? 0)
    );
    const right_y = Math.min(
      ...(right_item.poly || []).map((point) => point[1] ?? point.y ?? 0)
    );
    if (Math.abs(left_y - right_y) > 12) {
      return left_y - right_y;
    }
    const left_x = Math.min(
      ...(left_item.poly || []).map((point) => point[0] ?? point.x ?? 0)
    );
    const right_x = Math.min(
      ...(right_item.poly || []).map((point) => point[0] ?? point.x ?? 0)
    );
    return left_x - right_x;
  });

/**
 * Average recognition score as 0–100 confidence.
 */
const average_item_confidence = (item_list = []) => {
  if (!item_list.length) {
    return 0;
  }
  const sum_value = item_list.reduce(
    (total_value, item_data) => total_value + Number(item_data.score || 0),
    0
  );
  return Number(((sum_value / item_list.length) * 100).toFixed(1));
};

/**
 * Create or reuse the PP-OCRv6 English engine.
 */
export const get_paddle_ocr_v2_engine = async (on_progress) => {
  if (paddle_v2_engine) {
    return paddle_v2_engine;
  }
  if (paddle_v2_loading) {
    return paddle_v2_loading;
  }

  if (typeof on_progress === "function") {
    on_progress({ stage_name: "Load Text Recognition v2 engine", progress_percent: 12 });
  }

  paddle_v2_loading = (async () => {
    // Dynamic import keeps the main bundle light until OCR runs
    const { PaddleOCR } = await import("@paddleocr/paddleocr-js");
    if (typeof on_progress === "function") {
      on_progress({ stage_name: "Download PP-OCRv6 models", progress_percent: 22 });
    }
    // Latest PaddleOCR browser pipeline: PP-OCRv6 + English
    const ocr_engine = await PaddleOCR.create({
      lang: "en",
      ocrVersion: "PP-OCRv6",
      ortOptions: {
        backend: "auto",
        wasmPaths: "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/",
      },
    });
    paddle_v2_engine = ocr_engine;
    paddle_v2_loading = null;
    logInfo("Text Recognition v2 ready", { engine: "paddleocr-js", version: "PP-OCRv6" });
    return ocr_engine;
  })();

  return paddle_v2_loading;
};

/**
 * Prewarm PP-OCRv6 so the first Process OCR call is faster.
 */
export const prewarm_paddle_ocr_v2 = async () => {
  try {
    await get_paddle_ocr_v2_engine(() => {});
    logInfo("Text Recognition v2 prewarmed");
  } catch (error_data) {
    logError("Text Recognition v2 prewarm failed", { error_message: error_data.message });
  }
};

/**
 * Run Text Recognition v2 on one image URL.
 */
export const run_paddle_ocr_v2 = async (source_image_url, on_progress, options = {}) => {
  const {
    progress_start = 20,
    progress_end = 90,
    max_width = 1600,
  } = options;

  const ocr_engine = await get_paddle_ocr_v2_engine(on_progress);

  if (typeof on_progress === "function") {
    on_progress({ stage_name: "Prepare image for v2", progress_percent: progress_start });
  }
  // Cap resolution so browser ONNX stays responsive on full-page scans
  const prepared_image = await prepare_fast_ocr_image(source_image_url, {
    max_width,
    jpeg_quality: 0.9,
  });
  const image_blob = await image_url_to_blob(prepared_image.image_url);

  if (typeof on_progress === "function") {
    on_progress({
      stage_name: "PP-OCRv6 detect + recognize",
      progress_percent: Math.round((progress_start + progress_end) / 2),
    });
  }

  const result_list = await ocr_engine.predict(image_blob, {
    text_rec_score_thresh: 0.3,
  });
  const ocr_result = result_list?.[0];
  if (!ocr_result) {
    throw new Error("Text Recognition v2 returned no result");
  }

  const sorted_items = sort_ocr_items(ocr_result.items || []);
  const ocr_text = sorted_items
    .map((item_data) => String(item_data.text || "").trim())
    .filter((line_text) => line_text.length > 0)
    .join("\n");
  const confidence = average_item_confidence(sorted_items);

  if (typeof on_progress === "function") {
    on_progress({ stage_name: "Text Recognition v2 complete", progress_percent: progress_end });
  }

  logInfo("Text Recognition v2 completed", {
    line_count: sorted_items.length,
    confidence,
    text_length: ocr_text.length,
    det_ms: ocr_result.metrics?.detMs,
    rec_ms: ocr_result.metrics?.recMs,
  });

  return {
    ocr_text,
    confidence,
    line_count: sorted_items.length,
    engine: "paddleocr-js",
    engine_version: "PP-OCRv6",
    recognition_version: "v2",
    metrics: ocr_result.metrics || {},
  };
};
