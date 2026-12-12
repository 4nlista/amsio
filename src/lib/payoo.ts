/**
 * Payoo Payment Gateway helpers (Payoo-Hosted, international cards).
 *
 * PURE module: no env access, no `server-only` import, only `node:crypto`.
 * That keeps it unit-testable with `node --test` (see payoo.test.mjs). Callers pass
 * a PayooConfig built by `payoo-env.ts` (which is server-only and reads the env).
 *
 * Unverified assumptions (to confirm on the Payoo sandbox) are marked `ASSUMPTION`.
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

export interface PayooOrder {
  username: string;
  shop_id: string;
  shop_title: string;
  shop_domain: string;
  shop_back_url: string;
  order_no: string;
  order_cash_amount: number;
  order_description: string;
  notify_url: string;
  validity_time: string;
  customer: { name: string; email: string; phone: string };
  jsonresponse: true;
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

/** SHA512(ChecksumKey + data). ASSUMPTION: lowercase hex (compared case-insensitively on input). */
export function checksum(data: string, checksumKey: string): string {
  return sha512Hex(checksumKey + data);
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
    order_cash_amount: input.amountVnd,
    order_description: encodeURIComponent(input.description),
    notify_url: encodeURIComponent(`${site}/api/payment/payoo/ipn`),
    validity_time: formatValidityTime(new Date(now.getTime() + 30 * 60 * 1000)),
    customer: {
      name: input.customer.name,
      email: input.customer.email,
      phone: input.customer.phone ?? "",
    },
    jsonresponse: true,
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
 * ASSUMPTION: `data` is the order serialised as a JSON string. Payoo's docs also show a
 * nested `shops.shop` object example. Isolated here so the sandbox result only changes
 * this one function.
 */
export function packData(order: PayooOrder): string {
  return JSON.stringify(order);
}

/* ── error mapping ───────────────────────────────────────────────────────── */

const ERROR_MESSAGES: Record<string, string> = {
  "400": "The payment request could not be processed. Please try again.",
  "401": "The payment service is not available right now. Please try again later.",
  "403": "The payment service is not available right now. Please try again later.",
  "405": "The payment request could not be processed. Please try again.",
  "407": "The payment request could not be processed. Please try again.",
  "408": "The payment service timed out. Please try again.",
  "410": "This payment link has expired. Please start the payment again.",
  "412": "The payment request could not be processed. Please try again.",
  "413": "The payment request could not be processed. Please try again.",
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
    throw new PayooError("network", mapPayooError(408), `checkout request failed: ${(e as Error).name}`);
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
  PayooIP?: string;
}

/**
 * SecureHash == SHA512(ChecksumKey + ResponseData + PayooIP).
 * ASSUMPTION: PayooIP comes from the body when present, else from the connecting IP.
 */
export function verifyIpn(cfg: PayooConfig, body: IpnBody, sourceIp: string): boolean {
  if (typeof body?.ResponseData !== "string" || typeof body?.SecureHash !== "string") return false;
  const payooIp = typeof body.PayooIP === "string" && body.PayooIP ? body.PayooIP : sourceIp;
  return hashEquals(checksum(body.ResponseData + payooIp, cfg.checksumKey), body.SecureHash);
}

export interface IpnData {
  shopId: string;
  merchantUsername: string;
  orderNo: string;
  /** 1 = success, 0 = failed */
  paymentStatus: number;
  orderCash: number;
  payooTransId: string;
  paymentMethod?: string;
  cardType?: string;
  purchaseDate?: string;
}

/** ASSUMPTION: field names as in the integration brief (ResponseData JSON string). */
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
    merchantUsername: String(raw.MerchantUsername ?? ""),
    orderNo: String(raw.OrderNo ?? ""),
    paymentStatus: Number(raw.PaymentStatus),
    orderCash: Number.isFinite(orderCash) ? Math.round(orderCash) : NaN,
    payooTransId: String(raw.PYTransId ?? raw.PayooTransId ?? ""),
    paymentMethod: str(raw.PaymentMethod),
    cardType: str(raw.CardIssuanceType ?? raw.CardType),
    purchaseDate: str(raw.PurchaseDate),
  };
}

/** Build a valid IPN body (used by mock mode and tests). */
export function buildIpnBody(
  cfg: PayooConfig,
  data: Record<string, unknown>,
  payooIp: string,
): { ResponseData: string; SecureHash: string; PayooIP: string } {
  const ResponseData = JSON.stringify(data);
  return { ResponseData, SecureHash: checksum(ResponseData + payooIp, cfg.checksumKey), PayooIP: payooIp };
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

/**
 * Call at most once per order from the result page (Payoo blocks IPs that poll).
 * ASSUMPTION: RequestData = JSON {ShopID, OrderNo}.
 */
export async function getOrderInfo(
  cfg: PayooConfig,
  orderNo: string,
  fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<Record<string, unknown> | null> {
  const RequestData = JSON.stringify({ ShopID: cfg.shopId, OrderNo: orderNo });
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
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}
