"use client";
import {useState} from "react";
import {AgentAvatar} from "@/components/dashboard-live-network";
import {UserAvatar} from "@/components/user-avatar";
import {portalRoleLabel,type TeamPerson} from "@/lib/team-people-policy";
import type {DashboardAgent} from "@/lib/dashboard-portrait-policy";

type Filter="all"|"person"|"agent";
type Entry={kind:"agent";id:string;name:string;sub:string;agent:DashboardAgent}|{kind:"person";id:string;name:string;sub:string;person:TeamPerson};
const RESULT_LIMIT=5;

/** Team-Editor für große Installationen: Mitglieder als Chips, Hinzufügen nur über die Suche (keine Gesamtliste). */
export function TeamMemberPicker({agents,people,agentIds,personIds,disabled,onChange}:{agents:DashboardAgent[];people:TeamPerson[];agentIds:string[];personIds:string[];disabled:boolean;onChange:(agentIds:string[],personIds:string[])=>void}){
  const [filter,setFilter]=useState<Filter>("all"),[query,setQuery]=useState("");
  const all:Entry[]=[...agents.map(a=>({kind:"agent" as const,id:a.id,name:a.name,sub:a.jobTitle?"KI · "+a.jobTitle:"KI-Mitarbeiter",agent:a})),...people.map(p=>({kind:"person" as const,id:p.id,name:p.name,sub:portalRoleLabel(p.role),person:p}))]
    .sort((a,b)=>a.name.localeCompare(b.name,"de",{sensitivity:"base"}));
  const isMember=(e:Entry)=>e.kind==="agent"?agentIds.includes(e.id):personIds.includes(e.id);
  const members=all.filter(isMember),shown=members.filter(e=>filter==="all"||e.kind===filter);
  const needle=query.trim().toLowerCase(),hits=needle?all.filter(e=>!isMember(e)&&(e.name+" "+e.sub).toLowerCase().includes(needle)):[];
  function toggle(e:Entry,member:boolean){
    if(e.kind==="agent")onChange(member?[...agentIds,e.id]:agentIds.filter(id=>id!==e.id),personIds);
    else onChange(agentIds,member?[...personIds,e.id]:personIds.filter(id=>id!==e.id));
  }
  const avatar=(e:Entry,size:number)=>e.kind==="agent"?<span className="tw-avatar"><AgentAvatar agent={e.agent} color="var(--color-avatar-bg)"/><span className="tw-ai-badge">KI</span></span>:<UserAvatar userId={e.id} name={e.name} image={e.person.image} size={size}/>;
  return <div className="tmp stack">
    <div className="ts-toolbar"><h3>Teammitglieder <span className="muted">{members.length} · davon {members.filter(e=>e.kind==="agent").length} KI</span></h3>
      <div className="tmp-filter" role="group" aria-label="Mitglieder filtern">{([["all","Alle"],["person","Menschen"],["agent","KI"]] as [Filter,string][]).map(([id,label])=><button type="button" key={id} aria-pressed={filter===id} onClick={()=>setFilter(id)}>{label}</button>)}</div></div>
    <div className="tmp-chips">{shown.map(e=><span className="tmp-chip" key={e.kind+":"+e.id} title={e.sub}>{avatar(e,24)}<span>{e.name}{e.kind==="agent"?" (KI)":""}</span><button type="button" disabled={disabled} aria-label={e.name+" aus dem Team entfernen"} onClick={()=>toggle(e,false)}>×</button></span>)}
      {!shown.length&&<p className="muted">{members.length?"Keine Mitglieder in diesem Filter.":"Noch keine Mitglieder."}</p>}</div>
    <label className="tmp-search">Hinzufügen<input type="search" disabled={disabled} placeholder="Name oder Rolle suchen …" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    {needle&&<div className="tmp-results">{hits.slice(0,RESULT_LIMIT).map(e=><div className="tmp-result" key={e.kind+":"+e.id}>{avatar(e,28)}<span><strong>{e.name}{e.kind==="agent"?" (KI)":""}</strong><small>{e.sub}</small></span><button type="button" className="secondary" disabled={disabled} onClick={()=>toggle(e,true)}>＋ Hinzufügen</button></div>)}
      <p className="muted">{hits.length>RESULT_LIMIT?(hits.length-RESULT_LIMIT)+" weitere Treffer · Suche verfeinern":hits.length?"Alle Treffer angezeigt":"Keine Treffer"}</p></div>}
    {personIds.length>0&&<small className="muted">Menschen erhalten damit die Teamfreigabe wie in der Benutzerverwaltung. Administratoren sehen ohnehin alle Teams.</small>}
  </div>;
}
