"use client";
import {useEffect,useId,useRef,useState,type CSSProperties} from "react";
import type {DashboardAgent} from "@/lib/dashboard-portraits";
import type {PortalTeam} from "@/lib/team-access-policy";
import {useActivity} from "@/components/activity-provider";
import {DashboardLiveNetwork} from "@/components/dashboard-live-network";
import {GalaxyIgnition} from "@/components/galaxy-ignition";
import {galaxyTeams,galaxySelection,galaxyCounts,galaxyPosition,pageOf,TEAMS_PER_PAGE,teamTooltip,galaxySummary,teamActivitySnapshot,galaxyCoreActivity} from "@/lib/dashboard-galaxy-policy";

const points=[[0,-13],[12,-4],[8,11],[-8,11],[-12,-4],[0,0]];
export function DashboardGalaxy({agents,teams,people=[],status="ready",globalChat=false,teamChatEnabled=false,onMemberSelect,onPersonSelect,onTeamEdit}:{agents:DashboardAgent[];teams:PortalTeam[];people?:{id:string;name:string;image:string|null;teamIds:string[]}[];status?:string;globalChat?:boolean;teamChatEnabled?:boolean;onMemberSelect?:(agentId:string,teamId?:string)=>void;onPersonSelect?:(personId:string)=>void;onTeamEdit?:(teamId:string)=>void}) {
  const humansOf=(teamId?:string)=>teamId&&onPersonSelect?people.filter(p=>p.teamIds.includes(teamId)):[];
  const {snapshot:liveSnapshot}=useActivity();
  const snapshot=onMemberSelect?{scope:"unavailable" as const,entries:[]}:liveSnapshot;
  const canGlobalChat=globalChat&&!onMemberSelect;
  const id=useId().replace(/:/g,"");
  const [selection,setSelection]=useState<string|null>(null);
  const [detailId,setDetailId]=useState<string|null>(null);
  const [page,setPage]=useState(0);
  const [hover,setHover]=useState<string|null>(null);
  const [focus,setFocus]=useState<string|null>(null);
  const highlighted=hover??focus;
  const [hidden,setHidden]=useState(false);
  const [origin,setOrigin]=useState({x:175,y:146});
  const galaxyRef=useRef<HTMLDivElement>(null);
  const backRef=useRef<HTMLButtonElement>(null);
  const triggerRef=useRef<HTMLButtonElement|null>(null);
  const focusBack=useRef(false);
  const groups=galaxyTeams(agents,teams);
  const selected=galaxySelection(groups,selection);
  const detail=groups.find(t=>t.id===detailId);
  const multi=groups.length>1;
  const open=multi&&!!selected;
  const visible=pageOf(groups,page,TEAMS_PER_PAGE);
  const summary=galaxySummary(groups.length,agents,snapshot);
  const core=galaxyCoreActivity(agents,snapshot);
  useEffect(()=>{
    const update=()=>setHidden(document.hidden);
    update();document.addEventListener("visibilitychange",update);
    return()=>document.removeEventListener("visibilitychange",update);
  },[]);
  useEffect(()=>{
    if(open&&focusBack.current){backRef.current?.focus();focusBack.current=false;}
  },[open]);
  function dive(teamId:string,x:number,y:number,trigger:HTMLButtonElement){
    setHover(null);setFocus(null);setOrigin({x,y});setDetailId(teamId);triggerRef.current=trigger;focusBack.current=true;setSelection(teamId);
  }
  function back(){
    setSelection(null);
    // Focus after the galaxy is no longer inert.
    requestAnimationFrame(()=>{if(triggerRef.current?.isConnected)triggerRef.current.focus();else galaxyRef.current?.focus();});
  }
  if(status==="loading")return <div className={"mc-galaxy "+(hidden?"mc-galaxy-paused":"")}><GalaxyIgnition loading count={0} multi={false} graphHeight={320}/></div>;
  if(!multi){
    const members=selected?.agents??agents;
    const ignite=status==="ready"&&members.length>0;
    return <div className={"mc-galaxy mc-ignition-shell "+(hidden?"mc-galaxy-paused":"")}>
      <div className={ignite?"mc-ignition-live":"mc-ignition-content"}><DashboardLiveNetwork key={selected?.id??"core"} agents={members} teamName={selected?.name} people={humansOf(selected?.id)} onPersonSelect={onPersonSelect} teamId={selected?.id} teamMission={selected?.mission} teamChatEnabled={teamChatEnabled} onMemberSelect={onMemberSelect} onTeamEdit={onTeamEdit}/></div>
      {ignite&&<GalaxyIgnition loading={false} count={members.length} multi={false} graphHeight={members.length>10?320:306}/>}
    </div>;
  }
  const style={"--mc-galaxy-dx":((175-origin.x)/350*100)+"%","--mc-galaxy-dy":((146-origin.y)/320*100)+"%","--mc-galaxy-origin-x":(origin.x/350*100)+"%","--mc-galaxy-origin-y":(origin.y/320*100)+"%"} as CSSProperties;
  return <div className={"mc-galaxy mc-ignition-shell "+(hidden?"mc-galaxy-paused":"")} style={style} onKeyDown={e=>{if(e.key==="Escape"&&open){e.preventDefault();back();}}}>
    <div className="mc-galaxy-stage mc-ignition-live">
      <div ref={galaxyRef} tabIndex={-1} inert={open} aria-hidden={open} className={"mc-galaxy-world "+(open?"mc-galaxy-zoomed":"")}>
        <div className="mc-galaxy-graph" data-highlight={highlighted?"true":undefined}>
          <svg viewBox="0 0 350 320" aria-hidden="true">
            <defs><radialGradient id={id+"core"}><stop stopColor="#f3a150" stopOpacity=".33"/><stop offset="1" stopColor="#f3a150" stopOpacity="0"/></radialGradient></defs>
            {Array.from({length:50},(_,i)=><circle key={i} cx={(i*137.29+12)%350} cy={(i*93.71+7)%320} r={i%9===0?1.1:.55} fill="#b9d8f0" opacity={.12+i%4*.06}/>)}
            <ellipse cx="175" cy="146" rx="131" ry="113" className="mc-orbit"/>
            <ellipse cx="175" cy="146" rx="101" ry="79" className="mc-orbit" strokeDasharray="2 7"/>
            {visible.items.map((team,i)=>{
              const {x,y}=galaxyPosition(i,visible.items.length),c=galaxyCounts(team.agents,teamActivitySnapshot(snapshot,team.id));
              const state=c.working?"running":c.waiting?"waiting":c.pending?"pending":"";
              const path="M175 146 Q"+((175+x)/2+(y-146)*.13)+" "+((146+y)/2-(x-175)*.13)+" "+x+" "+y;
              return <g key={team.id} className={"mc-galaxy-connection "+(highlighted==="global"||highlighted===team.id?"mc-highlighted":"")}><path d={path} fill="none" className={"mc-live-wire "+state}/><path d={path} fill="none" className={"mc-live-flow "+state}/></g>;
            })}
            <circle cx="175" cy="146" r="72" fill={"url(#"+id+"core)"}/>
            <g className="mc-galaxy-core-spin"><circle cx="175" cy="146" r="49" fill="none" stroke="#f1ac70" strokeOpacity=".55" strokeDasharray="22 9 2 9"/><circle cx="224" cy="146" r="2.5" fill="#ffc48b"/></g>
            <g className={"mc-galaxy-core-activity "+core.state}>
              {core.state&&<><circle className="mc-galaxy-core-wave" cx="175" cy="146" r="39" fill="none"/><circle className="mc-galaxy-core-wave mc-galaxy-core-wave-second" cx="175" cy="146" r="39" fill="none"/></>}
              <circle className="mc-galaxy-core-ring" cx="175" cy="146" r="36" fill="#20364f" stroke="#f7a359" strokeWidth="1.4"/>
              <circle cx="175" cy="146" r="29" fill="#ed8b35"/>
              <path d="M161 132l28 28m0-28l-28 28" stroke="white" strokeWidth="5" strokeLinecap="round"/>
            </g>
            {core.state&&<text x="175" y="215" textAnchor="middle" fill="#ffd3a1" fontSize="7.5">{core.detail}</text>}
            <text x="175" y={core.state?202:207} textAnchor="middle" fill="#f6b16e" fontSize="8" letterSpacing="1.5">{canGlobalChat?"@ALLE · CHAT ÖFFNEN":"XFORCE CORE"}</text>
          </svg>
          {canGlobalChat&&<a href="/dashboard/chat?team=global" className="mc-galaxy-global-link" title={["@alle · Globalen Team-Chat öffnen",core.label].filter(Boolean).join(" · ")} aria-label={["Globalen Team-Chat mit allen öffnen",core.label].filter(Boolean).join(" · ")} onMouseEnter={()=>setHover("global")} onMouseLeave={()=>setHover(null)} onFocus={()=>setFocus("global")} onBlur={()=>setFocus(null)}/>}
          {visible.items.map((team,i)=>{
            const {x,y}=galaxyPosition(i,visible.items.length),c=galaxyCounts(team.agents,teamActivitySnapshot(snapshot,team.id));
            const state=c.working?"running":c.waiting?"waiting":c.pending?"pending":"";
            const status=c.working?c.working+" aktive Team-Schritte":c.waiting?c.waiting+" warten":c.pending?c.pending+" eigene Anfragen":"Keine bestätigte Team-Ausführung";
            return <button key={team.id} type="button" className={"mc-galaxy-node "+state+(c.pending?" scoped-pending":"")+(highlighted==="global"||highlighted===team.id?" mc-highlighted":"")} style={{left:x/350*100+"%",top:y/320*100+"%"}} title={teamTooltip(team.name,team.mission,team.agents.length+" Agenten · "+status)} aria-label={teamTooltip(team.name,team.mission,status,"Team öffnen")} onMouseEnter={()=>setHover(team.id)} onMouseLeave={()=>setHover(null)} onFocus={()=>setFocus(team.id)} onBlur={()=>setFocus(null)} onClick={e=>dive(team.id,x,y,e.currentTarget)}>
              <svg viewBox="-28 -28 56 56" aria-hidden="true"><circle className="mc-galaxy-wave" r="24" fill="none"/><circle className="mc-galaxy-node-ring" r="21" fill="#1b334a" strokeWidth="1.2"/><circle r="25" fill="none" stroke="currentColor" strokeOpacity=".36" strokeDasharray="2 5"/>
              {points.slice(0,5).map(([dx,dy],j)=><line key={j} x1={0} y1={0} x2={dx} y2={dy} stroke="currentColor" opacity=".55"/>)}
              <path d="M0 -13L12 -4L8 11L-8 11L-12 -4Z" fill="none" stroke="currentColor" opacity=".45"/>
              {points.map(([dx,dy],j)=><circle key={j} cx={dx} cy={dy} r={j===5?3.7:2.2} fill="currentColor"/>)}</svg>
              <strong>{team.name}</strong><small>{team.agents.length} Agenten{humansOf(team.id).length?" · "+humansOf(team.id).length+(humansOf(team.id).length===1?" Mensch":" Menschen"):""}{c.working?" · "+c.working+" aktiv":c.pending?" · "+c.pending+" offen":c.waiting?" · "+c.waiting+" warten":""}</small>
            </button>;
          })}
        </div>
        {visible.pageCount>1&&<div className="mc-galaxy-pager"><button type="button" disabled={visible.index===0} onClick={()=>{setHover(null);setFocus(null);setPage(visible.index-1)}} aria-label="Vorherige Teams">‹</button><span>Teams {visible.index*TEAMS_PER_PAGE+1}–{visible.index*TEAMS_PER_PAGE+visible.items.length} von {groups.length}</span><button type="button" disabled={visible.index+1>=visible.pageCount} onClick={()=>{setHover(null);setFocus(null);setPage(visible.index+1)}} aria-label="Weitere Teams">›</button></div>}
        <div className="mc-live-legend mc-galaxy-summary" aria-live="polite"><span>{summary.teams} · {summary.agents}</span>{!onMemberSelect&&<span className={summary.tone} title={[summary.detail,core.label].filter(Boolean).join(" · ")}>· {summary.activity}</span>}</div>
      </div>
      {detail&&<div className={"mc-galaxy-detail "+(open?"mc-galaxy-enter":"mc-galaxy-exit")} inert={!open} aria-hidden={!open}>
        <DashboardLiveNetwork key={detail.id} agents={detail.agents} teamName={detail.name} people={humansOf(detail.id)} onPersonSelect={onPersonSelect} teamId={detail.id} teamMission={detail.mission} teamChatEnabled={teamChatEnabled} active={open} morph onMemberSelect={onMemberSelect} onTeamEdit={onTeamEdit}/>
      </div>}
    </div>
    {status==="ready"&&<GalaxyIgnition loading={false} count={Math.min(groups.length,TEAMS_PER_PAGE)} multi graphHeight={320}/>}
    {open&&<button ref={backRef} className="mc-galaxy-back" type="button" onClick={back}>‹ Zurück zur Teamübersicht</button>}
  </div>;
}
