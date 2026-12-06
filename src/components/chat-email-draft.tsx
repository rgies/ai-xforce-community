"use client";

import { useState } from "react";
import { emailDraftMailto, type EmailDraft } from "../lib/email-draft";

export function ChatEmailDraft({ draft }: { draft: EmailDraft }) {
  const mailto = emailDraftMailto(draft);
  const [copyStatus, setCopyStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(draft.body);
      setCopyStatus("Text kopiert.");
    } catch { setCopyStatus("Bitte den Nachrichtentext manuell markieren und kopieren."); }
  }
  return <section className="chat-email-draft" aria-label="E-Mail-Entwurf">
    <div><strong>Empfänger:</strong> {draft.to || "Bitte im E-Mail-Programm ergänzen"}</div>
    <div><strong>Betreff:</strong> {draft.subject}</div>
    <div className="chat-email-body">{draft.body}</div>
    <div className="chat-email-actions">
      {mailto && <a className="chat-email-send" href={mailto.href}>✉ E-Mail senden</a>}
      <button type="button" className="chat-email-copy" onClick={copy}>Text kopieren</button>
    </div>
    <small>{!mailto || !mailto.bodyIncluded
      ? "Der Nachrichtentext kann nicht vollständig übergeben werden. Bitte kopieren und im E-Mail-Programm einfügen."
      : "Öffnet dein Standard-E-Mail-Programm. Der Versand erfolgt erst dort."}</small>
    <small role="status" aria-live="polite">{copyStatus}</small>
  </section>;
}
