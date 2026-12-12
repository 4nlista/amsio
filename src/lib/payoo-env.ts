import "server-only";
import type { PayooConfig } from "./payoo";

export type PayooMode = "sandbox" | "production" | "mock";

export function getPayooMode(): PayooMode {
  const m = (process.env.PAYOO_MODE ?? "").toLowerCase();
  if (m === "mock" || m === "production" || m === "sandbox") return m;
  return "sandbox";
}

/** Mock mode is never allowed on production deployments, whatever PAYOO_MODE says. */
export function isMockEnabled(): boolean {
  return getPayooMode() === "mock" && process.env.VERCEL_ENV !== "production";
}

export function getSiteUrl(): string {
  return (process.env.SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}

export function getPayooConfig(): PayooConfig {
  const mock = getPayooMode() === "mock";
  const env = (k: string, fallback = "") => process.env[k] ?? fallback;
  const cfg: PayooConfig = {
    username: env("PAYOO_USERNAME", mock ? "mock_user" : ""),
    shopId: env("PAYOO_SHOP_ID", mock ? "0000" : ""),
    shopTitle: env("PAYOO_SHOP_TITLE", mock ? "AMSIO (mock)" : ""),
    checksumKey: env("PAYOO_CHECKSUM_KEY"),
    siteUrl: getSiteUrl(),
    baseUrl: env("PAYOO_BASE_URL", "https://newsandbox.payoo.ai/v2"),
    bizApiUrl: env("PAYOO_BIZ_API_URL", "https://biz-sb.payoo.ai/BusinessRestAPI.svc"),
    apiUsername: env("PAYOO_API_USERNAME"),
    apiPassword: env("PAYOO_API_PASSWORD"),
    apiSignature: env("PAYOO_API_SIGNATURE"),
    showUsd: env("PAYOO_SHOW_USD") === "1",
  };
  if (!cfg.checksumKey) throw new Error("PAYOO_CHECKSUM_KEY is not set");
  return cfg;
}

/** Allow-list of Payoo IPN source IPs. Empty = no IP restriction. */
export function getIpnAllowedIps(): string[] {
  return (process.env.PAYOO_IPN_IPS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
