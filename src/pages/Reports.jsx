/**
 * Reports — analytics charts and export actions for SmartScanner.
 * Process: load report datasets, render volume/distribution/success charts,
 * and export Excel/PDF summaries for operations stakeholders.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Download, FileText, Mail, RefreshCw, Send } from "lucide-react";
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
import {
  get_daily_bill_report,
  send_daily_bill_report,
} from "../services/mailService";
import { get_today_iso_date } from "../constants/manualWorkflows";
import { useAppContext } from "../context/AppContext";
import { logError } from "../utils/common";
import { Activity, Clock3, ShieldAlert } from "lucide-react";

export default function Reports() {
  const { show_toast } = useAppContext();
  const [is_loading, set_is_loading] = useState(true);
  const [report_data, set_report_data] = useState(null);
  const [bill_date, set_bill_date] = useState(get_today_iso_date);
  const [daily_bills, set_daily_bills] = useState(null);
  const [is_sending_mail, set_is_sending_mail] = useState(false);

  const load_daily_bills = async (target_date = bill_date) => {
    try {
      const preview = await get_daily_bill_report(target_date);
      set_daily_bills(preview);
    } catch {
      set_daily_bills(null);
    }
  };

  const handle_send_daily_report = async () => {
    set_is_sending_mail(true);
    try {
      const res = await send_daily_bill_report({ report_date: bill_date });
      show_toast(
        `Daily bill report emailed (${res.total_bills} bill${res.total_bills === 1 ? "" : "s"}) to ${res.recipients}`,
        "success"
      );
    } catch (error_data) {
      show_toast(
        error_data.response?.data?.error_message ||
          error_data.message ||
          "Failed to send daily report email",
        "error"
      );
    } finally {
      set_is_sending_mail(false);
    }
  };

  // Load analytics payload + today's bill count for mail tracking
  useEffect(() => {
    const load_reports = async () => {
      try {
        const [response_data, bill_preview] = await Promise.all([
          get_report_data(),
          get_daily_bill_report().catch(() => null),
        ]);
        set_report_data(response_data);
        set_daily_bills(bill_preview);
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

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <Mail size={20} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Daily Bill Tracking & Mail Report
              </h2>
              <p className="text-xs text-slate-500">
                All categories except Vehicle Entry ·{" "}
                <Link to="/settings" className="text-blue-600 underline hover:text-blue-700">
                  Configure Zoho Mail in Settings
                </Link>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              className="rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
              value={bill_date}
              onChange={(event) => {
                const next_date = event.target.value;
                set_bill_date(next_date);
                load_daily_bills(next_date);
              }}
            />
            <Button
              size="sm"
              variant="secondary"
              icon={RefreshCw}
              onClick={() => load_daily_bills(bill_date)}
            >
              Refresh
            </Button>
            <Button
              size="sm"
              icon={Send}
              is_loading={is_sending_mail}
              onClick={handle_send_daily_report}
            >
              Send Daily Report Now
            </Button>
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-700">
              Total Bills ({bill_date})
            </p>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {daily_bills?.total_bills ?? 0}
            </p>
          </div>
          {(daily_bills?.by_category || []).map((cat) => (
            <div
              key={cat.category_key}
              className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3"
            >
              <p className="truncate text-[11px] font-medium uppercase tracking-wide text-slate-500">
                {cat.category_name}
              </p>
              <p className="mt-1 text-2xl font-semibold text-slate-900">{cat.count}</p>
            </div>
          ))}
        </div>
      </section>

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
