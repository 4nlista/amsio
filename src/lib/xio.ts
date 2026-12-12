import "server-only";

/**
 * Client for the X.io (Odoo) international partner API.
 * Contract: docs/INTERNATIONAL_PARTNER_API.md. X.io is the source of truth for exams,
 * prices, orders and money; this site never stores registrations itself.
 *
 * Never log request URLs that contain `token=` or the API key.
 */

const TIMEOUT_MS = 15_000;

export class XioError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;
  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = "XioError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

function base(): string {
  const b = process.env.XIO_API_BASE;
  if (!b) throw new XioError(503, "not_configured", "Registration service is not configured.");
  return b.replace(/\/+$/, "");
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const key = process.env.XIO_API_KEY;
  if (!key) throw new XioError(503, "not_configured", "Registration service is not configured.");

  let res: Response;
  try {
    res = await fetch(`${base()}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    const timeout = (e as Error).name === "TimeoutError" || (e as Error).name === "AbortError";
    throw new XioError(
      timeout ? 504 : 502,
      timeout ? "timeout" : "unreachable",
      "The registration service is temporarily unavailable. Please try again.",
    );
  }

  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON body */
  }

  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string; fields?: Record<string, string> } } | null)?.error;
    // 401/503 mean OUR configuration is wrong — don't leak that to customers.
    if (res.status === 401 || res.status === 503) {
      throw new XioError(503, "upstream_unavailable", "The registration service is temporarily unavailable. Please try again.");
    }
    throw new XioError(
      res.status,
      err?.code ?? "upstream_error",
      err?.message ?? "The registration service returned an error.",
      err?.fields,
    );
  }
  return json as T;
}

/* ── types (see API doc) ─────────────────────────────────────────────────── */

export interface XioSchedule {
  schedule_id: number;
  subject_id: number;
  subject_name: string;
  round_name: string | null;
  date_start: string | null;
  date_end: string | null;
  reference_price: number | null;
  selectable: boolean;
}

export interface XioProgram {
  id: number;
  name: string;
  date_event: string | null;
  reg_close: string | null;
  exam_mode: "online" | "offline" | "both";
  international_identity_policy: string;
  international_terms: string;
  international_timezone: string;
  reference_currency: string;
  settlement_currency: string;
  fx_rate: number;
  schedules: XioSchedule[];
}

export interface XioCountry {
  id: number;
  name: string;
  code: string;
}

export interface XioQuote {
  program_id: number;
  reference_currency: string;
  settlement_currency: string;
  reference_total: number;
  settlement_total: number;
  fx_rate: number;
  candidates: {
    schedule_ids: number[];
    subjects: { subject_id: number; name: string; reference_price: number; settlement_price: number }[];
    subject_count: number;
    reference_gross: number;
    reference_discount: number;
    reference_total: number;
    settlement_discount: number;
    settlement_total: number;
  }[];
}

export interface XioOrderCreated {
  order_code: string;
  access_token: string;
  payment_state: "unpaid" | "partial" | "paid";
  amount_due_vnd: number;
  reference_total: number;
  reference_currency: string;
  settlement_total: number;
  settlement_currency: string;
  fx_rate: number;
  created: boolean;
  duplicate: boolean;
}

export interface XioOrder {
  order_code: string;
  payment_state: "unpaid" | "partial" | "paid";
  amount_due_vnd: number;
  reference_total: number;
  reference_currency: string;
  settlement_total: number;
  settlement_currency: string;
  fx_rate: number;
  contact_name: string;
  candidates: {
    name: string;
    sbd: string | null;
    payment_state: string;
    subjects: string[];
    reference_total: number;
  }[];
}

export interface XioPayment {
  txn_ref: string;
  amount_vnd: number;
  reference_amount_usd: number;
  reference_currency: string;
  fx_rate: number;
  ttl_minutes: number;
  order_code: string;
}

export interface XioPaymentResultInput {
  status: "success" | "failed";
  amount_vnd?: number;
  provider_reference?: string;
  payment_method?: string;
  card_type?: string;
  purchase_date?: string;
}

export type XioPaymentResult = "ok" | "already_confirmed" | "invalid_amount" | "not_found";

/* ── endpoints ───────────────────────────────────────────────────────────── */

export const getPrograms = () => call<{ programs: XioProgram[] }>("GET", "/programs");
export const getCountries = () => call<{ countries: XioCountry[] }>("GET", "/countries");
export const quote = (body: unknown) => call<XioQuote>("POST", "/quote", body);
export const createOrder = (body: unknown) => call<XioOrderCreated>("POST", "/orders", body);

export const getOrder = (code: string, token: string) =>
  call<XioOrder>("GET", `/orders/${encodeURIComponent(code)}?token=${encodeURIComponent(token)}`);

export const createPayment = (code: string, token: string) =>
  call<XioPayment>("POST", `/orders/${encodeURIComponent(code)}/payments`, { token });

export const reportPaymentResult = (txnRef: string, body: XioPaymentResultInput) =>
  call<{ result: XioPaymentResult }>("POST", `/payments/${encodeURIComponent(txnRef)}/result`, body);
