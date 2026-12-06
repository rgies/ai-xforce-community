import {
  chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync,
  renameSync, unlinkSync, writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";

export type DatabaseInput = {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  ssl: boolean;
};

export type PortalConfig = {
  version: 1;
  stage: "pending" | "complete";
  databaseUrl: string;
  authSecret: string;
  adminEmail: string;
  startedAt: string;
  completedAt?: string;
};

const dataDir = () => process.env.PORTAL_DATA_DIR || "/app/data";
const configPath = () => join(dataDir(), "portal-config.json");
const tokenPath = () => join(dataDir(), "setup-token");
const lockPath = () => join(dataDir(), "setup.lock");

export function ensureDataDir() {
  mkdirSync(dataDir(), { recursive: true, mode: 0o700 });
}

export function readPortalConfig(): PortalConfig | null {
  if (!existsSync(configPath())) return null;
  const value: unknown = JSON.parse(readFileSync(configPath(), "utf8"));
  if (!value || typeof value !== "object") throw new Error("Ungültige Portal-Konfiguration");
  const config = value as Partial<PortalConfig>;
  if (config.version !== 1 || !["pending", "complete"].includes(config.stage || "") ||
      typeof config.databaseUrl !== "string" || !config.databaseUrl.startsWith("postgresql://") ||
      typeof config.authSecret !== "string" || config.authSecret.length < 32 ||
      typeof config.adminEmail !== "string" || !config.adminEmail) {
    throw new Error("Ungültige Portal-Konfiguration – kein automatischer Setup-Reset");
  }
  return config as PortalConfig;
}

export function isPortalConfigured() {
  return readPortalConfig()?.stage === "complete";
}

export function savePortalConfig(config: PortalConfig) {
  ensureDataDir();
  const tmp = join(dataDir(), `portal-config.${process.pid}.tmp`);
  writeFileSync(tmp, JSON.stringify(config, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  renameSync(tmp, configPath());
  chmodSync(configPath(), 0o600);
}

export function ensureSetupToken(): string | null {
  if (isPortalConfigured()) return null;
  ensureDataDir();
  if (!existsSync(tokenPath())) {
    const token = randomBytes(32).toString("base64url");
    try {
      writeFileSync(tokenPath(), token + "\n", { mode: 0o600, flag: "wx" });
      console.info("AI-XForce: Setup-Token (nur für Erstinstallation):", token);
      console.info("AI-XForce: Token nur in den Docker-Logs einsehen und nicht weitergeben.");
    } catch (error) {
      if (!(error instanceof Error) || !("code" in error) || error.code !== "EEXIST") throw error;
    }
  }
  return readFileSync(tokenPath(), "utf8").trim();
}

export function validateSetupToken(candidate: unknown): boolean {
  if (typeof candidate !== "string" || !candidate || isPortalConfigured()) return false;
  const expected = ensureSetupToken();
  if (!expected) return false;
  const a = Buffer.from(candidate, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function revokeSetupToken() {
  if (existsSync(tokenPath())) unlinkSync(tokenPath());
}

export async function withSetupLock<T>(run: () => Promise<T>): Promise<T> {
  ensureDataDir();
  let fd: number;
  try {
    fd = openSync(lockPath(), "wx", 0o600);
  } catch {
    throw new Error("Einrichtung läuft bereits oder wurde unterbrochen. Bitte Server-Logs prüfen.");
  }
  try {
    if (isPortalConfigured()) throw new Error("AI-XForce wurde bereits eingerichtet.");
    return await run();
  } finally {
    closeSync(fd);
    unlinkSync(lockPath());
  }
}

export function parseDatabaseInput(value: unknown): DatabaseInput {
  if (!value || typeof value !== "object") throw new Error("Datenbankparameter fehlen.");
  const input = value as Record<string, unknown>;
  const host = String(input.host || "").trim();
  const database = String(input.database || "").trim();
  const username = String(input.username || "").trim();
  const password = input.password;
  const port = Number(input.port ?? 5432);
  if (!host || host.length > 255 || !/^[a-zA-Z0-9.:[\]_-]+$/.test(host) ||
      !database || database.length > 100 || !username || username.length > 100 ||
      typeof password !== "string" || !password || password.length > 1024 ||
      !Number.isInteger(port) || port < 1 || port > 65535 || typeof input.ssl !== "boolean") {
    throw new Error("Ungültige Datenbankparameter.");
  }
  return { host, port, database, username, password, ssl: input.ssl };
}

export function databaseUrl(input: DatabaseInput) {
  const hostname = input.host.includes(":") && !input.host.startsWith("[") ? `[${input.host}]` : input.host;
  const url = new URL(`postgresql://${hostname}:${input.port}/${encodeURIComponent(input.database)}`);
  url.username = input.username;
  url.password = input.password;
  if (input.ssl) url.searchParams.set("sslmode", "require");
  return url.toString();
}

export function validateAdmin(value: unknown) {
  if (!value || typeof value !== "object") throw new Error("Administratorparameter fehlen.");
  const input = value as Record<string, unknown>;
  const name = String(input.name || "").trim();
  const email = String(input.email || "").trim().toLowerCase();
  const password = input.password;
  if (name.length < 2 || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      email.length > 254 || typeof password !== "string" || password.length < 12 || password.length > 128) {
    throw new Error("Name, gültige E-Mail und Passwort (12–128 Zeichen) sind erforderlich.");
  }
  return { name, email, password };
}
