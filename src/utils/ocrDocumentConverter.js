/**
 * OCR-to-Entry converter for captured documents.
 * Process: analyze raw OCR text and extracted key/value pairs using Indian
 * gate-entry, BOM/invoice, returnable/non-returnable gate pass, and GST E-Way
 * Bill patterns; auto-detect the best matching entry type and populate clean
 * structured form data ready for review and local + Firebase/FCM persistence.
 */
import {
  UNIT_OPTIONS,
  get_now_datetime_local,
  get_today_iso_date,
} from "../constants/manualWorkflows";
import { create_opaque_id } from "./common";

export const CAPTURE_CONVERSION_TARGETS = [
  {
    key: "material_inwards",
    workflow_type: "material_inwards",
    category_key: "material_inwards",
    reference_prefix: "MIN",
    label: "Bill of Materials / Inward",
    short_label: "BOM / Material",
    badge_class: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  },
  {
    key: "vehicle_entry",
    workflow_type: "vehicle_entry",
    category_key: "vehicle_entry",
    reference_prefix: "SGE",
    label: "Vehicle Entry",
    short_label: "Vehicle Entry",
    badge_class: "bg-blue-50 text-blue-700 ring-blue-200",
  },
  {
    key: "returnable_gate_pass",
    workflow_type: "returnable_gate_pass",
    category_key: "returnable_gate_pass",
    reference_prefix: "RGP",
    label: "Returnable Gate Pass",
    short_label: "Returnable",
    badge_class: "bg-orange-50 text-orange-700 ring-orange-200",
  },
  {
    key: "non_returnable_gate_pass",
    workflow_type: "returnable_gate_pass",
    category_key: "material_outwards_non_returnable",
    reference_prefix: "NRGP",
    label: "Non-Returnable Pass",
    short_label: "Non-Returnable",
    badge_class: "bg-rose-50 text-rose-700 ring-rose-200",
  },
  {
    key: "eway_bill",
    workflow_type: "eway_bill",
    category_key: "eway_bill",
    reference_prefix: "EWB",
    label: "E-Way Bill",
    short_label: "E-Way Bill",
    badge_class: "bg-cyan-50 text-cyan-700 ring-cyan-200",
  },
];

const VEHICLE_REGEX = /\b([A-Z]{2}[\s-]?\d{1,2}[\s-]?[A-Z]{1,3}[\s-]?\d{3,4})\b/;
const GSTIN_REGEX = /\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/g;
const EWB_12_DIGIT_REGEX = /\b(\d{12})\b/;
const PHONE_10_REGEX = /\b([6-9]\d{9})\b/;
const HSN_REGEX = /\bHSN(?:\s*Code)?\s*[:#-]?\s*(\d{4,8})\b/i;

const pick_labeled_value = (text = "", label_patterns = []) => {
  for (const pattern of label_patterns) {
    const match = pattern.exec(text);
    if (match && match[1]) {
      const cleaned = match[1].replace(/\s+/g, " ").trim();
      if (cleaned) return cleaned;
    }
  }
  return "";
};

const pick_from_json = (ocr_json = {}, candidate_keys = []) => {
  const entries = Object.entries(ocr_json || {});
  for (const target of candidate_keys) {
    const target_lower = target.toLowerCase();
    for (const [k, v] of entries) {
      if (String(k).toLowerCase().includes(target_lower) && String(v ?? "").trim()) {
        return String(v).trim();
      }
    }
  }
  return "";
};

/**
 * Parse ISO YYYY-MM-DD from DD/MM/YYYY, DD-MM-YYYY, or YYYY-MM-DD strings.
 */
const normalize_iso_date = (raw_text = "", fallback = "") => {
  const iso_match = /\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(raw_text);
  if (iso_match) {
    return `${iso_match[1]}-${iso_match[2].padStart(2, "0")}-${iso_match[3].padStart(2, "0")}`;
  }
  const dmy_match = /\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/.exec(raw_text);
  if (dmy_match) {
    return `${dmy_match[3]}-${dmy_match[2].padStart(2, "0")}-${dmy_match[1].padStart(2, "0")}`;
  }
  return fallback;
};

const match_unit = (raw_unit = "") => {
  const lower = String(raw_unit || "").toLowerCase();
  const found = UNIT_OPTIONS.find((u) => u.toLowerCase() === lower || lower.startsWith(u.toLowerCase()));
  if (found) return found;
  if (/pcs|pc|nos|no|unit|ea/i.test(lower)) return "Nos";
  if (/kg|kgs|kilogram/i.test(lower)) return "Kg";
  if (/bag/i.test(lower)) return "Bags";
  if (/box/i.test(lower)) return "Boxes";
  if (/tray/i.test(lower)) return "Trays";
  if (/ltr|lit/i.test(lower)) return "Litres";
  return "Nos";
};

/**
 * Extract line items (Bill of Materials / Material list) from OCR lines.
 */
const extract_material_rows = (ocr_text = "", include_returned = false) => {
  const lines = String(ocr_text || "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const rows = [];
  const skip_line_regex =
    /^(total|grand\s*total|sub\s*total|cgst|sgst|igst|tax|invoice|e-way|eway|gstin|date|sl\.?\s*no|s\.?\s*no|description|particulars|qty|quantity|amount|rate)/i;

  for (const line of lines) {
    if (skip_line_regex.test(line)) continue;
    // Pattern: optional serial, description, quantity, optional unit, optional packages/value
    const row_match =
      /^(?:\d+[.)]?\s+)?([A-Za-z][A-Za-z0-9\s\-/&(),.]{2,55}?)\s+(\d+(?:\.\d+)?)\s*(Nos|No|Pcs|Kg|Kgs|Bags|Boxes|Trays|Pallets|Litres|Ltr|Sets|Meters|Mtr)?(?:\s+(\d+))?\b/i.exec(
        line
      );
    if (row_match) {
      const mat_name = row_match[1].replace(/[-:]+$/, "").trim();
      if (mat_name.length >= 2 && !/^(page|phone|mobile|pin|gst|hsn|valid|date)$/i.test(mat_name)) {
        const base = {
          row_id: create_opaque_id("mat"),
          material_name: mat_name,
          quantity: row_match[2],
          unit: match_unit(row_match[3] || "Nos"),
        };
        rows.push(
          include_returned
            ? { ...base, returned_qty: "0" }
            : { ...base, packages: row_match[4] || "1" }
        );
      }
    }
    if (rows.length >= 12) break;
  }

  if (rows.length === 0) {
    rows.push(
      include_returned
        ? { row_id: create_opaque_id("rgp"), material_name: "", quantity: "", unit: "Nos", returned_qty: "0" }
        : { row_id: create_opaque_id("mat"), material_name: "", quantity: "", unit: "Nos", packages: "" }
    );
  }
  return rows;
};

/**
 * Auto-detect the most likely conversion target from captured OCR text.
 */
export const detect_document_conversion_target = (ocr_text = "") => {
  const lower = String(ocr_text || "").toLowerCase();
  if (/e-?\s*way\s*bill|eway\s*bill|ewb\s*no|consignor|consignee|valid\s*upto/.test(lower)) {
    return "eway_bill";
  }
  if (/non[-\s]?returnable|nrgp|scrap\s*outward|outward\s*gate\s*pass/.test(lower)) {
    return "non_returnable_gate_pass";
  }
  if (/returnable\s*gate\s*pass|rgp|expected\s*return/.test(lower)) {
    return "returnable_gate_pass";
  }
  if (/gate\s*entry|vehicle\s*entry|driver\s*name|inward\s*\/\s*outward|security\s*gate/.test(lower)) {
    return "vehicle_entry";
  }
  return "material_inwards";
};

/**
 * Convert raw OCR text + extracted JSON into structured form state for the chosen target type.
 */
export const convert_ocr_to_workflow_form = (
  target_key,
  { ocr_text = "", ocr_json = {}, generated_ref = "", generated_sge = "" } = {}
) => {
  const text = String(ocr_text || "");
  const today = get_today_iso_date();
  const now_dt = get_now_datetime_local();

  const upper_text = text.toUpperCase();
  const vehicle_match = VEHICLE_REGEX.exec(upper_text);
  const vehicle_number =
    (vehicle_match ? vehicle_match[1].replace(/\s+/g, " ").trim() : "") ||
    pick_from_json(ocr_json, ["vehicle", "truck", "reg"]).toUpperCase();

  const gstins = [...upper_text.matchAll(GSTIN_REGEX)].map((m) => m[1]);
  const ewb_match =
    pick_labeled_value(text, [
      /e-?\s*way\s*bill\s*(?:no\.?|number|#)?\s*[:#-]?\s*(\d{10,14})/i,
      /ewb\s*(?:no\.?|#)?\s*[:#-]?\s*(\d{10,14})/i,
    ]) || (EWB_12_DIGIT_REGEX.exec(text)?.[1] || "");

  const phone_match = PHONE_10_REGEX.exec(text);
  const driver_phone =
    (phone_match ? phone_match[1] : "") ||
    pick_from_json(ocr_json, ["phone", "mobile", "contact"]);

  const driver_name =
    pick_labeled_value(text, [/driver(?:\s*name)?\s*[:#-]\s*([A-Za-z][A-Za-z\s.]{1,40})/i]) ||
    pick_from_json(ocr_json, ["driver"]);

  const supplier_name =
    pick_labeled_value(text, [
      /(?:supplier|vendor|consignor|from|party|m\/s)\s*(?:name)?\s*[:#-]\s*([^\n]{2,60})/i,
    ]) || pick_from_json(ocr_json, ["supplier", "vendor", "consignor", "party", "company"]);

  const recipient_name =
    pick_labeled_value(text, [
      /(?:recipient|consignee|billed\s*to|ship\s*to|issued\s*to|to)\s*(?:name)?\s*[:#-]\s*([^\n]{2,60})/i,
    ]) || pick_from_json(ocr_json, ["recipient", "consignee", "issued_to"]);

  const doc_number =
    pick_labeled_value(text, [
      /(?:invoice|dc|challan|bill|doc(?:ument)?)\s*(?:no\.?|number|#)\s*[:#-]?\s*([A-Za-z0-9/_-]{2,30})/i,
    ]) || pick_from_json(ocr_json, ["invoice", "dc", "challan", "bill_no", "document_no"]);

  const doc_date = normalize_iso_date(
    pick_labeled_value(text, [
      /(?:invoice|dc|eway|bill|doc)?\s*date\s*[:#-]\s*([^\n]{6,20})/i,
    ]) || text,
    today
  );

  const purpose =
    pick_labeled_value(text, [/purpose\s*[:#-]\s*([^\n]{2,80})/i]) ||
    pick_from_json(ocr_json, ["purpose", "reason", "remarks"]) ||
    (doc_number ? `Against document ${doc_number}` : "Captured via OCR camera");

  if (target_key === "vehicle_entry") {
    const lower = text.toLowerCase();
    const movement_type = /\boutward\b/.test(lower)
      ? "Outward"
      : /\bvisit\b/.test(lower)
        ? "Visit"
        : "Inward";
    return {
      gate_entry_no: generated_ref,
      movement_type,
      vehicle_number,
      driver_name,
      driver_phone,
      purpose,
      department_name: "Stores / Inward",
      entry_time: now_dt,
      exit_time: "",
      status: "registered",
      notes: text.slice(0, 240),
    };
  }

  if (target_key === "returnable_gate_pass" || target_key === "non_returnable_gate_pass") {
    const is_non_returnable = target_key === "non_returnable_gate_pass";
    return {
      pass_type: is_non_returnable ? "non_returnable" : "returnable",
      pass_number: generated_ref,
      gate_entry_no: generated_sge,
      issued_to: recipient_name || supplier_name,
      department_name: is_non_returnable ? "Dispatch / Outward" : "Stores / Dispatch",
      purpose,
      expected_return_date: today,
      vehicle_number,
      materials: extract_material_rows(text, true),
      approval_status: "awaiting_approval",
      approved_by: "",
      outward_time: "",
      status: "awaiting_approval",
      notes: text.slice(0, 240),
    };
  }

  if (target_key === "eway_bill") {
    const hsn_match = HSN_REGEX.exec(text);
    const total_val_raw =
      pick_labeled_value(text, [
        /(?:total\s*(?:inv(?:oice)?\s*)?(?:value|amount)|grand\s*total|assessable\s*value)\s*[:#-]?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i,
      ]) || pick_from_json(ocr_json, ["total", "amount", "value"]);
    const total_value = total_val_raw ? total_val_raw.replace(/,/g, "") : "";
    const valid_upto =
      pick_labeled_value(text, [/valid\s*(?:upto|until|till)\s*[:#-]\s*([^\n]{5,32})/i]) ||
      pick_from_json(ocr_json, ["valid"]);
    const transporter_name =
      pick_labeled_value(text, [/transporter(?:\s*name|\s*id)?\s*[:#-]\s*([^\n]{2,50})/i]) ||
      pick_from_json(ocr_json, ["transporter"]);
    const from_place =
      pick_labeled_value(text, [/(?:from\s*place|origin|dispatch\s*from)\s*[:#-]\s*([^\n]{2,40})/i]) ||
      pick_from_json(ocr_json, ["from_place", "origin"]);
    const to_place =
      pick_labeled_value(text, [/(?:to\s*place|destination|ship\s*to)\s*[:#-]\s*([^\n]{2,40})/i]) ||
      pick_from_json(ocr_json, ["to_place", "destination"]);

    return {
      reference_number: generated_ref,
      ewb_number: ewb_match,
      ewb_date: doc_date,
      valid_upto,
      supply_type: /\boutward\b/i.test(text) ? "Outward" : "Inward",
      doc_number,
      supplier_name,
      supplier_gstin: gstins[0] || "",
      recipient_name,
      recipient_gstin: gstins[1] || "",
      vehicle_number,
      transporter_name,
      from_place,
      to_place,
      hsn_code: hsn_match ? hsn_match[1] : pick_from_json(ocr_json, ["hsn"]),
      total_value,
      status: "verified",
      notes: text.slice(0, 240),
    };
  }

  // Default: material_inwards (Bill of Materials / Material Inward)
  return {
    inward_no: generated_ref,
    gate_entry_no: generated_sge,
    supplier_name,
    dc_invoice_number: doc_number,
    dc_invoice_date: doc_date,
    vehicle_number,
    driver_name,
    materials: extract_material_rows(text, false),
    verified_by: "",
    exit_time: "",
    status: "pending_verification",
    notes: text.slice(0, 240),
  };
};
