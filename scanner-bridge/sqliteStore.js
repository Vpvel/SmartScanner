/**
 * SmartScanner local SQLite store powered by built-in Node 24 node:sqlite.
 * Process: maintain D:\SKM OCR Smart Scanner\smartscanner.db with WAL mode,
 * parameterized prepared statements, normalized material_items rows,
 * persistent storage_mode setting ("both" | "sqlite" | "folder"), and backup.
 */
import crypto from "crypto";
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import { DatabaseSync } from "node:sqlite";

const DEFAULT_STORAGE_ROOT = path.resolve(
  process.env.LOCAL_STORAGE_ROOT || "D:\\SKM OCR Smart Scanner"
);

export const SQLITE_DB_PATH = path.resolve(
  process.env.SQLITE_DB_PATH || path.join(DEFAULT_STORAGE_ROOT, "smartscanner.db")
);

export const VALID_STORAGE_MODES = ["both", "sqlite", "folder", "mysql"];

let db_instance = null;

/**
 * Open and initialize the SQLite database once on first use.
 */
const get_db = () => {
  if (db_instance) {
    return db_instance;
  }

  fs.mkdirSync(path.dirname(SQLITE_DB_PATH), { recursive: true });
  const db = new DatabaseSync(SQLITE_DB_PATH);

  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS documents (
      document_id TEXT PRIMARY KEY,
      reference_number TEXT NOT NULL,
      document_title TEXT DEFAULT '',
      category_key TEXT NOT NULL,
      category_name TEXT DEFAULT '',
      folder_name TEXT DEFAULT '',
      entry_source TEXT DEFAULT 'scan',
      workflow_type TEXT DEFAULT '',
      department_name TEXT DEFAULT '',
      scan_date TEXT DEFAULT '',
      updated_at TEXT DEFAULT '',
      uploaded_by_label TEXT DEFAULT '',
      processing_status TEXT DEFAULT 'draft',
      page_count INTEGER DEFAULT 0,
      ocr_confidence REAL DEFAULT 0,
      ocr_engine TEXT DEFAULT '',
      ocr_engine_version TEXT DEFAULT '',
      recognition_version TEXT DEFAULT '',
      extracted_text TEXT DEFAULT '',
      extracted_fields_json TEXT DEFAULT '{}',
      ocr_json TEXT DEFAULT '{}',
      ocr_table_json TEXT DEFAULT '[]',
      ocr_table_map_json TEXT DEFAULT '{}',
      field_confidence_json TEXT DEFAULT '{}',
      field_labels_json TEXT DEFAULT '{}',
      missing_fields_json TEXT DEFAULT '[]',
      validation_errors_json TEXT DEFAULT '[]',
      workflow_data_json TEXT DEFAULT 'null',
      pages_meta_json TEXT DEFAULT '[]',
      storage_path TEXT DEFAULT '',
      audit_history_json TEXT DEFAULT '[]'
    );

    CREATE INDEX IF NOT EXISTS idx_documents_category ON documents(category_key);
    CREATE INDEX IF NOT EXISTS idx_documents_ref ON documents(reference_number);
    CREATE INDEX IF NOT EXISTS idx_documents_status ON documents(processing_status);
    CREATE INDEX IF NOT EXISTS idx_documents_scan_date ON documents(scan_date DESC);

    CREATE TABLE IF NOT EXISTS material_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_id TEXT NOT NULL,
      row_index INTEGER NOT NULL,
      material_name TEXT DEFAULT '',
      quantity REAL,
      unit TEXT DEFAULT '',
      packages INTEGER,
      returned_qty REAL,
      FOREIGN KEY (document_id) REFERENCES documents(document_id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_materials_doc ON material_items(document_id);

    CREATE TABLE IF NOT EXISTS app_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mail_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_date TEXT NOT NULL,
      recipients TEXT NOT NULL,
      total_bills INTEGER DEFAULT 0,
      status TEXT NOT NULL,
      message_id TEXT DEFAULT '',
      error_message TEXT DEFAULT '',
      sent_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_mail_logs_sent_at ON mail_logs(sent_at DESC);

    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'gate_security',
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT DEFAULT 'admin',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
  `);

  // Seed default mode as "both" so D: folders and SQLite stay in sync
  const existing_mode = db
    .prepare("SELECT setting_value FROM app_settings WHERE setting_key = ?")
    .get("storage_mode");
  if (!existing_mode) {
    db.prepare(
      "INSERT INTO app_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)"
    ).run("storage_mode", "both", new Date().toISOString());
  }

  // Seed default administrator account if users table is empty
  const user_count_row = db.prepare("SELECT COUNT(*) AS count_val FROM users").get();
  if (Number(user_count_row?.count_val || 0) === 0) {
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = crypto
      .createHash("sha256")
      .update(`${salt}:admin`, "utf8")
      .digest("hex");
    const now_iso = new Date().toISOString();
    db.prepare(
      `INSERT INTO users (user_id, username, display_name, role, password_salt, password_hash, is_active, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
    ).run("usr_admin_default", "admin", "Administrator", "admin", salt, hash, "system", now_iso, now_iso);
  }

  db_instance = db;
  return db;
};

const safe_json_parse = (raw_text, fallback_value) => {
  try {
    return raw_text ? JSON.parse(raw_text) : fallback_value;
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
 * Convert a SQLite row back into the application document shape.
 */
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
 * Initialize SQLite database file eagerly on startup.
 */
export const init_sqlite_store = () => {
  const db = get_db();
  const mode_row = db
    .prepare("SELECT setting_value FROM app_settings WHERE setting_key = ?")
    .get("storage_mode");
  return {
    db_path: SQLITE_DB_PATH,
    storage_mode: mode_row?.setting_value || "both",
  };
};

/**
 * Generic persistent key/value getters & setters in app_settings.
 */
export const get_app_setting = (setting_key, default_value = "") => {
  const db = get_db();
  const row = db
    .prepare("SELECT setting_value FROM app_settings WHERE setting_key = ?")
    .get(String(setting_key));
  return row?.setting_value ?? default_value;
};

export const set_app_setting = (setting_key, setting_value) => {
  const db = get_db();
  db.prepare(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = excluded.updated_at`
  ).run(String(setting_key), String(setting_value ?? ""), new Date().toISOString());
};

/**
 * Get the persisted storage mode ("both" | "sqlite" | "folder").
 */
export const get_storage_mode = () => {
  const mode = String(get_app_setting("storage_mode", "both")).toLowerCase();
  return VALID_STORAGE_MODES.includes(mode) ? mode : "both";
};

/**
 * Persist a new storage mode in SQLite app_settings.
 */
export const set_storage_mode = (next_mode) => {
  const normalized = String(next_mode || "").toLowerCase().trim();
  if (!VALID_STORAGE_MODES.includes(normalized)) {
    throw new Error(`Invalid storage_mode. Expected one of: ${VALID_STORAGE_MODES.join(", ")}`);
  }
  set_app_setting("storage_mode", normalized);
  return normalized;
};

/**
 * Insert or update a document and replace its normalized material_items rows.
 */
export const upsert_sqlite_document = (doc = {}) => {
  if (!doc?.document_id) {
    throw new Error("document_id is required to upsert into SQLite");
  }
  const db = get_db();
  const upsert_stmt = db.prepare(`
    INSERT INTO documents (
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
    ON CONFLICT(document_id) DO UPDATE SET
      reference_number = excluded.reference_number,
      document_title = excluded.document_title,
      category_key = excluded.category_key,
      category_name = excluded.category_name,
      folder_name = excluded.folder_name,
      entry_source = excluded.entry_source,
      workflow_type = excluded.workflow_type,
      department_name = excluded.department_name,
      scan_date = excluded.scan_date,
      updated_at = excluded.updated_at,
      uploaded_by_label = excluded.uploaded_by_label,
      processing_status = excluded.processing_status,
      page_count = excluded.page_count,
      ocr_confidence = excluded.ocr_confidence,
      ocr_engine = excluded.ocr_engine,
      ocr_engine_version = excluded.ocr_engine_version,
      recognition_version = excluded.recognition_version,
      extracted_text = excluded.extracted_text,
      extracted_fields_json = excluded.extracted_fields_json,
      ocr_json = excluded.ocr_json,
      ocr_table_json = excluded.ocr_table_json,
      ocr_table_map_json = excluded.ocr_table_map_json,
      field_confidence_json = excluded.field_confidence_json,
      field_labels_json = excluded.field_labels_json,
      missing_fields_json = excluded.missing_fields_json,
      validation_errors_json = excluded.validation_errors_json,
      workflow_data_json = excluded.workflow_data_json,
      pages_meta_json = excluded.pages_meta_json,
      storage_path = excluded.storage_path,
      audit_history_json = excluded.audit_history_json
  `);

  upsert_stmt.run(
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
    JSON.stringify(Array.isArray(doc.audit_history) ? doc.audit_history : [])
  );

  // Replace normalized material line items for this document
  db.prepare("DELETE FROM material_items WHERE document_id = ?").run(String(doc.document_id));
  const materials = Array.isArray(doc.workflow_data?.materials)
    ? doc.workflow_data.materials
    : [];
  if (materials.length > 0) {
    const insert_mat = db.prepare(`
      INSERT INTO material_items (document_id, row_index, material_name, quantity, unit, packages, returned_qty)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    materials.forEach((item_row, idx) => {
      if (!String(item_row?.material_name || "").trim()) return;
      insert_mat.run(
        String(doc.document_id),
        idx,
        String(item_row.material_name || "").trim(),
        to_nullable_number(item_row.quantity),
        String(item_row.unit || ""),
        to_nullable_number(item_row.packages),
        to_nullable_number(item_row.returned_qty)
      );
    });
  }
};

/**
 * Delete a document (and cascaded material_items) from SQLite.
 */
export const delete_sqlite_document = (document_id) => {
  const db = get_db();
  const result = db.prepare("DELETE FROM documents WHERE document_id = ?").run(String(document_id));
  return (result?.changes || 0) > 0;
};

/**
 * Return all documents stored in SQLite sorted newest first.
 */
export const list_sqlite_documents = () => {
  const db = get_db();
  const rows = db
    .prepare("SELECT * FROM documents ORDER BY COALESCE(scan_date, updated_at) DESC")
    .all();
  return rows.map(hydrate_doc_row);
};

/**
 * Fetch a single document record from SQLite by id.
 */
export const get_sqlite_document = (document_id) => {
  const db = get_db();
  const row = db
    .prepare("SELECT * FROM documents WHERE document_id = ?")
    .get(String(document_id));
  return hydrate_doc_row(row);
};

/**
 * Return live SQLite metadata, counts, file size, and active storage mode.
 */
export const get_sqlite_status = async () => {
  const db = get_db();
  const doc_count_row = db.prepare("SELECT COUNT(*) AS count_val FROM documents").get();
  const mat_count_row = db.prepare("SELECT COUNT(*) AS count_val FROM material_items").get();
  const mode_row = db
    .prepare("SELECT setting_value FROM app_settings WHERE setting_key = ?")
    .get("storage_mode");

  let exists = false;
  let size_bytes = 0;
  try {
    const stat = await fsp.stat(SQLITE_DB_PATH);
    exists = true;
    size_bytes = stat.size;
  } catch {
    exists = false;
  }

  return {
    engine: "node:sqlite",
    db_path: SQLITE_DB_PATH,
    exists,
    size_bytes,
    document_count: Number(doc_count_row?.count_val || 0),
    material_item_count: Number(mat_count_row?.count_val || 0),
    storage_mode: mode_row?.setting_value || "both",
    available_modes: VALID_STORAGE_MODES,
  };
};

/**
 * Checkpoint WAL so smartscanner.db is consistent before copying/downloading.
 */
export const prepare_sqlite_backup = () => {
  const db = get_db();
  db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  return SQLITE_DB_PATH;
};

/**
 * Record an outbound daily bill summary email attempt in SQLite mail_logs.
 */
export const add_mail_log = ({
  report_date = "",
  recipients = "",
  total_bills = 0,
  status = "sent",
  message_id = "",
  error_message = "",
}) => {
  const db = get_db();
  const sent_at = new Date().toISOString();
  db.prepare(
    `INSERT INTO mail_logs (report_date, recipients, total_bills, status, message_id, error_message, sent_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    String(report_date),
    String(recipients),
    Number(total_bills || 0),
    String(status),
    String(message_id || ""),
    String(error_message || ""),
    sent_at
  );
  return { report_date, recipients, total_bills, status, message_id, error_message, sent_at };
};

/**
 * Fetch recent mail delivery logs sorted newest first.
 */
export const list_mail_logs = (limit_count = 20) => {
  const db = get_db();
  const safe_limit = Math.min(100, Math.max(1, Number(limit_count) || 20));
  return db
    .prepare("SELECT * FROM mail_logs ORDER BY id DESC LIMIT ?")
    .all(safe_limit)
    .map((row) => ({
      id: row.id,
      report_date: row.report_date,
      recipients: row.recipients,
      total_bills: Number(row.total_bills || 0),
      status: row.status,
      message_id: row.message_id || "",
      error_message: row.error_message || "",
      sent_at: row.sent_at,
    }));
};

const VALID_USER_ROLES = new Set(["admin", "gate_security"]);

const hash_user_password = (password_text, provided_salt = "") => {
  const salt = provided_salt || crypto.randomBytes(16).toString("hex");
  const hash = crypto
    .createHash("sha256")
    .update(`${salt}:${String(password_text)}`, "utf8")
    .digest("hex");
  return { salt, hash };
};

const verify_user_password = (password_text, salt, expected_hash) => {
  const computed = hash_user_password(password_text, salt).hash;
  const a = Buffer.from(computed, "hex");
  const b = Buffer.from(String(expected_hash || ""), "hex");
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
};

const sanitize_user_row = (row) => ({
  user_id: row.user_id,
  username: row.username,
  display_name: row.display_name,
  role: row.role,
  is_active: Boolean(row.is_active),
  created_by: row.created_by || "admin",
  created_at: row.created_at,
  updated_at: row.updated_at,
});

/**
 * List all local Admin & Gate Security user accounts (without password hashes).
 */
export const list_sqlite_users = () => {
  const db = get_db();
  return db
    .prepare("SELECT * FROM users ORDER BY created_at ASC")
    .all()
    .map(sanitize_user_row);
};

/**
 * Create a new Admin or Gate Security user account in SQLite.
 */
export const create_sqlite_user = ({
  username,
  display_name = "",
  role = "gate_security",
  password = "",
  password_salt = "",
  password_hash = "",
  created_by = "admin",
}) => {
  const db = get_db();
  const clean_username = String(username || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(clean_username)) {
    throw new Error("Username must be 3-40 characters (letters, numbers, ., _, -).");
  }
  const clean_role = VALID_USER_ROLES.has(role) ? role : "gate_security";
  const clean_display = String(display_name || "").trim() || clean_username;

  const existing = db
    .prepare("SELECT user_id FROM users WHERE LOWER(username) = ?")
    .get(clean_username);
  if (existing) {
    throw new Error(`Username "${clean_username}" already exists.`);
  }

  let salt = password_salt;
  let hash = password_hash;
  if (!salt || !hash) {
    if (String(password || "").length < 4) {
      throw new Error("Password must be at least 4 characters.");
    }
    const generated = hash_user_password(password);
    salt = generated.salt;
    hash = generated.hash;
  }

  const user_id = `usr_${Date.now().toString(36)}_${crypto.randomBytes(3).toString("hex")}`;
  const now_iso = new Date().toISOString();
  db.prepare(
    `INSERT INTO users (user_id, username, display_name, role, password_salt, password_hash, is_active, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
  ).run(user_id, clean_username, clean_display, clean_role, salt, hash, created_by, now_iso, now_iso);

  const created = db.prepare("SELECT * FROM users WHERE user_id = ?").get(user_id);
  return {
    user: sanitize_user_row(created),
    auth_material: { password_salt: salt, password_hash: hash },
  };
};

/**
 * Update a user's password, display name, role, or active status.
 */
export const update_sqlite_user = (user_id, updates = {}) => {
  const db = get_db();
  const existing = db.prepare("SELECT * FROM users WHERE user_id = ?").get(user_id);
  if (!existing) {
    return null;
  }

  const next_display =
    updates.display_name !== undefined
      ? String(updates.display_name || "").trim() || existing.display_name
      : existing.display_name;
  const next_role =
    updates.role && VALID_USER_ROLES.has(updates.role) ? updates.role : existing.role;
  const next_active =
    updates.is_active !== undefined ? (updates.is_active ? 1 : 0) : existing.is_active;

  // Prevent disabling or demoting the last active admin
  if ((existing.role === "admin" && existing.is_active) && (next_role !== "admin" || !next_active)) {
    const active_admins = db
      .prepare("SELECT COUNT(*) AS count_val FROM users WHERE role = 'admin' AND is_active = 1")
      .get();
    if (Number(active_admins?.count_val || 0) <= 1) {
      throw new Error("Cannot disable or demote the last active Administrator.");
    }
  }

  let next_salt = existing.password_salt;
  let next_hash = existing.password_hash;
  if (updates.password_salt && updates.password_hash) {
    next_salt = updates.password_salt;
    next_hash = updates.password_hash;
  } else if (updates.password !== undefined && String(updates.password) !== "") {
    if (String(updates.password).length < 4) {
      throw new Error("Password must be at least 4 characters.");
    }
    const hashed = hash_user_password(updates.password);
    next_salt = hashed.salt;
    next_hash = hashed.hash;
  }

  const now_iso = new Date().toISOString();
  db.prepare(
    `UPDATE users SET display_name = ?, role = ?, is_active = ?, password_salt = ?, password_hash = ?, updated_at = ?
     WHERE user_id = ?`
  ).run(next_display, next_role, next_active, next_salt, next_hash, now_iso, user_id);

  const updated = db.prepare("SELECT * FROM users WHERE user_id = ?").get(user_id);
  return {
    user: sanitize_user_row(updated),
    auth_material: { password_salt: next_salt, password_hash: next_hash },
  };
};

/**
 * Delete a user account (never deletes the last active Administrator).
 */
export const delete_sqlite_user = (user_id) => {
  const db = get_db();
  const existing = db.prepare("SELECT * FROM users WHERE user_id = ?").get(user_id);
  if (!existing) {
    return false;
  }
  if (existing.role === "admin" && existing.is_active) {
    const active_admins = db
      .prepare("SELECT COUNT(*) AS count_val FROM users WHERE role = 'admin' AND is_active = 1")
      .get();
    if (Number(active_admins?.count_val || 0) <= 1) {
      throw new Error("Cannot delete the last active Administrator.");
    }
  }
  db.prepare("DELETE FROM users WHERE user_id = ?").run(user_id);
  return true;
};

/**
 * Authenticate username + password against local SQLite users.
 */
export const authenticate_sqlite_user = (username, password) => {
  const db = get_db();
  const clean_username = String(username || "").trim().toLowerCase();
  if (!clean_username || !password) {
    return { ok: false, error_message: "Enter both username and password." };
  }
  const row = db
    .prepare("SELECT * FROM users WHERE LOWER(username) = ?")
    .get(clean_username);
  if (!row) {
    return { ok: false, error_message: "Invalid username or password.", not_found: true };
  }
  if (!row.is_active) {
    return { ok: false, error_message: "This account has been disabled by an Administrator." };
  }
  if (!verify_user_password(password, row.password_salt, row.password_hash)) {
    return { ok: false, error_message: "Invalid username or password." };
  }
  return { ok: true, user: sanitize_user_row(row) };
};
