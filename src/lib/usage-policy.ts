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
/** `measure`: nur anzeigen. `enforce`: bei 100 % pausieren neue Anfragen bis zum Reset (geprüft in n8n). */
export type UsageMode = "measure" | "enforce";
export type UsageBlock = { scope: "person" | "installation"; resetsAt: string };
export type UsagePerson = { personId: string; preset: UsagePreset | null; windows: UsageWindows; block: UsageBlock | null };
type Base = { mode: UsageMode; defaultPreset: UsagePreset; presets: Presets };
export type UsageMe = Base & { person: UsagePerson; installation: { limit: number | null; d7: UsageWindow | null } };
export type UsageUsers = Base & { persons: UsagePerson[] };
export type UsageSettings = Base & {
  revision: number; modelTiers: Record<string, ModelTier>; tierWeights: Record<ModelTier, number>; installLimit: number | null;
  installation: UsageWindow | null; measuringSince: string; assignments: { personId: string; preset: UsagePreset }[];
  openAiCreditsByDay: { day: string; credits: number }[]; quality: { measured: number; partial: number; unavailable: number };
};

export const PRESET_LABELS: Record<UsagePreset, string> = { limited: "Limitiert", normal: "Normal", pro: "Pro", max: "Max", none: "Ohne Limit" };
export const PRESET_HINTS: Record<UsagePreset, string> = {
  limited: "Gelegentliche Fragen", normal: "Tägliche Arbeit", pro: "Viele KI-Aufträge und Team-Sprints", max: "Dauerbetrieb",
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
export const isMode = (v: unknown): v is UsageMode => v === "measure" || v === "enforce";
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
export function parseBlock(v: unknown): UsageBlock | null {
  if (v === null || v === undefined) return null;
  if (!record(v) || (v.scope !== "person" && v.scope !== "installation") || typeof v.resetsAt !== "string" || Number.isNaN(Date.parse(v.resetsAt))) return fail();
  return { scope: v.scope, resetsAt: v.resetsAt };
}
function parsePerson(v: unknown): UsagePerson {
  if (!record(v) || typeof v.personId !== "string" || !PERSON.test(v.personId) || !(v.preset === null || isPreset(v.preset)) || !record(v.windows)) return fail();
  return { personId: v.personId, preset: v.preset, windows: { h4: parseWindow(v.windows.h4), d7: parseWindow(v.windows.d7) }, block: parseBlock(v.block) };
}
function parseBase(v: unknown): Base & Record<string, unknown> {
  if (!record(v) || v.version !== 1 || !isMode(v.mode) || !isPreset(v.defaultPreset)) return fail();
  return { ...v, mode: v.mode, defaultPreset: v.defaultPreset, presets: parsePresets(v.presets) };
}
export function parseUsageMe(v: unknown): UsageMe {
  const b = parseBase(v), i = b.installation;
  if (!record(i) || !(i.limit === null || validCredits(i.limit))) return fail();
  return { mode: b.mode, defaultPreset: b.defaultPreset, presets: b.presets, person: parsePerson(b.person), installation: { limit: i.limit, d7: parseWindow(i.d7) } };
}
export function parseUsageUsers(v: unknown): UsageUsers {
  const b = parseBase(v);
  if (!Array.isArray(b.persons) || b.persons.length > 50) return fail();
  return { mode: b.mode, defaultPreset: b.defaultPreset, presets: b.presets, persons: b.persons.map(parsePerson) };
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
    mode: b.mode, defaultPreset: b.defaultPreset, presets: b.presets, revision: b.revision as number, modelTiers: parseModelTiers(b.modelTiers), tierWeights: w as Record<ModelTier, number>,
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

/** „Limits vorschlagen“: Das Modell in n8n liest aus dem Text nur Personen je Preset und Monatsbudget; gerechnet wird hier. */
export type UsageIntent = { people: Record<UsagePreset, number>; monthlyUsd: number | null; note: string };
export function parseUsageIntent(v: unknown): UsageIntent {
  const count = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) <= 100_000;
  if (!record(v) || v.version !== 1 || !record(v.people)) return fail();
  const p = v.people, keys = [...USAGE_PRESETS, "none"] as const;
  if (!keys.every(k => count(p[k])) || !keys.some(k => (p[k] as number) > 0) || !(v.monthlyUsd === null || (finite(v.monthlyUsd) && v.monthlyUsd > 0))) return fail();
  return { people: Object.fromEntries(keys.map(k => [k, p[k]])) as Record<UsagePreset, number>, monthlyUsd: v.monthlyUsd as number | null, note: typeof v.note === "string" ? v.note.slice(0, 300) : "" };
}
export const WEEKS_PER_MONTH = 365.25 / 12 / 7;
/** Anteil für E-Mail, Plugins und Benutzer ohne Limit, die kein Preset begrenzt. */
export const RESERVE_SHARE = 0.15;
export type UsageProposal = { presets: Presets; installLimit: number; people: Record<UsagePreset, number>; userCredits: number; note: string; tight: boolean };
/** Auf zwei gültige Stellen abrunden, damit die Summe nie über das Budget steigt. */
const roundDown = (n: number) => { const f = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1); return Math.min(MAX_CREDITS, Math.max(1, Math.floor(n / f + 1e-9) * f)); };
/**
 * Ohne Budget bleiben die Standardwerte, das Oberlimit deckt alle Presets samt Reserve. Mit Budget ist es das Oberlimit;
 * reichen die Standardwerte nicht hinein, werden alle Presets im gleichen Verhältnis kleiner. Größer werden sie nie.
 */
export function proposeLimits(intent: UsageIntent, price: Pick<PriceBasis, "usdPer1000">): UsageProposal {
  const sum = (p: Presets) => USAGE_PRESETS.reduce((n, k) => n + p[k].d7 * intent.people[k], 0);
  const wanted = sum(DEFAULT_PRESETS), budget = intent.monthlyUsd === null ? null : intent.monthlyUsd / WEEKS_PER_MONTH / price.usdPer1000 * 1000;
  const factor = budget === null || !wanted ? 1 : Math.min(1, budget * (1 - RESERVE_SHARE) / wanted);
  const presets = Object.fromEntries(USAGE_PRESETS.map(k => {
    const d7 = factor === 1 ? DEFAULT_PRESETS[k].d7 : roundDown(DEFAULT_PRESETS[k].d7 * factor);
    return [k, { h4: Math.min(d7, factor === 1 ? DEFAULT_PRESETS[k].h4 : roundDown(DEFAULT_PRESETS[k].h4 * factor)), d7 }];
  })) as Presets;
  const userCredits = sum(presets), installLimit = budget !== null ? roundDown(Math.max(1, budget)) : Math.min(MAX_CREDITS, Math.max(1, Math.ceil((userCredits || DEFAULT_PRESETS.max.d7) / (1 - RESERVE_SHARE) / 100) * 100));
  // Unter einem großen Lauf je 4 Stunden ist ein genutztes Preset praktisch unbrauchbar.
  return { presets, installLimit, people: intent.people, userCredits, note: intent.note, tight: USAGE_PRESETS.some(k => intent.people[k] > 0 && presets[k].h4 < LARGE_RUN_CREDITS) };
}

/** Hinweis für Administratoren in der Nachrichtenzentrale ab 80 % des Oberlimits; je Zeitfenster und Stufe eine Nachricht. */
export type UsageNotice = { id: string; kind: "usage"; label: string; title: string; context: string; href: string; at: string | null };
export function installationNotice(me: Pick<UsageMe, "mode" | "installation">): UsageNotice[] {
  const { limit, d7 } = me.installation;
  if (limit === null || !d7) return [];
  const percent = usagePercent(d7.credits, limit);
  if (percent < WARN_PERCENT) return [];
  const full = percent >= 100;
  return [{ id: `usage:${d7.resetsAt.slice(0, 16)}:${full ? 100 : WARN_PERCENT}`, kind: "usage", label: "Oberlimit der Installation", title: full ? "Oberlimit erreicht" : `Oberlimit zu ${percent} % verbraucht`,
    context: `${formatCredits(d7.credits)} von ${formatCredits(limit)} Credits. ` + (me.mode === "measure" ? "Es wird nur gemessen, niemand ist gesperrt." : full ? "Neue Anfragen pausieren bis zum Reset." : "Bei 100 % pausieren neue Anfragen aller Benutzer."),
    href: "/dashboard/limits", at: null }];
}
