/**
 * Unlimited-OCR engine adapter (https://github.com/baidu/Unlimited-OCR).
 * Process: send one or all scanned pages in one shot through scanner-bridge
 * (:3920 /ocr/unlimited) to a running vLLM / SGLang / FastAPI Unlimited-OCR
 * GPU server, then normalize Markdown output into readable lines for JSON/table
 * extraction while retaining the original markdown_text.
 */
import axios from "axios";
import { watch_session } from "../authService";
import { logError, logInfo } from "../../utils/common";
import { prepare_fast_ocr_image } from "../../utils/imageHelpers";

const scanner_bridge_url = import.meta.env.VITE_SCANNER_BRIDGE_URL || "http://localhost:3920";

const bridge_client = watch_session(axios.create({
  baseURL: scanner_bridge_url,
  timeout: 185000,
  maxContentLength: Infinity,
  maxBodyLength: Infinity,
  headers: {
    "Content-Type": "application/json",
  },
}));

const emit_progress = (on_progress, stage_name, progress_percent) => {
  if (typeof on_progress === "function") {
    on_progress({ stage_name, progress_percent });
  }
};

/**
 * Convert Unlimited-OCR Markdown output into clean lines for key/value extraction.
 */
export const parse_unlimited_markdown_to_text = (markdown_text = "") => {
  const cleaned_lines = [];
  const raw_lines = String(markdown_text || "")
    .replace(/```[a-zA-Z]*\n?/g, "")
    .replace(/```/g, "")
    .replace(/\r/g, "\n")
    .split("\n");

  for (const raw_line of raw_lines) {
    const trimmed = raw_line.trim();
    if (!trimmed) continue;
    // Skip markdown horizontal rules & table separator lines (|---|---|)
    if (/^[-*_]{3,}$/.test(trimmed)) continue;
    if (/^\|[\s:|-]+\|$/.test(trimmed)) continue;

    // Convert markdown table rows "| Key | Value |" -> "Key: Value" or pipe-joined text
    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      const cells = trimmed
        .slice(1, -1)
        .split("|")
        .map((cell) => cell.replace(/\*\*/g, "").trim())
        .filter(Boolean);
      if (cells.length === 2) {
        cleaned_lines.push(`${cells[0]}: ${cells[1]}`);
      } else if (cells.length > 0) {
        cleaned_lines.push(cells.join(" | "));
      }
      continue;
    }

    // Strip heading hashes and markdown bold/italic markers
    const plain_line = trimmed
      .replace(/^#{1,6}\s+/, "")
      .replace(/^\s*[-*]\s+/, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .trim();

    if (plain_line) {
      cleaned_lines.push(plain_line);
    }
  }

  return cleaned_lines.join("\n").trim();
};

/**
 * Check whether the configured Unlimited-OCR server is reachable via the bridge.
 */
export const get_unlimited_ocr_status = async () => {
  const response_data = await bridge_client.get("/ocr/unlimited/health", { timeout: 5000 });
  return response_data.data;
};

/**
 * Persist Unlimited-OCR server URL, model ID, and API mode via the bridge.
 */
export const update_unlimited_ocr_config = async ({ endpoint_url, model_id, api_mode }) => {
  const response_data = await bridge_client.put(
    "/ocr/unlimited/config",
    { endpoint_url, model_id, api_mode },
    { timeout: 5000 }
  );
  return response_data.data;
};

/**
 * Run one-shot single- or multi-page Unlimited-OCR inference via the bridge proxy.
 * @param {string|string[]} image_input - Single data URL or array of page data URLs
 * @param {function} [on_progress]
 * @param {{max_width?: number, prompt?: string}} [options]
 */
export const run_unlimited_ocr = async (image_input, on_progress, options = {}) => {
  const {
    max_width = 1600,
    prompt = "Convert the document to clean markdown preserving tables and key-value pairs.",
    progress_start = 15,
    progress_end = 90,
  } = options;

  const raw_urls = (Array.isArray(image_input) ? image_input : [image_input]).filter(Boolean);
  if (raw_urls.length === 0) {
    throw new Error("No page image provided for Unlimited-OCR");
  }

  emit_progress(on_progress, "Check Unlimited-OCR server", progress_start);
  const status = await get_unlimited_ocr_status().catch(() => null);
  if (!status?.online) {
    throw new Error(
      `Unlimited-OCR server is offline (${status?.endpoint_url || "not reachable"}). Start unlimited-ocr-server/server.py or vLLM, or update the URL in Settings.`
    );
  }

  emit_progress(
    on_progress,
    `Prepare ${raw_urls.length} page(s) for Unlimited-OCR`,
    Math.min(progress_start + 15, progress_end - 25)
  );
  const prepared_urls = [];
  for (const raw_url of raw_urls) {
    try {
      const prepared = await prepare_fast_ocr_image(raw_url, { max_width, jpeg_quality: 0.85 });
      prepared_urls.push(prepared.image_url);
    } catch {
      prepared_urls.push(raw_url);
    }
  }

  emit_progress(
    on_progress,
    `Unlimited-OCR multi-page pass (${prepared_urls.length} page${prepared_urls.length > 1 ? "s" : ""})`,
    Math.round((progress_start + progress_end) / 2)
  );

  try {
    const response_data = await bridge_client.post("/ocr/unlimited", {
      images: prepared_urls,
      prompt,
    });
    const payload = response_data.data || {};
    const markdown_text = String(payload.markdown_text || payload.ocr_text || "").trim();
    const plain_text = parse_unlimited_markdown_to_text(markdown_text) || markdown_text;

    emit_progress(on_progress, "Unlimited-OCR complete", progress_end);
    logInfo("Unlimited-OCR completed", {
      model_id: payload.model_id,
      page_count: payload.page_count,
      api_mode_used: payload.api_mode_used,
      elapsed_ms: payload.elapsed_ms,
    });

    return {
      ocr_text: plain_text,
      markdown_text,
      // VLM endpoints do not return per-word confidence; report 95 when text extracted
      confidence: plain_text ? 95 : 0,
      engine: `unlimited-ocr (${payload.model_id || "baidu/Unlimited-OCR"})`,
      engine_version: payload.api_mode_used || "server",
      recognition_version: "unlimited_ocr",
      page_count: payload.page_count || prepared_urls.length,
    };
  } catch (error_data) {
    const server_msg =
      error_data.response?.data?.error_message || error_data.message || "Unlimited-OCR failed";
    const hint_msg = error_data.response?.data?.hint || "";
    logError("Unlimited-OCR request failed", { error_message: server_msg });
    throw new Error(hint_msg ? `${server_msg} (${hint_msg})` : server_msg);
  }
};
