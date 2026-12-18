/**
 * Login — local operator sign-in screen for SmartScanner.
 * Process: accept username and password, authenticate via AppContext,
 * display clear inline feedback on invalid credentials, and redirect to
 * the originally requested workspace route on success.
 */
import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, HardDrive, Lock, UserRound } from "lucide-react";
import Button from "../components/common/Button";
import { useAppContext } from "../context/AppContext";
import { LOCAL_STORAGE_ROOT } from "../constants/documentCategories";
import skm_logo from "../assets/skm-logo.png";

export default function Login() {
  const { is_authenticated, login, show_toast } = useAppContext();
  const navigate_to = useNavigate();
  const location_data = useLocation();

  const [username, set_username] = useState("");
  const [password, set_password] = useState("");
  const [show_password, set_show_password] = useState(false);
  const [error_message, set_error_message] = useState("");
  const [is_submitting, set_is_submitting] = useState(false);

  const redirect_target = location_data.state?.from?.pathname || "/";

  if (is_authenticated) {
    return <Navigate to={redirect_target} replace />;
  }

  const handle_submit = async (event) => {
    event.preventDefault();
    set_error_message("");

    const trimmed_user = username.trim();
    if (!trimmed_user || !password) {
      set_error_message("Enter both username and password.");
      return;
    }

    set_is_submitting(true);
    const result = await login(trimmed_user, password);
    set_is_submitting(false);

    if (!result.ok) {
      set_error_message(result.error_message || "Invalid username or password.");
      return;
    }

    const role_label =
      result.user?.role === "gate_security" ? "Gate Security" : "Administrator";
    show_toast(`Signed in as ${result.user?.display_name || trimmed_user} (${role_label})`, "success");
    navigate_to(redirect_target, { replace: true });
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--color_navy)] px-4 py-10">
      <div className="grid w-full max-w-4xl overflow-hidden rounded-3xl bg-white shadow-2xl md:grid-cols-12">
        {/* Left brand panel */}
        <div className="flex flex-col justify-between bg-gradient-to-br from-slate-900 via-[var(--color_navy)] to-blue-900 p-8 text-white md:col-span-5">
          <div>
            <div className="inline-flex w-full items-center justify-center rounded-2xl bg-white px-4 py-3 shadow-md">
              <img
                src={skm_logo}
                alt="SKM Egg Products Export (India) Limited"
                className="max-h-14 w-auto max-w-full object-contain"
              />
            </div>

            <div className="mt-5">
              <p className="text-xl font-semibold tracking-tight">SmartScanner</p>
              <p className="text-xs text-slate-300">SKM OCR & Gate Workflows</p>
            </div>

            <h1 className="mt-8 text-2xl font-semibold leading-snug">
              Intelligent Document Scanning & Gate Entry Management
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Scan documents, run fast OCR, manage Vehicle Entry, Material Inward, Returnable Gate Passes, and Egg Inward records with local D: drive storage.
            </p>
          </div>

          <div className="mt-10 space-y-2 rounded-2xl border border-white/10 bg-white/5 p-4 text-xs text-slate-300">
            <div className="flex items-center gap-2 text-emerald-300">
              <HardDrive size={14} />
              <span className="font-medium">Local Storage Enabled</span>
            </div>
            <p className="break-all font-mono text-[11px] text-slate-300">{LOCAL_STORAGE_ROOT}</p>
            <p className="text-[11px] text-slate-400">Canon CanoScan LiDE 300 · Bridge :3920</p>
          </div>
        </div>

        {/* Right sign-in form */}
        <div className="flex flex-col justify-center p-8 sm:p-10 md:col-span-7">
          <div className="mb-6">
            <p className="text-xs font-semibold uppercase tracking-wider text-blue-600">
              Operator Sign In
            </p>
            <h2 className="mt-1 text-2xl font-semibold text-slate-900">Welcome back</h2>
            <p className="mt-1 text-sm text-slate-500">
              Sign in with your Administrator or Gate Security credentials.
            </p>
          </div>

          <form onSubmit={handle_submit} className="space-y-4">
            <div>
              <label
                htmlFor="login-username"
                className="mb-1.5 block text-xs font-medium text-slate-600"
              >
                Username
              </label>
              <div className="relative">
                <UserRound
                  size={16}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  autoFocus
                  className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-3 text-sm text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  placeholder="Enter username"
                  value={username}
                  onChange={(event) => set_username(event.target.value)}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-xs font-medium text-slate-600"
              >
                Password
              </label>
              <div className="relative">
                <Lock
                  size={16}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  id="login-password"
                  type={show_password ? "text" : "password"}
                  autoComplete="current-password"
                  className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-10 text-sm text-slate-900 outline-none transition focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
                  placeholder="Enter password"
                  value={password}
                  onChange={(event) => set_password(event.target.value)}
                />
                <button
                  type="button"
                  onClick={() => set_show_password((value) => !value)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  aria-label={show_password ? "Hide password" : "Show password"}
                >
                  {show_password ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {error_message ? (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
                {error_message}
              </p>
            ) : null}

            <Button type="submit" class_name="w-full py-2.5" is_loading={is_submitting}>
              Sign In
            </Button>
          </form>

          <p className="mt-6 text-center text-xs text-slate-400">
            Session clears automatically when this browser tab is closed.
          </p>
        </div>
      </div>
    </div>
  );
}
