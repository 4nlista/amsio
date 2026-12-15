import "server-only";
import { normalizeIp, parseIpnData, resolvePayooIp, safeProviderReference, verifyIpn, type IpnBody } from "@/lib/payoo";
import { getIpnAllowedIps, getPayooConfig, isMockEnabled } from "@/lib/payoo-env";
import { reportPaymentResult, XioError, type XioPaymentResultInput } from "@/lib/xio";

/** Payoo retries until it receives ReturnCode 0. Anything else = "send it again". */
export type IpnOutcome = { returnCode: number; reason: string };

const REJECT = (reason: string): IpnOutcome => ({ returnCode: -1, reason });

/**
 * Verify a Payoo IPN and forward the result to X.io.
 * Logs only OrderNo / status / outcome — never card data or the whole body.
 */
export async function processIpn(body: IpnBody, sourceIp: string): Promise<IpnOutcome> {
  const cfg = getPayooConfig();

  // Fail closed: the connecting IP must be one of PAYOO_IPN_IPS, and that configured IP (not anything
  // taken from the body) is what the signature is computed with. Mock mode (never on Vercel production)
  // signs with its own loopback IP instead.
  let payooIp: string | null;
  if (isMockEnabled()) {
    payooIp = normalizeIp(sourceIp);
  } else {
    const allowed = getIpnAllowedIps();
    if (allowed.length === 0) {
      console.error("[payoo-ipn] rejected: PAYOO_IPN_IPS is not configured");
      return REJECT("ipn_ips_not_configured");
    }
    payooIp = resolvePayooIp(allowed, sourceIp);
    if (!payooIp) {
      console.warn("[payoo-ipn] rejected: source ip not allowed");
      return REJECT("ip_not_allowed");
    }
  }

  if (!verifyIpn(cfg, body, payooIp)) {
    console.warn("[payoo-ipn] rejected: bad signature");
    return REJECT("bad_signature");
  }

  let data;
  try {
    data = parseIpnData(String(body.ResponseData));
  } catch {
    console.warn("[payoo-ipn] rejected: unparseable ResponseData");
    return REJECT("bad_data");
  }

  if (data.shopId !== cfg.shopId || data.merchantUsername !== cfg.username) {
    console.warn(`[payoo-ipn] rejected: shop/merchant mismatch order=${data.orderNo}`);
    return REJECT("shop_mismatch");
  }
  if (!data.orderNo || (data.paymentStatus !== 0 && data.paymentStatus !== 1)) {
    console.warn(`[payoo-ipn] rejected: bad order/status order=${data.orderNo}`);
    return REJECT("bad_data");
  }

  const success = data.paymentStatus === 1;
  const payload: XioPaymentResultInput = success
    ? {
        status: "success",
        amount_vnd: data.orderCash,
        provider_reference: safeProviderReference(data.payooTransId),
        payment_method: data.paymentMethod,
        card_type: data.cardType,
        purchase_date: data.purchaseDate,
      }
    : {
        status: "failed",
        provider_reference: data.payooTransId ? safeProviderReference(data.payooTransId) : undefined,
        payment_method: data.paymentMethod,
        card_type: data.cardType,
        purchase_date: data.purchaseDate,
      };
  if (success && (!Number.isFinite(data.orderCash) || data.orderCash <= 0 || !data.payooTransId)) {
    console.warn(`[payoo-ipn] rejected: success without amount/reference order=${data.orderNo}`);
    return REJECT("bad_data");
  }

  try {
    const { result } = await reportPaymentResult(data.orderNo, payload);
    console.info(`[payoo-ipn] order=${data.orderNo} status=${payload.status} xio=${result}`);
    if (result === "ok" || result === "already_confirmed") return { returnCode: 0, reason: result };
    // invalid_amount / not_found: do NOT acknowledge; needs a human, Payoo will retry.
    return { returnCode: -2, reason: result };
  } catch (e) {
    const code = e instanceof XioError ? `${e.status}/${e.code}` : "error";
    console.error(`[payoo-ipn] x.io call failed order=${data.orderNo} ${code}`);
    return { returnCode: -3, reason: "xio_unavailable" };
  }
}
