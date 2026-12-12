import { notFound } from "next/navigation";
import { isMockEnabled } from "@/lib/payoo-env";
import MockClient from "./MockClient";

export const metadata = { title: "Mock payment", robots: { index: false, follow: false } };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Stand-in for the Payoo page. 404 unless PAYOO_MODE=mock (and never on Vercel production). */
export default async function MockPayooPage({ searchParams }: { searchParams: Promise<SP> }) {
  if (!isMockEnabled()) notFound();
  const sp = await searchParams;
  return (
    <main className="mx-auto max-w-lg px-4 py-24">
      <MockClient orderNo={one(sp.order_no)} amount={one(sp.amount)} />
    </main>
  );
}
