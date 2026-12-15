/**
 * Document template management API service.
 * Process: list, create, and update OCR field templates so extraction
 * forms stay configuration-driven instead of hardcoded in components.
 */
import { api_client, should_use_mock_api } from "./api";
import { mock_list_templates, mock_save_template } from "./mock/mockAdapters";

/**
 * Fetch all document templates.
 */
export const list_templates = async () => {
  if (should_use_mock_api()) {
    return mock_list_templates();
  }
  const response_data = await api_client.get("/templates");
  return response_data.data;
};

/**
 * Create or update a template definition.
 */
export const save_template = async (template_payload) => {
  if (should_use_mock_api()) {
    return mock_save_template(template_payload);
  }
  if (template_payload.template_id) {
    const response_data = await api_client.put(
      `/templates/${template_payload.template_id}`,
      template_payload
    );
    return response_data.data;
  }
  const response_data = await api_client.post("/templates", template_payload);
  return response_data.data;
};

/**
 * Validate extracted fields against a template definition.
 */
export const validate_fields_against_template = (template_data, field_values) => {
  const validation_errors = [];
  const missing_fields = [];

  (template_data?.field_definitions || []).forEach((field_item) => {
    const field_value = field_values?.[field_item.field_key];
    const is_empty = field_value === undefined || field_value === null || String(field_value).trim() === "";

    if (field_item.is_mandatory && is_empty) {
      missing_fields.push(field_item.field_key);
      validation_errors.push(`${field_item.field_label} is mandatory`);
    }

    if (!is_empty && field_item.field_type === "gstin") {
      const gstin_pattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
      if (!gstin_pattern.test(String(field_value).toUpperCase())) {
        validation_errors.push(`${field_item.field_label} format looks invalid`);
      }
    }

    // Validate numeric and currency values only when a value is present
    if (!is_empty && (field_item.field_type === "number" || field_item.field_type === "currency")) {
      if (Number.isNaN(Number(field_value))) {
        validation_errors.push(`${field_item.field_label} must be numeric`);
      }
    }
  });

  return {
    is_valid: validation_errors.length === 0,
    validation_errors,
    missing_fields,
  };
};
