import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { checkRateLimitAsync } from "@/lib/rate-limit";
import { XioError } from "@/lib/xio";
import { PayooError } from "@/lib/payoo";

export function clientIp(req: NextRequest): string {
  return (
    req.headers.get("x-real-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/** Returns a 429 response when the caller is over the limit, else null. */
export async function limit(
  req: NextRequest,
  name: string,
  max: number,
  windowMs = 60_000,
): Promise<NextResponse | null> {
  const ok = await checkRateLimitAsync(`reg:${name}:${clientIp(req)}`, max, windowMs);
  return ok
    ? null
    : NextResponse.json(
        { error: { code: "rate_limited", message: "Too many requests. Please wait a moment and try again." } },
        { status: 429 },
      );
}

/** Map any thrown error to a safe JSON response. Never leaks upstream details or tokens. */
export function errorResponse(e: unknown): NextResponse {
  if (e instanceof XioError) {
    return NextResponse.json(
      { error: { code: e.code, message: e.message, ...(e.fields ? { fields: e.fields } : {}) } },
      { status: e.status >= 400 && e.status < 600 ? e.status : 502 },
    );
  }
  if (e instanceof PayooError) {
    return NextResponse.json({ error: { code: e.code, message: e.publicMessage } }, { status: 502 });
  }
  console.error("[register] unexpected error:", (e as Error)?.name);
  return NextResponse.json(
    { error: { code: "internal_error", message: "Something went wrong. Please try again." } },
    { status: 500 },
  );
}

export function badRequest(code: string, message: string): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status: 400 });
}

/** Read a JSON object body with a size cap. Returns null when invalid. */
export async function readJson(req: NextRequest, maxBytes = 200_000): Promise<Record<string, unknown> | null> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) return null;
  try {
    const text = await req.text();
    if (text.length > maxBytes) return null;
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export const ORDER_CODE_RE = /^[A-Za-z0-9_-]{4,64}$/;
export const TOKEN_RE = /^[A-Za-z0-9_\-.~]{8,256}$/;

export const CACHE_60S = { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" };
