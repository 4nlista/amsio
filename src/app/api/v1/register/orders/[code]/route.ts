import { NextRequest, NextResponse } from "next/server";
import { getOrder } from "@/lib/xio";
import { badRequest, errorResponse, limit, ORDER_CODE_RE, TOKEN_RE } from "@/lib/register-http";

export const runtime = "nodejs";

export async function GET(req: NextRequest, ctx: { params: Promise<{ code: string }> }) {
  const limited = await limit(req, "order-get", 60);
  if (limited) return limited;
  const { code } = await ctx.params;
  const token = req.nextUrl.searchParams.get("token") ?? "";
  if (!ORDER_CODE_RE.test(code) || !TOKEN_RE.test(token)) {
    return badRequest("invalid_request", "Invalid order link.");
  }
  try {
    return NextResponse.json(await getOrder(code, token), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
