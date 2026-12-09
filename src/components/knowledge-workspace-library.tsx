"use client";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { parseWorkspacePage, innovationStatusFilters, type InnovationStatusFilter, type WorkspacePage, type WorkspaceView } from "@/lib/knowledge-workspace";
import {brainDialogChangedEvent} from "@/lib/brain-dialog";
import {InnovationEntryEditor} from "@/components/innovation-entry-editor";
import {LearningExperiment,LearningExperimentMetrics} from "@/components/learning-experiment";
import "./knowledge-workspace-library.css";

export const viewLabels: Record<WorkspaceView,string>={innovation:"Ideen",learning:"Learnings",patterns:"Lernmuster",article:"Artikelentwürfe",improvement:"Verbesserungspotenziale",innovation_transfer:"Innovationsimpulse"};
const statuses:Record<string,string>={open:"Offen",in_progress:"In Arbeit",on_hold:"Zurückgestellt",partially_implemented:"Teilweise umgesetzt",done:"Umgesetzt",rejected:"Verworfen",observation:"Beobachtung",hypothesis:"Hypothese",validated:"Validiert",refuted:"Widerlegt",pattern:"Mögliches Muster",possible_duplicate:"Mögliche Dublette",tension:"Möglicher Widerspruch",evidence_gap:"Evidenzlücke",draft:"Interner Entwurf"};
const labels:Record<string,string>={summary:"Zusammenfassung",topics:"Themen",open_questions:"Offene Fragen",observation:"Beobachtung",recommendation:"Empfehlung",source:"Quelle",category:"Kategorie",validation_evidence:"Validierungsnachweis",limitations:"Evidenzgrenzen",next_step:"Nächster Schritt",source_ids:"Learning-Referenzen",review_id:"Review-ID",audience:"Zielgruppe",success_criterion:"Erfolgskriterium",finding_indices:"Befundnummern"};

export function KnowledgeWorkspaceLibrary({view,configured}:{view:WorkspaceView;configured:boolean}){
  const [input,setInput]=useState("");
  const [query,setQuery]=useState("");
  const [offset,setOffset]=useState(0);
  const [statusFilter,setStatusFilter]=useState<InnovationStatusFilter>("active");
  const [revision,setRevision]=useState(0);
  const [experimentRevision,setExperimentRevision]=useState(0);
  const [data,setData]=useState<WorkspacePage|null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const lastRead=useRef(0);
  const editingRef=useRef<string|null>(null);
  const deferredRefresh=useRef(false);
  const [editingId,setEditingId]=useState<string|null>(null);
  const [notice,setNotice]=useState<{message:string;warning:boolean}|null>(null);
  const startEdit=(id:string)=>{if(busy||editingRef.current!==null)return false;editingRef.current=id;setEditingId(id);setNotice(null);return true;};
  const endEdit=(changed:boolean,message?:string,warning=false)=>{editingRef.current=null;setEditingId(null);if(message)setNotice({message,warning});if(changed||deferredRefresh.current){deferredRefresh.current=false;setRevision(n=>n+1);}};
  useEffect(()=>{
    if(!configured)return;
    const controller=new AbortController();
    setBusy(true);setError("");lastRead.current=Date.now();
    const params=new URLSearchParams({view,q:query,offset:String(offset)});
    const filter=view==="innovation"?statusFilter:undefined;
    if(filter!==undefined)params.set("status_filter",filter);
    void (async()=>{
      try{
        const res=await fetch("/api/workforce/knowledge/workspace?"+params,{cache:"no-store",signal:controller.signal});
        const payload:unknown=await res.json();
        if(!res.ok){
          const message=payload&&typeof payload==="object"&&"error" in payload&&typeof payload.error==="string"?payload.error:"Wissensbereich nicht verfügbar.";
          throw new Error(message);
        }
        const parsed=parseWorkspacePage(payload,view,offset,filter);
        if(!parsed)throw new Error("Ungültige Workspace-Daten.");
        if(!controller.signal.aborted){
          if(offset>0&&parsed.total_count<=offset){setData(null);setOffset(Math.max(0,Math.floor((parsed.total_count-1)/10)*10));return;}
          setData(parsed);
        }
      }catch(e){if(!controller.signal.aborted){setData(null);setError(e instanceof Error?e.message:"Wissensbereich nicht verfügbar.");}}
      finally{if(!controller.signal.aborted)setBusy(false);}
    })();
    return ()=>controller.abort();
  },[configured,view,query,offset,revision,statusFilter]);
  useEffect(()=>{
    const refresh=()=>{if(document.visibilityState==="visible"&&Date.now()-lastRead.current>=30000){if(editingRef.current!==null)deferredRefresh.current=true;else setRevision(n=>n+1);}};
    document.addEventListener("visibilitychange",refresh);
    return ()=>document.removeEventListener("visibilitychange",refresh);
  },[]);
  useEffect(()=>{const refresh=(e:Event)=>{if((e as CustomEvent).detail===(view==="innovation"?"innovation":"learning")){if(editingRef.current!==null){deferredRefresh.current=true;return;}setOffset(0);setRevision(n=>n+1);}};window.addEventListener(brainDialogChangedEvent,refresh);return ()=>window.removeEventListener(brainDialogChangedEvent,refresh);},[view]);
  const search=(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();if(editingRef.current!==null)return;setNotice(null);setData(null);setOffset(0);setQuery(input.trim());setRevision(n=>n+1);};
  const changeFilter=(next:InnovationStatusFilter)=>{if(editingRef.current!==null||next===statusFilter)return;setNotice(null);setData(null);setOffset(0);setStatusFilter(next);};
  const page=(next:number)=>{if(editingRef.current!==null)return;setNotice(null);setData(null);setOffset(next);};
  return <section className="kw-library" aria-label={viewLabels[view]}>
    <header><span className="kw-eyebrow">{view==="innovation"?"INNOVATION BRAIN":"LEARNING BRAIN"}</span><h1>{viewLabels[view]}</h1>
    <p>{view==="innovation"?"Gespeicherte Ideen und ihr Umsetzungsstand.":view==="learning"?"Erfahrungen und Erkenntnisse mit Quellen und Evidenzstatus.":view==="patterns"?"Kuratierte Prüfhinweise, keine automatisch validierten Schlussfolgerungen.":"Interne Arbeitsentwürfe – noch nicht freigegeben."}</p></header>
    {!configured?<p>Bitte zuerst AI-Workforce verbinden.</p>:<>
      {view==="improvement"&&<LearningExperimentMetrics revision={experimentRevision}/>}
      {view==="innovation"&&<div className="kw-status-filters" role="group" aria-label="Umsetzungsstatus filtern">{innovationStatusFilters.map(filter=><button key={filter} type="button" aria-pressed={statusFilter===filter} disabled={editingId!==null} onClick={()=>changeFilter(filter)}>{{active:"Aktiv",done:"Abgeschlossen",all:"Alle"}[filter]}</button>)}</div>}
      <form className="kw-search" onSubmit={search}><input aria-label="Suchen" placeholder="Suchen" maxLength={200} value={input} disabled={editingId!==null} onChange={e=>setInput(e.target.value)}/><button type="submit" disabled={busy||editingId!==null}>Suchen</button></form>
      {notice&&<p role="status" className={notice.warning?"kw-error":"kw-idea-notice"}>{notice.message}</p>}
      {busy&&<p role="status">Wird geladen …</p>}
      {error&&<div role="alert" className="kw-error">{error} <button type="button" disabled={editingId!==null} onClick={()=>setRevision(n=>n+1)}>Erneut versuchen</button></div>}
      {data&&<><p className="kw-meta">{data.total_count} {data.total_count===1?"Eintrag":"Einträge"}</p>
        {!data.items.length&&!busy&&<div className="kw-empty">{query?"Keine passenden Einträge gefunden.":view==="innovation"&&statusFilter==="active"?"Keine aktiven Ideen vorhanden.":view==="innovation"&&statusFilter==="done"?"Noch keine abgeschlossenen Ideen vorhanden.":"Noch keine Einträge vorhanden."}</div>}
        <div className="kw-items">{data.items.map(item=><details key={item.id} className="kw-item">
          <summary><span className="kw-title" title={item.title}>{item.title}</span><span className="kw-status">{statuses[item.status]??item.status}</span></summary>
          <div className="kw-detail"><p className="kw-body">{item.body}</p>
          {Object.entries(item.details).filter(([,v])=>Array.isArray(v)?v.length>0:Boolean(v)).map(([k,v])=><div key={k}><strong>{labels[k]??k}</strong><p>{Array.isArray(v)?v.join(" · "):v}</p></div>)}
          {view==="improvement"&&<LearningExperiment proposalId={item.id} onChanged={()=>setExperimentRevision(n=>n+1)}/>}
          {view==="innovation"&&<InnovationEntryEditor id={item.id} status={item.status} disabled={busy||(editingId!==null&&editingId!==item.id)} onStart={()=>startEdit(item.id)} onEnd={endEdit}/>}
          <small>{new Date(item.created_at).toLocaleDateString("de-DE")} · {item.id}</small></div>
        </details>)}</div>
        {data.total_count>10&&<div className="kw-pagination"><button type="button" disabled={busy||editingId!==null||offset===0} onClick={()=>page(Math.max(0,offset-10))}>Zurück</button><span>Seite {Math.floor(offset/10)+1}</span><button type="button" disabled={busy||editingId!==null||offset+10>=data.total_count} onClick={()=>page(offset+10)}>Weiter</button></div>}
      </>}
    </>}
  </section>;
}
