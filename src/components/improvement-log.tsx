"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ImprovementList } from "@/components/improvement-finding";
import { ImprovementNotes } from "@/components/improvement-notes";
import { parseMemberImprovement, type MemberImprovement } from "@/lib/improvement-policy";
import "./improvement.css";

/** Personalakte › Erinnerungen, Abschnitt „Verbesserungen“ (Administratoren und Systembetreuer). Fehlt die Funktion in n8n, erscheint nichts. */
export function ImprovementLog({ memberId, agentName }: { memberId: number; agentName: string }) {
  const [state, setState] = useState<MemberImprovement | null>(null), [error, setError] = useState(""), sequence = useRef(0);
  const load = useCallback(async () => {
    const seq = ++sequence.current;
    try {
      const res = await fetch("/api/workforce/improvement?memberId=" + memberId, { cache: "no-store" }), data = await res.json();
      if (seq !== sequence.current) return;
      if (!res.ok) { setState(null); setError(data.unavailable ? "" : data.error || "Verbesserungen nicht verfügbar."); return; }
      setState(parseMemberImprovement({ version: 1, ...data })); setError("");
    } catch { if (seq === sequence.current) { setState(null); setError("Verbesserungen nicht verfügbar."); } }
  }, [memberId]);
  useEffect(() => { setState(null); setError(""); void load(); return () => { ++sequence.current; }; }, [load]);
  async function send(body: object) {
    const res = await fetch("/api/workforce/improvement", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, memberId }) }), data = await res.json().catch(() => null);
    if (!res.ok) throw Error(data?.error || "Nicht bestätigt. Bitte Stand prüfen.");
    ++sequence.current; setState(parseMemberImprovement({ version: 1, ...data }));
  }
  if (error) return <p role="alert" className="error">{error} <button type="button" className="secondary" onClick={() => void load()}>Erneut versuchen</button></p>;
  if (!state || !state.enabled && !state.findings.length && !state.notes?.length) return null;
  return <article className="panel dna-card"><div className="dna-card-head"><span className="dna-card-icon" aria-hidden="true">↗</span><div><h3>Verbesserungen</h3>
    <small>{state.enabled ? "Was der Agenten-Coach bei " + agentName + " festgestellt hat" + (state.lastChecked ? ", zuletzt gelesen am " + new Date(state.lastChecked).toLocaleDateString("de-DE") : "") : "Die Selbstverbesserung ist ausgeschaltet"}</small></div></div>
    <ImprovementList findings={state.findings} showAgent={false} empty={state.lastChecked ? "Zurzeit gibt es keine offenen Hinweise." : "Noch nicht gelesen."} onDecide={(f, decision) => send({ action: "decide", id: f.id, decision })} />
    {state.notes && <ImprovementNotes notes={state.notes} enabled={state.enabled} nextAt={state.nextAt} onAdd={text => send({ action: "note", text })} onRemove={id => send({ action: "removeNote", id })} />}
  </article>;
}
