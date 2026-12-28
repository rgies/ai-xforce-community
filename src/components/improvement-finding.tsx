"use client";
import { useState } from "react";
import { useConfirmAction } from "@/components/confirm-dialog";
import { LEVER_LABELS, STATUS_LABELS, type Finding } from "@/lib/improvement-policy";
import "./improvement.css";

const day = (v: string) => new Date(v).toLocaleDateString("de-DE");
const label = (tool: string) => tool.replace(/_/g, " ");
async function read(res: Response) { const data = await res.json().catch(() => null); if (!res.ok) throw Error(data?.error || "Nicht bestätigt. Bitte Stand prüfen."); return data; }

/** Gibt genau eine Fähigkeit frei, über denselben geprüften Weg wie die Personalakte (Versions- und Katalogprüfung in n8n). */
async function grant(f: Finding) {
  const caps = await read(await fetch("/api/workforce/personnel?view=capabilities&memberId=" + f.memberId, { cache: "no-store" }));
  if (!caps.policyEditable || !caps.catalog?.[f.toolGroup!]?.includes(f.tool)) throw Error("„" + label(f.tool!) + "“ lässt sich gerade nicht freigeben. Bitte in der Personalakte prüfen.");
  if (caps.policy.groups[f.toolGroup!].includes(f.tool)) return;
  const changes = { ...caps.policy, groups: { ...caps.policy.groups, [f.toolGroup!]: [...caps.policy.groups[f.toolGroup!], f.tool].sort() } };
  await read(await fetch("/api/workforce/personnel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "publishCapabilities", memberId: f.memberId, expectedVersion: caps.personnelVersion, expectedWorkflowVersion: caps.workflowVersion, expected: caps.policy, changes }) }));
}

/** Ein Hinweis des Agenten-Coachs. `onDecide` speichert die Entscheidung und lädt neu. */
export function ImprovementFinding({ finding: f, showAgent, onDecide }: { finding: Finding; showAgent: boolean; onDecide: (f: Finding, decision: "done" | "rejected") => Promise<void> }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const { confirmAction, confirmationDialog } = useConfirmAction();
  async function run(work: () => Promise<void>) { setBusy(true); setError(""); try { await work(); } catch (e) { setError(e instanceof Error ? e.message : "Nicht bestätigt. Bitte Stand prüfen."); } finally { setBusy(false); } }
  const canGrant = f.status === "open" && !!f.tool && !!f.toolGroup && f.memberId !== null, kind = f.toolGroup === "Skills" ? "Skill" : "Werkzeug";
  return <li className="improvement-item" data-status={f.status}>
    <div className="improvement-tags"><span className="config-badge link">{LEVER_LABELS[f.lever] ?? "Hinweis"}</span>{showAgent && <span className="config-badge">{f.agentName ?? "Ganzes System"}</span>}{f.status !== "open" && <span className={"config-badge" + (f.status === "rejected" ? "" : " ok")}>{STATUS_LABELS[f.status]}</span>}</div>
    <strong>{f.title}</strong>
    <p>{f.text}</p>
    {f.suggestion && <p className="improvement-suggestion"><b>Vorschlag:</b> {f.suggestion}</p>}
    <small>{[f.evidence, f.status === "open" ? "seit " + day(f.openedAt) : f.closedAt && (f.status === "resolved" ? "nicht mehr aufgetreten, " : (f.closedBy ? f.closedBy + ", " : "")) + day(f.closedAt)].filter(Boolean).join(" · ")}</small>
    {f.status === "open" && <div className="improvement-actions">
      {canGrant && <button type="button" disabled={busy} onClick={() => confirmAction({ title: kind + " freigeben?", confirmLabel: kind + " freigeben", description: f.agentName + " darf „" + label(f.tool!) + "“ dann ab dem nächsten Auftrag nutzen. Die Autonomiestufe bleibt unverändert.", onConfirm: () => void run(async () => { await grant(f); await onDecide(f, "done"); }) })}>{kind} freigeben</button>}
      <button type="button" className="secondary" disabled={busy} onClick={() => void run(() => onDecide(f, "done"))}>Erledigt</button>
      <button type="button" className="secondary" disabled={busy} onClick={() => confirmAction({ title: "Hinweis ablehnen?", confirmLabel: "Ablehnen", description: "Der Coach meldet diesen Punkt dann nicht mehr.", onConfirm: () => void run(() => onDecide(f, "rejected")) })}>Ablehnen</button>
    </div>}
    {error && <p role="alert" className="error">{error}</p>}
    {confirmationDialog}
  </li>;
}

/** Offene Hinweise oben, entschiedene eingeklappt darunter. */
export function ImprovementList({ findings, showAgent, empty, onDecide }: { findings: Finding[]; showAgent: boolean; empty: string; onDecide: (f: Finding, decision: "done" | "rejected") => Promise<void> }) {
  const open = findings.filter(f => f.status === "open"), closed = findings.filter(f => f.status !== "open");
  return <>
    {open.length ? <ul className="improvement-list">{open.map(f => <ImprovementFinding key={f.id} finding={f} showAgent={showAgent} onDecide={onDecide} />)}</ul> : <p className="config-note">{empty}</p>}
    {closed.length > 0 && <details className="improvement-closed"><summary>Frühere Hinweise ({closed.length})</summary><ul className="improvement-list">{closed.map(f => <ImprovementFinding key={f.id} finding={f} showAgent={showAgent} onDecide={onDecide} />)}</ul></details>}
  </>;
}
