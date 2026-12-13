"use client";
import { useEffect, useState } from "react";
import { currentSubscription, disablePush, enablePush, pushSupport, testPush, type PushSupport } from "@/lib/push-client";

type State = { support: PushSupport; permission: NotificationPermission | "unknown"; on: boolean; devices: number; publicKey: string };

/** Profil › Benachrichtigungen › Push auf diesem Gerät: je Gerät ein- und ausschalten, Testnachricht. */
export function PushSettings() {
  const [state, setState] = useState<State | null>(null), [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [error, setError] = useState("");
  async function refresh() {
    const support = pushSupport();
    const permission = support === "supported" ? Notification.permission : "unknown";
    const sub = await currentSubscription().catch(() => null);
    const response = await fetch("/api/profile/push" + (sub ? "?endpoint=" + encodeURIComponent(sub.endpoint) : ""), { cache: "no-store" });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.version !== 1) throw Error(typeof data?.error === "string" ? data.error : "Push-Einstellungen nicht erreichbar.");
    setState({ support, permission, on: !!sub && data.thisDevice === true && permission === "granted", devices: data.devices ?? 0, publicKey: data.publicKey });
  }
  useEffect(() => { refresh().catch(e => setError(e instanceof Error ? e.message : "Push-Einstellungen nicht erreichbar.")); }, []);
  async function run(action: () => Promise<string>) {
    if (busy) return;
    setBusy(true); setMessage(""); setError("");
    try { setMessage(await action()); } catch (e) { setError(e instanceof Error ? e.message : "Nicht geklappt."); }
    finally { await refresh().catch(() => {}); setBusy(false); }
  }
  const s = state;
  const others = s ? s.devices - (s.on ? 1 : 0) : 0;
  return <div className="notify-modes">
    <div className="notify-push-head">
      <div><strong>Push auf diesem Gerät</strong>
        <p>Mitteilung vom Betriebssystem, auch wenn das Portal nicht offen ist. Inhalt nur Art, Titel und Link, nie Nachrichtentexte.</p></div>
      {s?.support === "supported" && <span className={s.on ? "notify-always" : "notify-off"}>{s.on ? "An" : "Aus"}</span>}
    </div>
    {s?.support === "ios-home-screen" && <p className="notify-warning" role="status">Auf iPhone und iPad gibt es Push nur für Web-Apps: Portal in Safari über <b>Teilen › Zum Home-Bildschirm</b> hinzufügen, von dort öffnen und hier einschalten.</p>}
    {s?.support === "unsupported" && <p className="notify-warning" role="status">Dieser Browser unterstützt keine Push-Benachrichtigungen.</p>}
    {s?.support === "supported" && s.permission === "denied" && <p className="notify-warning" role="status">Der Browser blockiert Benachrichtigungen für das Portal. Erlaube sie in den Website-Einstellungen (Schloss-Symbol neben der Adresse) und lade die Seite neu.</p>}
    {error && <div className="error" role="alert">{error}</div>}
    {message && <p role="status">{message}</p>}
    {s?.support === "supported" && <div className="notify-actions">
      {s.on
        ? <button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => { await disablePush(); return "Push auf diesem Gerät ausgeschaltet."; })}>Ausschalten</button>
        : <button type="button" disabled={busy || s.permission === "denied"} onClick={() => void run(async () => { await enablePush(s.publicKey); return "Push auf diesem Gerät eingeschaltet."; })}>{busy ? "Wird eingeschaltet …" : "Einschalten"}</button>}
      {s.on && <button type="button" className="secondary" disabled={busy} onClick={() => void run(async () => { const n = await testPush(); return "Testnachricht an " + (n === 1 ? "1 Gerät" : n + " Geräte") + " gesendet."; })}>Testnachricht senden</button>}
      {others > 0 && <span className="muted">Auch an auf {others === 1 ? "1 weiteren Gerät" : others + " weiteren Geräten"}.</span>}
    </div>}
  </div>;
}
