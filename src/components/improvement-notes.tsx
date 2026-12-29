"use client";
import { useState } from "react";
import { useConfirmAction } from "@/components/confirm-dialog";
import { MAX_NOTE, readNote, type ImproveNote } from "@/lib/improvement-policy";
import "./improvement.css";

const day = (v: string) => new Date(v).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
const progress = (n: ImproveNote) => !n.readAt ? "wartet auf Prüfung" : "gelesen am " + day(n.readAt) + (n.finding ? ", ergab einen Hinweis" : ", ergab keinen Hinweis");

/** „Was könnte besser sein?“: Beobachtungen von Menschen. Der Agenten-Coach liest sie bei der nächsten Prüfung und macht daraus Hinweise. */
export function ImprovementNotes({ notes, enabled, nextAt, onAdd, onRemove }: { notes: ImproveNote[]; enabled: boolean; nextAt: string | null; onAdd: (text: string) => Promise<void>; onRemove: (id: number) => Promise<void> }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const { confirmAction, confirmationDialog } = useConfirmAction();
  const value = readNote(text), waiting = notes.filter(n => !n.readAt), done = notes.filter(n => n.readAt);
  async function run(work: () => Promise<void>) { if (busy) return; setBusy(true); setError(""); try { await work(); } catch (e) { setError(e instanceof Error ? e.message : "Nicht bestätigt. Bitte Stand prüfen."); } finally { setBusy(false); } }
  const list = (items: ImproveNote[]) => <ul className="improvement-list">{items.map(n => <li key={n.id} className="improvement-item"><p>{n.text}</p>
    <div className="improvement-note-foot"><small>{n.createdBy} · {day(n.createdAt)} · {progress(n)}</small>
      <button type="button" className="secondary" disabled={busy} aria-label={"Beobachtung löschen: " + n.text} onClick={() => confirmAction({ title: "Beobachtung löschen?", confirmLabel: "Löschen", description: n.finding ? "Der Hinweis daraus bleibt bestehen." : n.readAt ? "Der Eintrag wird entfernt." : "Der Coach liest sie dann nicht mehr.", onConfirm: () => void run(() => onRemove(n.id)) })}>Löschen</button></div></li>)}</ul>;
  return <div className="improvement-notes">
    {enabled && <>
      <label>Was könnte besser sein?<textarea rows={2} maxLength={MAX_NOTE} value={text} disabled={busy} placeholder="z. B. Die Antworten sind oft zu lang." onChange={e => { setText(e.target.value); setError(""); }} /></label>
      <small className="muted">Der Coach liest deinen Eintrag bei der nächsten Prüfung{nextAt ? " um den " + day(nextAt) : ""}, sucht die Ursache und macht einen Vorschlag. Feste Vorgaben trägst du besser direkt in die Verhaltensregeln ein.</small>
      <button type="button" disabled={busy || !value} onClick={() => void run(async () => { await onAdd(value!); setText(""); })}>{busy ? "Wird gespeichert …" : "Eintragen"}</button>
    </>}
    {error && <p role="alert" className="error">{error}</p>}
    {waiting.length > 0 && list(waiting)}
    {done.length > 0 && <details className="improvement-closed"><summary>Gelesene Beobachtungen ({done.length})</summary>{list(done)}</details>}
    {confirmationDialog}
  </div>;
}
