/**
 * UserManagementCard — Admin & Gate Security account creation, password reset,
 * and Firebase Firestore / FCM sync panel inside Settings.
 */
import { useEffect, useState } from "react";
import {
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
} from "lucide-react";
import Button from "../common/Button";
import {
  USER_ROLE_LABELS,
  create_user_account,
  delete_user_account,
  list_users,
  sync_all_users_to_firebase,
  update_user_account,
} from "../../services/userService";
import { useAppContext } from "../../context/AppContext";

export default function UserManagementCard() {
  const { current_user, is_admin, show_toast } = useAppContext();

  const [users, set_users] = useState([]);
  const [is_loading, set_is_loading] = useState(true);
  const [is_busy, set_is_busy] = useState(false);
  const [error_text, set_error_text] = useState("");

  const [new_user_form, set_new_user_form] = useState({
    username: "",
    display_name: "",
    role: "gate_security",
    password: "",
    confirm_password: "",
  });
  const [show_new_password, set_show_new_password] = useState(false);

  const [password_edit_user_id, set_password_edit_user_id] = useState("");
  const [password_edit_value, set_password_edit_value] = useState("");

  const load_users = async () => {
    set_is_loading(true);
    set_error_text("");
    try {
      const res = await list_users();
      set_users(res.users || []);
    } catch (err) {
      set_error_text(err?.message || "Failed to load user accounts");
    } finally {
      set_is_loading(false);
    }
  };

  useEffect(() => {
    let is_cancelled = false;
    const init = async () => {
      try {
        const res = await list_users();
        if (!is_cancelled) {
          set_users(res.users || []);
          set_error_text("");
        }
      } catch (err) {
        if (!is_cancelled) {
          set_error_text(err?.message || "Failed to load user accounts");
        }
      } finally {
        if (!is_cancelled) {
          set_is_loading(false);
        }
      }
    };
    init();
    return () => {
      is_cancelled = true;
    };
  }, []);

  const handle_create_user = async (event) => {
    event.preventDefault();
    set_error_text("");
    if (new_user_form.password !== new_user_form.confirm_password) {
      set_error_text("Passwords do not match.");
      return;
    }
    set_is_busy(true);
    try {
      const res = await create_user_account({
        username: new_user_form.username,
        display_name: new_user_form.display_name,
        role: new_user_form.role,
        password: new_user_form.password,
        created_by: current_user?.username || "admin",
      });
      set_new_user_form({
        username: "",
        display_name: "",
        role: "gate_security",
        password: "",
        confirm_password: "",
      });
      await load_users();
      show_toast(
        `Created ${res.user.username} (${USER_ROLE_LABELS[res.user.role] || res.user.role})${
          res.firebase_synced ? " & synced to Firebase/FCM" : ""
        }`,
        "success"
      );
    } catch (err) {
      const msg = err?.message || "Failed to create user";
      set_error_text(msg);
      show_toast(msg, "error");
    } finally {
      set_is_busy(false);
    }
  };

  const handle_save_password = async (user_record) => {
    if (String(password_edit_value).length < 4) {
      show_toast("Password must be at least 4 characters", "error");
      return;
    }
    set_is_busy(true);
    try {
      const res = await update_user_account(user_record.user_id, {
        username: user_record.username,
        password: password_edit_value,
      });
      set_password_edit_user_id("");
      set_password_edit_value("");
      await load_users();
      show_toast(
        `Password updated for ${user_record.username}${
          res.firebase_synced ? " & synced to FCM" : ""
        }`,
        "success"
      );
    } catch (err) {
      show_toast(err?.message || "Failed to update password", "error");
    } finally {
      set_is_busy(false);
    }
  };

  const handle_toggle_active = async (user_record) => {
    set_is_busy(true);
    try {
      await update_user_account(user_record.user_id, {
        username: user_record.username,
        is_active: user_record.is_active === false,
      });
      await load_users();
      show_toast(
        `${user_record.username} ${user_record.is_active === false ? "enabled" : "disabled"}`,
        "info"
      );
    } catch (err) {
      show_toast(err?.message || "Failed to update status", "error");
    } finally {
      set_is_busy(false);
    }
  };

  const handle_delete_user = async (user_record) => {
    set_is_busy(true);
    try {
      await delete_user_account(user_record);
      await load_users();
      show_toast(`Deleted ${user_record.username}`, "info");
    } catch (err) {
      show_toast(err?.message || "Failed to delete user", "error");
    } finally {
      set_is_busy(false);
    }
  };

  const handle_sync_users_fcm = async () => {
    set_is_busy(true);
    try {
      const res = await sync_all_users_to_firebase();
      show_toast(
        `Synced ${res.synced_count} user(s) to Firestore & FCM (Admin: ${res.user_counts.admin_users_count}, Gate Security: ${res.user_counts.gate_security_users_count})`,
        "success"
      );
    } catch (err) {
      show_toast(err?.message || "Failed to sync users to Firebase", "error");
    } finally {
      set_is_busy(false);
    }
  };

  const admin_count = users.filter((u) => u.role === "admin" && u.is_active !== false).length;
  const gate_count = users.filter((u) => u.role === "gate_security" && u.is_active !== false).length;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Shield size={16} className="text-blue-600" />
            User Creation & Password Management (Admin & Gate Security)
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Create Administrator & Gate Security accounts with passwords. Stored locally in SQLite
            and synced parallelly to Cloud Firestore & FCM.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
            Total: {users.length} · Admin: {admin_count} · Gate Security: {gate_count}
          </span>
          <Button size="sm" variant="secondary" icon={RefreshCw} onClick={load_users}>
            Refresh
          </Button>
          {is_admin ? (
            <Button
              size="sm"
              icon={Cloud}
              is_loading={is_busy}
              onClick={handle_sync_users_fcm}
            >
              FCM Sync Users
            </Button>
          ) : null}
        </div>
      </div>

      {error_text ? (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
          {error_text}
        </div>
      ) : null}

      {!is_admin ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          Signed in as <strong>{USER_ROLE_LABELS[current_user?.role] || "Operator"}</strong>. Only
          Administrators can create users or reset passwords.
        </div>
      ) : (
        <form
          onSubmit={handle_create_user}
          className="mb-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
        >
          <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <UserPlus size={14} className="text-blue-600" />
            Create New User Account
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Username <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={new_user_form.username}
                onChange={(e) =>
                  set_new_user_form((prev) => ({
                    ...prev,
                    username: e.target.value.toLowerCase().replace(/\s+/g, ""),
                  }))
                }
                placeholder="e.g. gate01"
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Display Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={new_user_form.display_name}
                onChange={(e) =>
                  set_new_user_form((prev) => ({ ...prev, display_name: e.target.value }))
                }
                placeholder="e.g. Main Gate Security"
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                User Role <span className="text-rose-500">*</span>
              </label>
              <select
                value={new_user_form.role}
                onChange={(e) => set_new_user_form((prev) => ({ ...prev, role: e.target.value }))}
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-blue-500"
              >
                <option value="gate_security">Gate Security</option>
                <option value="admin">Administrator</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Password <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <input
                  type={show_new_password ? "text" : "password"}
                  required
                  minLength={4}
                  value={new_user_form.password}
                  onChange={(e) =>
                    set_new_user_form((prev) => ({ ...prev, password: e.target.value }))
                  }
                  placeholder="Min 4 chars"
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white pl-3 pr-9 text-sm outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={() => set_show_new_password((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label="Toggle password visibility"
                >
                  {show_new_password ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Confirm Password <span className="text-rose-500">*</span>
              </label>
              <input
                type={show_new_password ? "text" : "password"}
                required
                minLength={4}
                value={new_user_form.confirm_password}
                onChange={(e) =>
                  set_new_user_form((prev) => ({ ...prev, confirm_password: e.target.value }))
                }
                placeholder="Re-enter password"
                className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="mt-3 flex justify-end">
            <Button type="submit" icon={UserPlus} is_loading={is_busy}>
              Create User & Sync FCM
            </Button>
          </div>
        </form>
      )}

      {/* Existing Users Table / Cards */}
      {is_loading ? (
        <p className="py-6 text-center text-xs text-slate-400">Loading users...</p>
      ) : users.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-6 text-center text-xs text-slate-500">
          No user accounts found.
        </p>
      ) : (
        <div className="space-y-2.5">
          {users.map((user_item) => {
            const is_editing_pw = password_edit_user_id === user_item.user_id;
            const is_active = user_item.is_active !== false;
            return (
              <div
                key={user_item.user_id || user_item.username}
                className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-slate-900">
                      {user_item.username}
                    </span>
                    <span className="text-xs font-medium text-slate-600">
                      {user_item.display_name}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${
                        user_item.role === "admin"
                          ? "bg-blue-50 text-blue-700 ring-blue-200"
                          : "bg-emerald-50 text-emerald-700 ring-emerald-200"
                      }`}
                    >
                      {USER_ROLE_LABELS[user_item.role] || user_item.role}
                    </span>
                    {!is_active ? (
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-200">
                        Disabled
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Updated: {user_item.updated_at ? new Date(user_item.updated_at).toLocaleString() : "—"}
                  </p>
                </div>

                {is_admin ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {is_editing_pw ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="password"
                          value={password_edit_value}
                          onChange={(e) => set_password_edit_value(e.target.value)}
                          placeholder="New password"
                          className="h-8 w-36 rounded-lg border border-slate-300 bg-white px-2.5 text-xs outline-none focus:border-blue-500"
                        />
                        <Button
                          size="sm"
                          is_loading={is_busy}
                          onClick={() => handle_save_password(user_item)}
                        >
                          Save
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            set_password_edit_user_id("");
                            set_password_edit_value("");
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={KeyRound}
                        onClick={() => {
                          set_password_edit_user_id(user_item.user_id);
                          set_password_edit_value("");
                        }}
                      >
                        Set Password
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="secondary"
                      icon={is_active ? UserX : UserCheck}
                      onClick={() => handle_toggle_active(user_item)}
                    >
                      {is_active ? "Disable" : "Enable"}
                    </Button>

                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Trash2}
                      onClick={() => handle_delete_user(user_item)}
                    >
                      Delete
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
