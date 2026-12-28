"use client";
import { isLiveConnected, startLive } from "@/lib/live-client";
import { LIVE_STATUS_EVENT } from "@/lib/live-policy";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  approvalReason, approvalTitle, argEntries, displayAction, displayFields, effectLabel, INBOX_EVENT, statusLabel, toolLabel,
  type Approval, type ApprovalStatus, type InboxMessage,
} from "@/lib/approval-policy";
import { reminderIdOf } from "@/lib/reminder-policy";
import { useConfirmAction } from "./confirm-dialog";
import "./inbox.css";

type InboxData = { version: 1; count: number; messages: InboxMessage[]; partial: boolean };
const fullDate = (iso: string) => new Date(iso).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " Uhr";
const when = (v: string | null) => v ? new Date(v).toLocaleString("de-DE", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "–";

async function api<T>(url: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" } : { cache: "no-store" });
  } catch { throw Error(body ? "Entscheidung nicht bestätigt. Bitte den Stand der Freigabe prüfen; nicht blind wiederholen." : "Nachrichten nicht erreichbar."); }
  let data: { version?: unknown; error?: unknown } | null = null;
  try { data = await response.json(); } catch { /* unten */ }
  if (!response.ok || data?.version !== 1) throw Error(typeof data?.error === "string" ? data.error : "Nachrichten nicht erreichbar.");
  return data as T;
}

/**
 * Lädt beim Öffnen, bei Seitenwechsel, bei Rückkehr zum sichtbaren Tab, nach jeder Chat-Antwort und nach eigenen Entscheidungen.
 * Zeitlich begrenztes Polling nur, solange etwas offen ist (AGENTS.md: UX-Standard für alle Ansichten).
 */
function useInbox(pathKey?: string) {
  const [data, setData] = useState<InboxData | null>(null), [error, setError] = useState("");
  const last = useRef(0), polls = useRef(0);
  const load = useCallback(() => {
    last.current = Date.now();
    api<InboxData>("/api/workforce/inbox").then(d => { setData(d); setError(""); }).catch(e => setError(e instanceof Error ? e.message : "Nachrichten nicht erreichbar."));
  }, []);
  useEffect(() => { if (Date.now() - last.current > 15000) load(); }, [pathKey, load]);
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible" && Date.now() - last.current > 30000) { polls.current = 0; load(); } };
    const onChange = () => { polls.current = 0; load(); };
    document.addEventListener("visibilitychange", onVisible); window.addEventListener(INBOX_EVENT, onChange);
    return () => { document.removeEventListener("visibilitychange", onVisible); window.removeEventListener(INBOX_EVENT, onChange); };
  }, [load]);
  // Live-Stream meldet Änderungen sofort. Nur ohne Stream (Proxy, Netzwerk) fragt der Tab selbst nach – auch bei Zähler 0.
  const [live, setLive] = useState(false);
  useEffect(() => {
    startLive();
    setLive(isLiveConnected());
    const onStatus = (e: Event) => setLive(!!(e as CustomEvent<{ connected: boolean }>).detail?.connected);
    window.addEventListener(LIVE_STATUS_EVENT, onStatus);
    return () => window.removeEventListener(LIVE_STATUS_EVENT, onStatus);
  }, []);
  useEffect(() => {
    if (live) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible" && polls.current < 30) { polls.current++; load(); } }, 60000);
    return () => window.clearInterval(timer);
  }, [live, load]);
  return { data, error, load };
}

/** Sprechblase links neben dem Zahnrad: nur sichtbar, wenn etwas auf den Benutzer wartet. */
export function InboxIndicator() {
  const { data } = useInbox(usePathname());
  const count = data?.count ?? 0;
  if (!count) return null;
  const label = count === 1 ? "1 offene Nachricht" : count + " offene Nachrichten";
  return <Link href="/dashboard/inbox" className="inbox-indicator" title={label} aria-label={label}>
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.3 8.7 8.7 0 0 1-3.9-.9L3 20.5l1.7-4.9a8.1 8.1 0 0 1-.9-3.8A8.4 8.4 0 0 1 12.5 3.5a8.4 8.4 0 0 1 8.5 8Z" />
    </svg>
    <span className="inbox-count" aria-hidden="true">{count > 99 ? "99+" : count}</span>
  </Link>;
}

export function InboxList() {
  const { data, error, load } = useInbox();
  const [busy, setBusy] = useState<string | null>(null), [doneError, setDoneError] = useState("");
  // Ein Aufruf je Klick; danach wird nur neu gelesen, nie automatisch wiederholt.
  async function done(m: InboxMessage) {
    const id = reminderIdOf(m.id);
    if (!id || busy) return;
    setBusy(m.id); setDoneError("");
    try { await api("/api/workforce/reminders", { id }); }
    catch (e) { setDoneError(e instanceof Error ? e.message : "Erinnerung konnte nicht erledigt werden."); }
    setBusy(null); load(); window.dispatchEvent(new Event(INBOX_EVENT));
  }
  return <section className="stack inbox-page">
    <header className="inbox-head">
      <div><span className="inbox-eyebrow">AI-XFORCE · NACHRICHTEN</span><h1>Nachrichten</h1></div>
      {data && <span className="inbox-open" data-empty={!data.count}>{data.count} offen</span>}
    </header>
    {error && <div className="error" role="alert">{error} <button className="secondary" onClick={load}>Erneut prüfen</button></div>}
    {doneError && <div className="error" role="alert">{doneError}</div>}
    {data?.partial && <p className="inbox-note" role="status">Eine Quelle war gerade nicht erreichbar. Die Liste kann unvollständig sein.</p>}
    {data && !data.messages.length && <p className="inbox-empty">Keine offenen Nachrichten. Das Sprechblasensymbol in der Kopfzeile erscheint erst, wenn etwas auf dich wartet.</p>}
    <div className="inbox-rows">{data?.messages.map(m => m.kind === "reminder" ? <div key={m.id} className="inbox-row" data-kind={m.kind}>
      <span className="inbox-icon" aria-hidden="true">⏰</span>
      <span className="inbox-row-main"><small>{m.label}</small><strong className="inbox-clamp" title={m.title}>{m.title}</strong>{m.context && <span className="inbox-clamp" title={m.context}>{m.context}</span>}</span>
      <span className="inbox-row-side"><button className="secondary inbox-done" disabled={busy !== null} onClick={() => void done(m)}>{busy === m.id ? "Wird erledigt …" : "Erledigt"}</button><small>{when(m.at)}</small></span>
    </div> : <Link key={m.id} href={m.href} className="inbox-row" data-kind={m.kind}>
      <span className="inbox-icon" aria-hidden="true">{m.kind === "approval" ? "✓" : m.kind === "task" ? "☑" : m.kind === "direct" ? "✉" : m.kind === "usage" ? "%" : m.kind === "improvement" ? "↗" : "◷"}</span>
      <span className="inbox-row-main"><small>{m.label}</small><strong className="inbox-clamp" title={m.title}>{m.title}</strong>{m.context && <span className="inbox-clamp" title={m.context}>{m.context}</span>}</span>
      <span className="inbox-row-side"><b>{m.kind === "sprint" || m.kind === "improvement" || m.id.startsWith("work:") ? "Öffnen" : m.kind === "direct" ? "Antworten" : "Prüfen"} →</b><small>{when(m.at)}</small></span>
    </Link>)}</div>
    {!!data?.messages.length && <p className="inbox-note">Eine Nachricht verschwindet, sobald du an der verlinkten Stelle gehandelt hast; Erinnerungen mit <em>Erledigt</em>.</p>}
  </section>;
}

const tone = (s: ApprovalStatus) => s === "executed" || s === "approved" ? "ok" : s === "pending" || s === "executing" ? "wait" : s === "failed" ? "bad" : "off";
/** Text bleibt Text; eine reine Fehlermeldung des Werkzeugs wird ohne JSON-Hülle gezeigt. */
const ASSET_REF = /^asset:([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
/** Bild aus Smart Files direkt auf der Freigabeseite zeigen; ist es nicht (mehr) verfügbar, steht dort der Verweis. */
export function AssetValue({ approvalId, value }: { approvalId: number; value: string }) {
  const [failed, setFailed] = useState(false);
  const asset = ASSET_REF.exec(value.trim())?.[1];
  if (!asset || failed) return <>{value}</>;
  // eslint-disable-next-line @next/next/no-img-element -- geschützte Vorschau aus der Portal-API, kein statisches Asset
  return <img className="inbox-preview" alt="Vorschau des Bildes" loading="lazy" onError={() => setFailed(true)}
    src={"/api/workforce/approvals/preview?id=" + approvalId + "&asset=" + asset.toLowerCase()} />;
}
/** Fehlertext für Menschen; das vollständige Ergebnis steht unter „Technische Details“. */
function failureText(v: unknown): string {
  if (typeof v === "string") return v;
  const o = v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
  for (const k of ["error", "message", "reason"]) if (typeof o[k] === "string" && (o[k] as string).trim()) return o[k] as string;
  return "Die Aktion konnte nicht ausgeführt werden.";
}
function resultText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  const o = v as { error?: unknown };
  if (typeof v === "object" && !Array.isArray(v) && Object.keys(o).length === 1 && typeof o.error === "string") return o.error;
  return JSON.stringify(v, null, 1) ?? "";
}

export function ApprovalDetail({ id }: { id: number }) {
  const [approval, setApproval] = useState<Approval | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState(false), [note, setNote] = useState("");
  const { confirmAction, confirmationDialog } = useConfirmAction();
  const load = useCallback(() => api<{ approval: Approval; names?: Record<string, string> }>("/api/workforce/approvals?id=" + id)
    .then(d => { setApproval(d.approval); setNames(d.names ?? {}); return true; }).catch(e => { setError(e instanceof Error ? e.message : "Freigabe nicht erreichbar."); return false; }), [id]);
  useEffect(() => { void load(); }, [load]);
  // Ein Aufruf je Entscheidung; bei Fehlern wird nur der Stand neu gelesen, nie erneut entschieden.
  async function decide(decision: "approve" | "reject") {
    if (busy) return;
    setBusy(true); setError("");
    let failure = "";
    try { await api("/api/workforce/approvals", { id, decision, note: decision === "reject" ? note : "" }); }
    catch (e) { failure = e instanceof Error ? e.message : "Entscheidung nicht bestätigt."; }
    await load();
    if (failure) setError(failure);
    setBusy(false); setRejecting(false);
    window.dispatchEvent(new Event(INBOX_EVENT));
  }
  const a = approval, fields = a ? displayFields(a, names, fullDate) : null, args = a && !fields ? argEntries(a.args) : [];
  const result = a ? resultText(a.result) : "", action = a ? displayAction(a) : null;
  return <section className="stack inbox-page">
    <nav className="inbox-crumbs" aria-label="Pfad"><Link href="/dashboard/inbox">Nachrichten</Link><span>/</span><strong>Freigabe</strong></nav>
    {error && <div className="error" role="alert">{error}</div>}
    {!a && !error && <p className="inbox-empty">Freigabe wird geladen …</p>}
    {a && <article className="panel inbox-approval">
      <span className="inbox-eyebrow">FREIGABE · {effectLabel[a.effect].toUpperCase()}</span>
      <h1>{approvalTitle(a)}</h1>
      <p className="inbox-status" data-tone={tone(a.status)}>{statusLabel[a.status]}{a.status === "pending" && a.expiresAt && <small>bitte bis {when(a.expiresAt)} entscheiden</small>}</p>
      <p className="inbox-reason">{approvalReason(a)}</p>
      <h2>{a.status === "pending" ? "Das soll passieren" : a.status === "executed" ? "Das wurde ausgeführt" : "Angefragt war"}</h2>
      {fields ? (fields.length ? <dl className="inbox-args">{fields.map(f => <div key={f.label} data-long={f.long}><dt>{f.label}</dt><dd>{a.requestedByMe ? <AssetValue approvalId={a.id} value={f.value} /> : f.value}</dd></div>)}</dl>
          : <p className="inbox-note">Keine weiteren Angaben.</p>)
        : args.length ? <dl className="inbox-args">{args.map(e => <div key={e.key} data-long={e.long}><dt>{e.key}</dt><dd>{e.value}</dd></div>)}</dl>
          : <p className="inbox-note">Dieses Werkzeug wird ohne Parameter aufgerufen.</p>}
      {a.status === "executed" && <p className="inbox-outcome" data-tone="ok">Erfolgreich ausgeführt{a.executedAt ? " am " + fullDate(a.executedAt) : ""}.</p>}
      {a.status === "failed" && <p className="inbox-outcome" data-tone="bad" role="alert"><b>Fehler bei der Ausführung:</b> {failureText(a.result)}</p>}
      {a.note && <p className="inbox-decision-note"><b>Hinweis zur Entscheidung:</b> {a.note}</p>}
      <p className="inbox-meta">
        Angefragt von {a.agentName} {when(a.createdAt)}{a.initiatorName ? " im Auftrag von " + a.initiatorName : " (Zeitplan oder System)"}{a.taskId ? " · Aufgabe Nr. " + a.taskId : ""}
        {a.decidedByName && <> · entschieden von {a.decidedByName} {when(a.decidedAt)}</>}
      </p>
      <details className="inbox-tech"><summary>Technische Details</summary>
        <pre>{"Werkzeug: " + a.tool + (action ? " (" + toolLabel(a.tool) + ")" : "") + "\nParameter: " + JSON.stringify(a.args, null, 1) + (result ? "\nErgebnis: " + result : "")}</pre>
      </details>
      {a.status === "executing" && <p className="inbox-note" role="status">Die Aktion wurde freigegeben, ihr Ausgang ist noch nicht bestätigt. Sie wird nicht automatisch wiederholt.</p>}
      {a.status === "pending" && !a.canDecide && <p className="inbox-note" role="status">Diese Freigabe entscheidet jemand anderes.</p>}
      {a.canDecide && !rejecting && <div className="inbox-actions">
        <button disabled={busy} onClick={() => confirmAction({ title: "Anfrage freigeben?", confirmLabel: "Freigeben",
          description: <p>{a.agentName} wird danach sofort {action ?? "„" + toolLabel(a.tool) + "“ ausführen"}, mit genau diesen Angaben. Das lässt sich nicht automatisch rückgängig machen.</p>, onConfirm: () => void decide("approve") })}>{busy ? "Wird freigegeben …" : "Freigeben"}</button>
        <button className="secondary" disabled={busy} onClick={() => setRejecting(true)}>Ablehnen</button>
      </div>}
      {a.canDecide && rejecting && <form className="inbox-reject" onSubmit={e => { e.preventDefault(); void decide("reject"); }}>
        <label>Grund (freiwillig)<textarea rows={3} maxLength={2000} value={note} onChange={e => setNote(e.target.value)} placeholder="Wird an der Freigabe festgehalten." /></label>
        <div className="inbox-actions"><button className="inbox-danger" disabled={busy}>{busy ? "Wird abgelehnt …" : "Ablehnen"}</button><button type="button" className="secondary" disabled={busy} onClick={() => setRejecting(false)}>Abbrechen</button></div>
      </form>}
      {a.status === "pending" && <p className="inbox-note">Die Freigabe gilt nur für genau diese Angaben. Will {a.agentName} etwas anderes ausführen, kommt eine neue Anfrage.</p>}
    </article>}
    {confirmationDialog}
  </section>;
}
