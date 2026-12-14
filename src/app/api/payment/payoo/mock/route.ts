import { NextRequest, NextResponse } from "next/server";
import { buildIpnBody } from "@/lib/payoo";
import { getPayooConfig, isMockEnabled } from "@/lib/payoo-env";
import { processIpn } from "@/lib/payoo-ipn";
import { readJson } from "@/lib/register-http";

export const runtime = "nodejs";

/**
 * Mock Payoo: builds a valid, signed IPN and runs it through the same handler as the real
 * /api/payment/payoo/ipn. 404 unless PAYOO_MODE=mock (and never on Vercel production).
 */
export async function POST(req: NextRequest) {
  if (!isMockEnabled()) return new NextResponse("Not found", { status: 404 });

  const body = await readJson(req, 5_000);
  const orderNo = typeof body?.order_no === "string" ? body.order_no : "";
  const amount = Number(body?.amount);
  const outcome = body?.outcome === "fail" ? "fail" : "success";
  if (!/^[A-Za-z0-9_]{1,32}$/.test(orderNo) || !Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: { code: "invalid_request", message: "Bad mock request." } }, { status: 400 });
  }

  const cfg = getPayooConfig();
  const ip = "127.0.0.1";
  const ipn = buildIpnBody(
    cfg,
    {
      // Same shape as Payoo's sample IPN (international card).
      PaymentMethod: "2",
      PurchaseDate: new Date().toISOString().replace(/\D/g, "").slice(0, 14),
      MerchantUsername: cfg.username,
      ShopId: Number(cfg.shopId) || cfg.shopId,
      OrderNo: orderNo,
      OrderCash: Math.round(amount),
      BankName: "VISA",
      CardNumber: "445653******1096",
      CardIssuanceType: 1,
      PaymentStatus: outcome === "success" ? 1 : 0,
      PaymentSource: "VISA",
      PYTransId: `MOCK-${orderNo}`,
      PaymentMethodName: "cc",
    },
    ip,
  );
  const out = await processIpn(ipn, ip);
  return NextResponse.json({
    ok: out.returnCode === 0,
    reason: out.reason,
    redirect: `/register/result?order_no=${encodeURIComponent(orderNo)}&status=${outcome === "success" ? 1 : 0}&mock=1`,
  });
}
