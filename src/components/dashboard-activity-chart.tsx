"use client";
import { useState } from "react";
import type { DashboardDay } from "@/lib/dashboard-data";
export function DashboardActivityChart({ days }: { days: DashboardDay[] }) {
  const [period, setPeriod] = useState(7);
  const selected = days.slice(-period);
  const max = Math.max(1, ...selected.flatMap(d => [d.requests, d.replies]));
  const total = selected.reduce((n, d) => n + d.requests, 0);
  return <section className="mc-card mc-chart">
    <div className="mc-card-head"><h2>Meine Anfragen</h2><select aria-label="Zeitraum" value={period} onChange={e => setPeriod(Number(e.target.value))}>
      <option value={7}>Letzte 7 Tage</option><option value={14}>Letzte 14 Tage</option><option value={30}>Letzte 30 Tage</option>
    </select></div>
    <div className="mc-number">{total.toLocaleString("de-DE")}</div><p className="mc-muted">Eigene Chat-Anfragen · Portal · UTC</p>
    <div className="mc-bars" role="img" aria-label={selected.map(d => d.day+": "+d.requests+" Anfragen, "+d.replies+" Antworten").join("; ")}>
      {selected.map(d => <div className="mc-bar-pair" key={d.day} title={d.day+" · "+d.requests+" Anfragen · "+d.replies+" Antworten"}>
        <div className="mc-bar" style={{height: (d.requests/max*100)+"%"}}/><div className="mc-bar reply" style={{height:(d.replies/max*100)+"%"}}/>
      </div>)}
    </div>
    <div className="mc-days">{selected.map((d,i) => (period===7||i===0||i===selected.length-1||i%(period===14?3:7)===0) ? <span key={d.day}>{d.day.slice(8)}.{d.day.slice(5,7)}.</span>:null)}</div>
    <div className="mc-legend"><span><i/>Anfragen</span><span><i className="reply"/>Antworten</span></div>
    {!total&&!selected.some(d=>d.replies) && <p className="mc-muted">Noch keine Chat-Aktivität in diesem Zeitraum.</p>}
  </section>;
}
