"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { takeReturnPath } from "@/lib/login-return";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await authClient.signIn.email({ email, password });
      if (response.error) {
        setError("Anmeldung fehlgeschlagen. Bitte Zugangsdaten prüfen.");
        return;
      }
      router.replace(takeReturnPath());
      router.refresh();
    } catch {
      setError("Verbindung fehlgeschlagen. Bitte erneut versuchen.");
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit} className="stack">
    <label>E-Mail <input required type="email" autoComplete="username" value={email}
      onChange={event => setEmail(event.target.value)} /></label>
    <label>Passwort <input required type="password" autoComplete="current-password" value={password}
      onChange={event => setPassword(event.target.value)} /></label>
    <div className="auth-link-row"><Link href="/forgot-password">Passwort vergessen?</Link></div>
    {error && <p className="error" role="alert">{error}</p>}
    <button type="submit" disabled={busy}>{busy ? "Anmeldung läuft…" : "Anmelden"}</button>
  </form>;
}
