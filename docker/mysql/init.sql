-- SmartScanner MySQL 8.4 schema (mirrors D:\SKM OCR Smart Scanner\smartscanner.db)
CREATE DATABASE IF NOT EXISTS smartscanner
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE smartscanner;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key VARCHAR(128) NOT NULL PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
