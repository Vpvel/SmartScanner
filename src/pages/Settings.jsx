/**
 * Settings — application, scanner bridge, and integration preferences.
 * Process: present editable configuration forms bound to environment-backed
 * defaults; persist non-sensitive UI preferences in session memory only.
 */
import { useEffect, useState } from "react";
import {
  BellRing,
  Cloud,
  Copy,
  Database,
  Download,
  FolderOpen,
  HardDrive,
  Mail,
  RefreshCw,
  Save,
  Send,
  Server,
  ShieldCheck,
} from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import UserManagementCard from "../components/settings/UserManagementCard";
import { DOCUMENT_CATEGORIES, LOCAL_STORAGE_ROOT } from "../constants/documentCategories";
import {
  get_local_storage_info,
  get_mysql_status,
  get_sqlite_export_url,
  get_sqlite_status,
  open_local_folder,
  sync_folders_to_sqlite,
  sync_records_to_mysql,
  test_mysql_connection,
  update_mysql_config,
  update_storage_mode,
} from "../services/localStorageService";
import {
  get_unlimited_ocr_status,
  update_unlimited_ocr_config,
} from "../services/ocrEngines/unlimitedOcr";
import {
  get_daily_bill_report,
  get_mail_status,
  send_daily_bill_report,
  update_mail_config,
  verify_mail_connection,
} from "../services/mailService";
import { get_today_iso_date } from "../constants/manualWorkflows";
import { useAppContext } from "../context/AppContext";
import { copy_text_to_clipboard } from "../utils/common";
import { get_firebase_config_summary } from "../services/firebaseClient";
import {
  is_firebase_sync_enabled,
  set_firebase_sync_enabled,
  sync_all_documents_to_firestore,
  test_firestore_connection,
} from "../services/firebaseCloudService";
import {
  enable_fcm_notifications,
  get_fcm_environment_status,
  get_stored_vapid_key,
  set_stored_vapid_key,
} from "../services/fcmService";
import { search_documents } from "../services/documentService";

const STORAGE_MODE_OPTIONS = [
  {
    value: "both",
    title: "Folder + SQLite (Recommended)",
    description: "Saves document.json, ocr.json, and images on D: drive AND indexes everything in smartscanner.db.",
  },
  {
    value: "sqlite",
    title: "SQLite Only (+ Images)",
    description: "Stores all record data inside smartscanner.db; scanned/uploaded images remain on D: drive.",
  },
  {
    value: "folder",
    title: "D: Folders Only",
    description: "Saves JSON and image files inside category folders without writing to SQLite.",
  },
  {
    value: "mysql",
    title: "MySQL (Docker) + Images",
    description: "Stores all records and line items inside Dockerized MySQL 8.4; images stay on D: drive.",
  },
];

const format_bytes = (bytes_value = 0) => {
  if (bytes_value < 1024) return `${bytes_value} B`;
  if (bytes_value < 1024 * 1024) return `${(bytes_value / 1024).toFixed(1)} KB`;
  return `${(bytes_value / (1024 * 1024)).toFixed(2)} MB`;
};

export default function Settings() {
  const { show_toast, user_role } = useAppContext();
  const [storage_info, set_storage_info] = useState(null);
  const [sqlite_status, set_sqlite_status] = useState(null);
  const [unlimited_status, set_unlimited_status] = useState(null);
  const [unlimited_form, set_unlimited_form] = useState({
    endpoint_url: "http://127.0.0.1:8000",
    model_id: "baidu/Unlimited-OCR",
    api_mode: "auto",
  });
  const [is_unlimited_busy, set_is_unlimited_busy] = useState(false);
  const [mail_status, set_mail_status] = useState(null);
  const [mail_form, set_mail_form] = useState({
    smtp_host: "smtp.zoho.in",
    smtp_port: 465,
    smtp_user: "devops@skmegg.com",
    from_email: "devops@skmegg.com",
    to_emails: "devops@skmegg.com",
    smtp_pass: "",
  });
  const [mail_report_date, set_mail_report_date] = useState(get_today_iso_date);
  const [mail_preview, set_mail_preview] = useState(null);
  const [mail_error, set_mail_error] = useState("");
  const [is_mail_busy, set_is_mail_busy] = useState(false);
  const [storage_error, set_storage_error] = useState("");
  const [is_sqlite_busy, set_is_sqlite_busy] = useState(false);
  const [mysql_status, set_mysql_status] = useState(null);
  const [mysql_form, set_mysql_form] = useState({
    host: "127.0.0.1",
    port: 3306,
    database: "smartscanner",
    user: "smartscanner",
    password: "",
  });
  const [mysql_error, set_mysql_error] = useState("");
  const [is_mysql_busy, set_is_mysql_busy] = useState(false);

  const firebase_summary = get_firebase_config_summary();
  const [firebase_sync_on, set_firebase_sync_on] = useState(is_firebase_sync_enabled);
  const [firebase_test_result, set_firebase_test_result] = useState(null);
  const [firebase_error, set_firebase_error] = useState("");
  const [is_firebase_busy, set_is_firebase_busy] = useState(false);
  const [fcm_vapid_key, set_fcm_vapid_key] = useState(get_stored_vapid_key);
  const [fcm_env_status, set_fcm_env_status] = useState(get_fcm_environment_status);

  const load_storage_info = async () => {
    try {
      const [info, sqlite_meta, uocr_meta, mail_meta, mysql_meta] = await Promise.all([
        get_local_storage_info(),
        get_sqlite_status().catch(() => null),
        get_unlimited_ocr_status().catch(() => null),
        get_mail_status(mail_report_date).catch(() => null),
        get_mysql_status().catch(() => null),
      ]);
      set_storage_info(info);
      set_sqlite_status(sqlite_meta);
      if (mysql_meta) {
        set_mysql_status(mysql_meta);
        if (mysql_meta.config) {
          set_mysql_form((prev) => ({
            ...prev,
            host: mysql_meta.config.host || "127.0.0.1",
            port: mysql_meta.config.port || 3306,
            database: mysql_meta.config.database || "smartscanner",
            user: mysql_meta.config.user || "smartscanner",
            password: "",
          }));
        }
      }
      if (uocr_meta) {
        set_unlimited_status(uocr_meta);
        set_unlimited_form({
          endpoint_url: uocr_meta.endpoint_url || "http://127.0.0.1:8000",
          model_id: uocr_meta.model_id || "baidu/Unlimited-OCR",
          api_mode: uocr_meta.api_mode || "auto",
        });
      }
      if (mail_meta) {
        set_mail_status(mail_meta);
        set_mail_preview(mail_meta.today_summary || null);
        if (mail_meta.config) {
          set_mail_form((prev) => ({
            ...prev,
            smtp_host: mail_meta.config.smtp_host || "smtp.zoho.in",
            smtp_port: mail_meta.config.smtp_port || 465,
            smtp_user: mail_meta.config.smtp_user || "devops@skmegg.com",
            from_email: mail_meta.config.from_email || "devops@skmegg.com",
            to_emails: mail_meta.config.to_emails || "devops@skmegg.com",
            smtp_pass: "",
          }));
        }
      }
      set_storage_error("");
    } catch {
      set_storage_info(null);
      set_sqlite_status(null);
      set_storage_error("Scanner bridge offline — start scanner-bridge to connect D: drive storage.");
    }
  };

  useEffect(() => {
    let is_cancelled = false;
    const fetch_info = async () => {
      try {
        const [info, sqlite_meta, uocr_meta, mail_meta, mysql_meta] = await Promise.all([
          get_local_storage_info(),
          get_sqlite_status().catch(() => null),
          get_unlimited_ocr_status().catch(() => null),
          get_mail_status().catch(() => null),
          get_mysql_status().catch(() => null),
        ]);
        if (!is_cancelled) {
          set_storage_info(info);
          set_sqlite_status(sqlite_meta);
          if (mysql_meta) {
            set_mysql_status(mysql_meta);
            if (mysql_meta.config) {
              set_mysql_form({
                host: mysql_meta.config.host || "127.0.0.1",
                port: mysql_meta.config.port || 3306,
                database: mysql_meta.config.database || "smartscanner",
                user: mysql_meta.config.user || "smartscanner",
                password: "",
              });
            }
          }
          if (uocr_meta) {
            set_unlimited_status(uocr_meta);
            set_unlimited_form({
              endpoint_url: uocr_meta.endpoint_url || "http://127.0.0.1:8000",
              model_id: uocr_meta.model_id || "baidu/Unlimited-OCR",
              api_mode: uocr_meta.api_mode || "auto",
            });
          }
          if (mail_meta) {
            set_mail_status(mail_meta);
            set_mail_preview(mail_meta.today_summary || null);
            if (mail_meta.config) {
              set_mail_form({
                smtp_host: mail_meta.config.smtp_host || "smtp.zoho.in",
                smtp_port: mail_meta.config.smtp_port || 465,
                smtp_user: mail_meta.config.smtp_user || "devops@skmegg.com",
                from_email: mail_meta.config.from_email || "devops@skmegg.com",
                to_emails: mail_meta.config.to_emails || "devops@skmegg.com",
                smtp_pass: "",
              });
            }
          }
          set_storage_error("");
        }
      } catch {
        if (!is_cancelled) {
          set_storage_info(null);
          set_sqlite_status(null);
          set_storage_error(
            "Scanner bridge offline — start scanner-bridge to connect D: drive storage."
          );
        }
      }
    };
    fetch_info();
    return () => {
      is_cancelled = true;
    };
  }, []);

  const handle_save_unlimited_config = async () => {
    set_is_unlimited_busy(true);
    try {
      await update_unlimited_ocr_config(unlimited_form);
      const checked = await get_unlimited_ocr_status();
      set_unlimited_status(checked);
      show_toast(
        checked.online
          ? "Unlimited-OCR saved & connected"
          : "Config saved (server currently offline)",
        checked.online ? "success" : "info"
      );
    } catch (error_data) {
      show_toast(
        error_data.response?.data?.error_message ||
          error_data.message ||
          "Failed to save Unlimited-OCR config",
        "error"
      );
    } finally {
      set_is_unlimited_busy(false);
    }
  };

  const handle_test_unlimited = async () => {
    set_is_unlimited_busy(true);
    try {
      const checked = await get_unlimited_ocr_status();
      set_unlimited_status(checked);
      show_toast(
        checked.online
          ? `Connected to ${checked.endpoint_url}`
          : `Offline: ${checked.error_message || "unreachable"}`,
        checked.online ? "success" : "error"
      );
    } catch {
      show_toast("Scanner bridge offline", "error");
    } finally {
      set_is_unlimited_busy(false);
    }
  };

  const handle_mode_change = async (next_mode) => {
    set_is_sqlite_busy(true);
    try {
      const res = await update_storage_mode(next_mode);
      set_sqlite_status(res);
      await load_storage_info();
      show_toast(`Local save mode switched to "${next_mode}"`, "success");
    } catch (error_data) {
      show_toast(error_data.message || "Failed to update storage mode", "error");
    } finally {
      set_is_sqlite_busy(false);
    }
  };

  const handle_sync_sqlite = async () => {
    set_is_sqlite_busy(true);
    try {
      const res = await sync_folders_to_sqlite();
      set_sqlite_status(res.status || sqlite_status);
      show_toast(`Synced ${res.synced_count} folder record(s) into SQLite`, "success");
    } catch (error_data) {
      show_toast(error_data.message || "SQLite sync failed", "error");
    } finally {
      set_is_sqlite_busy(false);
    }
  };

  const handle_save_mysql_config = async () => {
    set_is_mysql_busy(true);
    set_mysql_error("");
    try {
      const res = await update_mysql_config({
        host: mysql_form.host,
        port: Number(mysql_form.port),
        database: mysql_form.database,
        user: mysql_form.user,
        ...(mysql_form.password ? { password: mysql_form.password } : {}),
      });
      set_mysql_status(res);
      set_mysql_form((prev) => ({ ...prev, password: "" }));
      show_toast(
        res.online ? "MySQL config saved & connected" : "MySQL config saved (server offline)",
        res.online ? "success" : "info"
      );
    } catch (error_data) {
      const msg = error_data.response?.data?.error_message || error_data.message || "Failed to save MySQL config";
      set_mysql_error(msg);
      show_toast(msg, "error");
    } finally {
      set_is_mysql_busy(false);
    }
  };

  const handle_test_mysql = async () => {
    set_is_mysql_busy(true);
    set_mysql_error("");
    try {
      const res = await test_mysql_connection();
      set_mysql_status(res);
      show_toast(`Connected to MySQL ${res.version || ""}`.trim(), "success");
    } catch (error_data) {
      const payload = error_data.response?.data;
      if (payload) set_mysql_status(payload);
      const msg = payload?.error_message || error_data.message || "MySQL connection failed";
      set_mysql_error(msg);
      show_toast(msg, "error");
    } finally {
      set_is_mysql_busy(false);
    }
  };

  const handle_sync_mysql = async () => {
    set_is_mysql_busy(true);
    set_mysql_error("");
    try {
      const res = await sync_records_to_mysql();
      if (res.status) set_mysql_status(res.status);
      show_toast(`Synced ${res.synced_count} record(s) to MySQL`, "success");
    } catch (error_data) {
      const msg = error_data.response?.data?.error_message || error_data.message || "MySQL sync failed";
      set_mysql_error(msg);
      show_toast(msg, "error");
    } finally {
      set_is_mysql_busy(false);
    }
  };

  const handle_save_mail_config = async () => {
    set_is_mail_busy(true);
    set_mail_error("");
    try {
      await update_mail_config({
        smtp_host: mail_form.smtp_host,
        smtp_port: Number(mail_form.smtp_port),
        smtp_user: mail_form.smtp_user,
        from_email: mail_form.from_email,
        to_emails: mail_form.to_emails,
        ...(mail_form.smtp_pass ? { smtp_pass: mail_form.smtp_pass } : {}),
      });
      const fresh_status = await get_mail_status(mail_report_date);
      set_mail_status(fresh_status);
      set_mail_preview(fresh_status.today_summary || null);
      set_mail_form((prev) => ({ ...prev, smtp_pass: "" }));
      show_toast("Zoho Mail settings saved locally", "success");
    } catch (error_data) {
      const msg = error_data.response?.data?.error_message || error_data.message || "Failed to save mail config";
      set_mail_error(msg);
      show_toast(msg, "error");
    } finally {
      set_is_mail_busy(false);
    }
  };

  const handle_verify_mail = async () => {
    set_is_mail_busy(true);
    set_mail_error("");
    try {
      const res = await verify_mail_connection();
      show_toast(`SMTP login verified (${res.smtp_host}:${res.smtp_port})`, "success");
    } catch (error_data) {
      const msg = error_data.response?.data?.error_message || error_data.message || "SMTP verification failed";
      set_mail_error(msg);
      show_toast(msg, "error");
    } finally {
      set_is_mail_busy(false);
    }
  };

  const handle_preview_mail_report = async (target_date = mail_report_date) => {
    set_is_mail_busy(true);
    set_mail_error("");
    try {
      const preview = await get_daily_bill_report(target_date);
      set_mail_preview(preview);
    } catch (error_data) {
      const msg = error_data.response?.data?.error_message || error_data.message || "Failed to load report preview";
      set_mail_error(msg);
    } finally {
      set_is_mail_busy(false);
    }
  };

  const handle_send_daily_mail = async () => {
    set_is_mail_busy(true);
    set_mail_error("");
    try {
      const res = await send_daily_bill_report({
        report_date: mail_report_date,
        to_emails: mail_form.to_emails,
      });
      const fresh_status = await get_mail_status(mail_report_date);
      set_mail_status(fresh_status);
      set_mail_preview(fresh_status.today_summary || null);
      show_toast(
        `Daily bill report sent (${res.total_bills} bill${res.total_bills === 1 ? "" : "s"}) to ${res.recipients}`,
        "success"
      );
    } catch (error_data) {
      const msg = error_data.response?.data?.error_message || error_data.message || "Failed to send report email";
      set_mail_error(msg);
      const fresh_status = await get_mail_status(mail_report_date).catch(() => null);
      if (fresh_status) {
        set_mail_status(fresh_status);
      }
      show_toast(msg, "error");
    } finally {
      set_is_mail_busy(false);
    }
  };

  const handle_toggle_firebase_sync = (checked_val) => {
    set_firebase_sync_on(checked_val);
    set_firebase_sync_enabled(checked_val);
    show_toast(
      checked_val ? "Cloud Firestore auto-sync enabled" : "Cloud Firestore auto-sync paused",
      "info"
    );
  };

  const handle_test_firestore = async () => {
    set_is_firebase_busy(true);
    set_firebase_error("");
    try {
      const res = await test_firestore_connection();
      set_firebase_test_result(res);
      show_toast(
        `Firestore connected (${res.project_id}) · ${res.document_count} cloud record(s)`,
        "success"
      );
    } catch (error_data) {
      const msg = error_data?.message || "Firestore connection failed";
      set_firebase_error(msg);
      show_toast(msg, "error");
    } finally {
      set_is_firebase_busy(false);
    }
  };

  const handle_sync_all_firestore = async () => {
    set_is_firebase_busy(true);
    set_firebase_error("");
    try {
      const local_res = await search_documents({});
      const docs = local_res?.documents || [];
      const sync_res = await sync_all_documents_to_firestore(docs);
      const checked = await test_firestore_connection().catch(() => null);
      if (checked) set_firebase_test_result(checked);
      show_toast(
        `Synced ${sync_res.synced_count} record(s) to Cloud Firestore${
          sync_res.failed_count > 0 ? ` (${sync_res.failed_count} failed)` : ""
        }`,
        sync_res.failed_count > 0 ? "info" : "success"
      );
    } catch (error_data) {
      const msg = error_data?.message || "Bulk Firestore sync failed";
      set_firebase_error(msg);
      show_toast(msg, "error");
    } finally {
      set_is_firebase_busy(false);
    }
  };

  const handle_enable_fcm = async () => {
    set_is_firebase_busy(true);
    set_firebase_error("");
    try {
      set_stored_vapid_key(fcm_vapid_key);
      const res = await enable_fcm_notifications({ vapid_key: fcm_vapid_key });
      set_fcm_env_status(get_fcm_environment_status());
      show_toast(`FCM notifications enabled (${res.token.slice(0, 10)}...)`, "success");
    } catch (error_data) {
      set_fcm_env_status(get_fcm_environment_status());
      const msg = error_data?.message || "Failed to enable FCM push notifications";
      set_firebase_error(msg);
      show_toast(msg, "error");
    } finally {
      set_is_firebase_busy(false);
    }
  };

  // Non-sensitive UI/settings state (never store document payloads)
  const [settings_state, set_settings_state] = useState({
    organization_name: "SmartScanner Enterprise",
    default_dpi: 300,
    default_color_mode: "Color",
    default_paper_size: "A4",
    api_base_url: import.meta.env.VITE_API_BASE_URL || "",
    scanner_bridge_url: import.meta.env.VITE_SCANNER_BRIDGE_URL || "",
    socket_url: import.meta.env.VITE_SOCKET_URL || "",
    use_mock_api: String(import.meta.env.VITE_USE_MOCK_API || "true") === "true",
    enable_auto_ocr: true,
    enable_email_alerts: false,
    reviewer_role_label: user_role,
  });

  /**
   * Apply settings in-session and confirm to the operator.
   */
  const handle_save_settings = () => {
    show_toast("Settings saved for this session", "success");
  };

  return (
    <div>
      <PageHeader
        title_text="Settings"
        subtitle_text="Scanner defaults, API endpoints, and operator preferences"
        actions_slot={
          <Button icon={Save} onClick={handle_save_settings}>
            Save Settings
          </Button>
        }
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                <HardDrive size={20} />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-800">Local D-Drive Storage</h2>
                <p className="font-mono text-xs text-slate-500">
                  {storage_info?.storage_root || LOCAL_STORAGE_ROOT}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" icon={RefreshCw} onClick={load_storage_info}>
                Refresh
              </Button>
              <Button
                size="sm"
                variant="secondary"
                icon={FolderOpen}
                onClick={() =>
                  open_local_folder().catch(() =>
                    show_toast("Bridge offline — cannot open D: folder", "error")
                  )
                }
              >
                Open Root Folder
              </Button>
            </div>
          </div>

          {storage_error ? (
            <p className="mb-4 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-700">
              {storage_error}
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {DOCUMENT_CATEGORIES.map((category_item) => {
              const live_meta = (storage_info?.categories || []).find(
                (item) => item.category_key === category_item.category_key
              );
              return (
                <div
                  key={category_item.category_key}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-4"
                >
                  <p className="text-sm font-semibold text-slate-800">
                    {category_item.category_name}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {live_meta ? `${live_meta.document_count} saved record(s)` : "Folder configured"}
                  </p>
                  <button
                    type="button"
                    className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700"
                    onClick={() =>
                      open_local_folder({ category_key: category_item.category_key }).catch(() =>
                        show_toast("Bridge offline — cannot open folder", "error")
                      )
                    }
                  >
                    <FolderOpen size={13} /> Open subfolder
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Local SQLite Database Options */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                <Database size={20} />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-800">
                  Local SQLite Database Save Options
                </h2>
                <p className="break-all font-mono text-xs text-slate-500">
                  {sqlite_status?.db_path || `${LOCAL_STORAGE_ROOT}\\smartscanner.db`}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                icon={RefreshCw}
                is_loading={is_sqlite_busy}
                is_disabled={!sqlite_status}
                onClick={handle_sync_sqlite}
              >
                Sync Folders → SQLite
              </Button>
              {sqlite_status?.exists ? (
                <a
                  href={get_sqlite_export_url()}
                  download="smartscanner.db"
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                >
                  <Download size={14} /> Download .db Backup
                </a>
              ) : null}
            </div>
          </div>

          {sqlite_status ? (
            <div className="mb-4 grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                <p className="text-[11px] uppercase tracking-wide text-slate-500">Engine</p>
                <p className="mt-0.5 text-sm font-semibold text-slate-800">
                  {sqlite_status.engine} (WAL)
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                <p className="text-[11px] uppercase tracking-wide text-slate-500">DB Size</p>
                <p className="mt-0.5 text-sm font-semibold text-slate-800 tabular-nums">
                  {format_bytes(sqlite_status.size_bytes)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                <p className="text-[11px] uppercase tracking-wide text-slate-500">Documents</p>
                <p className="mt-0.5 text-sm font-semibold text-slate-800 tabular-nums">
                  {sqlite_status.document_count}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                <p className="text-[11px] uppercase tracking-wide text-slate-500">Material Rows</p>
                <p className="mt-0.5 text-sm font-semibold text-slate-800 tabular-nums">
                  {sqlite_status.material_item_count}
                </p>
              </div>
            </div>
          ) : null}

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {STORAGE_MODE_OPTIONS.map((option_item) => {
              const is_selected = (sqlite_status?.storage_mode || "both") === option_item.value;
              return (
                <button
                  key={option_item.value}
                  type="button"
                  disabled={is_sqlite_busy || !sqlite_status}
                  onClick={() => handle_mode_change(option_item.value)}
                  className={`rounded-xl border p-4 text-left transition disabled:opacity-60 ${
                    is_selected
                      ? "border-blue-600 bg-blue-50/70 ring-2 ring-blue-100"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900">{option_item.title}</p>
                    <span
                      className={`h-3.5 w-3.5 rounded-full border-2 ${
                        is_selected ? "border-blue-600 bg-blue-600" : "border-slate-300"
                      }`}
                    />
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    {option_item.description}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        {/* MySQL 8.4 (Docker) Database Configuration */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-50 text-cyan-700">
                <Database size={20} />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  MySQL 8.4 Database (Docker)
                </h2>
                <p className="text-xs text-slate-500">
                  Run MySQL in Docker via <code>docker-compose.yml</code> while{" "}
                  <code>scanner-bridge</code> keeps WIA scanning & D: drive images native on Windows.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${
                  mysql_status?.online
                    ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                    : "bg-amber-50 text-amber-700 ring-amber-200"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    mysql_status?.online ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                {mysql_status?.online
                  ? `Online${mysql_status.version ? ` (${mysql_status.version})` : ""}`
                  : "Offline"}
              </span>
              <Button
                size="sm"
                variant="secondary"
                icon={RefreshCw}
                is_loading={is_mysql_busy}
                onClick={handle_test_mysql}
              >
                Test MySQL
              </Button>
              <Button
                size="sm"
                variant="secondary"
                icon={Database}
                is_loading={is_mysql_busy}
                onClick={handle_sync_mysql}
              >
                Sync Records → MySQL
              </Button>
              <Button
                size="sm"
                icon={Save}
                is_loading={is_mysql_busy}
                onClick={handle_save_mysql_config}
              >
                Save MySQL Config
              </Button>
            </div>
          </div>

          {mysql_status?.online ? (
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                <p className="text-[11px] uppercase tracking-wide text-slate-500">Documents</p>
                <p className="mt-0.5 text-sm font-semibold text-slate-800 tabular-nums">
                  {mysql_status.document_count}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                <p className="text-[11px] uppercase tracking-wide text-slate-500">Material Rows</p>
                <p className="mt-0.5 text-sm font-semibold text-slate-800 tabular-nums">
                  {mysql_status.material_item_count}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5">
                <p className="text-[11px] uppercase tracking-wide text-slate-500">Mail Logs</p>
                <p className="mt-0.5 text-sm font-semibold text-slate-800 tabular-nums">
                  {mysql_status.mail_log_count}
                </p>
              </div>
            </div>
          ) : null}

          <div className="grid gap-3 md:grid-cols-5">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Host</label>
              <input
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                value={mysql_form.host}
                onChange={(event) =>
                  set_mysql_form((prev) => ({ ...prev, host: event.target.value }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Port</label>
              <input
                type="number"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                value={mysql_form.port}
                onChange={(event) =>
                  set_mysql_form((prev) => ({ ...prev, port: event.target.value }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Database</label>
              <input
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                value={mysql_form.database}
                onChange={(event) =>
                  set_mysql_form((prev) => ({ ...prev, database: event.target.value }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Username</label>
              <input
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                value={mysql_form.user}
                onChange={(event) =>
                  set_mysql_form((prev) => ({ ...prev, user: event.target.value }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">
                Password (local only)
              </label>
              <input
                type="password"
                autoComplete="new-password"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                placeholder={mysql_status?.config?.has_password ? "Stored in .env.local" : "Enter MYSQL_PASSWORD"}
                value={mysql_form.password}
                onChange={(event) =>
                  set_mysql_form((prev) => ({ ...prev, password: event.target.value }))
                }
              />
            </div>
          </div>

          <p className="mt-2 text-[11px] text-slate-500">
            Start Docker stack:{" "}
            <code>Copy-Item .env.docker.example .env.docker; docker compose --env-file .env.docker up -d</code>{" "}
            · Password is saved strictly in gitignored <code>scanner-bridge/.env.local</code>.
          </p>

          {mysql_error || (mysql_status?.error_message && !mysql_status.online) ? (
            <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {mysql_error || mysql_status.error_message}. See <code>docker/README.md</code> for setup instructions.
            </p>
          ) : null}
        </section>

        {/* Unlimited-OCR (baidu/Unlimited-OCR) server configuration */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <Server size={20} />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-800">
                  Unlimited-OCR Server (baidu/Unlimited-OCR)
                </h2>
                <p className="text-xs text-slate-500">
                  Connect to a vLLM, SGLang, or unlimited-ocr-server/server.py GPU endpoint for one-shot multi-page parsing.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${
                  unlimited_status?.online
                    ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                    : "bg-amber-50 text-amber-700 ring-amber-200"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    unlimited_status?.online ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                {unlimited_status?.online ? "Online" : "Offline"}
              </span>
              <Button
                size="sm"
                variant="secondary"
                is_loading={is_unlimited_busy}
                onClick={handle_test_unlimited}
              >
                Test Connection
              </Button>
              <Button
                size="sm"
                icon={Save}
                is_loading={is_unlimited_busy}
                onClick={handle_save_unlimited_config}
              >
                Save Config
              </Button>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Server URL</label>
              <input
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
                placeholder="http://127.0.0.1:8000"
                value={unlimited_form.endpoint_url}
                onChange={(event) =>
                  set_unlimited_form((prev) => ({ ...prev, endpoint_url: event.target.value }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">Model ID</label>
              <input
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
                placeholder="baidu/Unlimited-OCR"
                value={unlimited_form.model_id}
                onChange={(event) =>
                  set_unlimited_form((prev) => ({ ...prev, model_id: event.target.value }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">API Mode</label>
              <select
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                value={unlimited_form.api_mode}
                onChange={(event) =>
                  set_unlimited_form((prev) => ({ ...prev, api_mode: event.target.value }))
                }
              >
                <option value="auto">Auto (OpenAI /v1 then /ocr)</option>
                <option value="openai">OpenAI / vLLM (/v1/chat/completions)</option>
                <option value="native">Native FastAPI (/ocr)</option>
              </select>
            </div>
          </div>

          {unlimited_status?.error_message && !unlimited_status.online ? (
            <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {unlimited_status.error_message}. See <code>unlimited-ocr-server/README.md</code> for setup on a 12 GB+ CUDA GPU.
            </p>
          ) : null}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm xl:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
                <Mail size={20} />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Daily Bill Report Email (Zoho Mail)
                </h2>
                <p className="text-xs text-slate-500">
                  Tracks daily bills across all categories except Vehicle Entry · Manual send via{" "}
                  <code>{mail_form.smtp_host}:{mail_form.smtp_port}</code>
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
                  mail_status?.config?.has_password
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-amber-50 text-amber-700"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    mail_status?.config?.has_password ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                {mail_status?.config?.has_password ? "Password Configured (Local)" : "Password Missing"}
              </span>
              <Button
                size="sm"
                variant="secondary"
                icon={ShieldCheck}
                is_loading={is_mail_busy}
                onClick={handle_verify_mail}
              >
                Test Login
              </Button>
              <Button
                size="sm"
                icon={Save}
                is_loading={is_mail_busy}
                onClick={handle_save_mail_config}
              >
                Save Mail Config
              </Button>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">SMTP Host</label>
              <input
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                value={mail_form.smtp_host}
                onChange={(event) =>
                  set_mail_form((prev) => ({ ...prev, smtp_host: event.target.value }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">SMTP Port</label>
              <input
                type="number"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                value={mail_form.smtp_port}
                onChange={(event) =>
                  set_mail_form((prev) => ({ ...prev, smtp_port: event.target.value }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">
                Sender / Zoho User
              </label>
              <input
                type="email"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                value={mail_form.smtp_user}
                onChange={(event) =>
                  set_mail_form((prev) => ({
                    ...prev,
                    smtp_user: event.target.value,
                    from_email: event.target.value,
                  }))
                }
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-500">
                Recipient Email(s) (comma-separated)
              </label>
              <input
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                placeholder="devops@skmegg.com, manager@skmegg.com"
                value={mail_form.to_emails}
                onChange={(event) =>
                  set_mail_form((prev) => ({ ...prev, to_emails: event.target.value }))
                }
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">
                Update SMTP Password (local only)
              </label>
              <input
                type="password"
                autoComplete="new-password"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                placeholder={mail_status?.config?.has_password ? "Stored in .env.local" : "Enter password"}
                value={mail_form.smtp_pass}
                onChange={(event) =>
                  set_mail_form((prev) => ({ ...prev, smtp_pass: event.target.value }))
                }
              />
            </div>
          </div>

          <p className="mt-2 text-[11px] text-slate-500">
            Credentials are stored strictly in untracked <code>scanner-bridge/.env.local</code>{" "}
            (gitignored) and never saved in SQLite or pushed to GitHub. Rotate your password or use
            a Zoho App-Specific Password if MFA is enabled.
          </p>

          <div className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Report Date
                </label>
                <input
                  type="date"
                  className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  value={mail_report_date}
                  onChange={(event) => {
                    const next_date = event.target.value;
                    set_mail_report_date(next_date);
                    handle_preview_mail_report(next_date);
                  }}
                />
              </div>
              <div className="text-xs text-slate-700">
                <p className="font-semibold text-slate-900">
                  {mail_preview?.total_bills ?? 0} bill(s) recorded on {mail_report_date}
                </p>
                <p className="text-slate-500">
                  Manual: {mail_preview?.manual_count ?? 0} · Scan: {mail_preview?.scan_count ?? 0} ·
                  OCR Done: {mail_preview?.ocr_completed_count ?? 0}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                icon={RefreshCw}
                is_loading={is_mail_busy}
                onClick={() => handle_preview_mail_report(mail_report_date)}
              >
                Refresh Count
              </Button>
              <Button
                size="sm"
                icon={Send}
                is_loading={is_mail_busy}
                onClick={handle_send_daily_mail}
              >
                Send Daily Report Now
              </Button>
            </div>
          </div>

          {mail_error ? (
            <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {mail_error}
            </p>
          ) : null}

          {Array.isArray(mail_status?.logs) && mail_status.logs.length > 0 ? (
            <div className="mt-4 overflow-x-auto">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Recent Mail Delivery Log
              </p>
              <table className="min-w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Sent At</th>
                    <th className="px-3 py-2">Report Date</th>
                    <th className="px-3 py-2">Bills</th>
                    <th className="px-3 py-2">Recipients</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {mail_status.logs.slice(0, 8).map((log_item) => (
                    <tr key={log_item.id} className="border-b border-slate-100 last:border-0">
                      <td className="px-3 py-2 text-slate-600">
                        {new Date(log_item.sent_at).toLocaleString()}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-700">{log_item.report_date}</td>
                      <td className="px-3 py-2 font-semibold text-slate-800">
                        {log_item.total_bills}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{log_item.recipients}</td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 font-medium ${
                            log_item.status === "sent"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                          title={log_item.error_message || ""}
                        >
                          {log_item.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>

        {/* Admin & Gate Security User Creation + Password + FCM Sync */}
        <UserManagementCard />

        {/* Firebase Cloud Firestore, Storage & FCM Push Notifications */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <Cloud size={16} className="text-amber-600" />
                Firebase Cloud (Firestore, Storage & FCM)
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Project:{" "}
                <span className="font-mono font-semibold text-slate-700">
                  {firebase_summary.project_id || "Not configured"}
                </span>{" "}
                · Bucket:{" "}
                <span className="font-mono text-slate-600">
                  {firebase_summary.storage_bucket || "—"}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                icon={RefreshCw}
                is_loading={is_firebase_busy}
                onClick={handle_test_firestore}
              >
                Test Firestore
              </Button>
              <Button
                size="sm"
                icon={Cloud}
                is_loading={is_firebase_busy}
                onClick={handle_sync_all_firestore}
              >
                Sync Local to Cloud
              </Button>
            </div>
          </div>

          {firebase_error ? (
            <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              {firebase_error}
            </div>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-slate-800">
                <span>Auto-sync Entries & Files to Firestore / Storage</span>
                <input
                  type="checkbox"
                  checked={firebase_sync_on}
                  onChange={(event) => handle_toggle_firebase_sync(event.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
              </label>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">
                Saves metadata to <span className="font-mono">smartscanner_documents</span> and
                uploads attachments to date-wise paths{" "}
                <span className="font-mono">smartscanner/&lt;category&gt;/&lt;YYYY-MM-DD&gt;/</span>.
              </p>
              {firebase_test_result ? (
                <div className="mt-2.5 rounded-lg bg-emerald-50 px-2.5 py-2 text-[11px] font-medium text-emerald-700">
                  <p>
                    Connected to {firebase_test_result.project_id} ·{" "}
                    {firebase_test_result.document_count} document(s) synced
                  </p>
                  {firebase_test_result.dashboard_summary ? (
                    <p className="mt-1 font-mono text-[10px] text-emerald-800">
                      Dashboard FCM Counts → Total:{" "}
                      {firebase_test_result.dashboard_summary.total_entries ?? 0} | To Scan:{" "}
                      {firebase_test_result.dashboard_summary.total_to_be_scanned ?? 0} | Material:{" "}
                      {firebase_test_result.dashboard_summary.kpi_values?.material_inwards_pending ??
                        0}{" "}
                      | Vehicle/RGP:{" "}
                      {firebase_test_result.dashboard_summary.kpi_values
                        ?.vehicle_and_gate_pass_pending ?? 0}{" "}
                      | Egg:{" "}
                      {firebase_test_result.dashboard_summary.kpi_values?.egg_inward_pending ?? 0}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <BellRing size={14} className="text-blue-600" />
                  FCM Push Notifications
                </span>
                <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                  Permission: {fcm_env_status.notification_permission}
                </span>
              </div>
              <label className="mb-1 mt-2.5 block text-[11px] font-medium text-slate-600">
                Web Push VAPID Key (Firebase Console → Cloud Messaging)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={fcm_vapid_key}
                  onChange={(event) => {
                    set_fcm_vapid_key(event.target.value);
                    set_stored_vapid_key(event.target.value);
                  }}
                  placeholder="Paste public VAPID key (B...)"
                  className="h-9 min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 font-mono text-xs outline-none focus:border-blue-500"
                />
                <Button
                  size="sm"
                  icon={BellRing}
                  is_loading={is_firebase_busy}
                  onClick={handle_enable_fcm}
                >
                  Enable FCM
                </Button>
              </div>
              {fcm_env_status.saved_token ? (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[11px] text-blue-800">
                  <span className="truncate font-mono">{fcm_env_status.saved_token}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copy_text_to_clipboard(fcm_env_status.saved_token);
                      show_toast(ok ? "FCM token copied" : "Copy failed", ok ? "success" : "error");
                    }}
                    className="inline-flex shrink-0 items-center gap-1 font-semibold hover:underline"
                  >
                    <Copy size={11} />
                    Copy
                  </button>
                </div>
              ) : null}
              {!fcm_env_status.is_secure_context ? (
                <p className="mt-2 text-[11px] text-amber-700">
                  Note: Android/mobile FCM Web Push requires HTTPS (HTTP Wi-Fi URLs block Service
                  Workers).
                </p>
              ) : null}
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Organization</h2>
          <label className="mb-1 block text-xs font-medium text-slate-500">Organization name</label>
          <input
            className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.organization_name}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                organization_name: event.target.value,
              }))
            }
          />
          <label className="mb-1 block text-xs font-medium text-slate-500">Operator role</label>
          <input
            className="mb-2 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.reviewer_role_label}
            readOnly
          />
          <p className="text-xs text-slate-500">
            Role-based access controls Approve/Reject and template management actions.
          </p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Scanner Defaults</h2>
          <label className="mb-1 block text-xs font-medium text-slate-500">Default DPI</label>
          <select
            className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.default_dpi}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                default_dpi: Number(event.target.value),
              }))
            }
          >
            {[150, 200, 300, 600].map((dpi_value) => (
              <option key={dpi_value} value={dpi_value}>{dpi_value}</option>
            ))}
          </select>
          <label className="mb-1 block text-xs font-medium text-slate-500">Default color mode</label>
          <select
            className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.default_color_mode}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                default_color_mode: event.target.value,
              }))
            }
          >
            {["Color", "Grayscale", "Black & White"].map((mode_text) => (
              <option key={mode_text} value={mode_text}>{mode_text}</option>
            ))}
          </select>
          <label className="mb-1 block text-xs font-medium text-slate-500">Default paper size</label>
          <select
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.default_paper_size}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                default_paper_size: event.target.value,
              }))
            }
          >
            {["A4", "A5", "Letter", "Custom"].map((size_text) => (
              <option key={size_text} value={size_text}>{size_text}</option>
            ))}
          </select>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">API & Bridge Integration</h2>
          <label className="mb-1 block text-xs font-medium text-slate-500">API base URL</label>
          <input
            className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.api_base_url}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                api_base_url: event.target.value,
              }))
            }
          />
          <label className="mb-1 block text-xs font-medium text-slate-500">Scanner bridge URL</label>
          <input
            className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.scanner_bridge_url}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                scanner_bridge_url: event.target.value,
              }))
            }
          />
          <label className="mb-1 block text-xs font-medium text-slate-500">Socket.IO URL</label>
          <input
            className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.socket_url}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                socket_url: event.target.value,
              }))
            }
          />
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={settings_state.use_mock_api}
              onChange={(event) =>
                set_settings_state((previous_state) => ({
                  ...previous_state,
                  use_mock_api: event.target.checked,
                }))
              }
            />
            Use mock adapters when backend services are unavailable
          </label>
          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            The Canon CanoScan LiDE 300 requires a local Windows TWAIN/WIA bridge. Browsers cannot access the USB scanner directly.
          </p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Workflow Preferences</h2>
          <label className="mb-3 flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={settings_state.enable_auto_ocr}
              onChange={(event) =>
                set_settings_state((previous_state) => ({
                  ...previous_state,
                  enable_auto_ocr: event.target.checked,
                }))
              }
            />
            Automatically queue OCR after save
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={settings_state.enable_email_alerts}
              onChange={(event) =>
                set_settings_state((previous_state) => ({
                  ...previous_state,
                  enable_email_alerts: event.target.checked,
                }))
              }
            />
            Email alerts for failed OCR jobs
          </label>
          <div className="mt-5 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500">
            Sensitive document content is never written to browser local storage. Session toasts and UI preferences only.
          </div>
        </section>
      </div>
    </div>
  );
}
