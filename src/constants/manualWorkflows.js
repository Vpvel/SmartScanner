/**
 * Workflow definitions matching the 4-process gate/inward reference image
 * plus the custom free-form Manual Entries option.
 * Process: centralize step checklists, color themes, dropdown choices, and
 * JSON snapshot builders so ManualEntry, Library, and Dashboard stay aligned.
 */

export const MANUAL_WORKFLOW_TABS = [
  {
    key: "vehicle_entry",
    number_label: "1",
    title: "Vehicle Entry & Registration",
    short_title: "Vehicle Entry",
    category_key: "vehicle_entry",
    reference_prefix: "SGE",
    header_class: "from-blue-600 to-blue-700",
    badge_class: "bg-blue-50 text-blue-700 ring-blue-200",
    active_ring_class: "ring-2 ring-blue-500 border-blue-500",
    dot_class: "bg-blue-600 text-white",
    steps: [
      "Capture vehicle, driver & purpose",
      "Select movement type (Inward / Outward / Visit)",
      "Capture photo & documents (if required)",
      "Generate unique Gate Entry No. (SGE-xxxx)",
      "Route to department for verification",
      "Update entry status (Registered / Awaiting Approval)",
      "Proceed with inward / outward process",
    ],
  },
  {
    key: "material_inwards",
    number_label: "2",
    title: "Material Inward",
    short_title: "Material Inward",
    category_key: "material_inwards",
    reference_prefix: "MIN",
    header_class: "from-emerald-600 to-green-700",
    badge_class: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    active_ring_class: "ring-2 ring-emerald-500 border-emerald-500",
    dot_class: "bg-emerald-600 text-white",
    steps: [
      "Create Material Inward entry",
      "Select supplier & enter DC/Invoice",
      "Add material details, quantity & packages",
      "Upload DC/Invoice (optional)",
      "Stores team verifies & confirms receipt",
      "Record exit time and close transaction",
    ],
  },
  {
    key: "returnable_gate_pass",
    number_label: "3",
    title: "Returnable Gate Pass",
    short_title: "Returnable Pass",
    category_key: "returnable_gate_pass",
    reference_prefix: "RGP",
    header_class: "from-orange-500 to-amber-600",
    badge_class: "bg-orange-50 text-orange-700 ring-orange-200",
    active_ring_class: "ring-2 ring-orange-500 border-orange-500",
    dot_class: "bg-orange-500 text-white",
    steps: [
      "Create returnable movement request",
      "Enter material, quantity & purpose",
      "Set expected return date",
      "Department approval (digital)",
      "Record outward movement",
      "Track return status (Returned / Partial / Overdue)",
      "Auto alerts for due / overdue returns",
    ],
  },
  {
    key: "egg_purchasing",
    number_label: "4",
    title: "Egg Inward",
    short_title: "Egg Inward",
    category_key: "egg_purchasing",
    reference_prefix: "EGI",
    header_class: "from-purple-600 to-violet-700",
    badge_class: "bg-purple-50 text-purple-700 ring-purple-200",
    active_ring_class: "ring-2 ring-purple-500 border-purple-500",
    dot_class: "bg-purple-600 text-white",
    steps: [
      "Register egg supplier vehicle",
      "Capture supplier, vehicle & driver details",
      "Enter expected / inward quantity",
      "Forward to Egg Receiving team for verification",
      "Update receiving confirmation",
      "Record exit time & close entry",
    ],
  },
  {
    key: "manual_entries",
    number_label: "+",
    title: "Custom Key / Value Entry",
    short_title: "Custom Entry",
    category_key: "manual_entries",
    reference_prefix: "MAN",
    header_class: "from-slate-600 to-slate-700",
    badge_class: "bg-slate-100 text-slate-700 ring-slate-200",
    active_ring_class: "ring-2 ring-slate-500 border-slate-500",
    dot_class: "bg-slate-700 text-white",
    steps: [
      "Choose target category folder on D: drive",
      "Enter custom free-form key/value fields",
      "Preview ocr.json and save locally",
    ],
  },
];

export const MOVEMENT_TYPE_OPTIONS = ["Inward", "Outward", "Visit"];

export const DEPARTMENT_OPTIONS = [
  "Stores / Inward",
  "Dispatch / Outward",
  "Egg Receiving Team",
  "Production",
  "Maintenance",
  "Quality Assurance",
  "Security / Gate",
  "Procurement",
  "Administration",
  "Accounts",
];

export const UNIT_OPTIONS = ["Nos", "Kg", "Bags", "Boxes", "Trays", "Pallets", "Litres", "Sets", "Meters"];

export const EGG_TYPE_OPTIONS = [
  "Table Eggs - White",
  "Table Eggs - Brown",
  "Hatching Eggs",
  "Cracked / Commercial",
  "Other",
];

export const get_today_iso_date = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const get_now_datetime_local = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
};

/**
 * Convert an uploaded File (image) into a data URL page object for D-drive storage.
 */
export const file_to_page_object = (file_object) =>
  new Promise((resolve_fn, reject_fn) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve_fn({
        page_id: `ATT-${Date.now().toString(36).toUpperCase()}`,
        image_url: String(reader.result || ""),
        scanned_at: new Date().toISOString(),
        source: "manual_upload",
        original_name: file_object.name,
      });
    };
    reader.onerror = () => reject_fn(new Error("Failed to read attachment file"));
    reader.readAsDataURL(file_object);
  });

/**
 * Compute highlighted step index (0-based) for each workflow from current status.
 */
export const get_workflow_active_step = (workflow_key, status_key = "") => {
  const status = String(status_key || "").toLowerCase();
  if (workflow_key === "vehicle_entry") {
    if (status === "closed") return 6;
    if (status === "registered" || status === "approved") return 5;
    if (status === "awaiting_approval") return 4;
    return 0;
  }
  if (workflow_key === "material_inwards") {
    if (status === "closed") return 5;
    if (status === "verified" || status === "approved") return 4;
    if (status === "pending_verification") return 3;
    return 0;
  }
  if (workflow_key === "returnable_gate_pass") {
    if (status === "returned" || status === "closed") return 6;
    if (status === "partial" || status === "overdue") return 5;
    if (status === "outward_recorded") return 4;
    if (status === "approved") return 3;
    if (status === "awaiting_approval") return 2;
    return 0;
  }
  if (workflow_key === "egg_purchasing") {
    if (status === "closed") return 5;
    if (status === "verified" || status === "approved") return 4;
    if (status === "pending_verification") return 3;
    return 0;
  }
  return 0;
};

/**
 * Build flat OCR-style JSON, table rows, and plain text from a workflow object.
 */
export const build_snapshot_from_fields = (field_pairs = {}) => {
  const clean_json = {};
  const table_rows = [];
  const lines = [];

  Object.entries(field_pairs).forEach(([key_name, raw_value]) => {
    if (raw_value === undefined || raw_value === null) {
      return;
    }
    if (Array.isArray(raw_value)) {
      if (raw_value.length === 0) {
        return;
      }
      const summary = raw_value
        .map((row_item) =>
          Object.entries(row_item)
            .filter(([, val]) => String(val ?? "").trim() !== "")
            .map(([k, val]) => `${k}: ${val}`)
            .join(", ")
        )
        .filter(Boolean)
        .join(" | ");
      if (!summary) {
        return;
      }
      clean_json[key_name] = raw_value;
      table_rows.push({ description: key_name, details: summary });
      lines.push(`${key_name}: ${summary}`);
      return;
    }
    const text_value = String(raw_value).trim();
    if (!text_value) {
      return;
    }
    clean_json[key_name] = text_value;
    table_rows.push({ description: key_name, details: text_value });
    lines.push(`${key_name}: ${text_value}`);
  });

  return {
    ocr_json: clean_json,
    ocr_table: table_rows,
    extracted_text: lines.join("\n"),
  };
};
