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
  sync_folders_to_sqlite,
  update_document,
} from "./localStorage.js";
import {
  get_sqlite_status,
  init_sqlite_store,
  prepare_sqlite_backup,
  set_storage_mode,
} from "./sqliteStore.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const bridge_port = Number(process.env.SCANNER_BRIDGE_PORT || 3920);
const scripts_dir = path.join(__dirname, "scripts");
const temp_dir = path.join(os.tmpdir(), "smartscanner-bridge");

const app = express();
app.use(cors());
// Allow larger multi-page base64 scan payloads when saving to D: drive
app.use(express.json({ limit: "50mb" }));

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
    const next_mode = set_storage_mode(request.body?.storage_mode);
    // Automatically sync existing folder records when enabling SQLite
    let synced_count = 0;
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

app.listen(bridge_port, "127.0.0.1", () => {
  console.log(`[SmartScanner Bridge] listening on http://127.0.0.1:${bridge_port}`);
});
