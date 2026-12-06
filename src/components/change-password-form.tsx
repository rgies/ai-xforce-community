"use client";
import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";

export function ChangePasswordForm() {
  const [oldPassword, setOld] = useState("");
  const [newPassword, setNew] = useState("");
  const [confirmPassword, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setMessage("");
    if (newPassword !== confirmPassword) { setMessage("Passwörter stimmen nicht überein."); return; }
    setBusy(true);
    try {
      const { error } = await authClient.changePassword({
        currentPassword: oldPassword, newPassword, revokeOtherSessions: true,
      });
      if (error) { setMessage("Passwort konnte nicht geändert werden."); return; }
      setOld(""); setNew(""); setConfirm(""); setMessage("Passwort erfolgreich geändert.");
    } catch { setMessage("Verbindungsfehler."); }
    finally { setBusy(false); }
  }
  return <form className="stack" onSubmit={submit}>
    <label>Aktuelles Passwort<input type="password" required autoComplete="current-password" value={oldPassword} onChange={e=>setOld(e.target.value)} /></label>
    <label>Neues Passwort<input type="password" required minLength={12} autoComplete="new-password" value={newPassword} onChange={e=>setNew(e.target.value)} /></label>
    <label>Passwort wiederholen<input type="password" required minLength={12} autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirm(e.target.value)} /></label>
    {message && <p role="status">{message}</p>}
    <button type="submit" disabled={busy}>{busy ? "Speichert…" : "Passwort ändern"}</button>
  </form>;
}
