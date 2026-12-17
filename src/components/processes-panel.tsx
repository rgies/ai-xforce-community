"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {scheduleLabel,runsPerMonth,type N8nProcess} from "@/lib/n8n-processes";
import {ConfigCardHead,SetupInfo,TablePager,TableToolbar,clampPage,pageSlice,type SectionStatus} from "@/components/system-config-ui";
import "./processes-panel.css";

type Cost={state:"loading"}|{state:"none"}|{state:"error";message:string}|{state:"done";perRun:number;runs:number;partial:boolean};
const usd=(v:number)=>new Intl.NumberFormat("de-DE",{style:"currency",currency:"USD",maximumFractionDigits:v<1?4:2}).format(v);
const when=(v:string)=>{const t=Date.parse(v);return Number.isFinite(t)?new Date(t).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"";};
const capitalize=(v:string)=>v.charAt(0).toUpperCase()+v.slice(1);
const statusLabel:Record<string,string>={success:"erfolgreich",error:"Fehler",crashed:"abgebrochen",running:"läuft",waiting:"wartet",canceled:"abgebrochen"};

async function post(body:object){
  const res=await fetch("/api/workforce/processes",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store"});
  const value=await res.json().catch(()=>null);
  if(!res.ok)throw Error(value?.error||"Prozesse nicht verfügbar.");
  return value;
}

/** System Setup › Prozesse: zeitgesteuerte Workflows anzeigen, ein- und ausschalten, Kosten pro Lauf ermitteln. */
export function ProcessesPanel({onStatus}:{onStatus?:(status:SectionStatus)=>void}){
  const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
  const [processes,setProcesses]=useState<N8nProcess[]|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState<string|null>(null);
  const [error,setError]=useState(""),[notice,setNotice]=useState(""),[costs,setCosts]=useState<Record<string,Cost>>({});
  const [query,setQuery]=useState(""),[filter,setFilter]=useState("all"),[page,setPage]=useState(0);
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
  const active=list.filter(p=>p.active).length,errors=list.reduce((n,p)=>n+(p.errors7d??0),0);
  useEffect(()=>{onStatus?.(processes?{state:"ok",badge:active+" aktiv",detail:(list.length-active)+" inaktiv"+(errors?" · "+errors+" Fehler in 7 Tagen":"")}
    :error?{state:"warn",badge:"Nicht verfügbar",detail:error}:{state:"pending",detail:"Wird geladen…"});},[processes,active,errors,list.length,error,onStatus]);
  const q=query.trim().toLowerCase();
  const visible=list.filter(p=>(!q||p.name.toLowerCase().includes(q)||p.description.toLowerCase().includes(q))&&(filter==="all"||(filter==="active")===p.active));
  const current=clampPage(page,visible.length);
  const anyCostLoading=Object.values(costs).some(c=>c.state==="loading");
  return <div className="processes stack">
    <section className="config-card">
      <ConfigCardHead title="Zeitgesteuerte Prozesse" text={processes?list.length+" Prozesse · "+(list.length-active)+" inaktiv":"Zeitplan, Zustand und Kosten der System-Workflows"}
        aside={processes&&<span className={"config-badge "+(active?"ok":"")}>{active} aktiv</span>}/>
      {error&&<p className="error" role="alert">{error} <button type="button" className="processes-link" onClick={()=>void load()}>Erneut versuchen</button></p>}
      {notice&&<p className="success" role="status">{notice}</p>}
      {loading&&!processes&&<p className="config-note" role="status">Prozesse werden aus n8n gelesen …</p>}
      {processes&&<>
        <TableToolbar query={query} onQuery={v=>{setQuery(v);setPage(0);}} placeholder="Prozess suchen…" filter={filter} onFilter={v=>{setFilter(v);setPage(0);}}
          options={[{value:"all",label:"Alle Status"},{value:"active",label:"Aktiv"},{value:"inactive",label:"Inaktiv"}]}/>
        <div className="setup-table-wrap"><table className="setup-table processes-table">
          <thead><tr><th scope="col">Prozess</th><th scope="col">Zeitplan</th><th scope="col">Letzter Lauf</th><th scope="col">Status</th><th scope="col">Aktionen</th></tr></thead>
          <tbody>{pageSlice(visible,current).map(p=>{const cost=costs[p.workflowId],perMonth=runsPerMonth(p.schedules);return <tr key={p.workflowId} className={p.active?"":"inactive"}>
            <th scope="row"><strong title={p.name}>{p.name}</strong>{p.description&&<small className="processes-desc" title={p.description}>{p.description}</small>}
              {cost&&<small className="processes-cost">{cost.state==="loading"?"Kosten werden ermittelt …":cost.state==="none"?"Kosten nicht erfasst: n8n speichert erfolgreiche Läufe dieses Prozesses nicht.":cost.state==="error"?cost.message:
                <>{cost.partial?"≈ ":""}{usd(cost.perRun)} pro Lauf (Ø aus {cost.runs} {cost.runs===1?"Lauf":"Läufen"}){perMonth!==null&&p.active?" · Hochrechnung ≈ "+usd(cost.perRun*perMonth)+" pro Monat":""}</>}</small>}</th>
            <td data-label="Zeitplan"><span className="processes-schedule">{p.schedules.map(scheduleLabel).map(capitalize).join("; ")}{p.timezone&&<small>{p.timezone}</small>}{p.alsoSubworkflow&&<small className="warn">Auch Unterprozess</small>}{p.otherTriggers.map(t=><small key={t} className="warn">{t}</small>)}</span></td>
            <td data-label="Letzter Lauf"><span className="processes-run">{p.lastRun?<><strong>{when(p.lastRun.startedAt)}</strong><small className={p.lastRun.status==="success"?"ok":p.lastRun.status==="error"||p.lastRun.status==="crashed"?"warn":""}>{p.lastRun.status==="success"?"✓ Erfolgreich":capitalize(statusLabel[p.lastRun.status]??p.lastRun.status)}</small></>
              :<small>{p.executionsKnown?"Keine Läufe gespeichert":"Läufe nicht abrufbar"}</small>}{p.errors7d?<small className="warn">{p.errors7d} Fehler in 7 Tagen</small>:null}</span></td>
            <td data-label="Status"><span className={"config-badge "+(p.active?"ok":"")}>{p.active?"Aktiv":"Inaktiv"}</span></td>
            <td data-label="Aktionen"><div className="setup-actions stacked">
              <button type="button" className="secondary" disabled={cost?.state==="loading"||anyCostLoading} onClick={()=>void estimate(p)}>Kosten</button>
              <button type="button" className={"secondary"+(p.active?" danger":"")} disabled={!!busy||loading} onClick={()=>askToggle(p)}>{busy===p.workflowId?"Wird geschaltet …":p.active?"Deaktivieren":"Aktivieren"}</button>
            </div></td>
          </tr>;})}
          {!visible.length&&<tr><td colSpan={5} className="setup-table-empty">{list.length?"Keine Treffer.":"Keine zeitgesteuerten Workflows gefunden."}</td></tr>}</tbody>
        </table></div>
        {visible.length>0&&<TablePager page={current} total={visible.length} noun="Prozessen" onPage={setPage}/>}
      </>}
    </section>
    <SetupInfo>Ein- und Ausschalten wirkt sofort in n8n. „Kosten“ berechnet den Durchschnitt aus bis zu drei gespeicherten Läufen und rechnet ihn auf einen Monat hoch.</SetupInfo>
    {confirmationDialog}
  </div>;
}
