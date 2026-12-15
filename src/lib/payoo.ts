/**
 * Payoo Payment Gateway helpers (Payoo-Hosted, international cards).
 *
 * PURE module: no env access, no `server-only` import, only `node:crypto`.
 * That keeps it unit-testable with `node --test` (see payoo.test.mjs). Callers pass
 * a PayooConfig built by `payoo-env.ts` (which is server-only and reads the env).
 *
 * Formats follow Payoo's official sample (PGW_INTEGRATION_SANDBOX Postman collection) and the
 * PayooPGW General Integration Document. Anything still unverified on the Payoo sandbox is
 * marked `ASSUMPTION`.
 */

import { createHash, timingSafeEqual } from "node:crypto";

export interface PayooConfig {
  /** Payoo merchant username (PAYOO_USERNAME). */
  username: string;
  shopId: string;
  shopTitle: string;
  checksumKey: string;
  /** Public site origin, no trailing slash (SITE_URL). */
  siteUrl: string;
  /** e.g. https://newsandbox.payoo.ai/v2 */
  baseUrl: string;
  /** e.g. https://biz-sb.payoo.ai/BusinessRestAPI.svc */
  bizApiUrl: string;
  apiUsername: string;
  apiPassword: string;
  apiSignature: string;
  /** Show the USD `exchange` block on the Payoo page. */
  showUsd: boolean;
}

export interface BuildOrderInput {
  /** X.io `txn_ref`: [A-Za-z0-9_], max 32 chars. */
  orderNo: string;
  /** Amount in VND, integer. */
  amountVnd: number;
  description: string;
  customer: { name: string; email: string; phone?: string };
  /** Only used when config.showUsd is true. */
  usd?: { amount: number; exchangeRate: number };
  now?: Date;
}

/** The `shop` object of Payoo's order (sent wrapped as `{"shops":{"shop":{...}}}`, see packData). */
export interface PayooOrder {
  username: string;
  shop_id: string;
  shop_title: string;
  shop_domain: string;
  /** URL-encoded. */
  shop_back_url: string;
  order_no: string;
  /** VND, integer, sent as a string exactly like Payoo's sample ("3000000"). */
  order_cash_amount: string;
  /** URL-encoded. */
  order_description: string;
  /** URL-encoded. */
  notify_url: string;
  validity_time: string;
  customer: { name: string; email: string; phone: string };
  /** Payoo's sample spells the key `JsonResponse` and the value "TRUE". */
  JsonResponse: "TRUE";
  exchange?: { currency: "USD"; exchange_rate: number; amount: number };
}

export class PayooError extends Error {
  code: string;
  /** Safe to show to the customer. */
  publicMessage: string;
  constructor(code: string, publicMessage: string, detail?: string) {
    super(detail ?? publicMessage);
    this.name = "PayooError";
    this.code = code;
    this.publicMessage = publicMessage;
  }
}

/* ── primitives ──────────────────────────────────────────────────────────── */

export function sha512Hex(input: string): string {
  return createHash("sha512").update(input, "utf8").digest("hex");
}

/** SHA512(ChecksumKey + data), UPPERCASE hex like Payoo's sample. Inputs are compared case-insensitively. */
export function checksum(data: string, checksumKey: string): string {
  return sha512Hex(checksumKey + data).toUpperCase();
}

/** Case-insensitive, constant-time hex comparison. */
export function hashEquals(a: string, b: string): boolean {
  const x = Buffer.from(String(a ?? "").trim().toLowerCase(), "utf8");
  const y = Buffer.from(String(b ?? "").trim().toLowerCase(), "utf8");
  if (x.length !== y.length || x.length === 0) return false;
  return timingSafeEqual(x, y);
}

export function isValidOrderNo(orderNo: string): boolean {
  return /^[A-Za-z0-9_]{1,32}$/.test(orderNo);
}

/** yyyyMMddHHmmss in Vietnam time (GMT+7). ASSUMPTION: Payoo expects GMT+7. */
export function formatValidityTime(date: Date): string {
  const d = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return (
    p(d.getUTCFullYear(), 4) +
    p(d.getUTCMonth() + 1) +
    p(d.getUTCDate()) +
    p(d.getUTCHours()) +
    p(d.getUTCMinutes()) +
    p(d.getUTCSeconds())
  );
}

/* ── order ───────────────────────────────────────────────────────────────── */

export function buildOrder(cfg: PayooConfig, input: BuildOrderInput): PayooOrder {
  if (!isValidOrderNo(input.orderNo)) {
    throw new PayooError("invalid_order_no", "Invalid payment reference.", `bad order_no: ${input.orderNo}`);
  }
  if (!Number.isSafeInteger(input.amountVnd) || input.amountVnd <= 0) {
    throw new PayooError("invalid_amount", "Invalid payment amount.", `bad amount: ${input.amountVnd}`);
  }
  const now = input.now ?? new Date();
  const site = cfg.siteUrl.replace(/\/+$/, "");
  const order: PayooOrder = {
    username: cfg.username,
    shop_id: cfg.shopId,
    shop_title: cfg.shopTitle,
    shop_domain: site,
    shop_back_url: encodeURIComponent(`${site}/register/result`),
    order_no: input.orderNo,
    order_cash_amount: String(input.amountVnd),
    order_description: encodeURIComponent(input.description),
    notify_url: encodeURIComponent(`${site}/api/payment/payoo/ipn`),
    validity_time: formatValidityTime(new Date(now.getTime() + 30 * 60 * 1000)),
    customer: {
      name: input.customer.name,
      email: input.customer.email,
      phone: input.customer.phone ?? "",
    },
    JsonResponse: "TRUE",
  };
  if (cfg.showUsd && input.usd && input.usd.amount > 0 && input.usd.exchangeRate > 0) {
    order.exchange = {
      currency: "USD",
      exchange_rate: input.usd.exchangeRate,
      amount: input.usd.amount,
    };
  }
  return order;
}

/**
 * `data` is a JSON *string* of `{"shops":{"shop":{...order}}}` (Payoo's Postman sample,
 * "4.2.2 Create Payment Link (Json)"). The checksum is computed over exactly this string.
 */
export function packData(order: PayooOrder): string {
  return JSON.stringify({ shops: { shop: order } });
}

/* ── error mapping ───────────────────────────────────────────────────────── */

const UNAVAILABLE = "The payment service is not available right now. Please try again later.";
const NOT_PROCESSED = "The payment request could not be processed. Please try again.";

/** Payoo "Create a payment link" errorcode table (PayooPGW General Integration Document, 4.2.2). */
const ERROR_MESSAGES: Record<string, string> = {
  "300": UNAVAILABLE, // locked merchant account
  "301": UNAVAILABLE, // temporarily locked merchant account
  "400": "This payment reference was already used. Please start the payment again.", // duplicate order no
  "401": UNAVAILABLE, // invalid checksum (configuration problem, not the customer's)
  "402": NOT_PROCESSED,
  "403": NOT_PROCESSED, // invalid validity date
  "404": NOT_PROCESSED,
  "405": UNAVAILABLE, // invalid shop data
  "406": UNAVAILABLE, // invalid shop status
  "407": "This order has already been paid.", // order no matches an already paid order
  "408": "The amount is above the allowed limit for one payment. Please contact support.",
  "410": "The amount is below the minimum allowed for a card payment. Please contact support.",
  "411": "A payment for this order is already being prepared. Please try again in a moment.",
  "412": NOT_PROCESSED, // invalid order no
  "413": NOT_PROCESSED, // invalid amount
  timeout: "The payment service timed out. Please try again.",
};

export function mapPayooError(code: string | number | undefined): string {
  const key = String(code ?? "");
  return (
    ERROR_MESSAGES[key] ??
    "We could not start the payment. Please try again or contact support."
  );
}

/* ── create payment link ─────────────────────────────────────────────────── */

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** Raw order echo from Payoo may be a JSON string or an object; normalise to string. */
function responseOrderString(order: unknown): string {
  return typeof order === "string" ? order : JSON.stringify(order);
}

export async function createPaymentLink(
  cfg: PayooConfig,
  order: PayooOrder,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<string> {
  const data = packData(order);
  const body = {
    data,
    checksum: checksum(data, cfg.checksumKey),
    refer: cfg.siteUrl.replace(/\/+$/, ""),
    payment_group: "cc",
    method: "cc",
  };
  let res: Response;
  try {
    res = await fetchImpl(`${cfg.baseUrl.replace(/\/+$/, "")}/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new PayooError("network", mapPayooError("timeout"), `checkout request failed: ${(e as Error).name}`);
  }

  let json: Record<string, unknown>;
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new PayooError("bad_response", mapPayooError(undefined), `checkout non-JSON response, HTTP ${res.status}`);
  }

  if (json.result !== "success") {
    const code = String(json.errorcode ?? json.error_code ?? res.status);
    throw new PayooError(`payoo_${code}`, mapPayooError(code), `checkout failed, errorcode=${code}`);
  }

  // Verify response checksum: SHA512(ChecksumKey + JSON order in response). ASSUMPTION on exact field names.
  const respOrder = json.order;
  const respChecksum = json.checksum;
  if (respOrder === undefined || typeof respChecksum !== "string") {
    throw new PayooError("bad_response", mapPayooError(undefined), "checkout response missing order/checksum");
  }
  if (!hashEquals(checksum(responseOrderString(respOrder), cfg.checksumKey), respChecksum)) {
    throw new PayooError("bad_checksum", mapPayooError(undefined), "checkout response checksum mismatch");
  }

  const orderObj =
    typeof respOrder === "string" ? (JSON.parse(respOrder) as Record<string, unknown>) : (respOrder as Record<string, unknown>);
  const paymentUrl = String(orderObj.payment_url ?? json.payment_url ?? "");
  if (!/^https:\/\//i.test(paymentUrl)) {
    throw new PayooError("bad_response", mapPayooError(undefined), "checkout response has no https payment_url");
  }
  return paymentUrl + (paymentUrl.includes("?") ? "&" : "?") + "locale=en_US";
}

/**
 * X.io drops any string containing a run of >= 12 digits (it looks like a card number) and then
 * reports provider_reference as missing. Payoo transaction ids can be that long, so break long digit
 * runs with "-" every 8 digits. Deterministic, so replays stay idempotent.
 */
export function safeProviderReference(ref: string): string {
  return ref.replace(/\d{12,}/g, (run) => run.match(/.{1,8}/g)!.join("-"));
}

/* ── IPN ─────────────────────────────────────────────────────────────────── */

export interface IpnBody {
  ResponseData?: string;
  SecureHash?: string;
  /** Payoo's sample IPN repeats the hash twice, as `Signature` and `SecureHash`. */
  Signature?: string;
}

/** Strip IPv6-mapped IPv4 ("::ffff:1.2.3.4") and whitespace so list comparison is exact. */
export function normalizeIp(ip: string | null | undefined): string {
  return String(ip ?? "").trim().replace(/^::ffff:/i, "");
}

/**
 * Parse PAYOO_IPN_IPS (comma separated) into normalised, non-empty entries.
 */
export function parseIpList(value: string | undefined): string[] {
  return String(value ?? "")
    .split(",")
    .map(normalizeIp)
    .filter(Boolean);
}

/**
 * The Payoo IP to sign against: the configured entry (PAYOO_IPN_IPS) that equals the connecting IP.
 * Returns null when the list is empty or the source IP is not in it (fail closed). Never reads the body.
 */
export function resolvePayooIp(allowed: string[], sourceIp: string): string | null {
  const src = normalizeIp(sourceIp);
  if (!src) return null;
  return allowed.map(normalizeIp).find((ip) => ip === src) ?? null;
}

/**
 * SecureHash == SHA512(ChecksumKey + ResponseData + Payoo's IP) (document 4.4.2).
 * `payooIp` must come from configuration (see resolvePayooIp), never from the request body.
 */
export function verifyIpn(cfg: PayooConfig, body: IpnBody, payooIp: string): boolean {
  const hash = typeof body?.SecureHash === "string" && body.SecureHash ? body.SecureHash : body?.Signature;
  if (typeof body?.ResponseData !== "string" || typeof hash !== "string" || !hash || !payooIp) return false;
  return hashEquals(checksum(body.ResponseData + payooIp, cfg.checksumKey), hash);
}

export interface IpnData {
  shopId: string;
  merchantUsername: string;
  orderNo: string;
  /** 1 = success, 0 = failed */
  paymentStatus: number;
  orderCash: number;
  payooTransId: string;
  /** PaymentMethodName ("cc", "bank-account"...) or the numeric PaymentMethod code (2 = international card). */
  paymentMethod?: string;
  /** Card brand as Payoo reports it in BankName / PaymentSource, e.g. "VISA". Never the card number. */
  cardType?: string;
  purchaseDate?: string;
}

/**
 * Field names as in Payoo's sample IPN (Postman "4.4.2 IPN" and document 4.4.2):
 * PaymentMethod "2", PaymentMethodName "cc", BankName "VISA", CardIssuanceType 0/1 (domestic /
 * international, NOT a brand), PYTransId, OrderCash 3000000.00000000, ShopId (number).
 * CardNumber (masked) is deliberately never read.
 */
export function parseIpnData(responseData: string): IpnData {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(responseData) as Record<string, unknown>;
  } catch {
    throw new PayooError("bad_ipn", "Invalid notification.", "ResponseData is not JSON");
  }
  const str = (v: unknown) => (v === undefined || v === null ? undefined : String(v));
  const orderCash = Number(raw.OrderCash);
  return {
    shopId: String(raw.ShopId ?? ""),
    // The sample spells it MerchantUsername, the field table MerchantUserName.
    merchantUsername: String(raw.MerchantUsername ?? raw.MerchantUserName ?? ""),
    orderNo: String(raw.OrderNo ?? ""),
    paymentStatus: Number(raw.PaymentStatus),
    orderCash: Number.isFinite(orderCash) ? Math.round(orderCash) : NaN,
    payooTransId: String(raw.PYTransId ?? raw.PayooTransId ?? ""),
    paymentMethod: str(raw.PaymentMethodName ?? raw.PaymentMethod),
    cardType: str(raw.BankName ?? raw.PaymentSource),
    purchaseDate: str(raw.PurchaseDate),
  };
}

/** Build a valid IPN body (used by mock mode and tests). */
export function buildIpnBody(
  cfg: PayooConfig,
  data: Record<string, unknown>,
  payooIp: string,
): { ResponseData: string; SecureHash: string } {
  const ResponseData = JSON.stringify(data);
  return { ResponseData, SecureHash: checksum(ResponseData + payooIp, cfg.checksumKey) };
}

/* ── redirect ────────────────────────────────────────────────────────────── */

export interface RedirectParams {
  order_no?: string;
  token?: string;
  status?: string;
  checksum?: string;
}

/**
 * SHA512(ChecksumKey + "." + order_no + "." + token + "." + status), or without the
 * token segment when no token is present. Only used to pick a message — NEVER to mark paid.
 */
export function verifyRedirect(cfg: PayooConfig, p: RedirectParams): boolean {
  if (!p.order_no || p.status === undefined || !p.checksum) return false;
  const base = p.token
    ? `${cfg.checksumKey}.${p.order_no}.${p.token}.${p.status}`
    : `${cfg.checksumKey}.${p.order_no}.${p.status}`;
  return hashEquals(sha512Hex(base), p.checksum);
}

/* ── Backend API: GetOrderInfo ───────────────────────────────────────────── */

export interface GetOrderInfoOptions {
  /** yyyyMMdd. Narrows the lookup; recommended by Payoo. */
  orderDate?: string;
  /** yyyyMMdd. */
  purchaseDate?: string;
}

/**
 * Payment inquiry (document 4.3.3, Postman "4.3.4 Payment inquiry"). Call at most once per order from
 * the result page (Payoo blocks IPs that poll). Returns the parsed `ResponseData`
 * (ResponseCode, OrderStatus: 0 paid / 1 pending / 2 shipping / 3 cancel / 4 finished, OrderCash...),
 * or null on any failure. Never marks anything paid by itself.
 * ASSUMPTION: the response SecureHash is SHA512(ChecksumKey + ResponseData), like the request.
 */
export async function getOrderInfo(
  cfg: PayooConfig,
  orderNo: string,
  opts: GetOrderInfoOptions = {},
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<Record<string, unknown> | null> {
  const RequestData = JSON.stringify({
    OrderId: orderNo,
    ShopId: cfg.shopId,
    ...(opts.purchaseDate ? { PurchaseDate: opts.purchaseDate } : {}),
    ...(opts.orderDate ? { OrderDate: opts.orderDate } : {}),
  });
  try {
    const res = await fetchImpl(`${cfg.bizApiUrl.replace(/\/+$/, "")}/GetOrderInfo`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        APIUsername: cfg.apiUsername,
        APIPassword: cfg.apiPassword,
        APISignature: cfg.apiSignature,
      },
      body: JSON.stringify({ RequestData, SecureHash: checksum(RequestData, cfg.checksumKey) }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { ResponseData?: unknown; SecureHash?: unknown };
    if (typeof json.ResponseData !== "string" || typeof json.SecureHash !== "string") return null;
    if (!hashEquals(checksum(json.ResponseData, cfg.checksumKey), json.SecureHash)) return null;
    return JSON.parse(json.ResponseData) as Record<string, unknown>;
  } catch {
    return null;
  }
}
