/**
 * Centralized Axios client for SmartScanner REST APIs.
 * Process: read environment base URL, attach JSON defaults, and expose
 * a shared instance used by domain service modules.
 */
import axios from "axios";
import { logError, logInfo } from "../utils/common";

// Resolve API base URL from Vite environment variables
const api_base_url = import.meta.env.VITE_API_BASE_URL || "http://localhost:4000/api";

// Create a reusable Axios instance with enterprise defaults
export const api_client = axios.create({
  baseURL: api_base_url,
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
  },
});

// Log successful responses for diagnostics during integration
api_client.interceptors.response.use(
  (response_data) => {
    logInfo("API response received", {
      request_url: response_data.config?.url,
      status_code: response_data.status,
    });
    return response_data;
  },
  (error_data) => {
    logError("API request failed", {
      request_url: error_data.config?.url,
      error_message: error_data.message,
    });
    return Promise.reject(error_data);
  }
);

/**
 * Whether the app should use mock adapters instead of live APIs.
 * @returns {boolean}
 */
export const should_use_mock_api = () =>
  String(import.meta.env.VITE_USE_MOCK_API || "true").toLowerCase() === "true";
