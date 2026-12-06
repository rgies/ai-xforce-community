"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await authClient.requestPasswordReset({
        email: email.trim(), redirectTo: window.location.origin + "/reset-password",
      });
      if (response.error) {
        setError("Anfrage derzeit nicht möglich. Bitte versuche es später erneut.");
        return;
      }
      setSent(true);
    } catch {
      setError("Verbindung fehlgeschlagen. Bitte erneut versuchen.");
    } finally { setBusy(false); }
  }
  if (sent) return <div className="stack">
    <p className="success" role="status">Wenn zu dieser Adresse ein Konto existiert, erhältst du eine E-Mail mit einem Link. Prüfe auch deinen Spam-Ordner.</p>
    <button type="button" className="secondary" onClick={() => setSent(false)}>Andere E-Mail-Adresse verwenden</button>
  </div>;
  return <form className="stack" onSubmit={submit}>
    <label>E-Mail<input required type="email" autoComplete="email" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} /></label>
    {error && <p className="error" role="alert">{error}</p>}
    <button type="submit" disabled={busy}>{busy ? "Anfrage läuft…" : "Reset-Link anfordern"}</button>
  </form>;
}

export function ResetPasswordForm({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (password !== confirm) { setError("Die Passwörter stimmen nicht überein."); return; }
    setBusy(true);
    try {
      const response = await authClient.resetPassword({ newPassword: password, token });
      if (response.error) {
        setError("Passwort konnte nicht zurückgesetzt werden. Prüfe die Eingabe oder fordere einen neuen Link an.");
        return;
      }
      setPassword(""); setConfirm(""); setDone(true);
      window.history.replaceState(null, "", "/reset-password");
    } catch { setError("Verbindung fehlgeschlagen. Bitte erneut versuchen."); }
    finally { setBusy(false); }
  }
  if (done) return <p className="success" role="status">Dein Passwort wurde geändert. Du kannst dich jetzt neu anmelden.</p>;
  return <form className="stack" onSubmit={submit}>
    <label>Neues Passwort<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
    <label>Passwort wiederholen<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} /></label>
    {error && <div className="error" role="alert">{error} <Link href="/forgot-password">Neuen Link anfordern</Link></div>}
    <button type="submit" disabled={busy}>{busy ? "Speichert…" : "Passwort zurücksetzen"}</button>
  </form>;
}
