"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ModelSettingsPanel } from "@/components/model-settings-panel";
import { SystemModelsPanel } from "@/components/system-models-panel";
import { ProviderKeysPanel } from "@/components/provider-keys-panel";
import { MailSettingsPanel, type EmailModeState, type MailSub } from "@/components/mail-settings-panel";
import { EmailModeHero } from "@/components/email-mode";
import { ProcessesPanel } from "@/components/processes-panel";
import { ImprovementPanel } from "@/components/improvement-panel";
import { UpdatePanel } from "@/components/update-panel";
import { SystemHaltButton } from "@/components/system-halt";
import { ConfigCardHead, SetupInfo, SetupTabs, StatusBadge, icons, type SectionStatus } from "@/components/system-config-ui";
import { keyProviderForModel, providerKeyInfo, type ProviderId, type ProviderKeyStatus } from "@/lib/provider-keys";
import { providerForModel } from "@/lib/model-settings";

type Settings = {
  configured: boolean; n8nMainUrl: string; directoryUrl: string; hasToken: boolean; updatedAt: string | null;
};

type Connection = { state: "idle" | "checking" | "connected" | "unconfirmed"; n8nVersion?: string };
type ConnectionResult = { message: string; agentCount: number; expertCount: number; n8nVersion?: string | null };
type TabId = "uebersicht" | "verbindung" | "email" | "ki-anbieter" | "ki-modelle" | "prozesse" | "selbstverbesserung" | "update";

/** Reiter des System Setup (Entscheidung 2026-12-17: n8n Setup und n8n Prozesse zusammengeführt). Der Hash hält den Reiter fest. */
const TABS: { id: TabId; label: string; icon: ReactNode; text: string }[] = [
  { id: "uebersicht", label: "Übersicht", icon: icons.grid, text: "" },
  { id: "verbindung", label: "Verbindung", icon: icons.network, text: "Webhook, Zugang und n8n-Version" },
  { id: "email", label: "E-Mail", icon: icons.mail, text: "Systemkonto, KI-Mitarbeiter und Whitelist" },
  { id: "ki-anbieter", label: "KI-Anbieter", icon: icons.chip, text: "API-Schlüssel und Anbieterzugänge" },
  { id: "ki-modelle", label: "KI-Modelle", icon: icons.layers, text: "Agenten- und Systemmodelle" },
  { id: "prozesse", label: "Prozesse", icon: icons.clock, text: "Zeitgesteuerte System-Workflows" },
  { id: "selbstverbesserung", label: "Selbstverbesserung", icon: icons.improve, text: "Agenten-Coach, Takt und Obergrenze" },
  { id: "update", label: "Update", icon: icons.download, text: "Version, Aktualisierung und Protokoll" },
];
const TITLES: Record<TabId, string> = { uebersicht: "Übersicht", verbindung: "Workforce-Verbindung", email: "E-Mail", "ki-anbieter": "KI-Anbieter", "ki-modelle": "KI-Modelle", prozesse: "Prozesse", selbstverbesserung: "Selbstverbesserung", update: "Update" };
const MAIL_HASH: Record<MailSub, string> = { systemkonto: "email", mitarbeiter: "email-mitarbeiter", whitelist: "email-whitelist" };

function parseHash(hash: string): { tab: TabId; mail?: MailSub } | null {
  const h = hash.replace(/^#/, "");
  const mail = (Object.entries(MAIL_HASH) as [MailSub, string][]).find(([, v]) => v === h)?.[0];
  if (mail) return { tab: "email", mail };
  return TABS.some(t => t.id === h) ? { tab: h as TabId } : null;
}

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
  const [emailMode, setEmailMode] = useState<{ state: EmailModeState | null; error: string }>({ state: null, error: "" });
  const onEmailMode = useCallback((state: EmailModeState | null, error: string) => setEmailMode({ state, error }), []);
  const [mailStatus, setMailStatus] = useState<SectionStatus>({ state: "pending", detail: "Wird geladen…" });
  const [allowedModels, setAllowedModels] = useState<string[]>([]);
  const [processStatus, setProcessStatus] = useState<SectionStatus>({ state: "pending", detail: "Wird geladen…" });
  const [improveStatus, setImproveStatus] = useState<SectionStatus>({ state: "pending", detail: "Wird geladen…" });
  const [updateState, setUpdateState] = useState<SectionStatus>({ state: "pending", detail: "Wird geladen…" });
  const [tab, setTab] = useState<TabId | null>(null);
  const [mailSub, setMailSub] = useState<MailSub>("systemkonto");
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
    return data;
  }, []);
  useEffect(() => {
    void loadSettings().then(data => {
      // Ohne Hash: eingerichtete Installationen starten in der Übersicht, neue direkt in der Verbindung.
      const fromHash = parseHash(window.location.hash);
      if (fromHash) { setTab(fromHash.tab); if (fromHash.mail) setMailSub(fromHash.mail); }
      else setTab(data.hasToken ? "uebersicht" : "verbindung");
    }).catch(e => { setTab("verbindung"); setError(e instanceof Error ? e.message : "Konfiguration nicht erreichbar."); });
  }, [loadSettings]);

  // Links wie „#ki-anbieter“ oder Zurück im Browser wechseln den Reiter.
  useEffect(() => {
    const onHash = () => { const next = parseHash(window.location.hash); if (next) { setTab(next.tab); if (next.mail) setMailSub(next.mail); } };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const select = useCallback((id: TabId, mail?: MailSub) => {
    setTab(id);
    if (mail) setMailSub(mail);
    const hash = "#" + (id === "email" ? MAIL_HASH[mail ?? mailSub] : id);
    if (window.location.hash !== hash) window.history.replaceState(null, "", hash);
  }, [mailSub]);
  const selectMail = useCallback((sub: MailSub) => select("email", sub), [select]);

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

  const connectionStatus: SectionStatus = !hasToken ? { state: "warn", badge: "Nicht eingerichtet", detail: "Webhook und Token fehlen" }
    : connection.state === "connected" ? { state: "ok", badge: "✓ Verbunden", detail: connection.n8nVersion ? "n8n " + versionLabel(connection.n8nVersion) : "n8n-Version unbekannt" }
    : connection.state === "unconfirmed" ? { state: "warn", badge: "Nicht bestätigt", detail: "Verbindung testen" }
    : { state: "pending", detail: "Wird geprüft…" };
  const afterConnection: SectionStatus = { state: "pending", detail: "Erst Verbindung einrichten" };
  const statuses: Record<Exclude<TabId, "uebersicht">, SectionStatus> = {
    verbindung: connectionStatus,
    email: mailStatus,
    "ki-anbieter": hasToken ? providerSectionStatus(providers) : afterConnection,
    "ki-modelle": hasToken ? modelStatus : afterConnection,
    prozesse: hasToken ? processStatus : afterConnection,
    selbstverbesserung: hasToken ? improveStatus : afterConnection,
    update: updateState,
  };
  const showForm = editing || (loaded && !hasToken);
  const active = tab ?? "uebersicht";

  if (!loaded && !error) return <p className="muted">System Setup wird geladen…</p>;
  const needsConnection = <section className="config-card setup-empty">
    <p>Dieser Bereich ist erst nach einer bestätigten Workforce-Verbindung verfügbar.</p>
    <div className="config-card-foot"><button type="button" onClick={() => select("verbindung")}>Zur Verbindung</button></div>
  </section>;
  const panel = (id: TabId, content: ReactNode) => <div id={"setup-panel-" + id} role="tabpanel" aria-labelledby={"setup-tab-" + id} hidden={active !== id} className="setup-panel">{content}</div>;

  return <>
    <div className="setup-head">
      <div className="setup-title"><span className="setup-title-icon">{icons.gear}</span><div>
        <h1>System Setup</h1>
        <p className="muted">Konfiguration und Betrieb der AI-Workforce</p>
      </div></div>
      <div className="setup-head-actions">
        <SystemHaltButton />
        {n8nMainUrl && <a className="config-link-button" href={n8nMainUrl} target="_blank" rel="noopener noreferrer">n8n öffnen{icons.external}</a>}
      </div>
    </div>
    <SetupTabs tabs={TABS} active={active} onSelect={id => select(id as TabId)} />

    {panel("uebersicht", <SetupOverview statuses={statuses} providers={hasToken ? providers : null} onSelect={select} emailMode={hasToken ? emailMode : null} />)}

    {panel("verbindung", <section className="config-card">
      <ConfigCardHead title="Workforce-Verbindung" text="Verzeichnis-Webhook und Zugang zur AI-Workforce"
        aside={<div className="workforce-connection-status" role="status" title="Status der gespeicherten Verbindung">
          {connection.state === "checking" && <span className="config-badge">Wird geprüft…</span>}
          {connection.state === "connected" && <span className="config-badge ok">✓ Verbunden</span>}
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
        <div className="config-card-foot">
          {hasToken && <button disabled={busy} type="button" className="secondary"
            onClick={() => { setEditing(false); setHeaderToken(""); void loadSettings().catch(() => {}); }}>Abbrechen</button>}
          <button disabled={busy} type="submit">Verbindung speichern</button>
        </div>
      </form> : <>
        <dl className="config-facts">
          <div><dt>n8n-Version</dt><dd>{connection.n8nVersion ? <a className="setup-version" target="_blank" rel="noopener noreferrer"
            href={"https://github.com/n8n-io/n8n/releases/tag/" + encodeURIComponent("n8n@" + connection.n8nVersion.replace(/^v/, ""))}
            title="n8n Release Notes öffnen">{versionLabel(connection.n8nVersion)}{icons.external}</a>
            : <span className="muted">{connection.state === "checking" ? "Wird geprüft…" : "Unbekannt"}</span>}</dd></div>
          <div><dt>Verzeichnis-Webhook</dt><dd><code>{directoryUrl}</code></dd></div>
          <div><dt>Externe n8n-URL</dt><dd>{n8nMainUrl || <span className="muted">Nicht gesetzt</span>}</dd></div>
          <div><dt>Webhook-Token</dt><dd className="config-secret">{icons.lock}Gespeichert</dd></div>
        </dl>
        <div className="config-card-foot">
          <button disabled={busy} type="button" className="secondary" onClick={() => void test()}>{busy ? "Wird getestet…" : "Verbindung testen"}</button>
          <button disabled={busy} type="button" onClick={() => { setEditing(true); setMessage(""); setError(""); }}>Bearbeiten</button>
        </div>
      </>}
      {error && <p role="alert" className="error">{error}</p>}
      {message && <p role="status" className="success">{message}</p>}
      {!showForm && hasToken && connection.state === "unconfirmed" && <p className="config-note">Nach erfolgreichem Test werden die Agenten und Experten automatisch unter „Team“ angezeigt. Eine manuelle Workflow-Auswahl ist nicht nötig.</p>}
    </section>)}
    {active === "verbindung" && <SetupInfo>Die Verbindung nutzt die fachliche n8n-REST-Fassade. Der Webhook-Token bleibt geschützt.</SetupInfo>}

    {panel("email", loaded && <MailSettingsPanel key={"mail-" + connectionRevision} connected={hasToken} onStatus={setMailStatus} onMode={onEmailMode} sub={mailSub} onSub={selectMail}/>)}
    {panel("ki-anbieter", loaded && hasToken ? <ProviderKeysPanel key={"keys-" + connectionRevision} onProviders={setProviders} modelsByProvider={modelsByProvider(allowedModels)}/> : needsConnection)}
    {panel("ki-modelle", loaded && hasToken ? <><ModelSettingsPanel key={connectionRevision} keyStatus={providers} onStatus={setModelStatus} onShowProviders={() => select("ki-anbieter")} onCatalog={setAllowedModels}/><SystemModelsPanel key={"system-" + connectionRevision} keyStatus={providers} catalog={allowedModels}/></> : needsConnection)}
    {panel("prozesse", loaded && hasToken ? <ProcessesPanel key={"processes-" + connectionRevision} onStatus={setProcessStatus}/> : needsConnection)}
    {panel("selbstverbesserung", loaded && hasToken ? <ImprovementPanel key={"improvement-" + connectionRevision} active={active === "selbstverbesserung"} onStatus={setImproveStatus}/> : needsConnection)}
    {panel("update", <UpdatePanel onStatus={setUpdateState}/>)}

    <p className="setup-footnote">{icons.info}Operative Einstellungen bleiben auch ohne Portal in n8n pflegbar.</p>
  </>;
}

/** Übersicht: ein Hinweis oben, darunter je Bereich Status und Sprung in den Reiter. Rechnet nur mit den Live-Antworten der Reiter. */
function SetupOverview({ statuses, providers, onSelect, emailMode }: { statuses: Record<Exclude<TabId, "uebersicht">, SectionStatus>; providers: ProviderKeyStatus[] | null; onSelect: (id: TabId, mail?: MailSub) => void; emailMode: { state: EmailModeState | null; error: string } | null }) {
  const open = (Object.entries(statuses) as [Exclude<TabId, "uebersicht">, SectionStatus][]).filter(([, s]) => s.state === "warn");
  const optionalFailed = (providers ?? []).filter(p => !providerKeyInfo[p.provider].required && p.status === "failed").map(p => providerKeyInfo[p.provider].label);
  const banner = open.length
    ? { title: open.length === 1 ? "Eine offene Aktion" : open.length + " offene Aktionen", text: open.map(([id, s]) => TITLES[id] + ": " + (s.badge ?? s.detail)).join(" · "), target: open[0][0] }
    : optionalFailed.length ? { title: "Optionale Anbieter prüfen", text: joinNames(optionalFailed) + (optionalFailed.length === 1 ? " konnte" : " konnten") + " nicht bestätigt werden.", target: "ki-anbieter" as const }
    : null;
  return <div className="stack">
    {banner && <button type="button" className="setup-banner" onClick={() => onSelect(banner.target)}>
      <span className="setup-banner-icon">{icons.alert}</span>
      <span><strong>{banner.title}</strong><small>{banner.text}</small></span>
      {icons.chevron}
    </button>}
    {emailMode?.state && <EmailModeHero compact mode={emailMode.state.mode} ready={emailMode.state.ready} onOpen={() => onSelect("email")} />}
    {emailMode && !emailMode.state && emailMode.error && <p className="config-warning">E-Mail-Modus nicht verfügbar: {emailMode.error}</p>}
    <section className="config-card setup-overview" aria-label="Bereiche">
      {TABS.filter((t): t is typeof t & { id: Exclude<TabId, "uebersicht"> } => t.id !== "uebersicht").map(t => {
        const s = statuses[t.id];
        return <button key={t.id} type="button" className="setup-row" onClick={() => onSelect(t.id)}>
          <span className="config-icon">{t.icon}</span>
          <span className="setup-row-text"><strong>{TITLES[t.id]}</strong><small>{t.text}</small></span>
          <span className="setup-row-status">{s.state === "pending" ? <span className="config-badge">{s.detail}</span> : <><StatusBadge status={s} />{s.badge && <small title={s.detail}>{s.detail}</small>}</>}</span>
          <span className="setup-row-chevron">{icons.chevron}</span>
        </button>;
      })}
    </section>
  </div>;
}

/** Freigegebene Modelle je Schlüssel-Anbieter (für die Warnung beim Entfernen). */
function modelsByProvider(ids: string[]) {
  const out: Partial<Record<ProviderId, string[]>> = {};
  for (const id of ids) (out[keyProviderForModel(providerForModel(id))] ??= []).push(id);
  return out;
}

function joinNames(names: string[]) {
  return names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " und " + names[names.length - 1];
}

function versionLabel(version: string) {
  return version.startsWith("v") ? version : "v" + version;
}

/** Bereitschaft der KI-Anbieter: Pflichtschlüssel müssen erfolgreich geprüft sein; fehlgeschlagene optionale sind nur Hinweise. */
function providerSectionStatus(list: ProviderKeyStatus[] | null): SectionStatus {
  if (!list) return { state: "pending", detail: "Wird geladen…" };
  const configured = list.filter(p => p.status !== "none"), missing = list.length - configured.length;
  const detail = configured.filter(p => p.status === "ok").length + " von " + configured.length + " erfolgreich geprüft" + (missing ? " · " + missing + " nicht eingerichtet" : "");
  const open = list.filter(p => providerKeyInfo[p.provider].required && p.status !== "ok");
  if (open.length) {
    const first = open[0];
    return { state: "warn", badge: providerKeyInfo[first.provider].label + (first.status === "failed" ? ": Test fehlgeschlagen" : "-Schlüssel ungeprüft"), detail };
  }
  const warnings = list.filter(p => p.status === "failed").length;
  if (warnings) return { state: "notice", badge: warnings + (warnings === 1 ? " Prüfwarnung" : " Prüfwarnungen"), detail };
  return { state: "ok", badge: "✓ Bereit", detail };
}
