/**
 * EggInwardForm — Workflow 4: Egg Inward (stored in Egg Purchasing folder).
 * Process: aligned fields, numeric quantity validation, receiving verification
 * checks, optional slip/bill upload, and exit time on close.
 */
import { RefreshCw } from "lucide-react";
import { EGG_TYPE_OPTIONS } from "../../constants/manualWorkflows";
import { get_input_class } from "../../utils/manualValidation";
import AttachmentPicker from "./AttachmentPicker";

const FieldError = ({ message }) =>
  message ? <p className="mt-1 text-[11px] font-medium text-rose-600">{message}</p> : null;

export default function EggInwardForm({
  form_data,
  on_change,
  errors = {},
  on_clear_error,
  is_id_locked = true,
  is_generating_id = false,
  is_generating_sge = false,
  on_generate_gate_entry_no,
  vehicle_entries = [],
  on_select_gate_entry,
  pages,
  on_pages_change,
  on_attachment_error,
  scan_context = null,
}) {
  const set_field = (field_key, field_value) => {
    on_change({ ...form_data, [field_key]: field_value });
    if (typeof on_clear_error === "function") {
      on_clear_error(field_key);
    }
  };

  const is_verified_or_closed =
    form_data.status === "verified" || form_data.status === "closed";

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="eg-inward-no" className="mb-1 block text-xs font-medium text-slate-600">
            Egg Inward Ref No.
          </label>
          <input
            id="eg-inward-no"
            readOnly={is_id_locked}
            placeholder={is_generating_id ? "Generating..." : "EGI-0001"}
            className={get_input_class(
              false,
              `border-purple-300 bg-purple-50/60 font-mono font-semibold text-purple-900 uppercase ${
                is_id_locked ? "cursor-not-allowed" : ""
              }`
            )}
            value={form_data.inward_no || ""}
            onChange={(event) => set_field("inward_no", event.target.value.toUpperCase())}
          />
        </div>

        <div>
          <label htmlFor="eg-gate-entry" className="mb-1 block text-xs font-medium text-slate-600">
            Gate Entry No. (Auto){" "}
            <span className="font-normal text-slate-400">
              {vehicle_entries.length > 0 ? "(auto or pick SGE)" : "(auto SGE-xxxx)"}
            </span>
          </label>
          <div className="flex gap-2">
            <input
              id="eg-gate-entry"
              list="eg-sge-list"
              data-field-key="gate_entry_no"
              className={get_input_class(Boolean(errors.gate_entry_no), "font-mono uppercase")}
              placeholder={is_generating_sge ? "Generating..." : "SGE-0001"}
              value={form_data.gate_entry_no || ""}
              onChange={(event) => {
                const next_val = event.target.value.toUpperCase();
                set_field("gate_entry_no", next_val);
                if (typeof on_select_gate_entry === "function") {
                  on_select_gate_entry(next_val);
                }
              }}
            />
            {typeof on_generate_gate_entry_no === "function" ? (
              <button
                type="button"
                disabled={is_generating_sge}
                onClick={on_generate_gate_entry_no}
                className="inline-flex h-11 shrink-0 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 sm:h-10"
                title="Auto-generate next sequential Gate Entry No. (SGE-xxxx)"
              >
                <RefreshCw size={13} className={is_generating_sge ? "animate-spin" : ""} />
                Auto
              </button>
            ) : null}
          </div>
          <datalist id="eg-sge-list">
            {vehicle_entries.map((entry_item) => (
              <option key={entry_item.document_id} value={entry_item.reference_number}>
                {entry_item.workflow_data?.vehicle_number || ""} ·{" "}
                {entry_item.workflow_data?.driver_name || ""}
              </option>
            ))}
          </datalist>
          <FieldError message={errors.gate_entry_no} />
        </div>

        <div>
          <label htmlFor="eg-supplier" className="mb-1 block text-xs font-medium text-slate-600">
            Egg Supplier <span className="text-rose-500">*</span>
          </label>
          <input
            id="eg-supplier"
            data-field-key="supplier_name"
            className={get_input_class(Boolean(errors.supplier_name))}
            placeholder="Farm / supplier name"
            value={form_data.supplier_name || ""}
            onChange={(event) => set_field("supplier_name", event.target.value)}
          />
          <FieldError message={errors.supplier_name} />
        </div>

        <div>
          <label htmlFor="eg-vehicle" className="mb-1 block text-xs font-medium text-slate-600">
            Vehicle Number <span className="text-rose-500">*</span>
          </label>
          <input
            id="eg-vehicle"
            data-field-key="vehicle_number"
            className={get_input_class(Boolean(errors.vehicle_number), "uppercase")}
            placeholder="e.g. TN 38 CD 5678"
            value={form_data.vehicle_number || ""}
            onChange={(event) => set_field("vehicle_number", event.target.value.toUpperCase())}
          />
          <FieldError message={errors.vehicle_number} />
        </div>

        <div>
          <label htmlFor="eg-driver" className="mb-1 block text-xs font-medium text-slate-600">
            Driver Name <span className="text-rose-500">*</span>
          </label>
          <input
            id="eg-driver"
            data-field-key="driver_name"
            className={get_input_class(Boolean(errors.driver_name))}
            placeholder="Driver full name"
            value={form_data.driver_name || ""}
            onChange={(event) => set_field("driver_name", event.target.value)}
          />
          <FieldError message={errors.driver_name} />
        </div>

        <div>
          <label htmlFor="eg-phone" className="mb-1 block text-xs font-medium text-slate-600">
            Driver Phone <span className="font-normal text-slate-400">(10 digits, optional)</span>
          </label>
          <input
            id="eg-phone"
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
          <label htmlFor="eg-type" className="mb-1 block text-xs font-medium text-slate-600">
            Egg Type / Grade
          </label>
          <select
            id="eg-type"
            className={get_input_class(false)}
            value={form_data.egg_type || EGG_TYPE_OPTIONS[0]}
            onChange={(event) => set_field("egg_type", event.target.value)}
          >
            {EGG_TYPE_OPTIONS.map((type_text) => (
              <option key={type_text} value={type_text}>
                {type_text}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="eg-unit" className="mb-1 block text-xs font-medium text-slate-600">
            Quantity Unit
          </label>
          <select
            id="eg-unit"
            className={get_input_class(false)}
            value={form_data.quantity_unit || "Trays"}
            onChange={(event) => set_field("quantity_unit", event.target.value)}
          >
            {["Trays", "Eggs", "Boxes", "Kg"].map((unit_text) => (
              <option key={unit_text} value={unit_text}>
                {unit_text}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="eg-expected" className="mb-1 block text-xs font-medium text-slate-600">
            Expected Quantity <span className="text-rose-500">*</span>
          </label>
          <input
            id="eg-expected"
            data-field-key="expected_quantity"
            type="number"
            inputMode="decimal"
            min="0.01"
            step="any"
            className={get_input_class(Boolean(errors.expected_quantity), "text-right tabular-nums")}
            placeholder="e.g. 500"
            value={form_data.expected_quantity ?? ""}
            onChange={(event) => set_field("expected_quantity", event.target.value)}
          />
          <FieldError message={errors.expected_quantity} />
        </div>

        <div>
          <label htmlFor="eg-inward-qty" className="mb-1 block text-xs font-medium text-slate-600">
            Actual Inward Quantity{" "}
            {is_verified_or_closed ? <span className="text-rose-500">*</span> : null}
          </label>
          <input
            id="eg-inward-qty"
            data-field-key="inward_quantity"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            className={get_input_class(Boolean(errors.inward_quantity), "text-right tabular-nums")}
            placeholder="Confirmed during receiving"
            value={form_data.inward_quantity ?? ""}
            onChange={(event) => set_field("inward_quantity", event.target.value)}
          />
          <FieldError message={errors.inward_quantity} />
        </div>

        <div>
          <label htmlFor="eg-status" className="mb-1 block text-xs font-medium text-slate-600">
            Receiving Team Status
          </label>
          <select
            id="eg-status"
            className={get_input_class(false)}
            value={form_data.status || "pending_verification"}
            onChange={(event) => set_field("status", event.target.value)}
          >
            <option value="registered">Vehicle Registered</option>
            <option value="pending_verification">Forwarded to Egg Receiving Team</option>
            <option value="verified">Receiving Confirmed</option>
            <option value="closed">Closed (Exit Recorded)</option>
          </select>
        </div>

        <div>
          <label htmlFor="eg-verified-by" className="mb-1 block text-xs font-medium text-slate-600">
            Confirmed By {is_verified_or_closed ? <span className="text-rose-500">*</span> : null}
          </label>
          <input
            id="eg-verified-by"
            data-field-key="verified_by"
            className={get_input_class(Boolean(errors.verified_by))}
            placeholder="Egg Receiving team member"
            value={form_data.verified_by || ""}
            onChange={(event) => set_field("verified_by", event.target.value)}
          />
          <FieldError message={errors.verified_by} />
        </div>

        <div>
          <label htmlFor="eg-exit-time" className="mb-1 block text-xs font-medium text-slate-600">
            Exit Time {form_data.status === "closed" ? <span className="text-rose-500">*</span> : null}
          </label>
          <input
            id="eg-exit-time"
            data-field-key="exit_time"
            type="datetime-local"
            className={get_input_class(Boolean(errors.exit_time))}
            value={form_data.exit_time || ""}
            onChange={(event) => set_field("exit_time", event.target.value)}
          />
          <FieldError message={errors.exit_time} />
        </div>

        <div>
          <label htmlFor="eg-notes" className="mb-1 block text-xs font-medium text-slate-600">
            Damaged / Breakage Notes
          </label>
          <input
            id="eg-notes"
            className={get_input_class(false)}
            placeholder="Optional count or quality remarks"
            value={form_data.notes || ""}
            onChange={(event) => set_field("notes", event.target.value)}
          />
        </div>
      </div>

      <AttachmentPicker
        label_text="Attach weight slip / egg invoice (optional)"
        pages={pages}
        on_change={on_pages_change}
        on_error={on_attachment_error}
        scan_context={scan_context}
      />
    </div>
  );
}
