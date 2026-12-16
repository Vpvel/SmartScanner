/**
 * Daily Bill Summary Email service using Zoho Mail SMTP (nodemailer).
 * Process: load SMTP credentials strictly from untracked scanner-bridge/.env.local
 * or OS environment variables (never stored in SQLite, never returned to browser),
 * aggregate daily bills across all categories EXCEPT vehicle_entry, render a clean
 * HTML + plain-text report, send on manual trigger, and log results in mail_logs.
 */
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import nodemailer from "nodemailer";
import { STORAGE_CATEGORIES, list_documents } from "./localStorage.js";
import {
  add_mail_log,
  get_app_setting,
  get_storage_mode,
  list_mail_logs,
  set_app_setting,
} from "./sqliteStore.js";
import { add_mysql_mail_log } from "./mysqlStore.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOCAL_ENV_PATH = path.join(__dirname, ".env.local");

const DEFAULT_SMTP_HOST = "smtp.zoho.in";
const DEFAULT_SMTP_PORT = 465;
const DEFAULT_EMAIL = "devops@skmegg.com";
const EXCLUDED_CATEGORY_KEYS = new Set(["vehicle_entry"]);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HOST_PATTERN = /^[a-zA-Z0-9.-]+$/;

const strip_header_crlf = (text) => String(text || "").replace(/[\r\n]+/g, " ").trim();

const escape_html = (raw_value) =>
  String(raw_value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const get_local_iso_date = (input_date = new Date()) => {
  const date_obj = input_date instanceof Date ? input_date : new Date(input_date);
  if (Number.isNaN(date_obj.getTime())) {
    return "";
  }
  const year = date_obj.getFullYear();
  const month = String(date_obj.getMonth() + 1).padStart(2, "0");
  const day = String(date_obj.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const normalize_report_date = (raw_date) => {
  const candidate = String(raw_date || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
    return candidate;
  }
  return get_local_iso_date(new Date());
};

/**
 * Parse scanner-bridge/.env.local preserving '#' characters inside password values.
 */
export const load_mail_env = () => {
  if (!fs.existsSync(LOCAL_ENV_PATH)) {
    return { loaded: false, path: LOCAL_ENV_PATH };
  }
  try {
    const raw_content = fs.readFileSync(LOCAL_ENV_PATH, "utf8");
    for (const raw_line of raw_content.split(/\r?\n/)) {
      const trimmed_line = raw_line.trim();
      if (!trimmed_line || trimmed_line.startsWith("#")) {
        continue;
      }
      const eq_index = raw_line.indexOf("=");
      if (eq_index <= 0) {
        continue;
      }
      const key_name = raw_line.slice(0, eq_index).trim();
      let value_text = raw_line.slice(eq_index + 1).replace(/\r$/, "");
      if (
        (value_text.startsWith('"') && value_text.endsWith('"')) ||
        (value_text.startsWith("'") && value_text.endsWith("'"))
      ) {
        value_text = value_text.slice(1, -1);
      }
      if (key_name && !(key_name in process.env)) {
        process.env[key_name] = value_text;
      }
    }
    return { loaded: true, path: LOCAL_ENV_PATH };
  } catch (error_data) {
    console.warn("[mail] failed to read .env.local:", error_data.message);
    return { loaded: false, path: LOCAL_ENV_PATH };
  }
};

/**
 * Persist SMTP_PASS strictly in untracked scanner-bridge/.env.local (never in SQLite/git).
 */
const write_local_smtp_password = async (new_password) => {
  const existing_lines = fs.existsSync(LOCAL_ENV_PATH)
    ? (await fsp.readFile(LOCAL_ENV_PATH, "utf8")).split(/\r?\n/)
    : ["# Local untracked Zoho Mail credentials (gitignored)"];
  let updated = false;
  const next_lines = existing_lines.map((line_text) => {
    if (/^\s*SMTP_PASS\s*=/.test(line_text)) {
      updated = true;
      return `SMTP_PASS=${new_password}`;
    }
    return line_text;
  });
  if (!updated) {
    next_lines.push(`SMTP_PASS=${new_password}`);
  }
  await fsp.writeFile(LOCAL_ENV_PATH, `${next_lines.filter((l, i, arr) => i < arr.length - 1 || l !== "").join("\n")}\n`, "utf8");
  process.env.SMTP_PASS = new_password;
};

const parse_recipient_list = (raw_recipients) =>
  String(raw_recipients || "")
    .split(/[,;]+/)
    .map((item) => item.trim())
    .filter(Boolean);

/**
 * Return non-secret mail configuration + password presence flag.
 */
export const get_mail_config = () => {
  const smtp_host =
    get_app_setting("mail_smtp_host", "") || process.env.SMTP_HOST || DEFAULT_SMTP_HOST;
  const port_raw =
    get_app_setting("mail_smtp_port", "") || process.env.SMTP_PORT || String(DEFAULT_SMTP_PORT);
  const smtp_port = Number(port_raw) || DEFAULT_SMTP_PORT;
  const smtp_user =
    get_app_setting("mail_smtp_user", "") || process.env.SMTP_USER || DEFAULT_EMAIL;
  const from_email =
    get_app_setting("mail_from_email", "") || smtp_user || DEFAULT_EMAIL;
  const to_emails =
    get_app_setting("mail_to_emails", "") || DEFAULT_EMAIL;

  const has_password = Boolean(String(process.env.SMTP_PASS || "").trim());
  return {
    smtp_host,
    smtp_port,
    smtp_user,
    from_email,
    to_emails,
    has_password,
    excluded_categories: Array.from(EXCLUDED_CATEGORY_KEYS),
    env_file: "scanner-bridge/.env.local",
  };
};

/**
 * Validate and persist mail configuration. Optional smtp_pass goes ONLY to .env.local.
 */
export const update_mail_config = async (payload = {}) => {
  const smtp_host = String(payload.smtp_host ?? get_mail_config().smtp_host).trim();
  const smtp_port = Number(payload.smtp_port ?? get_mail_config().smtp_port);
  const smtp_user = String(payload.smtp_user ?? get_mail_config().smtp_user).trim();
  const from_email = String(payload.from_email ?? smtp_user).trim();
  const to_emails_raw = String(payload.to_emails ?? get_mail_config().to_emails).trim();

  if (!smtp_host || !HOST_PATTERN.test(smtp_host)) {
    throw new Error("Invalid SMTP host. Example: smtp.zoho.in");
  }
  if (!Number.isInteger(smtp_port) || smtp_port < 1 || smtp_port > 65535) {
    throw new Error("Invalid SMTP port. Use 465 (SSL) or 587 (TLS).");
  }
  if (!EMAIL_PATTERN.test(smtp_user)) {
    throw new Error("Invalid SMTP username email address.");
  }
  if (!EMAIL_PATTERN.test(from_email)) {
    throw new Error("Invalid From email address.");
  }

  const recipient_list = parse_recipient_list(to_emails_raw);
  if (recipient_list.length === 0) {
    throw new Error("Enter at least one recipient email address.");
  }
  for (const recipient_addr of recipient_list) {
    if (!EMAIL_PATTERN.test(recipient_addr)) {
      throw new Error(`Invalid recipient email: ${recipient_addr}`);
    }
  }

  set_app_setting("mail_smtp_host", smtp_host);
  set_app_setting("mail_smtp_port", String(smtp_port));
  set_app_setting("mail_smtp_user", smtp_user);
  set_app_setting("mail_from_email", from_email);
  set_app_setting("mail_to_emails", recipient_list.join(", "));

  if (typeof payload.smtp_pass === "string" && payload.smtp_pass.length > 0) {
    await write_local_smtp_password(payload.smtp_pass);
  }

  return get_mail_config();
};

/**
 * Create a nodemailer SMTP transport using current config & env password.
 */
const create_smtp_transport = () => {
  const cfg = get_mail_config();
  const smtp_pass = String(process.env.SMTP_PASS || "");
  if (!smtp_pass) {
    throw new Error(
      "SMTP password is not configured. Save it in Settings (stored locally in scanner-bridge/.env.local)."
    );
  }
  const use_ssl = Number(cfg.smtp_port) === 465;
  return {
    cfg,
    transporter: nodemailer.createTransport({
      host: cfg.smtp_host,
      port: Number(cfg.smtp_port),
      secure: use_ssl,
      auth: {
        user: cfg.smtp_user,
        pass: smtp_pass,
      },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 20000,
    }),
  };
};

const format_smtp_error_hint = (raw_message = "") => {
  if (/535|auth|invalid login|username and password|credentials/i.test(raw_message)) {
    return "Zoho authentication failed — verify SMTP username/password or generate a Zoho App-Specific Password if MFA/2FA is enabled.";
  }
  if (/econnrefused|etimedout|enotfound|network/i.test(raw_message)) {
    return "Unable to reach Zoho SMTP server — check internet connection, firewall, and port 465.";
  }
  return "";
};

/**
 * Build the daily bill count summary & HTML/text email across all categories EXCEPT vehicle_entry.
 */
export const build_daily_bill_report = async (raw_date) => {
  const report_date = normalize_report_date(raw_date);
  const { documents = [] } = await list_documents({});

  const bill_categories = STORAGE_CATEGORIES.filter(
    (cat) => !EXCLUDED_CATEGORY_KEYS.has(cat.category_key)
  );
  const category_counts = {};
  bill_categories.forEach((cat) => {
    category_counts[cat.category_key] = {
      category_key: cat.category_key,
      category_name: cat.category_name,
      count: 0,
    };
  });

  const matching_bills = documents.filter((doc_item) => {
    if (EXCLUDED_CATEGORY_KEYS.has(doc_item.category_key)) {
      return false;
    }
    const doc_local_date = get_local_iso_date(doc_item.scan_date || doc_item.updated_at);
    return doc_local_date === report_date;
  });

  let manual_count = 0;
  let scan_count = 0;
  let ocr_completed_count = 0;

  const bill_rows = matching_bills.map((doc_item) => {
    const key_name = doc_item.category_key;
    if (category_counts[key_name]) {
      category_counts[key_name].count += 1;
    } else {
      category_counts[key_name] = {
        category_key: key_name,
        category_name: doc_item.category_name || key_name,
        count: 1,
      };
    }

    if (doc_item.entry_source === "manual") {
      manual_count += 1;
    } else {
      scan_count += 1;
    }
    if (doc_item.ocr_engine || Number(doc_item.ocr_confidence || 0) > 0) {
      ocr_completed_count += 1;
    }

    const time_label = doc_item.scan_date
      ? new Date(doc_item.scan_date).toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
        })
      : "—";

    return {
      document_id: doc_item.document_id,
      reference_number: doc_item.reference_number || "—",
      document_title: doc_item.document_title || "—",
      category_name: doc_item.category_name || key_name,
      entry_source: doc_item.entry_source === "manual" ? "Manual" : "Scan",
      processing_status: doc_item.processing_status || "draft",
      page_count: Number(doc_item.page_count || 0),
      recorded_time: time_label,
      department_name: doc_item.department_name || "—",
    };
  });

  const by_category = Object.values(category_counts);
  const total_bills = bill_rows.length;
  const subject = strip_header_crlf(
    `SKM SmartScanner Daily Bill Report — ${report_date} (${total_bills} bill${total_bills === 1 ? "" : "s"})`
  );

  const text_lines = [
    `SKM SmartScanner — Daily Bill Report`,
    `Date: ${report_date}`,
    `Scope: All categories except Vehicle Entry`,
    ``,
    `Total Bills Recorded: ${total_bills}`,
    `  Manual Entries: ${manual_count}`,
    `  Scanned Bills:  ${scan_count}`,
    `  OCR Completed:  ${ocr_completed_count}`,
    ``,
    `Category Breakdown:`,
    ...by_category.map((cat) => `  - ${cat.category_name}: ${cat.count}`),
    ``,
  ];
  if (bill_rows.length > 0) {
    text_lines.push(`Bill List:`);
    bill_rows.forEach((row, idx) => {
      text_lines.push(
        `  ${idx + 1}. ${row.reference_number} | ${row.category_name} | ${row.document_title} | ${row.entry_source} | ${row.processing_status} | ${row.recorded_time}`
      );
    });
  } else {
    text_lines.push(`No bills recorded for ${report_date}.`);
  }

  const category_html_rows = by_category
    .map(
      (cat) => `
        <tr>
          <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#334155;">${escape_html(cat.category_name)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;color:#0f172a;">${cat.count}</td>
        </tr>`
    )
    .join("");

  const bill_html_rows = bill_rows.length
    ? bill_rows
        .map(
          (row) => `
            <tr>
              <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-family:monospace;font-weight:600;color:#0f172a;">${escape_html(row.reference_number)}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#334155;">${escape_html(row.category_name)}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#334155;">${escape_html(row.document_title)}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#475569;">${escape_html(row.entry_source)}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#475569;">${escape_html(row.processing_status)}</td>
              <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;color:#64748b;text-align:right;">${escape_html(row.recorded_time)}</td>
            </tr>`
        )
        .join("")
    : `<tr><td colspan="6" style="padding:16px;text-align:center;color:#64748b;">No bills recorded on ${escape_html(report_date)}.</td></tr>`;

  const html_body = `
    <div style="font-family:Arial,sans-serif;max-width:760px;margin:0 auto;color:#0f172a;">
      <div style="background:#0f172a;color:#ffffff;padding:18px 22px;border-radius:10px 10px 0 0;">
        <h2 style="margin:0;font-size:18px;">SKM SmartScanner — Daily Bill Report</h2>
        <p style="margin:4px 0 0;font-size:12px;color:#cbd5e1;">Date: ${escape_html(report_date)} · All categories except Vehicle Entry</p>
      </div>
      <div style="border:1px solid #e2e8f0;border-top:0;padding:20px 22px;border-radius:0 0 10px 10px;background:#ffffff;">
        <table style="width:100%;border-collapse:collapse;margin-bottom:18px;">
          <tr>
            <td style="padding:12px;background:#eff6ff;border-radius:8px;width:25%;">
              <div style="font-size:11px;color:#1d4ed8;text-transform:uppercase;font-weight:700;">Total Bills</div>
              <div style="font-size:24px;font-weight:700;color:#0f172a;">${total_bills}</div>
            </td>
            <td style="width:8px;"></td>
            <td style="padding:12px;background:#f5f3ff;border-radius:8px;width:25%;">
              <div style="font-size:11px;color:#6d28d9;text-transform:uppercase;font-weight:700;">Manual</div>
              <div style="font-size:24px;font-weight:700;color:#0f172a;">${manual_count}</div>
            </td>
            <td style="width:8px;"></td>
            <td style="padding:12px;background:#f0fdf4;border-radius:8px;width:25%;">
              <div style="font-size:11px;color:#15803d;text-transform:uppercase;font-weight:700;">Scanned</div>
              <div style="font-size:24px;font-weight:700;color:#0f172a;">${scan_count}</div>
            </td>
            <td style="width:8px;"></td>
            <td style="padding:12px;background:#fefce8;border-radius:8px;width:25%;">
              <div style="font-size:11px;color:#a16207;text-transform:uppercase;font-weight:700;">OCR Done</div>
              <div style="font-size:24px;font-weight:700;color:#0f172a;">${ocr_completed_count}</div>
            </td>
          </tr>
        </table>

        <h3 style="margin:0 0 8px;font-size:13px;text-transform:uppercase;color:#475569;">Category Breakdown</h3>
        <table style="width:100%;border-collapse:collapse;margin-bottom:20px;font-size:13px;">
          <thead>
            <tr style="background:#f8fafc;">
              <th style="padding:8px 12px;text-align:left;border-bottom:1px solid #cbd5e1;color:#475569;">Category</th>
              <th style="padding:8px 12px;text-align:right;border-bottom:1px solid #cbd5e1;color:#475569;">Bills</th>
            </tr>
          </thead>
          <tbody>${category_html_rows}</tbody>
        </table>

        <h3 style="margin:0 0 8px;font-size:13px;text-transform:uppercase;color:#475569;">Recorded Bills (${total_bills})</h3>
        <table style="width:100%;border-collapse:collapse;font-size:12px;">
          <thead>
            <tr style="background:#f8fafc;">
              <th style="padding:8px 10px;text-align:left;border-bottom:1px solid #cbd5e1;color:#475569;">Reference</th>
              <th style="padding:8px 10px;text-align:left;border-bottom:1px solid #cbd5e1;color:#475569;">Category</th>
              <th style="padding:8px 10px;text-align:left;border-bottom:1px solid #cbd5e1;color:#475569;">Title</th>
              <th style="padding:8px 10px;text-align:left;border-bottom:1px solid #cbd5e1;color:#475569;">Source</th>
              <th style="padding:8px 10px;text-align:left;border-bottom:1px solid #cbd5e1;color:#475569;">Status</th>
              <th style="padding:8px 10px;text-align:right;border-bottom:1px solid #cbd5e1;color:#475569;">Time</th>
            </tr>
          </thead>
          <tbody>${bill_html_rows}</tbody>
        </table>

        <p style="margin:18px 0 0;font-size:11px;color:#94a3b8;">
          Sent automatically on manual trigger from SKM SmartScanner (local bridge).
        </p>
      </div>
    </div>
  `;

  return {
    report_date,
    excluded_categories: Array.from(EXCLUDED_CATEGORY_KEYS),
    total_bills,
    manual_count,
    scan_count,
    ocr_completed_count,
    by_category,
    bills: bill_rows,
    subject,
    text_body: text_lines.join("\n"),
    html_body,
  };
};

/**
 * Test SMTP TLS connection & authentication without sending any email.
 */
export const verify_smtp_connection = async () => {
  const { cfg, transporter } = create_smtp_transport();
  try {
    await transporter.verify();
    return {
      ok: true,
      smtp_host: cfg.smtp_host,
      smtp_port: cfg.smtp_port,
      smtp_user: cfg.smtp_user,
    };
  } catch (error_data) {
    const hint = format_smtp_error_hint(error_data.message);
    const enriched = new Error(hint ? `${error_data.message} — ${hint}` : error_data.message);
    enriched.code = error_data.code;
    throw enriched;
  }
};

/**
 * Send the daily bill summary email via Zoho Mail SMTP and log delivery status.
 */
export const send_daily_bill_report = async ({ report_date, to_emails } = {}) => {
  const report = await build_daily_bill_report(report_date);
  const { cfg, transporter } = create_smtp_transport();
  const recipient_list = parse_recipient_list(to_emails || cfg.to_emails);
  if (recipient_list.length === 0) {
    throw new Error("No recipient email address configured.");
  }
  for (const addr of recipient_list) {
    if (!EMAIL_PATTERN.test(addr)) {
      throw new Error(`Invalid recipient email: ${addr}`);
    }
  }
  const recipients_text = recipient_list.join(", ");

  try {
    const info = await transporter.sendMail({
      from: `"SKM SmartScanner" <${strip_header_crlf(cfg.from_email)}>`,
      to: strip_header_crlf(recipients_text),
      subject: report.subject,
      text: report.text_body,
      html: report.html_body,
    });
    const log_entry = add_mail_log({
      report_date: report.report_date,
      recipients: recipients_text,
      total_bills: report.total_bills,
      status: "sent",
      message_id: info?.messageId || "",
      error_message: "",
    });
    if (get_storage_mode() === "mysql") {
      await add_mysql_mail_log({
        report_date: report.report_date,
        recipients: recipients_text,
        total_bills: report.total_bills,
        status: "sent",
        message_id: info?.messageId || "",
        error_message: "",
      }).catch(() => {});
    }
    return {
      sent: true,
      message_id: info?.messageId || "",
      report_date: report.report_date,
      recipients: recipients_text,
      total_bills: report.total_bills,
      log_entry,
    };
  } catch (error_data) {
    const hint = format_smtp_error_hint(error_data.message);
    const message_text = hint ? `${error_data.message} — ${hint}` : error_data.message;
    add_mail_log({
      report_date: report.report_date,
      recipients: recipients_text,
      total_bills: report.total_bills,
      status: "failed",
      message_id: "",
      error_message: message_text,
    });
    throw new Error(message_text);
  }
};

/**
 * Combined status payload for Settings / Reports screens (never leaks SMTP_PASS).
 */
export const get_mail_status = async (report_date) => {
  const report = await build_daily_bill_report(report_date);
  return {
    config: get_mail_config(),
    today_summary: {
      report_date: report.report_date,
      total_bills: report.total_bills,
      manual_count: report.manual_count,
      scan_count: report.scan_count,
      ocr_completed_count: report.ocr_completed_count,
      by_category: report.by_category,
    },
    logs: list_mail_logs(20),
  };
};
