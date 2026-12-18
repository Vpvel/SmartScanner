/**
 * AppContext — shared UI and local operator session state for SmartScanner.
 * Process: manage toast notifications and local session sign-in/out using
 * sessionStorage (no passwords or sensitive document payloads persisted).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { logInfo } from "../utils/common";
import { get_firebase_analytics } from "../services/firebaseClient";
import { subscribe_foreground_fcm } from "../services/fcmService";

const AUTH_SESSION_KEY = "smartscanner_auth_session";

// Local operator account (client-side only for this local workstation app)
const LOCAL_ADMIN_USERNAME = "admin";
const LOCAL_ADMIN_PASSWORD = "admin";

const read_stored_session = () => {
  try {
    const raw_text = sessionStorage.getItem(AUTH_SESSION_KEY);
    if (!raw_text) return null;
    const parsed = JSON.parse(raw_text);
    if (!parsed?.username) return null;
    return parsed;
  } catch {
    return null;
  }
};

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [current_user, set_current_user] = useState(read_stored_session);
  // Ephemeral toast queue (never stores document content)
  const [toast_list, set_toast_list] = useState([]);

  /**
   * Push a short-lived toast notification.
   */
  const show_toast = useCallback((message_text, toast_type = "info") => {
    const toast_id = `toast_${Date.now()}`;
    set_toast_list((previous_list) => [
      ...previous_list,
      { toast_id, message_text, toast_type },
    ]);
    logInfo("Toast shown", { message_text, toast_type });
    setTimeout(() => {
      set_toast_list((previous_list) =>
        previous_list.filter((item) => item.toast_id !== toast_id)
      );
    }, 3200);
  }, []);

  useEffect(() => {
    let is_cancelled = false;
    let unsubscribe_fcm = () => {};

    get_firebase_analytics();
    subscribe_foreground_fcm((payload) => {
      if (is_cancelled) return;
      const title = payload?.notification?.title || payload?.data?.title || "SmartScanner";
      const body = payload?.notification?.body || payload?.data?.body || "";
      show_toast(body ? `${title}: ${body}` : title, "info");
    }).then((unsub) => {
      if (is_cancelled) {
        unsub?.();
      } else {
        unsubscribe_fcm = unsub || (() => {});
      }
    });

    return () => {
      is_cancelled = true;
      unsubscribe_fcm();
    };
  }, [show_toast]);

  /**
   * Sign in the local operator account (admin / admin).
   */
  const login = useCallback((username_input, password_input) => {
    const normalized_user = String(username_input || "").trim();
    const raw_password = String(password_input || "");

    if (
      normalized_user === LOCAL_ADMIN_USERNAME &&
      raw_password === LOCAL_ADMIN_PASSWORD
    ) {
      const session_user = {
        username: "admin",
        display_name: "Administrator",
        role: "admin",
        signed_in_at: new Date().toISOString(),
      };
      try {
        sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session_user));
      } catch {
        // Ignore storage restrictions; keep in memory for this session
      }
      set_current_user(session_user);
      logInfo("Operator signed in", { username: session_user.username });
      return { ok: true, user: session_user };
    }

    return { ok: false, error_message: "Invalid username or password." };
  }, []);

  /**
   * Sign out and clear the local operator session.
   */
  const logout = useCallback(() => {
    try {
      sessionStorage.removeItem(AUTH_SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
    set_current_user(null);
    logInfo("Operator signed out");
  }, []);

  const user_role = current_user?.role || "guest";

  const context_value = useMemo(
    () => ({
      current_user,
      is_authenticated: Boolean(current_user),
      user_role,
      login,
      logout,
      show_toast,
      can_approve_documents: ["admin", "validator"].includes(user_role),
    }),
    [current_user, user_role, login, logout, show_toast]
  );

  return (
    <AppContext.Provider value={context_value}>
      {children}
      {/* Toast viewport */}
      <div className="pointer-events-none fixed inset-x-3 bottom-3 z-[60] flex flex-col gap-2 sm:inset-x-auto sm:bottom-4 sm:right-4 sm:w-80">
        {toast_list.map((toast_item) => (
          <div
            key={toast_item.toast_id}
            className={`rounded-xl px-4 py-3 text-sm text-white shadow-lg ${
              toast_item.toast_type === "success"
                ? "bg-emerald-600"
                : toast_item.toast_type === "error"
                  ? "bg-rose-600"
                  : "bg-slate-800"
            }`}
          >
            {toast_item.message_text}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

/**
 * Hook to consume SmartScanner app context.
 */
export const useAppContext = () => {
  const context_value = useContext(AppContext);
  if (!context_value) {
    throw new Error("useAppContext must be used within AppProvider");
  }
  return context_value;
};
