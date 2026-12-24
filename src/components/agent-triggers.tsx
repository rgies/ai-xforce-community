"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { CardHead } from "@/components/personnel-dna";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ingressResult, senderRule, statusLabel, type AgentTrigger, type IngressEntry, type TriggerSummary, type TriggerType } from "@/lib/agent-triggers";
import "./plugins.css";
import "./agent-triggers.css";

type Data = { triggers: (AgentTrigger | TriggerSummary)[]; types: TriggerType[]; canManage: boolean; canOperate: boolean };
type Props = { memberId: number; agentName: string; address: string; reachability?: "internal" | "public"; contactPerson: string; onLoaded?: (triggers: (AgentTrigger | TriggerSummary)[]) => void };
const full = (t: AgentTrigger | TriggerSummary): t is AgentTrigger => "routeKey" in t;
const when = (v: string | null) => v ? new Date(v).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "–";
const tone = (s: string) => s === "active" ? "ok" : s === "error" ? "error" : s === "paused" ? "warn" : "neutral";
const AUTHSERV_HELP = "Steht in jeder Mail, die dein Postfach empfängt, im Kopf „Authentication-Results:“ vor dem ersten Semikolon (z. B. mx.example.com). Nur damit lässt sich die Echtheit eingehender Mails prüfen; ohne werden Mails nur protokolliert.";

/** Personalakte › Fähigkeiten › Auslöser: was einen KI-Mitarbeiter ohne Chat oder Aufgabe startet (v1 E-Mail-Eingang). Änderungen gelten sofort. */
export function AgentTriggers({ memberId, agentName, address, reachability, contactPerson, onLoaded }: Props) {
  const loadedRef = useRef(onLoaded); loadedRef.current = onLoaded;
  const [data, setData] = useState<Data | null>(null), [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState("");
  const [adding, setAdding] = useState<0 | 1 | 2 | 3>(0), [form, setForm] = useState({ name: "", authservId: "", routeKey: "" }), [editing, setEditing] = useState<number | null>(null), [ptype, setPtype] = useState("");
  const [logs, setLogs] = useState<Record<number, IngressEntry[]>>({}), [allLog, setAllLog] = useState<number | null>(null), [removing, setRemoving] = useState<AgentTrigger | null>(null);
  const loadedAt = useRef(0);
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/workforce/triggers?memberId=" + memberId, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) throw Error(body.error || "Auslöser nicht verfügbar.");
      setData(body); setError(""); loadedAt.current = Date.now(); loadedRef.current?.(body.triggers);
      if (body.canOperate) for (const t of body.triggers as AgentTrigger[]) void loadLog(t.id, 5);
    } catch (e) { setError(e instanceof Error ? e.message : "Auslöser nicht verfügbar."); }
  }, [memberId]); // eslint-disable-line react-hooks/exhaustive-deps
  async function loadLog(id: number, limit: number) {
    const res = await fetch("/api/workforce/triggers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "log", id, limit }) });
    const body = await res.json().catch(() => null);
    if (res.ok && body?.entries) setLogs(old => ({ ...old, [id]: body.entries }));
  }
  useEffect(() => { setData(null); setAdding(0); setEditing(null); setLogs({}); setAllLog(null); void load(); }, [load]);
  // Auto-Sync bei Rückkehr in den Tab (frühestens nach 30 Sekunden); offene Formulare bleiben unberührt.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible" && !adding && editing === null && !busy && Date.now() - loadedAt.current > 30000) void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load, adding, editing, busy]);

  async function act(label: string, req: object) {
    setBusy(label); setError(""); setMessage("");
    try {
      const res = await fetch("/api/workforce/triggers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
      const body = await res.json();
      if (!res.ok) throw Error(body.error || "Nicht bestätigt.");
      setMessage(body.message || "Gespeichert."); setAdding(0); setEditing(null);
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Nicht bestätigt."); } finally { setBusy(""); }
  }

  if (!data) return <article className="panel dna-card triggers"><CardHead icon="⚡" title="Auslöser" sub="Was ohne Chat oder Aufgabe startet"/>{error ? <p className="error">{error}</p> : <p role="status">Auslöser werden gelesen …</p>}</article>;
  const email = data.types.find(t => t.type === "email");
  const hasEmail = data.triggers.some(t => t.type === "email");
  const ready = !!email?.available && email.readyMemberIds.includes(memberId);
  const active = data.triggers.filter(t => t.status === "active").length;
  const authOk = /^[a-z0-9.-]{1,253}$/.test(form.authservId.trim().toLowerCase());
  // Arten aus Plugins (ab Plugin-Vertrag 6): nur Zeile mit Kennung beim Anbieter; der Workflow gehört dem Plugin.
  const plugins = data.types.filter(t => t.type !== "email"), pt = plugins.find(t => t.type === ptype), routeKey = form.routeKey.trim(), routeOk = /^[A-Za-z0-9._:+-]{1,120}$/.test(routeKey);

  return <article className="panel dna-card triggers" id="agent-triggers">
    <CardHead icon="⚡" title="Auslöser" sub={data.triggers.length ? active + " aktiv · Tools bestimmen, was " + agentName + " tut, Auslöser, was " + agentName + " ohne Chat oder Aufgabe startet" : "Tools bestimmen, was " + agentName + " tut, Auslöser, was " + agentName + " ohne Chat oder Auftrag startet"}
      action={data.canManage && !adding ? <button type="button" className="secondary small" disabled={!!busy} onClick={() => { setAdding(1); setPtype(""); setForm({ name: "", authservId: "", routeKey: "" }); }}>＋ Auslöser hinzufügen</button> : undefined}/>
    {message && <p className="success" role="status">{message}</p>}{error && <p className="error" role="alert">{error}</p>}

    {adding === 1 && <section className="trigger-add" aria-label="Auslöser hinzufügen, Schritt 1 von 2">
      <small className="trigger-step">AUSLÖSER HINZUFÜGEN · SCHRITT 1 VON 2</small><h3>Was soll {agentName} starten?</h3>
      {email ? <div className={"trigger-type" + (ready && !hasEmail ? "" : " off") + (!ptype ? " selected" : "")} onClick={() => setPtype("")}>
        <span className="trigger-icon" aria-hidden="true">✉️</span>
        <span><strong>E-Mail-Eingang</strong><small>{hasEmail ? "Ein KI-Mitarbeiter hat in v1 genau einen E-Mail-Eingang – bereits eingerichtet."
          : ready ? "Neue Mails an " + (address || "das Postfach") + " starten " + agentName + ". Postfach mit geprüftem IMAP-Zugang vorhanden."
          : !email.available ? "Zuerst unter System Setup › E-Mail › KI-Mitarbeiter den Modus 4 (eigenes Postfach je KI-Mitarbeiter) wählen."
          : "Zuerst unter System Setup › E-Mail › KI-Mitarbeiter ein Postfach mit IMAP-Zugang für " + agentName + " einrichten."}</small>
          {!ready && !hasEmail && <a href="/dashboard/workforce#email-mitarbeiter">Zu System Setup › E-Mail ›</a>}</span>
        <span className={"plugin-chip " + (hasEmail ? "neutral" : ready ? "ok" : "warn")}>{hasEmail ? "Bereits eingerichtet" : ready ? "Verfügbar" : "Voraussetzung fehlt"}</span>
      </div> : <p className="muted">Diese Installation bietet noch keine Auslöser an (n8n-Update nötig).</p>}
      {plugins.map(t => { const has = data.triggers.some(x => x.type === t.type), ok = t.available && t.readyMemberIds.includes(memberId) && !has;
        return <button type="button" key={t.type} className={"trigger-type" + (ok ? "" : " off") + (ptype === t.type ? " selected" : "")} disabled={!ok} aria-pressed={ptype === t.type} onClick={() => setPtype(t.type)}>
          <span className="trigger-icon" aria-hidden="true">🔌</span>
          <span><strong>{t.label}</strong><small>{has ? "Bereits eingerichtet." : (t.plugin ? "Aus dem Plugin " + t.plugin + ". " : "") + t.requirement}</small></span>
          <span className={"plugin-chip " + (has ? "neutral" : ok ? "ok" : "warn")}>{has ? "Bereits eingerichtet" : ok ? "Verfügbar" : "Voraussetzung fehlt"}</span></button>; })}
      <div className="actions"><button type="button" className="secondary" onClick={() => setAdding(0)}>Abbrechen</button><button type="button" disabled={ptype ? false : !ready || hasEmail} onClick={() => setAdding(ptype ? 3 : 2)}>Weiter: Einstellungen ›</button></div>
    </section>}

    {adding === 2 && <form className="trigger-add" aria-label="E-Mail-Eingang einrichten" onSubmit={e => { e.preventDefault(); if (authOk) void act("create", { action: "create", memberId, type: "email", settings: { authservId: form.authservId.trim().toLowerCase() }, ...(form.name.trim() ? { name: form.name.trim() } : {}) }); }}>
      <small className="trigger-step">AUSLÖSER HINZUFÜGEN · SCHRITT 2 VON 2</small><h3>E-Mail-Eingang für {agentName}</h3>
      <dl className="trigger-facts"><div><dt>Postfach</dt><dd>{address || "–"} · Ordner INBOX</dd></div>
        <div><dt>Wer darf {agentName} per E-Mail beauftragen?</dt><dd>{senderRule(reachability)}<small>Folgt aus der Erreichbarkeit in der Personalakte. {reachability === "public" ? "" : "Ist " + agentName + " Public, dürfen zusätzlich Absender der Whitelist schreiben."}</small></dd></div></dl>
      <label>authserv-id des eigenen Mailservers<input required value={form.authservId} maxLength={253} placeholder="mx.example.com" spellCheck={false} autoCapitalize="none" onChange={e => setForm({ ...form, authservId: e.target.value })}/><small>{AUTHSERV_HELP}</small></label>
      <label>Name <small className="muted">optional</small><input value={form.name} maxLength={80} placeholder="E-Mail-Eingang" onChange={e => setForm({ ...form, name: e.target.value })}/></label>
      <ol className="trigger-flow"><li>Absender prüfen (intern bzw. Whitelist) und Echtheit (DMARC). Sonst: nicht bearbeiten, nur protokollieren.</li>
        <li>Inhalt gilt als nicht vertrauenswürdige Eingabe; höchstens drei Anhänge (PDF, PNG, JPEG, Text).</li>
        <li>{agentName} bearbeitet die Mail wie einen Auftrag; die Antwort geht über das eigene Postfach.</li>
        <li>Alles mit Wirkung nach außen läuft über das Autonomie-Gate. Höchstens 20 Läufe je Stunde, 5 je Absender.</li></ol>
      <p className="muted">Übernommene Mails werden als gelesen markiert. Mails, die vor dem Aktivieren oder während einer Pause eingehen, werden nur protokolliert.</p>
      <div className="actions"><button type="button" className="secondary" disabled={!!busy} onClick={() => setAdding(1)}>‹ Zurück</button><button type="submit" disabled={!authOk || !!busy}>{busy === "create" ? "IMAP-Zugang wird geprüft …" : "Prüfen und aktivieren"}</button></div>
    </form>}

    {adding === 3 && pt && <form className="trigger-add" aria-label={pt.label + " einrichten"} onSubmit={e => { e.preventDefault(); if (routeOk) void act("create", { action: "create", memberId, type: pt.type, routeKey, ...(form.name.trim() ? { name: form.name.trim() } : {}) }); }}>
      <small className="trigger-step">AUSLÖSER HINZUFÜGEN · SCHRITT 2 VON 2</small><h3>{pt.label} für {agentName}</h3>
      <label>{pt.routeKeyLabel || "Kennung beim Anbieter"}<input required value={form.routeKey} maxLength={120} placeholder="z. B. Telefonnummer-ID" spellCheck={false} autoCapitalize="none" autoFocus onChange={e => setForm({ ...form, routeKey: e.target.value })}/><small>Steht auf der Seite des Plugins (Plugins › Setup). Eine Kennung gehört zu genau einem KI-Mitarbeiter.</small></label>
      <label>Name <small className="muted">optional</small><input value={form.name} maxLength={80} placeholder={pt.label} onChange={e => setForm({ ...form, name: e.target.value })}/></label>
      <ol className="trigger-flow"><li>Nur interne Absender der Whitelist (Telefonnummer wie +4917012345678, Art intern); andere Nachrichten werden nur protokolliert.</li>
        <li>{agentName} bearbeitet die Nachricht wie einen Auftrag; die Antwort stellt das Plugin dem Absender zu.</li>
        <li>Alles mit Wirkung nach außen läuft über das Autonomie-Gate.</li></ol>
      <div className="actions"><button type="button" className="secondary" disabled={!!busy} onClick={() => setAdding(1)}>‹ Zurück</button><button type="submit" disabled={!routeOk || !!busy}>{busy === "create" ? "Wird angelegt …" : "Aktivieren"}</button></div>
    </form>}

    {!adding && !data.triggers.length && <p className="muted">Kein Auslöser. {agentName} startet nur über Chat, Aufgaben und Teams.</p>}
    {!adding && data.triggers.map(t => <section key={t.id} className={"trigger-card " + tone(t.status)}>
      <div className="trigger-head"><span className="trigger-icon" aria-hidden="true">{t.type === "email" ? "✉️" : "🔌"}</span>
        <span><strong>{t.name || (t.type === "email" ? "E-Mail-Eingang" : t.type)}</strong>{full(t) && <small>{t.routeKey}{t.type === "email" ? " · Ordner INBOX" : ""}</small>}</span>
        <span className={"plugin-chip " + tone(t.status)}>{statusLabel(t.status)}</span>
        {full(t) && <small className="muted">{t.status === "error" ? t.statusDetail || "Abruf gestört" : "zuletzt geprüft " + when(t.checkedAt)}</small>}</div>
      <dl className="trigger-facts">
        <div><dt>Wer darf auslösen</dt><dd>{t.type === "email" ? senderRule(reachability) + " · Erreichbarkeit " + (reachability === "public" ? "Public" : "Intern") : "Nur interne Absender der Whitelist"}</dd></div>
        {full(t) && t.type === "email" && <><div><dt>Mengenbremse</dt><dd>20 Läufe je Stunde, 5 je Absender</dd></div>
          <div><dt>Freigaben an</dt><dd>{contactPerson ? "Bezugsperson: " + contactPerson : "Bezugsperson fehlt – Freigaben gehen an Administratoren und Systembetreuer"}</dd></div>
          {data.canManage && <div><dt>authserv-id</dt><dd>{t.authservId || <span className="error">fehlt – Mails werden nur protokolliert</span>}</dd></div>}</>}
      </dl>
      {editing === t.id && full(t) && <form className="trigger-edit" onSubmit={e => { e.preventDefault(); if (authOk) void act("update", { action: "update", id: t.id, name: form.name.trim() || "E-Mail-Eingang", settings: { authservId: form.authservId.trim().toLowerCase() } }); }}>
        <label>Name<input value={form.name} maxLength={80} onChange={e => setForm({ ...form, name: e.target.value })}/></label>
        <label>authserv-id des eigenen Mailservers<input required value={form.authservId} maxLength={253} spellCheck={false} autoCapitalize="none" onChange={e => setForm({ ...form, authservId: e.target.value })}/><small>{AUTHSERV_HELP}</small></label>
        <div className="actions"><button type="button" className="secondary" disabled={!!busy} onClick={() => setEditing(null)}>Abbrechen</button><button type="submit" disabled={!authOk || !!busy}>Speichern</button></div>
      </form>}
      {data.canOperate && full(t) && <div className="trigger-log">
        <h4>{allLog === t.id ? "Eingänge (letzte 100)" : "Letzte Eingänge"}</h4>
        {!logs[t.id] ? <p className="muted">Wird gelesen …</p> : !logs[t.id].length ? <p className="muted">Noch keine Eingänge.</p> :
          <div className="plugin-table-wrap"><table className="plugin-table"><thead><tr><th>Eingang</th><th>Absender</th><th>Betreff</th><th>Ergebnis</th></tr></thead>
            <tbody>{logs[t.id].map(e => { const r = ingressResult(e); return <tr key={e.id}><th scope="row" data-label="Eingang">{when(e.receivedAt)}</th><td data-label="Absender">{e.sender || "–"}</td><td data-label="Betreff">{e.subject || "–"}</td><td data-label="Ergebnis"><span className={"plugin-chip " + r.tone}>{r.label}</span></td></tr>; })}</tbody></table></div>}
        {allLog !== t.id && <button type="button" className="dna-edit-link" onClick={() => { setAllLog(t.id); void loadLog(t.id, 100); }}>Alle Eingänge ›</button>}
        <small className="muted">Inhalte werden nicht gespeichert, nur Absender, Betreff und Ergebnis. Nicht bearbeitete Mails bleiben im Postfach (als gelesen markiert).</small>
      </div>}
      {data.canOperate && full(t) && editing !== t.id && <div className="actions">
        {t.status === "active" ? <button type="button" className="secondary" disabled={!!busy} onClick={() => void act("pause", { action: "pause", id: t.id })}>Pausieren</button>
          : <button type="button" className="secondary" disabled={!!busy} onClick={() => void act("resume", { action: "resume", id: t.id })}>{t.status === "error" ? "Neu verbinden" : "Fortsetzen"}</button>}
        {data.canManage && t.type === "email" && <button type="button" className="secondary" disabled={!!busy} onClick={() => { setEditing(t.id); setForm({ name: t.name, authservId: t.authservId, routeKey: "" }); }}>Bearbeiten</button>}
        {data.canManage && <button type="button" className="secondary danger" disabled={!!busy} onClick={() => setRemoving(t)}>Entfernen</button>}
      </div>}
    </section>)}
    <small className="muted">Änderungen an Auslösern gelten sofort und brauchen keine neue Version der Personalakte. Anlegen, Ändern und Entfernen dürfen Administratoren, Pausieren, Fortsetzen und Eingänge auch Systembetreuer. In E-Mail-Läufen nutzt {agentName} nur Company Brain, die Antwort an den Absender und die zugeordneten Tools über das Autonomie-Gate. Die Einstellungen liegen in n8n (Tabelle Agent Triggers) und lassen sich auch ohne Portal pflegen.</small>
    {removing && <ConfirmDialog title={"Auslöser entfernen: " + (removing.name || "E-Mail-Eingang")} confirmLabel="Auslöser entfernen" danger onCancel={() => setRemoving(null)} onConfirm={() => { const t = removing; setRemoving(null); void act("remove", { action: "remove", id: t.id }); }}>
      <p>{removing.type === "email" ? "Neue Mails an " + removing.routeKey + " starten " + agentName + " dann nicht mehr. Postfach, Zugangsdaten und Eingangsprotokoll bleiben erhalten." : "Neue Nachrichten an " + removing.routeKey + " starten " + agentName + " dann nicht mehr. Das Plugin und das Eingangsprotokoll bleiben erhalten."}</p>
    </ConfirmDialog>}
  </article>;
}
