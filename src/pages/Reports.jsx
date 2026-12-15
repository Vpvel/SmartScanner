/**
 * Reports — analytics charts and export actions for SmartScanner.
 * Process: load report datasets, render volume/distribution/success charts,
 * and export Excel/PDF summaries for operations stakeholders.
 */
import { useEffect, useState } from "react";
import { Download, FileText } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import KpiCard from "../components/common/KpiCard";
import LoadingSpinner from "../components/common/LoadingSpinner";
import {
  export_reports_excel,
  export_reports_pdf,
  get_report_data,
} from "../services/reportService";
import { useAppContext } from "../context/AppContext";
import { logError } from "../utils/common";
import { Activity, Clock3, ShieldAlert } from "lucide-react";

export default function Reports() {
  const { show_toast } = useAppContext();
  const [is_loading, set_is_loading] = useState(true);
  const [report_data, set_report_data] = useState(null);

  // Load analytics payload
  useEffect(() => {
    const load_reports = async () => {
      try {
        const response_data = await get_report_data();
        set_report_data(response_data);
      } catch (error_data) {
        logError("Failed to load reports", { error_message: error_data.message });
      } finally {
        set_is_loading(false);
      }
    };
    load_reports();
  }, []);

  if (is_loading || !report_data) {
    return <LoadingSpinner message_text="Loading analytics..." />;
  }

  return (
    <div>
      <PageHeader
        title_text="Reports & Analytics"
        subtitle_text="Scanning volume, OCR performance, and department insights"
        actions_slot={
          <>
            <Button
              variant="secondary"
              icon={Download}
              onClick={() => {
                export_reports_excel(report_data);
                show_toast("Excel report downloaded", "success");
              }}
            >
              Export Excel
            </Button>
            <Button
              icon={FileText}
              onClick={() => {
                export_reports_pdf(report_data);
                show_toast("PDF report opened", "success");
              }}
            >
              Export PDF
            </Button>
          </>
        }
      />

      <div className="grid gap-4 md:grid-cols-3">
        <KpiCard label_text="OCR Success Rate" value_number={report_data.ocr_success_rate} icon={Activity} hint_text="Percent successful extractions" accent_class="bg-emerald-50 text-emerald-600" />
        <KpiCard label_text="Validation Pending" value_number={report_data.validation_pending_count} icon={ShieldAlert} accent_class="bg-amber-50 text-amber-600" />
        <KpiCard label_text="Avg Processing (sec)" value_number={report_data.avg_processing_seconds} icon={Clock3} accent_class="bg-blue-50 text-blue-600" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Daily Scanning Volume</h2>
          <div className="flex h-72 items-center justify-center">
            {report_data.daily_scan_activity.length === 0 ? (
              <p className="text-sm text-slate-400">No scan volume yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={report_data.daily_scan_activity}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="day_label" tick={{ fontSize: 12 }} stroke="#94a3b8" />
                  <YAxis tick={{ fontSize: 12 }} stroke="#94a3b8" />
                  <Tooltip />
                  <Line type="monotone" dataKey="scan_count" stroke="#2563eb" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Monthly Scanning Volume</h2>
          <div className="flex h-72 items-center justify-center">
            {report_data.monthly_scan_volume.length === 0 ? (
              <p className="text-sm text-slate-400">No monthly data yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report_data.monthly_scan_volume}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month_label" tick={{ fontSize: 12 }} stroke="#94a3b8" />
                  <YAxis tick={{ fontSize: 12 }} stroke="#94a3b8" />
                  <Tooltip />
                  <Bar dataKey="scan_count" fill="#0ea5e9" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Document Type Distribution</h2>
          <div className="flex h-72 items-center justify-center">
            {report_data.category_distribution.length === 0 ? (
              <p className="text-sm text-slate-400">No document types yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report_data.category_distribution} layout="vertical" margin={{ left: 40 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" tick={{ fontSize: 12 }} stroke="#94a3b8" />
                  <YAxis type="category" dataKey="category_name" width={140} tick={{ fontSize: 11 }} stroke="#94a3b8" />
                  <Tooltip />
                  <Bar dataKey="document_count" fill="#2563eb" radius={[0, 8, 8, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Department-wise Document Volume</h2>
          <div className="flex h-72 items-center justify-center">
            {report_data.department_volume.length === 0 ? (
              <p className="text-sm text-slate-400">No department volume yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report_data.department_volume}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="department_name" tick={{ fontSize: 10 }} stroke="#94a3b8" interval={0} angle={-20} textAnchor="end" height={70} />
                  <YAxis tick={{ fontSize: 12 }} stroke="#94a3b8" />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="document_count" name="Documents" fill="#059669" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
      </div>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-sm font-semibold text-slate-800">OCR Status Snapshot</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {report_data.ocr_status_distribution.map((status_item) => (
            <div key={status_item.status_name} className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
              <p className="text-xs uppercase tracking-wide text-slate-500">{status_item.status_name}</p>
              <p className="mt-1 text-2xl font-semibold text-slate-900">{status_item.status_count}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
