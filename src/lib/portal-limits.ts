import { portalDataPool } from "@/lib/chat-store";
import { LIMIT_KINDS, limitViolation, mergeStoredLimits, sameLimits, type LimitKind, type PortalLimits } from "@/lib/portal-limits-policy";

/** Reine Portaldaten im Schema ai_portal. n8n liest oder benötigt sie nicht (Standalone-Prinzip). */
let ready: Promise<void> | null = null;
async function ensureLimitsSchema() {
  if (!ready) ready = portalDataPool().query(`CREATE TABLE IF NOT EXISTS ai_portal.portal_limits (
    kind TEXT PRIMARY KEY,
    max_count INTEGER NOT NULL CHECK (max_count >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`).then(() => {}).catch(error => { ready = null; throw error; });
  await ready;
}

export async function readPortalLimits(): Promise<PortalLimits> {
  await ensureLimitsSchema();
  const result = await portalDataPool().query("SELECT kind, max_count FROM ai_portal.portal_limits");
  return mergeStoredLimits(result.rows);
}

/** Speichert nur, wenn der gelesene Stand noch aktuell ist; false bei Versionskonflikt. */
export async function savePortalLimits(expected: PortalLimits, changes: PortalLimits): Promise<boolean> {
  await ensureLimitsSchema();
  const client = await portalDataPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("LOCK TABLE ai_portal.portal_limits IN EXCLUSIVE MODE");
    const current = mergeStoredLimits((await client.query("SELECT kind, max_count FROM ai_portal.portal_limits")).rows);
    if (!sameLimits(current, expected)) { await client.query("ROLLBACK"); return false; }
    for (const kind of LIMIT_KINDS)
      await client.query(`INSERT INTO ai_portal.portal_limits(kind,max_count) VALUES ($1,$2)
        ON CONFLICT(kind) DO UPDATE SET max_count=EXCLUDED.max_count, updated_at=NOW()`, [kind, changes[kind]]);
    await client.query("COMMIT");
    return true;
  } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
}

/** Prüft vor einer Anlage im Portal; liefert die Fehlermeldung oder null. */
export async function checkPortalLimit(kind: LimitKind, current: number): Promise<string | null> {
  return limitViolation(kind, current, await readPortalLimits());
}
