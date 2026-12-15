/**
 * Dashboard — enterprise KPI overview for SmartScanner.
 * Process: load mock/report metrics, render KPI cards, charts,
 * recent documents table, and latest activity feed.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  FileCheck2,
  FileText,
  FileWarning,
  Layers3,
  ScanLine,
  ShieldAlert,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import PageHeader from "../components/common/PageHeader";
import KpiCard from "../components/common/KpiCard";
import StatusBadge from "../components/common/StatusBadge";
import LoadingSpinner from "../components/common/LoadingSpinner";
import Button from "../components/common/Button";
import { get_dashboard_data } from "../services/reportService";
import { logError } from "../utils/common";

// Palette for category pie slices
const chart_colors = ["#2563eb", "#0ea5e9", "#059669", "#d97706", "#7c3aed", "#db2777", "#64748b"];

export default function Dashboard() {
  const [is_loading, set_is_loading] = useState(true);
  const [dashboard_data, set_dashboard_data] = useState(null);

  // Load dashboard payload on mount
  useEffect(() => {
    const load_dashboard = async () => {
      try {
        const response_data = await get_dashboard_data();
        set_dashboard_data(response_data);
      } catch (error_data) {
        logError("Failed to load dashboard", { error_message: error_data.message });
      } finally {
        set_is_loading(false);
      }
    };
    load_dashboard();
  }, []);

  if (is_loading || !dashboard_data) {
    return <LoadingSpinner message_text="Loading dashboard metrics..." />;
  }

  const { kpi_data, daily_scan_activity, category_distribution, ocr_status_distribution, recent_documents, latest_activities } =
    dashboard_data;

  return (
    <div>
      <PageHeader
        title_text="Dashboard"
        subtitle_text="Intelligent Document Scanning & Data Extraction"
        actions_slot={
          <Link to="/new-scan">
            <Button icon={ScanLine}>New Scan</Button>
          </Link>
        }
      />

      {/* KPI cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        <KpiCard label_text="Total Documents Scanned" value_number={kpi_data.total_documents_scanned} icon={FileText} accent_class="bg-blue-50 text-blue-600" />
        <KpiCard label_text="Total Pages Scanned" value_number={kpi_data.total_pages_scanned} icon={Layers3} accent_class="bg-sky-50 text-sky-600" />
        <KpiCard label_text="OCR Processed" value_number={kpi_data.ocr_processed} icon={FileCheck2} accent_class="bg-indigo-50 text-indigo-600" />
        <KpiCard label_text="Pending Validation" value_number={kpi_data.pending_validation} icon={ShieldAlert} accent_class="bg-amber-50 text-amber-600" />
        <KpiCard label_text="Approved Documents" value_number={kpi_data.approved_documents} icon={FileCheck2} accent_class="bg-emerald-50 text-emerald-600" />
        <KpiCard label_text="Failed Processing" value_number={kpi_data.failed_processing} icon={FileWarning} accent_class="bg-rose-50 text-rose-600" />
      </div>

      {/* Charts row */}
      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Daily Scanning Activity</h2>
          <div className="flex h-64 items-center justify-center">
            {daily_scan_activity.length === 0 ? (
              <p className="text-sm text-slate-400">No scans yet — activity will appear after you scan documents.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={daily_scan_activity}>
                  <defs>
                    <linearGradient id="scanFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="day_label" tick={{ fontSize: 12 }} stroke="#94a3b8" />
                  <YAxis tick={{ fontSize: 12 }} stroke="#94a3b8" />
                  <Tooltip />
                  <Area type="monotone" dataKey="scan_count" stroke="#2563eb" fill="url(#scanFill)" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Document Category Distribution</h2>
          <div className="flex h-64 items-center justify-center">
            {category_distribution.length === 0 ? (
              <p className="text-sm text-slate-400">No category data yet.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={category_distribution} dataKey="document_count" nameKey="category_name" innerRadius={55} outerRadius={90} paddingAngle={2}>
                    {category_distribution.map((entry_item, index_number) => (
                      <Cell key={entry_item.category_name} fill={chart_colors[index_number % chart_colors.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">OCR Processing Status</h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={ocr_status_distribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="status_name" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                <YAxis tick={{ fontSize: 12 }} stroke="#94a3b8" />
                <Tooltip />
                <Bar dataKey="status_count" fill="#2563eb" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Recent documents */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-800">Recent Scanned Documents</h2>
            <Link to="/document-library" className="text-sm font-medium text-blue-600 hover:text-blue-700">
              View library
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-2 py-2 font-medium">Reference</th>
                  <th className="px-2 py-2 font-medium">Title</th>
                  <th className="px-2 py-2 font-medium">Category</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {recent_documents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-2 py-8 text-center text-sm text-slate-400">
                      No documents scanned yet.
                    </td>
                  </tr>
                ) : (
                  recent_documents.map((document_item) => (
                    <tr key={document_item.document_id} className="border-b border-slate-100 last:border-0">
                      <td className="px-2 py-3 font-medium text-slate-800">{document_item.reference_number}</td>
                      <td className="px-2 py-3 text-slate-600">{document_item.document_title}</td>
                      <td className="px-2 py-3 text-slate-600">{document_item.category_name}</td>
                      <td className="px-2 py-3">
                        <StatusBadge status_key={document_item.processing_status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Latest activities */}
      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-sm font-semibold text-slate-800">Latest Processing Activities</h2>
        {latest_activities.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-400">No activity yet.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {latest_activities.map((activity_item) => (
              <div key={activity_item.activity_id} className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
                <p className="text-sm text-slate-800">{activity_item.activity_text}</p>
                <p className="mt-1 text-xs text-slate-500">{activity_item.activity_time}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
