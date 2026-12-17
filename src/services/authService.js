/**
 * Operator sign-in client. The bridge checks the password and keeps the
 * session in an HttpOnly cookie that page scripts cannot read.
 */
import axios from "axios";

const scanner_bridge_url = import.meta.env.VITE_SCANNER_BRIDGE_URL || "http://localhost:3920";
const auth_client = axios.create({ baseURL: scanner_bridge_url, timeout: 15000 });

export const SESSION_EXPIRED_EVENT = "smartscanner:session-expired";

export const sign_in = async (username, password) =>
  (await auth_client.post("/auth/login", { username, password })).data;

export const sign_out = async () => (await auth_client.post("/auth/logout", {})).data;

export const get_session = async () => (await auth_client.get("/auth/session")).data;

/**
 * Return the operator to the login page when the bridge rejects a request.
 */
export const watch_session = (client) => {
  client.interceptors.response.use(undefined, (error_data) => {
    if (error_data.response?.status === 401) {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    return Promise.reject(error_data);
  });
  return client;
};
