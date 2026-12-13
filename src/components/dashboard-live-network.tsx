"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { DashboardAgent } from "@/lib/dashboard-portraits";
import { pageOf, AGENTS_PER_PAGE, orbitSpread, teamTooltip, agentChatHref, teamActivitySnapshot } from "@/lib/dashboard-galaxy-policy";
import { useActivity } from "@/components/activity-provider";
import { avatarSrc } from "@/lib/avatar-policy";
// Bis zum internen Chat zwischen Menschen öffnet ein Mensch im Dashboard seine Personalakte unter Teams.
const personFileHref=(personId:string)=>"/dashboard/teams?"+new URLSearchParams({view:"people",person:personId});
import "./dashboard-live-network.css";

const initials=(name:string)=>name.trim().split(/\s+/).slice(0,2).map(s=>s[0]||"").join("").toUpperCase();

export function AgentAvatar({agent,color}:{agent:DashboardAgent;color:string}) {
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[agent.image]);
  return <span className="mc-person-avatar mc-portrait" style={{background:color}}>
    {initials(agent.name)}{agent.image&&!failed&&<img src={agent.image} alt="" referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>}
  </span>;
}
const CX=175,CY=140,R=104;
type Node={id:string;name:string;image?:string;jobTitle?:string;personId?:string};
export function DashboardLiveNetwork({agents:agentList,people,teamName,teamId,teamMission,active=true,morph=false,teamChatEnabled=false,onMemberSelect,onPersonSelect,onTeamEdit}:{agents:DashboardAgent[];people?:{id:string;name:string;image:string|null}[];teamName?:string;teamId?:string;teamMission?:string;active?:boolean;morph?:boolean;teamChatEnabled?:boolean;onMemberSelect?:(agentId:string,teamId?:string)=>void;onPersonSelect?:(personId:string)=>void;onTeamEdit?:(teamId:string)=>void}) {
  // Teams-Ansicht: Menschen des Teams im selben Orbit, alphabetisch mit den KI-Mitarbeitern; KI-Abzeichen wie auf der Teamkarte.
  const humans=people??[],showKind=people!==undefined;
  const agents:Node[]=humans.length?[...agentList,...humans.map(p=>({id:"person:"+p.id,name:p.name,image:avatarSrc(p.id,p.image)??undefined,personId:p.id}))].sort((a,b)=>a.name.localeCompare(b.name,"de",{sensitivity:"base"})):agentList;
  const memberLabel=humans.length?agents.length+" Mitglieder":agents.length+" KI-Mitarbeiter";
  const canEditTeam=!!(onMemberSelect&&onTeamEdit&&teamId&&teamName);
  const id=useId().replace(/:/g,"");
  const root=useRef<HTMLDivElement>(null);
  const {snapshot:globalSnapshot}=useActivity();
  const snapshot=onMemberSelect?{scope:"unavailable" as const,entries:[]}:teamActivitySnapshot(globalSnapshot,teamId);
  const [failed,setFailed]=useState<Record<string,boolean>>({});
  const [page,setPage]=useState(0);
  const [hover,setHover]=useState<string|null>(null);
  const [focus,setFocus]=useState<string|null>(null);
  const highlighted=hover??focus;
  const highlightClass=(id:string)=>highlighted==="team"||highlighted===id?" mc-highlighted":"";
  const {items:shown,index,pageCount}=pageOf(agents,page,AGENTS_PER_PAGE);
  // Reserve room for the working label and, for larger teams, the overflow count.
  const graphHeight=agents.length>shown.length?320:306;
  const keys=shown.map(a=>a.id).join("|");
  useEffect(()=>{
    const el=root.current;
    if(!el||!keys||!active)return;
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame=0,stopped=false,start=performance.now();
    const groups=Array.from(el.querySelectorAll<SVGGElement>("[data-mc-node]"));
    const lines=Array.from(el.querySelectorAll<SVGLineElement>("[data-mc-wire]"));
    const portraits=Array.from(el.querySelectorAll<HTMLElement>("[data-mc-portrait]"));
    const flows=Array.from(el.querySelectorAll<SVGLineElement>("[data-mc-flow]"));
    const draw=(now:number)=>{
      if(stopped)return;
      const t=(now-start)/1000;
      const spread=orbitSpread(t,morph&&!reduced.matches);
      groups.forEach((g,i)=>{
        const angle=-Math.PI/2+2*Math.PI*i/groups.length,phase=i*2.399963;
        const dx=reduced.matches?0:5.7*Math.sin(t*(.64+i*.037)+phase)+1.4*Math.sin(t*.29+phase*1.6);
        const dy=reduced.matches?0:6.7*Math.cos(t*(.76+i*.029)+phase)+1.2*Math.sin(t*.34+phase);
        const x=CX+spread*(R*Math.cos(angle)+dx),y=CY+spread*(R*Math.sin(angle)+dy);
        g.setAttribute("transform", "translate("+x+" "+y+")");
        lines[i]?.setAttribute("x2",String(x));lines[i]?.setAttribute("y2",String(y));
        flows[i]?.setAttribute("x2",String(x));flows[i]?.setAttribute("y2",String(y));
        if(portraits[i]){portraits[i].style.left=(x/350*100)+"%";portraits[i].style.top=(y/graphHeight*100)+"%";}
      });
      if(!document.hidden&&!reduced.matches)frame=requestAnimationFrame(draw);
    };
    const restart=()=>{cancelAnimationFrame(frame);if(!document.hidden)draw(performance.now());};
    restart();
    document.addEventListener("visibilitychange",restart);reduced.addEventListener("change",restart);
    return ()=>{stopped=true;cancelAnimationFrame(frame);document.removeEventListener("visibilitychange",restart);reduced.removeEventListener("change",restart);};
  },[keys,graphHeight,active,morph]);
  const statuses=new Map(snapshot.entries.map(e=>[e.agentId,e.status]));
  const visualStatus=(a:Node)=>a.personId?"":statuses.get(a.id)??(snapshot.scope==="workforce"?"idle":"");
  const working=agents.filter(a=>statuses.get(a.id)==="running").length;
  const waiting=agents.filter(a=>statuses.get(a.id)==="waiting").length;
  const pending=agents.filter(a=>statuses.get(a.id)==="pending").length;
  const statusText=(a:Node)=>statuses.get(a.id)==="running"?(teamId?"Aktiver Team-Schritt":"Arbeitet"):statuses.get(a.id)==="waiting"?"Wartet":statuses.get(a.id)==="pending"?"Eigene Chat-Anfrage offen":snapshot.scope==="workforce"?(teamId?"Kein aktiver Team-Schritt":"Keine laufende Ausführung"):teamId?"Keine bestätigte Team-Ausführung":"Ausführungsstatus nicht verfügbar";
  return <div className="mc-live-wrap">
    <div className="mc-live-graph" data-highlight={highlighted?"true":undefined} ref={root} style={{aspectRatio:"350/"+graphHeight}}>
    <svg className="mc-live-svg" viewBox={"0 0 350 "+graphHeight} aria-label={teamName?`Agenten im Team ${teamName}`:"Netzwerk der freigegebenen Agenten"} role="group">
      <defs><radialGradient id={id+"halo"}><stop stopColor="#f6a355" stopOpacity=".3"/><stop offset="1" stopColor="#f6a355" stopOpacity="0"/></radialGradient><radialGradient id={id+"focus"}><stop stopColor="#ff9a48" stopOpacity=".48"/><stop offset=".58" stopColor="#ff9a48" stopOpacity=".23"/><stop offset="1" stopColor="#ff9a48" stopOpacity="0"/></radialGradient></defs>
      <circle cx={CX} cy={CY} r="105" className="mc-orbit"/><circle cx={CX} cy={CY} r="75" className="mc-orbit" strokeDasharray="3 6"/>
      <circle cx={CX} cy={CY} r="69" fill={"url(#"+id+"halo)"}/>
      {shown.map((a,i)=>{const angle=-Math.PI/2+2*Math.PI*i/shown.length,x=CX+R*Math.cos(angle),y=CY+R*Math.sin(angle);return <line key={a.id} data-mc-wire="" x1={CX} y1={CY} x2={x} y2={y} className={"mc-live-wire "+visualStatus(a)+highlightClass(a.id)}/>;})}
      {shown.map((a,i)=>{const angle=-Math.PI/2+2*Math.PI*i/shown.length,x=CX+R*Math.cos(angle),y=CY+R*Math.sin(angle);return <line key={a.id} data-mc-flow="" x1={CX} y1={CY} x2={x} y2={y} className={"mc-live-flow "+visualStatus(a)+highlightClass(a.id)} aria-hidden="true"/>;})}
      {shown.map((a,i)=>{const angle=-Math.PI/2+2*Math.PI*i/shown.length,x=CX+R*Math.cos(angle),y=CY+R*Math.sin(angle);return <g key={a.id} data-mc-node="" transform={"translate("+x+" "+y+")"} className={"mc-live-node "+visualStatus(a)+(teamId&&visualStatus(a)==="pending"?" scoped-pending":"")+highlightClass(a.id)}>
        <g aria-hidden="true" className="mc-live-focus">
          <circle className="mc-live-focus-halo" r="44" fill={"url(#"+id+"focus)"}/>
          <circle className="mc-live-ring mc-live-ring-primary" r="27"/>
          <circle className="mc-live-ring mc-live-ring-secondary" r="27"/>
          <circle className="mc-live-orbit-track" r="29"/>
          <circle className="mc-live-energy-orbit" r="29"/>
        </g>
        <g className="mc-live-node-portrait">
          <circle r="21.5" fill="#294561" stroke="#90aac5" className="mc-live-outline"/>
          <text y="4" fill="#eef5ff" fontSize="12" fontWeight="700" textAnchor="middle">{initials(a.name)}</text>
        </g>
        <text className="mc-live-name" y="33" fill="#c6d7e8" fontSize="9" textAnchor="middle">{a.name.length>15?a.name.slice(0,14)+"…":a.name}</text>
        {visualStatus(a)==="running"&&<g className="mc-live-work-label" aria-hidden="true"><rect x="-24" y="38" width="48" height="12" rx="6"/><text y="46.4" textAnchor="middle">ARBEITET</text></g>}
      </g>;})}
      {teamName?<g>
        <title>{teamTooltip(teamName,teamMission)}</title><circle cx={CX} cy={CY} r="46" fill="#20364f" stroke="#f7a359" strokeWidth="1.5"/>
        <circle cx={CX} cy={CY} r="40" fill="#ed8b35" fillOpacity=".08" stroke="#f7a359" strokeOpacity=".3"/>
        {(!teamId||onMemberSelect&&!canEditTeam||!onMemberSelect&&!teamChatEnabled)&&<foreignObject x={CX-40} y={CY-30} width="80" height="60"><div className="mc-galaxy-team-core"><strong>{teamName}</strong><small>{memberLabel}</small></div></foreignObject>}
      </g>:<g><circle cx={CX} cy={CY} r="37" fill="#20364f" stroke="#f7a359" strokeWidth="1.5"/><circle cx={CX} cy={CY} r="29" fill="#ed8b35"/>
      <path d="M161 128l28 24m0-24l-28 24" stroke="white" strokeWidth="5" strokeLinecap="round"/><circle cx={CX} cy={CY} r="4.5" fill="white"/>
      <text x={CX} y="190" fill="#f6b16e" textAnchor="middle" fontSize="8" letterSpacing="1.6">XFORCE CORE</text></g>}
    </svg>
    {!onMemberSelect&&teamChatEnabled&&teamId&&teamName&&<a className="mc-galaxy-team-link" style={{left:CX/350*100+"%",top:CY/graphHeight*100+"%"}} href={"/dashboard/chat?team="+encodeURIComponent(teamId)} aria-label={"Team-Chat mit "+teamName+" öffnen"} title={teamTooltip(teamName,teamMission,memberLabel,"Team-Chat öffnen")} onMouseEnter={()=>setHover("team")} onMouseLeave={()=>setHover(null)} onFocus={()=>setFocus("team")} onBlur={()=>setFocus(null)}><strong>{teamName}</strong><small>Team-Chat ↗</small></a>}
    {canEditTeam&&teamId&&teamName&&onTeamEdit&&<button type="button" className="mc-galaxy-team-link mc-galaxy-team-edit" style={{left:CX/350*100+"%",top:CY/graphHeight*100+"%"}} aria-label={"Team bearbeiten: "+teamName} title={teamTooltip(teamName,teamMission,"Team bearbeiten")} onMouseEnter={()=>setHover("team")} onMouseLeave={()=>setHover(null)} onFocus={()=>setFocus("team")} onBlur={()=>setFocus(null)} onClick={()=>onTeamEdit(teamId)}><strong>{teamName}</strong><small>Bearbeiten ↗</small></button>}
    {shown.map((a,i)=>{const angle=-Math.PI/2+2*Math.PI*i/shown.length,x=CX+R*Math.cos(angle),y=CY+R*Math.sin(angle);const Tag=onMemberSelect?"button":"a";const person=a.personId;return <Tag key={a.id} data-mc-portrait="" className={"mc-live-avatar "+visualStatus(a)+highlightClass(a.id)+(person?" mc-live-person":"")} style={{left:x/350*100+"%",top:y/graphHeight*100+"%"}} {...(onMemberSelect?{type:"button" as const,onClick:()=>person&&onPersonSelect?onPersonSelect(person):onMemberSelect(a.id,teamId)}:{href:person?personFileHref(person):agentChatHref(a.id,teamId)})} onMouseEnter={()=>setHover(a.id)} onMouseLeave={()=>setHover(null)} onFocus={()=>setFocus(a.id)} onBlur={()=>setFocus(null)} aria-label={[(onMemberSelect||person?"Profil öffnen: ":"Chat mit ")+a.name,person?"Mensch":humans.length?"KI-Mitarbeiter":undefined,a.jobTitle,...(onMemberSelect||person?[]:[statusText(a)])].filter(Boolean).join(" · ")} title={[a.name,a.jobTitle,...(onMemberSelect||person?[]:[statusText(a)])].filter(Boolean).join(" · ")}>
      {a.image&&!failed[a.id]&&<img src={a.image} alt="" referrerPolicy="no-referrer" onError={()=>setFailed(v=>({...v,[a.id]:true}))}/>}
      {!person&&<span className="mc-live-dot"/>}{!person&&showKind&&<span className="mc-live-ai-badge">KI</span>}
    </Tag>;})}
    </div>
    {pageCount>1&&<div className="mc-galaxy-pager"><button type="button" disabled={index===0} onClick={()=>{setHover(null);setFocus(null);setPage(index-1)}} aria-label="Vorherige Mitglieder">‹</button><span>{humans.length?"Mitglieder":"Agenten"} {index*AGENTS_PER_PAGE+1}–{index*AGENTS_PER_PAGE+shown.length} von {agents.length}</span><button type="button" disabled={index+1>=pageCount} onClick={()=>{setHover(null);setFocus(null);setPage(index+1)}} aria-label="Weitere Agenten">›</button></div>}
    {teamName&&!agents.length&&<div className="mc-live-legend">{onPersonSelect?"Keine Mitglieder in diesem Team":"Keine Agenten in diesem Team"}</div>}
    {!onMemberSelect&&!!agents.length&&<div className="mc-live-legend" aria-live="polite">
      {snapshot.scope==="workforce"?<><span className="mc-live-working">{working} arbeiten</span><span>{teamId?`${pending} eigene Anfragen offen · ${agentList.length-working-pending} ohne aktiven Team-Schritt`:`${waiting} warten · ${agentList.length-working-waiting} ohne laufende Ausführung`}</span></>:snapshot.scope==="personal"?<><span className={pending?"mc-live-pending":""}>{pending} eigene Chat-Anfragen offen</span><span>{teamId?"Team-Ausführungsstatus nicht verfügbar":"Gesamtaktivität nicht verfügbar"}</span></>:<span>Aktivitätsstatus nicht verfügbar</span>}
    </div>}
  </div>;
}
