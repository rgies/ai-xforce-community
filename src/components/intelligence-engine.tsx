"use client";
import {useEffect,useId,useRef,useState,type ReactNode} from "react";
import {useActivity} from "./activity-provider";
import {engineView,completionFlash} from "@/lib/intelligence-engine-policy";
import {durationMs,type ExecutionRow} from "@/lib/activity-policy";
import "./intelligence-engine.css";

const states={running:"INTELLIGENCE IN MOTION",waiting:"WAITING FOR INPUT",idle:"READY FOR THE NEXT TASK",unavailable:"ACTIVITY DATA UNAVAILABLE",uncertain:"ACTIVITY STATUS UPDATING",success:"TASK COMPLETED",error:"ATTENTION REQUIRED"};
const statusLabels:Record<ExecutionRow["status"],string>={success:"Erfolgreich",error:"Fehlgeschlagen",crashed:"Abgestürzt",canceled:"Abgebrochen",unknown:"Unbekannt",running:"In Arbeit",waiting:"Wartet",new:"Neu"};
const formatDuration=(ms:number|null)=>{if(ms===null)return "—";if(ms<10000)return (ms/1000).toLocaleString("de-DE",{maximumFractionDigits:1})+" s";const s=Math.floor(ms/1000);return (s>=3600?Math.floor(s/3600)+":":"")+String(Math.floor(s/60)%60).padStart(2,"0")+":"+String(s%60).padStart(2,"0");};
const time=new Intl.DateTimeFormat("de-DE",{hour:"2-digit",minute:"2-digit"});
const inputPaths=["M72 90 H106 L154 136 H196 L214 151","M72 157 H214","M72 224 H106 L154 179 H196 L214 163"];
const outputPaths=["M286 151 L305 136 H346 L394 90 H428","M286 157 H428","M286 163 L305 179 H346 L394 224 H428"];

export function IntelligenceEngine({now,identity}:{now:number;identity:(row:ExecutionRow)=>ReactNode}){
  const {snapshot,work,workError,catalog}=useActivity();
  const mapped=new Map(catalog.filter(w=>w.agentId).map(w=>[w.id,w.agentId!]));
  const ids=new Set(snapshot.entries.map(e=>e.agentId));
  const live=(snapshot.activeExecutions??[]).filter(r=>ids.has(r.workflowId)||mapped.has(r.workflowId)).map(r=>({...r,kind:"agent" as const,agentId:mapped.get(r.workflowId)??r.workflowId}));
  const recent=work?{rows:work.rows.filter(r=>r.kind==="agent"),nextCursor:null,asOf:work.asOf}:null,historyError=workError;
  const view=engineView({...snapshot,activeExecutions:snapshot.activeExecutions===undefined?undefined:live,activeCount:live.length},recent);
  const scope=snapshot.scope==="workforce"?snapshot.revision??"workforce":null;
  const previous=useRef<{scope:string|null;id:string|null;stoppedAt:string|null}>({scope:null,id:null,stoppedAt:null});
  const [flash,setFlash]=useState<{scope:string;id:string;kind:"success"|"error"}|null>(null);
  const root=useRef<HTMLDivElement>(null),svg=useRef<SVGSVGElement>(null);
  const [paused,setPaused]=useState(true);
  const id=useId().replace(/:/g,"");
  const uid=(s:string)=>id+"-"+s;
  const url=(s:string)=>"url(#"+uid(s)+")";
  const href=(s:string)=>"#"+uid(s);
  const latestId=view.latest?.executionId??null,latestAt=view.latest?.stoppedAt??null,latestStatus=view.latest?.status;
  useEffect(()=>{
    const old=previous.current;
    previous.current={scope,id:latestId,stoppedAt:latestAt};
    if(!scope||old.scope!==scope||!latestId||!latestAt||!old.stoppedAt||latestAt<old.stoppedAt){setFlash(null);return;}
    const kind=completionFlash(old.id,view.latest);
    if(!kind)return;
    setFlash({scope,id:latestId,kind});
    const timer=setTimeout(()=>setFlash(null),2800);
    return ()=>clearTimeout(timer);
    // Depend on execution identity and completion metadata, not on polling object identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[scope,latestId,latestAt,latestStatus]);
  useEffect(()=>{
    let visible=true;
    const reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync=()=>setPaused(document.hidden||!visible||reduced.matches);
    const observer=typeof IntersectionObserver!=="undefined"?new IntersectionObserver(entries=>{visible=entries[0]?.isIntersecting??false;sync();}):null;
    if(root.current)observer?.observe(root.current);
    sync();document.addEventListener("visibilitychange",sync);reduced.addEventListener("change",sync);
    return ()=>{observer?.disconnect();document.removeEventListener("visibilitychange",sync);reduced.removeEventListener("change",sync);};
  },[]);
  const mode=view.mode==="idle"&&flash?.scope===scope&&flash?.id===latestId?flash.kind:view.mode;
  useEffect(()=>{
    const el=svg.current;
    if(!el)return;
    if(paused||mode!=="running")el.pauseAnimations?.();else el.unpauseAnimations?.();
  },[paused,mode]);
  const result=view.latest;
  const running=view.current;
  return <div ref={root} className="ie-engine" data-mode={mode} data-paused={paused} data-intensity={view.count>1?"high":"normal"}>
    <div className="ie-heading">INTELLIGENCE ENGINE</div><div className="ie-tagline">From task to impact.</div>
    <svg ref={svg} viewBox="0 0 500 310" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={uid("orange")} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ffbf7b"/><stop offset=".45" stopColor="#f89b41"/><stop offset="1" stopColor="#d8752d"/></linearGradient>
        <linearGradient id={uid("green")} x2="1" y2="1"><stop stopColor="#67ceac"/><stop offset="1" stopColor="#25876e"/></linearGradient>
        <linearGradient id={uid("metal")} x2="1" y2="1"><stop stopColor="#456580"/><stop offset="1" stopColor="#1b3047"/></linearGradient>
        <linearGradient id={uid("side")} x2="1" y2="1"><stop stopColor="#243f59"/><stop offset="1" stopColor="#132338"/></linearGradient>
        <radialGradient id={uid("glow")}><stop stopColor="#ffac60" stopOpacity=".33"/><stop offset="1" stopColor="#ffac60" stopOpacity="0"/></radialGradient>
        <pattern id={uid("grid")} width="21" height="21" patternUnits="userSpaceOnUse"><path d="M21 0H0V21" stroke="#92b1d0" strokeOpacity=".14" fill="none"/></pattern>
        {inputPaths.map((d,i)=><path key={"in"+i} id={uid("in"+i)} d={d}/>)}{outputPaths.map((d,i)=><path key={"out"+i} id={uid("out"+i)} d={d}/>)}
      </defs>
      <g transform="translate(250 203) scale(1 .40) rotate(45)"><rect x="-175" y="-175" width="350" height="350" fill={url("grid")} rx="12"/>{[145,120].map(v=><rect key={v} x={-v} y={-v} width={v*2} height={v*2} fill="none" stroke="#8ba8c3" opacity=".19" rx="14"/>)}</g>
      <circle className="ie-ambient" cx="250" cy="157" r="127" fill={url("glow")}/>
      <g className="ie-svg-label" textAnchor="middle"><text x="46" y="49" fill="#9ebad5">INPUT</text><text x="250" y="35" fill="#fcb372">PROCESSING</text><text x="454" y="49" fill="#8ad9bf">OUTPUT</text></g>
      <g fill="none" strokeWidth="1.5" stroke="#7ea2c3" strokeOpacity=".36">{[0,1,2].flatMap(i=>[<use key={"i"+i} href={href("in"+i)}/>,<use key={"o"+i} href={href("out"+i)}/>])}</g>
      <g fill="none" strokeWidth="2" className="ie-flow"><g stroke="#ffb16c">{inputPaths.map((_,i)=><use key={i} href={href("in"+i)}/>)}</g><g stroke="#72e0ba">{outputPaths.map((_,i)=><use key={i} href={href("out"+i)}/>)}</g></g>
      <g className="ie-packets" fill="#ffc48e">{inputPaths.map((_,i)=><rect key={i} x="-4" y="-3" width="8" height="6" rx="1.5"><animateMotion dur={[2.7,2.3,3.1][i]+"s"} begin={-i+"s"} repeatCount="indefinite" rotate="auto"><mpath href={href("in"+i)}/></animateMotion></rect>)}</g>
      <g className="ie-packets" fill="#86e4c4">{outputPaths.map((_,i)=><circle key={i} r="3"><animateMotion dur={[2.9,2.4,3][i]+"s"} begin={-i+"s"} repeatCount="indefinite"><mpath href={href("out"+i)}/></animateMotion></circle>)}</g>
      <g fill="#283f59" stroke="#698cab">{[64,131,198].map(y=><rect key={y} x="20" y={y} width="52" height="52" rx="10"/>)}</g>
      <g fill="none" stroke="#b7cfe5" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.6"><rect x="37" y="77" width="18" height="25" rx="2"/><path d="M41 84H51M41 90H51M41 96H48"/><path d="M32 144H59V162H46L39 169V162H32Z"/><path d="M38 150H53M38 155H50"/><circle cx="46" cy="224" r="12"/><path d="M46 216V224L52 228"/></g>
      {[90,157,224].map(y=><g key={y}><rect x="428" y={y-26} width="52" height="52" rx="10" fill="#23434b" stroke="#629c98"/><g transform={"translate(454 "+y+")"} fill="none" stroke="#95e5c9" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle r="12"/><path d="M-6 0L-2 4L6 -5"/></g></g>)}
      <g transform="translate(250 189)"><ellipse cx="0" cy="34" rx="101" ry="37" fill="#071624" opacity=".5"/><path d="M-94 0L0 43L94 0V13L0 56L-94 13Z" fill={url("side")} stroke="#6684a0"/><path d="M-94 0L0-43L94 0L0 43Z" fill={url("metal")} stroke="#849fb7"/><path d="M-74-3L0-37L74-3L0 31Z" fill="#233d55" stroke="#6e91af"/><path d="M-94 9L0 52L94 9" stroke="#ffb378" strokeOpacity=".7" fill="none"/><path d="M-80 22L-70 27M-60 31L-50 36M-40 40L-30 45M30 45L40 40M50 36L60 31M70 27L80 22" stroke="#a9c5df" strokeWidth="2" strokeLinecap="round" opacity=".65"/></g>
      <g fill="none"><circle cx="250" cy="157" r="92" stroke="#86a8c9" opacity=".14"/><circle cx="250" cy="157" r="80" stroke="#94b5d5" strokeDasharray="1 9" opacity=".48" className="ie-orbit2"/><circle cx="250" cy="157" r="68" stroke="currentColor" strokeWidth="1.8" strokeDasharray="30 42 5 20" className="ie-orbit" opacity=".85"/><circle cx="250" cy="157" r="54" stroke="currentColor" strokeWidth="1.5" className="ie-pulse"/><circle cx="250" cy="157" r="54" stroke="currentColor" strokeWidth="1.5" className="ie-pulse ie-delay"/></g>
      <g className="ie-core"><circle cx="250" cy="157" r="54" fill="#172c41" stroke="currentColor" strokeWidth="1.4"/><circle cx="250" cy="157" r="46" fill={mode==="success"?url("green"):mode==="error"?"#9d4a49":url("orange")} stroke="currentColor" strokeWidth="1.5"/><circle cx="250" cy="157" r="39" fill="none" stroke="#fff" opacity=".18"/>{mode==="success"?<path d="M229 156L243 171L272 141" fill="none" stroke="#f1fff8" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round"/>:mode==="error"?<g stroke="#fff4ef" strokeWidth="7" strokeLinecap="round"><path d="M250 138V159"/><circle cx="250" cy="175" r=".7"/></g>:<path d="M232 140L268 174M268 140L232 174" fill="none" stroke="#fff9f1" strokeWidth="7.5" strokeLinecap="round"/>}</g>
      <g className="ie-sparkles" fill="#ffb978">{[[202,88],[307,96],[174,211],[325,207]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i%2?2:2.5} className={i%2?"ie-twinkle ie-delay":"ie-twinkle"}/>)}</g>
      <g textAnchor="middle" fontSize="10" fontFamily="Arial,sans-serif"><text x="46" y="270" fill="#a2bdd6">Aufträge</text><text x="250" y="269" fill="currentColor" fontWeight="700" letterSpacing="3">XFORCE CORE</text><text x="454" y="270" fill="#91d9c2">Ergebnisse</text></g>
    </svg>
    <div className="ie-state"><span className="ie-dot"/>{states[mode]}</div>
    <div className="ie-activities">
      <div className="ie-activity"><div className="ie-label">{running?"GERADE AKTIV":"AKTUELLE AKTIVITÄT"}{view.partial?" · AUSSCHNITT":view.count>1?" · "+view.count:""}</div><div className="ie-row">{running?<>{identity(running)}<div className="ie-meta"><span>{statusLabels[running.status]}</span><strong>{formatDuration(durationMs(running,now))}</strong></div></>:<span className="ie-empty">{view.mode==="unavailable"?"Live-Daten nicht verfügbar":view.mode==="uncertain"?"Status wird aktualisiert":"Keine laufende Ausführung"}</span>}</div></div>
      <div className="ie-activity"><div className="ie-label">ZULETZT ABGESCHLOSSEN {recent&&view.mode!=="unavailable"?" · "+time.format(new Date(recent.asOf)):""}</div><div className="ie-row">{result?<>{identity(result)}<div className={"ie-meta ie-result-"+result.status}><span>{statusLabels[result.status]}</span><strong>{formatDuration(durationMs(result,now))}</strong></div></>:<span className="ie-empty">{historyError||view.mode==="unavailable"?"Historie nicht verfügbar":recent?"Keine abgeschlossene Ausführung im Ausschnitt":"Historie wird geladen …"}</span>}</div></div>
    </div>
    <div className="ie-footnote">Symbolische Verarbeitung · Aktivitätsstatus aus vorhandenen Systemdaten</div>
  </div>;
}
