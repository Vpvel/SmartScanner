/**
 * Operator login for the bridge API.
 * Process: verify the password against a salted scrypt hash in APP_LOGIN_FILE,
 * then track sessions in memory behind an HttpOnly cookie.
 */
import crypto from "crypto";
import fs from "fs";
import { promisify } from "util";

const scrypt = promisify(crypto.scrypt);
const LOGIN_FILE = process.env.APP_LOGIN_FILE || "";
const COOKIE_NAME = "smartscanner_session";
const SESSION_MS = 12 * 60 * 60 * 1000;
const FAIL_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS = 10;

const sessions = new Map();
const failures = new Map();

// Without a login file (single-PC Windows use) the API stays open on localhost
export const is_auth_required = Boolean(LOGIN_FILE);

const read_account = () => JSON.parse(fs.readFileSync(LOGIN_FILE, "utf8"));
if (is_auth_required) read_account(); // fail at startup if missing or invalid

const is_same = (left, right) => {
  const digest = (value) => crypto.createHash("sha256").update(String(value)).digest();
  return crypto.timingSafeEqual(digest(left), digest(right));
};

const check_password = async (username, password) => {
  if (!is_auth_required) return username === "admin" && password === "admin";
  const account = read_account();
  const hash = await scrypt(password, Buffer.from(account.salt, "hex"), 32);
  const is_password_ok = is_same(hash.toString("hex"), account.hash);
  return is_same(username, account.username) && is_password_ok;
};

const get_token = (request) => {
  for (const part of String(request.headers.cookie || "").split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === COOKIE_NAME) return value || "";
  }
  return "";
};

const get_session = (request) => {
  const token = get_token(request);
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expires_at < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return session;
};

const set_cookie = (request, response, token, max_age_seconds) => {
  const secure = request.headers["x-forwarded-proto"] === "https" ? "; Secure" : "";
  response.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${max_age_seconds}${secure}`
  );
};

const to_user = (username) => ({ username, display_name: "Administrator", role: "admin" });

export const handle_login = async (request, response) => {
  try {
    const now = Date.now();
    for (const [key, item] of failures) if (item.until < now) failures.delete(key);
    for (const [key, item] of sessions) if (item.expires_at < now) sessions.delete(key);

    const client_ip = String(request.headers["x-real-ip"] || request.socket.remoteAddress);
    const failure = failures.get(client_ip) || { count: 0, until: now + FAIL_WINDOW_MS };
    if (failure.count >= MAX_FAILS) {
      response.status(429).json({ error_message: "Too many attempts. Try again in 15 minutes." });
      return;
    }
    // Count before the slow hash so parallel guesses cannot slip past the limit
    failure.count += 1;
    failures.set(client_ip, failure);

    const username = String(request.body?.username || "").trim();
    const password = String(request.body?.password || "").slice(0, 200);
    if (!(await check_password(username, password))) {
      console.warn("[auth] failed sign-in from", client_ip);
      response.status(401).json({ error_message: "Invalid username or password." });
      return;
    }
    failures.delete(client_ip);
    const token = crypto.randomBytes(32).toString("hex");
    sessions.set(token, { username, expires_at: now + SESSION_MS });
    set_cookie(request, response, token, SESSION_MS / 1000);
    response.json({ user: to_user(username) });
  } catch (error_data) {
    console.error("[auth] login failed", error_data.message);
    response.status(500).json({ error_message: "Sign-in is unavailable." });
  }
};

export const handle_session = (request, response) => {
  const session = get_session(request);
  response.json({
    auth_required: is_auth_required,
    user: session ? to_user(session.username) : null,
  });
};

export const handle_logout = (request, response) => {
  sessions.delete(get_token(request));
  set_cookie(request, response, "", 0);
  response.json({ ok: true });
};

export const require_login = (request, response, next) => {
  if (!is_auth_required || get_session(request)) {
    next();
    return;
  }
  response.status(401).json({ error_message: "Please sign in." });
};
