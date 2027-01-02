/** Updates aus dem Portal (Entscheidung 2027-01-01): Stand des Update-Dienstes auf dem Server (`ops/update-service.py`).
 * Der Dienst schreibt ihn als Datei ins Datenverzeichnis; das Portal zeigt ihn und legt nur Aufträge ab. */
export type Release = { revision: string; created: string | null };
export type StepId = "backup" | "load" | "restart" | "workflows" | "check";
export type StepState = "waiting" | "running" | "done" | "failed" | "skipped";
/** rolled_back = vorige Version läuft wieder; failed = nichts verändert; incomplete = neue Version läuft, aber nicht alles ist fertig; broken = Portal startet nicht. */
export type RunState = "running" | "success" | "rolled_back" | "failed" | "incomplete" | "broken";
export type UpdateRun = { state: RunState; target: string; by: string; startedAt: string; finishedAt: string | null; message: string | null; steps: { id: StepId; state: StepState }[] };
export type UpdateHistory = { at: string; by: string; result: RunState; release: Release };
export type UpdateState = {
  mode: "full" | "portal"; installed: Release | null; available: Release | null; changes: { title: string; date: string }[];
  checkedAt: string | null; checkError: string | null; pinned: string | null; run: UpdateRun | null; history: UpdateHistory[];
};
export type UpdatePending = { action: "check" | "update"; requestedAt: string };
/** `state: null` = Update-Dienst auf dem Server nicht eingerichtet. */
export type UpdateView = { version: 1; state: UpdateState | null; pending: UpdatePending | null };

export const STEP_LABELS: Record<StepId, string> = { backup: "Datenbank sichern", load: "Neue Version laden", restart: "Portal neu starten", workflows: "Kern-Workflows aktualisieren", check: "Funktionen prüfen" };
export const RESULT_LABELS: Record<RunState, string> = { running: "Läuft", success: "Erfolgreich", rolled_back: "Zurückgesetzt", failed: "Nicht ausgeführt", incomplete: "Unvollständig", broken: "Fehlgeschlagen" };
/** Aufträge, die der Dienst so lange nicht abholt, verfallen (gleicher Wert wie im Dienst). */
export const REQUEST_MAX_AGE_MS = 600_000;
const RUN_STATES = Object.keys(RESULT_LABELS) as RunState[], STEP_IDS = Object.keys(STEP_LABELS) as StepId[], STEP_STATES: StepState[] = ["waiting", "running", "done", "failed", "skipped"];

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max: number) => typeof v === "string" ? v.slice(0, max) : "";
const time = (v: unknown) => typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? v : null;
export const isRevision = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{40}$/.test(v);

function parseRelease(v: unknown): Release | null { return isRecord(v) && isRevision(v.revision) ? { revision: v.revision, created: time(v.created) } : null; }
function parseRun(v: unknown): UpdateRun | null {
  if (!isRecord(v) || !RUN_STATES.includes(v.state as RunState) || !isRevision(v.target) || !time(v.startedAt) || !Array.isArray(v.steps)) return null;
  const steps = v.steps.filter(isRecord).filter(s => STEP_IDS.includes(s.id as StepId) && STEP_STATES.includes(s.state as StepState)).map(s => ({ id: s.id as StepId, state: s.state as StepState }));
  return { state: v.state as RunState, target: v.target, by: text(v.by, 80), startedAt: v.startedAt as string, finishedAt: time(v.finishedAt), message: text(v.message, 400) || null, steps };
}
export function parseUpdateState(v: unknown): UpdateState | null {
  if (!isRecord(v) || v.version !== 1 || (v.mode !== "full" && v.mode !== "portal")) return null;
  return {
    mode: v.mode, installed: parseRelease(v.installed), available: parseRelease(v.available),
    changes: (Array.isArray(v.changes) ? v.changes : []).filter(isRecord).map(c => ({ title: text(c.title, 200), date: time(c.date) ?? "" })).filter(c => c.title).slice(0, 30),
    checkedAt: time(v.checkedAt), checkError: text(v.checkError, 400) || null, pinned: text(v.pinned, 60) || null, run: parseRun(v.run),
    history: (Array.isArray(v.history) ? v.history : []).filter(isRecord).flatMap(h => {
      const release = parseRelease(h.release), at = time(h.at);
      return release && at && RUN_STATES.includes(h.result as RunState) ? [{ at, by: text(h.by, 80), result: h.result as RunState, release }] : [];
    }).slice(0, 10),
  };
}
export function parseUpdateRequest(v: unknown): { action: "check" } | { action: "update"; target: string } | null {
  if (!isRecord(v)) return null;
  if (v.action === "check") return { action: "check" };
  return v.action === "update" && isRevision(v.target) ? { action: "update", target: v.target } : null;
}

export const updateAvailable = (s: UpdateState) => !!s.available && s.available.revision !== s.installed?.revision;
/** Starten: neue Version vorhanden, oder der letzte Lauf blieb unvollständig (der Ablauf ist wiederholbar). */
export const canStartUpdate = (s: UpdateState) => !!s.available && !s.checkError && s.run?.state !== "running" && (updateAvailable(s) || s.run?.state === "incomplete");
/** Ergebnis des letzten Laufs nur zeigen, solange es zur aktuellen Lage gehört. */
export function visibleResult(s: UpdateState, now: number): UpdateRun | null {
  const run = s.run; if (!run || run.state === "running") return null;
  if (run.state === "success") return run.target === s.installed?.revision && !!run.finishedAt && now - Date.parse(run.finishedAt) < 3_600_000 ? run : null;
  if (run.state === "rolled_back" || run.state === "failed") return updateAvailable(s) && run.target === s.available?.revision ? run : null;
  return run;
}
/** Nach einem gelungenen Update startet der Knopf ein neues, statt das letzte zu wiederholen. */
export const startLabel = (result: UpdateRun | null) => result && result.state !== "success" ? "Erneut versuchen" : "Jetzt aktualisieren";
/** Hat der Dienst den Auftrag vom Zeitpunkt `at` schon beantwortet? Er schreibt volle Sekunden. */
export function requestAnswered(s: UpdateState | null, pending: UpdatePending) {
  const since = Math.floor(Date.parse(pending.requestedAt) / 1000) * 1000, seen = pending.action === "check" ? s?.checkedAt : s?.run?.startedAt;
  return !!seen && Date.parse(seen) >= since;
}
/** Antwort auf „Nach Updates suchen“, wenn es nichts Neues gibt: Suche beantwortet, fehlerfrei und kein offener Lauf. */
export const searchFoundNothing = (s: UpdateState | null, search: UpdatePending | null) => !!s && !!search && requestAnswered(s, search)
  && !s.checkError && !updateAvailable(s) && (!s.run || s.run.state === "success" || s.run.state === "rolled_back" || s.run.state === "failed");
