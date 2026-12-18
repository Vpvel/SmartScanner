/**
 * Admin & Gate Security user management service with local SQLite + Firebase/FCM sync.
 * Process: hash passwords with per-user 16-byte random salt + SHA-256 (matching
 * scanner-bridge/sqliteStore.js), store locally in SQLite (and browser cache),
 * sync user credentials & counts to Cloud Firestore (smartscanner_users), and
 * emit FCM notification payloads on user creation or password updates.
 */
import axios from "axios";
import { watch_session } from "./authService";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { logError, logInfo, resolve_scanner_bridge_url } from "../utils/common";
import { firebase_db, is_firebase_configured } from "./firebaseClient";
import { is_firebase_sync_enabled } from "./firebaseCloudService";
import { dispatch_fcm_dashboard_alert } from "./fcmService";
import { is_bridge_unreachable_error } from "./localStorageService";

const USERS_COLLECTION = "smartscanner_users";
const DASHBOARD_COLLECTION = "smartscanner_dashboard";
const EVENTS_COLLECTION = "smartscanner_events";
const FCM_OUTBOX_COLLECTION = "smartscanner_fcm_outbox";
const LOCAL_USERS_CACHE_KEY = "smartscanner_users_local_cache";

export const USER_ROLE_LABELS = {
  admin: "Administrator",
  gate_security: "Gate Security",
};

const user_http = watch_session(axios.create({
  baseURL: resolve_scanner_bridge_url(),
  timeout: 8000,
  headers: { "Content-Type": "application/json" },
}));

const bytes_to_hex = (uint8_arr) =>
  Array.from(uint8_arr)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

/**
 * Compute salted SHA-256 password hash matching scanner-bridge/sqliteStore.js.
 */
export const hash_password_salted = async (password_text, provided_salt = "") => {
  let salt = provided_salt;
  if (!salt) {
    const rand = new Uint8Array(16);
    crypto.getRandomValues(rand);
    salt = bytes_to_hex(rand);
  }
  const encoded = new TextEncoder().encode(`${salt}:${String(password_text)}`);
  const digest_buf = await crypto.subtle.digest("SHA-256", encoded);
  const hash = bytes_to_hex(new Uint8Array(digest_buf));
  return { salt, hash };
};

export const verify_password_salted = async (password_text, salt, expected_hash) => {
  if (!salt || !expected_hash) return false;
  const { hash } = await hash_password_salted(password_text, salt);
  return hash === String(expected_hash).toLowerCase();
};

const read_local_users_cache = () => {
  try {
    const raw = localStorage.getItem(LOCAL_USERS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const write_local_users_cache = (users_list = []) => {
  try {
    localStorage.setItem(LOCAL_USERS_CACHE_KEY, JSON.stringify(users_list));
  } catch {
    // Ignore storage limits
  }
};

const compute_user_counts = (users_list = []) => ({
  total_users: users_list.length,
  admin_users_count: users_list.filter((u) => u.role === "admin" && u.is_active !== false).length,
  gate_security_users_count: users_list.filter(
    (u) => u.role === "gate_security" && u.is_active !== false
  ).length,
  active_users_count: users_list.filter((u) => u.is_active !== false).length,
});

/**
 * Sync a user record (and salted hash) to Cloud Firestore and update FCM user counts.
 */
const sync_user_and_fcm_event = async (
  action_label,
  user_record,
  auth_material = null,
  all_users = []
) => {
  if (!is_firebase_sync_enabled() || !firebase_db || !user_record?.username) {
    return { synced: false };
  }

  const clean_username = String(user_record.username).toLowerCase();
  const payload = {
    user_id: user_record.user_id,
    username: clean_username,
    display_name: user_record.display_name || clean_username,
    role: user_record.role || "gate_security",
    role_label: USER_ROLE_LABELS[user_record.role] || "Gate Security",
    is_active: user_record.is_active !== false,
    created_by: user_record.created_by || "admin",
    created_at: user_record.created_at || new Date().toISOString(),
    updated_at: user_record.updated_at || new Date().toISOString(),
    ...(auth_material?.password_salt && auth_material?.password_hash
      ? {
          password_salt: auth_material.password_salt,
          password_hash: auth_material.password_hash,
          password_updated_at: new Date().toISOString(),
        }
      : {}),
    synced_at: serverTimestamp(),
  };

  await setDoc(doc(firebase_db, USERS_COLLECTION, clean_username), payload, { merge: true });

  const user_counts = compute_user_counts(all_users.length > 0 ? all_users : [user_record]);
  await setDoc(
    doc(firebase_db, DASHBOARD_COLLECTION, "summary"),
    {
      ...user_counts,
      latest_user_event: {
        action: action_label,
        username: clean_username,
        role: payload.role,
        updated_at_iso: new Date().toISOString(),
      },
      updated_at: serverTimestamp(),
    },
    { merge: true }
  ).catch(() => {});

  const event_id = `user_${clean_username}_${Date.now()}`;
  const notif_title = `User ${action_label}: ${payload.display_name} (${payload.role_label})`;
  const notif_body = `Users: ${user_counts.total_users} · Admin: ${user_counts.admin_users_count} · Gate Security: ${user_counts.gate_security_users_count}`;
  const fcm_event = {
    event_id,
    event_type: "user_management",
    action: action_label,
    username: clean_username,
    role: payload.role,
    user_counts,
    notification: { title: notif_title, body: notif_body },
    target_route: "/settings",
    created_at: serverTimestamp(),
  };

  await Promise.all([
    setDoc(doc(firebase_db, EVENTS_COLLECTION, event_id), fcm_event).catch(() => {}),
    setDoc(doc(firebase_db, FCM_OUTBOX_COLLECTION, event_id), {
      ...fcm_event,
      status: "queued",
    }).catch(() => {}),
  ]);

  dispatch_fcm_dashboard_alert(fcm_event);
  logInfo("Synced user & FCM event to Firestore", {
    username: clean_username,
    action_label,
    role: payload.role,
  });

  return { synced: true, user_counts };
};

/**
 * List users from local SQLite bridge, merging/falling back to Firestore.
 */
export const list_users = async () => {
  let local_users = [];
  let source = "sqlite";
  try {
    const res = await user_http.get("/storage/users", { timeout: 4000 });
    local_users = res.data?.users || [];
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      throw error_data;
    }
    source = "cloud_cache";
    local_users = read_local_users_cache().map(
      ({ password_salt: _s, password_hash: _h, ...safe }) => safe
    );
  }

  if (is_firebase_configured() && firebase_db) {
    try {
      const snap = await getDocs(collection(firebase_db, USERS_COLLECTION));
      const cloud_users = [];
      snap.forEach((d) => {
        const data = d.data();
        const { password_salt: _s, password_hash: _h, ...safe } = data;
        cloud_users.push(safe);
      });
      if (local_users.length === 0 && cloud_users.length > 0) {
        return { users: cloud_users, source: "firestore" };
      }
      // Merge cloud-only users if any
      const seen = new Set(local_users.map((u) => u.username));
      const merged = [...local_users];
      cloud_users.forEach((cu) => {
        if (cu.username && !seen.has(cu.username)) {
          merged.push(cu);
        }
      });
      return { users: merged, source };
    } catch {
      // Ignore Firestore offline errors
    }
  }

  return { users: local_users, source };
};

/**
 * Create a new Admin or Gate Security user with password, saved locally & synced to Firestore/FCM.
 */
export const create_user_account = async ({
  username,
  display_name,
  role = "gate_security",
  password,
  created_by = "admin",
}) => {
  const clean_username = String(username || "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(clean_username)) {
    throw new Error("Username must be 3-40 characters (letters, numbers, ., _, -).");
  }
  if (String(password || "").length < 4) {
    throw new Error("Password must be at least 4 characters.");
  }

  const { salt, hash } = await hash_password_salted(password);
  let created_user;
  let saved_locally = false;

  try {
    const res = await user_http.post("/storage/users", {
      username: clean_username,
      display_name,
      role,
      password_salt: salt,
      password_hash: hash,
      created_by,
    });
    created_user = res.data?.user;
    saved_locally = true;
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      throw new Error(error_data.response?.data?.error_message || error_data.message);
    }
    const now_iso = new Date().toISOString();
    created_user = {
      user_id: `usr_${Date.now().toString(36)}`,
      username: clean_username,
      display_name: String(display_name || "").trim() || clean_username,
      role,
      is_active: true,
      created_by,
      created_at: now_iso,
      updated_at: now_iso,
    };
  }

  // Update browser cache
  const cache = read_local_users_cache().filter((u) => u.username !== clean_username);
  cache.push({ ...created_user, password_salt: salt, password_hash: hash });
  write_local_users_cache(cache);

  const list_res = await list_users().catch(() => ({ users: [created_user] }));
  const sync_res = await sync_user_and_fcm_event(
    "created",
    created_user,
    { password_salt: salt, password_hash: hash },
    list_res.users
  ).catch(() => ({ synced: false }));

  return {
    user: created_user,
    saved_locally,
    firebase_synced: sync_res.synced,
    user_counts: sync_res.user_counts || compute_user_counts(list_res.users),
  };
};

/**
 * Update a user's password, role, display name, or active state + sync to Firestore/FCM.
 */
export const update_user_account = async (user_id, updates = {}) => {
  let auth_material = null;
  const payload = { ...updates };

  if (updates.password && String(updates.password).trim() !== "") {
    if (String(updates.password).length < 4) {
      throw new Error("Password must be at least 4 characters.");
    }
    const { salt, hash } = await hash_password_salted(updates.password);
    payload.password_salt = salt;
    payload.password_hash = hash;
    delete payload.password;
    auth_material = { password_salt: salt, password_hash: hash };
  }

  let updated_user;
  try {
    const res = await user_http.put(`/storage/users/${encodeURIComponent(user_id)}`, payload);
    updated_user = res.data?.user;
    if (!auth_material && res.data?.auth_material) {
      auth_material = res.data.auth_material;
    }
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      throw new Error(error_data.response?.data?.error_message || error_data.message);
    }
    const cache = read_local_users_cache();
    const target = cache.find((u) => u.user_id === user_id || u.username === updates.username);
    if (!target) {
      throw new Error("Bridge offline — user update requires local bridge or cached user.");
    }
    updated_user = {
      ...target,
      ...payload,
      updated_at: new Date().toISOString(),
    };
    write_local_users_cache(cache.map((u) => (u.user_id === target.user_id ? updated_user : u)));
  }

  // Update browser cache
  const cache = read_local_users_cache();
  const next_cache = cache.map((u) =>
    u.username === updated_user.username
      ? { ...u, ...updated_user, ...(auth_material || {}) }
      : u
  );
  if (!next_cache.some((u) => u.username === updated_user.username)) {
    next_cache.push({ ...updated_user, ...(auth_material || {}) });
  }
  write_local_users_cache(next_cache);

  const list_res = await list_users().catch(() => ({ users: [updated_user] }));
  const action_label = auth_material ? "password_updated" : "updated";
  const sync_res = await sync_user_and_fcm_event(
    action_label,
    updated_user,
    auth_material,
    list_res.users
  ).catch(() => ({ synced: false }));

  return {
    user: updated_user,
    firebase_synced: sync_res.synced,
  };
};

/**
 * Delete a user locally and in Cloud Firestore, then refresh FCM user counts.
 */
export const delete_user_account = async (user_record) => {
  const user_id = user_record?.user_id;
  const username = String(user_record?.username || "").toLowerCase();

  try {
    await user_http.delete(`/storage/users/${encodeURIComponent(user_id)}`);
  } catch (error_data) {
    if (!is_bridge_unreachable_error(error_data)) {
      throw new Error(error_data.response?.data?.error_message || error_data.message);
    }
  }

  write_local_users_cache(read_local_users_cache().filter((u) => u.username !== username));

  if (is_firebase_sync_enabled() && firebase_db && username) {
    await deleteDoc(doc(firebase_db, USERS_COLLECTION, username)).catch(() => {});
    const list_res = await list_users().catch(() => ({ users: [] }));
    await sync_user_and_fcm_event(
      "deleted",
      { ...user_record, is_active: false },
      null,
      list_res.users
    ).catch(() => {});
  }
  return true;
};

/**
 * Push all local users to Cloud Firestore and broadcast FCM user count summary.
 */
export const sync_all_users_to_firebase = async () => {
  if (!is_firebase_configured() || !firebase_db) {
    throw new Error("Firebase is not configured");
  }
  const { users = [] } = await list_users();
  let synced_count = 0;
  const cache = read_local_users_cache();

  for (const user_item of users) {
    const cached = cache.find((c) => c.username === user_item.username);
    const auth_mat =
      cached?.password_salt && cached?.password_hash
        ? { password_salt: cached.password_salt, password_hash: cached.password_hash }
        : null;
    await sync_user_and_fcm_event("synced", user_item, auth_mat, users);
    synced_count += 1;
  }

  return { synced_count, user_counts: compute_user_counts(users) };
};

/**
 * Authenticate operator credentials against local SQLite bridge, Cloud Firestore
 * (for mobile/remote devices), browser cache, or default admin/admin bootstrap.
 */
export const authenticate_user = async (username_input, password_input) => {
  const clean_username = String(username_input || "").trim().toLowerCase();
  const raw_password = String(password_input || "");

  if (!clean_username || !raw_password) {
    return { ok: false, error_message: "Enter both username and password." };
  }

  // 1. Try local SQLite bridge
  try {
    const res = await user_http.post(
      "/storage/users/authenticate",
      { username: clean_username, password: raw_password },
      { timeout: 4000 }
    );
    if (res.data?.ok && res.data?.user) {
      return { ok: true, user: res.data.user, source: "sqlite" };
    }
  } catch (error_data) {
    if (error_data.response?.status === 401 && !error_data.response?.data?.not_found) {
      return {
        ok: false,
        error_message: error_data.response.data?.error_message || "Invalid username or password.",
      };
    }
    if (!is_bridge_unreachable_error(error_data) && error_data.response?.status !== 401) {
      logError("Bridge auth error", { error_message: error_data.message });
    }
  }

  // 2. Try Cloud Firestore (enables Gate Security & Admin sign-in on mobile devices)
  if (is_firebase_configured() && firebase_db) {
    try {
      const snap = await getDoc(doc(firebase_db, USERS_COLLECTION, clean_username));
      if (snap.exists()) {
        const cloud_user = snap.data();
        if (cloud_user.is_active === false) {
          return { ok: false, error_message: "This account has been disabled by an Administrator." };
        }
        const ok = await verify_password_salted(
          raw_password,
          cloud_user.password_salt,
          cloud_user.password_hash
        );
        if (!ok) {
          return { ok: false, error_message: "Invalid username or password." };
        }
        return {
          ok: true,
          user: {
            user_id: cloud_user.user_id,
            username: cloud_user.username,
            display_name: cloud_user.display_name || cloud_user.username,
            role: cloud_user.role || "gate_security",
          },
          source: "firestore",
        };
      }
    } catch (error_data) {
      logError("Firestore auth check failed", { error_message: error_data?.message });
    }
  }

  // 3. Try local browser cache
  const cached = read_local_users_cache().find((u) => u.username === clean_username);
  if (cached) {
    if (cached.is_active === false) {
      return { ok: false, error_message: "This account has been disabled by an Administrator." };
    }
    const ok = await verify_password_salted(raw_password, cached.password_salt, cached.password_hash);
    if (ok) {
      return {
        ok: true,
        user: {
          user_id: cached.user_id,
          username: cached.username,
          display_name: cached.display_name,
          role: cached.role,
        },
        source: "cache",
      };
    }
    return { ok: false, error_message: "Invalid username or password." };
  }

  // 4. Default bootstrap fallback when offline and no users cached yet
  if (clean_username === "admin" && raw_password === "admin") {
    return {
      ok: true,
      user: {
        user_id: "usr_admin_default",
        username: "admin",
        display_name: "Administrator",
        role: "admin",
      },
      source: "bootstrap",
    };
  }

  return { ok: false, error_message: "Invalid username or password." };
};
