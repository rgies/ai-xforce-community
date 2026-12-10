"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { costLabel, pendingTitle, pickTeaserSprint, waitsOnViewer } from "@/lib/sprint-policy";
import { Avatars, Meter, pct, sprintApi, SprintApiError, StatusPill, useSprintSync, when, type SprintListData } from "./sprint-ui";

/** Sprint Control Center auf der Aufgabenseite: genau ein Sprint mit höchster Priorität für den Benutzer. */
export function SprintTeaser() {
  const [data, setData] = useState<SprintListData | null>(null);
  const [hidden, setHidden] = useState(false), [error, setError] = useState("");
  const load = useCallback(() => {
    sprintApi<SprintListData>("").then(d => { setData(d); setError(""); })
      .catch(e => { if (e instanceof SprintApiError && (e.status === 404 || e.status === 401)) setHidden(true); else setError(e instanceof Error ? e.message : "Team-Sprints nicht erreichbar."); });
  }, []);
  useEffect(() => { load(); }, [load]);
  useSprintSync(load, { active: !!data?.rows.some(r => r.status === "running"), intervalMs: 60000, maxPolls: 10 });
  if (hidden) return null;
  const { top, moreWaiting } = data ? pickTeaserSprint(data.rows, data.viewer) : { top: null, moreWaiting: 0 };
  const mine = !!(top && data && waitsOnViewer(top, data.viewer));
  return <section className="sprint-teaser" aria-label="Team-Sprints">
    <div className="sprint-teaser-head">
      <span className="sprint-eyebrow">SPRINT CONTROL CENTER</span>
      <h2>Team-Sprints</h2>
      <Link href="/dashboard/tasks/sprints" className="sprint-link">Alle Team-Sprints →</Link>
    </div>
    {error && <div className="error" role="alert">{error} <button className="secondary" onClick={load}>Erneut prüfen</button></div>}
    {data && !top && <p className="sprint-empty">Gerade läuft kein Team-Sprint und keine Entscheidung wartet auf dich.</p>}
    {top && <article className="sprint-teaser-card">
      <div className="sprint-teaser-side">
        <div className="sprint-teaser-tag"><span>TEAM-SPRINT</span><StatusPill status={top.status} dark /></div>
        <strong className="sprint-clamp" title={top.title}>{top.title}</strong>
        <Avatars names={top.members} />
      </div>
      <div className="sprint-teaser-body">
        {mine && <span className="sprint-wait-pill">{moreWaiting + 1} {moreWaiting ? "warten" : "wartet"} auf dich</span>}
        <div className="sprint-kpis">
          <div><span>Arbeitspakete erledigt</span><strong>{top.progress.done} / {top.progress.total}</strong><Meter value={pct(top.progress.done, top.progress.total)} tone="done" /></div>
          <div><span>Agentenläufe</span><strong>{top.usage.runs} / {top.limits.maxRuns ?? "–"}</strong><Meter value={pct(top.usage.runs, top.limits.maxRuns)} /></div>
          <div><span>Budget</span><strong>{costLabel(top.usage, top.limits.maxCostEur)}</strong><Meter value={pct(top.usage.costEur, top.limits.maxCostEur)} /></div>
        </div>
        <div className="sprint-teaser-next" data-mine={mine}>
          <div><span className="sprint-eyebrow">{mine ? "DEINE ENTSCHEIDUNG" + (top.pending?.packageId ? " · " + top.pending.packageId : "") : top.pending ? pendingTitle[top.pending.kind].toUpperCase() : "AKTUELL"}</span>
            <p className="sprint-clamp" title={top.pending?.text}>{top.pending?.text || "Das Team arbeitet an den nächsten Paketen."}</p></div>
          <Link className="sprint-button" href={"/dashboard/tasks/sprints/" + top.orderId}>Control Center öffnen →</Link>
        </div>
        <div className="sprint-teaser-foot">
          {moreWaiting > 0 ? <Link href="/dashboard/tasks/sprints?filter=waiting">+{moreWaiting} {moreWaiting === 1 ? "weiterer Sprint wartet" : "weitere warten"} auf dich →</Link> : <span />}
          {top.nextAction && <span className="sprint-scheduled">◷ Nächste geplante Aktion: {top.nextAction.title} · {when(top.nextAction.notBefore)}</span>}
        </div>
      </div>
    </article>}
  </section>;
}
