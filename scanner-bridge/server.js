/**
 * SmartScanner local Windows WIA bridge.
 * Process: expose HTTP health/devices/scan endpoints, call PowerShell WIA
 * scripts for Canon CanoScan LiDE 300 flatbed scans, return base64 images.
 */
import cors from "cors";
import express from "express";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { fileURLToPath } from "url";
import { spawn } from "child_process";

import {
  STORAGE_ROOT,
  build_reports_from_disk,
  delete_document,
  ensure_storage_structure,
  get_document_by_id,
  get_next_reference_number,
  get_storage_info,
  list_documents,
  open_storage_folder,
  resolve_page_file_path,
  save_document,
  save_standalone_scan_image,
  sync_folders_to_sqlite,
  sync_records_to_mysql,
  update_document,
} from "./localStorage.js";
import {
  get_mysql_status,
  update_mysql_config,
} from "./mysqlStore.js";
import {
  authenticate_sqlite_user,
  create_sqlite_user,
  delete_sqlite_user,
  get_app_setting,
  get_sqlite_status,
  init_sqlite_store,
  list_sqlite_users,
  prepare_sqlite_backup,
  set_app_setting,
  set_storage_mode,
  update_sqlite_user,
} from "./sqliteStore.js";
import {
  handle_login,
  handle_logout,
  handle_session,
  is_auth_required,
  require_admin,
  require_login,
} from "./auth.js";
import {
  build_daily_bill_report,
  get_mail_status,
  load_mail_env,
  send_daily_bill_report,
  update_mail_config,
  verify_smtp_connection,
} from "./mailService.js";

// Load untracked scanner-bridge/.env.local before reading SMTP credentials
load_mail_env();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const bridge_port = Number(process.env.SCANNER_BRIDGE_PORT || 3920);
const bridge_host = process.env.SCANNER_BRIDGE_HOST || "127.0.0.1";
if (!is_auth_required && !["127.0.0.1", "localhost", "::1"].includes(bridge_host)) {
  console.error("[auth] Set APP_LOGIN_FILE before listening beyond this computer");
  process.exit(1);
}
const scripts_dir = path.join(__dirname, "scripts");
const temp_dir = path.join(os.tmpdir(), "smartscanner-bridge");

const app = express();
app.use(cors());

app.post("/auth/login", express.json({ limit: "10kb" }), handle_login);
app.get("/auth/session", handle_session);
app.post("/auth/logout", handle_logout);
// Everything below needs a signed-in operator, except the container health probe
app.use((request, response, next) =>
  request.path === "/health" ? next() : require_login(request, response, next)
);

// Allow larger multi-page base64 scan payloads when saving to D: drive
app.use(express.json({ limit: "50mb" }));

// Settings and user management are for Administrators only
app.use("/storage/users", require_admin);
app.use(
  ["/storage/settings", "/storage/mysql", "/storage/sqlite", "/mail/config", "/ocr/unlimited/config"],
  (request, response, next) =>
    request.method === "GET" && request.path !== "/export"
      ? next()
      : require_admin(request, response, next)
);

/**
 * Run a PowerShell script and capture stdout/stderr.
 */
const run_powershell = (script_path, argument_list = []) =>
  new Promise((resolve_fn, reject_fn) => {
    const child_process = spawn(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script_path, ...argument_list],
      { windowsHide: true }
    );

    let stdout_text = "";
    let stderr_text = "";

    child_process.stdout.on("data", (chunk_data) => {
      stdout_text += chunk_data.toString();
    });
    child_process.stderr.on("data", (chunk_data) => {
      stderr_text += chunk_data.toString();
    });
    child_process.on("error", (error_data) => {
      reject_fn(error_data);
    });
    child_process.on("close", (exit_code) => {
      if (exit_code !== 0) {
        reject_fn(new Error(stderr_text || stdout_text || `PowerShell exited with code ${exit_code}`));
        return;
      }
      resolve_fn(stdout_text.trim());
    });
  });

/**
 * Parse device list script output into JSON devices.
 */
const parse_device_output = (stdout_text) => {
  const device_list = [];
  const output_lines = stdout_text.split(/\r?\n/).map((line_text) => line_text.trim()).filter(Boolean);

  for (const line_text of output_lines) {
    if (line_text.startsWith("WIA_ERROR=")) {
      throw new Error(line_text.replace("WIA_ERROR=", ""));
    }
    if (line_text.startsWith("DEVICE|")) {
      const [, device_id, device_name, device_type] = line_text.split("|");
      const parsed_type = Number(device_type) || 0;
      device_list.push({
        device_id,
        device_name,
        connection_status: "connected",
        // Prefer classic WIA scanner type (1); mark ESCL/other as secondary
        interface_type: parsed_type === 1 ? "WIA" : "WIA/ESCL",
        device_type: parsed_type,
        supports_adf: false,
      });
    }
  }

  // Sort so classic WIA scanners (type 1) appear first for LiDE 300
  return device_list.sort((left_item, right_item) => {
    if (left_item.device_type === 1 && right_item.device_type !== 1) return -1;
    if (right_item.device_type === 1 && left_item.device_type !== 1) return 1;
    return 0;
  });
};

app.get("/health", (_request, response) => {
  response.json({
    is_online: true,
    bridge_version: "1.1.0",
    platform: process.platform,
    scanner_note: "Windows WIA flatbed bridge for LiDE 300",
    storage_root: STORAGE_ROOT,
    storage_enabled: true,
  });
});

// ---- Local D-drive document storage routes ----

app.get("/storage/info", async (_request, response) => {
  try {
    const info = await get_storage_info();
    response.json(info);
  } catch (error_data) {
    console.error("[storage] info failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

app.get("/storage/next-reference", async (request, response) => {
  try {
    const prefix = String(request.query?.prefix || "SGE");
    const result = await get_next_reference_number(prefix);
    response.json(result);
  } catch (error_data) {
    console.error("[storage] next-reference failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

app.get("/storage/documents", async (request, response) => {
  try {
    const result = await list_documents(request.query || {});
    response.json(result);
  } catch (error_data) {
    console.error("[storage] list failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

app.get("/storage/documents/:document_id", async (request, response) => {
  try {
    const document_data = await get_document_by_id(request.params.document_id);
    if (!document_data) {
      response.status(404).json({ error_message: "Document not found on local storage" });
      return;
    }
    response.json(document_data);
  } catch (error_data) {
    console.error("[storage] get failed", error_data.message);
    response.status(400).json({ error_message: error_data.message });
  }
});

app.get("/storage/documents/:document_id/pages/:file_name", async (request, response) => {
  try {
    const file_path = await resolve_page_file_path(
      request.params.document_id,
      request.params.file_name
    );
    if (!file_path) {
      response.status(404).json({ error_message: "Page image not found" });
      return;
    }
    response.sendFile(file_path);
  } catch (error_data) {
    console.error("[storage] page fetch failed", error_data.message);
    response.status(400).json({ error_message: error_data.message });
  }
});

app.post("/storage/documents", async (request, response) => {
  try {
    const saved = await save_document(request.body || {});
    console.log("[storage] saved document", saved.storage_path);
    response.status(201).json(saved);
  } catch (error_data) {
    console.error("[storage] save failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

app.post("/storage/save-image", async (request, response) => {
  try {
    const saved_image = await save_standalone_scan_image(request.body || {});
    console.log("[storage] auto-saved image", saved_image.file_path);
    response.status(201).json(saved_image);
  } catch (error_data) {
    console.error("[storage] save-image failed", error_data.message);
    response.status(400).json({ error_message: error_data.message });
  }
});

app.put("/storage/documents/:document_id", async (request, response) => {
  try {
    const updated = await update_document(request.params.document_id, request.body || {});
    if (!updated) {
      response.status(404).json({ error_message: "Document not found for update" });
      return;
    }
    console.log("[storage] updated document", updated.storage_path);
    response.json(updated);
  } catch (error_data) {
    console.error("[storage] update failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

app.delete("/storage/documents/:document_id", async (request, response) => {
  try {
    const deleted = await delete_document(request.params.document_id);
    if (!deleted) {
      response.status(404).json({ error_message: "Document not found for delete" });
      return;
    }
    response.json({ deleted: true, document_id: request.params.document_id });
  } catch (error_data) {
    console.error("[storage] delete failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

app.get("/storage/reports", async (_request, response) => {
  try {
    const reports = await build_reports_from_disk();
    response.json(reports);
  } catch (error_data) {
    console.error("[storage] reports failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

app.post("/storage/open-folder", async (request, response) => {
  try {
    const result = await open_storage_folder(request.body || {});
    response.json(result);
  } catch (error_data) {
    console.error("[storage] open folder failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

// ---- Admin & Gate Security user management routes ----

app.get("/storage/users", (_request, response) => {
  try {
    const users = list_sqlite_users();
    response.json({ users });
  } catch (error_data) {
    console.error("[users] list failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

app.post("/storage/users", (request, response) => {
  try {
    const created = create_sqlite_user(request.body || {});
    console.log("[users] created", created.user.username, `(${created.user.role})`);
    response.status(201).json(created);
  } catch (error_data) {
    console.error("[users] create failed", error_data.message);
    response.status(400).json({ error_message: error_data.message });
  }
});

app.put("/storage/users/:user_id", (request, response) => {
  try {
    const updated = update_sqlite_user(request.params.user_id, request.body || {});
    if (!updated) {
      response.status(404).json({ error_message: "User not found" });
      return;
    }
    console.log("[users] updated", updated.user.username);
    response.json(updated);
  } catch (error_data) {
    console.error("[users] update failed", error_data.message);
    response.status(400).json({ error_message: error_data.message });
  }
});

app.delete("/storage/users/:user_id", (request, response) => {
  try {
    const deleted = delete_sqlite_user(request.params.user_id);
    if (!deleted) {
      response.status(404).json({ error_message: "User not found" });
      return;
    }
    response.json({ deleted: true, user_id: request.params.user_id });
  } catch (error_data) {
    console.error("[users] delete failed", error_data.message);
    response.status(400).json({ error_message: error_data.message });
  }
});

app.post("/storage/users/authenticate", (request, response) => {
  try {
    const { username = "", password = "" } = request.body || {};
    const result = authenticate_sqlite_user(username, password);
    if (!result.ok) {
      response.status(401).json(result);
      return;
    }
    response.json(result);
  } catch (error_data) {
    console.error("[users] auth failed", error_data.message);
    response.status(500).json({ ok: false, error_message: error_data.message });
  }
});

// ---- Local SQLite storage routes ----

app.get("/storage/sqlite/status", async (_request, response) => {
  try {
    const status = await get_sqlite_status();
    response.json(status);
  } catch (error_data) {
    console.error("[sqlite] status failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

app.put("/storage/settings", async (request, response) => {
  try {
    const requested_mode = String(request.body?.storage_mode || "").toLowerCase().trim();
    let synced_count = 0;

    // Verify MySQL connectivity before switching active storage mode to mysql
    if (requested_mode === "mysql") {
      const mysql_state = await get_mysql_status();
      if (!mysql_state.online) {
        response.status(502).json({
          error_message: `Cannot switch to MySQL — server offline: ${mysql_state.error_message}`,
        });
        return;
      }
      const sync_res = await sync_records_to_mysql();
      synced_count = sync_res.synced_count;
    }

    const next_mode = set_storage_mode(requested_mode);
    // Automatically sync existing folder records when enabling SQLite
    if (next_mode === "both" || next_mode === "sqlite") {
      const sync_res = await sync_folders_to_sqlite();
      synced_count = sync_res.synced_count;
    }
    const status = await get_sqlite_status();
    response.json({ ...status, storage_mode: next_mode, synced_count });
  } catch (error_data) {
    console.error("[sqlite] update settings failed", error_data.message);
    response.status(400).json({ error_message: error_data.message });
  }
});

// ---- MySQL (Docker) storage routes ----

app.get("/storage/mysql/status", async (_request, response) => {
  try {
    const status = await get_mysql_status();
    response.json(status);
  } catch (error_data) {
    console.error("[mysql] status failed", error_data.message);
    response.status(500).json({ online: false, error_message: error_data.message });
  }
});

app.put("/storage/mysql/config", async (request, response) => {
  try {
    const config = await update_mysql_config(request.body || {});
    const status = await get_mysql_status();
    response.json({ ...status, config });
  } catch (error_data) {
    console.error("[mysql] config update failed", error_data.message);
    response.status(400).json({ error_message: error_data.message });
  }
});

app.post("/storage/mysql/test", async (_request, response) => {
  try {
    const status = await get_mysql_status();
    response.status(status.online ? 200 : 502).json(status);
  } catch (error_data) {
    console.error("[mysql] test failed", error_data.message);
    response.status(502).json({ online: false, error_message: error_data.message });
  }
});

app.post("/storage/mysql/sync", async (_request, response) => {
  try {
    const result = await sync_records_to_mysql();
    const status = await get_mysql_status();
    response.json({ ...result, status });
  } catch (error_data) {
    console.error("[mysql] sync failed", error_data.message);
    response.status(502).json({ error_message: error_data.message });
  }
});

app.post("/storage/sqlite/sync", async (_request, response) => {
  try {
    const result = await sync_folders_to_sqlite();
    const status = await get_sqlite_status();
    response.json({ ...result, status });
  } catch (error_data) {
    console.error("[sqlite] sync failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

app.get("/storage/sqlite/export", (_request, response) => {
  try {
    const db_path = prepare_sqlite_backup();
    response.download(db_path, "smartscanner.db");
  } catch (error_data) {
    console.error("[sqlite] export failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

// ---- Daily Bill Summary Email (Zoho Mail SMTP) routes ----

app.get("/mail/status", async (request, response) => {
  try {
    const status = await get_mail_status(request.query?.date);
    response.json(status);
  } catch (error_data) {
    console.error("[mail] status failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

app.put("/mail/config", async (request, response) => {
  try {
    const config = await update_mail_config(request.body || {});
    response.json({ config });
  } catch (error_data) {
    console.error("[mail] config update failed", error_data.message);
    response.status(400).json({ error_message: error_data.message });
  }
});

app.get("/mail/daily-report", async (request, response) => {
  try {
    const report = await build_daily_bill_report(request.query?.date);
    response.json(report);
  } catch (error_data) {
    console.error("[mail] daily-report failed", error_data.message);
    response.status(500).json({ error_message: error_data.message });
  }
});

app.post("/mail/verify", async (_request, response) => {
  try {
    const result = await verify_smtp_connection();
    response.json(result);
  } catch (error_data) {
    console.error("[mail] verify failed", error_data.message);
    response.status(502).json({ ok: false, error_message: error_data.message });
  }
});

app.post("/mail/send-daily-report", async (request, response) => {
  try {
    const result = await send_daily_bill_report({
      report_date: request.body?.report_date,
      to_emails: request.body?.to_emails,
    });
    console.log(
      "[mail] daily report sent",
      result.report_date,
      `(${result.total_bills} bills)`
    );
    response.json(result);
  } catch (error_data) {
    console.error("[mail] send failed", error_data.message);
    response.status(502).json({ sent: false, error_message: error_data.message });
  }
});

// ---- Unlimited-OCR (baidu/Unlimited-OCR) proxy & config routes ----

const VALID_UNLIMITED_MODES = ["auto", "openai", "native"];

const validate_http_url = (raw_url) => {
  const trimmed = String(raw_url || "").trim().replace(/\/+$/, "");
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Invalid Unlimited-OCR URL. Use http:// or https://");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Only http:// or https:// URLs are allowed");
  }
  return trimmed;
};

const get_unlimited_ocr_config = () => {
  const default_url = process.env.UNLIMITED_OCR_URL || "http://127.0.0.1:8000";
  const default_model = process.env.UNLIMITED_OCR_MODEL || "baidu/Unlimited-OCR";
  const endpoint_url = get_app_setting("unlimited_ocr_url", default_url);
  const model_id = get_app_setting("unlimited_ocr_model", default_model);
  const api_mode = get_app_setting("unlimited_ocr_mode", "auto");
  return {
    endpoint_url: String(endpoint_url || default_url).replace(/\/+$/, ""),
    model_id: String(model_id || default_model),
    api_mode: VALID_UNLIMITED_MODES.includes(api_mode) ? api_mode : "auto",
    has_api_key: Boolean(process.env.UNLIMITED_OCR_API_KEY),
  };
};

const build_unlimited_headers = () => {
  const headers = { "Content-Type": "application/json" };
  if (process.env.UNLIMITED_OCR_API_KEY) {
    headers.Authorization = `Bearer ${process.env.UNLIMITED_OCR_API_KEY}`;
  }
  return headers;
};

const fetch_with_timeout = async (url, options = {}, timeout_ms = 5000) => {
  const controller = new AbortController();
  const timer_id = setTimeout(() => controller.abort(), timeout_ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer_id);
  }
};

app.get("/ocr/unlimited/health", async (_request, response) => {
  const config = get_unlimited_ocr_config();
  try {
    let probe_res = await fetch_with_timeout(
      `${config.endpoint_url}/health`,
      { headers: build_unlimited_headers() },
      3500
    );
    if (!probe_res.ok && probe_res.status === 404) {
      probe_res = await fetch_with_timeout(
        `${config.endpoint_url}/v1/models`,
        { headers: build_unlimited_headers() },
        3500
      );
    }
    let remote_info = null;
    try {
      remote_info = await probe_res.json();
    } catch {
      remote_info = null;
    }
    response.json({
      online: probe_res.ok,
      ...config,
      probe_status: probe_res.status,
      remote_info,
    });
  } catch (error_data) {
    response.json({
      online: false,
      ...config,
      error_message:
        error_data.name === "AbortError"
          ? "Connection timed out"
          : error_data.message || "Unlimited-OCR server unreachable",
    });
  }
});

app.put("/ocr/unlimited/config", (request, response) => {
  try {
    const endpoint_url = validate_http_url(request.body?.endpoint_url);
    const model_id = String(request.body?.model_id || "baidu/Unlimited-OCR").trim().slice(0, 120);
    const raw_mode = String(request.body?.api_mode || "auto").toLowerCase().trim();
    if (!VALID_UNLIMITED_MODES.includes(raw_mode)) {
      throw new Error(`Invalid api_mode. Expected one of: ${VALID_UNLIMITED_MODES.join(", ")}`);
    }
    set_app_setting("unlimited_ocr_url", endpoint_url);
    set_app_setting("unlimited_ocr_model", model_id || "baidu/Unlimited-OCR");
    set_app_setting("unlimited_ocr_mode", raw_mode);
    response.json(get_unlimited_ocr_config());
  } catch (error_data) {
    response.status(400).json({ error_message: error_data.message });
  }
});

const call_unlimited_openai = async (config, image_list, prompt_text) => {
  const user_content = [
    { type: "text", text: prompt_text },
    ...image_list.map((url) => ({ type: "image_url", image_url: { url } })),
  ];
  const res = await fetch_with_timeout(
    `${config.endpoint_url}/v1/chat/completions`,
    {
      method: "POST",
      headers: build_unlimited_headers(),
      body: JSON.stringify({
        model: config.model_id,
        messages: [{ role: "user", content: user_content }],
        max_tokens: 4096,
        temperature: 0,
      }),
    },
    180000
  );
  if (!res.ok) {
    const err_text = await res.text().catch(() => "");
    const err = new Error(`Unlimited-OCR OpenAI endpoint returned ${res.status}: ${err_text.slice(0, 300)}`);
    err.http_status = res.status;
    throw err;
  }
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  const markdown_text = Array.isArray(content)
    ? content.map((part) => part?.text || "").join("\n").trim()
    : String(content || "").trim();
  return { markdown_text, api_mode_used: "openai", raw_model: data?.model || config.model_id };
};

const call_unlimited_native = async (config, image_list, prompt_text) => {
  const res = await fetch_with_timeout(
    `${config.endpoint_url}/ocr`,
    {
      method: "POST",
      headers: build_unlimited_headers(),
      body: JSON.stringify({
        images: image_list,
        prompt: prompt_text,
      }),
    },
    180000
  );
  if (!res.ok) {
    const err_text = await res.text().catch(() => "");
    const err = new Error(`Unlimited-OCR /ocr endpoint returned ${res.status}: ${err_text.slice(0, 300)}`);
    err.http_status = res.status;
    throw err;
  }
  const data = await res.json();
  const markdown_text = String(data?.markdown || data?.text || "").trim();
  return { markdown_text, api_mode_used: "native", raw_model: data?.model || config.model_id };
};

app.post("/ocr/unlimited", async (request, response) => {
  const started_at = Date.now();
  const config = get_unlimited_ocr_config();
  const incoming_images = Array.isArray(request.body?.images)
    ? request.body.images.filter(Boolean)
    : request.body?.image_url
      ? [request.body.image_url]
      : [];

  if (incoming_images.length === 0) {
    response.status(400).json({ error_message: "Provide at least one page image in images[]" });
    return;
  }

  const prompt_text = String(
    request.body?.prompt || "Convert the document to clean markdown preserving tables and key-value pairs."
  ).trim();

  try {
    let result;
    if (config.api_mode === "openai") {
      result = await call_unlimited_openai(config, incoming_images, prompt_text);
    } else if (config.api_mode === "native") {
      result = await call_unlimited_native(config, incoming_images, prompt_text);
    } else {
      try {
        result = await call_unlimited_openai(config, incoming_images, prompt_text);
      } catch (openai_err) {
        if (openai_err.http_status === 404 || openai_err.http_status === 405) {
          result = await call_unlimited_native(config, incoming_images, prompt_text);
        } else {
          throw openai_err;
        }
      }
    }

    response.json({
      markdown_text: result.markdown_text,
      ocr_text: result.markdown_text,
      model_id: result.raw_model,
      api_mode_used: result.api_mode_used,
      page_count: incoming_images.length,
      elapsed_ms: Date.now() - started_at,
    });
  } catch (error_data) {
    console.error("[unlimited-ocr] inference failed", error_data.message);
    response.status(502).json({
      error_message: error_data.message || "Failed to reach Unlimited-OCR server",
      endpoint_url: config.endpoint_url,
      hint: "Start unlimited-ocr-server/server.py or vLLM serving baidu/Unlimited-OCR, then verify the URL in Settings.",
    });
  }
});

app.get("/devices", async (_request, response) => {
  try {
    const stdout_text = await run_powershell(path.join(scripts_dir, "list-wia-devices.ps1"));
    const devices = parse_device_output(stdout_text);
    response.json({ devices });
  } catch (error_data) {
    console.error("[bridge] device list failed", error_data.message);
    response.status(500).json({
      devices: [],
      error_message: error_data.message,
    });
  }
});

app.post("/scan", async (request, response) => {
  try {
    await fs.mkdir(temp_dir, { recursive: true });

    const {
      device_id = "",
      resolution_dpi = 200,
      color_mode = "Color",
      image_format = "JPEG",
    } = request.body || {};

    // Map UI color mode to WIA intent: 1=Color, 2=Grayscale, 4=Black & White
    const intent_map = {
      Color: 1,
      Grayscale: 2,
      "Black & White": 4,
    };
    const intent_value = intent_map[color_mode] || 1;
    // Cap DPI so browser preview stays fast on LiDE 300 flatbed passes
    const safe_dpi = Math.min(600, Math.max(75, Number(resolution_dpi) || 200));
    const safe_format = ["PNG", "JPEG", "TIFF"].includes(image_format) ? image_format : "JPEG";
    const extension_text = safe_format.toLowerCase() === "jpeg" ? "jpg" : safe_format.toLowerCase();
    const output_path = path.join(temp_dir, `scan_${Date.now()}.${extension_text}`);

    console.log("[bridge] starting scan", {
      device_id,
      resolution_dpi: safe_dpi,
      color_mode,
      image_format: safe_format,
      output_path,
    });

    // Quote DeviceId so GUID\0000 backslashes survive PowerShell -File parsing
    const stdout_text = await run_powershell(path.join(scripts_dir, "scan-wia.ps1"), [
      "-OutputPath",
      output_path,
      "-DeviceId",
      device_id ? String(device_id) : "",
      "-Dpi",
      String(safe_dpi),
      "-Intent",
      String(intent_value),
      "-Format",
      safe_format,
    ]);

    if (!stdout_text.includes("SCAN_OK|")) {
      throw new Error(stdout_text || "Scan did not return SCAN_OK");
    }

    const image_buffer = await fs.readFile(output_path);
    const mime_type =
      safe_format === "JPEG" ? "image/jpeg" : safe_format === "TIFF" ? "image/tiff" : "image/png";
    const image_url = `data:${mime_type};base64,${image_buffer.toString("base64")}`;

    // Cleanup temp file after encoding
    await fs.unlink(output_path).catch(() => {});

    response.json({
      page_id: `PAGE_${Date.now()}`,
      image_url,
      scanned_at: new Date().toISOString(),
      source: "wia_bridge",
    });
  } catch (error_data) {
    console.error("[bridge] scan failed", error_data.message);
    response.status(500).json({
      error_message: error_data.message,
      hint: "Confirm the Canon LiDE 300 is powered/USB-connected and not locked by another app.",
    });
  }
});

ensure_storage_structure()
  .then(async () => {
    const sqlite_meta = init_sqlite_store();
    console.log(`[SmartScanner Storage] ready at ${STORAGE_ROOT}`);
    console.log(
      `[SmartScanner SQLite] ready at ${sqlite_meta.db_path} (mode: ${sqlite_meta.storage_mode})`
    );
  })
  .catch((error_data) => {
    console.error("[SmartScanner Storage] failed to initialize folder", error_data.message);
  });

app.listen(bridge_port, bridge_host, () => {
  console.log(`[SmartScanner Bridge] listening on http://${bridge_host}:${bridge_port}`);
});
