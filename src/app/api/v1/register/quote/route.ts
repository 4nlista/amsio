import { NextRequest, NextResponse } from "next/server";
import { quote } from "@/lib/xio";
import { badRequest, errorResponse, limit, readJson } from "@/lib/register-http";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const limited = await limit(req, "quote", 30);
  if (limited) return limited;
  const body = await readJson(req);
  if (!body) return badRequest("invalid_json", "Invalid request body.");
  try {
    return NextResponse.json(await quote(body));
  } catch (e) {
    return errorResponse(e);
  }
}
