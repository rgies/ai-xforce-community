"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { shouldAutoSync } from "@/lib/config-auto-sync";
import { INBOX_EVENT } from "@/lib/approval-policy";
import { ConfigCardHead, SetupInfo, type SectionStatus } from "@/components/system-config-ui";
import { ImprovementList } from "@/components/improvement-finding";
import { capPercent, formatCost, INTERVALS, parseImproveState, readCap, type Finding, type ImproveInterval, type ImproveState } from "@/lib/improvement-policy";
import "./improvement.css";

const when = (v: string) => new Date(v).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const capText = (v: number) => v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function improvementStatus(s: ImproveState): SectionStatus {
  const open = s.findings.filter(f => f.status === "open").length;
  if (!s.enabled) return { state: "info", badge: "Aus", detail: "Es wird nichts gemessen" };
  return open ? { state: "notice", badge: open === 1 ? "1 Hinweis" : open + " Hinweise", detail: "Warten auf deine Entscheidung" } : { state: "ok", badge: "✓ Aktiv", detail: s.lastChecked ? "Zuletzt geprüft: " + when(s.lastChecked) : "Noch keine Prüfung" };
}

/** System Setup › Selbstverbesserung: Hauptschalter, Takt, Monatsobergrenze, Hinweise und Protokoll des Agenten-Coachs (n8n führend). */
export function ImprovementPanel({ active, onStatus }: { active: boolean; onStatus: (s: SectionStatus) => void }) {
  const [state, setState] = useState<ImproveState | null>(null), [loading, setLoading] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [interval, setIntervalKey] = useState<ImproveInterval>("weekly"), [cap, setCap] = useState("");
  const lastAttempt = useRef(0), sequence = useRef(0), blocked = useRef(true), seen = useRef("");
  const dirty = !!state && (interval !== state.interval || readCap(cap) !== state.monthlyCapUsd);
  blocked.current = dirty || loading || busy;
  const apply = useCallback((s: ImproveState, reset: boolean) => { setState(s); if (reset) { setIntervalKey(s.interval); setCap(capText(s.monthlyCapUsd)); } onStatus(improvementStatus(s)); }, [onStatus]);
  const load = useCallback(async (reset = true) => {
    const seq = ++sequence.current; lastAttempt.current = Date.now(); setLoading(true);
    try {
      const res = await fetch("/api/workforce/improvement", { cache: "no-store" }), data = await res.json();
      if (!res.ok) throw Error(data.error || "Selbstverbesserung nicht verfügbar.");
      if (seq === sequence.current) { apply(parseImproveState({ version: 1, ...data }), reset); setError(""); }
    } catch (e) { if (seq === sequence.current) { const text = e instanceof Error ? e.message : "Selbstverbesserung nicht verfügbar."; setError(text); onStatus({ state: "info", badge: "Nicht verfügbar", detail: text }); } }
    finally { if (seq === sequence.current) setLoading(false); }
  }, [apply, onStatus]);
  const send = useCallback(async (body: object, reset: boolean) => {
    ++sequence.current; setLoading(false);
    const res = await fetch("/api/workforce/improvement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), data = await res.json().catch(() => null);
    if (!res.ok) throw Error(data?.error || "Änderung nicht bestätigt. Bitte Stand prüfen.");
    const next = parseImproveState({ version: 1, ...data }); apply(next, reset); return next;
  }, [apply]);
  useEffect(() => {
    void load();
    const onVisible = () => { if (shouldAutoSync({ now: Date.now(), lastAttempt: lastAttempt.current, visible: document.visibilityState === "visible", blocked: blocked.current })) void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { ++sequence.current; document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);
  // Wer die Hinweise vor sich hat, braucht die Sammelnachricht nicht mehr.
  const digest = state?.digest?.at ?? "";
  useEffect(() => {
    if (!active || !digest || seen.current === digest) return;
    seen.current = digest;
    void send({ action: "seen" }, false).then(() => window.dispatchEvent(new Event(INBOX_EVENT))).catch(() => { /* Die Nachricht bleibt dann stehen. */ });
  }, [active, digest, send]);
  // Zeitlich begrenztes Nachfragen nur, solange eine Prüfung läuft.
  const running = !!state?.running;
  useEffect(() => {
    if (!running) return;
    let polls = 0;
    const timer = window.setInterval(() => { if (++polls > 60) window.clearInterval(timer); else if (document.visibilityState === "visible") void load(false); }, 5000);
    return () => window.clearInterval(timer);
  }, [running, load]);

  async function act(body: object, done: string, reset = false) {
    if (busy) return; setBusy(true); setError(""); setMessage("");
    try { await send(body, reset); setMessage(done); } catch (e) { setError(e instanceof Error ? e.message : "Änderung nicht bestätigt. Bitte Stand prüfen."); } finally { setBusy(false); }
  }
  const capValue = readCap(cap);
  const save = (enabled: boolean, done: string) => state && act({ action: "save", enabled, interval: enabled === state.enabled ? interval : state.interval, monthlyCapUsd: enabled === state.enabled ? capValue : state.monthlyCapUsd, expectedRevision: state.revision }, done, enabled === state.enabled);
  async function decide(f: Finding, decision: "done" | "rejected") { await send({ action: "decide", id: f.id, decision }, false); }
  async function check() {
    if (busy) return; setBusy(true); setError(""); setMessage("");
    try { await send({ action: "run" }, false); setMessage("Prüfung gestartet. Das Ergebnis erscheint gleich im Protokoll."); await new Promise(r => setTimeout(r, 2500)); await load(false); }
    catch (e) { setError(e instanceof Error ? e.message : "Prüfung nicht gestartet."); } finally { setBusy(false); }
  }
  if (!state) return <section className="config-card"><ConfigCardHead title="Selbstverbesserung" text="Recursive Self-Improvement: Das System erkennt selbst, wo es besser werden kann" />
    {loading ? <p role="status" className="config-note">Wird aus n8n gelesen …</p> : <p role="alert" className="error">{error} <button type="button" className="secondary" onClick={() => void load()}>Erneut versuchen</button></p>}</section>;
  const percent = capPercent(state.spentUsd, state.monthlyCapUsd), reached = state.spentUsd >= state.monthlyCapUsd;
  return <>
    <section className="config-card">
      <ConfigCardHead title="Selbstverbesserung" text="Recursive Self-Improvement: Das System erkennt selbst, wo es besser werden kann"
        aside={<button type="button" role="switch" aria-checked={state.enabled} aria-label="Selbstverbesserung" className="improvement-switch" disabled={busy} onClick={() => void save(!state.enabled, state.enabled ? "Selbstverbesserung ausgeschaltet." : "Selbstverbesserung eingeschaltet. Gemessen wird ab jetzt.")}><span aria-hidden="true" />{state.enabled ? "An" : "Aus"}</button>} />
      <p className="config-note">{state.enabled ? "Nach jedem Lauf hält das System Kennzahlen fest, ohne Inhalte und ohne Modell. Im eingestellten Takt liest der Agenten-Coach auffällige Läufe und gibt Hinweise. Er ändert nie selbst etwas." : "Ausgeschaltet: Es wird nichts gemessen, kein Modell aufgerufen und nichts gemeldet. Frühere Hinweise und das Protokoll bleiben lesbar."}</p>
      {error && <p role="alert" className="error">{error}</p>}
      {message && <p role="status" className="success">{message}</p>}
      {state.enabled && <form className="improvement-form" onSubmit={e => { e.preventDefault(); if (dirty && capValue !== null) void save(true, "Einstellungen gespeichert."); }}>
        <label>Takt<select value={interval} disabled={busy} onChange={e => { setIntervalKey(e.target.value as ImproveInterval); setMessage(""); }}>{INTERVALS.map(i => <option key={i.id} value={i.id}>{i.label}</option>)}</select>
          <small className="muted">{state.running ? "Eine Prüfung läuft gerade." : state.nextAt ? "Nächste Prüfung um den " + new Date(state.nextAt).toLocaleDateString("de-DE") : ""}</small></label>
        <label>Obergrenze pro Monat (US-Dollar)<input inputMode="decimal" value={cap} disabled={busy} aria-invalid={capValue === null} onChange={e => { setCap(e.target.value); setMessage(""); }} />
          <small className="muted">{capValue === null ? "Bitte einen Betrag von 0 bis 1.000 mit höchstens zwei Nachkommastellen eingeben." : "Danach liest der Coach bis zum nächsten Monat nichts mehr, gemessen wird weiter."}</small></label>
        <div className="improvement-meter"><div><span>Diesen Monat verbraucht</span><strong>{formatCost(state.spentUsd)}</strong></div>
          <progress max={100} value={percent} aria-label="Anteil der Obergrenze" /><small className="muted">{reached ? "Obergrenze erreicht" : percent + " % der Obergrenze"} · {state.measuredRuns} Läufe in 7 Tagen gemessen</small></div>
        <div className="config-card-foot"><button type="button" className="secondary" disabled={busy || state.running || dirty} onClick={() => void check()}>{state.running ? "Prüfung läuft …" : "Jetzt prüfen"}</button><button type="submit" disabled={busy || !dirty || capValue === null}>Speichern</button></div>
      </form>}
    </section>
    <section className="config-card">
      <ConfigCardHead title="Hinweise" text="Was besser laufen könnte. Du entscheidest, was davon umgesetzt wird" />
      <ImprovementList findings={state.findings} showAgent empty={state.lastChecked ? "Zurzeit gibt es keine offenen Hinweise." : state.enabled ? "Noch keine Prüfung. Die ersten Hinweise brauchen einige Läufe." : "Noch keine Hinweise."} onDecide={decide} />
    </section>
    <section className="config-card">
      <ConfigCardHead title="Protokoll" text="Die letzten 20 Prüfungen" />
      {state.runs.length ? <div className="setup-table-wrap"><table className="setup-table">
        <thead><tr><th scope="col">Zeitpunkt</th><th scope="col">Gelesen</th><th scope="col">Neue Hinweise</th><th scope="col">Kosten</th></tr></thead>
        <tbody>{state.runs.map(r => <tr key={r.id}>
          <th scope="row"><strong>{when(r.startedAt)}</strong><small>{r.trigger === "manual" ? "Von Hand gestartet" : "Nach Zeitplan"}</small></th>
          <td data-label="Gelesen"><span className="improvement-stack"><span>{r.status === "running" ? "Läuft …" : r.status === "failed" ? "Abgebrochen" : r.checked.length ? r.checked.join(", ") : "Niemand"}</span>{r.note && <small>{r.note}</small>}</span></td>
          <td data-label="Neue Hinweise">{r.findings}</td><td data-label="Kosten" className="improvement-cost">{formatCost(r.costUsd)}</td></tr>)}</tbody>
      </table></div> : <p className="config-note">Noch keine Prüfung.</p>}
      <SetupInfo>Private Gespräche, E-Mails und WhatsApp liest der Coach nie. Rechte, Autonomie, Limits, Modelle, Skills und Prompts ändert er nie. Ohne Portal pflegbar in den n8n-Tabellen „ai_xforce_improve_settings“, „ai_xforce_improve_findings“ und „ai_xforce_improve_notes“.</SetupInfo>
    </section>
  </>;
}
