/**
 * Configurable OCR document templates for SmartScanner.
 * Process: define category metadata and field schemas so UI components
 * render extraction forms dynamically without hardcoding fields.
 */

// Shared field-type vocabulary used by the template editor
export const field_type_options = [
  { value_key: "text", label_text: "Text" },
  { value_key: "number", label_text: "Number" },
  { value_key: "currency", label_text: "Currency" },
  { value_key: "date", label_text: "Date" },
  { value_key: "email", label_text: "Email" },
  { value_key: "gstin", label_text: "GSTIN" },
];

/**
 * Default document category templates with extraction fields.
 */
export const sample_templates = [
  {
    template_id: "tpl_purchase_invoice",
    category_key: "purchase_invoice",
    category_name: "Purchase Invoice",
    description_text: "Vendor invoices with GST and PO references",
    department_default: "Accounts Payable",
    is_active: true,
    field_definitions: [
      { field_key: "invoice_number", field_label: "Invoice Number", field_type: "text", is_mandatory: true, validation_rule: "required|min:3" },
      { field_key: "invoice_date", field_label: "Invoice Date", field_type: "date", is_mandatory: true, validation_rule: "required|date" },
      { field_key: "vendor_name", field_label: "Vendor Name", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "gstin", field_label: "GSTIN", field_type: "gstin", is_mandatory: true, validation_rule: "required|gstin" },
      { field_key: "po_number", field_label: "PO Number", field_type: "text", is_mandatory: false, validation_rule: "optional" },
      { field_key: "subtotal", field_label: "Subtotal", field_type: "currency", is_mandatory: true, validation_rule: "required|number" },
      { field_key: "gst_amount", field_label: "GST Amount", field_type: "currency", is_mandatory: true, validation_rule: "required|number" },
      { field_key: "total_amount", field_label: "Total Amount", field_type: "currency", is_mandatory: true, validation_rule: "required|number" },
    ],
  },
  {
    template_id: "tpl_purchase_order",
    category_key: "purchase_order",
    category_name: "Purchase Order",
    description_text: "Internal purchase orders and vendor commitments",
    department_default: "Procurement",
    is_active: true,
    field_definitions: [
      { field_key: "po_number", field_label: "PO Number", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "po_date", field_label: "PO Date", field_type: "date", is_mandatory: true, validation_rule: "required|date" },
      { field_key: "vendor_name", field_label: "Vendor Name", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "delivery_date", field_label: "Expected Delivery", field_type: "date", is_mandatory: false, validation_rule: "date" },
      { field_key: "total_amount", field_label: "Total Amount", field_type: "currency", is_mandatory: true, validation_rule: "required|number" },
      { field_key: "buyer_name", field_label: "Buyer Name", field_type: "text", is_mandatory: true, validation_rule: "required" },
    ],
  },
  {
    template_id: "tpl_delivery_challan",
    category_key: "delivery_challan",
    category_name: "Delivery Challan",
    description_text: "Goods delivery notes and transport challans",
    department_default: "Warehouse",
    is_active: true,
    field_definitions: [
      { field_key: "challan_number", field_label: "Challan Number", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "challan_date", field_label: "Challan Date", field_type: "date", is_mandatory: true, validation_rule: "required|date" },
      { field_key: "consignee_name", field_label: "Consignee Name", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "vehicle_number", field_label: "Vehicle Number", field_type: "text", is_mandatory: false, validation_rule: "optional" },
      { field_key: "item_count", field_label: "Item Count", field_type: "number", is_mandatory: true, validation_rule: "required|number" },
    ],
  },
  {
    template_id: "tpl_employee_id",
    category_key: "employee_id_card",
    category_name: "Employee ID Card",
    description_text: "Employee identity cards for onboarding and access",
    department_default: "Human Resources",
    is_active: true,
    field_definitions: [
      { field_key: "employee_code", field_label: "Employee Code", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "employee_name", field_label: "Employee Name", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "department_name", field_label: "Department", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "designation", field_label: "Designation", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "valid_until", field_label: "Valid Until", field_type: "date", is_mandatory: false, validation_rule: "date" },
    ],
  },
  {
    template_id: "tpl_bank_statement",
    category_key: "bank_statement",
    category_name: "Bank Statement",
    description_text: "Bank account statements for reconciliation",
    department_default: "Finance",
    is_active: true,
    field_definitions: [
      { field_key: "account_number", field_label: "Account Number", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "bank_name", field_label: "Bank Name", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "statement_period", field_label: "Statement Period", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "opening_balance", field_label: "Opening Balance", field_type: "currency", is_mandatory: true, validation_rule: "required|number" },
      { field_key: "closing_balance", field_label: "Closing Balance", field_type: "currency", is_mandatory: true, validation_rule: "required|number" },
    ],
  },
  {
    template_id: "tpl_quality_inspection",
    category_key: "quality_inspection_report",
    category_name: "Quality Inspection Report",
    description_text: "QA inspection reports for manufacturing lots",
    department_default: "Quality Assurance",
    is_active: true,
    field_definitions: [
      { field_key: "report_number", field_label: "Report Number", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "inspection_date", field_label: "Inspection Date", field_type: "date", is_mandatory: true, validation_rule: "required|date" },
      { field_key: "lot_number", field_label: "Lot Number", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "inspector_name", field_label: "Inspector Name", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "result_status", field_label: "Result Status", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "defect_count", field_label: "Defect Count", field_type: "number", is_mandatory: false, validation_rule: "number" },
    ],
  },
  {
    template_id: "tpl_general_office",
    category_key: "general_office_documents",
    category_name: "General Office Documents",
    description_text: "Catch-all template for miscellaneous office paperwork",
    department_default: "Administration",
    is_active: true,
    field_definitions: [
      { field_key: "document_title", field_label: "Document Title", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "document_date", field_label: "Document Date", field_type: "date", is_mandatory: false, validation_rule: "date" },
      { field_key: "reference_number", field_label: "Reference Number", field_type: "text", is_mandatory: false, validation_rule: "optional" },
      { field_key: "summary_notes", field_label: "Summary Notes", field_type: "text", is_mandatory: false, validation_rule: "optional" },
    ],
  },
  {
    template_id: "tpl_issuance_surrender",
    category_key: "issuance_surrender_form",
    category_name: "Issuance / Surrender Form",
    description_text: "Asset issuance and surrender forms for IT / production equipment",
    department_default: "Production",
    is_active: true,
    field_definitions: [
      { field_key: "employee_name", field_label: "Name", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "department_name", field_label: "Department", field_type: "text", is_mandatory: true, validation_rule: "required" },
      { field_key: "model_name", field_label: "Model", field_type: "text", is_mandatory: false, validation_rule: "optional" },
      { field_key: "cpu_details", field_label: "CPU Details", field_type: "text", is_mandatory: false, validation_rule: "optional" },
      { field_key: "ram_details", field_label: "RAM", field_type: "text", is_mandatory: false, validation_rule: "optional" },
      { field_key: "storage_details", field_label: "Storage", field_type: "text", is_mandatory: false, validation_rule: "optional" },
      { field_key: "serial_number", field_label: "Serial Number", field_type: "text", is_mandatory: false, validation_rule: "optional" },
      { field_key: "asset_tag", field_label: "Asset Tag", field_type: "text", is_mandatory: false, validation_rule: "optional" },
      { field_key: "date_value", field_label: "Date", field_type: "date", is_mandatory: false, validation_rule: "date" },
    ],
  },
];

/**
 * Look up a template by category key.
 * @param {string} category_key - Category identifier
 * @returns {object|undefined}
 */
export const get_template_by_category = (category_key) =>
  sample_templates.find((template_item) => template_item.category_key === category_key);
