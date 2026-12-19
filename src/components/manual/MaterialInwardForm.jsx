/**
 * MaterialInwardForm — Workflow 2: Material Inward.
 * Process: grouped sections (Reference & Document, Transport, Material Details
 * line-item table with totals, Stores Verification & Exit), inline validation
 * errors, accessible labels, and responsive column alignment without clipping.
 */
import { Plus, RefreshCw, Trash2 } from "lucide-react";
import Button from "../common/Button";
import { UNIT_OPTIONS, get_today_iso_date } from "../../constants/manualWorkflows";
import { get_input_class } from "../../utils/manualValidation";
import { create_opaque_id } from "../../utils/common";
import AttachmentPicker from "./AttachmentPicker";

const create_material_row = () => ({
  row_id: create_opaque_id("mat"),
  material_name: "",
  material_description: "",
  quantity: "",
  unit: "Nos",
  packages: "",
});

const FieldError = ({ message }) =>
  message ? <p className="mt-1 text-[11px] font-medium text-rose-600">{message}</p> : null;

export default function MaterialInwardForm({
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
  hide_attachments = false,
}) {
  const items = Array.isArray(form_data.materials) && form_data.materials.length > 0
    ? form_data.materials
    : [create_material_row()];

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
    on_change({ ...form_data, materials: [...items, create_material_row()] });
  };

  const remove_item = (index_number) => {
    if (items.length <= 1) {
      on_change({ ...form_data, materials: [create_material_row()] });
    } else {
      on_change({
        ...form_data,
        materials: items.filter((_, idx) => idx !== index_number),
      });
    }
    if (typeof on_clear_error === "function") {
      on_clear_error("materials.");
    }
  };

  // Compute live line-item totals for quick operator double-check
  const totals = items.reduce(
    (acc, row_item) => {
      const qty_num = Number(row_item.quantity);
      const pkg_num = Number(row_item.packages);
      if (String(row_item.material_name || "").trim()) {
        acc.filled_rows += 1;
      }
      if (Number.isFinite(qty_num) && qty_num > 0) {
        acc.total_qty += qty_num;
      }
      if (Number.isFinite(pkg_num) && pkg_num > 0) {
        acc.total_packages += pkg_num;
      }
      return acc;
    },
    { filled_rows: 0, total_qty: 0, total_packages: 0 }
  );

  const is_verified_or_closed =
    form_data.status === "verified" || form_data.status === "closed";
  const is_closed = form_data.status === "closed";

  return (
    <div className="space-y-5">
      {/* Section 1: Reference & Document Details (Material Inward Register) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-600">
          1. Material Inward Register &amp; DC / Invoice Details
        </p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="mi-sl-no" className="mb-1 block text-xs font-medium text-slate-600">
              Sl. No. (Register)
            </label>
            <input
              id="mi-sl-no"
              className={get_input_class(false, "font-mono")}
              placeholder="e.g. 1141"
              value={form_data.sl_no || ""}
              onChange={(event) => set_field("sl_no", event.target.value)}
            />
          </div>

          <div>
            <label
              htmlFor="mi-inward-no"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Inward Reference No. <span className="text-rose-500">*</span>
            </label>
            <input
              id="mi-inward-no"
              data-field-key="inward_no"
              readOnly={is_id_locked}
              placeholder={is_generating_id ? "Generating..." : "MIN-0001"}
              className={get_input_class(
                Boolean(errors.inward_no),
                `border-emerald-300 bg-emerald-50/60 font-mono font-semibold text-emerald-900 ${
                  is_id_locked ? "cursor-not-allowed" : ""
                }`
              )}
              value={form_data.inward_no || ""}
              onChange={(event) => set_field("inward_no", event.target.value.toUpperCase())}
            />
            <FieldError message={errors.inward_no} />
          </div>

          <div>
            <label
              htmlFor="mi-gate-entry"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Gate Entry No.{" "}
              <span className="font-normal text-slate-400">
                {vehicle_entries.length > 0 ? "(auto or pick SGE)" : "(SGE-xxxx)"}
              </span>
            </label>
            <div className="flex gap-2">
              <input
                id="mi-gate-entry"
                list="mi-sge-list"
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
            <datalist id="mi-sge-list">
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
            <label htmlFor="mi-reg-date" className="mb-1 block text-xs font-medium text-slate-600">
              Register Date
            </label>
            <input
              id="mi-reg-date"
              type="date"
              className={get_input_class(false)}
              value={form_data.register_date || get_today_iso_date()}
              onChange={(event) => set_field("register_date", event.target.value)}
            />
          </div>

          <div>
            <label htmlFor="mi-in-time" className="mb-1 block text-xs font-medium text-slate-600">
              In-Time
            </label>
            <input
              id="mi-in-time"
              type="time"
              className={get_input_class(false)}
              value={form_data.in_time || ""}
              onChange={(event) => set_field("in_time", event.target.value)}
            />
          </div>

          <div>
            <label htmlFor="mi-purchase-no" className="mb-1 block text-xs font-medium text-slate-600">
              Purchase No. (PO)
            </label>
            <input
              id="mi-purchase-no"
              className={get_input_class(false, "font-mono uppercase")}
              placeholder="e.g. PO-2026-041"
              value={form_data.purchase_no || ""}
              onChange={(event) => set_field("purchase_no", event.target.value.toUpperCase())}
            />
          </div>

          <div>
            <label
              htmlFor="mi-dc-number"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              DC / Invoice Number <span className="text-rose-500">*</span>
            </label>
            <input
              id="mi-dc-number"
              data-field-key="dc_invoice_number"
              className={get_input_class(Boolean(errors.dc_invoice_number))}
              placeholder="e.g. 774 / INV-2026-105"
              value={form_data.dc_invoice_number || ""}
              onChange={(event) => set_field("dc_invoice_number", event.target.value)}
            />
            <FieldError message={errors.dc_invoice_number} />
          </div>

          <div>
            <label
              htmlFor="mi-dc-date"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              DC / Invoice Date <span className="text-rose-500">*</span>
            </label>
            <input
              id="mi-dc-date"
              data-field-key="dc_invoice_date"
              type="date"
              max={get_today_iso_date()}
              className={get_input_class(Boolean(errors.dc_invoice_date))}
              value={form_data.dc_invoice_date || ""}
              onChange={(event) => set_field("dc_invoice_date", event.target.value)}
            />
            <FieldError message={errors.dc_invoice_date} />
          </div>

          <div>
            <label
              htmlFor="mi-status"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Approved / Verification Status
            </label>
            <select
              id="mi-status"
              data-field-key="status"
              className={get_input_class(Boolean(errors.status))}
              value={form_data.status || "pending_verification"}
              onChange={(event) => set_field("status", event.target.value)}
            >
              <option value="pending_verification">Pending Stores Verification</option>
              <option value="verified">Approved / Verified &amp; Receipt Confirmed</option>
              <option value="closed">Closed (Out-Time Recorded)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Section 2: Sender Name & Address, Vehicle & Driver */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-600">
          2. Material Sender&apos;s Name, Address &amp; Vehicle No.
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="mi-supplier"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Sender&apos;s / Supplier Name <span className="text-rose-500">*</span>
            </label>
            <input
              id="mi-supplier"
              data-field-key="supplier_name"
              className={get_input_class(Boolean(errors.supplier_name))}
              placeholder="e.g. GNG Cartons Pvt Ltd"
              value={form_data.supplier_name || ""}
              onChange={(event) => set_field("supplier_name", event.target.value)}
            />
            <FieldError message={errors.supplier_name} />
          </div>

          <div>
            <label
              htmlFor="mi-sender-address"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Sender&apos;s Address / City
            </label>
            <input
              id="mi-sender-address"
              className={get_input_class(false)}
              placeholder="e.g. Chennai / Erode"
              value={form_data.sender_address || ""}
              onChange={(event) => set_field("sender_address", event.target.value)}
            />
          </div>

          <div>
            <label
              htmlFor="mi-vehicle"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Vehicle No.
            </label>
            <input
              id="mi-vehicle"
              data-field-key="vehicle_number"
              className={get_input_class(Boolean(errors.vehicle_number), "uppercase")}
              placeholder="e.g. TN 16 K 3795"
              value={form_data.vehicle_number || ""}
              onChange={(event) =>
                set_field("vehicle_number", event.target.value.toUpperCase())
              }
            />
            <FieldError message={errors.vehicle_number} />
          </div>

          <div>
            <label
              htmlFor="mi-driver"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Driver Name
            </label>
            <input
              id="mi-driver"
              data-field-key="driver_name"
              className={get_input_class(Boolean(errors.driver_name))}
              placeholder="Enter driver full name"
              value={form_data.driver_name || ""}
              onChange={(event) => set_field("driver_name", event.target.value)}
            />
            <FieldError message={errors.driver_name} />
          </div>
        </div>
      </div>

      {/* Section 3: Material Details Line-Item Table */}
      <div className="overflow-hidden rounded-xl border border-emerald-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-100 bg-emerald-50/70 px-4 py-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-900">
              3. Material Details, Quantity & Packages <span className="text-rose-500">*</span>
            </p>
            <p className="text-[11px] text-emerald-700">
              Enter positive quantities and whole-number package counts for each item.
            </p>
          </div>
          <Button size="sm" variant="secondary" icon={Plus} onClick={add_item}>
            Add Material
          </Button>
        </div>

        <div className="p-4">
          {/* Desktop column headers for crisp vertical alignment */}
          <div className="mb-2 hidden items-center gap-2 px-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 md:grid md:grid-cols-[24px_minmax(0,2.4fr)_minmax(72px,0.85fr)_minmax(86px,0.9fr)_minmax(72px,0.8fr)_34px]">
            <span className="text-center">#</span>
            <span>
              Material / Description <span className="text-rose-500">*</span>
            </span>
            <span>
              Qty <span className="text-rose-500">*</span>
            </span>
            <span>Unit</span>
            <span>
              Packages <span className="text-rose-500">*</span>
            </span>
            <span className="sr-only">Delete</span>
          </div>

          <div className="space-y-3">
            {items.map((item_row, index_number) => {
              const name_err = errors[`materials.${index_number}.material_name`];
              const qty_err = errors[`materials.${index_number}.quantity`];
              const pkg_err = errors[`materials.${index_number}.packages`];
              const stable_key = item_row.row_id || `mat_row_${index_number}`;

              return (
                <div
                  key={stable_key}
                  className="grid grid-cols-2 items-start gap-2 rounded-xl border border-slate-100 bg-slate-50/60 p-3 md:grid-cols-[24px_minmax(0,2.4fr)_minmax(72px,0.85fr)_minmax(86px,0.9fr)_minmax(72px,0.8fr)_34px] md:rounded-none md:border-0 md:bg-transparent md:p-0"
                >
                  {/* Row index */}
                  <div className="col-span-2 flex items-center justify-between md:col-span-1 md:h-10 md:justify-center">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-100 text-xs font-semibold text-emerald-800">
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

                  {/* Material description */}
                  <div className="col-span-2 min-w-0 md:col-span-1">
                    <label
                      htmlFor={`mi-mat-name-${index_number}`}
                      className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden"
                    >
                      Material / Description <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id={`mi-mat-name-${index_number}`}
                      data-field-key={`materials.${index_number}.material_name`}
                      className={get_input_class(Boolean(name_err))}
                      placeholder="e.g. Poultry Feed Maize"
                      value={item_row.material_name || ""}
                      onChange={(event) =>
                        update_item(index_number, "material_name", event.target.value)
                      }
                    />
                    <FieldError message={name_err} />
                  </div>

                  {/* Quantity */}
                  <div className="min-w-0">
                    <label
                      htmlFor={`mi-mat-qty-${index_number}`}
                      className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden"
                    >
                      Qty <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id={`mi-mat-qty-${index_number}`}
                      data-field-key={`materials.${index_number}.quantity`}
                      type="number"
                      inputMode="decimal"
                      min="0.01"
                      step="any"
                      className={get_input_class(Boolean(qty_err), "text-right tabular-nums")}
                      placeholder="0"
                      value={item_row.quantity ?? ""}
                      onChange={(event) =>
                        update_item(index_number, "quantity", event.target.value)
                      }
                    />
                    <FieldError message={qty_err} />
                  </div>

                  {/* Unit */}
                  <div className="min-w-0">
                    <label
                      htmlFor={`mi-mat-unit-${index_number}`}
                      className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden"
                    >
                      Unit
                    </label>
                    <select
                      id={`mi-mat-unit-${index_number}`}
                      className={get_input_class(false)}
                      value={item_row.unit || "Nos"}
                      onChange={(event) =>
                        update_item(index_number, "unit", event.target.value)
                      }
                    >
                      {UNIT_OPTIONS.map((unit_text) => (
                        <option key={unit_text} value={unit_text}>
                          {unit_text}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Packages */}
                  <div className="col-span-2 min-w-0 md:col-span-1">
                    <label
                      htmlFor={`mi-mat-pkg-${index_number}`}
                      className="mb-1 block text-[11px] font-medium text-slate-500 md:hidden"
                    >
                      Packages <span className="text-rose-500">*</span>
                    </label>
                    <input
                      id={`mi-mat-pkg-${index_number}`}
                      data-field-key={`materials.${index_number}.packages`}
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      className={get_input_class(Boolean(pkg_err), "text-right tabular-nums")}
                      placeholder="0"
                      value={item_row.packages ?? ""}
                      onChange={(event) =>
                        update_item(index_number, "packages", event.target.value)
                      }
                    />
                    <FieldError message={pkg_err} />
                  </div>

                  {/* Desktop Delete */}
                  <div className="hidden md:flex md:h-10 md:items-center md:justify-center">
                    <button
                      type="button"
                      onClick={() => remove_item(index_number)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                      title="Remove material row"
                      aria-label={`Remove material row ${index_number + 1}`}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Summary footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-emerald-100 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
          <span>
            Items entered: <strong className="text-slate-900">{totals.filled_rows}</strong> /{" "}
            {items.length}
          </span>
          <div className="flex flex-wrap gap-4 tabular-nums">
            <span>
              Total Qty: <strong className="text-slate-900">{Number(totals.total_qty.toFixed(2))}</strong>
            </span>
            <span>
              Total Packages: <strong className="text-slate-900">{totals.total_packages}</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Section 4: Out-Time, Signatures, Remarks & Base64 Attachment */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-600">
          4. Out-Time, Signatures &amp; Remarks
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="mi-verified-by"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Stores Verified / Approved By{" "}
              {is_verified_or_closed ? (
                <span className="text-rose-500">*</span>
              ) : (
                <span className="font-normal text-slate-400">(required when verified)</span>
              )}
            </label>
            <input
              id="mi-verified-by"
              data-field-key="verified_by"
              className={get_input_class(Boolean(errors.verified_by))}
              placeholder="Stores officer name"
              value={form_data.verified_by || ""}
              onChange={(event) => set_field("verified_by", event.target.value)}
            />
            <FieldError message={errors.verified_by} />
          </div>

          <div>
            <label
              htmlFor="mi-exit-time"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Out - Time{" "}
              {is_closed ? (
                <span className="text-rose-500">*</span>
              ) : (
                <span className="font-normal text-slate-400">(required on close)</span>
              )}
            </label>
            <input
              id="mi-exit-time"
              data-field-key="exit_time"
              type="datetime-local"
              className={get_input_class(Boolean(errors.exit_time))}
              value={form_data.exit_time || ""}
              onChange={(event) => set_field("exit_time", event.target.value)}
            />
            <FieldError message={errors.exit_time} />
          </div>

          <div>
            <label
              htmlFor="mi-driver-sign"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Signature of Driver (Name / Phone / Sign Ref)
            </label>
            <input
              id="mi-driver-sign"
              className={get_input_class(false)}
              placeholder="e.g. Signed · 9500497810"
              value={form_data.driver_signature || ""}
              onChange={(event) => set_field("driver_signature", event.target.value)}
            />
          </div>

          <div>
            <label
              htmlFor="mi-security-sign"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Signature of Security Guard
            </label>
            <input
              id="mi-security-sign"
              className={get_input_class(false)}
              placeholder="Security guard name / initials"
              value={form_data.security_signature || ""}
              onChange={(event) => set_field("security_signature", event.target.value)}
            />
          </div>

          <div>
            <label
              htmlFor="mi-remarks"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Register Remarks / Serial No.
            </label>
            <input
              id="mi-remarks"
              className={get_input_class(false)}
              placeholder="e.g. 25000"
              value={form_data.remarks || ""}
              onChange={(event) => set_field("remarks", event.target.value)}
            />
          </div>

          <div>
            <label
              htmlFor="mi-notes"
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Verification / Receipt Notes
            </label>
            <input
              id="mi-notes"
              className={get_input_class(false)}
              placeholder="Quality check remarks, shortage/damage notes"
              value={form_data.notes || ""}
              onChange={(event) => set_field("notes", event.target.value)}
            />
          </div>
        </div>
      </div>

      {!hide_attachments ? (
        <AttachmentPicker
          label_text="Upload Register / DC / Invoice Image (saves locally & Base64 to FCM)"
          pages={pages}
          on_change={on_pages_change}
          on_error={on_attachment_error}
          scan_context={scan_context}
        />
      ) : null}
    </div>
  );
}
