import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureDataDir } from "@/lib/setup-config";
import { normalizeN8nBaseUrl, safeN8nMainUrl } from "@/lib/n8n-links";

export type WorkforceConfig = {
  version: 2;
  directoryUrl: string;
  n8nMainUrl?: string;
  headerToken: string;
  updatedAt: string;
};

const configPath = () => join(process.env.PORTAL_DATA_DIR || "/app/data", "workforce-config.json");

export function readWorkforceConfig(): WorkforceConfig | null {
  if (!existsSync(configPath())) return null;
  const data: unknown = JSON.parse(readFileSync(configPath(), "utf8"));
  if (!data || typeof data !== "object") throw new Error("Ungültige Workforce-Konfiguration.");
  const value = data as {
    version?: number;
    directoryUrl?: unknown;
    n8nMainUrl?: unknown;
    headerToken?: unknown;
    updatedAt?: unknown;
  };
  // Eine alte technische n8n-REST-Konfiguration wird absichtlich nicht übernommen.
  // Beim Speichern ersetzt die neue Konfiguration auch den bisherigen API-Schlüssel.
  if (value.version === 1) return null;
  if (value.version !== 2 || typeof value.directoryUrl !== "string" ||
      typeof value.headerToken !== "string" || !value.headerToken ||
      typeof value.updatedAt !== "string") {
    throw new Error("Ungültige Workforce-Konfiguration.");
  }
  return { ...(value as WorkforceConfig), n8nMainUrl: safeN8nMainUrl(value.n8nMainUrl) };
}

function validateDirectoryUrl(candidate: unknown): string {
  if (typeof candidate !== "string" || candidate.length > 512) {
    throw new Error("Webhook-Adresse fehlt oder ist ungültig.");
  }
  let url: URL;
  try { url = new URL(candidate.trim()); }
  catch { throw new Error("Webhook-Adresse ist keine gültige URL."); }
  if (url.username || url.password || url.search || url.hash ||
      !url.pathname.includes("/webhook/") || !url.pathname.split("/webhook/").pop()) {
    throw new Error("Bitte die vollständige n8n-Produktions-Webhook-Adresse ohne Parameter angeben.");
  }
  const host = url.hostname.toLowerCase();
  const ip = host.split(".").map(Number);
  const privateIp = ip.length === 4 && ip.every(x => Number.isInteger(x) && x >= 0 && x <= 255) &&
    (ip[0] === 10 || ip[0] === 127 || (ip[0] === 192 && ip[1] === 168) ||
     (ip[0] === 172 && ip[1] >= 16 && ip[1] <= 31));
  const internalName = !host.includes(".") || host.endsWith(".internal") ||
    host.endsWith(".local") || host.endsWith(".docker");
  if (url.protocol !== "https:" && !(url.protocol === "http:" && (privateIp || internalName))) {
    throw new Error("HTTP ist nur für interne Docker-/Privatnetz-Adressen erlaubt; sonst HTTPS verwenden.");
  }
  return url.toString();
}

export function parseWorkforceConfig(input: unknown, current: WorkforceConfig | null): WorkforceConfig {
  if (!input || typeof input !== "object") throw new Error("Konfigurationsdaten fehlen.");
  const x = input as Record<string, unknown>;
  // Legacy API clients and v2 files remain compatible. The main URL is a
  // separate browser destination; changing it must not change an internal gateway.
  const n8nMainUrl = x.n8nMainUrl === undefined ? safeN8nMainUrl(current?.n8nMainUrl) :
    x.n8nMainUrl === "" ? "" : normalizeN8nBaseUrl(x.n8nMainUrl);
  const directoryUrl = validateDirectoryUrl(x.directoryUrl);
  if (typeof x.headerToken !== "string" || x.headerToken.length > 4096) {
    throw new Error("Ungültiger Header-Token.");
  }
  const headerToken = x.headerToken.trim() || current?.headerToken || "";
  if (headerToken.length < 12 || /\s/.test(headerToken)) {
    throw new Error("Der n8n-Webhook benötigt einen gültigen Header-Token.");
  }
  return { version: 2, directoryUrl, n8nMainUrl, headerToken, updatedAt: new Date().toISOString() };
}

export function saveWorkforceConfig(config: WorkforceConfig) {
  ensureDataDir();
  const tmp = join(process.env.PORTAL_DATA_DIR || "/app/data",
    "workforce-config." + process.pid + "." + Date.now() + ".tmp");
  writeFileSync(tmp, JSON.stringify(config, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  renameSync(tmp, configPath());
  chmodSync(configPath(), 0o600);
}

export function publicWorkforceConfig(config: WorkforceConfig | null) {
  return {
    n8nMainUrl: safeN8nMainUrl(config?.n8nMainUrl),
    configured: Boolean(config),
    directoryUrl: config?.directoryUrl || "",
    hasToken: Boolean(config?.headerToken),
    updatedAt: config?.updatedAt || null,
  };
}
