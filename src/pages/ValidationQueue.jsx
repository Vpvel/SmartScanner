/**
 * ValidationQueue — dedicated review screen for pending OCR results.
 * Process: list documents needing review, surface confidence/missing fields,
 * and route reviewers into the OCR review interface to approve or reject.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardCheck } from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import StatusBadge from "../components/common/StatusBadge";
import ConfidenceBar from "../components/common/ConfidenceBar";
import LoadingSpinner from "../components/common/LoadingSpinner";
import EmptyState from "../components/common/EmptyState";
import { get_validation_queue } from "../services/documentService";
import { logError } from "../utils/common";

export default function ValidationQueue() {
  const [is_loading, set_is_loading] = useState(true);
  const [queue_list, set_queue_list] = useState([]);

  // Load pending and rejected documents
  useEffect(() => {
    const load_queue = async () => {
      try {
        const response_data = await get_validation_queue();
        set_queue_list(response_data);
      } catch (error_data) {
        logError("Failed to load validation queue", { error_message: error_data.message });
      } finally {
        set_is_loading(false);
      }
    };
    load_queue();
  }, []);

  if (is_loading) {
    return <LoadingSpinner message_text="Loading validation queue..." />;
  }

  return (
    <div>
      <PageHeader
        title_text="Validation Queue"
        subtitle_text="Correct, approve, or reject documents after OCR extraction"
      />

      {queue_list.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title_text="Queue is clear"
          message_text="There are no documents pending validation right now."
        />
      ) : (
        <div className="grid gap-4">
          {queue_list.map((document_item) => (
            <article
              key={document_item.document_id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <h2 className="text-lg font-semibold text-slate-900">{document_item.reference_number}</h2>
                    <StatusBadge status_key={document_item.processing_status} />
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{document_item.document_title}</p>
                  <div className="mt-3 grid gap-2 text-sm text-slate-600 sm:grid-cols-2 lg:grid-cols-4">
                    <p><span className="font-medium text-slate-800">Category:</span> {document_item.category_name}</p>
                    <p><span className="font-medium text-slate-800">Department:</span> {document_item.department_name}</p>
                    <p><span className="font-medium text-slate-800">Submitted:</span> {new Date(document_item.scan_date).toLocaleString()}</p>
                    <p><span className="font-medium text-slate-800">Pages:</span> {document_item.page_count}</p>
                  </div>
                  <div className="mt-4 max-w-md">
                    <ConfidenceBar confidence_percent={document_item.ocr_confidence || 0} />
                  </div>
                  {(document_item.missing_fields || []).length > 0 ? (
                    <p className="mt-3 text-sm text-amber-700">
                      Missing fields: {document_item.missing_fields.join(", ")}
                    </p>
                  ) : null}
                  {(document_item.validation_errors || []).length > 0 ? (
                    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-rose-700">
                      {document_item.validation_errors.map((error_text) => (
                        <li key={error_text}>{error_text}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <Link to={`/ocr-review/${document_item.document_id}`}>
                  <Button>Review Document</Button>
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
