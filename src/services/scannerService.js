/**
 * Scanner device and scan-initiation service.
 * Process: prefer the local Windows WIA bridge when online; fall back to
 * mock adapters so the UI still works during frontend-only development.
 */
import axios from "axios";
import { watch_session } from "./authService";
import { api_client, should_use_mock_api } from "./api";
import { mock_detect_scanners, mock_initiate_scan } from "./mock/mockAdapters";
import { logInfo, logError } from "../utils/common";

// Local scanner bridge base URL (never assume browser TWAIN access)
const scanner_bridge_url = import.meta.env.VITE_SCANNER_BRIDGE_URL || "http://localhost:3920";

// Bridge client — long timeout for flatbed LiDE 300 passes
const bridge_client = watch_session(axios.create({
  baseURL: scanner_bridge_url,
  timeout: 180000,
  maxContentLength: Infinity,
  maxBodyLength: Infinity,
}));

/**
 * Check bridge health / connection status.
 * @returns {Promise<{is_online: boolean, bridge_version?: string, using_mock?: boolean}>}
 */
export const check_scanner_bridge_status = async () => {
  try {
    const response_data = await bridge_client.get("/health", { timeout: 2000 });
    logInfo("Scanner bridge online", response_data.data);
    return { is_online: true, using_mock: false, ...response_data.data };
  } catch (error_data) {
    logError("Scanner bridge offline", { error_message: error_data.message });
    // Keep UI usable with mock when bridge is down
    if (should_use_mock_api()) {
      return { is_online: true, bridge_version: "mock-1.0.0", using_mock: true };
    }
    return { is_online: false, using_mock: false };
  }
};

/**
 * Detect available scanner devices from the local bridge (or mock).
 * @returns {Promise<{devices: Array, using_mock: boolean}>}
 */
export const detect_scanner_devices = async () => {
  try {
    const response_data = await bridge_client.get("/devices", { timeout: 5000 });
    const device_list = response_data.data?.devices || [];
    if (device_list.length > 0) {
      logInfo("Scanner devices detected from bridge", { device_count: device_list.length });
      return { devices: device_list, using_mock: false };
    }
    // Bridge responded but found no hardware — optionally fall back to mock devices
    if (should_use_mock_api()) {
      const mock_response = await mock_detect_scanners();
      return { ...mock_response, using_mock: true, bridge_empty: true };
    }
    return { devices: [], using_mock: false };
  } catch (error_data) {
    logError("Scanner bridge detection failed", { error_message: error_data.message });
    if (should_use_mock_api()) {
      const mock_response = await mock_detect_scanners();
      return { ...mock_response, using_mock: true };
    }
    throw error_data;
  }
};

/**
 * Start a single-page scan on the selected device.
 * @param {object} scan_options - DPI, color mode, paper size, format
 * @returns {Promise<object>} Scanned page payload
 */
export const initiate_scan = async (scan_options) => {
  // Force mock path when caller explicitly requests it (UI mock mode)
  if (scan_options?.force_mock) {
    return { ...(await mock_initiate_scan(scan_options)), source: "mock" };
  }

  try {
    const response_data = await bridge_client.post("/scan", scan_options);
    logInfo("Scan completed via bridge");
    return { ...response_data.data, source: "wia_bridge" };
  } catch (error_data) {
    const bridge_message =
      error_data.response?.data?.error_message ||
      error_data.message ||
      "Scanner bridge scan failed";
    const bridge_hint = error_data.response?.data?.hint || "";
    logError("Scan initiation failed", { error_message: bridge_message });

    // Only mock-fallback when bridge itself is unreachable — never hide a live WIA error
    const is_network_error =
      !error_data.response &&
      (error_data.code === "ECONNREFUSED" ||
        error_data.code === "ERR_NETWORK" ||
        /network|timeout|exceeded/i.test(bridge_message));

    if (should_use_mock_api() && is_network_error) {
      logInfo("Falling back to mock scan after bridge unreachable");
      return {
        ...(await mock_initiate_scan(scan_options)),
        source: "mock_fallback",
        bridge_error: bridge_message,
      };
    }

    const failure_error = new Error(
      bridge_hint ? `${bridge_message} (${bridge_hint})` : bridge_message
    );
    failure_error.bridge_error = true;
    throw failure_error;
  }
};

/**
 * Upload a scanned image blob to the backend document service.
 * @param {FormData} form_data - Multipart payload
 */
export const upload_scanned_image = async (form_data) => {
  if (should_use_mock_api()) {
    return { upload_id: "mock_upload", success: true };
  }
  const response_data = await api_client.post("/documents/upload", form_data, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response_data.data;
};
