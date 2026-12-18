/** Mengenlimits der Installation: reine, testbare Regeln ohne Datenbank- oder n8n-Zugriff. */
export const LIMIT_KINDS = ["teams", "agents", "stakeholders", "experts", "skills", "users", "plugins"] as const;
export type LimitKind = typeof LIMIT_KINDS[number];
export type PortalLimits = Record<LimitKind, number>;

export const DEFAULT_LIMITS: PortalLimits = { teams: 5, agents: 10, stakeholders: 5, experts: 5, skills: 10, users: 10, plugins: 10 };
export const MAX_LIMIT = 10_000;
export const LIMIT_LABELS: Record<LimitKind, string> = {
  teams: "Anzahl Teams", agents: "Anzahl AI-Mitarbeiter", stakeholders: "Anzahl AI-Stakeholder",
  experts: "Anzahl AI-Experten", skills: "Anzahl Skills", users: "Anzahl Benutzer", plugins: "Anzahl Plugins",
};
const NOUNS: Record<LimitKind, string> = {
  teams: "Teams", agents: "AI-Mitarbeiter", stakeholders: "AI-Stakeholder",
  experts: "AI-Experten", skills: "Skills", users: "Benutzer", plugins: "Plugins",
};

export const validLimit = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) <= MAX_LIMIT;

/** Exakt alle Limitarten, ganzzahlig 0–10.000; sonst Fehler. */
export function parsePortalLimits(x: unknown): PortalLimits {
  if (!x || typeof x !== "object" || Array.isArray(x)) throw Error("Ungültige Limits.");
  const input = x as Record<string, unknown>;
  if (Object.keys(input).length !== LIMIT_KINDS.length || !LIMIT_KINDS.every(k => Object.hasOwn(input, k) && validLimit(input[k])))
    throw Error("Ungültige Limits.");
  return Object.fromEntries(LIMIT_KINDS.map(k => [k, input[k]])) as PortalLimits;
}

/** Gespeicherte Zeilen über die Standardwerte legen; unbekannte oder ungültige Zeilen ignorieren. */
export function mergeStoredLimits(rows: { kind: unknown; max_count: unknown }[]): PortalLimits {
  const limits = { ...DEFAULT_LIMITS };
  for (const row of rows)
    if ((LIMIT_KINDS as readonly unknown[]).includes(row.kind) && validLimit(row.max_count)) limits[row.kind as LimitKind] = row.max_count;
  return limits;
}

export const sameLimits = (a: PortalLimits, b: PortalLimits) => LIMIT_KINDS.every(k => a[k] === b[k]);

/** Fehlermeldung, wenn eine weitere Anlage das Limit überschreiten würde; sonst null. */
export function limitViolation(kind: LimitKind, current: number, limits: PortalLimits): string | null {
  return current < limits[kind] ? null
    : `Limit erreicht: Diese Installation erlaubt höchstens ${limits[kind]} ${NOUNS[kind]}. Ein Administrator kann das Limit unter Einstellungen → Limits anpassen.`;
}
