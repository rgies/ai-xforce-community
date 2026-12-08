"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {scheduleLabel,runsPerMonth,type N8nProcess} from "@/lib/n8n-processes";
import "./processes-panel.css";

type Cost={state:"loading"}|{state:"none"}|{state:"error";message:string}|{state:"done";perRun:number;runs:number;partial:boolean};
const usd=(v:number)=>new Intl.NumberFormat("de-DE",{style:"currency",currency:"USD",maximumFractionDigits:v<1?4:2}).format(v);
const when=(v:string)=>{const t=Date.parse(v);return Number.isFinite(t)?new Date(t).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"";};
const statusLabel:Record<string,string>={success:"erfolgreich",error:"Fehler",crashed:"abgebrochen",running:"läuft",waiting:"wartet",canceled:"abgebrochen"};

async function post(body:object){
  const res=await fetch("/api/workforce/processes",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store"});
  const value=await res.json().catch(()=>null);
  if(!res.ok)throw Error(value?.error||"Prozesse nicht verfügbar.");
  return value;
}

export function ProcessesPanel(){
  const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
  const [processes,setProcesses]=useState<N8nProcess[]|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState<string|null>(null);
  const [error,setError]=useState(""),[notice,setNotice]=useState(""),[costs,setCosts]=useState<Record<string,Cost>>({});
  const sequence=useRef(0),lastAttempt=useRef(0),blocked=useRef(false);
  blocked.current=!!busy||confirmationOpen||Object.values(costs).some(c=>c.state==="loading");

  const load=useCallback(async()=>{
    const seq=++sequence.current;lastAttempt.current=Date.now();setLoading(true);setError("");
    try{const v=await post({action:"list"});if(seq===sequence.current)setProcesses(v.processes);}
    catch(e){if(seq===sequence.current)setError(e instanceof Error?e.message:"Prozesse nicht verfügbar.");}
    finally{if(seq===sequence.current)setLoading(false);}
  },[]);
  useEffect(()=>{void load();
    const onVisible=()=>{if(shouldAutoSync({now:Date.now(),lastAttempt:lastAttempt.current,visible:document.visibilityState==="visible",blocked:blocked.current}))void load();};
    document.addEventListener("visibilitychange",onVisible);return()=>{++sequence.current;document.removeEventListener("visibilitychange",onVisible);};
  },[load]);

  async function toggle(p:N8nProcess){
    const action=p.active?"deactivate":"activate";
    setBusy(p.workflowId);setError("");setNotice("");
    try{await post({action,workflowId:p.workflowId});setNotice(p.name+(action==="activate"?" ist wieder aktiv.":" ist deaktiviert."));}
    catch(e){setError(e instanceof Error?e.message:"Schaltung nicht bestätigt.");}
    finally{setBusy(null);}
    await load();
  }
  function askToggle(p:N8nProcess){
    const off=p.active;
    const extra=[p.alsoSubworkflow?"Dieser Workflow wird auch als Unterprozess von anderen Workflows aufgerufen. Diese Aufrufe schlagen fehl, solange er deaktiviert ist.":"",
      p.otherTriggers.length?"Er hat weitere Auslöser ("+p.otherTriggers.join(", ")+"), die ebenfalls stoppen.":""].filter(Boolean);
    confirmAction({title:off?p.name+" deaktivieren?":p.name+" aktivieren?",confirmLabel:off?"Deaktivieren":"Aktivieren",danger:off,
      description:off?<><p>Der Zeitplan ({p.schedules.map(scheduleLabel).join("; ")}) läuft nicht mehr, bis du den Prozess wieder aktivierst.</p>{extra.map(t=><p key={t} className="error">{t}</p>)}<p className="muted">Beim Aktivieren wird genau die jetzt laufende Version wieder veröffentlicht.</p></>
        :<p>Die zuletzt im Portal deaktivierte Version wird wieder veröffentlicht; der Zeitplan läuft ab sofort.</p>,
      onConfirm:()=>void toggle(p)});
  }
  async function estimate(p:N8nProcess){
    if(!p.successIds.length){setCosts(c=>({...c,[p.workflowId]:{state:"none"}}));return;}
    setCosts(c=>({...c,[p.workflowId]:{state:"loading"}}));
    const values:number[]=[];let partial=false;
    try{
      for(const id of p.successIds){
        const res=await fetch("/api/workforce/network-activity?view=cost&executionId="+encodeURIComponent(id),{cache:"no-store"});
        const v=await res.json().catch(()=>null);
        if(!res.ok)throw Error(v?.error||"Kosten momentan nicht verfügbar.");
        if(typeof v?.costUsd==="number"){values.push(v.costUsd);if(v.quality!=="exact"||v.coverageComplete!==true)partial=true;}
      }
      setCosts(c=>({...c,[p.workflowId]:values.length?{state:"done",perRun:values.reduce((a,b)=>a+b,0)/values.length,runs:values.length,partial}:{state:"none"}}));
    }catch(e){setCosts(c=>({...c,[p.workflowId]:{state:"error",message:e instanceof Error?e.message:"Kosten momentan nicht verfügbar."}}));}
  }

  const list=processes??[];
  const active=list.filter(p=>p.active).length;
  return <div className="processes stack">
    {error&&<p className="error" role="alert">{error} <button type="button" className="processes-link" onClick={()=>void load()}>Erneut versuchen</button></p>}
    {notice&&<p className="success" role="status">{notice}</p>}
    {loading&&!processes&&<div className="panel" role="status">Prozesse werden aus n8n gelesen …</div>}
    {processes&&<p className="muted">{list.length} zeitgesteuerte Prozesse · {active} aktiv · {list.length-active} inaktiv</p>}
    {processes&&!list.length&&<div className="panel muted">Keine zeitgesteuerten Workflows gefunden.</div>}
    <ul className="processes-list">{list.map(p=>{const cost=costs[p.workflowId],perMonth=runsPerMonth(p.schedules);return <li key={p.workflowId} className={"panel processes-item"+(p.active?"":" inactive")}>
      <div className="processes-head">
        <div><h2 title={p.name}>{p.name}</h2>{p.description&&<p className="muted processes-desc" title={p.description}>{p.description}</p>}</div>
        <span className={"processes-state "+(p.active?"on":"off")}>{p.active?"Aktiv":"Inaktiv"}</span>
      </div>
      <div className="processes-chips">{p.schedules.map((s,i)=><small key={i}>{scheduleLabel(s)}</small>)}{p.timezone&&<small>{p.timezone}</small>}{p.alsoSubworkflow&&<small className="warn">auch Unterprozess</small>}{p.otherTriggers.map(t=><small key={t} className="warn">{t}</small>)}</div>
      <p className="muted processes-meta">{p.lastRun?"Letzter gespeicherter Lauf: "+when(p.lastRun.startedAt)+" · "+(statusLabel[p.lastRun.status]??p.lastRun.status):p.executionsKnown?"Keine gespeicherten Läufe":"Läufe nicht abrufbar"}{p.errors7d?" · "+p.errors7d+" Fehler in 7 Tagen":""}</p>
      <p className="processes-cost">{!cost?null:cost.state==="loading"?"Kosten werden ermittelt …":cost.state==="none"?"Kosten nicht erfasst: n8n speichert erfolgreiche Läufe dieses Prozesses nicht.":cost.state==="error"?cost.message:
        <>{cost.partial?"≈ ":""}{usd(cost.perRun)} pro Lauf (Ø aus {cost.runs} {cost.runs===1?"Lauf":"Läufen"}){perMonth!==null&&p.active?" · Hochrechnung ≈ "+usd(cost.perRun*perMonth)+" pro Monat":""}</>}</p>
      <div className="processes-actions">
        <button type="button" className={p.active?"secondary processes-off":""} disabled={!!busy||loading} onClick={()=>askToggle(p)}>{busy===p.workflowId?"Wird geschaltet …":p.active?"Deaktivieren":"Aktivieren"}</button>
        <button type="button" className="secondary" disabled={cost?.state==="loading"||Object.values(costs).some(c=>c.state==="loading")} onClick={()=>void estimate(p)}>Kosten ermitteln</button>
      </div>
    </li>;})}</ul>
    {confirmationDialog}
  </div>;
}
