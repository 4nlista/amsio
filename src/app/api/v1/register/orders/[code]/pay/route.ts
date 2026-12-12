import { NextRequest, NextResponse } from "next/server";
import { createPayment, getOrder } from "@/lib/xio";
import { buildOrder, createPaymentLink } from "@/lib/payoo";
import { getPayooConfig, isMockEnabled } from "@/lib/payoo-env";
import { badRequest, errorResponse, limit, ORDER_CODE_RE, readJson, TOKEN_RE } from "@/lib/register-http";

export const runtime = "nodejs";

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

/**
 * Start a card payment. The amount comes from X.io, never from the browser.
 * Body: { token, email?, phone? } — email/phone are only shown to the payer on the Payoo page.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const limited = await limit(req, "pay", 10);
  if (limited) return limited;

  const { code } = await ctx.params;
  const body = await readJson(req, 10_000);
  const token = typeof body?.token === "string" ? body.token : "";
  if (!ORDER_CODE_RE.test(code) || !TOKEN_RE.test(token)) {
    return badRequest("invalid_request", "Invalid order link.");
  }
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const phone = typeof body?.phone === "string" ? body.phone.trim().slice(0, 32) : "";
  if (!EMAIL_RE.test(email)) {
    return badRequest("invalid_email", "Please enter a valid email address for the payment receipt.");
  }

  try {
    const order = await getOrder(code, token); // 404 if code/token mismatch
    if (order.payment_state === "paid") {
      return NextResponse.json(
        { error: { code: "already_paid", message: "This order has already been paid." } },
        { status: 409 },
      );
    }
    const pay = await createPayment(code, token); // amount decided by X.io

    if (isMockEnabled()) {
      const qs = new URLSearchParams({ order_no: pay.txn_ref, amount: String(pay.amount_vnd), code });
      return NextResponse.json({ payment_url: `/register/mock-payoo?${qs}`, mock: true });
    }

    const cfg = getPayooConfig();
    const payooOrder = buildOrder(cfg, {
      orderNo: pay.txn_ref,
      amountVnd: pay.amount_vnd,
      description: `AMSIO International exam registration ${pay.order_code}`,
      customer: { name: order.contact_name || "AMSIO customer", email, phone },
      usd: { amount: pay.reference_amount_usd, exchangeRate: pay.fx_rate },
    });
    const payment_url = await createPaymentLink(cfg, payooOrder);
    return NextResponse.json({ payment_url });
  } catch (e) {
    return errorResponse(e);
  }
}
