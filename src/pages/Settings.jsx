/**
 * Settings — application, scanner bridge, and integration preferences.
 * Process: present editable configuration forms bound to environment-backed
 * defaults; persist non-sensitive UI preferences in session memory only.
 */
import { useState } from "react";
import { Save } from "lucide-react";
import PageHeader from "../components/common/PageHeader";
import Button from "../components/common/Button";
import { useAppContext } from "../context/AppContext";

export default function Settings() {
  const { show_toast, user_role } = useAppContext();

  // Non-sensitive UI/settings state (never store document payloads)
  const [settings_state, set_settings_state] = useState({
    organization_name: "SmartScanner Enterprise",
    default_dpi: 300,
    default_color_mode: "Color",
    default_paper_size: "A4",
    api_base_url: import.meta.env.VITE_API_BASE_URL || "",
    scanner_bridge_url: import.meta.env.VITE_SCANNER_BRIDGE_URL || "",
    socket_url: import.meta.env.VITE_SOCKET_URL || "",
    use_mock_api: String(import.meta.env.VITE_USE_MOCK_API || "true") === "true",
    enable_auto_ocr: true,
    enable_email_alerts: false,
    reviewer_role_label: user_role,
  });

  /**
   * Apply settings in-session and confirm to the operator.
   */
  const handle_save_settings = () => {
    show_toast("Settings saved for this session", "success");
  };

  return (
    <div>
      <PageHeader
        title_text="Settings"
        subtitle_text="Scanner defaults, API endpoints, and operator preferences"
        actions_slot={
          <Button icon={Save} onClick={handle_save_settings}>
            Save Settings
          </Button>
        }
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Organization</h2>
          <label className="mb-1 block text-xs font-medium text-slate-500">Organization name</label>
          <input
            className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.organization_name}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                organization_name: event.target.value,
              }))
            }
          />
          <label className="mb-1 block text-xs font-medium text-slate-500">Operator role</label>
          <input
            className="mb-2 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.reviewer_role_label}
            readOnly
          />
          <p className="text-xs text-slate-500">
            Role-based access controls Approve/Reject and template management actions.
          </p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Scanner Defaults</h2>
          <label className="mb-1 block text-xs font-medium text-slate-500">Default DPI</label>
          <select
            className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.default_dpi}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                default_dpi: Number(event.target.value),
              }))
            }
          >
            {[150, 200, 300, 600].map((dpi_value) => (
              <option key={dpi_value} value={dpi_value}>{dpi_value}</option>
            ))}
          </select>
          <label className="mb-1 block text-xs font-medium text-slate-500">Default color mode</label>
          <select
            className="mb-4 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.default_color_mode}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                default_color_mode: event.target.value,
              }))
            }
          >
            {["Color", "Grayscale", "Black & White"].map((mode_text) => (
              <option key={mode_text} value={mode_text}>{mode_text}</option>
            ))}
          </select>
          <label className="mb-1 block text-xs font-medium text-slate-500">Default paper size</label>
          <select
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.default_paper_size}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                default_paper_size: event.target.value,
              }))
            }
          >
            {["A4", "A5", "Letter", "Custom"].map((size_text) => (
              <option key={size_text} value={size_text}>{size_text}</option>
            ))}
          </select>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">API & Bridge Integration</h2>
          <label className="mb-1 block text-xs font-medium text-slate-500">API base URL</label>
          <input
            className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.api_base_url}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                api_base_url: event.target.value,
              }))
            }
          />
          <label className="mb-1 block text-xs font-medium text-slate-500">Scanner bridge URL</label>
          <input
            className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.scanner_bridge_url}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                scanner_bridge_url: event.target.value,
              }))
            }
          />
          <label className="mb-1 block text-xs font-medium text-slate-500">Socket.IO URL</label>
          <input
            className="mb-3 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            value={settings_state.socket_url}
            onChange={(event) =>
              set_settings_state((previous_state) => ({
                ...previous_state,
                socket_url: event.target.value,
              }))
            }
          />
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={settings_state.use_mock_api}
              onChange={(event) =>
                set_settings_state((previous_state) => ({
                  ...previous_state,
                  use_mock_api: event.target.checked,
                }))
              }
            />
            Use mock adapters when backend services are unavailable
          </label>
          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            The Canon CanoScan LiDE 300 requires a local Windows TWAIN/WIA bridge. Browsers cannot access the USB scanner directly.
          </p>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-800">Workflow Preferences</h2>
          <label className="mb-3 flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={settings_state.enable_auto_ocr}
              onChange={(event) =>
                set_settings_state((previous_state) => ({
                  ...previous_state,
                  enable_auto_ocr: event.target.checked,
                }))
              }
            />
            Automatically queue OCR after save
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={settings_state.enable_email_alerts}
              onChange={(event) =>
                set_settings_state((previous_state) => ({
                  ...previous_state,
                  enable_email_alerts: event.target.checked,
                }))
              }
            />
            Email alerts for failed OCR jobs
          </label>
          <div className="mt-5 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-500">
            Sensitive document content is never written to browser local storage. Session toasts and UI preferences only.
          </div>
        </section>
      </div>
    </div>
  );
}
