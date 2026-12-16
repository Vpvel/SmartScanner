/**
 * SmartScanner MySQL 8.4 adapter (powered by mysql2/promise).
 * Process: connect to the Dockerized MySQL server using non-secret config in
 * SQLite app_settings + MYSQL_PASSWORD strictly from untracked .env.local / OS
 * env vars (never stored in SQLite, never returned to browser, never logged).
 */
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import mysql from "mysql2/promise";
import { get_app_setting, set_app_setting } from "./sqliteStore.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOCAL_ENV_PATH = path.join(__dirname, ".env.local");

const HOST_PATTERN = /^[a-zA-Z0-9.-]+$/;
const IDENT_PATTERN = /^[a-zA-Z0-9_]+$/;

let pool_instance = null;
let pool_signature = "";

const safe_json_parse = (raw_value, fallback_value) => {
  if (raw_value === null || raw_value === undefined) return fallback_value;
  if (typeof raw_value === "object") return raw_value;
  try {
    return JSON.parse(raw_value);
  } catch {
    return fallback_value;
  }
};

const to_nullable_number = (raw_value) => {
  const text = String(raw_value ?? "").trim();
  if (text === "") return null;
  const num = Number(text);
  return Number.isFinite(num) ? num : null;
};

/**
 * Persist MYSQL_PASSWORD strictly in untracked scanner-bridge/.env.local.
 */
const write_local_mysql_password = async (new_password) => {
  const existing_lines = fs.existsSync(LOCAL_ENV_PATH)
    ? (await fsp.readFile(LOCAL_ENV_PATH, "utf8")).split(/\r?\n/)
    : ["# Local untracked SmartScanner bridge secrets (gitignored)"];
  let updated = false;
  const next_lines = existing_lines.map((line_text) => {
    if (/^\s*MYSQL_PASSWORD\s*=/.test(line_text)) {
      updated = true;
      return `MYSQL_PASSWORD=${new_password}`;
    }
    return line_text;
  });
  if (!updated) {
    next_lines.push(`MYSQL_PASSWORD=${new_password}`);
  }
  await fsp.writeFile(
    LOCAL_ENV_PATH,
    `${next_lines.filter((l, i, arr) => i < arr.length - 1 || l !== "").join("\n")}\n`,
    "utf8"
  );
  process.env.MYSQL_PASSWORD = new_password;
};

/**
 * Return non-secret MySQL configuration + password presence flag.
 */
export const get_mysql_config = () => {
  const host = get_app_setting("mysql_host", "") || process.env.MYSQL_HOST || "127.0.0.1";
  const port =
    Number(get_app_setting("mysql_port", "") || process.env.MYSQL_PORT || "3306") || 3306;
  const database =
    get_app_setting("mysql_database", "") || process.env.MYSQL_DATABASE || "smartscanner";
  const user = get_app_setting("mysql_user", "") || process.env.MYSQL_USER || "smartscanner";
  const has_password = Boolean(String(process.env.MYSQL_PASSWORD || "").trim());

  return {
    host,
    port,
    database,
    user,
    has_password,
    env_file: "scanner-bridge/.env.local",
  };
};

/**
 * Reset active connection pool cleanly after config/password updates.
 */
const reset_mysql_pool = async () => {
  if (pool_instance) {
    await pool_instance.end().catch(() => {});
    pool_instance = null;
    pool_signature = "";
  }
};

/**
 * Validate and persist MySQL configuration. Optional password goes ONLY to .env.local.
 */
export const update_mysql_config = async (payload = {}) => {
  const current = get_mysql_config();
  const host = String(payload.host ?? current.host).trim();
  const port = Number(payload.port ?? current.port);
  const database = String(payload.database ?? current.database).trim();
  const user = String(payload.user ?? current.user).trim();

  if (!host || !HOST_PATTERN.test(host)) {
    throw new Error("Invalid MySQL host. Example: 127.0.0.1");
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("Invalid MySQL port. Expected 1–65535 (default 3306).");
  }
  if (!database || !IDENT_PATTERN.test(database)) {
    throw new Error("Invalid MySQL database name. Use letters, numbers, and underscores only.");
  }
  if (!user || !IDENT_PATTERN.test(user)) {
    throw new Error("Invalid MySQL username. Use letters, numbers, and underscores only.");
  }

  set_app_setting("mysql_host", host);
  set_app_setting("mysql_port", String(port));
  set_app_setting("mysql_database", database);
  set_app_setting("mysql_user", user);

  if (typeof payload.password === "string" && payload.password.length > 0) {
    await write_local_mysql_password(payload.password);
  }

  await reset_mysql_pool();
  return get_mysql_config();
};

/**
 * Return (or lazily create) the mysql2 connection pool for current settings.
 */
const get_mysql_pool = async () => {
  const cfg = get_mysql_config();
  const password = String(process.env.MYSQL_PASSWORD || "");
  if (!password) {
    throw new Error(
      "MYSQL_PASSWORD is not configured. Save it in Settings → MySQL Database (stored locally in scanner-bridge/.env.local)."
    );
  }
  const next_sig = `${cfg.host}:${cfg.port}/${cfg.database}:${cfg.user}`;
  if (pool_instance && pool_signature === next_sig) {
    return pool_instance;
  }
  await reset_mysql_pool();
  pool_instance = mysql.createPool({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password,
    waitForConnections: true,
    connectionLimit: 5,
    connectTimeout: 8000,
    charset: "utf8mb4",
  });
  pool_signature = next_sig;
  return pool_instance;
};

/**
 * Idempotently ensure SmartScanner tables exist in MySQL (mirrors docker/mysql/init.sql).
 */
export const ensure_mysql_schema = async () => {
  const pool = await get_mysql_pool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS documents (
      document_id VARCHAR(128) NOT NULL PRIMARY KEY,
      reference_number VARCHAR(128) NOT NULL,
      document_title VARCHAR(512) DEFAULT '',
      category_key VARCHAR(64) NOT NULL,
      category_name VARCHAR(128) DEFAULT '',
      folder_name VARCHAR(128) DEFAULT '',
      entry_source VARCHAR(32) DEFAULT 'scan',
      workflow_type VARCHAR(64) DEFAULT '',
      department_name VARCHAR(128) DEFAULT '',
      scan_date VARCHAR(64) DEFAULT '',
      updated_at VARCHAR(64) DEFAULT '',
      uploaded_by_label VARCHAR(128) DEFAULT '',
      processing_status VARCHAR(64) DEFAULT 'draft',
      page_count INT DEFAULT 0,
      ocr_confidence DOUBLE DEFAULT 0,
      ocr_engine VARCHAR(128) DEFAULT '',
      ocr_engine_version VARCHAR(64) DEFAULT '',
      recognition_version VARCHAR(64) DEFAULT '',
      extracted_text LONGTEXT,
      extracted_fields_json JSON,
      ocr_json JSON,
      ocr_table_json JSON,
      ocr_table_map_json JSON,
      field_confidence_json JSON,
      field_labels_json JSON,
      missing_fields_json JSON,
      validation_errors_json JSON,
      workflow_data_json JSON,
      pages_meta_json JSON,
      storage_path VARCHAR(1024) DEFAULT '',
      audit_history_json JSON,
      INDEX idx_documents_category (category_key),
      INDEX idx_documents_ref (reference_number),
      INDEX idx_documents_status (processing_status),
      INDEX idx_documents_scan_date (scan_date)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS material_items (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      document_id VARCHAR(128) NOT NULL,
      row_index INT NOT NULL,
      material_name VARCHAR(255) DEFAULT '',
      quantity DOUBLE NULL,
      unit VARCHAR(64) DEFAULT '',
      packages INT NULL,
      returned_qty DOUBLE NULL,
      INDEX idx_materials_doc (document_id),
      CONSTRAINT fk_materials_document
        FOREIGN KEY (document_id) REFERENCES documents(document_id)
        ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      setting_key VARCHAR(128) NOT NULL PRIMARY KEY,
      setting_value TEXT NOT NULL,
      updated_at VARCHAR(64) NOT NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS mail_logs (
      id BIGINT AUTO_INCREMENT PRIMARY KEY,
      report_date VARCHAR(32) NOT NULL,
      recipients VARCHAR(1024) NOT NULL,
      total_bills INT DEFAULT 0,
      status VARCHAR(32) NOT NULL,
      message_id VARCHAR(255) DEFAULT '',
      error_message TEXT,
      sent_at VARCHAR(64) NOT NULL,
      INDEX idx_mail_logs_sent_at (sent_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
};

const hydrate_doc_row = (row_data) => {
  if (!row_data) return null;
  return {
    document_id: row_data.document_id,
    reference_number: row_data.reference_number,
    document_title: row_data.document_title,
    category_key: row_data.category_key,
    category_name: row_data.category_name,
    folder_name: row_data.folder_name,
    entry_source: row_data.entry_source || "scan",
    workflow_type: row_data.workflow_type || "",
    department_name: row_data.department_name || "",
    scan_date: row_data.scan_date || "",
    updated_at: row_data.updated_at || "",
    uploaded_by_label: row_data.uploaded_by_label || "",
    processing_status: row_data.processing_status || "draft",
    page_count: Number(row_data.page_count || 0),
    ocr_confidence: Number(row_data.ocr_confidence || 0),
    ocr_engine: row_data.ocr_engine || "",
    ocr_engine_version: row_data.ocr_engine_version || "",
    recognition_version: row_data.recognition_version || "",
    extracted_text: row_data.extracted_text || "",
    extracted_fields: safe_json_parse(row_data.extracted_fields_json, {}),
    ocr_json: safe_json_parse(row_data.ocr_json, {}),
    ocr_table: safe_json_parse(row_data.ocr_table_json, []),
    ocr_table_json: safe_json_parse(row_data.ocr_table_map_json, {}),
    field_confidence: safe_json_parse(row_data.field_confidence_json, {}),
    field_labels: safe_json_parse(row_data.field_labels_json, {}),
    missing_fields: safe_json_parse(row_data.missing_fields_json, []),
    validation_errors: safe_json_parse(row_data.validation_errors_json, []),
    workflow_data: safe_json_parse(row_data.workflow_data_json, null),
    pages_meta: safe_json_parse(row_data.pages_meta_json, []),
    storage_path: row_data.storage_path || "",
    audit_history: safe_json_parse(row_data.audit_history_json, []),
  };
};

/**
 * Live status check + row counts + MySQL version.
 */
export const get_mysql_status = async () => {
  const config = get_mysql_config();
  try {
    await ensure_mysql_schema();
    const pool = await get_mysql_pool();
    const [[ver_row]] = await pool.query("SELECT VERSION() AS version");
    const [[doc_row]] = await pool.query("SELECT COUNT(*) AS count_val FROM documents");
    const [[mat_row]] = await pool.query("SELECT COUNT(*) AS count_val FROM material_items");
    const [[mail_row]] = await pool.query("SELECT COUNT(*) AS count_val FROM mail_logs");

    return {
      online: true,
      config,
      version: ver_row?.version || "",
      document_count: Number(doc_row?.count_val || 0),
      material_item_count: Number(mat_row?.count_val || 0),
      mail_log_count: Number(mail_row?.count_val || 0),
      error_message: "",
    };
  } catch (error_data) {
    return {
      online: false,
      config,
      version: "",
      document_count: 0,
      material_item_count: 0,
      mail_log_count: 0,
      error_message: error_data.message || "Unable to connect to MySQL",
    };
  }
};

/**
 * Transactionally upsert a document and replace its normalized material_items rows.
 */
export const upsert_mysql_document = async (doc = {}) => {
  if (!doc?.document_id) {
    throw new Error("document_id is required to upsert into MySQL");
  }
  await ensure_mysql_schema();
  const pool = await get_mysql_pool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.execute(
      `INSERT INTO documents (
        document_id, reference_number, document_title, category_key, category_name,
        folder_name, entry_source, workflow_type, department_name, scan_date,
        updated_at, uploaded_by_label, processing_status, page_count, ocr_confidence,
        ocr_engine, ocr_engine_version, recognition_version, extracted_text,
        extracted_fields_json, ocr_json, ocr_table_json, ocr_table_map_json,
        field_confidence_json, field_labels_json, missing_fields_json,
        validation_errors_json, workflow_data_json, pages_meta_json,
        storage_path, audit_history_json
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      )
      ON DUPLICATE KEY UPDATE
        reference_number = VALUES(reference_number),
        document_title = VALUES(document_title),
        category_key = VALUES(category_key),
        category_name = VALUES(category_name),
        folder_name = VALUES(folder_name),
        entry_source = VALUES(entry_source),
        workflow_type = VALUES(workflow_type),
        department_name = VALUES(department_name),
        scan_date = VALUES(scan_date),
        updated_at = VALUES(updated_at),
        uploaded_by_label = VALUES(uploaded_by_label),
        processing_status = VALUES(processing_status),
        page_count = VALUES(page_count),
        ocr_confidence = VALUES(ocr_confidence),
        ocr_engine = VALUES(ocr_engine),
        ocr_engine_version = VALUES(ocr_engine_version),
        recognition_version = VALUES(recognition_version),
        extracted_text = VALUES(extracted_text),
        extracted_fields_json = VALUES(extracted_fields_json),
        ocr_json = VALUES(ocr_json),
        ocr_table_json = VALUES(ocr_table_json),
        ocr_table_map_json = VALUES(ocr_table_map_json),
        field_confidence_json = VALUES(field_confidence_json),
        field_labels_json = VALUES(field_labels_json),
        missing_fields_json = VALUES(missing_fields_json),
        validation_errors_json = VALUES(validation_errors_json),
        workflow_data_json = VALUES(workflow_data_json),
        pages_meta_json = VALUES(pages_meta_json),
        storage_path = VALUES(storage_path),
        audit_history_json = VALUES(audit_history_json)`,
      [
        String(doc.document_id),
        String(doc.reference_number || ""),
        String(doc.document_title || ""),
        String(doc.category_key || "material_inwards"),
        String(doc.category_name || ""),
        String(doc.folder_name || ""),
        String(doc.entry_source || "scan"),
        String(doc.workflow_type || ""),
        String(doc.department_name || ""),
        String(doc.scan_date || new Date().toISOString()),
        String(doc.updated_at || new Date().toISOString()),
        String(doc.uploaded_by_label || ""),
        String(doc.processing_status || "draft"),
        Number(doc.page_count || 0),
        Number(doc.ocr_confidence || 0),
        String(doc.ocr_engine || ""),
        String(doc.ocr_engine_version || ""),
        String(doc.recognition_version || ""),
        String(doc.extracted_text || ""),
        JSON.stringify(doc.extracted_fields || {}),
        JSON.stringify(doc.ocr_json || {}),
        JSON.stringify(Array.isArray(doc.ocr_table) ? doc.ocr_table : []),
        JSON.stringify(doc.ocr_table_json || {}),
        JSON.stringify(doc.field_confidence || {}),
        JSON.stringify(doc.field_labels || {}),
        JSON.stringify(Array.isArray(doc.missing_fields) ? doc.missing_fields : []),
        JSON.stringify(Array.isArray(doc.validation_errors) ? doc.validation_errors : []),
        JSON.stringify(doc.workflow_data || null),
        JSON.stringify(Array.isArray(doc.pages_meta) ? doc.pages_meta : []),
        String(doc.storage_path || ""),
        JSON.stringify(Array.isArray(doc.audit_history) ? doc.audit_history : []),
      ]
    );

    await conn.execute("DELETE FROM material_items WHERE document_id = ?", [
      String(doc.document_id),
    ]);
    const materials = Array.isArray(doc.workflow_data?.materials)
      ? doc.workflow_data.materials
      : [];
    for (let idx = 0; idx < materials.length; idx += 1) {
      const item_row = materials[idx];
      if (!String(item_row?.material_name || "").trim()) continue;
      await conn.execute(
        `INSERT INTO material_items (document_id, row_index, material_name, quantity, unit, packages, returned_qty)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          String(doc.document_id),
          idx,
          String(item_row.material_name || "").trim(),
          to_nullable_number(item_row.quantity),
          String(item_row.unit || ""),
          to_nullable_number(item_row.packages),
          to_nullable_number(item_row.returned_qty),
        ]
      );
    }

    await conn.commit();
  } catch (error_data) {
    await conn.rollback();
    throw error_data;
  } finally {
    conn.release();
  }
};

export const delete_mysql_document = async (document_id) => {
  await ensure_mysql_schema();
  const pool = await get_mysql_pool();
  const [result] = await pool.execute("DELETE FROM documents WHERE document_id = ?", [
    String(document_id),
  ]);
  return (result?.affectedRows || 0) > 0;
};

export const list_mysql_documents = async () => {
  await ensure_mysql_schema();
  const pool = await get_mysql_pool();
  const [rows] = await pool.query(
    "SELECT * FROM documents ORDER BY COALESCE(NULLIF(scan_date, ''), updated_at) DESC"
  );
  return rows.map(hydrate_doc_row);
};

export const add_mysql_mail_log = async ({
  report_date = "",
  recipients = "",
  total_bills = 0,
  status = "sent",
  message_id = "",
  error_message = "",
}) => {
  await ensure_mysql_schema();
  const pool = await get_mysql_pool();
  const sent_at = new Date().toISOString();
  await pool.execute(
    `INSERT INTO mail_logs (report_date, recipients, total_bills, status, message_id, error_message, sent_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      String(report_date),
      String(recipients),
      Number(total_bills || 0),
      String(status),
      String(message_id || ""),
      String(error_message || ""),
      sent_at,
    ]
  );
};
