/**
 * Document library and lifecycle API service.
 * Process: search, fetch, save, and export documents via REST or mocks.
 */
import { api_client, should_use_mock_api } from "./api";
import {
  mock_get_document,
  mock_save_document,
  mock_search_documents,
  mock_set_review_status,
  mock_update_extracted_fields,
  mock_get_validation_queue,
} from "./mock/mockAdapters";
import { download_text_file, logInfo } from "../utils/common";

/**
 * Search documents with optional filters.
 */
export const search_documents = async (filter_options) => {
  if (should_use_mock_api()) {
    return mock_search_documents(filter_options);
  }
  const response_data = await api_client.get("/documents", { params: filter_options });
  return response_data.data;
};

/**
 * Fetch a single document by opaque id.
 */
export const get_document_by_id = async (document_id) => {
  if (should_use_mock_api()) {
    return mock_get_document(document_id);
  }
  const response_data = await api_client.get(`/documents/${document_id}`);
  return response_data.data;
};

/**
 * Persist a newly scanned document.
 */
export const save_document = async (document_payload) => {
  if (should_use_mock_api()) {
    return mock_save_document(document_payload);
  }
  const response_data = await api_client.post("/documents", document_payload);
  return response_data.data;
};

/**
 * Update extracted OCR fields after manual correction.
 */
export const update_extracted_fields = async (document_id, field_values) => {
  if (should_use_mock_api()) {
    return mock_update_extracted_fields(document_id, field_values);
  }
  const response_data = await api_client.patch(`/documents/${document_id}/fields`, field_values);
  return response_data.data;
};

/**
 * Update plain OCR text after reviewer edits (no key/value JSON mapping).
 */
export const update_extracted_text = async (document_id, extracted_text) => {
  if (should_use_mock_api()) {
    return mock_update_extracted_fields(document_id, {
      __extracted_text: extracted_text,
    });
  }
  const response_data = await api_client.patch(`/documents/${document_id}/text`, {
    extracted_text,
  });
  return response_data.data;
};

/**
 * Approve or reject a document in the validation queue.
 */
export const set_document_review_status = async (document_id, review_status, review_notes) => {
  if (should_use_mock_api()) {
    return mock_set_review_status(document_id, review_status, review_notes);
  }
  const response_data = await api_client.post(`/documents/${document_id}/review`, {
    review_status,
    review_notes,
  });
  return response_data.data;
};

/**
 * Load documents awaiting validation.
 */
export const get_validation_queue = async () => {
  if (should_use_mock_api()) {
    return mock_get_validation_queue();
  }
  const response_data = await api_client.get("/documents/validation-queue");
  return response_data.data;
};

/**
 * Export document payload as JSON download.
 */
export const export_document_json = (document_data) => {
  download_text_file(
    `${document_data.reference_number || "document"}.json`,
    JSON.stringify(document_data, null, 2),
    "application/json"
  );
  logInfo("Document exported as JSON");
};

/**
 * Export a simple CSV/Excel-compatible sheet for a document list.
 */
export const export_documents_excel = (document_list) => {
  const header_row = "Reference,Title,Category,Department,Status,Confidence,Scan Date";
  const body_rows = document_list.map((item) =>
    [
      item.reference_number,
      `"${item.document_title}"`,
      item.category_name,
      item.department_name,
      item.processing_status,
      item.ocr_confidence,
      item.scan_date,
    ].join(",")
  );
  download_text_file(
    "smartscanner_documents.csv",
    [header_row, ...body_rows].join("\n"),
    "text/csv"
  );
  logInfo("Document list exported as CSV/Excel");
};

/**
 * Generate a printable PDF via the browser print dialog (mock PDF path).
 */
export const generate_document_pdf = (document_data) => {
  const print_window = window.open("", "_blank", "width=900,height=700");
  if (!print_window) {
    return;
  }
  print_window.document.write(`
    <html>
      <head><title>${document_data.reference_number} PDF</title></head>
      <body style="font-family: IBM Plex Sans, Arial; padding: 32px;">
        <h1>SmartScanner Document</h1>
        <p><strong>Reference:</strong> ${document_data.reference_number}</p>
        <p><strong>Title:</strong> ${document_data.document_title}</p>
        <p><strong>Category:</strong> ${document_data.category_name}</p>
        <p><strong>Department:</strong> ${document_data.department_name}</p>
        <p><strong>Status:</strong> ${document_data.processing_status}</p>
        <h2>Extracted Fields</h2>
        <pre>${JSON.stringify(document_data.extracted_fields || {}, null, 2)}</pre>
      </body>
    </html>
  `);
  print_window.document.close();
  print_window.focus();
  print_window.print();
  logInfo("PDF generation triggered via print dialog");
};
