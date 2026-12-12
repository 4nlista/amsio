export const usd = (n: number) => `$${n.toFixed(2)}`;
export const vnd = (n: number) => `${new Intl.NumberFormat("en-US").format(Math.round(n))} VND`;

/** Dates from X.io are UTC ISO strings or YYYY-MM-DD; show them as stable UTC dates. */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "To be announced";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return "To be announced";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

export const MODE_LABEL: Record<string, string> = {
  online: "Online",
  offline: "Offline (on-site)",
  both: "Online or offline",
};
