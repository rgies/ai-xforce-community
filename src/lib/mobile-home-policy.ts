import type { Task } from "@/lib/task-contract";
import { waitsOnMe } from "@/lib/task-access-policy";
import { boardColumn, dueLabel } from "@/lib/task-board";

/**
 * Mobile Startseite: reine Regeln ohne Netz und Browser. Nur Smartphones bekommen sie; Tablets und Rechner behalten die Übersicht.
 * Der Server entscheidet anhand der Browserkennung, damit nichts doppelt lädt und nichts umspringt.
 */
export function isPhone(userAgent: string | null | undefined, mobileHint?: string | null): boolean {
  const ua = userAgent ?? "";
  if (/iPad|Tablet/i.test(ua)) return false;
  if (mobileHint === "?1") return true;
  return /iPhone|iPod|Android.*\bMobile\b|Windows Phone/i.test(ua);
}

export type HomeDestination = { href: string; label: string; words: readonly string[] };
/** Sprachziele; welche davon es gibt, bestimmt die Seite nach Rechten und Installation. */
export const HOME_DESTINATIONS: readonly HomeDestination[] = [
  { href: "/dashboard?view=overview", label: "Übersicht", words: ["übersicht", "dashboard"] },
  { href: "/dashboard/chat", label: "Chat", words: ["chat", "chats", "gespräche"] },
  { href: "/dashboard/tasks", label: "Aufgaben", words: ["aufgaben", "aufgabenübersicht", "aufträge", "auftragsübersicht"] },
  { href: "/dashboard/teams", label: "Teams", words: ["team", "teams"] },
  { href: "/dashboard/knowledge", label: "Wissen", words: ["wissen", "company brain"] },
  { href: "/dashboard/activity", label: "Aktivität", words: ["aktivität", "aktivitäten"] },
  { href: "/dashboard/inbox", label: "Nachrichten", words: ["nachrichten", "freigaben"] },
  { href: "/dashboard/profile", label: "Profil", words: ["profil"] },
];

export type HomeCommand = { kind: "overview" } | { kind: "navigate"; href: string; label: string };
const normal = (text: string) => text.toLocaleLowerCase("de").replace(/[„“"'’.,;:!?…]/g, " ").replace(/\s+/g, " ").trim();
const OVERVIEW = [
  /^(und )?was (steht|liegt) (bei mir )?(heute )?an( heute)?$/,
  /^was (habe|hab|muss) ich heute (noch )?(zu tun|tun|zu erledigen|erledigen|machen|vor)$/,
  /^was ist heute (noch )?(zu tun|los|dran|offen|fällig)$/,
  /^(wie sieht )?mein(en|e)? (tag|tagesüberblick|tagesübersicht)( heute)?( aus)?$/,
  /^(gib mir |zeig mir |zeige mir )?(bitte )?(einen |den |meinen )?(tagesüberblick|tagesübersicht)$/,
  /^welche (aufträge|aufgaben) (sind|habe ich) (heute )?(noch )?offen$/,
];
/**
 * Feste Befehle ohne Modellaufruf. Bewusst eng: Nur der ganze Satz zählt, damit eine Frage an die KI-Mitarbeiter
 * („Zeig mir die Aufträge von Paula aus dem Mai“) nie als Befehl verschluckt wird.
 */
export function homeCommand(text: string, destinations: readonly HomeDestination[]): HomeCommand | null {
  const t = normal(text);
  if (OVERVIEW.some(p => p.test(t))) return { kind: "overview" };
  const target = /^(?:bitte )?(?:öffne|zeig|zeige|geh|gehe|wechsle|wechsel)(?: mir)?(?: bitte)?(?: zu| zum| zur| in| ins)?(?: den| die| das| der| dem| mein| meine| meinen)? (.+?)(?: bitte| an| öffnen)?$/.exec(t)?.[1];
  const hit = target ? destinations.find(d => d.words.includes(target)) : undefined;
  return hit ? { kind: "navigate", href: hit.href, label: hit.label } : null;
}

/** „Frag Paula …“, „Lass Sam …“, „Paula, …“: genau ein genannter KI-Mitarbeiter am Anfang wird direkt gefragt, ohne Auswahl durch ein Modell. */
export function namedAgent<T extends { name: string }>(text: string, agents: readonly T[]): T | null {
  const start = " " + normal(text).replace(/^(?:(?:hallo|hey|bitte|kannst du|frag|frage|lass|sag|sage|bitte|an|mal) )*/, "") + " ";
  const hits = agents.filter(a => a.name.trim() && start.startsWith(" " + normal(a.name) + " "));
  return hits.length === 1 ? hits[0] : null;
}

export type DayItem = { id: number; title: string; note: string; urgent: boolean; href: string };
export type DayOverview = { headline: string; lines: string[]; items: DayItem[]; more: number; spoken: string };
const count = (n: number, one: string, many: string) => n === 1 ? one : n + " " + many;
const ITEMS = 4;
/**
 * Tagesüberblick aus den Aufträgen des Benutzers und der Zahl weiterer Nachrichten (Freigaben, Erinnerungen, Menschen), ohne Modell.
 * Zählt nur, was dieser Mensch selbst entscheiden oder tun muss; laufende KI-Aufträge stehen als eigene Zeile dabei.
 */
export function dayOverview(input: { tasks: readonly Task[] | null; messages: number; partial: boolean }, now = new Date()): DayOverview {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const tasks = input.tasks ?? [];
  // Dieselbe Regel wie der Filter „Entscheidungen“: benannte Prüfer zählen für sich, nicht für den Auftraggeber.
  const decide = tasks.filter(t => waitsOnMe(t));
  const solve = tasks.filter(t => t.status === "blocked" && t.work?.block?.mine);
  const todo = tasks.filter(t => t.assigneeType === "human" && t.assigned && !solve.includes(t) && ["todo", "doing", "blocked"].includes(boardColumn(t) ?? ""));
  const isDue = (t: Task) => !!t.dueAt && Date.parse(t.dueAt) < end;
  const due = todo.filter(isDue);
  const ai = tasks.filter(t => t.mine && t.assigneeType !== "human");
  const running = ai.filter(t => t.status === "running" || t.status === "agentReview" || t.status === "reviewing").length;
  const later = ai.filter(t => t.status === "open" && !t.schedule?.paused && t.nextRunAt && Date.parse(t.nextRunAt) >= now.getTime() && Date.parse(t.nextRunAt) < end).length;
  const open = decide.length + solve.length + todo.length;
  const lines = [
    decide.length ? count(decide.length, "Eine wartet auf deine Entscheidung.", "warten auf deine Entscheidung.") : "",
    solve.length ? count(solve.length, "Eine Blockade wartet auf dich.", "Blockaden warten auf dich.") : "",
    due.length ? count(due.length, "Eine Aufgabe ist heute fällig oder überfällig.", "Aufgaben sind heute fällig oder überfällig.") : "",
    running ? count(running, "Ein KI-Auftrag läuft gerade.", "KI-Aufträge laufen gerade.") : "",
    later ? count(later, "Ein KI-Auftrag startet heute noch.", "KI-Aufträge starten heute noch.") : "",
    input.messages ? count(input.messages, "Dazu wartet eine Nachricht auf dich.", "weitere Nachrichten warten auf dich.") : "",
    input.partial ? "Eine Quelle war gerade nicht erreichbar, der Überblick kann unvollständig sein." : "",
  ].filter(Boolean);
  const headline = !input.tasks ? "Aufgaben sind gerade nicht verfügbar."
    : open ? count(open, "Eine offene Aufgabe.", "offene Aufgaben.") : "Bei den Aufgaben ist nichts offen.";
  const rows: DayItem[] = [
    ...decide.map(t => ({ id: t.id, title: t.title, note: t.status === "approval" ? "Plan freigeben" : "Ergebnis abnehmen", urgent: true, href: "/dashboard/tasks?task=" + t.id })),
    ...solve.map(t => ({ id: t.id, title: t.title, note: "Blockade lösen", urgent: true, href: "/dashboard/tasks?task=" + t.id })),
    ...[...todo].sort((a, b) => (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999") || Number(b.priority === "high") - Number(a.priority === "high"))
      .map(t => { const d = dueLabel(t, now); return { id: t.id, title: t.title, note: t.status === "blocked" ? "Blockiert" : d?.text ?? "To-do", urgent: !!d?.urgent, href: "/dashboard/tasks?task=" + t.id }; }),
  ];
  const items = rows.slice(0, ITEMS);
  const spoken = [headline, ...lines, items.length ? "Als Erstes: " + items.slice(0, 3).map(i => i.title.replace(/[.!?]+$/, "")).join("; ") + "." : ""].filter(Boolean).join(" ");
  return { headline, lines, items, more: rows.length - items.length, spoken };
}

/** Antworttext zum Vorlesen: Markdown, Links, Code und Tabellen raus; lange Antworten enden an einer Satzgrenze mit Verweis auf den Text. */
export const SPEECH_MAX = 700;
export function speakable(markdown: string, max = SPEECH_MAX): string {
  const plain = markdown
    .replace(/```[\s\S]*?(```|$)/g, "\n").replace(/^\s*\|.*\|\s*$/gm, "").replace(/<[^>]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, "")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "").replace(/^\s*([-*_]\s*){3,}$/gm, "")
    .replace(/[*_`~]+/g, "").replace(/\p{Extended_Pictographic}[\u200d\ufe0f\p{Extended_Pictographic}]*/gu, "")
    .split(/\n+/).map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean).map(l => /[.!?:;,]$/.test(l) ? l : l + ".").join(" ");
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max), stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return (stop > max / 3 ? cut.slice(0, stop + 1) : cut.slice(0, cut.lastIndexOf(" ")) + " …") + " Den Rest findest du im Text.";
}
/** Kurze Abschnitte: lange Äußerungen brechen manche Browser nach einigen Sekunden ab. */
export function speechParts(text: string, max = 200): string[] {
  const parts: string[] = [];
  for (const sentence of text.match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?]+|$)/g) ?? []) {
    let rest = sentence.trim();
    while (rest.length > max) { const at = rest.lastIndexOf(" ", max); parts.push(rest.slice(0, at > 0 ? at : max)); rest = rest.slice(at > 0 ? at : max).trim(); }
    const last = parts.at(-1);
    if (rest && last !== undefined && last.length + rest.length < max) parts[parts.length - 1] = last + " " + rest; else if (rest) parts.push(rest);
  }
  return parts;
}
/** KI-Stimme: ein kurzer erster Teil, damit der Ton früh beginnt; während er läuft, entsteht der Rest. */
export function speechSegments(text: string, first = 120): string[] {
  const parts = speechParts(text);
  let at = 0, length = 0;
  while (at < parts.length && length < first) length += parts[at++].length + 1;
  return [parts.slice(0, at).join(" "), parts.slice(at).join(" ")].filter(Boolean);
}
/** Nur eine deutsche Stimme auf dem Gerät: Online-Stimmen schickten den Antworttext an den Browser-Hersteller. */
export function localGermanVoice<T extends { lang: string; localService: boolean }>(voices: readonly T[]): T | null {
  const local = voices.filter(v => v.localService && /^de([-_]|$)/i.test(v.lang));
  return local.find(v => /^de[-_]DE$/i.test(v.lang)) ?? local[0] ?? null;
}

/** Ergebnis einer Freigabe im Verlauf (`approvalOutcomeText`): gelungen, gescheitert oder eine gewöhnliche Antwort. Ältere Nachrichten sagen „Auftrag“. */
export function outcomeTone(text: string): "success" | "error" | null {
  return /^\*\*(Ausgeführt|(Aufgabe|Auftrag) angelegt):\*\*/.test(text) ? "success" : /^\*\*(Nicht ausgeführt|(Aufgabe|Auftrag) nicht angelegt):\*\*/.test(text) ? "error" : null;
}

type StoredMessage = { id: string; role: "user" | "agent"; status: "pending" | "completed" | "uncertain"; agentId: string; agentName: string; content: string };
export type Settled = { state: "missing" | "pending" | "uncertain" } | { state: "answered"; agentId: string; agentName: string; reply: string };
/** Stand einer Anfrage aus dem gespeicherten Verlauf: nur lesen, nie erneut senden. */
export function settledRequest(messages: readonly StoredMessage[], requestId: string): Settled {
  const at = messages.findIndex(m => m.id === requestId);
  if (at < 0) return { state: "missing" };
  if (messages[at].status === "uncertain") return { state: "uncertain" };
  const reply = messages[at].status === "completed" ? messages.slice(at + 1).find(m => m.role === "agent") : undefined;
  return reply ? { state: "answered", agentId: reply.agentId, agentName: reply.agentName, reply: reply.content } : { state: "pending" };
}
