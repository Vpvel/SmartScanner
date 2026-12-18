/**
 * Firebase Cloud Messaging (FCM) client service for SmartScanner.
 * Process: request runtime notification permission on Desktop/Android, register
 * the FCM service worker, obtain a Web Push registration token using VAPID key,
 * store the device token in Cloud Firestore, and subscribe to foreground alerts.
 */
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { getToken, onMessage } from "firebase/messaging";
import { is_android_device } from "../utils/androidPermissions";
import { logError, logInfo } from "../utils/common";
import {
  firebase_config,
  firebase_db,
  get_firebase_messaging,
  is_firebase_configured,
} from "./firebaseClient";
import { get_firestore_dashboard_summary } from "./firebaseCloudService";

const VAPID_STORAGE_KEY = "smartscanner_fcm_vapid_key";
const TOKEN_STORAGE_KEY = "smartscanner_fcm_token";
const TOKENS_COLLECTION = "smartscanner_fcm_tokens";

export const get_stored_vapid_key = () => {
  try {
    return localStorage.getItem(VAPID_STORAGE_KEY) || import.meta.env.VITE_FIREBASE_VAPID_KEY || "";
  } catch {
    return import.meta.env.VITE_FIREBASE_VAPID_KEY || "";
  }
};

export const set_stored_vapid_key = (vapid_key = "") => {
  try {
    localStorage.setItem(VAPID_STORAGE_KEY, String(vapid_key || "").trim());
  } catch {
    // Ignore storage errors
  }
};

export const get_stored_fcm_token = () => {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
};

export const get_fcm_environment_status = () => {
  const is_secure_context = typeof window === "undefined" ? true : window.isSecureContext !== false;
  const service_worker_supported =
    typeof navigator !== "undefined" && "serviceWorker" in navigator;
  const notification_supported = typeof window !== "undefined" && "Notification" in window;
  const notification_permission = notification_supported ? Notification.permission : "unsupported";
  return {
    configured: is_firebase_configured(),
    is_android: is_android_device(),
    is_secure_context,
    service_worker_supported,
    notification_supported,
    notification_permission,
    vapid_key_present: Boolean(get_stored_vapid_key()),
    saved_token: get_stored_fcm_token(),
  };
};

/**
 * Request Notification permission, register FCM service worker, and store token in Firestore.
 */
export const enable_fcm_notifications = async ({ vapid_key = "" } = {}) => {
  const effective_vapid = String(vapid_key || get_stored_vapid_key()).trim();
  if (vapid_key) {
    set_stored_vapid_key(effective_vapid);
  }

  if (!is_firebase_configured()) {
    throw new Error("Firebase config is missing");
  }
  if (typeof window !== "undefined" && window.isSecureContext === false) {
    throw new Error(
      "FCM Push notifications require HTTPS (or localhost on desktop). Serve over HTTPS to enable Android Wi-Fi push."
    );
  }
  if (!("Notification" in window) || !("serviceWorker" in navigator)) {
    throw new Error("Push notifications are not supported in this browser");
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notification permission was denied");
  }

  if (!effective_vapid) {
    throw new Error(
      "Notification permission granted, but Web Push VAPID Key is required. Add it from Firebase Console → Project Settings → Cloud Messaging → Web Push certificates."
    );
  }

  const messaging = await get_firebase_messaging();
  if (!messaging) {
    throw new Error("Firebase Messaging is unsupported in this browser context");
  }

  const sw_url = `/firebase-messaging-sw.js?config=${encodeURIComponent(
    JSON.stringify(firebase_config)
  )}`;
  const sw_registration = await navigator.serviceWorker.register(sw_url);

  const token = await getToken(messaging, {
    vapidKey: effective_vapid,
    serviceWorkerRegistration: sw_registration,
  });

  if (!token) {
    throw new Error("No FCM registration token returned");
  }

  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // Ignore storage errors
  }

  if (firebase_db) {
    await setDoc(
      doc(firebase_db, TOKENS_COLLECTION, token),
      {
        token,
        project_id: firebase_config.projectId,
        is_android: is_android_device(),
        user_agent: typeof navigator !== "undefined" ? navigator.userAgent : "",
        updated_at: serverTimestamp(),
      },
      { merge: true }
    );
  }

  logInfo("FCM device token registered", { token_preview: `${token.slice(0, 12)}...` });
  return { ok: true, token };
};

/**
 * Listen for foreground FCM messages while the SmartScanner tab is active.
 */
export const subscribe_foreground_fcm = async (on_message_received) => {
  try {
    const messaging = await get_firebase_messaging();
    if (!messaging) {
      return () => {};
    }
    return onMessage(messaging, (payload) => {
      logInfo("Foreground FCM message received", payload);
      if (typeof on_message_received === "function") {
        on_message_received(payload);
      }
    });
  } catch (error_data) {
    logError("Unable to subscribe to foreground FCM", { error_message: error_data?.message });
    return () => {};
  }
};

/**
 * Fetch live Dashboard KPI counts & totals from Cloud Firestore for FCM payloads.
 */
export const get_fcm_dashboard_payload = async () => {
  const summary = await get_firestore_dashboard_summary().catch(() => null);
  if (!summary) {
    return null;
  }
  return {
    total_entries: summary.total_entries ?? 0,
    total_manual_entries: summary.total_manual_entries ?? 0,
    total_to_be_scanned: summary.total_to_be_scanned ?? 0,
    today_entries_count: summary.today_entries_count ?? 0,
    overdue_returns_count: summary.overdue_returns_count ?? 0,
    due_soon_returns_count: summary.due_soon_returns_count ?? 0,
    kpi_values: summary.kpi_values || {},
    counts_by_category: summary.counts_by_category || {},
    pending_scan_by_category: summary.pending_scan_by_category || {},
    latest_entry: summary.latest_entry || null,
  };
};

/**
 * Display a browser / Service Worker notification with live Dashboard counts when granted.
 */
export const dispatch_fcm_dashboard_alert = async (fcm_event) => {
  if (
    !fcm_event ||
    typeof window === "undefined" ||
    !("Notification" in window) ||
    Notification.permission !== "granted"
  ) {
    return false;
  }

  const title = fcm_event.notification?.title || "SmartScanner Dashboard Updated";
  const body = fcm_event.notification?.body || "";
  const target_url = fcm_event.target_route || "/";

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && typeof reg.showNotification === "function") {
        await reg.showNotification(title, {
          body,
          icon: "/favicon.svg",
          badge: "/favicon.svg",
          tag: "smartscanner-dashboard-update",
          data: { url: target_url, dashboard_counts: fcm_event.dashboard_counts || null },
        });
        return true;
      }
    }
    const notif = new Notification(title, { body, icon: "/favicon.svg" });
    notif.onclick = () => {
      window.focus();
    };
    return true;
  } catch {
    return false;
  }
};
