"use client";

import type { ReactNode } from "react";
import type { Country } from "./types";

export const inputCls =
  "w-full rounded-lg border border-border bg-white px-3.5 py-2.5 text-sm text-text-primary placeholder:text-text-secondary/60 " +
  "focus:outline-none focus:ring-2 focus:ring-navy/30 focus:border-navy disabled:bg-bg-subtle";

export function Field({
  label,
  required,
  error,
  hint,
  children,
  className = "",
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label className="block text-sm font-medium text-navy mb-1.5">
        {label}
        {required && <span className="text-orange"> *</span>}
      </label>
      {children}
      {hint && !error && <p className="mt-1 text-xs text-text-secondary">{hint}</p>}
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextInput({
  value,
  onChange,
  type = "text",
  placeholder,
  maxLength = 255,
  autoComplete,
  invalid,
}: {
  value: string;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
  maxLength?: number;
  autoComplete?: string;
  invalid?: boolean;
}) {
  return (
    <input
      type={type}
      value={value}
      maxLength={maxLength}
      placeholder={placeholder}
      autoComplete={autoComplete}
      aria-invalid={invalid || undefined}
      onChange={(e) => onChange(e.target.value)}
      className={`${inputCls} ${invalid ? "border-red-500" : ""}`}
    />
  );
}

export function SelectInput({
  value,
  onChange,
  options,
  placeholder = "Select…",
  invalid,
}: {
  value: string | number | null;
  onChange: (v: string) => void;
  options: readonly (readonly [string | number, string])[];
  placeholder?: string;
  invalid?: boolean;
}) {
  return (
    <select
      value={value ?? ""}
      aria-invalid={invalid || undefined}
      onChange={(e) => onChange(e.target.value)}
      className={`${inputCls} ${invalid ? "border-red-500" : ""}`}
    >
      <option value="">{placeholder}</option>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

export function CountrySelect({
  value,
  onChange,
  countries,
  invalid,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  countries: Country[];
  invalid?: boolean;
}) {
  return (
    <SelectInput
      value={value}
      invalid={invalid}
      placeholder="Select a country…"
      options={countries.map((c) => [c.id, c.name] as const)}
      onChange={(v) => onChange(v ? Number(v) : null)}
    />
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-text-secondary">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-navy/20 border-t-navy" />
      {label}
    </span>
  );
}

export function ErrorBanner({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
      {children}
    </div>
  );
}

export const primaryBtn =
  "inline-flex items-center justify-center rounded-full bg-orange px-6 py-3 text-sm font-semibold text-white shadow-md " +
  "transition hover:bg-orange/90 disabled:cursor-not-allowed disabled:opacity-50";
export const secondaryBtn =
  "inline-flex items-center justify-center rounded-full border border-navy/25 px-6 py-3 text-sm font-semibold text-navy " +
  "transition hover:bg-navy-light disabled:cursor-not-allowed disabled:opacity-50";

/** Small typed fetch wrapper for our own /api/v1/register routes. */
export interface ApiOk<T> { ok: true; data: T }
export interface ApiFail { ok: false; status: number; code: string; message: string; fields?: Record<string, string> }

export async function api<T>(path: string, init?: RequestInit): Promise<ApiOk<T> | ApiFail> {
  try {
    const res = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
    const json = await res.json().catch(() => null);
    if (res.ok) return { ok: true, data: json as T };
    const err = json?.error ?? {};
    return {
      ok: false,
      status: res.status,
      code: err.code ?? "error",
      message: err.message ?? "Something went wrong. Please try again.",
      fields: err.fields,
    };
  } catch {
    return { ok: false, status: 0, code: "network", message: "Network error. Please check your connection and try again." };
  }
}
