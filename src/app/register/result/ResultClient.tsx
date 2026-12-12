"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, primaryBtn, secondaryBtn, Spinner } from "@/components/register/fields";
import { ORDER_KEY } from "@/components/register/types";

type Phase = "confirming" | "paid" | "failed" | "pending" | "unknown_order";

const POLL_MS = 3000;
const MAX_POLLS = 20; // ~60 s

export default function ResultClient({ hint, orderNo }: { hint: "success" | "failed" | "unknown"; orderNo: string }) {
  const [phase, setPhase] = useState<Phase>("confirming");
  const [order, setOrder] = useState<{ code: string; token: string } | null>(null);

  useEffect(() => {
    let alive = true;
    let ref: { code: string; token: string } | null = null;
    try {
      ref = JSON.parse(sessionStorage.getItem(ORDER_KEY) ?? "null");
    } catch {
      ref = null;
    }
    if (!ref?.code || !ref?.token) {
      setPhase(hint === "failed" ? "failed" : "unknown_order");
      return;
    }
    setOrder(ref);

    let n = 0;
    const tick = async () => {
      const r = await api<{ payment_state: string }>(
        `/api/v1/register/orders/${encodeURIComponent(ref!.code)}?token=${encodeURIComponent(ref!.token)}`,
      );
      if (!alive) return;
      // Only X.io's own state counts as "paid".
      if (r.ok && r.data.payment_state === "paid") return setPhase("paid");
      if (hint === "failed") return setPhase("failed");
      if (++n >= MAX_POLLS) return setPhase("pending");
      timer = setTimeout(tick, POLL_MS);
    };
    let timer = setTimeout(tick, 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [hint]);

  const orderHref = order ? `/register/order/${encodeURIComponent(order.code)}?token=${encodeURIComponent(order.token)}` : null;

  return (
    <div className="space-y-6 text-center">
      {phase === "confirming" && (
        <>
          <h1 className="text-3xl font-bold text-navy font-[family-name:var(--font-display)]">Confirming your payment…</h1>
          <Spinner label="This usually takes a few seconds. Please do not close this page." />
        </>
      )}
      {phase === "paid" && (
        <>
          <h1 className="text-3xl font-bold text-navy font-[family-name:var(--font-display)]">Payment received — thank you!</h1>
          <p className="text-text-secondary">
            Your registration {order?.code ? <b>{order.code}</b> : null} is confirmed. A confirmation email is on its way.
          </p>
        </>
      )}
      {phase === "failed" && (
        <>
          <h1 className="text-3xl font-bold text-navy font-[family-name:var(--font-display)]">Payment was not completed</h1>
          <p className="text-text-secondary">No money was taken for this attempt. You can try again with the same or another card.</p>
          {orderHref && (
            <Link href={orderHref} className={primaryBtn}>
              Try again
            </Link>
          )}
        </>
      )}
      {phase === "pending" && (
        <>
          <h1 className="text-3xl font-bold text-navy font-[family-name:var(--font-display)]">We’re still confirming your payment</h1>
          <p className="text-text-secondary">
            We’ll email you as soon as it is confirmed. You do not need to pay again — if you were charged, the payment will be
            matched to your registration automatically.
          </p>
          {orderHref && (
            <Link href={orderHref} className={secondaryBtn}>
              View my order
            </Link>
          )}
        </>
      )}
      {phase === "unknown_order" && (
        <>
          <h1 className="text-3xl font-bold text-navy font-[family-name:var(--font-display)]">
            {hint === "success" ? "Thank you — your payment is being processed" : "Payment status"}
          </h1>
          <p className="text-text-secondary">
            We’ll email you once your payment{orderNo ? <> for <b>{orderNo.split("_")[0]}</b></> : null} is confirmed. You can
            also use the link in your confirmation email to check your order at any time.
          </p>
        </>
      )}
      <div>
        <Link href="/" className="text-sm font-semibold text-navy underline">
          Back to the AMSIO home page
        </Link>
      </div>
    </div>
  );
}
