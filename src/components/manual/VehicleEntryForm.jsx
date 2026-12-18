/**
 * VehicleEntryForm — Workflow 1: Vehicle Entry & Registration.
 * Process: capture vehicle/driver/purpose, movement type (Inward/Outward/Visit),
 * auto-generated Gate Entry No. (SGE-xxxx), optional photo, department routing,
 * and inline field validations.
 */
import { RefreshCw } from "lucide-react";
import { DEPARTMENT_OPTIONS, MOVEMENT_TYPE_OPTIONS } from "../../constants/manualWorkflows";
import { get_input_class } from "../../utils/manualValidation";
import AttachmentPicker from "./AttachmentPicker";

const FieldError = ({ message }) =>
  message ? <p className="mt-1 text-[11px] font-medium text-rose-600">{message}</p> : null;

export default function VehicleEntryForm({
  form_data,
  on_change,
  errors = {},
  on_clear_error,
  on_refresh_gate_no,
  is_id_locked = true,
  is_generating_id = false,
  pages,
  on_pages_change,
  on_attachment_error,
  scan_context = null,
  hide_attachments = false,
}) {
  const set_field = (field_key, field_value) => {
    on_change({ ...form_data, [field_key]: field_value });
    if (typeof on_clear_error === "function") {
      on_clear_error(field_key);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="ve-gate-no" className="mb-1 block text-xs font-medium text-slate-600">
            Gate Entry No. (Auto) <span className="text-rose-500">*</span>
          </label>
          <div className="flex gap-2">
            <input
              id="ve-gate-no"
              data-field-key="gate_entry_no"
              readOnly={is_id_locked}
              placeholder={is_generating_id ? "Generating..." : "SGE-0001"}
              className={get_input_class(
                Boolean(errors.gate_entry_no),
                `border-blue-300 bg-blue-50/60 font-mono font-semibold text-blue-900 uppercase ${
                  is_id_locked ? "cursor-not-allowed" : ""
                }`
              )}
              value={form_data.gate_entry_no || ""}
              onChange={(event) => set_field("gate_entry_no", event.target.value.toUpperCase())}
            />
            <button
              type="button"
              onClick={on_refresh_gate_no}
              title="Generate next SGE number"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 sm:h-10 sm:w-10"
            >
              <RefreshCw size={15} />
            </button>
          </div>
          <FieldError message={errors.gate_entry_no} />
        </div>

        <div>
          <span className="mb-1 block text-xs font-medium text-slate-600">
            Movement Type <span className="text-rose-500">*</span>
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {MOVEMENT_TYPE_OPTIONS.map((type_text) => {
              const is_selected = form_data.movement_type === type_text;
              return (
                <button
                  key={type_text}
                  type="button"
                  onClick={() => set_field("movement_type", type_text)}
                  className={`h-11 rounded-xl border px-2 text-xs font-semibold transition sm:h-10 ${
                    is_selected
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  {type_text}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label htmlFor="ve-vehicle" className="mb-1 block text-xs font-medium text-slate-600">
            Vehicle Number <span className="text-rose-500">*</span>
          </label>
          <input
            id="ve-vehicle"
            data-field-key="vehicle_number"
            className={get_input_class(Boolean(errors.vehicle_number), "uppercase")}
            placeholder="e.g. TN 38 AB 1234"
            value={form_data.vehicle_number || ""}
            onChange={(event) => set_field("vehicle_number", event.target.value.toUpperCase())}
          />
          <FieldError message={errors.vehicle_number} />
        </div>

        <div>
          <label htmlFor="ve-driver" className="mb-1 block text-xs font-medium text-slate-600">
            Driver Name <span className="text-rose-500">*</span>
          </label>
          <input
            id="ve-driver"
            data-field-key="driver_name"
            className={get_input_class(Boolean(errors.driver_name))}
            placeholder="Driver full name"
            value={form_data.driver_name || ""}
            onChange={(event) => set_field("driver_name", event.target.value)}
          />
          <FieldError message={errors.driver_name} />
        </div>

        <div>
          <label htmlFor="ve-phone" className="mb-1 block text-xs font-medium text-slate-600">
            Driver Phone <span className="font-normal text-slate-400">(10 digits, optional)</span>
          </label>
          <input
            id="ve-phone"
            data-field-key="driver_phone"
            type="tel"
            inputMode="numeric"
            className={get_input_class(Boolean(errors.driver_phone))}
            placeholder="e.g. 9876543210"
            value={form_data.driver_phone || ""}
            onChange={(event) => set_field("driver_phone", event.target.value)}
          />
          <FieldError message={errors.driver_phone} />
        </div>

        <div>
          <label htmlFor="ve-dept" className="mb-1 block text-xs font-medium text-slate-600">
            Route to Department
          </label>
          <select
            id="ve-dept"
            className={get_input_class(false)}
            value={form_data.department_name || "Stores / Inward"}
            onChange={(event) => set_field("department_name", event.target.value)}
          >
            {DEPARTMENT_OPTIONS.map((dept_name) => (
              <option key={dept_name} value={dept_name}>
                {dept_name}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="ve-purpose" className="mb-1 block text-xs font-medium text-slate-600">
            Purpose <span className="text-rose-500">*</span>
          </label>
          <input
            id="ve-purpose"
            data-field-key="purpose"
            className={get_input_class(Boolean(errors.purpose))}
            placeholder="e.g. Raw material delivery, egg unloading, vendor visit"
            value={form_data.purpose || ""}
            onChange={(event) => set_field("purpose", event.target.value)}
          />
          <FieldError message={errors.purpose} />
        </div>

        <div>
          <label htmlFor="ve-entry-time" className="mb-1 block text-xs font-medium text-slate-600">
            Entry Time
          </label>
          <input
            id="ve-entry-time"
            type="datetime-local"
            className={get_input_class(false)}
            value={form_data.entry_time || ""}
            onChange={(event) => set_field("entry_time", event.target.value)}
          />
        </div>

        <div>
          <label htmlFor="ve-status" className="mb-1 block text-xs font-medium text-slate-600">
            Entry Status
          </label>
          <select
            id="ve-status"
            className={get_input_class(false)}
            value={form_data.status || "registered"}
            onChange={(event) => set_field("status", event.target.value)}
          >
            <option value="registered">Registered</option>
            <option value="awaiting_approval">Awaiting Approval</option>
            <option value="closed">Closed (Exit Recorded)</option>
          </select>
        </div>

        {form_data.status === "closed" ? (
          <div className="sm:col-span-2">
            <label htmlFor="ve-exit-time" className="mb-1 block text-xs font-medium text-slate-600">
              Exit Time <span className="text-rose-500">*</span>
            </label>
            <input
              id="ve-exit-time"
              data-field-key="exit_time"
              type="datetime-local"
              className={get_input_class(Boolean(errors.exit_time))}
              value={form_data.exit_time || ""}
              onChange={(event) => set_field("exit_time", event.target.value)}
            />
            <FieldError message={errors.exit_time} />
          </div>
        ) : null}

        <div className="sm:col-span-2">
          <label htmlFor="ve-notes" className="mb-1 block text-xs font-medium text-slate-600">
            Notes (optional)
          </label>
          <textarea
            id="ve-notes"
            rows={2}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 sm:text-sm"
            placeholder="Verification remarks, seal number, or gate notes"
            value={form_data.notes || ""}
            onChange={(event) => set_field("notes", event.target.value)}
          />
        </div>
      </div>

      {!hide_attachments ? (
        <AttachmentPicker
          label_text="Capture / upload vehicle photo & documents (optional)"
          pages={pages}
          on_change={on_pages_change}
          on_error={on_attachment_error}
          scan_context={scan_context}
        />
      ) : null}
    </div>
  );
}
