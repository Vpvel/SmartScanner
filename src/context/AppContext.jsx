/**
 * AppContext — lightweight shared UI state for SmartScanner.
 * Process: expose toast notifications and current user role without
 * persisting sensitive document payloads in localStorage.
 */
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { logInfo } from "../utils/common";

const AppContext = createContext(null);

export function AppProvider({ children }) {
  // Operator role used for basic RBAC gating in the UI
  const [user_role] = useState("validator");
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
    // Auto-dismiss after a few seconds
    setTimeout(() => {
      set_toast_list((previous_list) =>
        previous_list.filter((item) => item.toast_id !== toast_id)
      );
    }, 3200);
  }, []);

  const context_value = useMemo(
    () => ({
      user_role,
      show_toast,
      can_approve_documents: ["admin", "validator"].includes(user_role),
    }),
    [user_role, show_toast]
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
