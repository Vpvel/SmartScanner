/**
 * Empty seed data for SmartScanner.
 * Process: start with cleared documents/KPIs/charts so the UI only shows
 * real scans and activity created during the current session.
 */

import { sample_templates } from "./sampleTemplates";

/**
 * KPI summary — zeros until real documents are scanned.
 */
export const dashboard_kpi_data = {
  total_documents_scanned: 0,
  total_pages_scanned: 0,
  ocr_processed: 0,
  pending_validation: 0,
  approved_documents: 0,
  failed_processing: 0,
};

/**
 * Daily scanning activity starts empty.
 */
export const daily_scan_activity = [];

/**
 * Monthly scanning volume starts empty.
 */
export const monthly_scan_volume = [];

/**
 * Document category distribution starts at zero for each template.
 */
export const category_distribution = sample_templates.map((template_item) => ({
  category_name: template_item.category_name,
  document_count: 0,
}));

/**
 * OCR processing status breakdown starts empty.
 */
export const ocr_status_distribution = [
  { status_name: "Approved", status_count: 0 },
  { status_name: "Pending", status_count: 0 },
  { status_name: "Processing", status_count: 0 },
  { status_name: "Failed", status_count: 0 },
  { status_name: "Rejected", status_count: 0 },
];

/**
 * Department-wise document volume starts empty.
 */
export const department_volume = [];

/**
 * Recent activity feed starts empty.
 */
export const latest_activities = [];

/**
 * Document library starts empty — no static sample records.
 */
export const sample_documents = [];

/**
 * OCR processing history starts empty.
 */
export const ocr_processing_history = [];

/**
 * Scanner devices — kept empty here; live bridge supplies real devices.
 * Mock fallback still provides devices inside mockAdapters when needed.
 */
export const scanner_devices = [];
