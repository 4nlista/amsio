import { NextRequest, NextResponse } from "next/server";
import { getPrograms } from "@/lib/xio";
import { CACHE_60S, errorResponse, limit } from "@/lib/register-http";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const limited = await limit(req, "programs", 60);
  if (limited) return limited;
  try {
    return NextResponse.json(await getPrograms(), { headers: CACHE_60S });
  } catch (e) {
    return errorResponse(e);
  }
}
