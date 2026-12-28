/**
 * Systemmodelle: Modellklassen der Kernprozesse außerhalb der Agenten (Konzept „Systemmodelle“, 2026-12-21).
 * Fachlich führend ist n8n (Data Table „System Model Classes“); das Portal liest und ändert sie nur über die
 * Personnel-Fassade (view=system-models, publishSystemModels). Reine, testbare Regeln ohne Netz- oder Datenbankzugriff.
 */
import { providerForModel, validModelId, type ModelProvider } from "@/lib/model-settings";

export type SystemModelKind = "chat" | "image" | "embedding" | "transcription";
export type SystemModelClass = { classKey: string; label: string; purpose: string; kind: SystemModelKind; provider: ModelProvider; modelId: string; locked: boolean };
/** Klassen, deren Workflows alle Anbieter ansprechen können. Alle übrigen Kernprozesse nutzen OpenAI-Nodes. */
export const anyProviderClass = (classKey: string) => classKey === "challenge";
/** Ein Modell-Node außerhalb der Agenten: mit Klasse (classKey) oder fest eingetragen (classKey null, modelId falls lesbar). */
export type SystemModelUsage = { workflowId: string; workflowName: string; nodeName: string; classKey: string | null; modelId: string | null };
export type SystemModelPrice = { modelId: string; inputUsd: number; outputUsd: number | null };
export type SystemModelsView = { classes: SystemModelClass[]; usage: SystemModelUsage[]; prices: SystemModelPrice[]; scannedAt: string; connectionRevision: string };
export type SystemModelChange = { classKey: string; modelId: string };

const KINDS: SystemModelKind[] = ["chat", "image", "embedding", "transcription"];
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const exact = (x: unknown, keys: string[]): x is Record<string, unknown> =>
  object(x) && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k));
const text = (x: unknown, max: number): x is string => typeof x === "string" && x.length <= max && !/[\u0000-\u001f\u007f]/.test(x);
const price = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0 && x < 100000;
export const validClassKey = (x: unknown): x is string => typeof x === "string" && /^[a-z][a-z0-9-]{1,31}$/.test(x);

function parseClass(x: unknown): SystemModelClass {
  if (!exact(x, ["classKey", "label", "purpose", "kind", "provider", "modelId", "locked"]) || !validClassKey(x.classKey) ||
    !text(x.label, 60) || !x.label || !text(x.purpose, 300) || !KINDS.includes(x.kind as SystemModelKind) || (x.provider !== "openai" && !(anyProviderClass(x.classKey) && x.provider === providerForModel(String(x.modelId)))) ||
    !validModelId(x.modelId) || typeof x.locked !== "boolean") throw Error("Ungültige Modellklasse.");
  return { classKey: x.classKey, label: x.label, purpose: x.purpose, kind: x.kind as SystemModelKind, provider: x.provider as ModelProvider, modelId: x.modelId, locked: x.locked };
}
function parseUsage(x: unknown, keys: Set<string>): SystemModelUsage {
  if (!exact(x, ["workflowId", "workflowName", "nodeName", "classKey", "modelId"]) || !text(x.workflowId, 64) || !x.workflowId ||
    !text(x.workflowName, 200) || !text(x.nodeName, 200) || (x.classKey !== null && !(validClassKey(x.classKey) && keys.has(x.classKey))) ||
    (x.modelId !== null && !validModelId(x.modelId))) throw Error("Ungültige Modellverwendung.");
  return { workflowId: x.workflowId, workflowName: x.workflowName, nodeName: x.nodeName, classKey: x.classKey as string | null, modelId: x.modelId as string | null };
}

/** Antwort der Fassade auf GET view=system-models bzw. publishSystemModels; alles andere ist ungültig. */
export function parseSystemModelsView(x: unknown, connectionRevision: string): SystemModelsView {
  if (!connectionRevision || !exact(x, ["version", "classes", "usage", "prices", "scannedAt"]) || x.version !== 1 ||
    !Array.isArray(x.classes) || x.classes.length > 20 || !Array.isArray(x.usage) || x.usage.length > 2000 ||
    !Array.isArray(x.prices) || x.prices.length > 500 || typeof x.scannedAt !== "string" || !Number.isFinite(Date.parse(x.scannedAt)))
    throw Error("Ungültige Antwort zu den Systemmodellen.");
  const classes = x.classes.map(parseClass), keys = new Set(classes.map(c => c.classKey));
  if (keys.size !== classes.length) throw Error("Doppelte Modellklasse.");
  const usage = x.usage.map(u => parseUsage(u, keys));
  const prices = x.prices.map(p => {
    if (!exact(p, ["modelId", "inputUsd", "outputUsd"]) || !validModelId(p.modelId) || !price(p.inputUsd) || (p.outputUsd !== null && !price(p.outputUsd)))
      throw Error("Ungültiger Modellpreis.");
    return { modelId: p.modelId, inputUsd: p.inputUsd, outputUsd: p.outputUsd as number | null };
  });
  return { classes, usage, prices, scannedAt: x.scannedAt, connectionRevision };
}

/** Antwort der Portal-Route (geprüfte Ansicht plus connectionRevision, ohne version) im Browser erneut prüfen. */
export function parseSystemModelsClient(data: unknown): SystemModelsView {
  if (!object(data) || typeof data.connectionRevision !== "string" || Object.hasOwn(data, "version")) throw Error("Ungültige Antwort zu den Systemmodellen.");
  const { connectionRevision, ...view } = data;
  return parseSystemModelsView({ version: 1, ...view }, connectionRevision);
}

/** Änderung aus dem Browser: genau eine Klasse, mit erwartetem und neuem Modell. */
export function readSystemModelsChange(x: unknown) {
  if (!exact(x, ["connectionRevision", "expected", "changes"]) || typeof x.connectionRevision !== "string" ||
    !x.connectionRevision || x.connectionRevision.length > 128) throw Error("Ungültige Änderungsanfrage.");
  const one = (v: unknown): SystemModelChange => {
    if (!exact(v, ["classKey", "modelId"]) || !validClassKey(v.classKey) || !validModelId(v.modelId)) throw Error("Ungültiges Systemmodell.");
    return { classKey: v.classKey, modelId: v.modelId };
  };
  const expected = one(x.expected), changes = one(x.changes);
  if (expected.classKey !== changes.classKey || expected.modelId === changes.modelId) throw Error("Ungültiges Systemmodell.");
  return { connectionRevision: x.connectionRevision, expected, changes };
}

/** Wählbare Modelle einer Textklasse: das aktuelle und die freigegebenen; andere Anbieter nur mit eingerichtetem Schlüssel (`ready`). */
export const classChoices = (c: Pick<SystemModelClass, "classKey" | "modelId">, catalog: string[], ready: (p: ModelProvider) => boolean): string[] =>
  [...new Set([c.modelId, ...catalog.filter(id => { const p = providerForModel(id); return p === "openai" || anyProviderClass(c.classKey) && ready(p); })])];

/** Verwendungen je Klasse: Anzahl unterschiedlicher Workflows und Nodes. */
export function usageCounts(usage: SystemModelUsage[], classKey: string) {
  const own = usage.filter(u => u.classKey === classKey);
  return { workflows: new Set(own.map(u => u.workflowId)).size, nodes: own.length };
}

/** Fest eingetragene Modelle: Nodes ohne Klasse, nach Workflow sortiert. */
export const fixedUsage = (usage: SystemModelUsage[]) =>
  usage.filter(u => u.classKey === null).sort((a, b) => a.workflowName.localeCompare(b.workflowName, "de") || a.nodeName.localeCompare(b.nodeName, "de"));

/** Passende Klasse für ein fest eingetragenes Modell: gleiches Modell, sonst gleiche Modellfamilie (Endung nach dem letzten „-“). */
export function suggestClass(classes: SystemModelClass[], modelId: string | null): SystemModelClass | null {
  if (!modelId) return null;
  const family = (id: string) => id.slice(id.lastIndexOf("-") + 1);
  return classes.find(c => c.modelId === modelId) ?? classes.find(c => c.kind === "chat" && family(c.modelId) === family(modelId)) ?? null;
}

export const priceFor = (prices: SystemModelPrice[], modelId: string) => prices.find(p => p.modelId === modelId) ?? null;
