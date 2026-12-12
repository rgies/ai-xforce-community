"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ModelSettingsPanel } from "@/components/model-settings-panel";
import { ProviderKeysPanel } from "@/components/provider-keys-panel";
import { MailSettingsPanel } from "@/components/mail-settings-panel";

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
      setHeaderToken(""); setHasToken(Boolean(data.hasToken));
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

  if (!loaded && !error) return <p className="muted">Lade Verbindungseinstellungen…</p>;
  return <>
    <div className="panel stack">
      <div className="workforce-connection-heading">
        <h2>AI-Workforce-REST-Fassade</h2>
        <div className="workforce-connection-status" role="status" title="Status der gespeicherten Verbindung">
          {connection.state === "checking" && <span className="muted">Verbindung wird geprüft…</span>}
          {connection.state === "connected" && <>
            <span className="workforce-connected">✓ Verbunden</span>
            {connection.n8nVersion && <a className="workforce-version" target="_blank" rel="noopener noreferrer"
              href={"https://github.com/n8n-io/n8n/releases/tag/" + encodeURIComponent("n8n@" + connection.n8nVersion.replace(/^v/, ""))}
              title="n8n Release Notes öffnen">n8n {connection.n8nVersion.startsWith("v") ? connection.n8nVersion : "v" + connection.n8nVersion}</a>}
          </>}
          {connection.state === "unconfirmed" && <span className="muted">Verbindung nicht bestätigt</span>}
          {connection.state === "idle" && !hasToken && <span className="muted">Nicht verbunden</span>}
        </div>
      </div>
      <p className="muted">Das Portal liest das fachliche Agenten- und Expertenverzeichnis über einen n8n-Webhook. Es verwendet keinen n8n-API-Schlüssel und keine n8n-Workflowverwaltung.</p>
      <form className="stack" onSubmit={saveSettings}>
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
          <p>Der Schlüssel gehört zur <strong>Header-Auth-Anmeldung des n8n-Webhooks</strong>, nicht zur technischen n8n-REST-API. Öffne in n8n den Workflow der Portal-Fassade und dort im Webhook-Trigger die hinterlegten Header-Auth-Zugangsdaten. Der Header heißt <code>X-Internal-Token</code>; Portal und n8n benötigen denselben geheimen Wert.</p>
          <p>Token niemals in GitHub, Screenshots oder Chats teilen.</p>
        </details>
        <div className="actions">
          <button disabled={busy} type="submit">Verbindung speichern</button>
          <button disabled={busy || !hasToken} type="button" className="secondary"
            onClick={() => void test()}>Verbindung testen</button>
        </div>
      </form>
      {hasToken && <p className="muted">Nach erfolgreichem Test werden die Agenten und Experten automatisch unter „Team“ angezeigt. Eine manuelle Workflow-Auswahl ist nicht nötig.</p>}
    </div>
    {error && <p role="alert" className="error">{error}</p>}
    {message && <p role="status" className="success">{message}</p>}
    {loaded && hasToken && <ProviderKeysPanel key={"keys-" + connectionRevision}/>}
    {loaded && hasToken && <ModelSettingsPanel key={connectionRevision}/>}
    {loaded && <MailSettingsPanel key={"mail-" + connectionRevision} connected={hasToken}/>}
  </>;
}
