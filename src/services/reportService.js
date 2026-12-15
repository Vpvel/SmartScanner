/**
 * Reports and analytics API service.
 * Process: fetch dashboard/report datasets and export them as CSV or PDF.
 */
import { api_client, should_use_mock_api } from "./api";
import { get_local_reports, is_bridge_unreachable_error } from "./localStorageService";
import { mock_get_dashboard, mock_get_reports } from "./mock/mockAdapters";
import { download_text_file, logInfo } from "../utils/common";

/**
 * Load dashboard KPI and chart datasets (from D-drive storage when bridge online).
 */
export const get_dashboard_data = async () => {
  try {
    return await get_local_reports();
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      throw error_data;
    }
    if (should_use_mock_api()) {
      return mock_get_dashboard();
    }
    const response_data = await api_client.get("/reports/dashboard");
    return response_data.data;
  }
};

/**
 * Load analytics datasets for the reports page (from D-drive storage when bridge online).
 */
export const get_report_data = async () => {
  try {
    return await get_local_reports();
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      throw error_data;
    }
    if (should_use_mock_api()) {
      return mock_get_reports();
    }
    const response_data = await api_client.get("/reports/analytics");
    return response_data.data;
  }
};

/**
 * Export analytics summary as CSV/Excel.
 */
export const export_reports_excel = (report_data) => {
  const lines = [
    "Metric,Value",
    `OCR Success Rate,${report_data.ocr_success_rate}`,
    `Validation Pending,${report_data.validation_pending_count}`,
    `Avg Processing Seconds,${report_data.avg_processing_seconds}`,
    "",
    "Category,Count",
    ...report_data.category_distribution.map(
      (item) => `${item.category_name},${item.document_count}`
    ),
  ];
  download_text_file("smartscanner_reports.csv", lines.join("\n"), "text/csv");
  logInfo("Reports exported as CSV/Excel");
};

/**
 * Export analytics summary via browser print-to-PDF.
 */
export const export_reports_pdf = (report_data) => {
  const print_window = window.open("", "_blank", "width=900,height=700");
  if (!print_window) {
    return;
  }
  print_window.document.write(`
    <html>
      <head><title>SmartScanner Reports</title></head>
      <body style="font-family: IBM Plex Sans, Arial; padding: 32px;">
        <h1>SmartScanner Analytics</h1>
        <p>OCR Success Rate: ${report_data.ocr_success_rate}%</p>
        <p>Validation Pending: ${report_data.validation_pending_count}</p>
        <p>Avg Processing Time: ${report_data.avg_processing_seconds}s</p>
        <h2>Category Distribution</h2>
        <ul>
          ${report_data.category_distribution
            .map((item) => `<li>${item.category_name}: ${item.document_count}</li>`)
            .join("")}
        </ul>
      </body>
    </html>
  `);
  print_window.document.close();
  print_window.focus();
  print_window.print();
  logInfo("Reports PDF export triggered");
};
