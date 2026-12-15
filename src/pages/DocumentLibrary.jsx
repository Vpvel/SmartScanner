/**
 * DocumentLibrary — searchable document management interface.
 * Process: filter documents, open detail/audit modal, download originals,
 * PDFs, OCR JSON, and Excel exports without storing sensitive data locally.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Download, Eye, FileJson, FileText, Search } from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import StatusBadge from "../components/common/StatusBadge";
import LoadingSpinner from "../components/common/LoadingSpinner";
import EmptyState from "../components/common/EmptyState";
import Modal from "../components/common/Modal";
import {
  export_document_json,
  export_documents_excel,
  generate_document_pdf,
  search_documents,
} from "../services/documentService";
import { useAppContext } from "../context/AppContext";
import { logError } from "../utils/common";

export default function DocumentLibrary() {
  const { show_toast } = useAppContext();
  const [is_loading, set_is_loading] = useState(true);
  const [document_list, set_document_list] = useState([]);
  const [selected_document, set_selected_document] = useState(null);
  const [filter_options, set_filter_options] = useState({
    search_text: "",
    department_name: "",
    processing_status: "",
    date_from: "",
    date_to: "",
  });

  /**
   * Load documents using the current filter set.
   */
  const load_documents = async (next_filters = filter_options) => {
    set_is_loading(true);
    try {
      const response_data = await search_documents(next_filters);
      set_document_list(response_data.documents);
    } catch (error_data) {
      logError("Document library search failed", { error_message: error_data.message });
      show_toast("Failed to load documents", "error");
    } finally {
      set_is_loading(false);
    }
  };

  useEffect(() => {
    load_documents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Department options come from real scanned documents only
  const department_options = [...new Set(document_list.map((item) => item.department_name).filter(Boolean))];

  return (
    <div>
      <PageHeader
        title_text="Document Library"
        subtitle_text="Search, filter, preview, and export scanned documents"
        actions_slot={
          <Button
            variant="secondary"
            icon={Download}
            onClick={() => {
              export_documents_excel(document_list);
              show_toast("Excel export downloaded", "success");
            }}
          >
            Export Excel
          </Button>
        }
      />

      {/* Filters */}
      <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
          <div className="relative xl:col-span-2">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-sm"
              placeholder="Search reference or title"
              value={filter_options.search_text}
              onChange={(event) =>
                set_filter_options((previous_filters) => ({
                  ...previous_filters,
                  search_text: event.target.value,
                }))
              }
            />
          </div>
          <select
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={filter_options.department_name}
            onChange={(event) =>
              set_filter_options((previous_filters) => ({
                ...previous_filters,
                department_name: event.target.value,
              }))
            }
          >
            <option value="">All departments</option>
            {department_options.map((department_name) => (
              <option key={department_name} value={department_name}>
                {department_name}
              </option>
            ))}
          </select>
          <select
            className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={filter_options.processing_status}
            onChange={(event) =>
              set_filter_options((previous_filters) => ({
                ...previous_filters,
                processing_status: event.target.value,
              }))
            }
          >
            <option value="">All statuses</option>
            {["scanned", "ocr_processing", "pending_validation", "approved", "rejected", "failed"].map((status_key) => (
              <option key={status_key} value={status_key}>
                {status_key}
              </option>
            ))}
          </select>
          <div className="flex gap-2 xl:col-span-6">
            <input
              type="date"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              value={filter_options.date_from}
              onChange={(event) =>
                set_filter_options((previous_filters) => ({
                  ...previous_filters,
                  date_from: event.target.value,
                }))
              }
            />
            <input
              type="date"
              className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              value={filter_options.date_to}
              onChange={(event) =>
                set_filter_options((previous_filters) => ({
                  ...previous_filters,
                  date_to: event.target.value,
                }))
              }
            />
            <Button onClick={() => load_documents(filter_options)}>Apply Filters</Button>
          </div>
        </div>
      </section>

      {is_loading ? (
        <LoadingSpinner message_text="Loading documents..." />
      ) : document_list.length === 0 ? (
        <EmptyState
          icon={FileText}
          title_text="No documents found"
          message_text="Try adjusting filters or scan a new document."
          action_slot={
            <Link to="/new-scan">
              <Button>Go to New Scan</Button>
            </Link>
          }
        />
      ) : (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Scan Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {document_list.map((document_item) => (
                  <tr key={document_item.document_id} className="border-t border-slate-100">
                    <td className="px-4 py-3 font-medium text-slate-800">{document_item.reference_number}</td>
                    <td className="px-4 py-3 text-slate-600">{document_item.document_title}</td>
                    <td className="px-4 py-3 text-slate-600">{document_item.department_name}</td>
                    <td className="px-4 py-3 text-slate-600">{new Date(document_item.scan_date).toLocaleString()}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status_key={document_item.processing_status} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Button size="sm" variant="ghost" icon={Eye} onClick={() => set_selected_document(document_item)}>
                          View
                        </Button>
                        <Link to={`/ocr-review/${document_item.document_id}`}>
                          <Button size="sm" variant="ghost">OCR</Button>
                        </Link>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={FileJson}
                          onClick={() => {
                            export_document_json(document_item);
                            show_toast("JSON downloaded", "success");
                          }}
                        >
                          JSON
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={Download}
                          onClick={() => {
                            generate_document_pdf(document_item);
                            show_toast("PDF preview opened", "success");
                          }}
                        >
                          PDF
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <Modal
        is_open={Boolean(selected_document)}
        title_text={selected_document?.reference_number || "Document"}
        on_close={() => set_selected_document(null)}
        width_class="max-w-2xl"
        footer_slot={
          <Button variant="secondary" onClick={() => set_selected_document(null)}>
            Close
          </Button>
        }
      >
        {selected_document ? (
          <div className="space-y-4 text-sm">
            <p><span className="font-medium">Title:</span> {selected_document.document_title}</p>
            <p><span className="font-medium">Department:</span> {selected_document.department_name}</p>
            <p><span className="font-medium">Pages:</span> {selected_document.page_count}</p>
            <div>
              <p className="mb-2 font-medium">Audit history</p>
              <ul className="space-y-2">
                {(selected_document.audit_history || []).map((event_item) => (
                  <li key={`${event_item.event_time}-${event_item.event_text}`} className="rounded-lg bg-slate-50 px-3 py-2">
                    <span className="text-xs text-slate-500">{event_item.event_time}</span>
                    <p className="text-slate-700">{event_item.event_text}</p>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-2 font-medium">OCR text</p>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                {selected_document.extracted_text || "No OCR text available."}
              </pre>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
