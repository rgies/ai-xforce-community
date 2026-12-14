"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {memoryTypes,memoryTypeLabels,MEMORY_TEXT_MAX,MEMORY_QUERY_MAX,withPersonName,type Memory,type MemoryStats,type MemoryType} from "@/lib/agent-memory";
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

export function MemoryPanel({agentId,agentName,admin,embedded=false}:{agentId:string;agentName:string;admin:boolean;embedded?:boolean}){
  const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
  const [stats,setStats]=useState<MemoryStats|null>(null),[memories,setMemories]=useState<Memory[]>([]),[personName,setPersonName]=useState("");
  const [query,setQuery]=useState(""),[activeQuery,setActiveQuery]=useState("");
  const [create,setCreate]=useState<Draft>({text:"",type:"context"}),[edit,setEdit]=useState<(Draft&{id:string})|null>(null);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [creating,setCreating]=useState(false),[typeFilter,setTypeFilter]=useState<MemoryType|"">(""),[pinnedOnly,setPinnedOnly]=useState(false),[expiringOnly,setExpiringOnly]=useState(false);
  const sequence=useRef(0),lastAttempt=useRef(0),blocked=useRef(false);
  blocked.current=busy||confirmationOpen||!!edit||!!create.text.trim();

  const load=useCallback(async(search=activeQuery)=>{
    const seq=++sequence.current;lastAttempt.current=Date.now();setLoading(true);setError("");
    try{
      const [s,m]=await Promise.all([call({action:"stats",agentId}),call(search?{action:"search",agentId,query:search}:{action:"list",agentId})]);
      if(seq!==sequence.current)return;
      setStats(s.stats);setMemories(m.memories);setPersonName(typeof m.personName==="string"?m.personName:"");setActiveQuery(search);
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

  const soon=Date.now()+30*864e5;
  const shown=memories.filter(m=>(!typeFilter||m.type===typeFilter)&&(!pinnedOnly||m.pinned)&&(!expiringOnly||!!m.expiresAt&&new Date(m.expiresAt).getTime()<=soon));
  const linkAction=(label:string,onClick:()=>void,danger=false)=><button type="button" className={"memory-action"+(danger?" danger":"")} disabled={disabled||!!edit} onClick={onClick}>{label}</button>;
  return <div className="memory-panel stack">
    {!embedded&&<div className="personnel-section-heading"><div><h2>Was {agentName} für dich gespeichert hat</h2><p className="muted">Persönlicher Kontext wächst aus der Zusammenarbeit. Nur für dich sichtbar und nie eine Regel für {agentName}.</p></div></div>}
    {error&&<p className="error" role="alert">{error} <button type="button" className="personnel-link" onClick={()=>void load()}>Erneut versuchen</button></p>}
    {notice&&<p className="success" role="status">{notice}</p>}
    {own&&<article className="panel dna-card"><div className="dna-card-head"><span className="dna-card-icon" aria-hidden="true">◎</span><div><h3>Persönliches Gedächtnis</h3><small>{embedded?"Was "+agentName+" über dich gespeichert hat":"Nur deine eigenen Erinnerungen"}</small></div></div>
      <section className="memory-metrics" aria-label="Kennzahlen">
        <article><strong>{own.total}</strong><span>Erinnerungen</span></article>
        <article className="accent"><strong>+{own.newLast7Days}</strong><span>Neu · 7 Tage</span></article>
        <article><strong>{own.pinned}</strong><span>Angeheftet</span></article>
        <article><strong>{own.expiringSoon}</strong><span>Läuft aus · 30 Tage</span></article>
      </section>
    </article>}

    <article className="panel dna-card"><div className="dna-card-head"><span className="dna-card-icon" aria-hidden="true">≡</span><div><h3>{embedded?"Meine Erinnerungen bei "+agentName:"Meine Erinnerungen"}</h3><small>Suchen, bearbeiten, anheften und löschen</small></div></div>
      <form className="memory-search" onSubmit={e=>{e.preventDefault();void load(query.trim());}}>
        <input type="search" value={query} maxLength={MEMORY_QUERY_MAX} placeholder={"Was weiß "+agentName+" über …"} aria-label="Gedächtnis semantisch durchsuchen" onChange={e=>{setQuery(e.target.value);if(!e.target.value&&activeQuery)void load("");}}/>
        <button type="submit" className="secondary" disabled={disabled}>Suchen</button>
        <button type="button" className="memory-new" disabled={busy} aria-expanded={creating} onClick={()=>setCreating(v=>!v)}>+ Neu</button>
      </form>
      {creating&&<form className="memory-create stack" onSubmit={e=>{e.preventDefault();const text=create.text.trim();if(!text)return;void mutate({action:"create",text,memoryType:create.type},"Erinnerung gespeichert.",()=>{setCreate({text:"",type:"context"});setCreating(false);});}}>
        <label>Neue Erinnerung<textarea rows={2} maxLength={MEMORY_TEXT_MAX} value={create.text} disabled={busy} autoFocus placeholder="z. B. Ich bevorzuge kurze Antworten mit konkreten nächsten Schritten." onChange={e=>setCreate(c=>({...c,text:e.target.value}))}/></label>
        <div className="memory-row"><label>Art<select value={create.type} disabled={busy} onChange={e=>setCreate(c=>({...c,type:e.target.value as MemoryType}))}>{memoryTypes.map(t=><option key={t} value={t}>{memoryTypeLabels[t]}</option>)}</select></label><span className="personnel-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>{setCreating(false);setCreate({text:"",type:"context"});}}>Abbrechen</button><button type="submit" disabled={busy||!create.text.trim()}>Hinzufügen</button></span></div>
      </form>}
      <div className="memory-filters"><label>Typ<select value={typeFilter} onChange={e=>setTypeFilter(e.target.value as MemoryType|"")}><option value="">Alle Typen</option>{memoryTypes.map(t=><option key={t} value={t}>{memoryTypeLabels[t]}</option>)}</select></label><button type="button" aria-pressed={pinnedOnly} className={pinnedOnly?"on":""} onClick={()=>setPinnedOnly(v=>!v)}>Angeheftet</button><button type="button" aria-pressed={expiringOnly} className={expiringOnly?"on":""} onClick={()=>setExpiringOnly(v=>!v)}>Läuft bald ab</button><span className="muted">{activeQuery?"Treffer zu „"+activeQuery+"“":"Neueste zuerst"}</span></div>
      {loading&&!memories.length&&<p role="status" className="muted">Gedächtnis wird gelesen …</p>}
      {!loading&&!error&&!shown.length&&<p className="muted">{activeQuery||typeFilter||pinnedOnly||expiringOnly?"Keine passenden Erinnerungen.":"Noch keine Erinnerungen. Sie entstehen aus euren Gesprächen oder hier über „+ Neu“."}</p>}
      <ul className="memory-list">{shown.map(m=><li key={m.id} className={"memory-card"+(m.pinned?" pinned":"")}>
        {edit?.id===m.id?<form className="stack" onSubmit={e=>{e.preventDefault();const text=edit.text.trim();if(!text)return;const body:Record<string,unknown>={action:"update",memoryId:m.id};if(text!==m.text)body.text=text;if(edit.type!==m.type)body.memoryType=edit.type;if(Object.keys(body).length===2){setEdit(null);return;}void mutate(body,"Erinnerung geändert.",()=>setEdit(null));}}>
          <textarea rows={3} maxLength={MEMORY_TEXT_MAX} value={edit.text} disabled={busy} aria-label="Erinnerung" onChange={e=>setEdit(d=>d&&{...d,text:e.target.value})}/>
          <div className="memory-row"><label>Art<select value={edit.type} disabled={busy} onChange={e=>setEdit(d=>d&&{...d,type:e.target.value as MemoryType})}>{memoryTypes.map(t=><option key={t} value={t}>{memoryTypeLabels[t]}</option>)}</select></label>
            <span className="personnel-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>setEdit(null)}>Abbrechen</button><button type="submit" disabled={busy||!edit.text.trim()}>Speichern</button></span></div>
        </form>:<>
          <span className={"memory-badge type-"+m.type}>{memoryTypeLabels[m.type]}{m.pinned?" · angeheftet":""}</span>
          <p className="memory-text" title={m.text}>{withPersonName(personName,m.text)}</p>
          <p className="muted memory-meta">{originLabel(m.origin)} · seit {date(m.createdAt)} · {m.useCount?m.useCount+"× verwendet"+(m.lastUsedAt?", zuletzt "+date(m.lastUsedAt):""):"noch nicht verwendet"}{m.similarity!==undefined?" · Relevanz "+Math.round(m.similarity*100)+" %":""} · {m.expiresAt?"gültig bis "+date(m.expiresAt):"kein Ablaufdatum"}</p>
          <div className="memory-actions">{linkAction("Bearbeiten",()=>setEdit({id:m.id,text:m.text,type:m.type}))}<span aria-hidden="true">·</span>{linkAction(m.pinned?"Lösen":"Anheften",()=>void mutate({action:"pin",memoryId:m.id,pinned:!m.pinned},m.pinned?"Anheftung gelöst.":"Erinnerung angeheftet."))}<span aria-hidden="true">·</span>{linkAction("Löschen",()=>confirmAction({title:"Erinnerung löschen?",description:<><p>Die Erinnerung wird endgültig gelöscht. {agentName} kann sie danach nicht mehr verwenden.</p><p className="muted">Sie kann erneut entstehen, wenn das Thema in einem späteren Gespräch wieder vorkommt.</p></>,confirmLabel:"Endgültig löschen",danger:true,onConfirm:()=>void mutate({action:"delete",memoryId:m.id},"Erinnerung gelöscht.")}),true)}</div>
        </>}
      </li>)}</ul>
    </article>
    {own&&admin&&<details className="panel memory-global"><summary>Betriebsstatus (nur Admin, nur Kennzahlen)</summary><p className="muted">{own.openLogs} deiner Gespräche noch nicht ausgewertet · letzter Speicherlauf {stats?.lastRun?new Date(stats.lastRun).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"–"}{stats?.global?" · insgesamt "+stats.global.total+" Erinnerungen von "+stats.global.persons+" "+(stats.global.persons===1?"Person":"Personen")+" in "+stats.global.teams+" "+(stats.global.teams===1?"Kontext":"Kontexten")+", "+stats.global.openLogs+" Gespräche offen":""}. Inhalte anderer Personen sind nicht einsehbar.</p></details>}
    {confirmationDialog}
  </div>;
}

/** Kachel der Übersicht: eigene Erinnerungen und Zuwachs der letzten 7 Tage. */
export function MemoryTile({agentId,agentName,onOpen}:{agentId:string;agentName:string;onOpen:()=>void}){
  const [own,setOwn]=useState<MemoryStats["own"]|null>(null),[failed,setFailed]=useState(false);
  useEffect(()=>{let live=true;setOwn(null);setFailed(false);call({action:"stats",agentId}).then(v=>{if(live)setOwn(v.stats?.own??null);}).catch(()=>{if(live)setFailed(true);});return ()=>{live=false;};},[agentId]);
  return <article className="panel dna-card"><div className="dna-card-head"><span className="dna-card-icon" aria-hidden="true">◌</span><div><h3>Erinnerungen</h3><small>Wächst mit der Zusammenarbeit</small></div><button type="button" className="dna-edit-link" onClick={onOpen}>Ansehen ›</button></div>
    {own?<><strong className="memory-tile-count">{own.total}</strong><small className="muted">Deine Erinnerungen bei {agentName}</small>{own.newLast7Days>0&&<span className="memory-tile-new">+ {own.newLast7Days} in den letzten 7 Tagen</span>}</>:<p className="muted">{failed?"Kennzahlen gerade nicht verfügbar.":"Wird gelesen …"}</p>}
  </article>;
}
