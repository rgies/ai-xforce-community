/** Autonomiestufen der AI-Workforce (Autonomy Gate). Stufe 2 gilt, wenn weder Auftrag noch Personalakte eine Stufe setzen. */
export const DEFAULT_AUTONOMY = 2;
/** Wirkung je Stufe (Lesen, intern, außen), wie das Autonomy Gate entscheidet. Kurzlabel nur für breite Kachelansicht. */
export type AutonomyEffect = "free" | "approval" | "blocked";
export const AUTONOMY_LEVELS = [
  { level: 1, name: "Beobachten", short: "Beobachten", description: "Liest nur. Änderungen im System und Wirkung nach außen sind gesperrt.", effects: { read: "free", internal: "blocked", external: "blocked" } },
  { level: 2, name: "Vorbereiten", short: "Vorbereiten", description: "Liest frei, fragt vor Änderungen im System. Wirkung nach außen ist gesperrt.", effects: { read: "free", internal: "approval", external: "blocked" } },
  { level: 3, name: "Ausführen mit Freigabe", short: "Mit Freigabe", description: "Liest frei, fragt vor jeder Änderung im System und vor jeder Wirkung nach außen.", effects: { read: "free", internal: "approval", external: "approval" } },
  { level: 4, name: "Freigabe bei Außenwirkung", short: "Intern frei", description: "Arbeitet im System frei, fragt vor jeder Wirkung nach außen, etwa E-Mail oder LinkedIn.", effects: { read: "free", internal: "free", external: "approval" } },
  { level: 5, name: "Vollautonom", short: "Vollautonom", description: "Handelt ohne Rückfrage, auch nach außen.", effects: { read: "free", internal: "free", external: "free" } },
] as const satisfies readonly { level: number; name: string; short: string; description: string; effects: Record<"read" | "internal" | "external", AutonomyEffect> }[];
export const AUTONOMY_ACTIONS = [["read", "Informationen lesen"], ["internal", "Interne Änderungen"], ["external", "Aktionen mit Außenwirkung"]] as const;
export const AUTONOMY_EFFECT_LABELS: Record<AutonomyEffect, string> = { free: "Selbstständig", approval: "Mit Freigabe", blocked: "Gesperrt" };
export const validAutonomy = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 5;
export const autonomyName = (level: number) => AUTONOMY_LEVELS.find(l => l.level === level)?.name ?? "";
export const autonomyLabel = (level: number) => "Stufe " + level + " · " + autonomyName(level);
/**
 * An wen ein KI-Mitarbeiter E-Mails schreibt, wie das Autonomy Gate entscheidet: die interne Person, die den Auftrag gibt,
 * immer ohne Freigabe; sonst nach Stufe, bei Public nach außen nie ohne Freigabe. Nur Anzeige, keine eigene Regel.
 */
export function mailRecipients(level: number, reachability: "internal" | "public"): { who: string; effect: AutonomyEffect }[] {
  const effects = AUTONOMY_LEVELS.find(l => l.level === level)?.effects;
  if (!effects) return [];
  return [
    { who: "Interne Person, die den Auftrag gibt", effect: "free" },
    { who: "Andere interne Adressen der Whitelist", effect: effects.internal },
    { who: "Externe Adressen der Whitelist", effect: reachability === "public" && effects.external === "free" ? "approval" : effects.external },
  ];
}
/** Wirkung eines Werkzeugs, wie das Autonomy Gate sie auswertet. */
export type ToolEffect = "read" | "internal" | "external";
export const TOOL_EFFECTS: readonly ToolEffect[] = ["read", "internal", "external"];
export const TOOL_EFFECT_LABELS: Record<ToolEffect, string> = { read: "Lesen", internal: "Intern", external: "Außenwirkung" };
const STRICTNESS: Record<AutonomyEffect, number> = { free: 0, approval: 1, blocked: 2 };
/**
 * Chip für ein Werkzeug auf einer Stufe: mögliche Wirkungen und der strengste Status daraus.
 * null = Werkzeug ohne Stufenprüfung (läuft nicht über das Gate).
 */
export function toolEffectChip(effects: readonly ToolEffect[] | null, level: number): { text: string; status: AutonomyEffect | "none"; label: string } | null {
  if (effects === null) return { text: "", status: "none", label: "Ohne Stufenprüfung" };
  const current = AUTONOMY_LEVELS.find(l => l.level === level);
  if (!current || !effects.length) return null;
  const statuses = effects.map(e => current.effects[e]);
  const strict = statuses.reduce((a, b) => (STRICTNESS[b] > STRICTNESS[a] ? b : a));
  return { text: effects.map(e => TOOL_EFFECT_LABELS[e]).join(" · "), status: strict, label: AUTONOMY_EFFECT_LABELS[strict] + (new Set(statuses).size > 1 ? " · je nach Aufruf" : "") };
}
