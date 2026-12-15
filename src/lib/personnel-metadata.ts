import type { WorkforceConfig } from "@/lib/workforce-config";
import { shareRead, sharedReadKey } from "@/lib/workforce-gateway";

// Optional metadata, read server-side; never expose raw personnel records to clients.
// Gleichzeitige Leser (Verzeichnis, Teams, Übersicht) teilen sich eine laufende Abfrage.
export function readPersonnelSnapshot(config: WorkforceConfig): Promise<{rows:unknown[];createEnabled:boolean}> {
  return shareRead(sharedReadKey("personnel", config.directoryUrl, config.headerToken), () => fetchPersonnelSnapshot(config));
}

async function fetchPersonnelSnapshot(config: WorkforceConfig): Promise<{rows:unknown[];createEnabled:boolean}> {
  const unavailable={rows:[],createEnabled:false};
  try {
    const url = new URL(config.directoryUrl);
    if (!url.pathname.endsWith("/directory")) return unavailable;
    url.pathname = url.pathname.slice(0, -"/directory".length) + "/personnel";
    const response = await fetch(url, {headers: {"X-Internal-Token": config.headerToken, Accept: "application/json"}, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6000)});
    if (!response.ok) return unavailable;
    const raw = await response.text();
    if (raw.length > 8_000_000) return unavailable;
    const data = JSON.parse(raw);
    if (data?.version !== 1 || !Array.isArray(data.rows) || data.rows.length > 200) return unavailable;
    return {rows:data.rows,createEnabled:data.createEnabled===true&&data.writeEnabled===true&&data.runtimeComposition==="structured"};
  } catch { return unavailable; }
}

export async function readPersonnelRows(config: WorkforceConfig): Promise<unknown[]> {
  return (await readPersonnelSnapshot(config)).rows;
}
