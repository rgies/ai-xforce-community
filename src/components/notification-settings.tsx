"use client";
import { useEffect, useState } from "react";
import { DAILY_TIMES, DEFAULT_NOTIFICATION_SETTINGS, type NotificationMode, type NotificationSettings } from "@/lib/notification-policy";
import { PushSettings } from "./push-settings";
import "./notification-settings.css";

const MODES: { mode: NotificationMode; title: string; text: string }[] = [
  { mode: "off", title: "Aus", text: "Keine E-Mails. Standard für neue Benutzer." },
  { mode: "instant", title: "Sofort (gebündelt)", text: "Neue Nachrichten kommen zusammengefasst in einer E-Mail, höchstens alle 5 Minuten." },
  { mode: "daily", title: "Tägliche Zusammenfassung", text: "Eine E-Mail am Tag mit allem, was noch offen ist. Ist nichts offen, kommt keine." },
];
const browserZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } };
type Data = { version: 1; settings: NotificationSettings; mailAvailable?: boolean; error?: string };

async function call(url: string, body?: object): Promise<Data & { sent?: boolean }> {
  let response: Response;
  try { response = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" } : { cache: "no-store" }); }
  catch { throw Error("Verbindungsfehler."); }
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.version !== 1) throw Error(typeof data?.error === "string" ? data.error : "Einstellungen nicht erreichbar.");
  return data;
}

/** Profil › Benachrichtigungen: Sprechblase immer, E-Mail nach Wahl. Die Zeitzone kommt aus dem Browser des Benutzers. */
export function NotificationSettingsForm({ email }: { email: string }) {
  const [saved, setSaved] = useState<NotificationSettings | null>(null), [value, setValue] = useState<NotificationSettings>(DEFAULT_NOTIFICATION_SETTINGS);
  const [mailAvailable, setMailAvailable] = useState(true), [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [error, setError] = useState("");
  useEffect(() => {
    call("/api/profile/notifications").then(d => { setSaved(d.settings); setValue(d.settings); setMailAvailable(d.mailAvailable === true); })
      .catch(e => setError(e instanceof Error ? e.message : "Einstellungen nicht erreichbar."));
  }, []);
  const zone = browserZone();
  const next = { ...value, timeZone: zone };
  const changed = !!saved && JSON.stringify(next) !== JSON.stringify(saved);
  async function save() {
    if (busy || !changed) return;
    setBusy(true); setMessage(""); setError("");
    try { const d = await call("/api/profile/notifications", next); setSaved(d.settings); setValue(d.settings); setMessage("Benachrichtigungen gespeichert."); }
    catch (e) { setError(e instanceof Error ? e.message : "Nicht gespeichert."); } finally { setBusy(false); }
  }
  async function test() {
    if (busy) return;
    setBusy(true); setMessage(""); setError("");
    try { await call("/api/profile/notifications/test", {}); setMessage("Testmail an " + email + " gesendet."); }
    catch (e) { setError(e instanceof Error ? e.message : "Testmail nicht gesendet."); } finally { setBusy(false); }
  }
  return <div className="stack">
    <p className="muted">Wartet etwas auf dich (eine Freigabe, eine Abnahme oder eine Entscheidung in einem Team-Sprint), zeigt das Portal es in der Sprechblase oben rechts. Zusätzlich bekommst du auf Wunsch eine Mitteilung aufs Gerät (Push) oder eine E-Mail.</p>
    <div className="notify-channel">
      <div><strong>Im Portal</strong><p>Sprechblase mit Zähler und Seite <i>Nachrichten</i>. Dort handelst du.</p></div>
      <span className="notify-always">Immer an</span>
    </div>
    <PushSettings />
    <fieldset className="notify-modes" disabled={!saved || busy}>
      <legend>Per E-Mail</legend>
      {saved && !mailAvailable && <p className="notify-warning" role="status">E-Mail-Benachrichtigungen sind erst möglich, wenn ein Administrator das Systemkonto unter <b>Einstellungen › System Setup › E-Mail</b> eingerichtet hat.</p>}
      {MODES.map(m => <label key={m.mode} className="notify-option">
        <input type="radio" name="notify-mode" value={m.mode} checked={value.mode === m.mode} disabled={!mailAvailable && m.mode !== "off"} onChange={() => setValue(v => ({ ...v, mode: m.mode }))} />
        <span><strong>{m.title}</strong><span>{m.text}</span>
          {m.mode === "daily" && value.mode === "daily" && <span className="notify-time">
            <b>Uhrzeit</b>
            <select aria-label="Uhrzeit der Zusammenfassung" value={value.dailyTime} onChange={e => setValue(v => ({ ...v, dailyTime: e.target.value }))}>
              {DAILY_TIMES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            <span>Zeitzone {zone}</span>
          </span>}
        </span>
      </label>)}
      <dl className="notify-facts">
        <div><dt>Empfänger</dt><dd>Die E-Mail-Adresse deines Kontos ({email})</dd></div>
        <div><dt>Inhalt</dt><dd>Nur Art, Titel und Link. Details wie Mailtexte oder Angaben einer Freigabe siehst du erst nach der Anmeldung.</dd></div>
      </dl>
    </fieldset>
    {error && <div className="error" role="alert">{error}</div>}
    {message && <p role="status">{message}</p>}
    <div className="notify-actions">
      <button type="button" disabled={busy || !changed} onClick={() => void save()}>{busy ? "Wird gespeichert …" : "Speichern"}</button>
      <button type="button" className="secondary" disabled={busy || !saved || !mailAvailable} onClick={() => void test()}>Testmail an mich senden</button>
      <span className="muted">Zu jeder offenen Nachricht kommt höchstens eine E-Mail.</span>
    </div>
  </div>;
}
