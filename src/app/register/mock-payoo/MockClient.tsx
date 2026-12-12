"use client";

import { useState } from "react";
import { api, ErrorBanner, primaryBtn, secondaryBtn } from "@/components/register/fields";

export default function MockClient({ orderNo, amount }: { orderNo: string; amount: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(outcome: "success" | "fail") {
    setBusy(true);
    setError("");
    const r = await api<{ ok: boolean; reason: string; redirect: string }>("/api/payment/payoo/mock", {
      method: "POST",
      body: JSON.stringify({ order_no: orderNo, amount: Number(amount), outcome }),
    });
    if (!r.ok) {
      setBusy(false);
      return setError(r.message);
    }
    if (!r.data.ok) setError(`IPN was not acknowledged (${r.data.reason}). Redirecting anyway…`);
    window.location.assign(r.data.redirect);
  }

  return (
    <div className="space-y-5 rounded-2xl border-2 border-dashed border-orange p-6">
      <p className="text-xs font-bold uppercase tracking-wider text-orange">Mock Payoo — development only</p>
      <h1 className="text-2xl font-bold text-navy">Simulated card payment</h1>
      <p className="text-sm text-text-secondary">
        Order <b>{orderNo}</b> · {new Intl.NumberFormat("en-US").format(Number(amount) || 0)} VND
      </p>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <div className="flex gap-3">
        <button className={primaryBtn} disabled={busy} onClick={() => send("success")}>
          Success
        </button>
        <button className={secondaryBtn} disabled={busy} onClick={() => send("fail")}>
          Fail
        </button>
      </div>
    </div>
  );
}
