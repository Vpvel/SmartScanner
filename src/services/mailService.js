/**
 * Daily Bill Summary Email client (Zoho Mail SMTP via scanner-bridge :3920).
 * Process: fetch mail config/logs (never receives SMTP password), preview daily
 * bill counts excluding vehicle_entry, verify SMTP login, and send report emails.
 */
import axios from "axios";
import { watch_session } from "./authService";

const scanner_bridge_url = import.meta.env.VITE_SCANNER_BRIDGE_URL || "http://localhost:3920";

const mail_client = watch_session(axios.create({
  baseURL: scanner_bridge_url,
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
  },
}));

export const get_mail_status = async (report_date = "") => {
  const response_data = await mail_client.get("/mail/status", {
    params: report_date ? { date: report_date } : {},
    timeout: 6000,
  });
  return response_data.data;
};

export const update_mail_config = async (payload) => {
  const response_data = await mail_client.put("/mail/config", payload, { timeout: 6000 });
  return response_data.data;
};

export const get_daily_bill_report = async (report_date = "") => {
  const response_data = await mail_client.get("/mail/daily-report", {
    params: report_date ? { date: report_date } : {},
    timeout: 8000,
  });
  return response_data.data;
};

export const verify_mail_connection = async () => {
  const response_data = await mail_client.post("/mail/verify", {}, { timeout: 20000 });
  return response_data.data;
};

export const send_daily_bill_report = async ({ report_date = "", to_emails = "" } = {}) => {
  const response_data = await mail_client.post(
    "/mail/send-daily-report",
    {
      ...(report_date ? { report_date } : {}),
      ...(to_emails ? { to_emails } : {}),
    },
    { timeout: 30000 }
  );
  return response_data.data;
};
