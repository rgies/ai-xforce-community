"use client";
import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ConfigCardHead, ConfigDrawer, SetupInfo, TablePager, TableToolbar, clampPage, pageSlice } from "@/components/system-config-ui";
import { PATTERN, type AllowlistCheck, type AllowlistEntry } from "@/lib/agent-triggers";
import "./agent-triggers.css";

const KIND = { internal: "Intern", external: "Extern" } as const;
const USE = { sender: "Absender", recipient: "Empfänger", both: "Absender und Empfänger" } as const;
type Draft = { id?: number; pattern: string; kind: AllowlistEntry["kind"]; use: AllowlistEntry["use"]; note: string };
const empty: Draft = { pattern: "", kind: "external", use: "both", note: "" };

/** System Setup › E-Mail › Whitelist: wer KI-Mitarbeiter per E-Mail beauftragen darf und an wen nach außen geschrieben werden darf. */
export function EmailAllowlist() {
  const [list, setList] = useState<{ approvalRecipient: string; entries: AllowlistEntry[] } | null>(null);
  const [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null), [removing, setRemoving] = useState<AllowlistEntry | null>(null);
  const [probe, setProbe] = useState(""), [check, setCheck] = useState<AllowlistCheck | null>(null);
  const [query, setQuery] = useState(""), [kind, setKind] = useState("all"), [page, setPage] = useState(0);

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
  const phone = pattern.startsWith("+");
  // Telefonnummern (Plugin-Auslöser, Stufe 1) nur als interne Absender.
  const valid = !!draft && PATTERN.test(pattern) && draft.note.length <= 200 && (!phone || (draft.kind === "internal" && draft.use === "sender"));
  const mail = probe.trim().toLowerCase();
  const q = query.trim().toLowerCase();
  const visible = (list?.entries ?? []).filter(e => (!q || e.pattern.includes(q) || e.note.toLowerCase().includes(q)) && (kind === "all" || e.kind === kind));
  const current = clampPage(page, visible.length);
  const closeDrawer = useCallback(() => { if (!busy) setDraft(null); }, [busy]);

  return <>
    <section className="config-card allowlist">
      <ConfigCardHead title="Whitelist" text="Erlaubte Absender und Empfänger"
        aside={list && <button type="button" disabled={!!busy} onClick={() => { setDraft(empty); setMessage(""); setError(""); }}>＋ Eintrag</button>} />
      {!list ? <p className="config-note">{error || "Wird geladen…"}</p> : <>
        <p className="config-note">Absender, die KI-Mitarbeiter per E-Mail beauftragen dürfen, und Empfänger, an die nach außen geschrieben werden darf. Intern gilt wie ein Portal-Benutzer; extern nur bei KI-Mitarbeitern mit Erreichbarkeit Public.{list.approvalRecipient && <> Immer intern: Freigabeempfänger {list.approvalRecipient}.</>}</p>
        <TableToolbar query={query} onQuery={v => { setQuery(v); setPage(0); }} placeholder="Muster oder Notiz suchen…" filter={kind} onFilter={v => { setKind(v); setPage(0); }}
          options={[{ value: "all", label: "Alle Typen" }, { value: "internal", label: "Intern" }, { value: "external", label: "Extern" }]} />
        <div className="setup-table-wrap"><table className="setup-table"><thead><tr><th scope="col">Muster</th><th scope="col">Art</th><th scope="col">Verwendung</th><th scope="col">Aktionen</th></tr></thead>
          <tbody>{pageSlice(visible, current).map(e => <tr key={e.id}><th scope="row"><strong>{e.pattern}</strong><small>{e.note || "Keine Notiz"}</small></th>
            <td data-label="Art"><span className={"config-badge " + (e.kind === "internal" ? "ok" : "link")}>{KIND[e.kind]}</span></td><td data-label="Verwendung">{USE[e.use]}</td>
            <td data-label="Aktionen"><div className="setup-actions"><button type="button" className="secondary" disabled={!!busy} onClick={() => { setDraft({ id: e.id, pattern: e.pattern, kind: e.kind, use: e.use, note: e.note }); setMessage(""); }}>Bearbeiten</button><button type="button" className="secondary danger" disabled={!!busy} onClick={() => setRemoving(e)}>Entfernen</button></div></td></tr>)}
            {!visible.length && <tr><td colSpan={4} className="setup-table-empty">{list.entries.length ? "Keine Treffer." : "Noch keine Einträge. Ohne Whitelist dürfen nur Portal-Benutzer und der Freigabeempfänger KI-Mitarbeiter per E-Mail beauftragen."}</td></tr>}
          </tbody></table></div>
        {visible.length > 0 && <TablePager page={current} total={visible.length} noun={visible.length === 1 ? "Eintrag" : "Einträgen"} onPage={setPage} />}
        <div className="config-card-foot">
          <button type="button" className="secondary" disabled={!!busy} onClick={() => void post("import", { action: "import-users" })}>{busy === "import" ? "Wird übernommen…" : "Portal-Benutzer als intern übernehmen"}</button>
        </div>
      </>}
      {error && list && !draft && <p role="alert" className="error">{error}</p>}{message && <p role="status" className="success">{message}</p>}
    </section>
    {list && <section className="config-card">
      <ConfigCardHead title="Adresse prüfen" text="Berechtigung für eine konkrete E-Mail-Adresse" />
      <form className="allowlist-check" onSubmit={e => { e.preventDefault(); if (mail) void post("check", { action: "check", address: mail }); }}>
        <input type="email" aria-label="Adresse prüfen" placeholder="anna@firma.de" value={probe} onChange={e => { setProbe(e.target.value); setCheck(null); }} />
        <button type="submit" disabled={!mail || !!busy}>{busy === "check" ? "Wird geprüft…" : "Prüfen"}</button>
      </form>
      {check && check.address === mail && <p className={"config-note setup-check " + (check.internal || check.sender || check.recipient ? "ok" : "warn")} role="status">{check.internal ? "Intern – darf beauftragen und empfangen." : check.sender || check.recipient ? [check.sender && "darf Public-Mitarbeiter beauftragen", check.recipient && "darf Mails nach außen erhalten"].filter(Boolean).join(", ") + (check.matches.length ? " (" + check.matches.join(", ") + ")" : "") + "." : "Kein Treffer – Mails werden nur protokolliert, Versand nach außen braucht Freigabe."}</p>}
    </section>}
    <SetupInfo>Änderungen gelten sofort. Gespeichert in n8n (Datentabelle „Email Allowlist“), dort auch ohne Portal pflegbar. Muster: <code>name@firma.de</code> oder <code>*@firma.de</code> (ohne Subdomains), für WhatsApp und andere Plugin-Auslöser die Telefonnummer <code>+4917012345678</code> (Art intern). Portal-Benutzer werden nur auf Knopfdruck übernommen, nicht automatisch abgeglichen.</SetupInfo>
    {draft && <ConfigDrawer id="allowlist-drawer-title" title={draft.id === undefined ? "Eintrag hinzufügen" : "Eintrag bearbeiten"} subtitle="Whitelist der E-Mail-Adressen" onClose={closeDrawer} blockEscape={!!removing}
      footer={<><button type="button" className="secondary" disabled={!!busy} onClick={() => setDraft(null)}>Abbrechen</button><button type="submit" form="allowlist-form" disabled={!valid || !!busy}>{busy === "set" ? "Wird gespeichert…" : draft.id === undefined ? "Hinzufügen" : "Speichern"}</button></>}>
      <form id="allowlist-form" className="stack allowlist-form" onSubmit={e => { e.preventDefault(); if (valid) void post("set", { action: "set", ...(draft.id !== undefined ? { id: draft.id } : {}), pattern, kind: draft.kind, use: draft.use, note: draft.note.trim() }); }}>
        <label>Muster<input required value={draft.pattern} maxLength={254} placeholder="*@firma.de" spellCheck={false} autoCapitalize="none" autoFocus onChange={e => setDraft({ ...draft, pattern: e.target.value })} /></label>
        {draft.pattern && !PATTERN.test(pattern) && <p className="error">Muster ungültig: name@firma.de, *@firma.de oder +4917012345678.</p>}
        {phone && PATTERN.test(pattern) && (draft.kind !== "internal" || draft.use !== "sender") && <p className="error">Telefonnummern gelten nur als interne Absender (Art Intern, Verwendung Absender).</p>}
        <label>Art<select value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value as Draft["kind"] })}><option value="external">Extern</option><option value="internal">Intern</option></select></label>
        <label>Verwendung<select value={draft.use} onChange={e => setDraft({ ...draft, use: e.target.value as Draft["use"] })}>{Object.entries(USE).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label>Notiz<input value={draft.note} maxLength={200} placeholder="optional" onChange={e => setDraft({ ...draft, note: e.target.value })} /></label>
        <SetupInfo>Intern gilt wie ein Portal-Benutzer. Extern dürfen nur KI-Mitarbeiter mit Erreichbarkeit Public beauftragen bzw. anschreiben.</SetupInfo>
        {error && <p role="alert" className="error">{error}</p>}
      </form>
    </ConfigDrawer>}
    {removing && <ConfirmDialog title={"Eintrag entfernen: " + removing.pattern} confirmLabel="Entfernen" danger onCancel={() => setRemoving(null)} onConfirm={() => { const e = removing; setRemoving(null); void post("remove", { action: "remove", id: e.id }); }}>
      <p>Absender mit diesem Muster dürfen dann keine KI-Mitarbeiter mehr per E-Mail beauftragen, und der Versand an sie braucht wieder eine Freigabe.</p>
    </ConfirmDialog>}
  </>;
}
