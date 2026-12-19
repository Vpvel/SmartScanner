/**
 * FcmRecordDetailsModal — displays complete fetched Cloud Firestore / FCM record details.
 * Process: show structured workflow_data/ocr_json fields, BOM/material line items,
 * Firebase Storage cloud_files or local page previews, FCM notification payload,
 * extracted OCR text, audit history, and raw JSON with refresh/navigation actions.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  BellRing,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FilePenLine,
  FileText,
  History,
  Loader2,
  RefreshCw,
  ScanLine,
  X,
} from "lucide-react";
import Button from "../common/Button";
import StatusBadge from "../common/StatusBadge";
import { copy_text_to_clipboard } from "../../utils/common";

const format_field_label = (raw_key = "") =>
  String(raw_key)
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

const format_timestamp = (value) => {
  if (!value) return "—";
  if (typeof value?.toDate === "function") {
    return value.toDate().toLocaleString();
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
};

export default function FcmRecordDetailsModal({
  is_open,
  is_loading = false,
  record = null,
  fcm_event = null,
  on_close,
  on_refresh,
  on_toast,
}) {
  const [show_raw_json, set_show_raw_json] = useState(false);

  if (!is_open) {
    return null;
  }

  const wf_data = record?.workflow_data || {};
  const reg_fields = record?.register_fields || {};
  const fallback_fields = record?.ocr_json || record?.extracted_fields || {};
  const merged_fields =
    wf_data && Object.keys(wf_data).length > 0
      ? wf_data
      : reg_fields && Object.keys(reg_fields).length > 0
        ? reg_fields
        : fallback_fields;

  const materials = Array.isArray(merged_fields?.materials)
    ? merged_fields.materials
    : Array.isArray(reg_fields?.materials)
      ? reg_fields.materials
      : [];

  const scalar_entries = Object.entries(merged_fields || {}).filter(
    ([key, val]) =>
      key !== "materials" &&
      val !== undefined &&
      val !== null &&
      String(val).trim() !== "" &&
      typeof val !== "object"
  );

  const cloud_files = Array.isArray(record?.cloud_files) ? record.cloud_files : [];
  const base64_images = Array.isArray(record?.uploaded_images_base64)
    ? record.uploaded_images_base64
    : record?.image_base64
      ? [{ page_id: "IMG_1", file_name: "uploaded_image.jpg", image_base64_url: record.image_base64 }]
      : [];
  const local_pages = Array.isArray(record?.pages) ? record.pages : [];
  const pages_meta = Array.isArray(record?.pages_meta) ? record.pages_meta : [];

  const scan_params = record
    ? new URLSearchParams({
        doc_id: record.document_id || "",
        category: record.category_key || "material_inwards",
        ref: record.reference_number || "",
        title: record.document_title || "",
      }).toString()
    : "";

  const manual_tab =
    record?.category_key === "material_outwards_non_returnable"
      ? "returnable_gate_pass"
      : record?.workflow_type || record?.category_key || "vehicle_entry";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4">
      <button
        type="button"
        className="absolute inset-0 bg-slate-950/60 backdrop-blur-xs"
        aria-label="Close record details"
        onClick={on_close}
      />

      <div className="relative z-10 flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3.5 sm:px-5">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-base font-bold text-slate-900">
                {record?.reference_number || "Loading..."}
              </span>
              {record?.processing_status ? (
                <StatusBadge status_key={record.processing_status} />
              ) : null}
              {record?.entry_source ? (
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-indigo-700 ring-1 ring-inset ring-indigo-200">
                  {record.entry_source}
                </span>
              ) : null}
              {record?._fetched_from === "firestore" ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
                  <Cloud size={11} />
                  Fetched from FCM / Firestore
                </span>
              ) : null}
            </div>
            <p className="mt-1 truncate text-xs text-slate-600">
              {record?.category_name || "Record"} · {record?.document_title || "Untitled"}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {typeof on_refresh === "function" && record?.document_id ? (
              <button
                type="button"
                onClick={() => on_refresh(record)}
                disabled={is_loading}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                title="Re-fetch latest record from Cloud Firestore"
              >
                <RefreshCw size={13} className={is_loading ? "animate-spin" : ""} />
                Refresh
              </button>
            ) : null}
            <button
              type="button"
              onClick={on_close}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5">
          {is_loading && !record ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-slate-500">
              <Loader2 size={28} className="animate-spin text-blue-600" />
              <p className="text-xs font-medium">Fetching full FCM / Firestore record...</p>
            </div>
          ) : !record ? (
            <p className="py-8 text-center text-sm text-slate-500">Record not found.</p>
          ) : (
            <>
              {/* Metadata bar */}
              <div className="grid gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-xs sm:grid-cols-4">
                <div>
                  <span className="block text-[10px] font-semibold uppercase text-slate-400">
                    Document ID
                  </span>
                  <span className="break-all font-mono text-slate-800">{record.document_id}</span>
                </div>
                <div>
                  <span className="block text-[10px] font-semibold uppercase text-slate-400">
                    Date Folder
                  </span>
                  <span className="font-mono text-slate-800">
                    {record.date_folder || String(record.scan_date || "").slice(0, 10) || "—"}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-semibold uppercase text-slate-400">
                    Department
                  </span>
                  <span className="text-slate-800">{record.department_name || "—"}</span>
                </div>
                <div>
                  <span className="block text-[10px] font-semibold uppercase text-slate-400">
                    Last Synced / Updated
                  </span>
                  <span className="text-slate-800">
                    {format_timestamp(record.synced_at || record.updated_at || record.scan_date)}
                  </span>
                </div>
              </div>

              {/* Matching FCM Outbox Payload */}
              {fcm_event ? (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 text-xs text-indigo-950">
                  <p className="flex items-center gap-1.5 font-semibold text-indigo-800">
                    <BellRing size={14} />
                    Latest FCM Notification Payload
                  </p>
                  <p className="mt-1 font-semibold">{fcm_event.notification?.title}</p>
                  <p className="mt-0.5 text-indigo-800">{fcm_event.notification?.body}</p>
                </div>
              ) : null}

              {/* Structured Entry Fields */}
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Saved Entry Fields
                </h4>
                {scalar_entries.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
                    No structured key/value fields recorded.
                  </p>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {scalar_entries.map(([field_key, field_val]) => (
                      <div
                        key={field_key}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2"
                      >
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          {format_field_label(field_key)}
                        </p>
                        <p className="mt-0.5 break-words text-xs font-medium text-slate-900">
                          {String(field_val)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* BOM / Material Items Table */}
              {materials.length > 0 ? (
                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Material / BOM Line Items ({materials.length})
                  </h4>
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="min-w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2">#</th>
                          <th className="px-3 py-2">Material / Description</th>
                          <th className="px-3 py-2 text-right">Quantity</th>
                          <th className="px-3 py-2">Unit</th>
                          <th className="px-3 py-2 text-right">Packages / Returned</th>
                        </tr>
                      </thead>
                      <tbody>
                        {materials.map((mat, idx) => (
                          <tr key={idx} className="border-t border-slate-100">
                            <td className="px-3 py-2 text-slate-500">{idx + 1}</td>
                            <td className="px-3 py-2 font-medium text-slate-900">
                              {mat.material_name || "—"}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {mat.quantity ?? "—"}
                            </td>
                            <td className="px-3 py-2">{mat.unit || "—"}</td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {mat.packages ?? mat.returned_qty ?? "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              {/* Cloud Storage Files, Base64 Images & Local Pages */}
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Attached Documents &amp; Images — Base64 / Cloud (
                  {base64_images.length ||
                    cloud_files.length ||
                    local_pages.length ||
                    pages_meta.length ||
                    record.page_count ||
                    0}
                  )
                </h4>
                {base64_images.length > 0 ? (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {base64_images.map((b64_item, idx) => {
                      const data_url =
                        b64_item.image_base64_url ||
                        (b64_item.base64_data
                          ? `data:${b64_item.mime_type || "image/jpeg"};base64,${b64_item.base64_data}`
                          : "");
                      const is_img = /^data:image\//i.test(data_url);
                      return (
                        <div
                          key={b64_item.page_id || idx}
                          className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                        >
                          {is_img ? (
                            <img
                              src={data_url}
                              alt={b64_item.file_name || `Base64 Image ${idx + 1}`}
                              className="h-36 w-full bg-slate-900 object-contain"
                            />
                          ) : (
                            <div className="flex h-24 items-center justify-center bg-slate-100">
                              <FileText size={28} className="text-blue-600" />
                            </div>
                          )}
                          <div className="space-y-1.5 p-2.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-mono text-[11px] text-slate-700">
                                {b64_item.original_name || b64_item.file_name || `page_${idx + 1}.jpg`}
                              </span>
                              <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800">
                                Base64
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {data_url ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const copied = await copy_text_to_clipboard(data_url);
                                    if (typeof on_toast === "function") {
                                      on_toast(
                                        copied ? "Base64 image copied" : "Could not copy Base64",
                                        copied ? "success" : "error"
                                      );
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                                >
                                  <Copy size={11} />
                                  Copy Base64
                                </button>
                              ) : null}
                              {data_url ? (
                                <a
                                  href={data_url}
                                  download={b64_item.file_name || `page_${idx + 1}.jpg`}
                                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-blue-700"
                                >
                                  <Download size={11} />
                                  Save
                                </a>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : cloud_files.length > 0 ? (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {cloud_files.map((file_item, idx) => {
                      const is_img = /\.(jpg|jpeg|png|webp|gif|bmp)$/i.test(
                        file_item.file_name || ""
                      );
                      return (
                        <div
                          key={file_item.storage_path || idx}
                          className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                        >
                          {is_img && file_item.download_url ? (
                            <a
                              href={file_item.download_url}
                              target="_blank"
                              rel="noreferrer"
                              className="block h-36 bg-slate-900"
                            >
                              <img
                                src={file_item.download_url}
                                alt={file_item.file_name}
                                className="h-full w-full object-contain"
                              />
                            </a>
                          ) : (
                            <div className="flex h-24 items-center justify-center bg-slate-100">
                              <FileText size={28} className="text-blue-600" />
                            </div>
                          )}
                          <div className="flex items-center justify-between gap-2 p-2.5 text-xs">
                            <span className="truncate font-mono text-[11px] text-slate-700">
                              {file_item.original_name || file_item.file_name}
                            </span>
                            {file_item.download_url ? (
                              <a
                                href={file_item.download_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-blue-700"
                              >
                                <ExternalLink size={11} />
                                Open
                              </a>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : local_pages.length > 0 ? (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {local_pages.map((page_item, idx) => {
                      const is_img = /^data:image\//i.test(page_item.image_url || "");
                      return (
                        <div
                          key={page_item.page_id || idx}
                          className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50"
                        >
                          {is_img ? (
                            <img
                              src={page_item.image_url}
                              alt={page_item.file_name || `Page ${idx + 1}`}
                              className="h-36 w-full bg-slate-900 object-contain"
                            />
                          ) : (
                            <div className="flex h-24 items-center justify-center bg-slate-100">
                              <FileText size={28} className="text-blue-600" />
                            </div>
                          )}
                          <div className="flex items-center justify-between gap-2 p-2.5 text-xs">
                            <span className="truncate font-mono text-[11px] text-slate-700">
                              {page_item.original_name || page_item.file_name || `page_${idx + 1}`}
                            </span>
                            {page_item.image_url ? (
                              <a
                                href={page_item.image_url}
                                download={page_item.file_name || `page_${idx + 1}`}
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                              >
                                <Download size={11} />
                                Save
                              </a>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : pages_meta.length > 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
                    {pages_meta.map((m, idx) => (
                      <span
                        key={m.page_id || idx}
                        className="mr-2 inline-block rounded bg-white px-2 py-0.5 font-mono text-[11px] ring-1 ring-slate-200"
                      >
                        {m.original_name || m.file_name}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-400">
                    No scanned photo or document attached yet.
                  </p>
                )}
              </div>

              {/* Extracted OCR Text */}
              {record.extracted_text ? (
                <div>
                  <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    Extracted OCR / Summary Text
                  </h4>
                  <pre className="max-h-40 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-700 whitespace-pre-wrap">
                    {record.extracted_text}
                  </pre>
                </div>
              ) : null}

              {/* Audit History */}
              {Array.isArray(record.audit_history) && record.audit_history.length > 0 ? (
                <div>
                  <h4 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    <History size={13} />
                    Audit Trail
                  </h4>
                  <ul className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                    {record.audit_history.map((ev, idx) => (
                      <li key={idx} className="flex flex-wrap justify-between gap-2">
                        <span>{ev.event_text}</span>
                        <span className="text-[11px] text-slate-400">{ev.event_time}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {/* Collapsible Raw JSON */}
              <div className="rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => set_show_raw_json((prev) => !prev)}
                  className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <span>Raw FCM / Firestore Record JSON</span>
                  <span className="inline-flex items-center gap-1 text-slate-400">
                    {show_raw_json ? "Hide" : "Show"}
                    {show_raw_json ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </span>
                </button>
                {show_raw_json ? (
                  <div className="border-t border-slate-200 p-3">
                    <div className="mb-2 flex justify-end">
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={Copy}
                        onClick={async () => {
                          const ok = await copy_text_to_clipboard(JSON.stringify(record, null, 2));
                          if (typeof on_toast === "function") {
                            on_toast(ok ? "Copied FCM JSON" : "Copy failed", ok ? "success" : "error");
                          }
                        }}
                      >
                        Copy JSON
                      </Button>
                    </div>
                    <pre className="max-h-56 overflow-auto rounded-xl bg-slate-900 p-3 font-mono text-[11px] leading-5 text-emerald-300">
                      {JSON.stringify(record, null, 2)}
                    </pre>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
          <span className="text-[11px] text-slate-500">
            {record?.local_storage_path || record?.storage_path || ""}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {record?.entry_source === "manual" ? (
              <Link to={`/manual-entry?tab=${encodeURIComponent(manual_tab)}`}>
                <Button size="sm" variant="secondary" icon={FilePenLine}>
                  Open Manual Entry
                </Button>
              </Link>
            ) : null}
            {record?.document_id ? (
              <Link to={`/new-scan?${scan_params}`}>
                <Button size="sm" icon={ScanLine}>
                  {(record.page_count || 0) > 0 ? "Rescan" : "Scan Now"}
                </Button>
              </Link>
            ) : null}
            <Button size="sm" variant="ghost" onClick={on_close}>
              Close
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
