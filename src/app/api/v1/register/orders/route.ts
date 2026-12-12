import { NextRequest, NextResponse } from "next/server";
import { createOrder } from "@/lib/xio";
import { badRequest, errorResponse, limit, readJson } from "@/lib/register-http";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const limited = await limit(req, "orders", 10);
  if (limited) return limited;
  const body = await readJson(req);
  if (!body) return badRequest("invalid_json", "Invalid request body.");
  try {
    // This site is English-only: force the email language.
    const created = await createOrder({ ...body, lang: "en" });
    // access_token is the customer's own secret for this order; the browser needs it.
    return NextResponse.json(created, { status: created.created ? 201 : 200 });
  } catch (e) {
    return errorResponse(e);
  }
}
