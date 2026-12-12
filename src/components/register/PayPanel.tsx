"use client";

import { useState } from "react";
import { api, ErrorBanner, Field, primaryBtn, secondaryBtn, Spinner, TextInput } from "./fields";
import { ORDER_KEY } from "./types";

/**
 * "Pay by card" button. The amount is decided by X.io on the server; we only send the
 * order code + access token and the payer's receipt email.
 */
export default function PayPanel({
  code,
  token,
  defaultEmail,
  defaultPhone,
  onPayLater,
}: {
  code: string;
  token: string;
  defaultEmail: string;
  defaultPhone?: string;
  onPayLater?: () => void;
}) {
  const [email, setEmail] = useState(defaultEmail);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pay() {
    setError("");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Please enter a valid email address for the payment receipt.");
      return;
    }
    setBusy(true);
    const r = await api<{ payment_url: string }>(`/api/v1/register/orders/${encodeURIComponent(code)}/pay`, {
      method: "POST",
      body: JSON.stringify({ token, email: email.trim(), phone: defaultPhone ?? "" }),
    });
    if (!r.ok) {
      setBusy(false);
      setError(r.message);
      return;
    }
    try {
      sessionStorage.setItem(ORDER_KEY, JSON.stringify({ code, token }));
    } catch {
      /* storage may be blocked; the result page then falls back to "check your email" */
    }
    window.location.assign(r.data.payment_url);
  }

  return (
    <div className="space-y-4">
      <Field label="Email for the payment receipt" required>
        <TextInput type="email" value={email} onChange={setEmail} autoComplete="email" />
      </Field>
      {error && <ErrorBanner>{error}</ErrorBanner>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={primaryBtn} onClick={pay} disabled={busy}>
          {busy ? <Spinner label="Redirecting to secure payment…" /> : "Pay by card"}
        </button>
        {onPayLater && (
          <button type="button" className={secondaryBtn} onClick={onPayLater} disabled={busy}>
            Pay later
          </button>
        )}
      </div>
      <p className="text-xs text-text-secondary">
        You will be redirected to our payment partner to enter your card details securely. Card numbers never
        reach AMSIO.
      </p>
    </div>
  );
}
