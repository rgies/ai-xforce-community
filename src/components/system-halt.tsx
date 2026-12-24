"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { MAX_HALT_REASON, type SystemHaltPreview, type SystemHaltStatus } from "@/lib/system-halt";
import "./system-halt.css";

/** Notaus (Entscheidung 2026-12-17): Zustand liegt in n8n (System Halt API); das Portal zeigt ihn und schaltet nur. */
type HaltContext = {
  status: SystemHaltStatus | null; available: boolean; canControl: boolean; busy: "halt" | "resume" | null;
  openHalt: () => void; openResume: () => void;
  notice: Notice | null; clearNotice: () => void;
};
type Notice = { kind: "error" | "warning" | "success"; text: string };
const Ctx = createContext<HaltContext | null>(null);
export const useSystemHalt = () => useContext(Ctx);

const REFRESH_MIN_MS = 30_000;
const formatTime = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
};

async function postHalt(body: object) {
  const response = await fetch("/api/workforce/system-halt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Schaltung nicht bestätigt.");
  return data;
}

export function PowerIcon({ size = 14 }: { size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M12 3v9" /><path d="M18.4 6.6a9 9 0 1 1-12.8 0" /></svg>;
}

export function SystemHaltProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SystemHaltStatus | null>(null);
  const [available, setAvailable] = useState(false);
  const [canControl, setCanControl] = useState(false);
  const [busy, setBusy] = useState<"halt" | "resume" | null>(null);
  const [dialog, setDialog] = useState<"halt" | "resume" | null>(null);
  const [preview, setPreview] = useState<SystemHaltPreview | null | "error">(null);
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const lastLoad = useRef(0);

  const load = useCallback(async (fresh = false) => {
    lastLoad.current = Date.now();
    try {
      const response = await fetch("/api/workforce/system-halt" + (fresh ? "?fresh=1" : ""), { cache: "no-store" });
      if (!response.ok) return;
      const data = await response.json();
      setStatus(data.status ?? null); setAvailable(data.available === true); setCanControl(data.canControl === true);
    } catch { /* Zustand bleibt unbekannt; n8n prüft selbst. */ }
  }, []);

  useEffect(() => {
    void load();
    const onVisible = () => { if (document.visibilityState === "visible" && Date.now() - lastLoad.current >= REFRESH_MIN_MS) void load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  const openHalt = useCallback(() => {
    if (busy) return;
    setReason(""); setPreview(null); setDialog("halt");
    postHalt({ action: "preview" }).then(d => setPreview(d.preview ?? "error")).catch(() => setPreview("error"));
  }, [busy]);
  const openResume = useCallback(() => { if (!busy) setDialog("resume"); }, [busy]);

  async function run(action: "halt" | "resume") {
    setDialog(null); setBusy(action); setNotice(null);
    try {
      const data = await postHalt(action === "halt" ? { action, reason } : { action });
      const next = data.status as SystemHaltStatus; setStatus(next); setAvailable(true);
      const r = next.result ?? {};
      const failed = action === "halt" ? [...(r.failedPause ?? []), ...(r.failedStop ? [r.failedStop + " Ausführung(en) ließen sich nicht stoppen"] : [])] : (r.failedRestore ?? []);
      if (failed.length) setNotice({ kind: "warning", text: (action === "halt" ? "Sperre steht, aber nicht alles ließ sich anhalten: " : "System läuft, aber nicht alles ließ sich wieder veröffentlichen: ") + failed.slice(0, 6).join(", ") + (failed.length > 6 ? " …" : "") + ". Bitte in n8n prüfen." });
      else if (action === "resume") setNotice({ kind: "success", text: "System läuft wieder. " + (r.restored ?? 0) + " Workflows wurden wieder veröffentlicht." });
    } catch (e) {
      setNotice({ kind: "error", text: e instanceof Error ? e.message : "Schaltung nicht bestätigt." });
      void load(true);
    } finally { setBusy(null); }
  }

  const paused = status?.result?.paused;
  return <Ctx.Provider value={{ status, available, canControl, busy, openHalt, openResume, notice, clearNotice: () => setNotice(null) }}>
    {children}
    {dialog === "halt" && <ConfirmDialog title="Gesamtes System anhalten?" danger icon={<PowerIcon size={16} />} confirmLabel="Jetzt alles stoppen" onCancel={() => setDialog(null)} onConfirm={() => void run("halt")}>
      <div className="halt-dialog">
        <p>Wirkt sofort für alle KI-Mitarbeiter und Prozesse:</p>
        <ul>
          <li>Laufende Ausführungen werden abgebrochen{preview && preview !== "error" && preview.running !== null ? " (aktuell " + preview.running + ")" : ""}.</li>
          <li>Keine neuen Agentenläufe: Chat, KI-Aufträge und Werkzeuge sind gesperrt.</li>
          <li>{preview === null ? "Selbststartende Workflows werden ermittelt …" : preview === "error" ? "Alle selbststartenden Workflows (Zeitpläne, Postfächer, App-Auslöser) werden angehalten." : preview.workflows.length + " selbststartende Workflows (Zeitpläne, Postfächer, App-Auslöser) werden angehalten."}</li>
          <li>Kein E-Mail-Versand der KI-Mitarbeiter.</li>
        </ul>
        {preview && preview !== "error" && preview.workflows.length > 0 && <details className="halt-list"><summary>Betroffene Workflows anzeigen</summary><ul>{preview.workflows.map(w => <li key={w}>{w}</li>)}</ul></details>}
        <label className="halt-reason">Grund (optional, für Protokoll und Banner)
          <input type="text" value={reason} maxLength={MAX_HALT_REASON} onChange={e => setReason(e.target.value)} placeholder="z. B. Agent verschickt fehlerhafte Mails" />
        </label>
        <p className="muted">Bereits versendete Nachrichten lassen sich nicht zurückholen. Wiederanlauf jederzeit über „System starten“.</p>
      </div>
    </ConfirmDialog>}
    {dialog === "resume" && <ConfirmDialog title="System wieder starten?" icon={<span aria-hidden="true">▶</span>} confirmLabel="System starten" onCancel={() => setDialog(null)} onConfirm={() => void run("resume")}>
      <div className="halt-dialog">
        <p>Es wird genau der Stand vor dem Notaus wiederhergestellt:</p>
        <ul className="halt-facts">
          <li><span>Selbststartende Workflows</span><strong>{typeof paused === "number" ? paused + " wieder aktiv" : "wieder aktiv"}</strong></li>
          <li><span>Chat, KI-Aufträge und Werkzeuge</span><strong>wieder offen</strong></li>
          <li><span>E-Mail-Versand</span><strong>wieder erlaubt</strong></li>
        </ul>
        <p className="muted">Abgebrochene Läufe starten nicht neu. Workflows, die während des Stopps in n8n wieder veröffentlicht wurden, bleiben unverändert.</p>
      </div>
    </ConfirmDialog>}
  </Ctx.Provider>;
}

/** Roter Banner unter der Kopfzeile auf jeder Portalseite, solange das System angehalten ist; dazu Hinweise nach dem Schalten. */
export function SystemHaltBanner() {
  const halt = useSystemHalt();
  if (!halt) return null;
  const { status, canControl, busy, openResume, notice, clearNotice } = halt;
  return <>
    {status?.halted && <div className="halt-banner" role="status">
      <span className="halt-banner-title"><span className="halt-dot" aria-hidden="true" />AI-XForce angehalten</span>
      <span>Seit {formatTime(status.changedAt)}{status.changedBy ? " · durch " + status.changedBy : ""}{status.reason ? " · Grund: „" + status.reason + "“" : ""}</span>
      <span className="halt-banner-fill" />
      {canControl ? <button type="button" className="halt-go small" onClick={openResume} disabled={!!busy}>{busy === "resume" ? "Wird gestartet …" : "System starten"}</button>
        : <span className="halt-banner-strong">KI-Mitarbeiter und Prozesse sind gestoppt.</span>}
    </div>}
    {notice && <div className={"halt-notice " + notice.kind} role={notice.kind === "error" ? "alert" : "status"}>
      <span>{notice.text}</span><button type="button" className="halt-notice-close" onClick={() => clearNotice()} aria-label="Hinweis schließen">×</button>
    </div>}
  </>;
}

/** Plakativer Schalter für die Kopfzeile des System Setup (links neben „n8n öffnen“). */
export function SystemHaltButton() {
  const halt = useSystemHalt();
  if (!halt || !halt.canControl) return null;
  const { status, available, busy, openHalt, openResume } = halt;
  if (status?.halted) return <div className="halt-head">
    <span className="halt-pill"><span className="halt-dot" aria-hidden="true" />Angehalten</span>
    <button type="button" className="halt-go" onClick={openResume} disabled={!!busy}><span aria-hidden="true">▶</span>{busy === "resume" ? "Wird gestartet …" : "System starten"}</button>
  </div>;
  if (busy === "halt") return <button type="button" className="halt-button busy" disabled><span className="halt-spinner" aria-hidden="true" />Wird gestoppt …</button>;
  return <button type="button" className="halt-button" onClick={openHalt} disabled={!available}
    title={available ? "Gesamtes System sofort anhalten" : "n8n nicht erreichbar oder Notaus nicht eingerichtet: in n8n den Workflow „System Halt API“ manuell ausführen."}>
    <span className="halt-mushroom" aria-hidden="true"><span><PowerIcon /></span></span><span className="halt-label">NOT-AUS</span>
  </button>;
}
