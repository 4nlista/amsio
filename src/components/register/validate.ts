import type { Candidate, Guardian, Program } from "./types";

export type Errors = Record<string, string>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateGuardian(g: Guardian): Errors {
  const e: Errors = {};
  if (!g.name.trim()) e["guardian.name"] = "Please enter the full name.";
  if (!g.email.trim()) e["guardian.email"] = "Please enter an email address.";
  else if (!EMAIL_RE.test(g.email.trim())) e["guardian.email"] = "Please enter a valid email address.";
  if (g.phone.trim() && !/^\+?[0-9 ()\-.]{6,25}$/.test(g.phone.trim()))
    e["guardian.phone"] = "Use the international format, e.g. +65 9123 4567.";
  if (!g.country_id) e["guardian.country_id"] = "Please select the country of residence.";
  if (!g.relationship) e["guardian.relationship"] = "Please select your relationship to the candidate.";
  if (!g.consent) e["guardian.consent"] = "Please agree to the terms and the personal data notice.";
  return e;
}

export function validateCandidate(c: Candidate, program: Program, idx: number): Errors {
  const p = `candidates[${idx}].`;
  const e: Errors = {};
  const req = (k: keyof Candidate, msg: string) => {
    const v = c[k];
    if (v === null || v === "" || (typeof v === "string" && !v.trim())) e[p + k] = msg;
  };
  req("name", "Please enter the full name.");
  req("birthdate", "Please enter the date of birth.");
  if (c.birthdate) {
    const d = new Date(c.birthdate);
    if (Number.isNaN(d.getTime()) || d.getFullYear() < 1990 || d > new Date())
      e[p + "birthdate"] = "Please enter a valid date of birth.";
  }
  req("grade", "Please enter the grade.");
  req("school", "Please enter the school name.");
  req("nationality_country_id", "Please select a country.");
  req("residence_country_id", "Please select a country.");
  req("country_id", "Please select a country.");
  req("street", "Please enter the address.");
  req("city", "Please enter the city.");

  const policy = program.international_identity_policy;
  const type = c.identity_type || (policy === "required" ? "" : "none");
  if (policy === "required" && (!type || type === "none")) {
    e[p + "identity_type"] = "Please select a document type.";
  }
  if (type && type !== "none") {
    if (!c.identity_number.trim()) e[p + "identity_number"] = "Please enter the document number.";
    else if (type === "passport" && !/^[A-Za-z0-9]{5,20}$/.test(c.identity_number.trim()))
      e[p + "identity_number"] = "Passport numbers have 5–20 letters or digits.";
  }

  if (!c.cert_same_address) {
    req("cert_recipient", "Please enter the recipient name.");
    req("cert_street", "Please enter the address.");
    req("cert_city", "Please enter the city.");
    req("cert_country_id", "Please select a country.");
  }

  if (c.schedule_ids.length === 0) e[p + "schedule_ids"] = "Please select at least one subject.";
  else if (program.exam_mode === "both") {
    if (c.schedule_ids.some((id) => c.subject_modes[String(id)] !== "online" && c.subject_modes[String(id)] !== "offline"))
      e[p + "schedule_ids"] = "Please choose Online or Offline for each selected subject.";
  }
  return e;
}

/** Which UI step owns a server-side field error key. */
export function stepForErrorKey(key: string): { step: number; candidate?: number } {
  const m = /^candidates\[(\d+)\]\./.exec(key);
  if (m) return { step: 3, candidate: Number(m[1]) };
  if (key.startsWith("guardian.")) return { step: 2 };
  if (key === "program_id") return { step: 1 };
  return { step: 5 };
}
