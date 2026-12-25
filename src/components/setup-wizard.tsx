"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AuthBrand } from "@/components/auth-brand";

type DatabaseForm = {
  host: string; port: string; database: string; username: string; password: string; ssl: boolean;
};

export function SetupWizard({ pending }: { pending: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [token, setToken] = useState("");
  const [database, setDatabase] = useState<DatabaseForm>({
    host: "postgres", port: "5432", database: "", username: "", password: "", ssl: false,
  });
  const [administrator, setAdministrator] = useState({ name: "", email: "", password: "", confirmPassword: "" });
  const [connection, setConnection] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function updateDb<K extends keyof DatabaseForm>(key: K, value: DatabaseForm[K]) {
    setDatabase(old => ({ ...old, [key]: value }));
  }
  async function send(path: string, includeAdmin: boolean) {
    const response = await fetch(path, {
      method: "POST", headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({
        token,
        database: { ...database, port: Number(database.port) },
        ...(includeAdmin ? { administrator } : {}),
      }),
    });
    const body = await response.json();
    if (!response.ok || !body.ok) throw new Error(body.error || "Einrichtung fehlgeschlagen.");
    return body;
  }
  async function testConnection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const result = await send("/api/setup/test", false);
      setConnection(`${result.database} (${result.user})`);
      setStep(1);
    } catch (e) { setError(e instanceof Error ? e.message : "Verbindung fehlgeschlagen."); }
    finally { setBusy(false); }
  }
  function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    if (administrator.password !== administrator.confirmPassword) {
      setError("Die Passwörter stimmen nicht überein."); return;
    }
    setStep(2);
  }
  async function finish() {
    setBusy(true); setError("");
    try {
      await send("/api/setup/complete", true);
      // Do not retain passwords in the form after installation.
      setDatabase(old => ({ ...old, password: "" }));
      setAdministrator(old => ({ ...old, password: "", confirmPassword: "" }));
      setToken("");
      router.replace("/login"); router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Einrichtung fehlgeschlagen."); }
    finally { setBusy(false); }
  }

  return <main className="auth-layout"><section className="auth-card setup-card stack">
    <AuthBrand label="ERSTEINRICHTUNG" />
    <h1>Willkommen bei AI-XForce</h1>
    <p className="muted">In drei Schritten richtest du dein Portal ein.</p>
    <div className="setup-progress" aria-label={`Schritt ${step + 1} von 3`}>
      {[0, 1, 2].map(n => <div key={n} className={n <= step ? "active" : ""} />)}
    </div>
    {pending && <p className="muted">Eine vorherige Einrichtung wurde unterbrochen. Verwende dieselben Datenbankdaten und dieselbe Administrator-E-Mail.</p>}
    {step === 0 && <form className="stack" onSubmit={testConnection}>
      <h2>1. PostgreSQL verbinden</h2>
      <label>Setup-Token (aus den Docker-Logs)
        <input type="password" required autoComplete="off" value={token} onChange={e => setToken(e.target.value)} />
      </label>
      <div className="form-grid">
        <label>Datenbank-Host<input required value={database.host} onChange={e => updateDb("host", e.target.value)} /></label>
        <label>Port<input required type="number" min="1" max="65535" value={database.port} onChange={e => updateDb("port", e.target.value)} /></label>
        <label>Datenbankname<input required value={database.database} onChange={e => updateDb("database", e.target.value)} /></label>
        <label>Benutzername<input required value={database.username} onChange={e => updateDb("username", e.target.value)} /></label>
      </div>
      <label>Datenbankpasswort<input required type="password" autoComplete="off" value={database.password} onChange={e => updateDb("password", e.target.value)} /></label>
      <label className="checkbox-label"><input type="checkbox" checked={database.ssl} onChange={e => updateDb("ssl", e.target.checked)} /> TLS-Verbindung zu PostgreSQL erzwingen</label>
      <p className="muted">Verwende einen separaten PostgreSQL-Benutzer mit Rechten für das Schema <code>ai_portal</code>. Bestehende n8n-Tabellen werden nicht verändert.</p>
      <button disabled={busy} type="submit">{busy ? "Prüfe Verbindung…" : "Verbindung prüfen und weiter"}</button>
    </form>}
    {step === 1 && <form className="stack" onSubmit={advance}>
      <h2>2. Administrator anlegen</h2>
      <p className="success">Verbindung zu {connection} erfolgreich geprüft.</p>
      <label>Name<input required minLength={2} maxLength={100} value={administrator.name} onChange={e => setAdministrator(old => ({ ...old, name: e.target.value }))} /></label>
      <label>E-Mail<input required type="email" value={administrator.email} onChange={e => setAdministrator(old => ({ ...old, email: e.target.value }))} /></label>
      <label>Passwort (mind. 12 Zeichen)<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={administrator.password} onChange={e => setAdministrator(old => ({ ...old, password: e.target.value }))} /></label>
      <label>Passwort wiederholen<input required type="password" minLength={12} autoComplete="new-password" value={administrator.confirmPassword} onChange={e => setAdministrator(old => ({ ...old, confirmPassword: e.target.value }))} /></label>
      <div className="setup-actions"><button type="button" className="secondary" onClick={() => setStep(0)}>Zurück</button><button type="submit">Weiter</button></div>
    </form>}
    {step === 2 && <div className="stack">
      <h2>3. Einrichtung bestätigen</h2>
      <p>PostgreSQL: <strong>{connection}</strong></p>
      <p>Administrator: <strong>{administrator.email}</strong></p>
      <p className="muted">AI-XForce erstellt ausschließlich eigene Tabellen im Schema <code>ai_portal</code>, richtet den Administrator ein und sperrt danach den Setup-Modus dauerhaft.</p>
      <div className="setup-actions"><button type="button" className="secondary" disabled={busy} onClick={() => setStep(1)}>Zurück</button><button type="button" disabled={busy} onClick={() => void finish()}>{busy ? "Richte ein…" : "Einrichtung abschließen"}</button></div>
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
  </section></main>;
}
