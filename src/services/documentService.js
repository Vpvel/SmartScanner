/**
 * Document library and lifecycle API service.
 * Process: persist and retrieve documents from local D-drive storage via the
 * scanner bridge (:3920), falling back to REST or mocks if unavailable.
 */
import { api_client, should_use_mock_api } from "./api";
import {
  delete_local_document,
  get_local_document,
  is_bridge_unreachable_error,
  list_local_documents,
  save_local_document,
  update_local_document,
} from "./localStorageService";
import {
  mock_delete_document,
  mock_get_document,
  mock_save_document,
  mock_search_documents,
  mock_set_review_status,
  mock_update_extracted_fields,
  mock_get_validation_queue,
} from "./mock/mockAdapters";
import { download_text_file, logError, logInfo } from "../utils/common";

/**
 * Search documents with optional filters (local D-drive first).
 */
export const search_documents = async (filter_options = {}) => {
  try {
    return await list_local_documents(filter_options);
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      logError("Local storage search failed", { error_message: error_data.message });
      throw error_data;
    }
    if (should_use_mock_api()) {
      const mock_result = await mock_search_documents(filter_options);
      return { ...mock_result, using_mock: true };
    }
    const response_data = await api_client.get("/documents", { params: filter_options });
    return response_data.data;
  }
};

/**
 * Fetch a single document by opaque id (hydrates page images from D: drive).
 */
export const get_document_by_id = async (document_id) => {
  try {
    return await get_local_document(document_id);
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      logError("Local storage fetch failed", { error_message: error_data.message });
      throw error_data;
    }
    if (should_use_mock_api()) {
      return mock_get_document(document_id);
    }
    const response_data = await api_client.get(`/documents/${document_id}`);
    return response_data.data;
  }
};

/**
 * Persist a newly scanned document or manual entry to D: drive.
 */
export const save_document = async (document_payload) => {
  try {
    return await save_local_document(document_payload);
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      logError("Local storage save failed", { error_message: error_data.message });
      throw error_data;
    }
    if (should_use_mock_api()) {
      const saved = await mock_save_document(document_payload);
      return { ...saved, using_mock: true };
    }
    const response_data = await api_client.post("/documents", document_payload);
    return response_data.data;
  }
};

/**
 * Update extracted OCR fields / JSON after manual correction.
 */
export const update_extracted_fields = async (document_id, field_values) => {
  try {
    return await update_local_document(document_id, field_values);
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      logError("Local storage field update failed", { error_message: error_data.message });
      throw error_data;
    }
    if (should_use_mock_api()) {
      return mock_update_extracted_fields(document_id, field_values);
    }
    const response_data = await api_client.patch(`/documents/${document_id}/fields`, field_values);
    return response_data.data;
  }
};

/**
 * Update plain OCR text after reviewer edits.
 */
export const update_extracted_text = async (document_id, extracted_text) => {
  try {
    return await update_local_document(document_id, {
      __extracted_text: extracted_text,
    });
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      logError("Local storage text update failed", { error_message: error_data.message });
      throw error_data;
    }
    if (should_use_mock_api()) {
      return mock_update_extracted_fields(document_id, {
        __extracted_text: extracted_text,
      });
    }
    const response_data = await api_client.patch(`/documents/${document_id}/text`, {
      extracted_text,
    });
    return response_data.data;
  }
};

/**
 * Approve or reject a document in the validation queue.
 */
export const set_document_review_status = async (document_id, review_status, review_notes = "") => {
  try {
    const existing_doc = await get_local_document(document_id);
    const next_errors =
      review_status === "rejected" && review_notes
        ? [review_notes]
        : existing_doc.validation_errors || [];
    return await update_local_document(document_id, {
      processing_status: review_status,
      validation_errors: next_errors,
      audit_history: [
        ...(existing_doc.audit_history || []),
        {
          event_time: new Date().toLocaleString(),
          event_text: `Document ${review_status}${review_notes ? ` — ${review_notes}` : ""}`,
        },
      ],
    });
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      logError("Local storage review update failed", { error_message: error_data.message });
      throw error_data;
    }
    if (should_use_mock_api()) {
      return mock_set_review_status(document_id, review_status, review_notes);
    }
    const response_data = await api_client.post(`/documents/${document_id}/review`, {
      review_status,
      review_notes,
    });
    return response_data.data;
  }
};

/**
 * Delete a document from local D-drive storage.
 */
export const delete_document = async (document_id) => {
  try {
    return await delete_local_document(document_id);
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      logError("Local storage delete failed", { error_message: error_data.message });
      throw error_data;
    }
    if (should_use_mock_api()) {
      return mock_delete_document(document_id);
    }
    const response_data = await api_client.delete(`/documents/${document_id}`);
    return response_data.data;
  }
};

/**
 * Load documents awaiting validation.
 */
export const get_validation_queue = async () => {
  try {
    const result = await list_local_documents({});
    return (result.documents || []).filter((item) =>
      ["pending_validation", "rejected"].includes(item.processing_status)
    );
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      logError("Local storage queue fetch failed", { error_message: error_data.message });
      throw error_data;
    }
    if (should_use_mock_api()) {
      return mock_get_validation_queue();
    }
    const response_data = await api_client.get("/documents/validation-queue");
    return response_data.data;
  }
};

/**
 * Escape a value safely for CSV export.
 */
const escape_csv_value = (raw_value) => {
  const string_value = String(raw_value ?? "");
  return `"${string_value.replace(/"/g, '""')}"`;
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
  const header_row = "Reference,Title,Category,Source,Department,Status,Confidence,Scan Date,Storage Path";
  const body_rows = document_list.map((item) =>
    [
      escape_csv_value(item.reference_number),
      escape_csv_value(item.document_title),
      escape_csv_value(item.category_name),
      escape_csv_value(item.entry_source || "scan"),
      escape_csv_value(item.department_name),
      escape_csv_value(item.processing_status),
      escape_csv_value(item.ocr_confidence),
      escape_csv_value(item.scan_date),
      escape_csv_value(item.storage_path || ""),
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
