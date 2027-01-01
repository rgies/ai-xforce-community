import { closeSync, constants, openSync, readFileSync, readSync, fstatSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseUpdateState, REQUEST_MAX_AGE_MS, type UpdatePending, type UpdateState } from "@/lib/system-update";

/** Austausch mit dem Update-Dienst über zwei Dateien im Datenverzeichnis; kein Zugriff auf Docker oder Server. */
const file = (name: string) => join(process.env.PORTAL_DATA_DIR || "/app/data", name);
const REQUEST = "update-request.json", STATUS = "update-status.json";

export function readUpdateState(): UpdateState | null {
  let fd: number;
  try { fd = openSync(file(STATUS), constants.O_RDONLY | constants.O_NOFOLLOW); } catch { return null; }
  try {
    const size = fstatSync(fd).size; if (size > 200_000) return null;
    const buffer = Buffer.alloc(size); readSync(fd, buffer, 0, size, 0);
    return parseUpdateState(JSON.parse(buffer.toString("utf8")));
  } catch { return null; } finally { closeSync(fd); }
}
/** Noch nicht abgeholter Auftrag; verfallene zählen nicht. */
export function readUpdatePending(now = Date.now()): UpdatePending | null {
  try {
    const v = JSON.parse(readFileSync(file(REQUEST), "utf8")), age = now - Date.parse(v.requestedAt);
    return (v.action === "check" || v.action === "update") && age >= -60_000 && age <= REQUEST_MAX_AGE_MS ? { action: v.action, requestedAt: v.requestedAt } : null;
  } catch { return null; }
}
export function writeUpdateRequest(request: { action: "check" } | { action: "update"; target: string; requestedBy: string }): UpdatePending {
  const requestedAt = new Date().toISOString(), temp = file(`${REQUEST}.${process.pid}.${Date.now()}.tmp`);
  writeFileSync(temp, JSON.stringify({ version: 1, ...request, requestedAt }), { mode: 0o600, flag: "wx" });
  renameSync(temp, file(REQUEST)); // vollständig sichtbar oder gar nicht: der Dienst reagiert sofort auf die Datei
  return { action: request.action, requestedAt };
}
