import { NextRequest, NextResponse } from "next/server";
import { processIpn } from "@/lib/payoo-ipn";
import { clientIp, limit } from "@/lib/register-http";
import type { IpnBody } from "@/lib/payoo";

export const runtime = "nodejs";

async function readBody(req: NextRequest): Promise<IpnBody | null> {
  try {
    const type = req.headers.get("content-type") ?? "";
    if (type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")) {
      const f = await req.formData();
      return {
        ResponseData: f.get("ResponseData")?.toString(),
        SecureHash: f.get("SecureHash")?.toString(),
        PayooIP: f.get("PayooIP")?.toString(),
      };
    }
    const text = await req.text();
    if (text.length > 100_000) return null;
    const j = JSON.parse(text);
    return j && typeof j === "object" ? (j as IpnBody) : null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const limited = await limit(req, "ipn", 120);
  if (limited) return NextResponse.json({ ReturnCode: -1 }, { status: 429 });

  const body = await readBody(req);
  if (!body) return NextResponse.json({ ReturnCode: -1 });

  try {
    const out = await processIpn(body, clientIp(req));
    return NextResponse.json({ ReturnCode: out.returnCode });
  } catch (e) {
    console.error("[payoo-ipn] unexpected error:", (e as Error)?.name);
    return NextResponse.json({ ReturnCode: -9 });
  }
}
