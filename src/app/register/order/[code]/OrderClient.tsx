"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ErrorBanner, Spinner } from "@/components/register/fields";
import PayPanel from "@/components/register/PayPanel";
import { usd, vnd } from "@/components/register/format";

interface Order {
  order_code: string;
  payment_state: "unpaid" | "partial" | "paid";
  amount_due_vnd: number;
  reference_total: number;
  settlement_total: number;
  contact_name: string;
  candidates: { name: string; subjects: string[]; payment_state: string; reference_total: number }[];
}

export default function OrderClient({ code, token }: { code: string; token: string }) {
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!token) {
      setError("This link is incomplete. Please use the full link from your confirmation email.");
      return;
    }
    api<Order>(`/api/v1/register/orders/${encodeURIComponent(code)}?token=${encodeURIComponent(token)}`).then((r) => {
      if (r.ok) setOrder(r.data);
      else setError(r.status === 404 ? "We couldn’t find this registration. Please check the link in your email." : r.message);
    });
  }, [code, token]);

  if (error) return <ErrorBanner>{error}</ErrorBanner>;
  if (!order) return <div className="py-16 text-center"><Spinner label="Loading your registration…" /></div>;

  const paid = order.payment_state === "paid";
  return (
    <div className="space-y-8">
      <div>
        <p className="text-sm text-text-secondary">Order code</p>
        <h1 className="text-3xl font-bold text-navy font-[family-name:var(--font-display)]">{order.order_code}</h1>
        <p className="mt-2 text-sm">
          Status:{" "}
          <b className={paid ? "text-sci-green" : "text-orange"}>
            {paid ? "Paid" : order.payment_state === "partial" ? "Partially paid" : "Awaiting payment"}
          </b>
        </p>
      </div>

      <ul className="divide-y divide-border rounded-2xl border border-border">
        {order.candidates.map((c, i) => (
          <li key={i} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
            <div>
              <p className="font-semibold text-navy">{c.name}</p>
              <p className="text-text-secondary">{c.subjects.join(", ")}</p>
            </div>
            <span className="font-medium">{usd(c.reference_total)}</span>
          </li>
        ))}
      </ul>

      {!paid && (
        <div className="space-y-4 rounded-2xl border border-border bg-bg-subtle p-5">
          <p className="text-sm">
            Amount due: <b>{vnd(order.amount_due_vnd)}</b>{" "}
            <span className="text-text-secondary">(order total {usd(order.reference_total)})</span>
          </p>
          <PayPanel code={code} token={token} defaultEmail="" />
        </div>
      )}
      <Link href="/" className="text-sm font-semibold text-navy underline">
        Back to the AMSIO home page
      </Link>
    </div>
  );
}
