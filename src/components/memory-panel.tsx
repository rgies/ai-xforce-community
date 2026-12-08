"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {memoryTypes,memoryTypeLabels,MEMORY_TEXT_MAX,MEMORY_QUERY_MAX,type Memory,type MemoryStats,type MemoryType} from "@/lib/agent-memory";
import "./memory-panel.css";

type Draft={text:string;type:MemoryType};
const date=(v:string)=>{if(!v)return "";const d=new Date(v.length===10?v+"T12:00:00":v);return Number.isNaN(d.getTime())?v:d.toLocaleDateString("de-DE");};
const originLabel=(o:string)=>o==="portal"?"Im Portal angelegt":"Aus Gesprächen";

async function call(body:object){
  const res=await fetch("/api/workforce/memory",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store"});
  const value=await res.json().catch(()=>null);
  if(!res.ok)throw Error(value?.error||"Gedächtnis nicht verfügbar.");
  return value;
}

export function MemoryPanel({agentId,agentName,admin}:{agentId:string;agentName:string;admin:boolean}){
  const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
  const [stats,setStats]=useState<MemoryStats|null>(null),[memories,setMemories]=useState<Memory[]>([]);
  const [query,setQuery]=useState(""),[activeQuery,setActiveQuery]=useState("");
  const [create,setCreate]=useState<Draft>({text:"",type:"context"}),[edit,setEdit]=useState<(Draft&{id:string})|null>(null);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const sequence=useRef(0),lastAttempt=useRef(0),blocked=useRef(false);
  blocked.current=busy||confirmationOpen||!!edit||!!create.text.trim();

  const load=useCallback(async(search=activeQuery)=>{
    const seq=++sequence.current;lastAttempt.current=Date.now();setLoading(true);setError("");
    try{
      const [s,m]=await Promise.all([call({action:"stats",agentId}),call(search?{action:"search",agentId,query:search}:{action:"list",agentId})]);
      if(seq!==sequence.current)return;
      setStats(s.stats);setMemories(m.memories);setActiveQuery(search);
    }catch(e){if(seq===sequence.current)setError(e instanceof Error?e.message:"Gedächtnis nicht verfügbar.");}
    finally{if(seq===sequence.current)setLoading(false);}
  },[agentId,activeQuery]);

  useEffect(()=>{setStats(null);setMemories([]);setQuery("");setActiveQuery("");setEdit(null);setCreate({text:"",type:"context"});setNotice("");void load("");},[agentId]);
  useEffect(()=>{
    const onVisible=()=>{if(shouldAutoSync({now:Date.now(),lastAttempt:lastAttempt.current,visible:document.visibilityState==="visible",blocked:blocked.current}))void load();};
    document.addEventListener("visibilitychange",onVisible);return()=>document.removeEventListener("visibilitychange",onVisible);
  },[load]);
  useEffect(()=>()=>{++sequence.current;},[]);

  async function mutate(body:object,done:string,after?:()=>void){
    setBusy(true);setError("");setNotice("");
    try{await call({...body,agentId});after?.();setNotice(done);}
    catch(e){setError(e instanceof Error?e.message:"Änderung nicht bestätigt.");}
    finally{setBusy(false);}
    await load();
  }
  const disabled=busy||loading;
  const own=stats?.own;

  return <div className="memory-panel stack">
    <div className="personnel-section-heading"><h2>Was {agentName} über dich weiß</h2><p className="muted">Langzeiterinnerungen aus euren Gesprächen. Sie sind nur für dich sichtbar und werden dem KI-Mitarbeiter als Kontext mitgegeben, nie als Regel.</p></div>
    {error&&<p className="error" role="alert">{error} <button type="button" className="personnel-link" onClick={()=>void load()}>Erneut versuchen</button></p>}
    {notice&&<p className="success" role="status">{notice}</p>}
    {own&&<section className="memory-metrics" aria-label="Kennzahlen">
      <article><strong>{own.total}</strong><span>Erinnerungen</span></article>
      <article><strong>{own.newLast7Days}</strong><span>Neu in 7 Tagen</span></article>
      <article><strong>{own.expiringSoon}</strong><span>Laufen in 30 Tagen ab</span></article>
      <article><strong>{own.pinned}</strong><span>Angeheftet</span></article>
      <article><strong>{own.openLogs}</strong><span>Gespräche noch nicht ausgewertet</span></article>
      <article><strong>{stats.lastRun?new Date(stats.lastRun).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"–"}</strong><span>Letzter Speicherlauf</span></article>
    </section>}
    {own&&Object.keys(own.byType).length>0&&<div className="personnel-chips">{memoryTypes.filter(t=>own.byType[t]).map(t=><small key={t}>{memoryTypeLabels[t]} · {own.byType[t]}</small>)}</div>}
    {admin&&stats?.global&&<details className="memory-global"><summary>Alle Personen (nur Kennzahlen)</summary><p className="muted">{stats.global.total} Erinnerungen von {stats.global.persons} {stats.global.persons===1?"Person":"Personen"} in {stats.global.teams} {stats.global.teams===1?"Kontext":"Kontexten"} · {stats.global.openLogs} Gespräche noch nicht ausgewertet. Inhalte anderer Personen sind nicht einsehbar.</p></details>}

    <form className="memory-search" onSubmit={e=>{e.preventDefault();void load(query.trim());}}>
      <input type="search" value={query} maxLength={MEMORY_QUERY_MAX} placeholder={"Was weiß "+agentName+" über …"} aria-label="Gedächtnis befragen" onChange={e=>{setQuery(e.target.value);if(!e.target.value&&activeQuery)void load("");}}/>
      <button type="submit" disabled={disabled}>Befragen</button>
    </form>

    <form className="memory-create panel stack" onSubmit={e=>{e.preventDefault();const text=create.text.trim();if(!text)return;void mutate({action:"create",text,memoryType:create.type},"Erinnerung gespeichert.",()=>setCreate({text:"",type:"context"}));}}>
      <label>Neue Erinnerung<textarea rows={2} maxLength={MEMORY_TEXT_MAX} value={create.text} disabled={busy} placeholder="z. B. Ich bevorzuge kurze Antworten mit konkreten nächsten Schritten." onChange={e=>setCreate(c=>({...c,text:e.target.value}))}/></label>
      <div className="memory-row"><label>Art<select value={create.type} disabled={busy} onChange={e=>setCreate(c=>({...c,type:e.target.value as MemoryType}))}>{memoryTypes.map(t=><option key={t} value={t}>{memoryTypeLabels[t]}</option>)}</select></label><button type="submit" disabled={busy||!create.text.trim()}>Hinzufügen</button></div>
    </form>

    <h3>{activeQuery?"Treffer zu „"+activeQuery+"“":"Neueste Erinnerungen"}</h3>
    {loading&&!memories.length&&<p role="status" className="muted">Gedächtnis wird gelesen …</p>}
    {!loading&&!error&&!memories.length&&<p className="muted">{activeQuery?"Keine passenden Erinnerungen.":"Noch keine Erinnerungen. Sie entstehen aus euren Gesprächen oder hier von Hand."}</p>}
    <ul className="memory-list">{memories.map(m=><li key={m.id} className="personnel-capability">
      {edit?.id===m.id?<form className="stack" onSubmit={e=>{e.preventDefault();const text=edit.text.trim();if(!text)return;const body:Record<string,unknown>={action:"update",memoryId:m.id};if(text!==m.text)body.text=text;if(edit.type!==m.type)body.memoryType=edit.type;if(Object.keys(body).length===2){setEdit(null);return;}void mutate(body,"Erinnerung geändert.",()=>setEdit(null));}}>
        <textarea rows={3} maxLength={MEMORY_TEXT_MAX} value={edit.text} disabled={busy} aria-label="Erinnerung" onChange={e=>setEdit(d=>d&&{...d,text:e.target.value})}/>
        <div className="memory-row"><label>Art<select value={edit.type} disabled={busy} onChange={e=>setEdit(d=>d&&{...d,type:e.target.value as MemoryType})}>{memoryTypes.map(t=><option key={t} value={t}>{memoryTypeLabels[t]}</option>)}</select></label>
          <span className="personnel-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>setEdit(null)}>Abbrechen</button><button type="submit" disabled={busy||!edit.text.trim()}>Speichern</button></span></div>
      </form>:<>
        <p className="memory-text">{m.text}</p>
        <div className="personnel-chips"><small>{memoryTypeLabels[m.type]}</small>{m.pinned&&<small className="memory-pinned">Angeheftet</small>}{m.similarity!==undefined&&<small>Relevanz {Math.round(m.similarity*100)} %</small>}<small>{originLabel(m.origin)}</small></div>
        <p className="muted memory-meta">Seit {date(m.createdAt)}{m.updatedAt?" · geändert "+date(m.updatedAt):""} · {m.useCount?m.useCount+"× verwendet"+(m.lastUsedAt?", zuletzt "+date(m.lastUsedAt):""):"noch nicht verwendet"}{m.confirmations?" · "+m.confirmations+"× bestätigt":""} · {m.expiresAt?"gültig bis "+date(m.expiresAt):"kein Ablaufdatum"}</p>
        <div className="personnel-actions">
          <button type="button" className="secondary" disabled={disabled||!!edit} onClick={()=>void mutate({action:"pin",memoryId:m.id,pinned:!m.pinned},m.pinned?"Anheftung gelöst.":"Erinnerung angeheftet.")}>{m.pinned?"Lösen":"Anheften"}</button>
          <button type="button" className="secondary" disabled={disabled||!!edit} onClick={()=>setEdit({id:m.id,text:m.text,type:m.type})}>Bearbeiten</button>
          <button type="button" className="secondary memory-delete" disabled={disabled||!!edit} onClick={()=>confirmAction({title:"Erinnerung löschen?",description:<><p>Die Erinnerung wird endgültig gelöscht. {agentName} kann sie danach nicht mehr verwenden.</p><p className="muted">Sie kann erneut entstehen, wenn das Thema in einem späteren Gespräch wieder vorkommt.</p></>,confirmLabel:"Endgültig löschen",danger:true,onConfirm:()=>void mutate({action:"delete",memoryId:m.id},"Erinnerung gelöscht.")})}>Löschen</button>
        </div>
      </>}
    </li>)}</ul>
    {confirmationDialog}
  </div>;
}
