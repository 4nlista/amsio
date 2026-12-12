/** Shapes shared by the /register UI. Server contract: docs/INTERNATIONAL_PARTNER_API.md */

export interface Program {
  id: number;
  name: string;
  date_event: string | null;
  reg_close: string | null;
  exam_mode: "online" | "offline" | "both";
  international_identity_policy: "not_required" | "optional" | "required" | string;
  international_terms: string;
  international_timezone: string;
  reference_currency: string;
  settlement_currency: string;
  fx_rate: number;
  schedules: Schedule[];
}

export interface Schedule {
  schedule_id: number;
  subject_id: number;
  subject_name: string;
  round_name: string | null;
  date_start: string | null;
  date_end: string | null;
  reference_price: number | null;
  selectable: boolean;
}

export interface Country {
  id: number;
  name: string;
  code: string;
}

export interface Guardian {
  name: string;
  email: string;
  phone: string;
  country_id: number | null;
  relationship: string;
  consent: boolean;
}

export interface Candidate {
  name: string;
  gender: string;
  birthdate: string;
  grade: string;
  school: string;
  school_country_id: number | null;
  school_city: string;
  nationality_country_id: number | null;
  residence_country_id: number | null;
  country_id: number | null;
  street: string;
  street2: string;
  city: string;
  state_name: string;
  zip_code: string;
  identity_type: string;
  identity_number: string;
  identity_issuing_country_id: number | null;
  cert_same_address: boolean;
  cert_recipient: string;
  cert_street: string;
  cert_street2: string;
  cert_city: string;
  cert_state_name: string;
  cert_zip: string;
  cert_country_id: number | null;
  schedule_ids: number[];
  subject_modes: Record<string, "online" | "offline">;
}

export interface Quote {
  reference_currency: string;
  settlement_currency: string;
  reference_total: number;
  settlement_total: number;
  fx_rate: number;
  candidates: {
    subjects: { subject_id: number; name: string; reference_price: number; settlement_price: number }[];
    reference_gross: number;
    reference_discount: number;
    reference_total: number;
    settlement_total: number;
  }[];
}

export interface OrderRef {
  code: string;
  token: string;
  amount_due_vnd: number;
  reference_total: number;
  reference_currency: string;
  settlement_total: number;
  fx_rate: number;
}

export interface FlowState {
  step: number;
  submitToken: string;
  programId: number | null;
  guardian: Guardian;
  candidates: Candidate[];
  /** Index being edited in step 3; null = adding a new one. */
  editing: number | null;
  order: OrderRef | null;
  payLater: boolean;
}

export const MAX_CANDIDATES = 10;

export const RELATIONSHIPS = [
  ["mother", "Mother"],
  ["father", "Father"],
  ["guardian", "Legal guardian"],
  ["teacher", "Teacher"],
  ["self", "The candidate (myself)"],
  ["other", "Other"],
] as const;

export const IDENTITY_TYPES = [
  ["passport", "Passport"],
  ["foreign_id", "National ID card"],
  ["vn_pid", "Vietnamese personal ID (CCCD)"],
  ["other", "Other accepted document"],
  ["none", "Not available yet"],
] as const;

export const emptyGuardian = (): Guardian => ({
  name: "",
  email: "",
  phone: "",
  country_id: null,
  relationship: "",
  consent: false,
});

export const emptyCandidate = (): Candidate => ({
  name: "",
  gender: "",
  birthdate: "",
  grade: "",
  school: "",
  school_country_id: null,
  school_city: "",
  nationality_country_id: null,
  residence_country_id: null,
  country_id: null,
  street: "",
  street2: "",
  city: "",
  state_name: "",
  zip_code: "",
  identity_type: "",
  identity_number: "",
  identity_issuing_country_id: null,
  cert_same_address: true,
  cert_recipient: "",
  cert_street: "",
  cert_street2: "",
  cert_city: "",
  cert_state_name: "",
  cert_zip: "",
  cert_country_id: null,
  schedule_ids: [],
  subject_modes: {},
});

export const newSubmitToken = (): string => crypto.randomUUID().replace(/-/g, "");

export const initialState = (): FlowState => ({
  step: 1,
  submitToken: newSubmitToken(),
  programId: null,
  guardian: emptyGuardian(),
  candidates: [],
  editing: null,
  order: null,
  payLater: false,
});

export const STORAGE_KEY = "amsio_register_v1";
/** Order pointer (code + token) so /register/result can find the order after Payoo redirects back. */
export const ORDER_KEY = "amsio_register_order_v1";
