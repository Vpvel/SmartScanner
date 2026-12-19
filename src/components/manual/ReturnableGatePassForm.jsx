/**
 * ReturnableGatePassForm — Workflow 3: Returnable Gate Pass.
 * Process: aligned headers, inline validations, positive quantity & returned-qty
 * checks, digital department approval, outward movement, and return tracking.
 */
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import Button from "../common/Button";
import {
  DEPARTMENT_OPTIONS,
  UNIT_OPTIONS,
  get_today_iso_date,
} from "../../constants/manualWorkflows";
import { get_input_class } from "../../utils/manualValidation";
import { create_opaque_id } from "../../utils/common";
import AttachmentPicker from "./AttachmentPicker";

const create_rgp_row = () => ({
  row_id: create_opaque_id("rgp"),
  material_name: "",
  quantity: "",
  unit: "Nos",
  returned_qty: "0",
});

const FieldError = ({ message }) =>
  message ? <p className="mt-1 text-[11px] font-medium text-rose-600">{message}</p> : null;

export default function ReturnableGatePassForm({
  form_data,
  on_change,
  errors = {},
  on_clear_error,
  is_id_locked = true,
  is_generating_id = false,
  is_generating_sge = false,
  on_generate_gate_entry_no,
  on_change_pass_type,
  is_editing = false,
  vehicle_entries = [],
  on_select_gate_entry,
  pages,
  on_pages_change,
  on_attachment_error,
  scan_context = null,
  hide_attachments = false,
  hide_pass_type_toggle = false,
}) {
  const is_non_returnable = form_data.pass_type === "non_returnable";
  const items = Array.isArray(form_data.materials) && form_data.materials.length > 0
    ? form_data.materials
    : [create_rgp_row()];

  const set_field = (field_key, field_value) => {
    on_change({ ...form_data, [field_key]: field_value });
    if (typeof on_clear_error === "function") {
      on_clear_error(field_key);
    }
  };

  const update_item = (index_number, field_key, field_value) => {
    const next_items = items.map((row_item, idx) =>
      idx === index_number ? { ...row_item, [field_key]: field_value } : row_item
    );
    on_change({ ...form_data, materials: next_items });
    if (typeof on_clear_error === "function") {
      on_clear_error(`materials.${index_number}.${field_key}`);
    }
  };

  const add_item = () => {
    on_change({ ...form_data, materials: [...items, create_rgp_row()] });
  };

  const remove_item = (index_number) => {
    if (items.length <= 1) {
      on_change({ ...form_data, materials: [create_rgp_row()] });
    } else {
      on_change({ ...form_data, materials: items.filter((_, idx) => idx !== index_number) });
    }
    if (typeof on_clear_error === "function") {
      on_clear_error("materials.");
    }
  };

  return (
    <div className="space-y-5">
      {/* Gate Pass Type Selector: Returnable (RGP) vs Non-Returnable (NRGP) */}
      {!hide_pass_type_toggle ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
            Gate Pass Type <span className="text-rose-500">*</span>
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              disabled={is_editing}
              onClick={() =>
                typeof on_change_pass_type === "function"
                  ? on_change_pass_type("returnable")
                  : set_field("pass_type", "returnable")
              }
              className={`flex flex-col rounded-xl border px-3.5 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-75 ${
                !is_non_returnable
                  ? "border-orange-500 bg-orange-50 ring-2 ring-orange-200"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <span className="text-xs font-semibold text-slate-900">
                Returnable Gate Pass (RGP)
              </span>
              <span className="mt-0.5 text-[11px] text-slate-500">
                Tracks return date, returned qty & overdue alerts
              </span>
            </button>
            <button
              type="button"
              disabled={is_editing}
              onClick={() =>
                typeof on_change_pass_type === "function"
                  ? on_change_pass_type("non_returnable")
                  : set_field("pass_type", "non_returnable")
              }
              className={`flex flex-col rounded-xl border px-3.5 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-75 ${
                is_non_returnable
                  ? "border-rose-500 bg-rose-50 ring-2 ring-rose-200"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <span className="text-xs font-semibold text-slate-900">
                Non-Returnable Gate Pass (NRGP)
              </span>
              <span className="mt-0.5 text-[11px] text-slate-500">
                Saves to Material Outwards - Non-Returnable folder
              </span>
            </button>
          </div>
        </div>
      ) : null}

      {/* Section 1: OUT Register / Non-Returnable Register Header */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-600">
          {is_non_returnable
            ? "1. Non-Returnable Goods Register Details"
            : "1. Returnable Gate Pass Register (OUT Side) & SAP Details"}
        </p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="rgp-pass-no" className="mb-1 block text-xs font-medium text-slate-600">
              {is_non_returnable ? "Ref No. (NRGP)" : "Returnable No. (RGP)"}
            </label>
            <input
              id="rgp-pass-no"
              readOnly={is_id_locked}
              placeholder={
                is_generating_id ? "Generating..." : is_non_returnable ? "NRGP-0001" : "RGP-0001"
              }
              className={get_input_class(
                false,
                `${
                  is_non_returnable
                    ? "border-rose-300 bg-rose-50/60 text-rose-900"
                    : "border-orange-300 bg-orange-50/60 text-orange-900"
                } font-mono font-semibold uppercase ${
                  is_id_locked ? "cursor-not-allowed" : ""
                }`
              )}
              value={form_data.pass_number || ""}
              onChange={(event) => set_field("pass_number", event.target.value.toUpperCase())}
            />
          </div>

          <div>
            <label htmlFor="rgp-gp-no" className="mb-1 block text-xs font-medium text-slate-600">
              {is_non_returnable ? "G.P. No. (Register)" : "Gate Pass No. (Register)"}
            </label>
            <input
              id="rgp-gp-no"
              className={get_input_class(false, "font-mono uppercase")}
              placeholder={is_non_returnable ? "e.g. 41960" : "e.g. 8258"}
              value={form_data.gate_pass_no || ""}
              onChange={(event) => set_field("gate_pass_no", event.target.value.toUpperCase())}
            />
          </div>

          <div>
            <label htmlFor="rgp-gate-entry" className="mb-1 block text-xs font-medium text-slate-600">
              Gate Entry No. (SGE){" "}
              <span className="font-normal text-slate-400">
                {vehicle_entries.length > 0 ? "(auto or pick)" : ""}
              </span>
            </label>
            <div className="flex gap-2">
              <input
                id="rgp-gate-entry"
                list="rgp-sge-list"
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
            <datalist id="rgp-sge-list">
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
            <label htmlFor="rgp-gp-date" className="mb-1 block text-xs font-medium text-slate-600">
              Date
            </label>
            <input
              id="rgp-gp-date"
              type="date"
              className={get_input_class(false)}
              value={form_data.gp_date || get_today_iso_date()}
              onChange={(event) => set_field("gp_date", event.target.value)}
            />
          </div>

          <div>
            <label htmlFor="rgp-vehicle" className="mb-1 block text-xs font-medium text-slate-600">
              Vehicle No. <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <input
              id="rgp-vehicle"
              data-field-key="vehicle_number"
              className={get_input_class(Boolean(errors.vehicle_number), "uppercase")}
              placeholder="e.g. TN 33 B2 0142 or By Hand"
              value={form_data.vehicle_number || ""}
              onChange={(event) => set_field("vehicle_number", event.target.value.toUpperCase())}
            />
            <FieldError message={errors.vehicle_number} />
          </div>

          {is_non_returnable ? (
            <div>
              <label htmlFor="rgp-in-time" className="mb-1 block text-xs font-medium text-slate-600">
                In-Time
              </label>
              <input
                id="rgp-in-time"
                type="time"
                className={get_input_class(false)}
                value={form_data.in_time || ""}
                onChange={(event) => set_field("in_time", event.target.value)}
              />
            </div>
          ) : (
            <div>
              <label htmlFor="rgp-taken-by" className="mb-1 block text-xs font-medium text-slate-600">
                Taken By (Carrier / Person)
              </label>
              <input
                id="rgp-taken-by"
                className={get_input_class(false)}
                placeholder="Person taking / carrying material"
                value={form_data.taken_by || ""}
                onChange={(event) => set_field("taken_by", event.target.value)}
              />
            </div>
          )}

          <div>
            <label htmlFor="rgp-from" className="mb-1 block text-xs font-medium text-slate-600">
              From Location / Unit
            </label>
            <input
              id="rgp-from"
              className={get_input_class(false)}
              placeholder="e.g. SKM Unit / Plant"
              value={form_data.from_location || ""}
              onChange={(event) => set_field("from_location", event.target.value)}
            />
          </div>

          <div>
            <label htmlFor="rgp-issued-to" className="mb-1 block text-xs font-medium text-slate-600">
              Materials Sent To (Party / To) <span className="text-rose-500">*</span>
            </label>
            <input
              id="rgp-issued-to"
              data-field-key="issued_to"
              className={get_input_class(Boolean(errors.issued_to))}
              placeholder={
                is_non_returnable
                  ? "e.g. ITC / Pilon / Customer"
                  : "e.g. Cosmic Computer / KVS Sanji"
              }
              value={form_data.issued_to || ""}
              onChange={(event) => set_field("issued_to", event.target.value)}
            />
            <FieldError message={errors.issued_to} />
          </div>

          <div>
            <label htmlFor="rgp-dept" className="mb-1 block text-xs font-medium text-slate-600">
              Department <span className="text-rose-500">*</span>
            </label>
            <select
              id="rgp-dept"
              className={get_input_class(false)}
              value={form_data.department_name || "Stores / Dispatch"}
              onChange={(event) => set_field("department_name", event.target.value)}
            >
              {DEPARTMENT_OPTIONS.map((dept_name) => (
                <option key={dept_name} value={dept_name}>
                  {dept_name}
                </option>
              ))}
            </select>
          </div>

          <div className={!is_non_returnable ? "sm:col-span-2" : "sm:col-span-2 lg:col-span-3"}>
            <label htmlFor="rgp-purpose" className="mb-1 block text-xs font-medium text-slate-600">
              Purpose <span className="text-rose-500">*</span>
            </label>
            <input
              id="rgp-purpose"
              data-field-key="purpose"
              className={get_input_class(Boolean(errors.purpose))}
              placeholder={
                is_non_returnable
                  ? "e.g. Egg Liquid dispatch, non-returnable transfer"
                  : "e.g. Calibration, Service, Repair"
              }
              value={form_data.purpose || ""}
              onChange={(event) => set_field("purpose", event.target.value)}
            />
            <FieldError message={errors.purpose} />
          </div>

          {!is_non_returnable ? (
            <div>
              <label htmlFor="rgp-return-date" className="mb-1 block text-xs font-medium text-slate-600">
                Expected Return Date <span className="text-rose-500">*</span>
              </label>
              <input
                id="rgp-return-date"
                data-field-key="expected_return_date"
                type="date"
                className={get_input_class(Boolean(errors.expected_return_date), "border-orange-300")}
                value={form_data.expected_return_date || ""}
                onChange={(event) => set_field("expected_return_date", event.target.value)}
              />
              <FieldError message={errors.expected_return_date} />
            </div>
          ) : null}
        </div>
      </div>

      {/* Material rows */}
      <div
        className={`overflow-hidden rounded-xl border bg-white ${
          is_non_returnable ? "border-rose-200" : "border-orange-200"
        }`}
      >
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 ${
            is_non_returnable
              ? "border-rose-100 bg-rose-50/70"
              : "border-orange-100 bg-orange-50/70"
          }`}
        >
          <p
            className={`text-xs font-semibold uppercase tracking-wide ${
              is_non_returnable ? "text-rose-900" : "text-orange-900"
            }`}
          >
            {is_non_returnable
              ? "Non-Returnable Outward Materials"
              : "Returnable Materials & Returned Qty"}{" "}
            <span className="text-rose-500">*</span>
          </p>
          <Button size="sm" variant="secondary" icon={Plus} onClick={add_item}>
            Add Material
          </Button>
        </div>

        <div className="p-4">
          <div
            className={`mb-2 hidden items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 md:grid ${
              is_non_returnable
                ? "md:grid-cols-[24px_minmax(0,2.8fr)_minmax(72px,0.9fr)_minmax(86px,0.95fr)_34px]"
                : "md:grid-cols-[24px_minmax(0,2.4fr)_minmax(72px,0.85fr)_minmax(86px,0.9fr)_minmax(72px,0.8fr)_34px]"
            }`}
          >
            <span className="text-center">#</span>
            <span>Material / Tool / Asset <span className="text-rose-500">*</span></span>
            <span>Out Qty <span className="text-rose-500">*</span></span>
            <span>Unit</span>
            {!is_non_returnable ? <span>Returned</span> : null}
            <span className="sr-only">Delete</span>
          </div>

          <div className="space-y-3">
            {items.map((item_row, index_number) => {
              const name_err = errors[`materials.${index_number}.material_name`];
              const qty_err = errors[`materials.${index_number}.quantity`];
              const ret_err = errors[`materials.${index_number}.returned_qty`];
              const stable_key = item_row.row_id || `rgp_row_${index_number}`;

              return (
                <div
                  key={stable_key}
                  className={`grid grid-cols-2 items-start gap-2 rounded-xl border border-slate-100 bg-slate-50/60 p-3 md:grid md:rounded-none md:border-0 md:bg-transparent md:p-0 ${
                    is_non_returnable
                      ? "md:grid-cols-[24px_minmax(0,2.8fr)_minmax(72px,0.9fr)_minmax(86px,0.95fr)_34px]"
                      : "md:grid-cols-[24px_minmax(0,2.4fr)_minmax(72px,0.85fr)_minmax(86px,0.9fr)_minmax(72px,0.8fr)_34px]"
                  }`}
                >
                  <div className="col-span-2 flex items-center justify-between md:col-span-1 md:h-10 md:justify-center">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-orange-100 text-xs font-semibold text-orange-800">
                      {index_number + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => remove_item(index_number)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 md:hidden"
                    >
                      <Trash2 size={13} /> Remove
                    </button>
                  </div>

                  <div className="col-span-2 min-w-0 md:col-span-1">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">
                      Material / Tool / Asset <span className="text-rose-500">*</span>
                    </label>
                    <input
                      data-field-key={`materials.${index_number}.material_name`}
                      className={get_input_class(Boolean(name_err))}
                      placeholder="Material / tool / asset"
                      value={item_row.material_name || ""}
                      onChange={(event) => update_item(index_number, "material_name", event.target.value)}
                    />
                    <FieldError message={name_err} />
                  </div>

                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">
                      Out Qty <span className="text-rose-500">*</span>
                    </label>
                    <input
                      data-field-key={`materials.${index_number}.quantity`}
                      type="number"
                      inputMode="decimal"
                      min="0.01"
                      step="any"
                      className={get_input_class(Boolean(qty_err), "text-right tabular-nums")}
                      placeholder="0"
                      value={item_row.quantity ?? ""}
                      onChange={(event) => update_item(index_number, "quantity", event.target.value)}
                    />
                    <FieldError message={qty_err} />
                  </div>

                  <div className="min-w-0">
                    <label className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">
                      Unit
                    </label>
                    <select
                      className={get_input_class(false)}
                      value={item_row.unit || "Nos"}
                      onChange={(event) => update_item(index_number, "unit", event.target.value)}
                    >
                      {UNIT_OPTIONS.map((unit_text) => (
                        <option key={unit_text} value={unit_text}>
                          {unit_text}
                        </option>
                      ))}
                    </select>
                  </div>

                  {!is_non_returnable ? (
                    <div className="col-span-2 min-w-0 md:col-span-1">
                      <label className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden">
                        Returned
                      </label>
                      <input
                        data-field-key={`materials.${index_number}.returned_qty`}
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        className={get_input_class(Boolean(ret_err), "text-right tabular-nums")}
                        placeholder="0"
                        value={item_row.returned_qty ?? "0"}
                        onChange={(event) => update_item(index_number, "returned_qty", event.target.value)}
                      />
                      <FieldError message={ret_err} />
                    </div>
                  ) : null}

                  <div className="hidden md:flex md:h-10 md:items-center md:justify-center">
                    <button
                      type="button"
                      onClick={() => remove_item(index_number)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Remove row"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Outward Time, Signatures, Approval & Remarks */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-600">
          {is_non_returnable
            ? "3. Out-Time, Driver & Security Signatures & Remarks"
            : "3. Out-Time, Approval & Carrier / Security Signatures"}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="rgp-approval" className="mb-1 block text-xs font-medium text-slate-600">
              Department Approval (Digital)
            </label>
            <select
              id="rgp-approval"
              className={get_input_class(false)}
              value={form_data.approval_status || "awaiting_approval"}
              onChange={(event) => {
                const next_approval = event.target.value;
                on_change({
                  ...form_data,
                  approval_status: next_approval,
                  status:
                    next_approval === "rejected"
                      ? "rejected"
                      : next_approval === "approved" && form_data.status === "awaiting_approval"
                        ? "approved"
                        : form_data.status,
                });
                if (typeof on_clear_error === "function") on_clear_error("approved_by");
              }}
            >
              <option value="awaiting_approval">Awaiting Approval</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          <div>
            <label htmlFor="rgp-approved-by" className="mb-1 block text-xs font-medium text-slate-600">
              Approved By{" "}
              {form_data.approval_status === "approved" ? <span className="text-rose-500">*</span> : null}
            </label>
            <input
              id="rgp-approved-by"
              data-field-key="approved_by"
              className={get_input_class(Boolean(errors.approved_by))}
              placeholder="Department head name"
              value={form_data.approved_by || ""}
              onChange={(event) => set_field("approved_by", event.target.value)}
            />
            <FieldError message={errors.approved_by} />
          </div>

          <div>
            <label htmlFor="rgp-outward" className="mb-1 block text-xs font-medium text-slate-600">
              {is_non_returnable ? "Out - Time" : "Outward Movement / GP Time"}{" "}
              {form_data.status === "outward_recorded" ? <span className="text-rose-500">*</span> : null}
            </label>
            <input
              id="rgp-outward"
              data-field-key="outward_time"
              type="datetime-local"
              className={get_input_class(Boolean(errors.outward_time))}
              value={form_data.outward_time || ""}
              onChange={(event) => set_field("outward_time", event.target.value)}
            />
            <FieldError message={errors.outward_time} />
          </div>

          <div>
            <label htmlFor="rgp-status" className="mb-1 block text-xs font-medium text-slate-600">
              {is_non_returnable ? "Dispatch Status" : "Return Status"}
            </label>
            <select
              id="rgp-status"
              className={get_input_class(false)}
              value={form_data.status || "awaiting_approval"}
              onChange={(event) => set_field("status", event.target.value)}
            >
              <option value="awaiting_approval">Awaiting Approval</option>
              <option value="approved">Approved (Ready for Outward)</option>
              <option value="outward_recorded">
                {is_non_returnable ? "Outward Recorded" : "Outward Recorded (Pending Return)"}
              </option>
              {!is_non_returnable ? (
                <>
                  <option value="partial">Partial Return</option>
                  <option value="returned">Returned</option>
                  <option value="overdue">Overdue</option>
                </>
              ) : null}
              <option value="closed">Closed</option>
            </select>
          </div>

          {is_non_returnable ? (
            <>
              <div>
                <label htmlFor="nrgp-driver-sign" className="mb-1 block text-xs font-medium text-slate-600">
                  Driver&apos;s Signature
                </label>
                <input
                  id="nrgp-driver-sign"
                  className={get_input_class(false)}
                  placeholder="Driver signature / name"
                  value={form_data.driver_signature || ""}
                  onChange={(event) => set_field("driver_signature", event.target.value)}
                />
              </div>
              <div>
                <label htmlFor="nrgp-sec-sign" className="mb-1 block text-xs font-medium text-slate-600">
                  Security&apos;s Signature
                </label>
                <input
                  id="nrgp-sec-sign"
                  className={get_input_class(false)}
                  placeholder="Security guard signature / initials"
                  value={form_data.security_signature || ""}
                  onChange={(event) => set_field("security_signature", event.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="nrgp-remarks" className="mb-1 block text-xs font-medium text-slate-600">
                  Remarks
                </label>
                <input
                  id="nrgp-remarks"
                  className={get_input_class(false)}
                  placeholder="Non-returnable goods register remarks"
                  value={form_data.remarks || ""}
                  onChange={(event) => set_field("remarks", event.target.value)}
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label htmlFor="rgp-out-carrier-sign" className="mb-1 block text-xs font-medium text-slate-600">
                  Carrier&apos;s Signature (OUT)
                </label>
                <input
                  id="rgp-out-carrier-sign"
                  className={get_input_class(false)}
                  placeholder="Carrier signature / name"
                  value={form_data.out_carrier_signature || ""}
                  onChange={(event) => set_field("out_carrier_signature", event.target.value)}
                />
              </div>
              <div>
                <label htmlFor="rgp-out-sec-sign" className="mb-1 block text-xs font-medium text-slate-600">
                  Security Signature (OUT)
                </label>
                <input
                  id="rgp-out-sec-sign"
                  className={get_input_class(false)}
                  placeholder="Security guard signature / initials"
                  value={form_data.out_security_signature || ""}
                  onChange={(event) => set_field("out_security_signature", event.target.value)}
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* IN Side Register Section for Returnable Gate Pass (when material returns) */}
      {!is_non_returnable ? (
        <div className="rounded-xl border border-orange-200 bg-orange-50/30 p-4">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-orange-900">
            4. Returnable Pass Register (IN Side — Materials Received Back)
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="rgp-ret-date" className="mb-1 block text-xs font-medium text-slate-600">
                IN Date
              </label>
              <input
                id="rgp-ret-date"
                type="date"
                className={get_input_class(false)}
                value={form_data.return_date || ""}
                onChange={(event) => set_field("return_date", event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="rgp-ret-time" className="mb-1 block text-xs font-medium text-slate-600">
                IN Time
              </label>
              <input
                id="rgp-ret-time"
                type="time"
                className={get_input_class(false)}
                value={form_data.return_in_time || ""}
                onChange={(event) => set_field("return_in_time", event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="rgp-ret-veh" className="mb-1 block text-xs font-medium text-slate-600">
                IN Vehicle No.
              </label>
              <input
                id="rgp-ret-veh"
                className={get_input_class(false, "uppercase")}
                placeholder="e.g. TN 38 AB 1234"
                value={form_data.return_vehicle_number || ""}
                onChange={(event) =>
                  set_field("return_vehicle_number", event.target.value.toUpperCase())
                }
              />
            </div>
            <div>
              <label htmlFor="rgp-ret-gp" className="mb-1 block text-xs font-medium text-slate-600">
                Return Gate Pass No. (IN)
              </label>
              <input
                id="rgp-ret-gp"
                className={get_input_class(false, "font-mono uppercase")}
                placeholder="e.g. 7831"
                value={form_data.return_gate_pass_no || ""}
                onChange={(event) =>
                  set_field("return_gate_pass_no", event.target.value.toUpperCase())
                }
              />
            </div>
            <div>
              <label htmlFor="rgp-in-carrier" className="mb-1 block text-xs font-medium text-slate-600">
                Carrier&apos;s Signature (IN)
              </label>
              <input
                id="rgp-in-carrier"
                className={get_input_class(false)}
                placeholder="IN carrier signature / name"
                value={form_data.in_carrier_signature || ""}
                onChange={(event) => set_field("in_carrier_signature", event.target.value)}
              />
            </div>
            <div>
              <label htmlFor="rgp-in-sec" className="mb-1 block text-xs font-medium text-slate-600">
                Security Signature (IN)
              </label>
              <input
                id="rgp-in-sec"
                className={get_input_class(false)}
                placeholder="IN security signature / initials"
                value={form_data.in_security_signature || ""}
                onChange={(event) => set_field("in_security_signature", event.target.value)}
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="rgp-mat-rec" className="mb-1 block text-xs font-medium text-slate-600">
                Materials Received Details
              </label>
              <input
                id="rgp-mat-rec"
                className={get_input_class(false)}
                placeholder="e.g. Flow Mech Seal 1.25mm received back"
                value={form_data.materials_received_notes || ""}
                onChange={(event) => set_field("materials_received_notes", event.target.value)}
              />
            </div>
          </div>
        </div>
      ) : null}

      <div>
        <label htmlFor="rgp-notes" className="mb-1 block text-xs font-medium text-slate-600">
          {is_non_returnable ? "Outward / Dispatch Notes" : "Return Tracking Notes"}
        </label>
        <textarea
          id="rgp-notes"
          rows={2}
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 sm:text-sm"
          placeholder={
            is_non_returnable
              ? "Dispatch remarks, liquid / transfer notes"
              : "Condition of returned material, follow-up remarks"
          }
          value={form_data.notes || ""}
          onChange={(event) => set_field("notes", event.target.value)}
        />
      </div>

      {!hide_attachments ? (
        <AttachmentPicker
          label_text="Upload Register / Gate Pass Image (saves locally & Base64 to FCM)"
          pages={pages}
          on_change={on_pages_change}
          on_error={on_attachment_error}
          scan_context={scan_context}
        />
      ) : null}
    </div>
  );
}
