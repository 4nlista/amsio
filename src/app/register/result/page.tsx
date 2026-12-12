import type { Metadata } from "next";
import Navbar from "@/components/layout/Navbar";
import Footer from "@/components/layout/Footer";
import { verifyRedirect } from "@/lib/payoo";
import { getPayooConfig, isMockEnabled } from "@/lib/payoo-env";
import ResultClient from "./ResultClient";

export const metadata: Metadata = {
  title: "Payment result",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * Payoo sends the customer back here. The redirect is NOT proof of payment: it only picks
 * the wording. The order is marked paid solely by the signed IPN → X.io.
 */
export default async function ResultPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const orderNo = one(sp.order_no) ?? "";
  const status = one(sp.status);

  let hint: "success" | "failed" | "unknown" = "unknown";
  if (isMockEnabled() && one(sp.mock) === "1") {
    hint = status === "1" ? "success" : "failed";
  } else {
    try {
      const ok = verifyRedirect(getPayooConfig(), {
        order_no: orderNo,
        token: one(sp.token),
        status,
        checksum: one(sp.checksum),
      });
      if (ok) hint = status === "1" ? "success" : "failed";
    } catch {
      /* not configured → unknown */
    }
  }

  return (
    <>
      <Navbar />
      <main>
        <div className="gradient-hero h-28 md:h-36" aria-hidden />
        <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
          <ResultClient hint={hint} orderNo={/^[A-Za-z0-9_]{1,32}$/.test(orderNo) ? orderNo : ""} />
        </div>
      </main>
      <Footer />
    </>
  );
}
