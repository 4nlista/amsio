import { NextRequest, NextResponse } from "next/server";
import { getCountries } from "@/lib/xio";
import { CACHE_60S, errorResponse, limit } from "@/lib/register-http";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const limited = await limit(req, "countries", 60);
  if (limited) return limited;
  try {
    return NextResponse.json(await getCountries(), { headers: CACHE_60S });
  } catch (e) {
    return errorResponse(e);
  }
}
