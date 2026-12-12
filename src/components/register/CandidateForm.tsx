"use client";

import { useMemo } from "react";
import { CountrySelect, Field, primaryBtn, secondaryBtn, SelectInput, TextInput } from "./fields";
import { fmtDate, usd } from "./format";
import { IDENTITY_TYPES, type Candidate, type Country, type Program } from "./types";

export default function CandidateForm({
  program,
  countries,
  value,
  idx,
  errors,
  onChange,
  onSave,
  onCancel,
  canCancel,
}: {
  program: Program;
  countries: Country[];
  value: Candidate;
  idx: number;
  errors: Record<string, string>;
  onChange: (c: Candidate) => void;
  onSave: () => void;
  onCancel: () => void;
  canCancel: boolean;
}) {
  const key = (k: string) => `candidates[${idx}].${k}`;
  const err = (k: string) => errors[key(k)];
  const set = <K extends keyof Candidate>(k: K, v: Candidate[K]) => onChange({ ...value, [k]: v });

  const policy = program.international_identity_policy;
  const idRequired = policy === "required";
  const idHidden = policy === "not_required";
  const hasIdType = !!value.identity_type && value.identity_type !== "none";

  // Group schedules by subject (a subject with several rounds is billed once).
  const subjects = useMemo(() => {
    const map = new Map<number, { name: string; rows: typeof program.schedules }>();
    for (const s of program.schedules) {
      const g = map.get(s.subject_id) ?? { name: s.subject_name, rows: [] };
      g.rows.push(s);
      map.set(s.subject_id, g);
    }
    return [...map.entries()];
  }, [program]);

  function toggleSchedule(id: number, on: boolean) {
    const ids = on ? [...value.schedule_ids, id] : value.schedule_ids.filter((x) => x !== id);
    const modes = { ...value.subject_modes };
    if (!on) delete modes[String(id)];
    else if (program.exam_mode === "online" || program.exam_mode === "offline") modes[String(id)] = program.exam_mode;
    onChange({ ...value, schedule_ids: ids, subject_modes: modes });
  }

  function setMode(id: number, mode: "online" | "offline") {
    set("subject_modes", { ...value.subject_modes, [String(id)]: mode });
  }

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <h3 className="text-lg font-bold text-navy font-[family-name:var(--font-display)]">Candidate details</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required error={err("name")} className="sm:col-span-2">
            <TextInput value={value.name} onChange={(v) => set("name", v)} invalid={!!err("name")} autoComplete="off" />
          </Field>
          <Field label="Gender" error={err("gender")}>
            <SelectInput
              value={value.gender}
              onChange={(v) => set("gender", v)}
              options={[["male", "Male"], ["female", "Female"]]}
            />
          </Field>
          <Field label="Date of birth" required error={err("birthdate")}>
            <TextInput type="date" value={value.birthdate} onChange={(v) => set("birthdate", v)} invalid={!!err("birthdate")} />
          </Field>
          <Field label="Grade" required error={err("grade")}>
            <TextInput value={value.grade} onChange={(v) => set("grade", v)} invalid={!!err("grade")} maxLength={20} placeholder="e.g. 5" />
          </Field>
          <Field label="School" required error={err("school")}>
            <TextInput value={value.school} onChange={(v) => set("school", v)} invalid={!!err("school")} />
          </Field>
          <Field label="School country" error={err("school_country_id")}>
            <CountrySelect countries={countries} value={value.school_country_id} onChange={(v) => set("school_country_id", v)} />
          </Field>
          <Field label="School city" error={err("school_city")}>
            <TextInput value={value.school_city} onChange={(v) => set("school_city", v)} />
          </Field>
          <Field label="Nationality" required error={err("nationality_country_id")}>
            <CountrySelect countries={countries} value={value.nationality_country_id} onChange={(v) => set("nationality_country_id", v)} invalid={!!err("nationality_country_id")} />
          </Field>
          <Field label="Country of residence" required error={err("residence_country_id")}>
            <CountrySelect countries={countries} value={value.residence_country_id} onChange={(v) => set("residence_country_id", v)} invalid={!!err("residence_country_id")} />
          </Field>
        </div>
      </section>

      <section className="space-y-4">
        <h3 className="text-lg font-bold text-navy font-[family-name:var(--font-display)]">Home address</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Country" required error={err("country_id")}>
            <CountrySelect countries={countries} value={value.country_id} onChange={(v) => set("country_id", v)} invalid={!!err("country_id")} />
          </Field>
          <Field label="City" required error={err("city")}>
            <TextInput value={value.city} onChange={(v) => set("city", v)} invalid={!!err("city")} />
          </Field>
          <Field label="Street address" required error={err("street")} className="sm:col-span-2">
            <TextInput value={value.street} onChange={(v) => set("street", v)} invalid={!!err("street")} autoComplete="off" />
          </Field>
          <Field label="Address line 2" error={err("street2")} className="sm:col-span-2">
            <TextInput value={value.street2} onChange={(v) => set("street2", v)} />
          </Field>
          <Field label="State / province" error={err("state_name")}>
            <TextInput value={value.state_name} onChange={(v) => set("state_name", v)} />
          </Field>
          <Field label="ZIP / postal code" error={err("zip_code")}>
            <TextInput value={value.zip_code} onChange={(v) => set("zip_code", v)} maxLength={20} />
          </Field>
        </div>
      </section>

      {!idHidden && (
        <section className="space-y-4">
          <h3 className="text-lg font-bold text-navy font-[family-name:var(--font-display)]">Identity document</h3>
          <p className="text-sm text-text-secondary">
            {idRequired
              ? "An identity document is required for this exam."
              : "Optional now — we may ask for it before the exam date."}
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Document type" required={idRequired} error={err("identity_type")}>
              <SelectInput
                value={value.identity_type}
                onChange={(v) => set("identity_type", v)}
                options={IDENTITY_TYPES}
                invalid={!!err("identity_type")}
              />
            </Field>
            {hasIdType && (
              <>
                <Field label="Document number" required error={err("identity_number")}>
                  <TextInput value={value.identity_number} onChange={(v) => set("identity_number", v)} invalid={!!err("identity_number")} autoComplete="off" />
                </Field>
                <Field label="Issuing country" error={err("identity_issuing_country_id")}>
                  <CountrySelect countries={countries} value={value.identity_issuing_country_id} onChange={(v) => set("identity_issuing_country_id", v)} />
                </Field>
              </>
            )}
          </div>
        </section>
      )}

      <section className="space-y-4">
        <h3 className="text-lg font-bold text-navy font-[family-name:var(--font-display)]">Certificate delivery</h3>
        <label className="flex items-center gap-2.5 text-sm text-text-primary">
          <input
            type="checkbox"
            checked={value.cert_same_address}
            onChange={(e) => set("cert_same_address", e.target.checked)}
            className="h-4 w-4 accent-navy"
          />
          Send the certificate to the home address above
        </label>
        {!value.cert_same_address && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Recipient name" required error={err("cert_recipient")} className="sm:col-span-2">
              <TextInput value={value.cert_recipient} onChange={(v) => set("cert_recipient", v)} invalid={!!err("cert_recipient")} />
            </Field>
            <Field label="Country" required error={err("cert_country_id")}>
              <CountrySelect countries={countries} value={value.cert_country_id} onChange={(v) => set("cert_country_id", v)} invalid={!!err("cert_country_id")} />
            </Field>
            <Field label="City" required error={err("cert_city")}>
              <TextInput value={value.cert_city} onChange={(v) => set("cert_city", v)} invalid={!!err("cert_city")} />
            </Field>
            <Field label="Street address" required error={err("cert_street")} className="sm:col-span-2">
              <TextInput value={value.cert_street} onChange={(v) => set("cert_street", v)} invalid={!!err("cert_street")} />
            </Field>
            <Field label="Address line 2" className="sm:col-span-2">
              <TextInput value={value.cert_street2} onChange={(v) => set("cert_street2", v)} />
            </Field>
            <Field label="State / province">
              <TextInput value={value.cert_state_name} onChange={(v) => set("cert_state_name", v)} />
            </Field>
            <Field label="ZIP / postal code">
              <TextInput value={value.cert_zip} onChange={(v) => set("cert_zip", v)} maxLength={20} />
            </Field>
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h3 className="text-lg font-bold text-navy font-[family-name:var(--font-display)]">Subjects</h3>
        <div className="space-y-3">
          {subjects.map(([subjectId, g]) => (
            <div key={subjectId} className="rounded-xl border border-border p-4">
              <p className="font-semibold text-navy">{g.name}</p>
              <div className="mt-2 space-y-2">
                {g.rows.map((s) => {
                  const checked = value.schedule_ids.includes(s.schedule_id);
                  const label =
                    [s.round_name, s.date_start ? fmtDate(s.date_start) : null].filter(Boolean).join(" · ") || "Registration";
                  return (
                    <div key={s.schedule_id} className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <label className={`flex items-center gap-2.5 text-sm ${s.selectable ? "" : "opacity-60"}`}>
                        <input
                          type="checkbox"
                          disabled={!s.selectable}
                          checked={checked}
                          onChange={(e) => toggleSchedule(s.schedule_id, e.target.checked)}
                          className="h-4 w-4 accent-navy"
                        />
                        {label}
                        <span className="text-text-secondary">
                          {s.selectable && s.reference_price !== null ? `— ${usd(s.reference_price)}` : "— Fee being updated"}
                        </span>
                      </label>
                      {checked && program.exam_mode === "both" && (
                        <select
                          aria-label={`Exam format for ${g.name}`}
                          value={value.subject_modes[String(s.schedule_id)] ?? ""}
                          onChange={(e) => setMode(s.schedule_id, e.target.value as "online" | "offline")}
                          className="rounded-lg border border-border bg-white px-2.5 py-1.5 text-sm"
                        >
                          <option value="">Choose format…</option>
                          <option value="online">Online</option>
                          <option value="offline">Offline (on-site)</option>
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        {err("schedule_ids") && (
          <p role="alert" className="text-xs text-red-600">
            {err("schedule_ids")}
          </p>
        )}
      </section>

      <div className="flex flex-wrap gap-3">
        <button type="button" className={primaryBtn} onClick={onSave}>
          Save candidate
        </button>
        {canCancel && (
          <button type="button" className={secondaryBtn} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
