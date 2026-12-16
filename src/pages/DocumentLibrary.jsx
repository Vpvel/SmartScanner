/**
 * DocumentLibrary — searchable D-drive document manager by category folder.
 * Process: filter by the 4 local folders (Material Inwards, Material Outwards
 * - Non-Returnable, Egg Purchasing, Manual Entries), source, status, and date;
 * open folders in Explorer, view JSON/audit/images, delete, or export CSV/PDF.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Download,
  Eye,
  FileJson,
  FilePenLine,
  FileText,
  FolderOpen,
  HardDrive,
  RefreshCw,
  Search,
  Server,
  Trash2,
} from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import StatusBadge from "../components/common/StatusBadge";
import LoadingSpinner from "../components/common/LoadingSpinner";
import EmptyState from "../components/common/EmptyState";
import Modal from "../components/common/Modal";
import {
  DOCUMENT_CATEGORIES,
  LOCAL_STORAGE_ROOT,
  get_category_folder_path,
} from "../constants/documentCategories";
import {
  delete_document,
  export_document_json,
  export_documents_excel,
  generate_document_pdf,
  search_documents,
} from "../services/documentService";
import { get_local_storage_info, open_local_folder } from "../services/localStorageService";
import { useAppContext } from "../context/AppContext";
import { logError } from "../utils/common";

export default function DocumentLibrary() {
  const { show_toast } = useAppContext();
  const [is_loading, set_is_loading] = useState(true);
  const [document_list, set_document_list] = useState([]);
  const [storage_info, set_storage_info] = useState(null);
  const [using_mock_fallback, set_using_mock_fallback] = useState(false);
  const [selected_document, set_selected_document] = useState(null);
  const [filter_options, set_filter_options] = useState({
    search_text: "",
    category_key: "",
    entry_source: "",
    department_name: "",
    processing_status: "",
    date_from: "",
    date_to: "",
  });

  /**
   * Load documents and live D-drive folder counts.
   */
  const load_library = async (next_filters = filter_options) => {
    set_is_loading(true);
    try {
      const [docs_response, info_response] = await Promise.all([
        search_documents(next_filters),
        get_local_storage_info().catch(() => null),
      ]);
      set_document_list(docs_response.documents || []);
      set_using_mock_fallback(Boolean(docs_response.using_mock));
      set_storage_info(info_response);
    } catch (error_data) {
      logError("Document library search failed", { error_message: error_data.message });
      show_toast("Failed to load documents", "error");
    } finally {
      set_is_loading(false);
    }
  };

  useEffect(() => {
    load_library();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handle_select_category = (next_category_key) => {
    const next_filters = { ...filter_options, category_key: next_category_key };
    set_filter_options(next_filters);
    load_library(next_filters);
  };

  const handle_open_folder = async ({ category_key = "", document_id = "" } = {}) => {
    try {
      await open_local_folder({ category_key, document_id });
    } catch {
      show_toast("Scanner bridge offline — cannot open D: folder", "error");
    }
  };

  const handle_delete = async (document_item) => {
    const confirmed = window.confirm(
      `Delete ${document_item.reference_number} from ${document_item.folder_name || document_item.category_name}? This removes its folder from D: drive.`
    );
    if (!confirmed) {
      return;
    }
    try {
      await delete_document(document_item.document_id);
      show_toast(`Deleted ${document_item.reference_number}`, "success");
      if (selected_document?.document_id === document_item.document_id) {
        set_selected_document(null);
      }
      load_library(filter_options);
    } catch (error_data) {
      logError("Delete document failed", { error_message: error_data.message });
      show_toast(error_data.message || "Failed to delete document", "error");
    }
  };

  const active_storage_root = storage_info?.storage_root || LOCAL_STORAGE_ROOT;
  const active_folder_path = filter_options.category_key
    ? get_category_folder_path(filter_options.category_key, active_storage_root)
    : active_storage_root;

  const category_count_map = {};
  (storage_info?.categories || []).forEach((item) => {
    category_count_map[item.category_key] = item.document_count || 0;
  });

  const department_options = [
    ...new Set(document_list.map((item) => item.department_name).filter(Boolean)),
  ];

  return (
    <div>
      <PageHeader
        title_text="Document Library"
        subtitle_text="Browse, filter, open, and export documents retrieved from D: drive"
        actions_slot={
          <>
            <Link to="/manual-entry">
              <Button variant="secondary" icon={FilePenLine}>
                New Manual Entry
              </Button>
            </Link>
            <Button
              variant="secondary"
              icon={FolderOpen}
              onClick={() => handle_open_folder({ category_key: filter_options.category_key })}
            >
              Open Folder
            </Button>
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
          </>
        }
      />

      {/* Local D-drive storage status banner */}
      <section className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex items-center gap-3 text-sm">
          <div
            className={`flex h-9 w-9 items-center justify-center rounded-xl ${
              using_mock_fallback ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-600"
            }`}
          >
            <HardDrive size={18} />
          </div>
          <div>
            <p className="font-medium text-slate-800">
              {using_mock_fallback
                ? "Scanner bridge offline — showing temporary session memory"
                : "Local D-Drive Storage Connected"}
            </p>
            <p className="break-all font-mono text-xs text-slate-500">{active_folder_path}</p>
          </div>
        </div>
        <Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => load_library(filter_options)}>
          Refresh
        </Button>
      </section>

      {/* Category folder tabs */}
      <section className="mb-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => handle_select_category("")}
          className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition ${
            filter_options.category_key === ""
              ? "border-blue-600 bg-blue-600 text-white shadow-sm"
              : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
          }`}
        >
          All Folders
          {storage_info ? (
            <span
              className={`rounded-full px-2 py-0.5 text-xs ${
                filter_options.category_key === ""
                  ? "bg-white/20 text-white"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {storage_info.total_documents}
            </span>
          ) : null}
        </button>

        {DOCUMENT_CATEGORIES.map((category_item) => {
          const is_active = filter_options.category_key === category_item.category_key;
          return (
            <button
              key={category_item.category_key}
              type="button"
              onClick={() => handle_select_category(category_item.category_key)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition ${
                is_active
                  ? "border-blue-600 bg-blue-600 text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {category_item.category_name}
              {storage_info ? (
                <span
                  className={`rounded-full px-2 py-0.5 text-xs ${
                    is_active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {category_count_map[category_item.category_key] || 0}
                </span>
              ) : null}
            </button>
          );
        })}
      </section>

      {/* Filters */}
      <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
          <div className="relative xl:col-span-2">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-sm"
              placeholder="Search reference, title, or extracted field"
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
            value={filter_options.entry_source}
            onChange={(event) =>
              set_filter_options((previous_filters) => ({
                ...previous_filters,
                entry_source: event.target.value,
              }))
            }
          >
            <option value="">All sources</option>
            <option value="scan">Scanned</option>
            <option value="manual">Manual Entry</option>
          </select>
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
            {[
              "registered",
              "awaiting_approval",
              "pending_verification",
              "verified",
              "outward_recorded",
              "partial",
              "returned",
              "overdue",
              "closed",
              "scanned",
              "ocr_processing",
              "pending_validation",
              "approved",
              "rejected",
              "failed",
              "draft",
            ].map((status_key) => (
              <option key={status_key} value={status_key}>
                {status_key}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-2 xl:col-span-6">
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
            <Button onClick={() => load_library(filter_options)}>Apply Filters</Button>
          </div>
        </div>
      </section>

      {is_loading ? (
        <LoadingSpinner message_text="Loading documents from D: drive..." />
      ) : document_list.length === 0 ? (
        <EmptyState
          icon={FileText}
          title_text="No documents found"
          message_text="Try adjusting filters, scan a new document, or create a manual entry."
          action_slot={
            <div className="flex flex-wrap justify-center gap-2">
              <Link to="/new-scan">
                <Button>Go to New Scan</Button>
              </Link>
              <Link to="/manual-entry">
                <Button variant="secondary" icon={FilePenLine}>
                  New Manual Entry
                </Button>
              </Link>
            </div>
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
                  <th className="px-4 py-3">Category Folder</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {document_list.map((document_item) => (
                  <tr key={document_item.document_id} className="border-t border-slate-100">
                    <td className="px-4 py-3 font-medium text-slate-800">
                      {document_item.reference_number}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{document_item.document_title}</td>
                    <td className="px-4 py-3 text-slate-600">{document_item.category_name}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                          document_item.entry_source === "manual"
                            ? "bg-violet-50 text-violet-700"
                            : "bg-sky-50 text-sky-700"
                        }`}
                      >
                        {document_item.entry_source === "manual" ? "Manual" : "Scan"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {new Date(document_item.scan_date).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge status_key={document_item.processing_status} />
                        {document_item.return_alert === "overdue" ? (
                          <span className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                            Overdue {Math.abs(document_item.days_to_return || 0)}d
                          </span>
                        ) : document_item.return_alert === "due_soon" ? (
                          <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                            Due in {document_item.days_to_return}d
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={Eye}
                          onClick={() => set_selected_document(document_item)}
                        >
                          View
                        </Button>
                        <Link
                          to={
                            document_item.workflow_type &&
                            document_item.workflow_type !== "manual_entries"
                              ? `/manual-entry?tab=${document_item.workflow_type}`
                              : `/ocr-review/${document_item.document_id}`
                          }
                        >
                          <Button size="sm" variant="ghost">
                            {document_item.entry_source === "manual" ? "Open" : "OCR"}
                          </Button>
                        </Link>
                        {(document_item.page_count || 0) > 0 ? (
                          <Link
                            to={`/ocr-processing?doc_id=${document_item.document_id}&engine=unlimited_ocr`}
                          >
                            <Button size="sm" variant="ghost" icon={Server}>
                              Unlimited-OCR
                            </Button>
                          </Link>
                        ) : null}
                        {document_item.storage_path ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon={FolderOpen}
                            onClick={() =>
                              handle_open_folder({ document_id: document_item.document_id })
                            }
                          >
                            Folder
                          </Button>
                        ) : null}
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
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={Trash2}
                          onClick={() => handle_delete(document_item)}
                        >
                          Delete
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
          <div className="flex flex-wrap gap-2">
            {selected_document && (selected_document.page_count || 0) > 0 ? (
              <Link
                to={`/ocr-processing?doc_id=${selected_document.document_id}&engine=unlimited_ocr`}
              >
                <Button icon={Server}>Run Unlimited-OCR</Button>
              </Link>
            ) : null}
            {selected_document?.storage_path ? (
              <Button
                variant="secondary"
                icon={FolderOpen}
                onClick={() =>
                  handle_open_folder({ document_id: selected_document.document_id })
                }
              >
                Open Folder
              </Button>
            ) : null}
            <Button variant="secondary" onClick={() => set_selected_document(null)}>
              Close
            </Button>
          </div>
        }
      >
        {selected_document ? (
          <div className="space-y-4 text-sm">
            <div className="grid gap-2 sm:grid-cols-2">
              <p>
                <span className="font-medium">Title:</span> {selected_document.document_title}
              </p>
              <p>
                <span className="font-medium">Category:</span> {selected_document.category_name}
              </p>
              <p>
                <span className="font-medium">Source:</span>{" "}
                {selected_document.entry_source === "manual" ? "Manual Entry" : "Scan"}
              </p>
              <p>
                <span className="font-medium">Department:</span>{" "}
                {selected_document.department_name}
              </p>
              <p>
                <span className="font-medium">Pages:</span> {selected_document.page_count}
              </p>
              {selected_document.ocr_engine ? (
                <p>
                  <span className="font-medium">OCR Engine:</span> {selected_document.ocr_engine}
                </p>
              ) : null}
            </div>

            {selected_document.storage_path ? (
              <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs">
                <span className="font-medium text-slate-700">Local folder: </span>
                <span className="break-all font-mono text-slate-600">
                  {selected_document.storage_path}
                </span>
              </div>
            ) : null}

            {selected_document.ocr_json && Object.keys(selected_document.ocr_json).length > 0 ? (
              <div>
                <p className="mb-2 font-medium">Extracted Fields / JSON</p>
                <pre className="max-h-56 overflow-auto rounded-xl bg-slate-900 p-3 font-mono text-xs text-emerald-300">
                  {JSON.stringify(selected_document.ocr_json, null, 2)}
                </pre>
              </div>
            ) : null}

            {selected_document.markdown_text ? (
              <div>
                <p className="mb-2 font-medium text-indigo-700">Unlimited-OCR Markdown</p>
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 font-mono text-xs text-slate-800">
                  {selected_document.markdown_text}
                </pre>
              </div>
            ) : null}

            <div>
              <p className="mb-2 font-medium">Audit history</p>
              <ul className="space-y-2">
                {(selected_document.audit_history || []).map((event_item, index_number) => (
                  <li
                    key={`${event_item.event_time}-${index_number}`}
                    className="rounded-lg bg-slate-50 px-3 py-2"
                  >
                    <span className="text-xs text-slate-500">{event_item.event_time}</span>
                    <p className="text-slate-700">{event_item.event_text}</p>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="mb-2 font-medium">OCR / Entry text</p>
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
