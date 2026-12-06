"use client";
import {useState} from "react";
import Link from "next/link";
import {AgentAvatar} from "@/components/dashboard-live-network";
import type {DashboardAgent} from "@/lib/dashboard-portrait-policy";
import {agentsForTeam,type PortalTeam} from "@/lib/team-access-policy";
const colors=["#dceafb","#e0f0e6","#faeed2","#ede4f8","#fae3e4","#e0edf2","#fae9d8"];
export function DashboardTeamGrid({agents,teams}:{agents:DashboardAgent[];teams:PortalTeam[]}){
  const [filter,setFilter]=useState("");
  const visible=agentsForTeam(agents,teams,filter);
  return <>
    {teams.length>0&&<label>Team anzeigen<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Alle freigegebenen Agenten</option>{teams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
    {visible.length?<div className="mc-team">{visible.map((a,i)=><Link key={a.id} className="mc-card mc-person" href={"/dashboard/chat?agent="+encodeURIComponent(a.id)}>
      <AgentAvatar agent={a} color={colors[i%colors.length]}/><div className="mc-person-copy"><strong>{a.name}</strong><span className="mc-muted">KI-Mitarbeiter</span></div>
      <div className="mc-person-foot"><span className="mc-ok">Freigegeben</span><span>Chat ↗</span></div></Link>)}</div>:<div className="mc-card mc-muted">Keine Agenten für diese Auswahl verfügbar.</div>}
  </>;
}
