/** Verbrauch je Benutzer: Vertrag mit der n8n-Fassade `usage-api` und reine Regeln, ohne Server- oder Browserabhängigkeiten. */
export const USAGE_PRESETS = ["limited", "normal", "pro", "max"] as const;
export type BudgetPreset = typeof USAGE_PRESETS[number];
/** `none`: gemessen wird weiter, aber ohne persönliches Limit. */
export type UsagePreset = BudgetPreset | "none";
export type ModelTier = "small" | "medium" | "large";
export type Budget = { h4: number; d7: number };
export type Presets = Record<BudgetPreset, Budget>;
export type UsageWindow = { credits: number; withoutPerson?: number; resetsAt: string };
export type UsageWindows = { h4: UsageWindow | null; d7: UsageWindow | null };
export type UsagePerson = { personId: string; preset: UsagePreset | null; windows: UsageWindows };
type Base = { defaultPreset: UsagePreset; presets: Presets };
export type UsageMe = Base & { person: UsagePerson; installation: { limit: number | null; d7: UsageWindow | null } };
export type UsageUsers = Base & { persons: UsagePerson[] };
export type UsageSettings = Base & {
  revision: number; modelTiers: Record<string, ModelTier>; tierWeights: Record<ModelTier, number>; installLimit: number | null;
  installation: UsageWindow | null; measuringSince: string; assignments: { personId: string; preset: UsagePreset }[];
  openAiCreditsByDay: { day: string; credits: number }[]; quality: { measured: number; partial: number; unavailable: number };
};

export const PRESET_LABELS: Record<UsagePreset, string> = { limited: "Limitiert", normal: "Normal", pro: "Pro", max: "Max", none: "Ohne Limit" };
export const PRESET_HINTS: Record<UsagePreset, string> = {
  limited: "Gelegentliche Fragen", normal: "Tägliche Arbeit", pro: "Viele Aufträge und Team-Sprints", max: "Dauerbetrieb",
  none: "Wird gemessen, nur das Oberlimit der Installation gilt",
};
export const DEFAULT_PRESETS: Presets = { limited: { h4: 100, d7: 400 }, normal: { h4: 400, d7: 2000 }, pro: { h4: 2000, d7: 10000 }, max: { h4: 8000, d7: 40000 } };
export const TIER_LABELS: Record<ModelTier, string> = { small: "Klein", medium: "Mittel", large: "Groß" };
export const MODEL_TIERS = ["small", "medium", "large"] as const;
export const MAX_CREDITS = 10_000_000;
export const WARN_PERCENT = 80;
/** Ein durchschnittlicher Lauf mit einem großen Modell (rund 50.000 Tokens × Gewicht 20 ÷ 50.000). */
export const LARGE_RUN_CREDITS = 20;

const PERSON = /^portal:[a-f0-9]{40}$/;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
export const validCredits = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 1 && (v as number) <= MAX_CREDITS;
export const isPreset = (v: unknown): v is UsagePreset => v === "none" || (USAGE_PRESETS as readonly unknown[]).includes(v);
const isTier = (v: unknown): v is ModelTier => (MODEL_TIERS as readonly unknown[]).includes(v);
const fail = (): never => { throw Error("Ungültige Antwort der Verbrauchsmessung."); };

export function parsePresets(v: unknown): Presets {
  if (!record(v) || Object.keys(v).length !== USAGE_PRESETS.length) throw Error("Ungültige Presets.");
  return Object.fromEntries(USAGE_PRESETS.map(key => {
    const p = v[key];
    if (!record(p) || !validCredits(p.h4) || !validCredits(p.d7) || p.h4 > p.d7) throw Error("Ungültige Presets.");
    return [key, { h4: p.h4, d7: p.d7 }];
  })) as Presets;
}
function parseWindow(v: unknown): UsageWindow | null {
  if (v === null || v === undefined) return null;
  if (!record(v) || !finite(v.credits) || typeof v.resetsAt !== "string" || Number.isNaN(Date.parse(v.resetsAt))) return fail();
  return { credits: v.credits, resetsAt: v.resetsAt, ...(finite(v.withoutPerson) ? { withoutPerson: v.withoutPerson } : {}) };
}
function parsePerson(v: unknown): UsagePerson {
  if (!record(v) || typeof v.personId !== "string" || !PERSON.test(v.personId) || !(v.preset === null || isPreset(v.preset)) || !record(v.windows)) return fail();
  return { personId: v.personId, preset: v.preset, windows: { h4: parseWindow(v.windows.h4), d7: parseWindow(v.windows.d7) } };
}
function parseBase(v: unknown): Base & Record<string, unknown> {
  // Eine spätere Fassade mit Sperre (anderer `mode`) wird abgelehnt, statt eine Pause zu verschweigen.
  if (!record(v) || v.version !== 1 || v.mode !== "measure" || !isPreset(v.defaultPreset)) return fail();
  return { ...v, defaultPreset: v.defaultPreset, presets: parsePresets(v.presets) };
}
export function parseUsageMe(v: unknown): UsageMe {
  const b = parseBase(v), i = b.installation;
  if (!record(i) || !(i.limit === null || validCredits(i.limit))) return fail();
  return { defaultPreset: b.defaultPreset, presets: b.presets, person: parsePerson(b.person), installation: { limit: i.limit, d7: parseWindow(i.d7) } };
}
export function parseUsageUsers(v: unknown): UsageUsers {
  const b = parseBase(v);
  if (!Array.isArray(b.persons) || b.persons.length > 50) return fail();
  return { defaultPreset: b.defaultPreset, presets: b.presets, persons: b.persons.map(parsePerson) };
}
export function parseModelTiers(v: unknown): Record<string, ModelTier> {
  if (!record(v) || Object.keys(v).length > 200 || !Object.entries(v).every(([id, tier]) => /^[a-z0-9._-]{1,128}$/.test(id) && isTier(tier))) throw Error("Ungültige Modellstufen.");
  return { ...v } as Record<string, ModelTier>;
}
export function parseUsageSettings(v: unknown): UsageSettings {
  const b = parseBase(v), w = b.tierWeights, q = b.quality;
  if (!Number.isSafeInteger(b.revision) || !(b.installLimit === null || validCredits(b.installLimit)) || typeof b.measuringSince !== "string" || Number.isNaN(Date.parse(b.measuringSince)) ||
    !record(w) || !MODEL_TIERS.every(t => finite(w[t]))) return fail();
  const assignments = Array.isArray(b.assignments) ? b.assignments.filter((a): a is { personId: string; preset: UsagePreset } => record(a) && typeof a.personId === "string" && isPreset(a.preset)) : [];
  const days = Array.isArray(b.openAiCreditsByDay) ? b.openAiCreditsByDay.filter((d): d is { day: string; credits: number } => record(d) && typeof d.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.day) && finite(d.credits)) : [];
  const count = (k: string) => record(q) && finite(q[k]) ? q[k] as number : 0;
  return {
    defaultPreset: b.defaultPreset, presets: b.presets, revision: b.revision as number, modelTiers: parseModelTiers(b.modelTiers), tierWeights: w as Record<ModelTier, number>,
    installLimit: b.installLimit as number | null, installation: parseWindow(b.installation), measuringSince: b.measuringSince, assignments, openAiCreditsByDay: days,
    quality: { measured: count("measured"), partial: count("partial"), unavailable: count("unavailable") },
  };
}

/** Ganze Prozent, abgerundet: 100 % erscheint erst, wenn das Budget wirklich verbraucht ist. */
export const usagePercent = (credits: number, limit: number) => Math.min(100, Math.max(0, Math.floor(credits / limit * 100)));

/** Was der Browser eines Benutzers bekommt: Prozent und Reset-Zeit, nie Credits. */
export type UsageMeter = { percent: number; resetsAt: string | null };
export type UsageCardView = { preset: UsagePreset; h4: UsageMeter | null; d7: UsageMeter | null };
export function usageCard(preset: UsagePreset, presets: Presets, windows: UsageWindows): UsageCardView {
  if (preset === "none") return { preset, h4: null, d7: null };
  const meter = (kind: "h4" | "d7"): UsageMeter => { const w = windows[kind]; return { percent: w ? usagePercent(w.credits, presets[preset][kind]) : 0, resetsAt: w?.resetsAt ?? null }; };
  return { preset, h4: meter("h4"), d7: meter("d7") };
}

/** Startwert in US$ je 1.000 Credits (geschätzt aus Chatläufen einer Referenzinstallation), bis die eigene Rechnung genug hergibt. */
export const START_USD_PER_1000 = 2.2;
export const MIN_PRICE_DAYS = 7;
export const MIN_PRICE_CREDITS = 500;
export type PriceBasis = { usdPer1000: number; source: "start" | "invoice"; days: number };
/** OpenAI-Rechnung ÷ gemessene Credits, nur aus vollständig gemessenen und abgerechneten UTC-Tagen. Keine Preislisten. */
export function priceBasis(credits: { day: string; credits: number }[], costs: { day: string; amountUsd: number | null }[] | null, measuringSince: string, now: Date): PriceBasis {
  const start: PriceBasis = { usdPer1000: START_USD_PER_1000, source: "start", days: 0 };
  if (!costs) return start;
  const today = now.toISOString().slice(0, 10), first = new Date(measuringSince).toISOString().slice(0, 10), paid = new Map(costs.map(c => [c.day, c.amountUsd]));
  let usd = 0, sum = 0, days = 0;
  for (const d of credits) {
    const amount = paid.get(d.day);
    if (d.day <= first || d.day >= today || d.credits <= 0 || typeof amount !== "number") continue;
    usd += amount; sum += d.credits; days += 1;
  }
  return days >= MIN_PRICE_DAYS && sum >= MIN_PRICE_CREDITS && usd > 0 ? { usdPer1000: usd / sum * 1000, source: "invoice", days } : start;
}
export const creditsUsd = (credits: number, basis: Pick<PriceBasis, "usdPer1000">) => credits * basis.usdPer1000 / 1000;
export const formatUsd = (value: number) => value.toLocaleString("de-DE", { minimumFractionDigits: value < 10 ? 2 : 0, maximumFractionDigits: value < 10 ? 2 : 0 }) + "\u00a0$";
export const formatCredits = (value: number) => Math.round(value).toLocaleString("de-DE");
/** „14:20 Uhr“ am selben Tag, sonst „Montag, 28.12., 09:05 Uhr“ (Zeitzone des Browsers). */
export function formatReset(iso: string, now = new Date()): string {
  const at = new Date(iso), time = at.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  return at.toDateString() === now.toDateString() ? `um ${time} Uhr` : `am ${at.toLocaleDateString("de-DE", { weekday: "long" })}, ${at.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}, ${time} Uhr`;
}
/** Eingabe mit Tausenderpunkten („2.000“); null bei allem, was keine ganze Zahl im Bereich ist. */
export function readCreditInput(text: string): number | null {
  const t = text.trim();
  if (!/^(\d+|\d{1,3}(\.\d{3})+)$/.test(t)) return null;
  const n = Number(t.replaceAll(".", ""));
  return validCredits(n) ? n : null;
}
