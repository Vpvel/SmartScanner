/**
 * SAP Format Gate Menu titles matching the SKM SAP screen layout.
 * Process: define all 10 SAP radio options in exact screen order, map each
 * title to its SmartScanner storage category, reference prefix, form renderer,
 * and clean default field state.
 */
import { create_opaque_id } from "../utils/common";
import { get_now_datetime_local, get_today_iso_date } from "./manualWorkflows";

const get_now_time_hhmm = () => {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
};

export const SAP_FORMAT_TITLES = [
  {
    sap_key: "sap_material_inward",
    number_label: "1",
    label: "Material Inward Register",
    short_label: "Material Inward",
    subtitle: "Sl.No, In-Time, Purchase No, Sign & Remarks",
    category_key: "material_inwards",
    workflow_type: "material_inwards",
    reference_prefix: "MIN",
    form_mode: "material_inwards",
    department: "Stores / Inward",
    header_class: "from-emerald-600 to-green-700",
    active_ring_class: "ring-2 ring-emerald-500 border-emerald-500",
    is_dimmed: false,
  },
  {
    sap_key: "sap_returnable_non_returnable",
    number_label: "2",
    label: "Returnable Gate Pass Register",
    short_label: "Returnable Pass",
    subtitle: "OUT & IN · G.P. No, Carrier & Security Sign",
    category_key: "returnable_gate_pass",
    workflow_type: "returnable_gate_pass",
    reference_prefix: "RGP",
    form_mode: "returnable_gate_pass",
    department: "Stores / Dispatch",
    header_class: "from-orange-500 to-amber-600",
    active_ring_class: "ring-2 ring-orange-500 border-orange-500",
    is_dimmed: false,
  },
  {
    sap_key: "sap_non_returnable_goods",
    number_label: "3",
    label: "Non Returnable Goods Register",
    short_label: "Non Returnable",
    subtitle: "Date, In/Out Time, G.P. No, Driver & Security Sign",
    category_key: "material_outwards_non_returnable",
    workflow_type: "returnable_gate_pass",
    reference_prefix: "NRGP",
    form_mode: "non_returnable_goods",
    department: "Dispatch / Outward",
    header_class: "from-rose-600 to-red-700",
    active_ring_class: "ring-2 ring-rose-500 border-rose-500",
    is_dimmed: false,
  },
  {
    sap_key: "sap_transportation_material",
    number_label: "4",
    label: "Transportation material",
    short_label: "Transport Material",
    subtitle: "Transporter, LR & route",
    category_key: "material_inwards",
    workflow_type: "sap_transportation_material",
    reference_prefix: "TRN",
    form_mode: "custom_sap",
    department: "Logistics / Transport",
    header_class: "from-sky-600 to-cyan-700",
    active_ring_class: "ring-2 ring-sky-500 border-sky-500",
    is_dimmed: false,
  },
  {
    sap_key: "sap_tray_outward",
    number_label: "5",
    label: "Tray Outward",
    short_label: "Tray Outward",
    subtitle: "Egg trays & crate outward",
    category_key: "material_outwards_non_returnable",
    workflow_type: "sap_tray_outward",
    reference_prefix: "TRY",
    form_mode: "custom_sap",
    department: "Dispatch / Outward",
    header_class: "from-rose-500 to-red-600",
    active_ring_class: "ring-2 ring-rose-500 border-rose-500",
    is_dimmed: false,
  },
  {
    sap_key: "sap_other_material_cash_purchase",
    number_label: "6",
    label: "Other Material(Cash Purchase)",
    short_label: "Other Material (Cash)",
    subtitle: "Cash memo & local purchase",
    category_key: "material_inwards",
    workflow_type: "sap_other_material_cash_purchase",
    reference_prefix: "CSH",
    form_mode: "custom_sap",
    department: "Procurement / Accounts",
    header_class: "from-teal-600 to-emerald-700",
    active_ring_class: "ring-2 ring-teal-500 border-teal-500",
    is_dimmed: false,
  },
  {
    sap_key: "sap_egg_entry",
    number_label: "7",
    label: "Egg Entry",
    short_label: "Egg Entry",
    subtitle: "General egg inward log",
    category_key: "egg_purchasing",
    workflow_type: "egg_purchasing",
    reference_prefix: "EGI",
    form_mode: "egg_purchasing",
    department: "Egg Receiving Team",
    header_class: "from-slate-500 to-slate-600",
    active_ring_class: "ring-2 ring-slate-500 border-slate-500",
    is_dimmed: true,
  },
  {
    sap_key: "sap_gate_pass",
    number_label: "8",
    label: "Gate Pass",
    short_label: "Gate Pass",
    subtitle: "Vehicle & visitor gate entry",
    category_key: "vehicle_entry",
    workflow_type: "vehicle_entry",
    reference_prefix: "SGE",
    form_mode: "vehicle_entry",
    department: "Security / Gate",
    header_class: "from-blue-600 to-blue-700",
    active_ring_class: "ring-2 ring-blue-500 border-blue-500",
    is_dimmed: false,
  },
  {
    sap_key: "sap_rental_vehicle_tracing",
    number_label: "9",
    label: "Rental Vehicle Tracing",
    short_label: "Rental Vehicle",
    subtitle: "Rental agency & odometer km",
    category_key: "vehicle_entry",
    workflow_type: "sap_rental_vehicle_tracing",
    reference_prefix: "RVT",
    form_mode: "custom_sap",
    department: "Security / Transport",
    header_class: "from-indigo-600 to-blue-700",
    active_ring_class: "ring-2 ring-indigo-500 border-indigo-500",
    is_dimmed: false,
  },
  {
    sap_key: "sap_egg_entry_receipt",
    number_label: "10",
    label: "Egg Entry-Receipt",
    short_label: "Egg Receipt",
    subtitle: "Egg receiving & trays count",
    category_key: "egg_purchasing",
    workflow_type: "egg_purchasing",
    reference_prefix: "EGI",
    form_mode: "egg_purchasing",
    department: "Egg Receiving Team",
    header_class: "from-purple-600 to-violet-700",
    active_ring_class: "ring-2 ring-purple-500 border-purple-500",
    is_dimmed: false,
  },
  {
    sap_key: "sap_egg_entry_sales_most",
    number_label: "11",
    label: "Egg Entry-Sales & Most",
    short_label: "Egg Sales & Most",
    subtitle: "Egg sales & dispatch entry",
    category_key: "egg_purchasing",
    workflow_type: "egg_purchasing",
    reference_prefix: "EGI",
    form_mode: "egg_purchasing",
    department: "Egg Sales & Dispatch",
    header_class: "from-fuchsia-600 to-purple-700",
    active_ring_class: "ring-2 ring-fuchsia-500 border-fuchsia-500",
    is_dimmed: false,
  },
];

export const get_sap_title_meta = (sap_key) =>
  SAP_FORMAT_TITLES.find((item) => item.sap_key === sap_key) || SAP_FORMAT_TITLES[0];

/**
 * Build clean default form state for any of the 10 SAP Format titles.
 */
export const build_sap_title_default_state = (sap_key, generated_ref = "", generated_sge = "") => {
  const meta = get_sap_title_meta(sap_key);
  const today = get_today_iso_date();
  const now_dt = get_now_datetime_local();
  const now_time = get_now_time_hhmm();

  if (meta.form_mode === "material_inwards") {
    return {
      sap_title: meta.label,
      sl_no: "",
      inward_no: generated_ref,
      gate_entry_no: generated_sge,
      register_date: today,
      in_time: now_time,
      purchase_no: "",
      supplier_name: "",
      sender_address: "",
      dc_invoice_number: "",
      dc_invoice_date: today,
      vehicle_number: "",
      driver_name: "",
      materials: [
        {
          row_id: create_opaque_id("mat"),
          material_name: "",
          material_description: "",
          quantity: "",
          unit: "Nos",
          packages: "",
        },
      ],
      approved_flag: "Pending",
      verified_by: "",
      exit_time: "",
      driver_signature: "",
      security_signature: "",
      remarks: "",
      status: "pending_verification",
      notes: "",
    };
  }

  if (meta.form_mode === "returnable_gate_pass" || meta.form_mode === "non_returnable_goods") {
    const is_nrgp = meta.form_mode === "non_returnable_goods";
    return {
      sap_title: meta.label,
      pass_type: is_nrgp ? "non_returnable" : "returnable",
      pass_number: generated_ref,
      gate_pass_no: "",
      gate_entry_no: generated_sge,
      gp_date: today,
      in_time: is_nrgp ? now_time : "",
      from_location: "SKM Unit",
      issued_to: "",
      department_name: meta.department,
      purpose: "",
      taken_by: "",
      expected_return_date: today,
      vehicle_number: "",
      materials: [
        { row_id: create_opaque_id("rgp"), material_name: "", quantity: "", unit: "Nos", returned_qty: "0" },
      ],
      approval_status: "awaiting_approval",
      approved_by: "",
      outward_time: is_nrgp ? "" : now_dt,
      out_carrier_signature: "",
      out_security_signature: "",
      return_date: "",
      return_vehicle_number: "",
      return_in_time: "",
      return_gate_pass_no: "",
      materials_received_notes: "",
      in_carrier_signature: "",
      in_security_signature: "",
      driver_signature: "",
      security_signature: "",
      remarks: "",
      status: "awaiting_approval",
      notes: "",
    };
  }

  if (meta.form_mode === "vehicle_entry") {
    return {
      sap_title: meta.label,
      gate_entry_no: generated_ref,
      movement_type: "Inward",
      vehicle_number: "",
      driver_name: "",
      driver_phone: "",
      purpose: "",
      department_name: meta.department,
      entry_time: now_dt,
      exit_time: "",
      status: "registered",
      notes: "",
    };
  }

  if (meta.form_mode === "egg_purchasing") {
    const is_sales = sap_key === "sap_egg_entry_sales_most";
    return {
      sap_title: meta.label,
      inward_no: generated_ref,
      gate_entry_no: generated_sge,
      supplier_name: "",
      vehicle_number: "",
      driver_name: "",
      driver_phone: "",
      egg_type: "Table Eggs - White",
      quantity_unit: "Trays",
      expected_quantity: "",
      inward_quantity: "",
      receiving_team: is_sales ? "Egg Sales & Dispatch" : "Egg Receiving Team",
      verified_by: "",
      exit_time: "",
      status: is_sales ? "registered" : "pending_verification",
      notes: is_sales ? "SAP Egg Entry-Sales & Most" : "",
    };
  }

  if (sap_key === "sap_transportation_material") {
    return {
      sap_title: meta.label,
      reference_number: generated_ref,
      gate_entry_no: generated_sge,
      transporter_name: "",
      lr_number: "",
      vehicle_number: "",
      driver_name: "",
      driver_phone: "",
      from_location: "",
      to_location: "",
      material_description: "",
      quantity: "",
      unit: "Kg",
      freight_amount: "",
      entry_time: now_dt,
      exit_time: "",
      status: "registered",
      notes: "",
    };
  }

  if (sap_key === "sap_tray_outward") {
    return {
      sap_title: meta.label,
      reference_number: generated_ref,
      gate_entry_no: generated_sge,
      party_name: "",
      tray_type: "Plastic Egg Trays",
      tray_quantity: "",
      is_returnable: "Yes",
      vehicle_number: "",
      driver_name: "",
      outward_time: now_dt,
      exit_time: "",
      status: "outward_recorded",
      notes: "",
    };
  }

  if (sap_key === "sap_other_material_cash_purchase") {
    return {
      sap_title: meta.label,
      reference_number: generated_ref,
      gate_entry_no: generated_sge,
      vendor_name: "",
      bill_number: "",
      bill_date: today,
      material_description: "",
      quantity: "",
      unit: "Nos",
      cash_amount: "",
      purchased_by: "",
      verified_by: "",
      exit_time: "",
      status: "pending_verification",
      notes: "",
    };
  }

  // sap_rental_vehicle_tracing
  return {
    sap_title: meta.label,
    reference_number: generated_ref,
    gate_entry_no: generated_sge,
    rental_agency: "",
    vehicle_type: "Truck",
    vehicle_number: "",
    driver_name: "",
    driver_phone: "",
    start_km: "",
    end_km: "",
    in_time: now_dt,
    exit_time: "",
    purpose: "",
    status: "registered",
    notes: "",
  };
};
