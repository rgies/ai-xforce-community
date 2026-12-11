"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  approvalReason, approvalTitle, argEntries, effectLabel, statusLabel, toolLabel,
  type Approval, type ApprovalStatus, type InboxMessage,
} from "@/lib/approval-policy";
import { useConfirmAction } from "./confirm-dialog";
import "./inbox.css";

/** Nach einer Entscheidung sofort neu zählen, ohne auf den nächsten Seitenwechsel zu warten. */
const INBOX_EVENT = "xforce:inbox";
type InboxData = { version: 1; count: number; messages: InboxMessage[]; partial: boolean };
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
 * Lädt beim Öffnen, bei Rückkehr zum sichtbaren Tab und nach eigenen Entscheidungen.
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
  const open = !!data?.count;
  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible" && polls.current < 30) { polls.current++; load(); } }, 60000);
    return () => window.clearInterval(timer);
  }, [open, load]);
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
  return <section className="stack inbox-page">
    <header className="inbox-head">
      <div><span className="inbox-eyebrow">AI-XFORCE · NACHRICHTEN</span><h1>Nachrichten</h1></div>
      {data && <span className="inbox-open" data-empty={!data.count}>{data.count} offen</span>}
    </header>
    {error && <div className="error" role="alert">{error} <button className="secondary" onClick={load}>Erneut prüfen</button></div>}
    {data?.partial && <p className="inbox-note" role="status">Eine Quelle war gerade nicht erreichbar. Die Liste kann unvollständig sein.</p>}
    {data && !data.messages.length && <p className="inbox-empty">Keine offenen Nachrichten. Das Sprechblasensymbol in der Kopfzeile erscheint erst, wenn etwas auf dich wartet.</p>}
    <div className="inbox-rows">{data?.messages.map(m => <Link key={m.id} href={m.href} className="inbox-row" data-kind={m.kind}>
      <span className="inbox-icon" aria-hidden="true">{m.kind === "approval" ? "✓" : "◷"}</span>
      <span className="inbox-row-main"><small>{m.label}</small><strong className="inbox-clamp" title={m.title}>{m.title}</strong>{m.context && <span className="inbox-clamp" title={m.context}>{m.context}</span>}</span>
      <span className="inbox-row-side"><b>{m.kind === "approval" ? "Prüfen" : "Öffnen"} →</b><small>{when(m.at)}</small></span>
    </Link>)}</div>
    {!!data?.messages.length && <p className="inbox-note">Eine Nachricht verschwindet, sobald du an der verlinkten Stelle gehandelt hast.</p>}
  </section>;
}

const tone = (s: ApprovalStatus) => s === "executed" || s === "approved" ? "ok" : s === "pending" || s === "executing" ? "wait" : s === "failed" ? "bad" : "off";
/** Text bleibt Text; eine reine Fehlermeldung des Werkzeugs wird ohne JSON-Hülle gezeigt. */
function resultText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  const o = v as { error?: unknown };
  if (typeof v === "object" && !Array.isArray(v) && Object.keys(o).length === 1 && typeof o.error === "string") return o.error;
  return JSON.stringify(v, null, 1) ?? "";
}

export function ApprovalDetail({ id }: { id: number }) {
  const [approval, setApproval] = useState<Approval | null>(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false), [note, setNote] = useState("");
  const { confirmAction, confirmationDialog } = useConfirmAction();
  const load = useCallback(() => api<{ approval: Approval }>("/api/workforce/approvals?id=" + id)
    .then(d => { setApproval(d.approval); return true; }).catch(e => { setError(e instanceof Error ? e.message : "Freigabe nicht erreichbar."); return false; }), [id]);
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
  const a = approval, args = a ? argEntries(a.args) : [], result = a ? resultText(a.result) : "";
  return <section className="stack inbox-page">
    <nav className="inbox-crumbs" aria-label="Pfad"><Link href="/dashboard/inbox">Nachrichten</Link><span>/</span><strong>Freigabe</strong></nav>
    {error && <div className="error" role="alert">{error}</div>}
    {!a && !error && <p className="inbox-empty">Freigabe wird geladen …</p>}
    {a && <article className="panel inbox-approval">
      <span className="inbox-eyebrow">FREIGABE · {effectLabel[a.effect].toUpperCase()}</span>
      <h1>{approvalTitle(a)}</h1>
      <p className="inbox-status" data-tone={tone(a.status)}>{statusLabel[a.status]}<small>angefragt {when(a.createdAt)}</small></p>
      <dl className="inbox-facts">
        <div><dt>Werkzeug</dt><dd>{toolLabel(a.tool)}</dd></div>
        <div><dt>Warum Freigabe?</dt><dd>{approvalReason(a)}</dd></div>
        <div><dt>Ausgelöst von</dt><dd>{a.initiatorName ?? "Zeitplan oder System"}{a.taskId ? " · Aufgabe Nr. " + a.taskId : ""}</dd></div>
        {a.status === "pending" && <div><dt>Läuft ab</dt><dd>{when(a.expiresAt)}</dd></div>}
        {a.decidedByName && <div><dt>Entschieden von</dt><dd>{a.decidedByName} · {when(a.decidedAt)}</dd></div>}
      </dl>
      <h2>{a.status === "pending" ? "Das soll ausgeführt werden" : a.status === "executed" ? "Das wurde ausgeführt" : "Angefragte Aktion"}</h2>
      {args.length ? <dl className="inbox-args">{args.map(e => <div key={e.key}><dt>{e.key}</dt><dd>{e.value}</dd></div>)}</dl>
        : <p className="inbox-note">Dieses Werkzeug wird ohne Parameter aufgerufen.</p>}
      <details className="inbox-tech"><summary>Technische Details</summary><pre>{a.tool + " " + JSON.stringify(a.args, null, 1)}</pre></details>
      {a.note && <p className="inbox-decision-note"><b>Hinweis zur Entscheidung:</b> {a.note}</p>}
      {result && <><h2>{a.status === "failed" ? "Fehler bei der Ausführung" : "Ergebnis"}</h2><pre className="inbox-result">{result}</pre></>}
      {a.status === "executing" && <p className="inbox-note" role="status">Die Aktion wurde freigegeben, ihr Ausgang ist noch nicht bestätigt. Sie wird nicht automatisch wiederholt.</p>}
      {a.status === "pending" && !a.canDecide && <p className="inbox-note" role="status">Diese Freigabe entscheidet jemand anderes.</p>}
      {a.canDecide && !rejecting && <div className="inbox-actions">
        <button disabled={busy} onClick={() => confirmAction({ title: "Jetzt freigeben?", confirmLabel: "Freigeben und ausführen",
          description: <p>{a.agentName} führt „{toolLabel(a.tool)}“ sofort mit genau diesen Angaben aus. Das lässt sich nicht zurücknehmen.</p>, onConfirm: () => void decide("approve") })}>{busy ? "Wird ausgeführt …" : "Freigeben"}</button>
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
