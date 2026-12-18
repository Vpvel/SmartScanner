/**
 * Shared document category and local D-drive folder definitions.
 * Process: keep category keys, labels, and Windows folder names aligned
 * across New Scan, Batch Scanning, Manual Entry, Document Library, and Settings.
 */

export const LOCAL_STORAGE_ROOT = "D:\\SKM OCR Smart Scanner";

export const DOCUMENT_CATEGORIES = [
  {
    category_key: "vehicle_entry",
    category_name: "Vehicle Entry & Registration",
    folder_name: "Vehicle Entry & Registration",
    description_text: "Gate entry logs (SGE-xxxx) for Inward, Outward, and Visit vehicles",
    default_department: "Security / Gate",
  },
  {
    category_key: "material_inwards",
    category_name: "Material Inwards",
    folder_name: "Material Inwards",
    description_text: "Incoming materials, supplier bills, DC/invoices, and GRN scans",
    default_department: "Stores / Inward",
  },
  {
    category_key: "returnable_gate_pass",
    category_name: "Returnable Gate Pass",
    folder_name: "Returnable Gate Pass",
    description_text: "Returnable movement requests, approvals, and due/overdue return tracking",
    default_department: "Stores / Dispatch",
  },
  {
    category_key: "egg_purchasing",
    category_name: "Egg Purchasing",
    folder_name: "Egg Purchasing",
    description_text: "Egg inward entries, supplier vehicles, procurement bills, and weight slips",
    default_department: "Egg Receiving Team",
  },
  {
    category_key: "material_outwards_non_returnable",
    category_name: "Material Outwards - Non-Returnable",
    folder_name: "Material Outwards - Non-Returnable",
    description_text: "Outgoing non-returnable gate passes and dispatch challans",
    default_department: "Dispatch / Outward",
  },
  {
    category_key: "eway_bill",
    category_name: "E-Way Bills",
    folder_name: "E-Way Bills",
    description_text: "GST E-Way Bills, transporter slips, HSN & consignment details",
    default_department: "Accounts / Logistics",
  },
  {
    category_key: "manual_entries",
    category_name: "Manual Entries",
    folder_name: "Manual Entries",
    description_text: "Custom manually entered records with free-form key/value fields",
    default_department: "Manual Entry",
  },
];

/**
 * Look up category metadata by key.
 */
export const get_category_meta = (category_key) =>
  DOCUMENT_CATEGORIES.find((item) => item.category_key === category_key) ||
  DOCUMENT_CATEGORIES[0];

/**
 * Build the expected local Windows folder path for a category (with optional YYYY-MM-DD subfolder).
 */
export const get_category_folder_path = (
  category_key,
  storage_root = LOCAL_STORAGE_ROOT,
  date_folder = ""
) => {
  const category_meta = get_category_meta(category_key);
  const trimmed_root = String(storage_root || LOCAL_STORAGE_ROOT).replace(/[\\/]+$/, "");
  const clean_date = String(date_folder || "").trim();
  return clean_date
    ? `${trimmed_root}\\${category_meta.folder_name}\\${clean_date}`
    : `${trimmed_root}\\${category_meta.folder_name}`;
};
