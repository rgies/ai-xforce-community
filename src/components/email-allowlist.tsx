"use client";
import { useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PATTERN, type AllowlistCheck, type AllowlistEntry } from "@/lib/agent-triggers";
import "./plugins.css";
import "./agent-triggers.css";

const KIND = { internal: "Intern", external: "Extern" } as const;
const USE = { sender: "Absender", recipient: "Empfänger", both: "Absender und Empfänger" } as const;
type Draft = { id?: number; pattern: string; kind: AllowlistEntry["kind"]; use: AllowlistEntry["use"]; note: string };
const empty: Draft = { pattern: "", kind: "external", use: "both", note: "" };

/** n8n Setup › E-Mail › Whitelist: wer KI-Mitarbeiter per E-Mail beauftragen darf und an wen nach außen geschrieben werden darf. */
export function EmailAllowlist() {
  const [list, setList] = useState<{ approvalRecipient: string; entries: AllowlistEntry[] } | null>(null);
  const [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null), [removing, setRemoving] = useState<AllowlistEntry | null>(null);
  const [probe, setProbe] = useState(""), [check, setCheck] = useState<AllowlistCheck | null>(null);

  async function load() {
    try {
      const res = await fetch("/api/workforce/email-allowlist", { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) throw Error(body.error || "Whitelist nicht verfügbar.");
      setList(body); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "Whitelist nicht verfügbar."); }
  }
  useEffect(() => { void load(); }, []);

  async function post(label: string, req: object) {
    setBusy(label); setError(""); setMessage("");
    try {
      const res = await fetch("/api/workforce/email-allowlist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
      const body = await res.json();
      if (!res.ok) throw Error(body.error || "Nicht bestätigt.");
      if (body.check) setCheck(body.check);
      else { setList({ approvalRecipient: body.approvalRecipient, entries: body.entries }); setMessage(body.message || "Gespeichert."); setDraft(null); }
    } catch (e) { setError(e instanceof Error ? e.message : "Nicht bestätigt."); } finally { setBusy(""); }
  }

  const pattern = draft?.pattern.trim().toLowerCase() ?? "";
  const valid = !!draft && PATTERN.test(pattern) && draft.note.length <= 200;
  const mail = probe.trim().toLowerCase();

  return <article className="provider-key-card allowlist" id="email-allowlist">
    <div className="provider-key-head"><strong>Whitelist</strong>{list && <span className="provider-key-state ok">{list.entries.length} {list.entries.length === 1 ? "Eintrag" : "Einträge"}</span>}</div>
    <p className="provider-key-meta">Absender, die KI-Mitarbeiter per E-Mail beauftragen dürfen, und Empfänger, an die nach außen geschrieben werden darf. Muster: <code>name@firma.de</code> oder <code>*@firma.de</code> (ohne Subdomains). Intern gilt wie ein Portal-Benutzer; extern nur bei KI-Mitarbeitern mit Erreichbarkeit Public.</p>
    {!list ? <p className="provider-key-meta">{error || "Wird geladen…"}</p> : <>
      {list.approvalRecipient && <p className="provider-key-meta">Immer intern: Freigabeempfänger {list.approvalRecipient}.</p>}
      {list.entries.length ? <div className="plugin-table-wrap"><table className="plugin-table"><thead><tr><th>Muster</th><th>Art</th><th>Verwendung</th><th>Notiz</th><th aria-label="Aktionen"></th></tr></thead>
        <tbody>{list.entries.map(e => <tr key={e.id}><th scope="row" data-label="Muster"><code>{e.pattern}</code></th><td data-label="Art"><span className={"plugin-chip " + (e.kind === "internal" ? "ok" : "info")}>{KIND[e.kind]}</span></td><td data-label="Verwendung">{USE[e.use]}</td><td data-label="Notiz">{e.note || "–"}</td>
          <td data-label="Aktionen"><div className="actions"><button type="button" className="secondary small" disabled={!!busy} onClick={() => { setDraft({ id: e.id, pattern: e.pattern, kind: e.kind, use: e.use, note: e.note }); setMessage(""); }}>Bearbeiten</button><button type="button" className="secondary small danger" disabled={!!busy} onClick={() => setRemoving(e)}>Entfernen</button></div></td></tr>)}</tbody></table></div>
        : <p className="provider-key-meta">Noch keine Einträge. Ohne Whitelist dürfen nur Portal-Benutzer und der Freigabeempfänger KI-Mitarbeiter per E-Mail beauftragen.</p>}
      {draft ? <form className="allowlist-form" onSubmit={e => { e.preventDefault(); if (valid) void post("set", { action: "set", ...(draft.id !== undefined ? { id: draft.id } : {}), pattern, kind: draft.kind, use: draft.use, note: draft.note.trim() }); }}>
        <label>Muster<input required value={draft.pattern} maxLength={254} placeholder="*@firma.de" spellCheck={false} autoCapitalize="none" onChange={e => setDraft({ ...draft, pattern: e.target.value })}/></label>
        <label>Art<select value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value as Draft["kind"] })}><option value="external">Extern</option><option value="internal">Intern</option></select></label>
        <label>Verwendung<select value={draft.use} onChange={e => setDraft({ ...draft, use: e.target.value as Draft["use"] })}>{Object.entries(USE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label>Notiz<input value={draft.note} maxLength={200} placeholder="optional" onChange={e => setDraft({ ...draft, note: e.target.value })}/></label>
        <div className="actions"><button type="submit" disabled={!valid || !!busy}>{busy === "set" ? "Wird gespeichert…" : draft.id === undefined ? "Hinzufügen" : "Speichern"}</button><button type="button" className="secondary" disabled={!!busy} onClick={() => setDraft(null)}>Abbrechen</button></div>
        {draft.pattern && !PATTERN.test(pattern) && <p className="error">Muster ungültig: name@firma.de oder *@firma.de.</p>}
      </form> : <div className="actions">
        <button type="button" className="secondary" disabled={!!busy} onClick={() => { setDraft(empty); setMessage(""); }}>＋ Eintrag hinzufügen</button>
        <button type="button" className="secondary" disabled={!!busy} onClick={() => void post("import", { action: "import-users" })}>{busy === "import" ? "Wird übernommen…" : "Portal-Benutzer als intern übernehmen"}</button>
      </div>}
      <form className="allowlist-check" onSubmit={e => { e.preventDefault(); if (mail) void post("check", { action: "check", address: mail }); }}>
        <input type="email" aria-label="Adresse prüfen" placeholder="Adresse prüfen, z. B. anna@firma.de" value={probe} onChange={e => { setProbe(e.target.value); setCheck(null); }}/>
        <button type="submit" className="secondary" disabled={!mail || !!busy}>Prüfen</button>
        {check && check.address === mail && <span className="provider-key-meta">{check.internal ? "Intern – darf beauftragen und empfangen." : check.sender || check.recipient ? [check.sender && "darf Public-Mitarbeiter beauftragen", check.recipient && "darf Mails nach außen erhalten"].filter(Boolean).join(", ") + (check.matches.length ? " (" + check.matches.join(", ") + ")" : "") + "." : "Kein Treffer – Mails werden nur protokolliert, Versand nach außen braucht Freigabe."}</span>}
      </form>
    </>}
    <p className="provider-key-meta">Änderungen gelten sofort. Gespeichert in n8n (Datentabelle „Email Allowlist“), dort auch ohne Portal pflegbar. Portal-Benutzer werden nur auf Knopfdruck übernommen, nicht automatisch abgeglichen.</p>
    {error && list && <p role="alert" className="error">{error}</p>}{message && <p role="status" className="success">{message}</p>}
    {removing && <ConfirmDialog title={"Eintrag entfernen: " + removing.pattern} confirmLabel="Entfernen" danger onCancel={() => setRemoving(null)} onConfirm={() => { const e = removing; setRemoving(null); void post("remove", { action: "remove", id: e.id }); }}>
      <p>Absender mit diesem Muster dürfen dann keine KI-Mitarbeiter mehr per E-Mail beauftragen, und der Versand an sie braucht wieder eine Freigabe.</p>
    </ConfirmDialog>}
  </article>;
}
