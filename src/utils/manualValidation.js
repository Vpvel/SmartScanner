/**
 * Shared validation and input styling helpers for Manual Entry workflows.
 * Process: validate required fields, formats, positive quantities/packages,
 * date rules, and stage-specific fields; return per-field error maps so forms
 * render clear inline feedback instead of relying solely on toasts.
 */
import { get_today_iso_date } from "../constants/manualWorkflows";

const SGE_PATTERN = /^SGE-\d+$/i;
const PHONE_PATTERN = /^\d{10}$/;
const VEHICLE_PATTERN = /^[A-Z0-9][A-Z0-9\s-]{2,18}[A-Z0-9]$/i;

/**
 * Shared Tailwind input class builder with consistent height, focus ring, and error state.
 */
export const get_input_class = (has_error = false, extra_class = "") =>
  `h-11 sm:h-10 w-full min-w-0 rounded-xl border px-3 text-base sm:text-sm outline-none transition ${
    has_error
      ? "border-rose-400 bg-rose-50/40 text-slate-900 focus:border-rose-500 focus:ring-2 focus:ring-rose-100"
      : "border-slate-300 bg-white text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
  } ${extra_class}`;

/**
 * Return true when a numeric value parses cleanly and satisfies min check.
 */
const parse_numeric = (raw_value) => {
  const text = String(raw_value ?? "").trim();
  if (text === "") return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : NaN;
};

/**
 * Check whether a material row has any user-entered content.
 */
const is_row_touched = (row_item = {}) =>
  String(row_item.material_name || "").trim() !== "" ||
  String(row_item.quantity ?? "").trim() !== "" ||
  String(row_item.packages ?? "").trim() !== "" ||
  (String(row_item.returned_qty ?? "").trim() !== "" &&
    String(row_item.returned_qty ?? "").trim() !== "0");

/**
 * Validate any Manual Entry workflow and return field-level errors.
 */
export const validate_workflow_fields = (workflow_key, form_data = {}, options = {}) => {
  const { is_editing = false } = options;
  const today = get_today_iso_date();
  const errors = {};

  const set_error = (field_key, message_text) => {
    if (!errors[field_key]) {
      errors[field_key] = message_text;
    }
  };

  if (workflow_key === "vehicle_entry") {
    const gate_no = String(form_data.gate_entry_no || "").trim();
    const vehicle = String(form_data.vehicle_number || "").trim();
    const driver = String(form_data.driver_name || "").trim();
    const phone = String(form_data.driver_phone || "").trim();
    const purpose = String(form_data.purpose || "").trim();

    if (!gate_no) {
      set_error("gate_entry_no", "Gate Entry No. is required.");
    } else if (!SGE_PATTERN.test(gate_no)) {
      set_error("gate_entry_no", "Use format SGE-0001.");
    }
    if (!vehicle) {
      set_error("vehicle_number", "Vehicle number is required.");
    } else if (!VEHICLE_PATTERN.test(vehicle)) {
      set_error("vehicle_number", "Enter a valid vehicle number (e.g. TN 38 AB 1234).");
    }
    if (!driver) {
      set_error("driver_name", "Driver name is required.");
    } else if (driver.length < 2) {
      set_error("driver_name", "Driver name must be at least 2 characters.");
    }
    if (phone && !PHONE_PATTERN.test(phone.replace(/\s+/g, ""))) {
      set_error("driver_phone", "Enter a 10-digit mobile number.");
    }
    if (!purpose) {
      set_error("purpose", "Purpose of entry is required.");
    }
    if (form_data.status === "closed" && !String(form_data.exit_time || "").trim()) {
      set_error("exit_time", "Exit time is required when closing entry.");
    }
  } else if (workflow_key === "material_inwards") {
    const inward_no = String(form_data.inward_no || "").trim();
    const gate_no = String(form_data.gate_entry_no || "").trim();
    const supplier = String(form_data.supplier_name || "").trim();
    const dc_no = String(form_data.dc_invoice_number || "").trim();
    const dc_date = String(form_data.dc_invoice_date || "").trim();
    const vehicle = String(form_data.vehicle_number || "").trim();
    const status = String(form_data.status || "pending_verification");
    const verified_by = String(form_data.verified_by || "").trim();
    const exit_time = String(form_data.exit_time || "").trim();

    if (!inward_no) {
      set_error("inward_no", "Inward Reference No. is required.");
    }
    if (gate_no && !SGE_PATTERN.test(gate_no)) {
      set_error("gate_entry_no", "Use format SGE-0001 (or leave blank).");
    }
    if (!supplier) {
      set_error("supplier_name", "Supplier name is required.");
    } else if (supplier.length < 2) {
      set_error("supplier_name", "Supplier name must be at least 2 characters.");
    }
    if (!dc_no) {
      set_error("dc_invoice_number", "DC / Invoice number is required.");
    }
    if (!dc_date) {
      set_error("dc_invoice_date", "DC / Invoice date is required.");
    } else if (dc_date > today) {
      set_error("dc_invoice_date", "DC / Invoice date cannot be in the future.");
    }
    if (vehicle && !VEHICLE_PATTERN.test(vehicle)) {
      set_error("vehicle_number", "Enter a valid vehicle number (e.g. TN 38 AB 1234).");
    }

    const rows = Array.isArray(form_data.materials) ? form_data.materials : [];
    let valid_row_count = 0;

    rows.forEach((row_item, idx) => {
      const touched = is_row_touched(row_item);
      if (!touched && idx > 0) {
        return;
      }
      const name_text = String(row_item.material_name || "").trim();
      const qty_val = parse_numeric(row_item.quantity);
      const pkg_val = parse_numeric(row_item.packages);

      if (!name_text) {
        set_error(`materials.${idx}.material_name`, "Material description is required.");
      } else if (name_text.length < 2) {
        set_error(`materials.${idx}.material_name`, "Enter at least 2 characters.");
      }
      if (qty_val === null) {
        set_error(`materials.${idx}.quantity`, "Quantity is required.");
      } else if (Number.isNaN(qty_val) || qty_val <= 0) {
        set_error(`materials.${idx}.quantity`, "Must be > 0.");
      }
      if (pkg_val === null) {
        set_error(`materials.${idx}.packages`, "Packages required.");
      } else if (Number.isNaN(pkg_val) || !Number.isInteger(pkg_val) || pkg_val < 1) {
        set_error(`materials.${idx}.packages`, "Whole number ≥ 1.");
      }
      if (
        name_text.length >= 2 &&
        qty_val !== null &&
        !Number.isNaN(qty_val) &&
        qty_val > 0 &&
        pkg_val !== null &&
        Number.isInteger(pkg_val) &&
        pkg_val >= 1
      ) {
        valid_row_count += 1;
      }
    });

    if (valid_row_count === 0 && !Object.keys(errors).some((k) => k.startsWith("materials."))) {
      set_error("materials.0.material_name", "Add at least one complete material row.");
    }

    if ((status === "verified" || status === "closed") && !verified_by) {
      set_error("verified_by", "Stores officer name is required when verified or closed.");
    }
    if (status === "closed" && !exit_time) {
      set_error("exit_time", "Exit time is required when closing the transaction.");
    }
  } else if (workflow_key === "returnable_gate_pass") {
    const is_non_returnable = form_data.pass_type === "non_returnable";
    const gate_no = String(form_data.gate_entry_no || "").trim();
    const issued_to = String(form_data.issued_to || "").trim();
    const purpose = String(form_data.purpose || "").trim();
    const expected_date = String(form_data.expected_return_date || "").trim();
    const vehicle = String(form_data.vehicle_number || "").trim();

    if (gate_no && !SGE_PATTERN.test(gate_no)) {
      set_error("gate_entry_no", "Use format SGE-0001 (or leave blank).");
    }
    if (!issued_to) {
      set_error("issued_to", "Party / Issued To is required.");
    }
    if (!purpose) {
      set_error("purpose", "Purpose is required.");
    }
    if (!is_non_returnable) {
      if (!expected_date) {
        set_error("expected_return_date", "Expected return date is required.");
      } else if (!is_editing && expected_date < today) {
        set_error("expected_return_date", "Expected return date cannot be in the past.");
      }
    }
    if (vehicle && !VEHICLE_PATTERN.test(vehicle)) {
      set_error("vehicle_number", "Enter a valid vehicle number.");
    }

    const rows = Array.isArray(form_data.materials) ? form_data.materials : [];
    rows.forEach((row_item, idx) => {
      if (!is_row_touched(row_item) && idx > 0) return;
      const name_text = String(row_item.material_name || "").trim();
      const qty_val = parse_numeric(row_item.quantity);
      const ret_val = parse_numeric(row_item.returned_qty);

      if (!name_text) {
        set_error(`materials.${idx}.material_name`, "Material is required.");
      }
      if (qty_val === null || Number.isNaN(qty_val) || qty_val <= 0) {
        set_error(`materials.${idx}.quantity`, "Must be > 0.");
      }
      if (!is_non_returnable) {
        if (ret_val !== null && (Number.isNaN(ret_val) || ret_val < 0)) {
          set_error(`materials.${idx}.returned_qty`, "Cannot be negative.");
        } else if (
          ret_val !== null &&
          qty_val !== null &&
          !Number.isNaN(qty_val) &&
          ret_val > qty_val
        ) {
          set_error(`materials.${idx}.returned_qty`, "Cannot exceed Out Qty.");
        }
      }
    });

    if (form_data.approval_status === "approved" && !String(form_data.approved_by || "").trim()) {
      set_error("approved_by", "Approver name is required when approved.");
    }
    if (form_data.status === "outward_recorded" && !String(form_data.outward_time || "").trim()) {
      set_error("outward_time", "Outward movement time is required.");
    }
  } else if (workflow_key === "egg_purchasing") {
    const gate_no = String(form_data.gate_entry_no || "").trim();
    const supplier = String(form_data.supplier_name || "").trim();
    const vehicle = String(form_data.vehicle_number || "").trim();
    const driver = String(form_data.driver_name || "").trim();
    const phone = String(form_data.driver_phone || "").trim();
    const exp_val = parse_numeric(form_data.expected_quantity);
    const inw_val = parse_numeric(form_data.inward_quantity);
    const status = String(form_data.status || "pending_verification");

    if (gate_no && !SGE_PATTERN.test(gate_no)) {
      set_error("gate_entry_no", "Use format SGE-0001 (or leave blank).");
    }
    if (!supplier) {
      set_error("supplier_name", "Egg supplier name is required.");
    }
    if (!vehicle) {
      set_error("vehicle_number", "Vehicle number is required.");
    } else if (!VEHICLE_PATTERN.test(vehicle)) {
      set_error("vehicle_number", "Enter a valid vehicle number.");
    }
    if (!driver) {
      set_error("driver_name", "Driver name is required.");
    }
    if (phone && !PHONE_PATTERN.test(phone.replace(/\s+/g, ""))) {
      set_error("driver_phone", "Enter a 10-digit mobile number.");
    }
    if (exp_val === null || Number.isNaN(exp_val) || exp_val <= 0) {
      set_error("expected_quantity", "Expected quantity must be > 0.");
    }
    if (inw_val !== null && (Number.isNaN(inw_val) || inw_val < 0)) {
      set_error("inward_quantity", "Actual inward qty cannot be negative.");
    }
    if ((status === "verified" || status === "closed") && inw_val === null) {
      set_error("inward_quantity", "Actual inward qty is required to confirm receiving.");
    }
    if ((status === "verified" || status === "closed") && !String(form_data.verified_by || "").trim()) {
      set_error("verified_by", "Receiving team member name is required.");
    }
    if (status === "closed" && !String(form_data.exit_time || "").trim()) {
      set_error("exit_time", "Exit time is required when closing entry.");
    }
  } else if (workflow_key === "eway_bill") {
    const ewb_no = String(form_data.ewb_number || "").trim();
    const doc_no = String(form_data.doc_number || "").trim();
    const supplier = String(form_data.supplier_name || "").trim();
    const vehicle = String(form_data.vehicle_number || "").trim();
    const total_val = parse_numeric(form_data.total_value);

    if (!ewb_no) {
      set_error("ewb_number", "E-Way Bill No. is required.");
    }
    if (!doc_no && !supplier) {
      set_error("supplier_name", "Enter supplier/consignor or invoice/document number.");
    }
    if (vehicle && !VEHICLE_PATTERN.test(vehicle)) {
      set_error("vehicle_number", "Enter a valid vehicle number (e.g. TN 38 AB 1234).");
    }
    if (total_val !== null && (Number.isNaN(total_val) || total_val < 0)) {
      set_error("total_value", "Total value cannot be negative.");
    }
  } else {
    // Custom Key / Value Entry
    const seen = new Set();
    let valid_count = 0;
    (form_data.custom_rows || []).forEach((row_item, idx) => {
      const clean_key = String(row_item.field_key || "").trim();
      const clean_val = String(row_item.field_value ?? "").trim();
      if (!clean_key && clean_val) {
        set_error(`custom_rows.${idx}.field_key`, "Field name is required for this value.");
        return;
      }
      if (!clean_key) return;
      if (seen.has(clean_key.toLowerCase())) {
        set_error(`custom_rows.${idx}.field_key`, `Duplicate key "${clean_key}".`);
        return;
      }
      seen.add(clean_key.toLowerCase());
      valid_count += 1;
    });
    if (valid_count === 0 && Object.keys(errors).length === 0) {
      set_error("custom_rows.0.field_key", "Add at least one key/value field.");
    }
  }

  const error_list = Object.values(errors);
  return {
    field_errors: errors,
    error_list,
    first_error: error_list[0] || "",
    is_valid: error_list.length === 0,
  };
};
