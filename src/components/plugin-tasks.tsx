"use client";
import Link from "next/link";
import dynamic from "next/dynamic";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {Glyph} from "@/components/plugin-glyph";
import {INBOX_EVENT} from "@/lib/approval-policy";
import {linkedName,linkedStep,type LinkedStep,type LinkedTask} from "@/lib/plugin-tasks";
import type {AgendaItem,PluginPage} from "@/lib/plugins";
import {taskSprintId,type SprintOrder,type TaskSprint} from "@/lib/sprint-policy";
import type {Task} from "@/lib/task-contract";

/** Das gewohnte Fenster „Neue Aufgabe“; lädt erst beim Abgeben. */
export const HandoverWindow=dynamic(()=>import("@/components/task-workspace").then(m=>m.TaskWorkspace),{ssr:false});

async function call(url:string,body?:object){
  const r=await fetch(url,{cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})}).catch(()=>{throw Error("Keine Verbindung zum Portal.");});
  const d=await r.json().catch(()=>null);if(!r.ok||d?.version!==1)throw Object.assign(Error(typeof d?.error==="string"?d.error:"Nicht bestätigt. Bitte den Stand prüfen."),{status:r.status});
  return d;
}
const tasks=async(body:object):Promise<{task:Task;sprint?:TaskSprint|null}>=>{const d=await call("/api/workforce/tasks",body);if(!d.task)throw Error("Änderung nicht bestätigt.");return d;};
const startTask=(t:Task)=>tasks({action:"start",id:t.id,revision:t.revision});
async function read(id:number):Promise<LinkedTask>{
  try{
    const {task}=await tasks({action:"detail",id});
    if(!task.canManage||task.assigneeType!=="team"||!task.runId||!["running","approval"].includes(task.status))return {task,sprint:null};
    const live=await tasks({action:"teamStatus",id,revision:task.revision}).catch(()=>null);return {task:live?.task??task,sprint:live?.sprint??null};
  }catch(e){if([403,404].includes((e as {status?:number}).status??0))return null;throw e;}
}

export type LinkedTasks={states:Record<number,LinkedTask>;reload:()=>Promise<void>};
/** Stand der abgegebenen Aufgaben einer Seite: beim Öffnen, bei Neuigkeiten aus dem Live-Kanal und, solange jemand arbeitet, alle 20 Sekunden. Abgeschlossene übernimmt das Plugin sofort (`settle`). */
export function useLinkedTasks(page:PluginPage|null,busy:boolean,settle:(item:AgendaItem)=>void):LinkedTasks{
  const [states,setStates]=useState<Record<number,LinkedTask>>({});
  const items=useMemo(()=>(page?.sections??[]).flatMap(s=>s.type==="agenda"?s.items:[]).filter(i=>i.task),[page]),ids=[...new Set(items.map(i=>i.task!.id))].sort((a,b)=>a-b).join();
  const reading=useRef<Promise<void>|null>(null);
  const reload=useCallback(async()=>{
    // Eine laufende Abfrage kann älter sein als der Anlass zum Neuladen.
    await reading.current;if(!ids)return;
    const run=Promise.all(ids.split(",").map(async id=>[Number(id),await read(Number(id)).catch(()=>undefined)] as const)).then(list=>setStates(old=>{const next={...old};for(const [id,s] of list)if(s!==undefined)next[id]=s;return next;}));
    reading.current=run;await run;if(reading.current===run)reading.current=null;
  },[ids]);
  useEffect(()=>{void reload();},[reload]);
  const working=items.some(i=>{const s=states[i.task!.id];return s&&linkedStep(i.task!,s).step==="wait";});
  useEffect(()=>{
    const now=()=>{if(document.visibilityState==="visible")void reload();},timer=working?window.setInterval(now,20000):0;
    window.addEventListener(INBOX_EVENT,now);return()=>{window.clearInterval(timer);window.removeEventListener(INBOX_EVENT,now);};
  },[reload,working]);
  // Jede Aufgabe nur einmal je Seitenaufruf melden: Lehnt das Plugin ab, steht der Grund auf der Seite.
  const told=useRef(new Set<number>());
  useEffect(()=>{
    if(busy)return;const done=items.find(i=>i.task!.action&&!told.current.has(i.task!.id)&&states[i.task!.id]&&linkedStep(i.task!,states[i.task!.id]).step==="settle");
    if(done){told.current.add(done.task!.id);settle(done);}
  },[items,states,busy,settle]);
  return {states,reload};
}

const taskHref=(id:number)=>"/dashboard/tasks?task="+id,sprintHref=(t:Task)=>"/dashboard/tasks/sprints/"+taskSprintId(t.runId);
/** Ziel, Kriterien und erster Schritt eines Team-Sprints; Änderungen am Vorgehen gehören in den Sprint selbst. */
function PlanSummary({task,onOrder}:{task:Task;onOrder:(o:SprintOrder|null)=>void}){
  const [order,setOrder]=useState<SprintOrder|null>(null),[error,setError]=useState("");
  useEffect(()=>{let live=true;call("/api/workforce/sprints?orderId="+taskSprintId(task.runId)).then(d=>{if(!live)return;const o=d.order as SprintOrder;setOrder(o);onOrder(o.pending?.kind==="plan"&&d.canAct===true?o:null);}).catch(e=>live&&setError(e.message));return()=>{live=false;};},[task.runId,onOrder]);
  if(error)return <p className="muted">{error} Bitte den Team-Sprint öffnen.</p>;
  if(!order)return <p className="muted" role="status">Vorgehen wird geladen…</p>;
  const first=order.packages[0],limit=order.limits.maxCostUsd;
  return <div className="plugin-plan">
    {order.goal&&<p><strong>Ziel:</strong> {order.goal}</p>}
    {order.criteria.length>0&&<><strong>Fertig, wenn</strong><ul>{order.criteria.map(k=><li key={k.id}>{k.text}</li>)}</ul></>}
    {first&&<p><strong>{order.approach==="plan"?"Arbeitspakete":"Erster Schritt"}:</strong> {order.approach==="plan"?order.packages.map(p=>p.title+" ("+p.assignee+")").join(" · "):first.title+" ("+first.assignee+")"}</p>}
    {limit!==null&&<p className="muted">Kostenlimit: {limit.toLocaleString("de-DE",{maximumFractionDigits:2})} $</p>}
  </div>;
}
/** Eintrag, der von einer Aufgabe zurück ist: Ergebnis abnehmen oder zurückgeben, Vorgehen freigeben, sonst weiter zur Aufgabe. */
export function LinkedPanel({item,step,linked,reload}:{item:AgendaItem;step:LinkedStep;linked:NonNullable<LinkedTask>;reload:()=>Promise<void>}){
  const [remark,setRemark]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[order,setOrder]=useState<SprintOrder|null>(null);
  const t=linked.task,who=linkedName(item.task!),human=t.assigneeType==="human",base={id:t.id,revision:t.revision};
  const run=async(job:()=>Promise<unknown>)=>{setBusy(true);setError("");try{await job();}catch(e){setError(e instanceof Error?e.message:"Nicht bestätigt.");}finally{await reload().catch(()=>{});setBusy(false);window.dispatchEvent(new Event(INBOX_EVENT));}};
  const accept=()=>run(()=>tasks(human?{action:"work",...base,work:{op:"accept"}}:{action:"complete",...base}));
  // Zurückgeben hält den Auftrag nur an; hier soll die Arbeit gleich weitergehen.
  const reject=()=>run(async()=>{const {task}=await tasks({action:"work",...base,work:{op:"reject",reason:remark.trim()}});setRemark("");if(!human)await startTask(task);});
  const sprint=t.assigneeType==="team"&&!!t.runId;
  return <>
    {error&&<p className="error" role="alert">{error}</p>}
    {step.step==="result"&&<>
      <p><strong>Zu tun:</strong> Ergebnis prüfen</p>
      <div className="chat-markdown plugin-result"><ReactMarkdown remarkPlugins={[remarkGfm]}>{t.result||"Kein Text. Bitte die Aufgabe öffnen."}</ReactMarkdown></div>
      <div className="plugin-agenda-field"><label>Was soll {who} ändern?<textarea rows={2} maxLength={1000} value={remark} placeholder="Nur zum Zurückgeben" onChange={e=>setRemark(e.target.value)}/></label></div>
    </>}
    {step.step==="plan"&&<><p><strong>Zu tun:</strong> Ziel und Vorgehen freigeben</p>{sprint&&<PlanSummary key={t.runId} task={t} onOrder={setOrder}/>}</>}
    {step.step==="open"&&<p><strong>Zu tun:</strong> Aufgabe öffnen und klären, wie es weitergeht.{t.work?.block?.reason&&" "+who+" meldet: "+t.work.block.reason}</p>}
    <div className="plugin-agenda-actions">
      {step.step==="result"&&<><button type="button" disabled={busy} onClick={()=>void accept()}>{busy?"Läuft…":"Abnehmen"}</button><button type="button" className="secondary" disabled={busy||!remark.trim()} title="Erst schreiben, was sich ändern soll" onClick={()=>void reject()}>Zurückgeben</button></>}
      {step.step==="plan"&&order&&<button type="button" disabled={busy} onClick={()=>void run(()=>call("/api/workforce/sprints",{action:"reply",orderId:order.orderId,decision:"approve"}))}>{busy?"Läuft…":order.approach==="plan"?"Plan freigeben":"Ziel freigeben und starten"}</button>}
      <Link className="secondary plugin-go" href={step.step!=="result"&&sprint?sprintHref(t):taskHref(t.id)}>{step.step!=="result"&&sprint?"Team-Sprint öffnen":"Ganze Aufgabe öffnen"}<Glyph name="arrow" size={17}/></Link>
    </div>
  </>;
}
/** Was gerade bei anderen liegt. */
export function HandedOver({list,busy,act}:{list:{item:AgendaItem;state:LinkedStep|null}[];busy:boolean;act:(item:AgendaItem,action:string)=>void}){
  return <div className="plugin-handed"><h3>Abgegeben</h3><p className="muted">Kommt von selbst zurück, sobald das Ergebnis da ist.</p>
    <ul>{list.map(({item,state})=><li key={item.id}>
      <span><Link href={taskHref(item.task!.id)}>{item.task!.title}</Link><small>{[item.title,item.note].filter(Boolean).join(" · ")}</small></span>
      <small className="plugin-handed-state" data-tone={state?.tone}>{state?.text??linkedName(item.task!)}</small>
      {item.actions.map(a=><button key={a.action} type="button" className="secondary small" disabled={busy} onClick={()=>act(item,a.action)}>{a.label}</button>)}
    </li>)}</ul></div>;
}
export {startTask};
