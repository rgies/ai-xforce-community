import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureDataDir } from "@/lib/setup-config";
import { readResetMailConfig, validMailConfig, type PortalMailConfig } from "@/lib/reset-mail";
export { mergePassword } from "@/lib/reset-mail";

/** Systemkonto des Portals (Passwort vergessen, Testmail). Liegt wie die Workforce-Verbindung im
 *  Portal-Datenverzeichnis (Rechte 600), damit Anmeldung und Reset ohne n8n funktionieren. */
type Stored = PortalMailConfig & { version: 1; checkedAt: string; updatedAt: string };
export type PortalMailSource = "portal" | "env" | "none";
export type PortalMailStatus = {
  version: 1; source: PortalMailSource; host: string; port: number; user: string; from: string; fromName: string;
  checkedAt: string | null;
};

const path = () => join(process.env.PORTAL_DATA_DIR || "/app/data", "mail-config.json");

function readStored(): Stored | null {
  if (!existsSync(path())) return null;
  try {
    const v = JSON.parse(readFileSync(path(), "utf8")) as Partial<Stored>;
    const config = v?.version === 1 ? validMailConfig(v) : null;
    return config && typeof v.checkedAt === "string" && typeof v.updatedAt === "string"
      ? { ...config, version: 1, checkedAt: v.checkedAt, updatedAt: v.updatedAt } : null;
  } catch { return null; }
}

/** Wirksamer Zugang: Portal-Speicher vor `SMTP_*` der Server-Umgebung. */
export function resolvePortalMailConfig(): { source: PortalMailSource; config: PortalMailConfig | null; checkedAt: string | null } {
  const stored = readStored();
  if (stored) return { source: "portal", config: stored, checkedAt: stored.checkedAt };
  const env = readResetMailConfig();
  return env ? { source: "env", config: env, checkedAt: null } : { source: "none", config: null, checkedAt: null };
}

/** Status für das Portal – nie das Passwort. */
export function portalMailStatus(): PortalMailStatus {
  const { source, config, checkedAt } = resolvePortalMailConfig();
  return { version: 1, source, host: config?.host ?? "", port: config?.port ?? 587, user: config?.user ?? "",
    from: config?.from ?? "", fromName: config?.fromName ?? "AI-XForce", checkedAt };
}

export function savePortalMailConfig(config: PortalMailConfig, checkedAt: string) {
  ensureDataDir();
  const tmp = path() + "." + process.pid + ".tmp";
  const stored: Stored = { version: 1, ...config, checkedAt, updatedAt: new Date().toISOString() };
  writeFileSync(tmp, JSON.stringify(stored, null, 2) + "\n", { mode: 0o600 });
  renameSync(tmp, path());
  chmodSync(path(), 0o600);
}
