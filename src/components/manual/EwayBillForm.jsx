/**
 * EwayBillForm — structured GST E-Way Bill entry form.
 * Process: capture 12-digit E-Way Bill No., supply type, consignor/consignee
 * GSTINs, invoice/DC reference, vehicle/transporter, route, HSN, and value.
 */
import { get_input_class } from "../../utils/manualValidation";
import AttachmentPicker from "./AttachmentPicker";

const FieldError = ({ message }) =>
  message ? <p className="mt-1 text-[11px] font-medium text-rose-600">{message}</p> : null;

export default function EwayBillForm({
  form_data,
  on_change,
  errors = {},
  on_clear_error,
  is_id_locked = true,
  is_generating_id = false,
  pages = [],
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
          <label htmlFor="ewb-ref" className="mb-1 block text-xs font-medium text-slate-600">
            Reference No. (Auto)
          </label>
          <input
            id="ewb-ref"
            readOnly={is_id_locked}
            placeholder={is_generating_id ? "Generating..." : "EWB-0001"}
            className={get_input_class(
              false,
              `border-cyan-300 bg-cyan-50/60 font-mono font-semibold text-cyan-900 uppercase ${
                is_id_locked ? "cursor-not-allowed" : ""
              }`
            )}
            value={form_data.reference_number || ""}
            onChange={(event) => set_field("reference_number", event.target.value.toUpperCase())}
          />
        </div>

        <div>
          <span className="mb-1 block text-xs font-medium text-slate-600">Supply Type</span>
          <div className="grid grid-cols-2 gap-2">
            {["Inward", "Outward"].map((type_text) => {
              const is_selected = (form_data.supply_type || "Inward") === type_text;
              return (
                <button
                  key={type_text}
                  type="button"
                  onClick={() => set_field("supply_type", type_text)}
                  className={`h-11 rounded-xl border px-3 text-xs font-semibold transition sm:h-10 ${
                    is_selected
                      ? "border-cyan-600 bg-cyan-600 text-white"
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
          <label htmlFor="ewb-number" className="mb-1 block text-xs font-medium text-slate-600">
            E-Way Bill No. <span className="text-rose-500">*</span>
          </label>
          <input
            id="ewb-number"
            data-field-key="ewb_number"
            className={get_input_class(Boolean(errors.ewb_number), "font-mono")}
            placeholder="e.g. 341256789012"
            value={form_data.ewb_number || ""}
            onChange={(event) => set_field("ewb_number", event.target.value)}
          />
          <FieldError message={errors.ewb_number} />
        </div>

        <div>
          <label htmlFor="ewb-doc-no" className="mb-1 block text-xs font-medium text-slate-600">
            Invoice / DC Document No.
          </label>
          <input
            id="ewb-doc-no"
            data-field-key="doc_number"
            className={get_input_class(Boolean(errors.doc_number))}
            placeholder="e.g. INV-2026-105"
            value={form_data.doc_number || ""}
            onChange={(event) => set_field("doc_number", event.target.value)}
          />
        </div>

        <div>
          <label htmlFor="ewb-date" className="mb-1 block text-xs font-medium text-slate-600">
            E-Way Bill Date
          </label>
          <input
            id="ewb-date"
            type="date"
            className={get_input_class(false)}
            value={form_data.ewb_date || ""}
            onChange={(event) => set_field("ewb_date", event.target.value)}
          />
        </div>

        <div>
          <label htmlFor="ewb-valid" className="mb-1 block text-xs font-medium text-slate-600">
            Valid Upto
          </label>
          <input
            id="ewb-valid"
            type="text"
            className={get_input_class(false)}
            placeholder="e.g. 20-12-2026 11:59 PM"
            value={form_data.valid_upto || ""}
            onChange={(event) => set_field("valid_upto", event.target.value)}
          />
        </div>

        <div>
          <label htmlFor="ewb-supplier" className="mb-1 block text-xs font-medium text-slate-600">
            Supplier / Consignor Name <span className="text-rose-500">*</span>
          </label>
          <input
            id="ewb-supplier"
            data-field-key="supplier_name"
            className={get_input_class(Boolean(errors.supplier_name))}
            placeholder="Consignor legal / trade name"
            value={form_data.supplier_name || ""}
            onChange={(event) => set_field("supplier_name", event.target.value)}
          />
          <FieldError message={errors.supplier_name} />
        </div>

        <div>
          <label htmlFor="ewb-sup-gstin" className="mb-1 block text-xs font-medium text-slate-600">
            Consignor GSTIN
          </label>
          <input
            id="ewb-sup-gstin"
            className={get_input_class(false, "font-mono uppercase")}
            placeholder="e.g. 33AABCS1234F1Z5"
            value={form_data.supplier_gstin || ""}
            onChange={(event) => set_field("supplier_gstin", event.target.value.toUpperCase())}
          />
        </div>

        <div>
          <label htmlFor="ewb-recipient" className="mb-1 block text-xs font-medium text-slate-600">
            Recipient / Consignee Name
          </label>
          <input
            id="ewb-recipient"
            className={get_input_class(false)}
            placeholder="Consignee name"
            value={form_data.recipient_name || ""}
            onChange={(event) => set_field("recipient_name", event.target.value)}
          />
        </div>

        <div>
          <label htmlFor="ewb-rec-gstin" className="mb-1 block text-xs font-medium text-slate-600">
            Consignee GSTIN
          </label>
          <input
            id="ewb-rec-gstin"
            className={get_input_class(false, "font-mono uppercase")}
            placeholder="e.g. 33AAACS5678K1Z2"
            value={form_data.recipient_gstin || ""}
            onChange={(event) => set_field("recipient_gstin", event.target.value.toUpperCase())}
          />
        </div>

        <div>
          <label htmlFor="ewb-vehicle" className="mb-1 block text-xs font-medium text-slate-600">
            Vehicle Number
          </label>
          <input
            id="ewb-vehicle"
            data-field-key="vehicle_number"
            className={get_input_class(Boolean(errors.vehicle_number), "uppercase")}
            placeholder="e.g. TN 38 AB 1234"
            value={form_data.vehicle_number || ""}
            onChange={(event) => set_field("vehicle_number", event.target.value.toUpperCase())}
          />
          <FieldError message={errors.vehicle_number} />
        </div>

        <div>
          <label htmlFor="ewb-transporter" className="mb-1 block text-xs font-medium text-slate-600">
            Transporter Name / ID
          </label>
          <input
            id="ewb-transporter"
            className={get_input_class(false)}
            placeholder="Transporter or LR number"
            value={form_data.transporter_name || ""}
            onChange={(event) => set_field("transporter_name", event.target.value)}
          />
        </div>

        <div>
          <label htmlFor="ewb-from" className="mb-1 block text-xs font-medium text-slate-600">
            From Place
          </label>
          <input
            id="ewb-from"
            className={get_input_class(false)}
            placeholder="Origin city / state"
            value={form_data.from_place || ""}
            onChange={(event) => set_field("from_place", event.target.value)}
          />
        </div>

        <div>
          <label htmlFor="ewb-to" className="mb-1 block text-xs font-medium text-slate-600">
            To Place
          </label>
          <input
            id="ewb-to"
            className={get_input_class(false)}
            placeholder="Destination city / state"
            value={form_data.to_place || ""}
            onChange={(event) => set_field("to_place", event.target.value)}
          />
        </div>

        <div>
          <label htmlFor="ewb-hsn" className="mb-1 block text-xs font-medium text-slate-600">
            HSN Code
          </label>
          <input
            id="ewb-hsn"
            className={get_input_class(false, "font-mono")}
            placeholder="e.g. 2309"
            value={form_data.hsn_code || ""}
            onChange={(event) => set_field("hsn_code", event.target.value)}
          />
        </div>

        <div>
          <label htmlFor="ewb-value" className="mb-1 block text-xs font-medium text-slate-600">
            Total Invoice Value (INR)
          </label>
          <input
            id="ewb-value"
            data-field-key="total_value"
            type="number"
            inputMode="decimal"
            min="0"
            step="any"
            className={get_input_class(Boolean(errors.total_value), "text-right tabular-nums")}
            placeholder="0.00"
            value={form_data.total_value ?? ""}
            onChange={(event) => set_field("total_value", event.target.value)}
          />
          <FieldError message={errors.total_value} />
        </div>

        <div>
          <label htmlFor="ewb-status" className="mb-1 block text-xs font-medium text-slate-600">
            Verification Status
          </label>
          <select
            id="ewb-status"
            className={get_input_class(false)}
            value={form_data.status || "verified"}
            onChange={(event) => set_field("status", event.target.value)}
          >
            <option value="pending_verification">Pending Verification</option>
            <option value="verified">Verified</option>
            <option value="approved">Approved</option>
            <option value="closed">Closed</option>
          </select>
        </div>

        <div>
          <label htmlFor="ewb-notes" className="mb-1 block text-xs font-medium text-slate-600">
            Remarks / Goods Description
          </label>
          <input
            id="ewb-notes"
            className={get_input_class(false)}
            placeholder="Goods summary or verification notes"
            value={form_data.notes || ""}
            onChange={(event) => set_field("notes", event.target.value)}
          />
        </div>
      </div>

      {!hide_attachments ? (
        <AttachmentPicker
          label_text="Capture / upload E-Way Bill copy (optional)"
          pages={pages}
          on_change={on_pages_change}
          on_error={on_attachment_error}
          scan_context={scan_context}
        />
      ) : null}
    </div>
  );
}
