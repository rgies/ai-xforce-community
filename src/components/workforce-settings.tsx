"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ModelSettingsPanel } from "@/components/model-settings-panel";
import { ProviderKeysPanel } from "@/components/provider-keys-panel";
import { MailSettingsPanel } from "@/components/mail-settings-panel";
import { ConfigCardHead, ConfigStatusBar, icons, type SectionStatus } from "@/components/system-config-ui";
import { providerKeyInfo, type ProviderKeyStatus } from "@/lib/provider-keys";

type Settings = {
  configured: boolean; n8nMainUrl: string; directoryUrl: string; hasToken: boolean; updatedAt: string | null;
};

type Connection = { state: "idle" | "checking" | "connected" | "unconfirmed"; n8nVersion?: string };
type ConnectionResult = { message: string; agentCount: number; expertCount: number; n8nVersion?: string | null };

async function getJson(url: string) {
  const response = await fetch(url, { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Anfrage fehlgeschlagen.");
  return data;
}

export function WorkforceSettings() {
  const [n8nMainUrl, setN8nMainUrl] = useState("");
  const [directoryUrl, setDirectoryUrl] = useState("");
  const [headerToken, setHeaderToken] = useState("");
  const [hasToken, setHasToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [connectionRevision,setConnectionRevision] = useState("");
  const [connection, setConnection] = useState<Connection>({ state: "idle" });
  const [editing, setEditing] = useState(false);
  const [providers, setProviders] = useState<ProviderKeyStatus[] | null>(null);
  const [modelStatus, setModelStatus] = useState<SectionStatus>({ state: "pending", detail: "Wird geladen…" });
  const [mailStatus, setMailStatus] = useState<SectionStatus>({ state: "pending", detail: "Wird geladen…" });
  const checkSequence = useRef(0);
  const lastCheck = useRef(0);

  const checkConnection = useCallback(async () => {
    const sequence = ++checkSequence.current;
    lastCheck.current = Date.now();
    setConnection({ state: "checking" });
    try {
      const result = await getJson("/api/workforce/test") as ConnectionResult;
      if (sequence === checkSequence.current) {
        setConnection({ state: "connected", n8nVersion: result.n8nVersion || undefined });
      }
      return result;
    } catch (e) {
      if (sequence === checkSequence.current) setConnection({ state: "unconfirmed" });
      throw e;
    }
  }, []);

  const loadSettings = useCallback(async () => {
    const data = await getJson("/api/workforce/config") as Settings;
    setN8nMainUrl(data.n8nMainUrl || "");
    setDirectoryUrl(data.directoryUrl || "");
    setHasToken(Boolean(data.hasToken));
    setConnectionRevision(data.updatedAt || "");
    setLoaded(true);
  }, []);
  useEffect(() => {
    void loadSettings().catch(e => setError(e instanceof Error ? e.message : "Konfiguration nicht erreichbar."));
  }, [loadSettings]);

  useEffect(() => {
    if (!loaded || !hasToken) return;
    if (Date.now() - lastCheck.current >= 30000) void checkConnection().catch(() => {});
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastCheck.current >= 30000) {
        void checkConnection().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      ++checkSequence.current;
      lastCheck.current = 0;
    };
  }, [loaded, hasToken, checkConnection]);

  async function operation(run: () => Promise<string>) {
    setBusy(true); setError(""); setMessage("");
    try { setMessage(await run()); }
    catch (e) {
      setConnection({ state: "unconfirmed" });
      setError(e instanceof Error ? e.message : "Anfrage fehlgeschlagen.");
    }
    finally { setBusy(false); }
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await operation(async () => {
      ++checkSequence.current;
      lastCheck.current = Date.now();
      setConnection({ state: "checking" });
      const response = await fetch("/api/workforce/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ n8nMainUrl: n8nMainUrl.trim(), directoryUrl, headerToken }),
      });
      const data = await response.json();
      if (!response.ok) {
        setConnection({ state: "unconfirmed" });
        throw new Error(data.error || "Speichern fehlgeschlagen.");
      }
      setN8nMainUrl(data.n8nMainUrl || "");
      setDirectoryUrl(data.directoryUrl || "");
      setHeaderToken(""); setHasToken(Boolean(data.hasToken)); setEditing(false);
      setConnectionRevision(data.updatedAt || "");
      try {
        await checkConnection();
        return "Fassade gespeichert. Verbindung bestätigt.";
      } catch {
        return "Fassade gespeichert. Verbindung konnte nicht bestätigt werden.";
      }
    });
  }

  async function test() {
    await operation(async () => {
      const result = await checkConnection();
      return String(result.message) + " " + result.agentCount + " Agenten, " +
        result.expertCount + " Experten gefunden.";
    });
  }

  const connectionStatus: SectionStatus = !hasToken ? { state: "warn", detail: "Nicht eingerichtet" }
    : connection.state === "connected" ? { state: "ok", detail: connection.n8nVersion ? "n8n " + versionLabel(connection.n8nVersion) : "Verbunden" }
    : connection.state === "unconfirmed" ? { state: "warn", detail: "Verbindung nicht bestätigt" }
    : { state: "pending", detail: "Wird geprüft…" };
  const afterConnection: SectionStatus = { state: "pending", detail: "Erst Verbindung einrichten" };
  const showForm = editing || (loaded && !hasToken);

  if (!loaded && !error) return <p className="muted">Lade Verbindungseinstellungen…</p>;
  return <>
    <div className="config-head">
      <div className="config-title">{icons.gear}<div>
        <div className="eyebrow">EINSTELLUNGEN · N8N SETUP</div>
        <h1>Systemkonfiguration</h1>
        <p className="muted">Verbindung, KI-Anbieter, Modelle und E-Mail verwalten.</p>
      </div></div>
      <div className="config-tools">
        <span className="config-chip">{icons.info}Fachdaten liegen in n8n – auch ohne Portal pflegbar</span>
        {n8nMainUrl && !editing && <a className="config-link-button" href={n8nMainUrl} target="_blank" rel="noopener noreferrer">n8n öffnen{icons.external}</a>}
      </div>
    </div>
    <ConfigStatusBar items={[
      { id: "verbindung", label: "Verbindung", status: connectionStatus },
      { id: "email", label: "E-Mail", status: mailStatus },
      { id: "ki-anbieter", label: "KI-Anbieter", status: hasToken ? providerSectionStatus(providers) : afterConnection },
      { id: "ki-modelle", label: "KI-Modelle", status: hasToken ? modelStatus : afterConnection },
    ]} />
    <div className="config-grid">
      <section id="verbindung" className="config-card">
        <ConfigCardHead icon={icons.network} title="Workforce-Verbindung" text="Verzeichnis-Webhook (n8n REST-Fassade) und Token verwalten."
          aside={<div className="workforce-connection-status" role="status" title="Status der gespeicherten Verbindung">
            {connection.state === "checking" && <span className="config-badge">Wird geprüft…</span>}
            {connection.state === "connected" && <>
              <span className="config-badge ok">✓ Verbunden</span>
              {connection.n8nVersion && <a className="config-badge" target="_blank" rel="noopener noreferrer"
                href={"https://github.com/n8n-io/n8n/releases/tag/" + encodeURIComponent("n8n@" + connection.n8nVersion.replace(/^v/, ""))}
                title="n8n Release Notes öffnen">n8n {versionLabel(connection.n8nVersion)}</a>}
            </>}
            {connection.state === "unconfirmed" && <span className="config-badge warn">Nicht bestätigt</span>}
            {connection.state === "idle" && !hasToken && <span className="config-badge warn">Nicht verbunden</span>}
          </div>} />
        {showForm ? <form className="stack" onSubmit={saveSettings}>
          <p className="muted">Das Portal liest das fachliche Agenten- und Expertenverzeichnis über einen n8n-Webhook. Es verwendet keinen n8n-API-Schlüssel und keine n8n-Workflowverwaltung.</p>
          <label>Verzeichnis-Webhook (Produktions-URL)
            <input required value={directoryUrl} placeholder="http://n8n:5678/webhook/ai-xforce/directory"
              onChange={e => setDirectoryUrl(e.target.value)} />
          </label>
          <label>Externe n8n-URL
            <input type="url" value={n8nMainUrl} placeholder="https://n8n.example.com"
              onChange={e => setN8nMainUrl(e.target.value)} />
          </label>
          <p className="muted">Optional: im Browser erreichbare n8n-Adresse für direkte Workflow- und Execution-Links im Admin-Bereich. Die interne Webhook-Verbindung bleibt unverändert.</p>
          <label>Webhook-Token (Header X-Internal-Token) {hasToken ? "(gespeichert; leer lassen zum Beibehalten)" : ""}
            <input type="password" autoComplete="new-password" value={headerToken}
              required={!hasToken} onChange={e => setHeaderToken(e.target.value)} />
          </label>
          <details className="workforce-key-help">
            <summary>Wo finde ich den Webhook-Token?</summary>
            <p>Der Webhook-Token ist ein geheimer Wert, den Portal und n8n gemeinsam kennen (Header <code>X-Internal-Token</code>). Er ist <strong>nicht</strong> der n8n-API-Schlüssel. n8n zeigt gespeicherte Werte nicht wieder an; am einfachsten setzt du deshalb einen neuen Token:</p>
            <ol>
              <li>Neuen Token erzeugen, z. B. im Terminal mit <code>openssl rand -hex 32</code>.</li>
              <li>In n8n unter <em>Overview → Credentials</em> das Header-Auth-Credential der Portal-Fassade öffnen (bei Neuinstallationen „AI-XForce Portal Header Auth“). <em>Name</em> bleibt <code>X-Internal-Token</code>; bei <em>Value</em> den neuen Token eintragen und <em>Save</em>.</li>
              <li>Denselben Token hier eintragen, <em>Verbindung speichern</em> und danach <em>Verbindung testen</em>.</li>
            </ol>
            <p>Schickt außer dem Portal noch etwas anderes diesen Token an n8n, braucht es den neuen Wert ebenfalls. Token niemals in GitHub, Screenshots oder Chats teilen.</p>
          </details>
          <div className="actions">
            <button disabled={busy} type="submit">Verbindung speichern</button>
            {hasToken && <button disabled={busy} type="button" className="secondary"
              onClick={() => { setEditing(false); setHeaderToken(""); void loadSettings().catch(() => {}); }}>Abbrechen</button>}
          </div>
        </form> : <>
          <dl className="config-facts">
            <div><dt>Verzeichnis-Webhook</dt><dd>{directoryUrl}</dd></div>
            <div><dt>Externe n8n-URL</dt><dd>{n8nMainUrl || <span className="muted">Nicht gesetzt</span>}</dd></div>
            <div><dt>Webhook-Token</dt><dd className="config-secret">{icons.lock}Gespeichert</dd></div>
          </dl>
          <div className="config-card-foot">
            <button disabled={busy} type="button" className="secondary" onClick={() => void test()}>{icons.play} Verbindung testen</button>
            <button disabled={busy} type="button" onClick={() => { setEditing(true); setMessage(""); setError(""); }}>Bearbeiten</button>
          </div>
        </>}
        {error && <p role="alert" className="error">{error}</p>}
        {message && <p role="status" className="success">{message}</p>}
        {!showForm && hasToken && connection.state !== "connected" && <p className="config-note">Nach erfolgreichem Test werden die Agenten und Experten automatisch unter „Team“ angezeigt. Eine manuelle Workflow-Auswahl ist nicht nötig.</p>}
      </section>
      {loaded && <MailSettingsPanel key={"mail-" + connectionRevision} connected={hasToken} onStatus={setMailStatus}/>}
      {loaded && hasToken && <ProviderKeysPanel key={"keys-" + connectionRevision} onProviders={setProviders}/>}
      {loaded && hasToken && <ModelSettingsPanel key={connectionRevision} keyStatus={providers} onStatus={setModelStatus}/>}
    </div>
  </>;
}

function versionLabel(version: string) {
  return version.startsWith("v") ? version : "v" + version;
}

/** Bereitschaft der KI-Anbieter: Pflichtschlüssel müssen erfolgreich geprüft sein. */
function providerSectionStatus(list: ProviderKeyStatus[] | null): SectionStatus {
  if (!list) return { state: "pending", detail: "Wird geladen…" };
  const open = list.filter(p => providerKeyInfo[p.provider].required && p.status !== "ok");
  if (!open.length) return { state: "ok", detail: list.filter(p => p.status === "ok").length + " von " + list.length + " geprüft" };
  const first = open[0];
  return { state: "warn", detail: providerKeyInfo[first.provider].label + (first.status === "failed" ? ": Test fehlgeschlagen" : "-Schlüssel ungeprüft") };
}
