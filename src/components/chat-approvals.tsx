"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AssetValue } from "@/components/inbox";
import {
  approvalReason, approvalTitle, argEntries, CHAT_CONTINUE_MS, displayFields, effectLabel, INBOX_EVENT, isTaskProposal, parseChatApprovals, proposalCard, statusLabel, type Approval,
} from "@/lib/approval-policy";
import "./chat-approvals.css";

/**
 * Freigabe im Chat (Entscheidung 2026-12-17, Robert): offene Freigaben, die eine Nachricht in diesem Gespräch ausgelöst hat,
 * stehen als Karte im Verlauf und lassen sich dort entscheiden. Zusätzlich zur Nachrichtenzentrale, die unverändert bleibt.
 * Entschieden wird über denselben Aufruf wie auf der Freigabeseite; Rechte prüft die Approvals API. Ein Aufruf je Klick,
 * bei Fehlern wird nur neu gelesen, nie erneut entschieden.
 */
type Data = { approvals: Approval[]; continuing: string[]; names: Record<string, string> };
const EMPTY: Data = { approvals: [], continuing: [], names: {} };
// Nachsehen, solange der Server „arbeitet weiter“ melden kann; ein Abruf mehr, damit danach sicher der letzte Stand steht.
const POLL_MS = 5000, POLL_MAX = CHAT_CONTINUE_MS / POLL_MS + 1;
const fullDate = (iso: string) => new Date(iso).toLocaleString("de-DE", { weekday: "short", day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " Uhr";
const until = (iso: string) => new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

async function readJson(response: Response): Promise<{ version?: unknown; error?: unknown } | null> {
  try { return await response.json(); } catch { return null; }
}

export function ChatApprovals({ conversationId, onDelivered, onLayout, onState }: { conversationId: string | null; onDelivered: () => void; onLayout: (force?: boolean) => void; onState?: (approvals: Approval[]) => void }) {
  const [data, setData] = useState<Data>(EMPTY), [error, setError] = useState("");
  const [busy, setBusy] = useState<number | null>(null), [rejecting, setRejecting] = useState<number | null>(null), [note, setNote] = useState("");
  const active = useRef(conversationId), inFlight = useRef(false), lastLoad = useRef(0), polls = useRef(0), seen = useRef(new Set<number>());
  const delivered = useRef(onDelivered), layout = useRef(onLayout);
  delivered.current = onDelivered; layout.current = onLayout;
  active.current = conversationId;

  const load = useCallback(async () => {
    const id = active.current;
    if (!id || inFlight.current) return;
    inFlight.current = true; lastLoad.current = Date.now();
    try {
      const response = await fetch("/api/workforce/approvals?conversation=" + encodeURIComponent(id), { cache: "no-store" });
      const body = await readJson(response);
      if (active.current !== id) return;
      // 404 ohne AI-Workforce: keine Freigaben in dieser Installation, still bleiben.
      if (response.status === 404) { setData(EMPTY); return; }
      if (!response.ok || body?.version !== 1) throw Error(typeof body?.error === "string" ? body.error : "Freigaben dieses Gesprächs nicht erreichbar.");
      const next = parseChatApprovals(body);
      setData(prev => JSON.stringify(prev) === JSON.stringify({ approvals: next.approvals, continuing: next.continuing, names: next.names }) ? prev
        : { approvals: next.approvals, continuing: next.continuing, names: next.names });
      setError("");
      // Ergebnis oder Antwort nach der Entscheidung wurde gerade ins Gespräch geschrieben: Verlauf nachladen.
      if (next.delivered) delivered.current();
    } catch (e) {
      if (active.current === id) setError(e instanceof Error ? e.message : "Freigaben dieses Gesprächs nicht erreichbar.");
    } finally { inFlight.current = false; }
  }, []);

  // Neues Gespräch: frisch laden; danach bei jedem Hinweis der Nachrichtenzentrale (Chat-Antwort, Live-Signal, Entscheidung woanders).
  useEffect(() => {
    setData(EMPTY); setError(""); setRejecting(null); setNote(""); polls.current = 0; seen.current = new Set();
    if (!conversationId) return;
    void load();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onInbox = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { if (Date.now() - lastLoad.current > 1000) void load(); }, 400);
    };
    const onVisible = () => { if (document.visibilityState === "visible") onInbox(); };
    window.addEventListener(INBOX_EVENT, onInbox);
    document.addEventListener("visibilitychange", onVisible);
    return () => { if (timer) clearTimeout(timer); window.removeEventListener(INBOX_EVENT, onInbox); document.removeEventListener("visibilitychange", onVisible); };
  }, [conversationId, load]);

  // Solange eine Aktion läuft oder der KI-Mitarbeiter weiterarbeitet, zeitlich begrenzt nachsehen (Rückfall ohne Live-Signal).
  // Als Intervall und unabhängig von `data`: Ein Abruf ohne Änderung zeichnet nicht neu und darf das Nachsehen nicht beenden.
  const working = data.continuing.length > 0 || data.approvals.some(a => a.status === "approved" || a.status === "executing");
  useEffect(() => {
    if (!working || !conversationId) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible" || polls.current >= POLL_MAX) return;
      polls.current++; void load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [working, conversationId, load]);

  // Eine neue offene Freigabe holt den Verlauf ans Ende, damit die Karte sichtbar ist; sonst nur mitlaufen, wenn er schon am Ende stand.
  useEffect(() => {
    const fresh = data.approvals.some(a => a.status === "pending" && !seen.current.has(a.id));
    for (const a of data.approvals) seen.current.add(a.id);
    layout.current(fresh);
  }, [data, error, rejecting]);

  useEffect(() => { onState?.(data.approvals); }, [data, onState]);

  async function decide(a: Approval, decision: "approve" | "reject") {
    if (busy !== null) return;
    setBusy(a.id); setError("");
    let failure = "";
    try {
      const response = await fetch("/api/workforce/approvals", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: a.id, decision, note: decision === "reject" ? note : "" }) });
      const body = await readJson(response);
      if (!response.ok || body?.version !== 1) failure = typeof body?.error === "string" ? body.error : "Entscheidung nicht bestätigt. Bitte den Stand der Freigabe prüfen; nicht blind wiederholen.";
    } catch { failure = "Entscheidung nicht bestätigt. Bitte den Stand der Freigabe prüfen; nicht blind wiederholen."; }
    polls.current = 0;
    // Einen gerade laufenden Abruf abwarten, damit danach sicher der neue Stand gelesen wird.
    for (let i = 0; inFlight.current && i < 100; i++) await new Promise(r => setTimeout(r, 100));
    await load();
    if (failure) setError(failure);
    setBusy(null); setRejecting(null); setNote("");
    window.dispatchEvent(new Event(INBOX_EVENT));
  }

  if (!conversationId || (!data.approvals.length && !data.continuing.length && !error)) return null;
  return <div className="chat-approvals">
    {data.approvals.map(a => {
      const fields = displayFields(a, data.names, fullDate) ?? argEntries(a.args).map(e => ({ label: e.key, value: e.value, long: e.long }));
      const open = a.status === "pending", proposal = isTaskProposal(a), card = proposalCard(a, data.names, fullDate);
      return <section key={a.id} className="chat-approval" data-effect={a.effect} data-status={a.status} aria-label={(proposal ? "Aufgabenvorschlag Nr. " : "Freigabe Nr. ") + a.id}>
        <header className="chat-approval-head">
          <span className="chat-approval-eyebrow">{proposal ? "Aufgabenvorschlag von " + a.agentName : (open ? "Freigabe nötig" : "Freigabe") + " · " + effectLabel[a.effect]}</span>
          <Link className="chat-approval-link" href={"/dashboard/inbox/approvals/" + a.id}>Details</Link>
        </header>
        <strong className="chat-approval-title">{card ? card.title : approvalTitle(a)}</strong>
        {card ? <>
          {card.reason && <p className="chat-approval-reason">{card.reason}</p>}
          <dl className="chat-approval-args"><div><dt>Zuständig</dt><dd>{card.who}</dd></div><div><dt>Start</dt><dd>{card.when}</dd></div></dl>
          {card.details.length > 0 && <details className="chat-approval-more"><summary>Anweisung und Details anzeigen</summary>
            <dl className="chat-approval-args">{card.details.map(f => <div key={f.label} data-long={f.long}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl></details>}
        </> : <>
          <p className="chat-approval-reason">{approvalReason(a)}</p>
          {fields.length > 0 && <dl className="chat-approval-args">{fields.map(f => <div key={f.label} data-long={f.long}>
            <dt>{f.label}</dt><dd><AssetValue approvalId={a.id} value={f.value} /></dd></div>)}</dl>}
        </>}
        <p className="chat-approval-status" role="status">
          {open ? (a.canDecide ? "Wartet auf deine Entscheidung" : "Wartet auf die Entscheidung der zuständigen Person") : statusLabel[a.status]}
          {open && a.expiresAt && <small> · bis {until(a.expiresAt)}</small>}
          {a.status === "executing" && <small> · Ausgang noch nicht bestätigt, wird nicht automatisch wiederholt</small>}
        </p>
        {open && a.canDecide && rejecting !== a.id && <div className="chat-approval-actions">
          <button type="button" disabled={busy !== null} onClick={() => void decide(a, "approve")}>{busy === a.id ? (proposal ? "Wird angelegt …" : "Wird freigegeben …") : proposal ? "Aufgabe anlegen" : "Freigeben"}</button>
          <button type="button" className="secondary" disabled={busy !== null} onClick={() => { setRejecting(a.id); setNote(""); }}>Ablehnen</button>
        </div>}
        {open && a.canDecide && rejecting === a.id && <form className="chat-approval-reject" onSubmit={e => { e.preventDefault(); void decide(a, "reject"); }}>
          <label>Grund (freiwillig)<textarea rows={2} maxLength={2000} value={note} onChange={e => setNote(e.target.value)} placeholder={proposal ? "Was soll anders sein? Dann schlägt " + a.agentName + " es neu vor." : "Wird an der Freigabe festgehalten."} autoFocus /></label>
          <div className="chat-approval-actions">
            <button className="chat-approval-danger" disabled={busy !== null}>{busy === a.id ? "Wird abgelehnt …" : "Ablehnen"}</button>
            <button type="button" className="secondary" disabled={busy !== null} onClick={() => setRejecting(null)}>Zurück</button>
          </div>
        </form>}
        {open && a.canDecide && !card && <p className="chat-approval-hint">Gilt nur für genau diese Angaben. Du kannst auch später über die Nachrichtenzentrale entscheiden.</p>}
      </section>;
    })}
    {data.continuing.map(name => <p key={name} className="chat-approval-continue" role="status">
      <span className="chat-thinking-dots" aria-hidden="true"><span /><span /><span /></span>{name} arbeitet nach der Entscheidung weiter …
    </p>)}
    {error && <p className="chat-approval-error" role="alert">{error} <button type="button" className="secondary" disabled={busy !== null} onClick={() => void load()}>Erneut prüfen</button></p>}
  </div>;
}
