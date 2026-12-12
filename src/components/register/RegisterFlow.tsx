"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import CandidateForm from "./CandidateForm";
import PayPanel from "./PayPanel";
import {
  api,
  CountrySelect,
  ErrorBanner,
  Field,
  primaryBtn,
  secondaryBtn,
  SelectInput,
  Spinner,
  TextInput,
} from "./fields";
import { fmtDate, MODE_LABEL, usd, vnd } from "./format";
import {
  emptyCandidate,
  emptyGuardian,
  initialState,
  MAX_CANDIDATES,
  ORDER_KEY,
  RELATIONSHIPS,
  STORAGE_KEY,
  type Candidate,
  type Country,
  type FlowState,
  type OrderRef,
  type Program,
  type Quote,
} from "./types";
import { stepForErrorKey, validateCandidate, validateGuardian, type Errors } from "./validate";

const STEPS = ["Exam", "Parent / guardian", "Candidate", "Candidates", "Review & fees", "Payment", "Complete"];

function ProgressBar({ step }: { step: number }) {
  return (
    <ol className="mb-8 flex items-center gap-1 overflow-x-auto pb-2" aria-label="Registration progress">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const done = n < step;
        const current = n === step;
        return (
          <li key={label} className="flex min-w-fit flex-1 items-center gap-2" aria-current={current ? "step" : undefined}>
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                done ? "bg-navy text-white" : current ? "bg-orange text-white" : "bg-navy-light text-navy/60"
              }`}
            >
              {done ? <Check className="h-4 w-4" /> : n}
            </span>
            <span className={`hidden text-xs font-medium lg:inline ${current ? "text-navy" : "text-navy/50"}`}>{label}</span>
            {n < STEPS.length && <span className={`h-px flex-1 ${done ? "bg-navy" : "bg-border"}`} />}
          </li>
        );
      })}
    </ol>
  );
}

/** Build the order body for X.io. Unknown keys are ignored there, empty ones are noise. */
function candidatePayload(c: Candidate, program: Program) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(c)) {
    if (k === "subject_modes" || v === null || v === "") continue;
    out[k] = v;
  }
  if (program.exam_mode === "both") {
    const modes: Record<string, string> = {};
    for (const id of c.schedule_ids) modes[String(id)] = c.subject_modes[String(id)];
    out.subject_modes = modes;
  }
  return out;
}

export default function RegisterFlow() {
  const [state, setState] = useState<FlowState>(initialState);
  const [hydrated, setHydrated] = useState(false);
  const [programs, setPrograms] = useState<Program[] | null>(null);
  const [countries, setCountries] = useState<Country[]>([]);
  const [loadError, setLoadError] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [banner, setBanner] = useState("");
  const [draft, setDraft] = useState<Candidate>(emptyCandidate);

  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteState, setQuoteState] = useState<"idle" | "loading" | "error">("idle");
  const [submitting, setSubmitting] = useState(false);

  const program = useMemo(() => programs?.find((p) => p.id === state.programId) ?? null, [programs, state.programId]);
  const patch = useCallback((p: Partial<FlowState>) => setState((s) => ({ ...s, ...p })), []);
  const go = useCallback((step: number) => {
    setBanner("");
    setState((s) => ({ ...s, step }));
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  /* restore draft (F5-safe) */
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<FlowState> & { draft?: Candidate };
        if (saved.draft) setDraft({ ...emptyCandidate(), ...saved.draft });
        setState((s) => ({
          ...s,
          ...saved,
          guardian: { ...emptyGuardian(), ...(saved.guardian ?? {}) },
          candidates: (saved.candidates ?? []).map((c) => ({ ...emptyCandidate(), ...c })),
          submitToken: saved.submitToken && saved.submitToken.length >= 16 ? saved.submitToken : s.submitToken,
        }));
      }
    } catch {
      /* ignore corrupt draft */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, draft }));
    } catch {
      /* private mode */
    }
  }, [state, draft, hydrated]);

  /* load programs + countries */
  useEffect(() => {
    let alive = true;
    (async () => {
      const [p, c] = await Promise.all([
        api<{ programs: Program[] }>("/api/v1/register/programs"),
        api<{ countries: Country[] }>("/api/v1/register/countries"),
      ]);
      if (!alive) return;
      if (!p.ok) return setLoadError(p.message);
      if (!c.ok) return setLoadError(c.message);
      setPrograms(p.data.programs);
      setCountries(c.data.countries);
    })();
    return () => {
      alive = false;
    };
  }, []);

  /* once an order exists the data is locked: jump past the editable steps */
  useEffect(() => {
    if (hydrated && state.order && state.step < 6) setState((s) => ({ ...s, step: 6 }));
  }, [hydrated, state.order, state.step]);

  /* a stored exam that is no longer open → back to step 1 */
  useEffect(() => {
    if (programs && state.programId && !state.order && !programs.some((p) => p.id === state.programId)) {
      setState((s) => ({ ...s, programId: null, step: 1 }));
    }
  }, [programs, state.programId, state.order]);

  /* step 5: price quote */
  useEffect(() => {
    if (state.step !== 5 || !program || state.order) return;
    let alive = true;
    setQuoteState("loading");
    setQuote(null);
    api<Quote>("/api/v1/register/quote", {
      method: "POST",
      body: JSON.stringify({
        program_id: program.id,
        candidates: state.candidates.map((c) => ({ schedule_ids: c.schedule_ids })),
      }),
    }).then((r) => {
      if (!alive) return;
      if (r.ok) {
        setQuote(r.data);
        setQuoteState("idle");
      } else {
        setQuoteState("error");
        setBanner(r.message);
      }
    });
    return () => {
      alive = false;
    };
  }, [state.step, state.candidates, program, state.order]);

  /* ── step actions ──────────────────────────────────────────────────────── */

  function chooseProgram(p: Program) {
    patch({ programId: p.id });
    go(2);
  }

  function submitGuardian() {
    const e = validateGuardian(state.guardian);
    setErrors(e);
    if (Object.keys(e).length) return;
    if (state.candidates.length === 0) {
      patch({ editing: null });
      setDraft(emptyCandidate());
      go(3);
    } else go(4);
  }

  function startAdd() {
    setDraft(emptyCandidate());
    setErrors({});
    patch({ editing: null });
    go(3);
  }

  function startEdit(i: number) {
    setDraft(state.candidates[i]);
    setErrors({});
    patch({ editing: i });
    go(3);
  }

  function saveCandidate() {
    if (!program) return;
    const idx = state.editing ?? state.candidates.length;
    const e = validateCandidate(draft, program, idx);
    setErrors(e);
    if (Object.keys(e).length) return;
    const list = [...state.candidates];
    if (state.editing === null) list.push(draft);
    else list[state.editing] = draft;
    patch({ candidates: list, editing: null });
    go(4);
  }

  function removeCandidate(i: number) {
    const list = state.candidates.filter((_, k) => k !== i);
    patch({ candidates: list });
    if (list.length === 0) startAdd();
  }

  async function confirmOrder() {
    if (!program) return;
    setBanner("");
    setSubmitting(true);
    const r = await api<{
      order_code: string;
      access_token: string;
      amount_due_vnd: number;
      reference_total: number;
      reference_currency: string;
      settlement_total: number;
      fx_rate: number;
    }>("/api/v1/register/orders", {
      method: "POST",
      body: JSON.stringify({
        submit_token: state.submitToken,
        program_id: program.id,
        lang: "en",
        guardian: {
          name: state.guardian.name.trim(),
          email: state.guardian.email.trim(),
          phone: state.guardian.phone.trim() || undefined,
          country_id: state.guardian.country_id,
          relationship: state.guardian.relationship,
          consent: state.guardian.consent === true,
        },
        candidates: state.candidates.map((c) => candidatePayload(c, program)),
      }),
    });
    setSubmitting(false);

    if (r.ok) {
      const order: OrderRef = {
        code: r.data.order_code,
        token: r.data.access_token,
        amount_due_vnd: r.data.amount_due_vnd,
        reference_total: r.data.reference_total,
        reference_currency: r.data.reference_currency,
        settlement_total: r.data.settlement_total,
        fx_rate: r.data.fx_rate,
      };
      try {
        sessionStorage.setItem(ORDER_KEY, JSON.stringify({ code: order.code, token: order.token }));
      } catch {
        /* ignore */
      }
      patch({ order });
      go(6);
      return;
    }

    if (r.fields && Object.keys(r.fields).length) {
      // X.io decides: show its messages under the matching inputs and jump to the first one.
      setErrors(r.fields);
      const first = stepForErrorKey(Object.keys(r.fields)[0]);
      setBanner(r.message);
      if (first.candidate !== undefined && state.candidates[first.candidate]) {
        setDraft(state.candidates[first.candidate]);
        patch({ editing: first.candidate });
      }
      go(first.step);
      setBanner(r.message);
      return;
    }
    setBanner(r.message);
  }

  function startOver() {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
      sessionStorage.removeItem(ORDER_KEY);
    } catch {
      /* ignore */
    }
    setState(initialState());
    setErrors({});
    setBanner("");
    setQuote(null);
    window.scrollTo({ top: 0 });
  }

  /* ── render ────────────────────────────────────────────────────────────── */

  if (loadError) {
    return <ErrorBanner>{loadError} Please refresh the page or try again later.</ErrorBanner>;
  }
  if (!hydrated || !programs) {
    return (
      <div className="py-16 text-center">
        <Spinner label="Loading registration…" />
      </div>
    );
  }

  const g = state.guardian;
  const setG = <K extends keyof typeof g>(k: K, v: (typeof g)[K]) => patch({ guardian: { ...g, [k]: v } });

  return (
    <div>
      <ProgressBar step={state.step} />
      {banner && (
        <div className="mb-6">
          <ErrorBanner>{banner}</ErrorBanner>
        </div>
      )}

      {/* 1 ─ choose exam */}
      {state.step === 1 && (
        <section className="space-y-4">
          <h2 className="text-2xl font-bold text-navy font-[family-name:var(--font-display)]">Choose your exam</h2>
          {programs.length === 0 && (
            <div className="rounded-xl border border-border bg-bg-subtle p-6 text-sm text-text-secondary">
              No exams are currently open for international registration. Please check back soon or{" "}
              <Link href="/contact" className="font-semibold text-navy underline">
                contact us
              </Link>
              .
            </div>
          )}
          <div className="grid gap-4">
            {programs.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => chooseProgram(p)}
                className="rounded-2xl border border-border bg-white p-5 text-left transition hover:border-navy hover:shadow-md"
              >
                <p className="text-lg font-bold text-navy">{p.name}</p>
                <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm text-text-secondary sm:grid-cols-3">
                  <div>
                    <dt className="font-medium text-navy">Exam date</dt>
                    <dd>{fmtDate(p.date_event)}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-navy">Register by</dt>
                    <dd>{fmtDate(p.reg_close)}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-navy">Format</dt>
                    <dd>{MODE_LABEL[p.exam_mode] ?? p.exam_mode}</dd>
                  </div>
                </dl>
                <p className="mt-3 text-sm text-text-secondary">
                  Subjects: {[...new Set(p.schedules.map((s) => s.subject_name))].join(", ")}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 2 ─ parent / guardian */}
      {state.step === 2 && program && (
        <section className="space-y-6">
          <h2 className="text-2xl font-bold text-navy font-[family-name:var(--font-display)]">Parent / guardian</h2>
          <p className="text-sm text-text-secondary">
            We will send the confirmation and payment link to this person. Registering for: <b>{program.name}</b>
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" required error={errors["guardian.name"]} className="sm:col-span-2">
              <TextInput value={g.name} onChange={(v) => setG("name", v)} invalid={!!errors["guardian.name"]} autoComplete="name" />
            </Field>
            <Field label="Email" required error={errors["guardian.email"]}>
              <TextInput type="email" value={g.email} onChange={(v) => setG("email", v)} invalid={!!errors["guardian.email"]} autoComplete="email" />
            </Field>
            <Field label="Phone (with country code)" error={errors["guardian.phone"]}>
              <TextInput type="tel" value={g.phone} onChange={(v) => setG("phone", v)} placeholder="+65 9123 4567" maxLength={25} autoComplete="tel" />
            </Field>
            <Field label="Country of residence" required error={errors["guardian.country_id"]}>
              <CountrySelect countries={countries} value={g.country_id} onChange={(v) => setG("country_id", v)} invalid={!!errors["guardian.country_id"]} />
            </Field>
            <Field label="Relationship to the candidate" required error={errors["guardian.relationship"]}>
              <SelectInput value={g.relationship} onChange={(v) => setG("relationship", v)} options={RELATIONSHIPS} invalid={!!errors["guardian.relationship"]} />
            </Field>
          </div>

          {program.international_terms && (
            <details className="rounded-xl border border-border p-4 text-sm">
              <summary className="cursor-pointer font-semibold text-navy">Terms &amp; refund policy for this exam</summary>
              {/* HTML is sanitised by X.io (see API doc §3 /programs). */}
              <div className="article-body mt-3" dangerouslySetInnerHTML={{ __html: program.international_terms }} />
            </details>
          )}
          <div>
            <label className="flex items-start gap-2.5 text-sm text-text-primary">
              <input
                type="checkbox"
                checked={g.consent}
                onChange={(e) => setG("consent", e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-navy"
              />
              <span>
                I agree to the exam terms{program.international_terms ? " above" : ""} and consent to AMSIO processing the
                personal data of the parent / guardian and the candidate(s) for registration and exam administration.
              </span>
            </label>
            {errors["guardian.consent"] && (
              <p role="alert" className="mt-1 text-xs text-red-600">
                {errors["guardian.consent"]}
              </p>
            )}
          </div>
          <div className="flex gap-3">
            <button type="button" className={secondaryBtn} onClick={() => go(1)}>
              Back
            </button>
            <button type="button" className={primaryBtn} onClick={submitGuardian}>
              Continue
            </button>
          </div>
        </section>
      )}

      {/* 3 ─ candidate */}
      {state.step === 3 && program && (
        <section className="space-y-6">
          <h2 className="text-2xl font-bold text-navy font-[family-name:var(--font-display)]">
            Candidate {(state.editing ?? state.candidates.length) + 1}
          </h2>
          <CandidateForm
            program={program}
            countries={countries}
            value={draft}
            idx={state.editing ?? state.candidates.length}
            errors={errors}
            onChange={setDraft}
            onSave={saveCandidate}
            onCancel={() => go(4)}
            canCancel={state.candidates.length > 0}
          />
        </section>
      )}

      {/* 4 ─ candidates list */}
      {state.step === 4 && program && (
        <section className="space-y-6">
          <h2 className="text-2xl font-bold text-navy font-[family-name:var(--font-display)]">Your candidates</h2>
          <ul className="divide-y divide-border rounded-2xl border border-border">
            {state.candidates.map((c, i) => (
              <li key={i} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-semibold text-navy">{c.name}</p>
                  <p className="text-sm text-text-secondary">
                    Grade {c.grade} · {c.school} ·{" "}
                    {[...new Set(c.schedule_ids.map((id) => program.schedules.find((s) => s.schedule_id === id)?.subject_name))]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button type="button" className={secondaryBtn + " !px-4 !py-2"} onClick={() => startEdit(i)}>
                    Edit
                  </button>
                  <button type="button" className={secondaryBtn + " !px-4 !py-2"} onClick={() => removeCandidate(i)}>
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-3">
            <button type="button" className={secondaryBtn} onClick={() => go(2)}>
              Back
            </button>
            <button
              type="button"
              className={secondaryBtn}
              onClick={startAdd}
              disabled={state.candidates.length >= MAX_CANDIDATES}
              title={state.candidates.length >= MAX_CANDIDATES ? `Maximum ${MAX_CANDIDATES} candidates per order` : undefined}
            >
              + Add another candidate
            </button>
            <button type="button" className={primaryBtn} onClick={() => go(5)} disabled={state.candidates.length === 0}>
              Continue to fees
            </button>
          </div>
        </section>
      )}

      {/* 5 ─ review & fees */}
      {state.step === 5 && program && (
        <section className="space-y-6">
          <h2 className="text-2xl font-bold text-navy font-[family-name:var(--font-display)]">Review &amp; fees</h2>
          <div className="rounded-2xl border border-border bg-bg-subtle p-4 text-sm">
            <p>
              <b>{program.name}</b> — {fmtDate(program.date_event)}
            </p>
            <p className="mt-1 text-text-secondary">
              Contact: {g.name} · {g.email}
            </p>
          </div>

          {quoteState === "loading" && <Spinner label="Calculating fees…" />}
          {quote && (
            <>
              <div className="overflow-x-auto rounded-2xl border border-border">
                <table className="w-full text-left text-sm">
                  <thead className="bg-navy-light text-navy">
                    <tr>
                      <th className="px-4 py-3">Candidate / subject</th>
                      <th className="px-4 py-3 text-right">Fee ({quote.reference_currency})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {quote.candidates.map((qc, i) => (
                      <tr key={i} className="align-top">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-navy">{state.candidates[i]?.name}</p>
                          <ul className="mt-1 text-text-secondary">
                            {qc.subjects.map((s) => (
                              <li key={s.subject_id}>
                                {s.name} — {usd(s.reference_price)}
                              </li>
                            ))}
                            {qc.reference_discount > 0 && <li>Discount: −{usd(qc.reference_discount)}</li>}
                          </ul>
                        </td>
                        <td className="px-4 py-3 text-right font-medium">{usd(qc.reference_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-navy/20 bg-bg-subtle">
                      <td className="px-4 py-3 font-bold text-navy">Total</td>
                      <td className="px-4 py-3 text-right text-lg font-bold text-navy">{usd(quote.reference_total)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p className="text-sm text-text-secondary">
                Charged in VND at the rate of 1 {quote.reference_currency} = {new Intl.NumberFormat("en-US").format(quote.fx_rate)}{" "}
                {quote.settlement_currency}. You will pay <b>{vnd(quote.settlement_total)}</b> by card; your bank may show a
                slightly different amount in your own currency.
              </p>
            </>
          )}
          <div className="flex flex-wrap gap-3">
            <button type="button" className={secondaryBtn} onClick={() => go(4)} disabled={submitting}>
              Back
            </button>
            <button type="button" className={primaryBtn} onClick={confirmOrder} disabled={!quote || submitting}>
              {submitting ? <Spinner label="Creating your order…" /> : "Confirm registration"}
            </button>
          </div>
        </section>
      )}

      {/* 6 ─ payment */}
      {state.step === 6 && state.order && (
        <section className="space-y-6">
          <h2 className="text-2xl font-bold text-navy font-[family-name:var(--font-display)]">Payment</h2>
          <div className="rounded-2xl border border-border bg-bg-subtle p-4 text-sm">
            <p>
              Order <b>{state.order.code}</b> has been created. A confirmation email is on its way to <b>{g.email}</b>.
            </p>
            <p className="mt-2">
              Amount due: <b>{usd(state.order.reference_total)}</b>{" "}
              <span className="text-text-secondary">(charged as {vnd(state.order.amount_due_vnd)})</span>
            </p>
          </div>
          <PayPanel
            code={state.order.code}
            token={state.order.token}
            defaultEmail={g.email}
            defaultPhone={g.phone}
            onPayLater={() => {
              patch({ payLater: true });
              go(7);
            }}
          />
        </section>
      )}

      {/* 7 ─ complete */}
      {state.step === 7 && state.order && (
        <CompleteStep order={state.order} payLater={state.payLater} email={g.email} phone={g.phone} onNew={startOver} />
      )}
    </div>
  );
}

function CompleteStep({
  order,
  payLater,
  email,
  phone,
  onNew,
}: {
  order: OrderRef;
  payLater: boolean;
  email: string;
  phone: string;
  onNew: () => void;
}) {
  const [data, setData] = useState<{
    payment_state: string;
    candidates: { name: string; subjects: string[] }[];
  } | null>(null);

  useEffect(() => {
    api<typeof data>(`/api/v1/register/orders/${encodeURIComponent(order.code)}?token=${encodeURIComponent(order.token)}`).then(
      (r) => r.ok && setData(r.data),
    );
  }, [order.code, order.token]);

  const paid = data?.payment_state === "paid";
  return (
    <section className="space-y-6">
      <h2 className="text-2xl font-bold text-navy font-[family-name:var(--font-display)]">
        {paid ? "Registration complete" : "Registration received"}
      </h2>
      <div className="rounded-2xl border border-border p-5">
        <p className="text-sm text-text-secondary">Order code</p>
        <p className="text-2xl font-bold text-navy">{order.code}</p>
        <p className="mt-3 text-sm">
          Payment status:{" "}
          <b className={paid ? "text-sci-green" : "text-orange"}>{data ? (paid ? "Paid" : "Awaiting payment") : "…"}</b>
        </p>
        {data && (
          <ul className="mt-4 list-disc pl-5 text-sm text-text-secondary">
            {data.candidates.map((c, i) => (
              <li key={i}>
                {c.name} — {c.subjects.join(", ")}
              </li>
            ))}
          </ul>
        )}
      </div>
      {payLater && !paid && (
        <div className="space-y-4">
          <p className="text-sm text-text-secondary">
            Your registration is saved. We emailed you a link to come back and pay at any time before registration closes.
            You can also pay right now:
          </p>
          <PayPanel code={order.code} token={order.token} defaultEmail={email} defaultPhone={phone} />
        </div>
      )}
      <button type="button" className={secondaryBtn} onClick={onNew}>
        Start a new registration
      </button>
    </section>
  );
}
