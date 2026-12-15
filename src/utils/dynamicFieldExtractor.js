/**
 * Dynamic OCR field extractor for mixed document formats.
 * Process: parse raw OCR text into Description/Details style key-value pairs
 * without templates, then build a flat JSON object as key1, key2, key3, …
 * for review / download after OCR completes. Debug logs report line/key counts.
 */
import { logError, logInfo } from "./common";

/**
 * Convert a display label into a stable snake_case field key.
 */
export const label_to_field_key = (label_text = "") => {
  const cleaned_text = String(label_text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return cleaned_text || `field_${Date.now()}`;
};

/**
 * Skip layout/region coordinate leftovers from DocTags / OCR.
 */
const is_region_or_loc_line = (line_text = "") => {
  const normalized_line = String(line_text || "").trim();
  if (!normalized_line) {
    return true;
  }
  if (/loc_?\d+/i.test(normalized_line)) {
    return true;
  }
  if (/^(region|bbox|bounding\s*box)$/i.test(normalized_line)) {
    return true;
  }
  // Lines that are only digits/punctuation (coords after loc strip)
  if (/^[\d\s.,;:_<>/-]+$/.test(normalized_line)) {
    return true;
  }
  return false;
};

/**
 * Normalize capital letters for JSON values (headers → UPPERCASE).
 */
const format_json_value_capitals = (value_text = "") => {
  const trimmed_value = String(value_text || "").trim().replace(/\s+/g, " ");
  if (!trimmed_value) {
    return "";
  }
  const letter_list = trimmed_value.replace(/[^A-Za-z]/g, "");
  if (letter_list.length >= 3) {
    const upper_count = (letter_list.match(/[A-Z]/g) || []).length;
    if (upper_count / letter_list.length >= 0.55) {
      return trimmed_value.toUpperCase();
    }
  }
  return trimmed_value.charAt(0).toUpperCase() + trimmed_value.slice(1);
};

/**
 * Split OCR text into cleaned lines (strip loc/region tokens first).
 */
const normalize_ocr_lines = (extracted_text = "") =>
  String(extracted_text)
    .replace(/<\/?loc_?\d+>/gi, "")
    .replace(/\bloc_?\d+\b/gi, "")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line_text) => line_text.replace(/\s+/g, " ").trim())
    .filter((line_text) => line_text.length > 0 && !is_region_or_loc_line(line_text));

/**
 * Empty / placeholder values on paper forms.
 */
const is_empty_value = (value_text = "") => {
  const normalized_value = String(value_text).trim();
  return (
    !normalized_value ||
    normalized_value === "-" ||
    normalized_value === "—" ||
    normalized_value === "–" ||
    /^nil$/i.test(normalized_value) ||
    /^n\/?a$/i.test(normalized_value)
  );
};

/**
 * Clean a captured value string.
 */
const clean_field_value = (value_text = "") =>
  String(value_text)
    .replace(/^\||\|$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

/**
 * Known form labels for issuance / surrender and similar office tables.
 * Order matters: longer labels first to avoid partial matches.
 */
const KNOWN_LABELS = [
  "Serial No. & Mfg Year and Date",
  "Received in Good Condition",
  "Domain / Username",
  "Domain \\ Username",
  "SAP Asset Code",
  "Local Partition",
  "Network Drive",
  "Warranty Period",
  "CPU Details",
  "Any Remarks",
  "Surrendered On",
  "Purchased On",
  "Local Drive",
  "Issued On",
  "Department",
  "Emp. No",
  "Emp No",
  "Model",
  "Name",
  "RAM",
];

/**
 * Skip lines that are headers / signatures / noise.
 */
const is_noise_line = (line_text = "") =>
  /^(description|details|thinking out of the shell|skm egg products export|user.?s signature|issuer signature|surrender signature|approver signature|\(laptop)/i.test(
    line_text
  );

/**
 * Detect whether a line is one of the known labels (fuzzy).
 */
const match_known_label = (line_text = "") => {
  const normalized_line = line_text.replace(/\s+/g, " ").trim();
  for (const label_text of KNOWN_LABELS) {
    const normalized_label = label_text.replace(/\s+/g, " ").trim();
    if (normalized_line.toLowerCase() === normalized_label.toLowerCase()) {
      return label_text;
    }
    // OCR may drop punctuation: "Serial No Mfg Year and Date"
    const loose_line = normalized_line.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const loose_label = normalized_label.toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (loose_line === loose_label) {
      return label_text;
    }
  }
  return null;
};

/**
 * Extract dynamic fields from OCR text for any document layout.
 */
export const extract_dynamic_fields = (extracted_text = "") => {
  const extracted_fields = {};
  const field_confidence = {};
  const field_labels = {};
  const line_list = normalize_ocr_lines(extracted_text);

  let detected_title = "";
  const title_match = extracted_text.match(
    /(ISSUANCE\s*\/\s*SURRENDER\s*FORM(?:\s*\([^)]+\))?|PURCHASE\s*ORDER|PURCHASE\s*INVOICE|DELIVERY\s*CHALLAN|BANK\s*STATEMENT)/i
  );
  if (title_match) {
    detected_title = title_match[1].replace(/\s+/g, " ").trim();
  }

  const store_pair = (label_text, value_text, confidence_value = 85) => {
    const trimmed_label = String(label_text || "").trim();
    if (!trimmed_label || is_noise_line(trimmed_label)) {
      return;
    }
    const field_key = label_to_field_key(trimmed_label);
    if (!field_key) {
      return;
    }
    const cleaned_value = clean_field_value(value_text);
    const final_value = is_empty_value(cleaned_value) ? "" : cleaned_value;

    // Prefer higher-confidence non-empty values
    const existing_value = extracted_fields[field_key];
    const existing_confidence = field_confidence[field_key] || 0;
    if (existing_value && !final_value) {
      return;
    }
    if (existing_value && existing_confidence >= confidence_value) {
      return;
    }

    extracted_fields[field_key] = final_value;
    field_confidence[field_key] = final_value ? confidence_value : 45;
    field_labels[field_key] = trimmed_label;
  };

  // Primary strategy: walk lines; when a known label appears, next line is the value
  for (let index_number = 0; index_number < line_list.length; index_number += 1) {
    const current_line = line_list[index_number];
    if (is_noise_line(current_line)) {
      continue;
    }

    const known_label = match_known_label(current_line);
    if (!known_label) {
      continue;
    }

    const next_line = line_list[index_number + 1] || "";
    // If next line is another label, value is empty
    if (!next_line || match_known_label(next_line) || is_noise_line(next_line)) {
      store_pair(known_label, "", 50);
      continue;
    }

    store_pair(known_label, next_line, 92);
    index_number += 1;
  }

  // Secondary: same-line "Label: value" for known labels only
  line_list.forEach((line_text) => {
    for (const label_text of KNOWN_LABELS) {
      const escaped_label = label_text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const same_line_match = line_text.match(
        new RegExp(`^${escaped_label}\\s*[:|]\\s*(.+)$`, "i")
      );
      if (same_line_match?.[1]) {
        store_pair(label_text, same_line_match[1], 90);
      }
    }
  });

  // If almost nothing found, fall back to generic Label / Value pairing for short labels
  if (Object.keys(extracted_fields).length < 3) {
    for (let index_number = 0; index_number < line_list.length - 1; index_number += 1) {
      const current_line = line_list[index_number];
      const next_line = line_list[index_number + 1];
      if (is_noise_line(current_line) || is_noise_line(next_line)) {
        continue;
      }
      const word_count = current_line.split(" ").length;
      if (word_count > 6 || current_line.length > 45) {
        continue;
      }
      if (match_known_label(next_line)) {
        continue;
      }
      store_pair(current_line, next_line, 70);
      index_number += 1;
    }
  }

  return {
    extracted_fields,
    field_confidence,
    field_labels,
    detected_title,
  };
};

/**
 * Build Description | Details table rows from OCR text (form table format).
 * Process: use known label/value pairs first; otherwise pair consecutive lines.
 * @param {string} extracted_text - Raw OCR text
 * @returns {{table_rows: Array<{description: string, details: string}>, table_json: object}}
 */
export const build_ocr_table_from_text = (extracted_text = "") => {
  try {
    const {
      extracted_fields,
      field_labels,
      detected_title,
    } = extract_dynamic_fields(extracted_text);

    const table_rows = [];

    /**
     * Push one Description / Details row with capital formatting.
     */
    const push_table_row = (description_text, details_text) => {
      const description_value = format_json_value_capitals(
        String(description_text || "")
          .replace(/<\/?loc_?\d+>/gi, "")
          .replace(/\bloc_?\d+\b/gi, "")
          .trim()
      );
      const details_value = format_json_value_capitals(
        String(details_text || "")
          .replace(/<\/?loc_?\d+>/gi, "")
          .replace(/\bloc_?\d+\b/gi, "")
          .trim()
      );
      if (!description_value || is_region_or_loc_line(description_value)) {
        return;
      }
      if (is_noise_line(description_value)) {
        return;
      }
      table_rows.push({
        description: description_value,
        details: is_empty_value(details_value) || is_region_or_loc_line(details_value)
          ? ""
          : details_value,
      });
    };

    // Preferred path: known form labels → Description, values → Details
    Object.keys(extracted_fields || {}).forEach((field_key) => {
      push_table_row(field_labels[field_key] || field_key, extracted_fields[field_key]);
    });

    // Fallback: pair consecutive OCR lines as Description | Details
    if (table_rows.length < 2) {
      table_rows.length = 0;
      const line_list = normalize_ocr_lines(extracted_text).filter(
        (line_text) => !is_noise_line(line_text) && !is_region_or_loc_line(line_text)
      );
      for (let index_number = 0; index_number < line_list.length; index_number += 2) {
        push_table_row(line_list[index_number], line_list[index_number + 1] || "");
      }
    }

    const table_json = {
      ...(detected_title ? { title: format_json_value_capitals(detected_title) } : {}),
      table: table_rows,
    };

    logInfo("OCR table build complete", {
      row_count: table_rows.length,
      detected_title: detected_title || "",
    });

    return { table_rows, table_json };
  } catch (error_data) {
    logError("OCR table build failed", { error_message: error_data.message });
    return { table_rows: [], table_json: { table: [] } };
  }
};

/**
 * Format table rows as tab-separated text for clipboard copy.
 * @param {Array<{description: string, details: string}>} table_rows
 * @returns {string}
 */
export const format_ocr_table_copy_text = (table_rows = []) => {
  const header_line = "Description\tDetails";
  const body_lines = (table_rows || []).map(
    (row_item) => `${row_item.description || ""}\t${row_item.details || ""}`
  );
  return [header_line, ...body_lines].join("\n");
};

/**
 * Build flat OCR JSON exactly as key1, key2, key3, …
 * Process: map every non-empty OCR line to keyN (primary). If lines are empty
 * but filled label/value pairs exist, fall back to those pairs.
 * @param {string} extracted_text - Raw OCR text
 * @param {object} [options]
 * @returns {{json_data: object, extracted_fields: object, field_labels: object, detected_title: string, field_confidence: object}}
 */
export const build_ocr_json_from_text = (extracted_text = "", options = {}) => {
  try {
    const {
      extracted_fields,
      field_confidence,
      field_labels,
      detected_title,
    } = extract_dynamic_fields(extracted_text);

    const json_data = {};
    let key_index = 1;

    /**
     * Append one sequential keyN entry.
     */
    const push_key_value = (value_text) => {
      // Remove any leftover loc/region tokens before storing JSON values
      const without_regions = String(value_text || "")
        .replace(/<\/?loc_?\d+>/gi, "")
        .replace(/\bloc_?\d+\b/gi, "")
        .trim();
      const cleaned_value = clean_field_value(without_regions);
      if (is_empty_value(cleaned_value) || is_region_or_loc_line(cleaned_value)) {
        return;
      }
      // Skip engine placeholder text so JSON stays real OCR data only
      if (/^no text detected by tesseract\.?$/i.test(cleaned_value)) {
        return;
      }
      json_data[`key${key_index}`] = format_json_value_capitals(cleaned_value);
      key_index += 1;
    };

    const line_list = normalize_ocr_lines(extracted_text);
    logInfo("OCR JSON build start", {
      text_length: String(extracted_text || "").length,
      line_count: line_list.length,
      paired_field_count: Object.keys(extracted_fields || {}).length,
    });

    // Primary path: every OCR line → key1, key2, key3… (no region/loc lines)
    line_list.forEach((line_text) => {
      if (is_noise_line(line_text) || is_region_or_loc_line(line_text)) {
        return;
      }
      push_key_value(line_text);
    });

    // Fallback only when OCR produced no usable lines
    if (Object.keys(json_data).length === 0) {
      Object.keys(extracted_fields || {}).forEach((field_key) => {
        const label_text = field_labels[field_key] || field_key;
        const field_value = extracted_fields[field_key];
        if (is_empty_value(field_value)) {
          return;
        }
        push_key_value(`${label_text}: ${field_value}`);
      });
    }

    const sequential_fields = { ...json_data };
    const sequential_labels = Object.fromEntries(
      Object.keys(sequential_fields).map((sequential_key) => [sequential_key, sequential_key])
    );

    logInfo("OCR JSON build complete", {
      key_count: Object.keys(json_data).length,
      sample_keys: Object.keys(json_data).slice(0, 5),
      detected_title: detected_title || options.fallback_title || "",
    });

    return {
      json_data,
      extracted_fields: sequential_fields,
      field_confidence: field_confidence || {},
      field_labels: sequential_labels,
      detected_title: detected_title || options.fallback_title || "",
    };
  } catch (error_data) {
    logError("OCR JSON build failed", { error_message: error_data.message });
    return {
      json_data: {},
      extracted_fields: {},
      field_confidence: {},
      field_labels: {},
      detected_title: options.fallback_title || "",
    };
  }
};
