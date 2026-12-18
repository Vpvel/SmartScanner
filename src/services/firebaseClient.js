/**
 * Firebase client bootstrap for SmartScanner (App, Analytics, Firestore, Storage, FCM).
 * Process: initialize Firebase once from VITE_FIREBASE_* environment variables,
 * guard Analytics and Messaging behind browser capability checks so mobile
 * HTTP or restricted WebViews never throw, and expose shared service handles.
 */
import { getApp, getApps, initializeApp } from "firebase/app";
import { getAnalytics, isSupported as is_analytics_supported } from "firebase/analytics";
import { getFirestore } from "firebase/firestore";
import { getMessaging, isSupported as is_messaging_supported } from "firebase/messaging";
import { getStorage } from "firebase/storage";
import { logInfo } from "../utils/common";

export const firebase_config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "",
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "",
};

export const is_firebase_configured = () =>
  Boolean(firebase_config.apiKey && firebase_config.projectId && firebase_config.appId);

let firebase_app = null;
let firebase_db = null;
let firebase_storage = null;
let analytics_promise = null;
let messaging_promise = null;

if (is_firebase_configured()) {
  firebase_app = getApps().length > 0 ? getApp() : initializeApp(firebase_config);
  firebase_db = getFirestore(firebase_app);
  firebase_storage = getStorage(firebase_app);
}

/**
 * Lazily initialize Firebase Analytics when supported by the current browser.
 */
export const get_firebase_analytics = async () => {
  if (!firebase_app || !firebase_config.measurementId) {
    return null;
  }
  if (!analytics_promise) {
    analytics_promise = is_analytics_supported()
      .then((supported) => {
        if (!supported) return null;
        const instance = getAnalytics(firebase_app);
        logInfo("Firebase Analytics initialized", { project_id: firebase_config.projectId });
        return instance;
      })
      .catch(() => null);
  }
  return analytics_promise;
};

/**
 * Lazily initialize Firebase Cloud Messaging when Push & Service Workers are supported.
 */
export const get_firebase_messaging = async () => {
  if (!firebase_app || !firebase_config.messagingSenderId) {
    return null;
  }
  if (!messaging_promise) {
    messaging_promise = is_messaging_supported()
      .then((supported) => (supported ? getMessaging(firebase_app) : null))
      .catch(() => null);
  }
  return messaging_promise;
};

export const get_firebase_config_summary = () => ({
  configured: is_firebase_configured(),
  project_id: firebase_config.projectId,
  auth_domain: firebase_config.authDomain,
  storage_bucket: firebase_config.storageBucket,
  messaging_sender_id: firebase_config.messagingSenderId,
  measurement_id: firebase_config.measurementId,
});

export { firebase_app, firebase_db, firebase_storage };
