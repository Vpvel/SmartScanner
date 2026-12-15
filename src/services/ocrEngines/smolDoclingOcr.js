/**
 * SmolDocling-256M-preview OCR engine (browser Transformers.js).
 * Process: lazy-load AutoProcessor + AutoModelForVision2Seq, convert a page
 * image with "Convert this page to docling.", parse DocTags into plain text
 * lines for key1/key2/key3 JSON construction.
 */
import { logError, logInfo } from "../../utils/common";
import { prepare_fast_ocr_image } from "../../utils/imageHelpers";

// Hugging Face model id for SmolDocling preview weights
const SMOLDOCLING_MODEL_ID = "docling-project/SmolDocling-256M-preview";
// Instruction that yields full-page DocTags
const SMOLDOCLING_PROMPT = "Convert this page to docling.";

// Reused model + processor for the browser session
let smol_processor = null;
let smol_model = null;
let smol_loading = null;

/**
 * True when a line is only layout/region noise (coords, empty tags).
 */
const is_region_noise_line = (line_text = "") => {
  const normalized_line = String(line_text).trim();
  if (!normalized_line) {
    return true;
  }
  // Pure coordinate leftovers after loc_ strip
  if (/^[\d\s.,;:_<>/-]+$/.test(normalized_line)) {
    return true;
  }
  // Explicit region / location leftovers
  if (/^(loc_?\d+|region|bbox|box|x\d+|y\d+)$/i.test(normalized_line)) {
    return true;
  }
  return false;
};

/**
 * Prefer readable capital letters for headings; keep mixed OCR content intact.
 */
const normalize_ocr_capital_letters = (line_text = "") => {
  const trimmed_line = String(line_text).trim().replace(/\s+/g, " ");
  if (!trimmed_line) {
    return "";
  }
  // Already mostly uppercase (forms/headers) — keep as-is
  const letter_list = trimmed_line.replace(/[^A-Za-z]/g, "");
  if (letter_list.length >= 3) {
    const upper_count = (letter_list.match(/[A-Z]/g) || []).length;
    if (upper_count / letter_list.length >= 0.7) {
      return trimmed_line.toUpperCase();
    }
  }
  // Sentence-style capital: first letter of the line
  return trimmed_line.charAt(0).toUpperCase() + trimmed_line.slice(1);
};

/**
 * Strip DocTags markup into readable OCR lines (no region/loc tokens).
 */
export const parse_doctags_to_text = (doctags_text = "") => {
  const cleaned_text = String(doctags_text || "")
    // Drop ALL location / region tokens (loc_123, <loc_123>, etc.)
    .replace(/<\/?loc_?\d+>/gi, "")
    .replace(/\bloc_?\d+\b/gi, "")
    // Turn common structure tags into newlines
    .replace(
      /<\/?(doctag|otsl|fcel|ecel|ched|rhed|nl|list_item|code|formula|chart|caption|footnote|page_header|page_footer|section_header_level_\d+|text|paragraph|region|bbox)>/gi,
      "\n"
    )
    // Remove any remaining XML-like tags
    .replace(/<\/?[^>]+>/g, " ")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();

  const line_list = cleaned_text
    .split("\n")
    .map((line_text) => normalize_ocr_capital_letters(line_text))
    .filter((line_text) => line_text.length > 0 && !is_region_noise_line(line_text));

  return {
    ocr_text: line_list.join("\n"),
    line_list,
  };
};

/**
 * Prefer WebGPU when available; otherwise WASM (slower).
 */
const resolve_smol_device = async () => {
  try {
    if (typeof navigator !== "undefined" && navigator.gpu) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) {
        return "webgpu";
      }
    }
  } catch (error_data) {
    logError("WebGPU adapter check failed for SmolDocling", {
      error_message: error_data.message,
    });
  }
  return "wasm";
};

/**
 * Create or reuse SmolDocling processor + model.
 */
export const get_smol_docling_engine = async (on_progress) => {
  if (smol_processor && smol_model) {
    return { processor: smol_processor, model: smol_model };
  }
  if (smol_loading) {
    return smol_loading;
  }

  if (typeof on_progress === "function") {
    on_progress({ stage_name: "Load SmolDocling-256M engine", progress_percent: 12 });
  }

  smol_loading = (async () => {
    const { AutoProcessor, AutoModelForVision2Seq } = await import(
      "@huggingface/transformers"
    );
    if (typeof on_progress === "function") {
      on_progress({
        stage_name: "Download SmolDocling-256M-preview (~265MB first run)",
        progress_percent: 28,
      });
    }

    const device_name = await resolve_smol_device();
    logInfo("SmolDocling device selected", { device_name });

    const processor = await AutoProcessor.from_pretrained(SMOLDOCLING_MODEL_ID);
    // q4 is the runnable Transformers.js export for this model
    const model = await AutoModelForVision2Seq.from_pretrained(SMOLDOCLING_MODEL_ID, {
      dtype: "q4",
      device: device_name,
    });

    smol_processor = processor;
    smol_model = model;
    smol_loading = null;
    logInfo("SmolDocling-256M-preview ready", { device_name });
    return { processor, model };
  })();

  return smol_loading;
};

/**
 * Run SmolDocling on one page image URL → plain text + doctags.
 */
export const run_smol_docling_ocr = async (source_image_url, on_progress, options = {}) => {
  const { progress_start = 20, progress_end = 90, max_width = 1280 } = options;

  const { processor, model } = await get_smol_docling_engine(on_progress);

  if (typeof on_progress === "function") {
    on_progress({ stage_name: "Prepare image for SmolDocling", progress_percent: progress_start });
  }

  const { RawImage } = await import("@huggingface/transformers");
  // Cap resolution so browser VLM stays responsive
  const prepared_image = await prepare_fast_ocr_image(source_image_url, {
    max_width,
    jpeg_quality: 0.9,
  });
  const image_blob = await fetch(prepared_image.image_url).then((response_data) =>
    response_data.blob()
  );
  const page_image = await RawImage.fromBlob(image_blob);

  if (typeof on_progress === "function") {
    on_progress({
      stage_name: "SmolDocling convert page to DocTags",
      progress_percent: Math.round((progress_start + progress_end) / 2),
    });
  }

  const message_list = [
    {
      role: "user",
      content: [
        { type: "image" },
        { type: "text", text: SMOLDOCLING_PROMPT },
      ],
    },
  ];

  const prompt_text = processor.apply_chat_template(message_list, {
    add_generation_prompt: true,
  });
  // Transformers.js processor accepts chat text + RawImage
  const model_inputs = await processor(prompt_text, page_image);

  // Keep generation bounded for UI responsiveness on CPU/WASM
  const generated_ids = await model.generate({
    ...model_inputs,
    max_new_tokens: 2048,
  });

  let doctags_text = processor.batch_decode(generated_ids, {
    skip_special_tokens: false,
  })[0];
  // Drop chat prompt echo when the decoder returns the full sequence
  const assistant_marker = "Assistant:";
  const marker_index = doctags_text.lastIndexOf(assistant_marker);
  if (marker_index >= 0) {
    doctags_text = doctags_text.slice(marker_index + assistant_marker.length);
  }
  doctags_text = doctags_text
    .replace(/<end_of_utterance>/g, "")
    .replace(/^\s+/, "")
    .trim();

  const { ocr_text, line_list } = parse_doctags_to_text(doctags_text);

  if (typeof on_progress === "function") {
    on_progress({
      stage_name: "SmolDocling OCR complete",
      progress_percent: progress_end,
    });
  }

  logInfo("SmolDocling OCR completed", {
    line_count: line_list.length,
    doctags_length: doctags_text.length,
    text_length: ocr_text.length,
  });

  return {
    ocr_text,
    doctags_text,
    confidence: line_list.length > 0 ? 88 : 0,
    line_count: line_list.length,
    engine: "smoldocling-256m-preview",
    engine_version: "SmolDocling-256M-preview",
    recognition_version: "smoldocling",
  };
};
