/**
 * AppContext — shared UI and local operator session state for SmartScanner.
 * Process: manage toast notifications and local session sign-in/out using
 * sessionStorage (no passwords or sensitive document payloads persisted).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { should_use_mock_api } from "../services/api";
import { SESSION_EXPIRED_EVENT, get_session, sign_in, sign_out } from "../services/authService";
import { logInfo } from "../utils/common";

const AUTH_SESSION_KEY = "smartscanner_auth_session";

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
  const [is_checking_session, set_is_checking_session] = useState(true);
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

  const store_user = useCallback((session_user) => {
    try {
      if (session_user) {
        sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session_user));
      } else {
        sessionStorage.removeItem(AUTH_SESSION_KEY);
      }
    } catch {
      // Ignore storage restrictions; keep in memory for this session
    }
    set_current_user(session_user);
  }, []);

  // The bridge decides who is signed in; the stored copy is only for display
  useEffect(() => {
    const handle_expired = () => store_user(null);
    window.addEventListener(SESSION_EXPIRED_EVENT, handle_expired);
    get_session()
      .then((session) => {
        if (session.auth_required) store_user(session.user);
      })
      .catch(() => {
        if (!should_use_mock_api()) store_user(null);
      })
      .finally(() => set_is_checking_session(false));
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handle_expired);
  }, [store_user]);

  /**
   * Sign in with the bridge, which checks the password.
   */
  const login = useCallback(
    async (username, password) => {
      try {
        const { user } = await sign_in(username, password);
        store_user(user);
        logInfo("Operator signed in", { username: user.username });
        return { ok: true, user };
      } catch (error_data) {
        // Offline demo with sample data only (no bridge, mock mode)
        if (!error_data.response && should_use_mock_api() && username === "admin" && password === "admin") {
          const demo_user = { username: "admin", display_name: "Administrator", role: "admin" };
          store_user(demo_user);
          return { ok: true, user: demo_user };
        }
        return {
          ok: false,
          error_message:
            error_data.response?.data?.error_message || "Cannot reach the server. Try again.",
        };
      }
    },
    [store_user]
  );

  /**
   * Sign out on the bridge and clear the local copy.
   */
  const logout = useCallback(() => {
    sign_out().catch(() => {});
    store_user(null);
    logInfo("Operator signed out");
  }, [store_user]);

  const user_role = current_user?.role || "guest";

  const context_value = useMemo(
    () => ({
      current_user,
      is_authenticated: Boolean(current_user),
      is_checking_session,
      user_role,
      login,
      logout,
      show_toast,
      can_approve_documents: ["admin", "validator"].includes(user_role),
    }),
    [current_user, is_checking_session, user_role, login, logout, show_toast]
  );

  return (
    <AppContext.Provider value={context_value}>
      {children}
      {/* Toast viewport */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2">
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
