"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirmAction } from "@/components/confirm-dialog";
import { ConfigCardHead, icons, type SectionStatus } from "@/components/system-config-ui";
import { shouldAutoSync } from "@/lib/config-auto-sync";
import { canStartUpdate, requestAnswered, RESULT_LABELS, searchFoundNothing, STEP_LABELS, updateAvailable, visibleResult, type Release, type RunState, type StepState, type UpdatePending, type UpdateState, type UpdateView } from "@/lib/system-update";
import "./update-panel.css";

const when = (v: string) => new Date(v).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const day = (v: string) => new Date(v).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
const short = (r: Release) => r.revision.slice(0, 7);
const stand = (r: Release) => r.created ? "Stand " + day(r.created) : "Stand unbekannt";
const STEP_TEXT: Record<StepState, string> = { waiting: "Wartet", running: "Läuft …", done: "Erledigt", failed: "Nicht gelungen", skipped: "Nicht ausgeführt" };
const RESULT_TITLE: Partial<Record<RunState, string>> = { success: "Update erfolgreich", rolled_back: "Update nicht übernommen, die vorige Version läuft wieder", failed: "Update nicht ausgeführt", incomplete: "Update nicht vollständig", broken: "Das Portal braucht Hilfe auf dem Server" };
const POLL_MS = 3000, MAX_POLLS = 2400, LATE_MS = 20_000;
const SERVICE_COMMAND = "sudo python3 ops/update-service.py ";

export function updateStatus(s: UpdateState | null): SectionStatus {
  if (!s) return { state: "info", badge: "Einrichtung offen", detail: "Update-Dienst fehlt auf dem Server" };
  if (s.run?.state === "running") return { state: "info", badge: "Update läuft", detail: "Das Portal startet dabei kurz neu" };
  if (s.run?.state === "incomplete" || s.run?.state === "broken") return { state: "warn", badge: "Unvollständig", detail: "Letztes Update prüfen" };
  if (updateAvailable(s)) return { state: "notice", badge: "Update verfügbar", detail: s.available ? stand(s.available) : "" };
  if (s.checkError) return { state: "info", badge: "Nicht geprüft", detail: "Suche nach Updates fehlgeschlagen" };
  return { state: "ok", badge: "✓ Aktuell", detail: s.installed ? stand(s.installed) : "" };
}

/** System Setup › Update: Versionen, Start, Fortschritt und Protokoll. Ausgeführt wird alles vom Update-Dienst auf dem Server. */
export function UpdatePanel({ onStatus }: { onStatus: (s: SectionStatus) => void }) {
  const [state, setState] = useState<UpdateState | null>(null), [loaded, setLoaded] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [pending, setPending] = useState<UpdatePending | null>(null), [search, setSearch] = useState<UpdatePending | null>(null), [late, setLate] = useState(false), [offline, setOffline] = useState(false);
  const { confirmAction, confirmationDialog } = useConfirmAction();
  const lastAttempt = useRef(0), wasRunning = useRef(false);

  const load = useCallback(async () => {
    lastAttempt.current = Date.now();
    const res = await fetch("/api/workforce/update", { cache: "no-store" });
    if (!res.ok) throw Error((await res.json().catch(() => null))?.error || "Update-Stand nicht verfügbar.");
    const view = await res.json() as UpdateView;
    setState(view.state); setLoaded(true); setOffline(false); onStatus(updateStatus(view.state));
    setPending(current => { const p = view.pending ?? current; return p && !requestAnswered(view.state, p) ? p : null; });
    return view.state;
  }, [onStatus]);

  const running = state?.run?.state === "running", waiting = running || !!pending;
  const updating = running || pending?.action === "update";
  const blocked = useRef(false); blocked.current = waiting || busy;
  useEffect(() => {
    const first = () => void load().catch(e => { const text = e instanceof Error ? e.message : "Update-Stand nicht verfügbar."; setError(text); onStatus({ state: "info", badge: "Nicht verfügbar", detail: text }); });
    first();
    const onVisible = () => { if (shouldAutoSync({ now: Date.now(), lastAttempt: lastAttempt.current, visible: document.visibilityState === "visible", blocked: blocked.current })) first(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load, onStatus]);

  // Zeitlich begrenztes Nachfragen nur, solange ein Auftrag läuft: Der Live-Stream endet mit dem Neustart des Portals.
  useEffect(() => {
    if (!waiting) return;
    let polls = 0;
    const timer = window.setInterval(() => { if (++polls > MAX_POLLS) window.clearInterval(timer); else void load().catch(() => setOffline(true)); }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [waiting, load]);
  useEffect(() => {
    setLate(false); if (!pending) return;
    const timer = window.setTimeout(() => setLate(true), LATE_MS);
    return () => window.clearTimeout(timer);
  }, [pending]);
  // Nach dem Neustart gehört die offene Seite noch zur alten Version: einmal neu laden.
  useEffect(() => {
    if (running) wasRunning.current = true;
    else if (wasRunning.current && state?.run) { wasRunning.current = false; if (state.run.state === "success" || state.run.state === "incomplete") window.location.reload(); }
  }, [running, state]);

  async function send(body: object) {
    setBusy(true); setError(""); setSearch(null);
    try {
      const res = await fetch("/api/workforce/update", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), data = await res.json().catch(() => null);
      if (!res.ok || !data?.pending) throw Error(data?.error || "Auftrag nicht bestätigt. Bitte den Stand prüfen.");
      setPending(data.pending); if (data.pending.action === "check") setSearch(data.pending);
    } catch (e) { setError(e instanceof Error ? e.message : "Auftrag nicht bestätigt. Bitte den Stand prüfen."); void load().catch(() => {}); }
    finally { setBusy(false); }
  }

  if (!loaded) return error ? <p role="alert" className="error">{error}</p> : <p className="muted">Update-Stand wird geladen…</p>;
  const full = state?.mode === "full", result = state ? visibleResult(state, Date.now()) : null, available = state?.available ?? null, isNew = !!state && updateAvailable(state);
  const steps = running ? state!.run!.steps : updating ? null : result?.steps ?? null;
  const failed = result?.state === "rolled_back" || result?.state === "failed", badge = updateStatus(state), done = steps?.filter(s => s.state === "done").length ?? 0;
  function start() {
    if (!available) return;
    confirmAction({
      title: "Jetzt aktualisieren?", confirmLabel: "Update starten", onConfirm: () => void send({ action: "update", target: available.revision }),
      description: <><p>Das Portal ist beim Neustart für alle Benutzer kurz nicht erreichbar. Nicht gespeicherte Eingaben gehen verloren.</p>
        <div className="xf-confirm-subject">{stand(available)} ({short(available)})<small className="update-scope">{full ? "Aktualisiert Portal und Kern-Workflows" : "Aktualisiert nur das Portal, keine n8n-Workflows"}</small></div>
        <p>Vorher wird die Datenbank gesichert. Startet das neue Portal nicht, kommt automatisch die vorige Version zurück.</p></>,
    });
  }

  return <>
    {confirmationDialog}
    <section className="config-card">
      <ConfigCardHead icon={icons.download} title="Update" text={full || !state ? "Portal und Kern-Workflows auf den neuesten Stand bringen" : "Das Portal auf die freigegebene Version bringen"}
        aside={<span className={"config-badge " + (updating ? "link" : badge.state === "ok" ? "ok" : badge.state === "warn" || failed ? "warn" : isNew ? "link" : "")}>
          {updating ? steps ? "Schritt " + Math.min(done + 1, steps.length) + " von " + steps.length : "Wird gestartet" : failed ? "Update fehlgeschlagen" : badge.badge}</span>} />
      {!state && <div className="update-notice warn" role="status"><strong>Update-Dienst einmalig einrichten</strong>
        <span>Auf diesem Server fehlt noch der Dienst, der Updates ausführt. Führe den Befehl einmal im Terminal des Servers im Ordner der Installation aus, danach reicht hier ein Knopf.</span>
        <code>{SERVICE_COMMAND}install</code></div>}
      {updating && <div className="update-notice info" role="status"><strong>Das Update läuft</strong>
        <span>{offline ? "Das Portal startet gerade neu. Diese Seite verbindet sich von selbst wieder." : "Das Portal startet dabei kurz neu. Diese Seite verbindet sich von selbst wieder."}</span></div>}
      {pending && late && !running && !offline && <div className="update-notice warn" role="alert"><strong>Der Update-Dienst antwortet nicht</strong>
        <span>Nicht abgeholte Aufträge verfallen nach 10 Minuten. Prüfe den Dienst im Terminal des Servers.</span><code>{SERVICE_COMMAND}status</code></div>}
      {!updating && result && <div className={"update-notice " + (result.state === "success" ? "ok" : "warn")} role={result.state === "success" ? "status" : "alert"}>
        <strong>{RESULT_TITLE[result.state]}</strong><span>{result.message ?? "Alle Prüfungen sind bestanden. Die neue Version läuft."}</span></div>}
      {steps && <ol className="update-steps">{steps.map((s, i) => <li key={s.id} data-state={s.state}>
        <span className="update-step-mark" aria-hidden="true">{s.state === "done" ? "✓" : s.state === "failed" ? "!" : i + 1}</span>
        <span className="update-step-name">{STEP_LABELS[s.id]}</span><small>{s.state === "failed" && result?.state === "rolled_back" ? "Zurückgesetzt" : STEP_TEXT[s.state]}</small></li>)}</ol>}
      {state && !updating && <>
        <dl className="config-facts">
          <div><dt>Installierte Version</dt><dd>{state.installed ? <>{stand(state.installed)}<small>Kennung {short(state.installed)}</small></> : "Unbekannt"}</dd></div>
          {isNew && available && <div><dt>{full ? "Verfügbare Version" : "Freigegebene Version"}</dt><dd>{stand(available)}<small>Kennung {short(available)}</small></dd></div>}
          {state.pinned && <div><dt>Feste Version</dt><dd>{state.pinned}<small>Diese Installation ist auf eine Version festgelegt (IMAGE_TAG in der .env).</small></dd></div>}
          {isNew && !result && <>
            <div><dt>Wird aktualisiert</dt><dd>{full ? <>Portal und Kern-Workflows<small>Änderungen, die direkt an Kern-Workflows gemacht wurden, werden überschrieben.</small></> : <>Portal<small>Auf die für diese Installation freigegebene Version</small></>}</dd></div>
            <div><dt>Bleibt unverändert</dt><dd>{full ? <>KI-Mitarbeiter, Chats, Plugins und eigene Workflows<small>n8n selbst wird getrennt aktualisiert.</small></> : <>Alle n8n-Workflows und n8n selbst<small>Kern-Workflows werden hier getrennt gepflegt.</small></>}</dd></div></>}
        </dl>
        {state.checkError && <p className="config-warning">{state.checkError}</p>}
        {!pending && searchFoundNothing(state, search) && <div className="update-notice ok" role="status"><strong>{full ? "Das System ist auf dem neuesten Stand" : "Das Portal ist auf dem neuesten Stand"}</strong>
          <span>Es gibt kein neueres Update.</span></div>}
        <div className="config-card-foot">
          {state.checkedAt && <small className="muted update-checked">Zuletzt gesucht: {when(state.checkedAt)}</small>}
          <button type="button" className="secondary" disabled={busy || !!pending} onClick={() => void send({ action: "check" })}>{pending ? "Wird gesucht …" : "Nach Updates suchen"}</button>
          {canStartUpdate(state) && <button type="button" disabled={busy || !!pending} onClick={start}>{result ? "Erneut versuchen" : "Jetzt aktualisieren"}</button>}
        </div></>}
      {error && <p role="alert" className="error">{error}</p>}
    </section>
    {state && isNew && state.changes.length > 0 && <section className="config-card">
      <ConfigCardHead title="Das ist neu" text={(state.changes.length === 1 ? "1 Änderung" : state.changes.length + " Änderungen") + (state.installed?.created ? " seit dem " + day(state.installed.created) : "")} />
      <ul className="update-changes">{state.changes.map((c, i) => <li key={i}><strong>{c.title}</strong>{c.date && <small>{day(c.date)}</small>}</li>)}</ul>
    </section>}
    {state && <section className="config-card">
      <ConfigCardHead title="Protokoll" text="Die letzten Updates dieser Installation" />
      {state.history.length ? <div className="setup-table-wrap"><table className="setup-table update-log">
        <thead><tr><th scope="col">Zeitpunkt</th><th scope="col">Version</th><th scope="col">Ergebnis</th></tr></thead>
        <tbody>{state.history.map(h => <tr key={h.at + h.release.revision}>
          <th scope="row"><strong>{when(h.at)}</strong><small>{h.by}</small></th>
          <td data-label="Version"><span>{h.release.created ? day(h.release.created) : "Unbekannt"}<small>{short(h.release)}</small></span></td>
          <td data-label="Ergebnis"><span className={"config-badge " + (h.result === "success" ? "ok" : "warn")}>{RESULT_LABELS[h.result]}</span></td></tr>)}</tbody>
      </table></div> : <p className="config-note">Noch kein Update seit der Einrichtung des Update-Dienstes.</p>}
    </section>}
  </>;
}
