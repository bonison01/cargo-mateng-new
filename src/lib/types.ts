// /home/claude/cargoflow/src/lib/types.ts
export type Job = 'admin' | 'booking' | 'quick_booking' | 'operations' | 'accounts' | 'reports' | 'hr' | 'audit' | 'approver' | 'cashflow' | 'dockets' | 'team_expenses'

export const JOBS: { key: Job; label: string; desc: string }[] = [
  { key: 'admin', label: 'Administrator', desc: 'Everything, plus users & settings' },
  { key: 'booking', label: 'Booking', desc: 'Full booking form, edit shipments, print labels' },
  { key: 'quick_booking', label: 'Quick Booking', desc: 'Quick booking page; complete weights later' },
  { key: 'operations', label: 'Operations', desc: 'Update shipment status & tracking' },
  { key: 'accounts', label: 'Accounts', desc: 'Edit charges, print invoices, see revenue' },
  { key: 'reports', label: 'Reports', desc: 'Revenue figures and CSV exports' },
  { key: 'hr', label: 'HR / Attendance', desc: 'View everyone\'s attendance' },
  { key: 'cashflow', label: 'Cash Flow', desc: 'See cash flow and add/edit income & expense entries' },
  { key: 'dockets', label: 'Dockets', desc: 'Create dockets, add/move bags between dockets' },
  { key: 'approver', label: 'Approve Payment & Expense Notes', desc: 'Verify fund requests and approve staff expenses (they go to cash flow)' },
  { key: 'team_expenses', label: 'Team Expenses', desc: 'See every team member\'s expense notes and balances (others see only their own)' },
  { key: 'audit', label: 'Activity Log', desc: 'See everyone\'s activity (others see only their own)' },
]

export type DataWindow = 'full' | '3m' | '6m' | '12m' | 'custom'
export const DATA_WINDOWS: { key: DataWindow; label: string; desc: string }[] = [
  { key: 'full', label: 'Full history', desc: 'All records since the start' },
  { key: '3m', label: 'Last 3 months', desc: 'Rolling, moves forward every day' },
  { key: '6m', label: 'Last 6 months', desc: 'Rolling' },
  { key: '12m', label: 'Last 12 months', desc: 'Rolling' },
  { key: 'custom', label: 'From a date', desc: 'Everything from a date you choose' },
]
/** First visible date for a profile (null = everything). Mirrors my_data_start() in the database. */
export function dataStart(p: Pick<Profile, 'data_window' | 'data_from' | 'jobs'> | null): string | null {
  if (!p || p.jobs.includes('admin') || !p.data_window || p.data_window === 'full') return null
  if (p.data_window === 'custom') return p.data_from
  const d = new Date(); d.setMonth(d.getMonth() - ({ '3m': 3, '6m': 6, '12m': 12 } as Record<string, number>)[p.data_window])
  return d.toISOString().slice(0, 10)
}

export interface Profile {
  id: string
  email: string | null
  full_name: string | null
  phone: string | null
  branch: string | null
  jobs: Job[]
  location_ids: string[]
  all_locations: boolean
  data_window: DataWindow
  data_from: string | null
  status: 'pending' | 'active' | 'disabled'
  /** Dashboard cards the admin chose for this user; null = default for their jobs. */
  dashboard_cards?: string[] | null
  created_at: string
}

export const STATUSES = [
  'Booked', 'Picked Up', 'In Transit', 'Out for Delivery', 'Delivered', 'On Hold', 'RTO', 'Cancelled', 'Booked with Carrier',
] as const
export type ShipmentStatus = (typeof STATUSES)[number]

export const MODES = ['Surface', 'Air', 'Rail', 'Sea'] as const
export const SERVICES = ['Standard', 'Express', 'Priority', 'Same Day'] as const
export const PAYMENT_MODES = ['Prepaid', 'To Pay', 'COD', 'Credit'] as const
export const CONTENT_TYPES = ['Non-Document', 'Document'] as const

export interface Party {
  name: string; company: string; phone: string; email: string
  address: string; city: string; state: string; pincode: string; gstin: string
}

export interface Parcel {
  id?: string
  shipment_id?: string
  piece_no: number
  awb_number?: string
  description: string
  length_cm: number
  breadth_cm: number
  height_cm: number
  actual_weight: number
  volumetric_weight: number
}

export interface ChargeFields {
  rate_per_kg: number
  freight_charge: number
  fuel_surcharge_pct: number
  fuel_surcharge: number
  docket_charge: number
  pickup_charge: number
  cod_charge: number
  handling_charge: number
  packaging_charge: number
  extra_mile_charge: number
  insurance_charge: number
  other_charges: number
  /** Third-party bookings: the carrier's charge (India Post etc.), billed on the invoice. 0 for own bookings. */
  carrier_cost?: number
  discount: number
  taxable_value: number
  gst_pct: number
  cgst: number
  sgst: number
  igst: number
  total_amount: number
}

export const CHARGE_KEYS: (keyof ChargeFields)[] = [
  'rate_per_kg', 'freight_charge', 'fuel_surcharge_pct', 'fuel_surcharge', 'docket_charge', 'pickup_charge', 'cod_charge',
  'handling_charge', 'packaging_charge', 'extra_mile_charge', 'insurance_charge', 'other_charges', 'carrier_cost', 'discount', 'taxable_value', 'gst_pct',
  'cgst', 'sgst', 'igst', 'total_amount',
]

export interface Shipment extends ChargeFields {
  id: string
  awb_number: string
  invoice_number: string
  booking_date: string
  status: ShipmentStatus
  sender_name: string; sender_company: string | null; sender_phone: string; sender_email: string | null
  sender_address: string; sender_city: string; sender_state: string; sender_pincode: string; sender_gstin: string | null
  receiver_name: string; receiver_company: string | null; receiver_phone: string; receiver_email: string | null
  receiver_address: string; receiver_city: string; receiver_state: string; receiver_pincode: string; receiver_gstin: string | null
  product_description: string
  product_category: string | null
  content_type: string
  hsn_code: string | null
  declared_value: number
  customer_invoice_no: string | null
  is_fragile: boolean
  pieces: number
  actual_weight: number
  volumetric_weight: number
  chargeable_weight: number
  transport_mode: string
  service_type: string
  payment_mode: string
  cod_amount: number
  pickup_date: string | null
  expected_delivery: string | null
  delivered_at: string | null
  notes: string | null
  sender_customer_id: string | null
  receiver_customer_id: string | null
  billed_customer_id: string | null
  bill_to: BillTo
  billing_name: string | null; billing_company: string | null; billing_phone: string | null; billing_email: string | null
  billing_address: string | null; billing_city: string | null; billing_state: string | null; billing_pincode: string | null; billing_gstin: string | null
  shipping_same_as_receiver: boolean
  shipping_name: string | null; shipping_company: string | null; shipping_phone: string | null; shipping_email: string | null
  shipping_address: string | null; shipping_city: string | null; shipping_state: string | null; shipping_pincode: string | null; shipping_gstin: string | null
  pickup_required: boolean
  delivery_required: boolean
  chargeable_weight_manual: boolean
  third_party_carrier: string | null
  third_party_awb: string | null
  third_party_url: string | null
  is_third_party: boolean
  /** 'web' = booked by the customer on the public website. */
  booked_via?: 'staff' | 'web'
  carrier_cost: number
  carrier_booked_on: string | null
  photos: string[]
  location_id: string | null
  is_quick: boolean
  needs_review: boolean
  invoice_finalized: boolean
  finalized_at: string | null
  bag_id: string | null
  /** Kept in sync with payments by the database (migration 011). */
  paid_amount?: number
  balance_due?: number
  created_at: string
  updated_at: string
}

export interface Location {
  id: string
  code: string
  name: string
  address: string | null; city: string | null; state: string | null; pincode: string
  phone: string | null; gstin: string | null
  latitude: number | null; longitude: number | null
  geofence_m: number
  is_active: boolean
  /** Extra sender PINs whose bookings this location also sees on Shipments (its own PIN is always included). */
  origin_pincodes?: string[] | null
}

export interface Attendance {
  id: string
  user_id: string
  location_id: string | null
  kind: 'in' | 'out'
  at: string
  latitude: number; longitude: number; accuracy_m: number | null
  distance_m: number | null
  within_geofence: boolean | null
  photo_path: string | null
  notes: string | null
}

export const PRODUCT_TYPES = ['Documents', 'Parcel / Box', 'Electronics', 'Garments', 'Food / Perishable', 'Medicines', 'Machinery / Parts', 'Furniture', 'Other'] as const

// export const BAG_STATUSES = ['Open', 'Sealed', 'Dispatched', 'In Transit', 'Arrived at Warehouse', 'Out for Delivery', 'Received', 'Closed'] as const

export interface Bag {
  id: string
  bag_code: string
  location_id: string | null
  destination: string | null
  status: (typeof BAG_STATUSES)[number]
  seal_no: string | null
  vehicle_no: string | null
  weight_kg: number | null
  notes: string | null
  current_location_id: string | null
  current_location: string | null
  docket_id: string | null
  created_at: string
  updated_at: string
}
export interface BagEvent { id: number; bag_id: string; status: string; location_id: string | null; location: string | null; remarks: string | null; created_at: string }
export interface BagSummary extends Bag { bookings: number; pieces: number; contents_weight: number; docket_no: string | null }

export interface CashEntry {
  id: string; entry_date: string; direction: 'in' | 'out'; amount: number; category: string; method: string
  reference: string | null; party: string | null; description: string | null
  source: 'manual' | 'booking_payment' | 'payment_note' | 'docket' | 'expense_note' | 'team_payment'; source_id: string | null
  shipment_id: string | null; location_id: string | null; created_at: string; is_third_party?: boolean
}
export const CASH_IN_CATEGORIES = ['Booking payment', 'COD commission', 'Owner capital', 'Loan received', 'Refund received', 'Other income'] as const
export const CASH_OUT_CATEGORIES = ['Air cargo / carrier', 'Fuel', 'Vehicle & maintenance', 'Salary & wages', 'Rent', 'Office & utilities',
  'Packaging material', 'Travel', 'Food & refreshments', 'Loading / labour', 'Reimbursement', 'Taxes & fees', 'Other expense'] as const

export interface PaymentNote {
  id: string; note_no: string; kind: 'expense' | 'reimbursement' | 'advance'; title: string; category: string; amount: number
  needed_by: string | null; pay_to: string | null; description: string | null; bill_path: string | null
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'; requested_by: string; requester_name: string | null
  location_id: string | null; reviewed_by: string | null; reviewer_name: string | null; reviewed_at: string | null
  review_note: string | null; paid_method: string | null; paid_reference: string | null; created_at: string
}

export interface ExpenseNote {
  id: string; note_no: string; expense_date: string; title: string; category: string; amount: number
  method: string; paid_from: 'company' | 'own'; vendor: string | null; reference: string | null; description: string | null
  bill_path: string | null; status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  submitted_by: string; submitter_name: string | null; location_id: string | null
  reviewed_by: string | null; reviewer_name: string | null; reviewed_at: string | null; review_note: string | null; created_at: string
}

export interface Docket {
  id: string; docket_no: string; carrier: string; carrier_invoice_no: string | null; docket_date: string
  origin: string | null; destination: string | null; flight_no: string | null; charged_weight: number | null
  amount_payable: number; status: 'Open' | 'Billed' | 'Paid' | 'Cancelled'; paid_at: string | null
  paid_method: string | null; paid_reference: string | null; notes: string | null; location_id: string | null; created_at: string
}
export interface DocketSummary extends Docket { bag_count: number; bags_weight: number; booking_count: number }

export interface Activity {
  id: number; at: string; user_id: string | null; user_name: string | null; action: string; entity: string
  entity_id: string | null; entity_label: string | null; summary: string | null
  changes: Record<string, { from: unknown; to: unknown }> | Record<string, unknown> | null; location_id: string | null
}

export type BillTo = 'sender' | 'receiver' | 'other'
export const PARTY_KEYS = ['name', 'company', 'phone', 'email', 'address', 'city', 'state', 'pincode', 'gstin'] as const

export interface Customer {
  id: string
  customer_code: string
  customer_type: 'B2B' | 'B2C'
  name: string; company: string | null; phone: string; email: string | null
  address: string | null; city: string | null; state: string | null; pincode: string | null; gstin: string | null
  credit_limit: number
  credit_days: number
  notes: string | null
  is_active: boolean
  created_at: string
}

export interface CustomerBalance extends Customer {
  invoice_count: number
  billed: number
  paid: number
  due: number
  overdue: number
}

export interface InvoiceBalance {
  shipment_id: string
  invoice_number: string
  awb_number: string
  booking_date: string
  status: ShipmentStatus
  payment_mode: string
  customer_id: string | null
  billing_name: string | null
  billing_company: string | null
  sender_city: string
  receiver_city: string
  total_amount: number
  paid: number
  balance: number
  due_date: string
}

export interface Payment {
  id: string
  customer_id: string | null
  shipment_id: string | null
  amount: number
  paid_on: string
  method: string
  reference: string | null
  notes: string | null
  created_at: string
}

export const PAYMENT_METHODS = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Card'] as const
export const CARRIERS = ['', 'Delhivery', 'Blue Dart', 'DTDC', 'Ecom Express', 'XpressBees', 'India Post', 'Shadowfax', 'Ekart', 'Professional Couriers', 'Other'] as const

export interface ShipmentEvent {
  id: number
  shipment_id: string
  status: ShipmentStatus
  location: string | null
  remarks: string | null
  created_at: string
}

export interface CompanySettings {
  id: number
  company_name: string
  logo_dark_url?: string | null
  logo_light_url?: string | null
  logo_scale?: number
  address: string; city: string; state: string; pincode: string
  phone: string; email: string; gstin: string; pan: string; sac_code: string
  default_gst_pct: number
  default_carrier?: string | null
  default_fuel_pct: number
  default_docket_charge: number
  vol_divisor_air: number
  vol_divisor_surface: number
  invoice_terms: string
  default_origin_pincode: string
  default_destination_pincode: string
}

export const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
  'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
]

// export const BAG_STATUSES = ['Open', 'Sealed', 'Dispatched', 'In Transit', , 'Arrived at Warehouse'] as const
export const BAG_STATUSES = ['Open', 'Sealed', 'Dispatched', 'In Transit', 'Offloaded / Backlog', 'Arrived at Warehouse'] as const