/**
 * Laufzeitlimits der gemeinsamen Agenten-Runtime: reine, testbare Regeln ohne Netz- oder Datenbankzugriff.
 * Fachlich führend ist n8n (Data Table „Agent Model Settings“, Spalte maxIterations); das Portal zeigt und pflegt
 * den Wert nur über die Personnel-Fassade (Standalone-Prinzip). null = Standard aus der Master Runtime.
 */
export const MIN_ITERATIONS = 1;
export const MAX_ITERATIONS = 50;
export type AgentLimits = { maxIterations: number | null };
export type AgentLimitsView = AgentLimits & { connectionRevision: string };

const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const exact = (x: unknown, keys: string[]): x is Record<string, unknown> =>
  object(x) && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k));
export const validIterations = (x: unknown): x is number =>
  Number.isSafeInteger(x) && (x as number) >= MIN_ITERATIONS && (x as number) <= MAX_ITERATIONS;

/** Antwort der Fassade auf GET view=agent-limits bzw. publishAgentLimits; alles andere ist ungültig. */
export function parseAgentLimitsView(x: unknown, connectionRevision: string): AgentLimitsView {
  if (!connectionRevision || !exact(x, ["version", "maxIterations", "minIterations", "maxAllowedIterations"]) || x.version !== 1 ||
    x.minIterations !== MIN_ITERATIONS || x.maxAllowedIterations !== MAX_ITERATIONS || (x.maxIterations !== null && !validIterations(x.maxIterations)))
    throw Error("Ungültige Antwort zu den Agentenlimits.");
  return { maxIterations: x.maxIterations as number | null, connectionRevision };
}

/** Änderung aus dem Browser: erwarteter Stand (auch Standard) und ein neuer fester Wert. */
export function readAgentLimitsChange(x: unknown) {
  if (!exact(x, ["connectionRevision", "expected", "changes"]) || typeof x.connectionRevision !== "string" ||
    !x.connectionRevision || x.connectionRevision.length > 128) throw Error("Ungültige Änderungsanfrage.");
  if (!exact(x.expected, ["maxIterations"]) || (x.expected.maxIterations !== null && !validIterations(x.expected.maxIterations)) ||
    !exact(x.changes, ["maxIterations"]) || !validIterations(x.changes.maxIterations)) throw Error("Ungültiges Iterationslimit.");
  return { connectionRevision: x.connectionRevision, expected: { maxIterations: x.expected.maxIterations as number | null }, changes: { maxIterations: x.changes.maxIterations } };
}
