"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { canAccessKnowledge, type KnowledgeAccess } from "@/lib/knowledge-access-policy";
import { knowledgeChangedEvent } from "@/lib/knowledge-graph";
import { ChatMarkdown } from "@/components/chat-markdown";
import { UserAvatar } from "@/components/user-avatar";
import { composeKnowledgeCommand, validRecordId, type KnowledgeAction, type Curation, type KnowledgeHit, type KnowledgeRecord, type ManagementRequest, type ManagementData, type WriteResult, type KnowledgePlan } from "@/lib/knowledge-management";

type Entry = { id:string; action:KnowledgeAction; question:string; answer?:string; error?:string; receipt?:WriteResult; receiptAction?:"capture"|Curation; readOnly?:boolean };
type Mode=Curation|"history";
type CapturePreview={entryId:string;plan:KnowledgePlan};
type Selection={entryId:string;mode:Mode;hits:KnowledgeHit[];record?:KnowledgeRecord;newText?:string;reason:string};
const labels:Record<Mode,string>={revise:"Aktualisieren",archive:"Archivieren",restore:"Wiederherstellen",history:"Versionshistorie"};
const actions:Record<KnowledgeAction,{label:string;placeholder:string;submit:string;hint:string}>={
  ask:{label:"Wissen abfragen",placeholder:"Was möchtest du wissen?",submit:"Fragen",hint:"Lesender Zugriff auf das Company Brain."},
  capture:{label:"Wissen hinzufügen",placeholder:"Welche neue Information soll gespeichert werden?",submit:"Wissen speichern",hint:"Company Brain prüft zuerst, ob die Information bereits vorhanden ist."},
  revise:{label:"Wissen aktualisieren",placeholder:"Was hat sich geändert? Oder gib eine Eintrags-ID ein …",submit:"Änderung prüfen",hint:"Company Brain schlägt eine passende Ergänzung oder Korrektur vor. Eine ID öffnet die manuelle Bearbeitung."},
  archive:{label:"Wissen archivieren",placeholder:"Welchen Eintrag möchtest du archivieren? Stichwort oder ID …",submit:"Eintrag suchen",hint:"Archiviert wird erst nach Auswahl und Bestätigung."},
  restore:{label:"Wiederherstellen",placeholder:"ID des archivierten Eintrags …",submit:"Eintrag laden",hint:"Der Eintrag wird erst nach Bestätigung reaktiviert."},
  history:{label:"Versionshistorie",placeholder:"Stichwort oder Eintrags-ID …",submit:"Eintrag suchen",hint:"Zeigt die bisherigen Versionen eines Eintrags."}
};
const primaryActions=["capture","revise","archive"] as const;
const additionalActions=["restore","history"] as const;
async function request<T>(url:string,body:object):Promise<T>{
  const response=await fetch(url,{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok)throw new Error(typeof data.error==="string"?data.error:"Anfrage fehlgeschlagen.");
  return data as T;
}
const manage=(body:ManagementRequest)=>request<ManagementData>("/api/workforce/knowledge/manage",body);

export function KnowledgeChat({configured,access}:{configured:boolean;access:KnowledgeAccess}){
  const canEdit=canAccessKnowledge(access,"capture");
  const canManage=canAccessKnowledge(access,"archive");
  const [entries,setEntries]=useState<Entry[]>([]);
  const [input,setInput]=useState("");
  const [mode,setMode]=useState<"ask"|"manage">("ask");
  const [managementAction,setManagementAction]=useState<Exclude<KnowledgeAction,"ask">|null>(null);
  const action:KnowledgeAction|null=mode==="ask"||!canEdit?"ask":managementAction;
  const maxInputLength=8000;
  const canSubmit=!!action&&!!input.trim()&&input.length<=maxInputLength&&(action!=="restore"||validRecordId(input.trim()));
  const [sending,setSending]=useState(false);
  const [selection,setSelection]=useState<Selection|null>(null);
  const [selectionError,setSelectionError]=useState("");
  const [preview,setPreview]=useState<CapturePreview|null>(null);
  const controlsDisabled=!configured||sending||!!selection||!!preview;
  const busy=useRef(false);
  const thread=useRef<HTMLDivElement>(null);
  const inputRef=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{if(thread.current)thread.current.scrollTop=thread.current.scrollHeight;},[entries,sending,selection?.record,preview]);
  function update(id:string,patch:Partial<Entry>){setEntries(old=>old.map(item=>item.id===id?{...item,...patch}:item));}
  function finish(){busy.current=false;setSending(false);requestAnimationFrame(()=>inputRef.current?.focus());}
  async function loadRecord(id:string,s:Selection){
    const result=await manage({action:"get",record_id:id});
    if(!("found" in result)||!result.found)throw new Error("Wissenseintrag nicht gefunden.");
    setSelection({...s,record:result,newText:result.text});
  }
  async function ask(event?:FormEvent){
    event?.preventDefault();
    const question=input.trim();
    if(!configured||!action||!canSubmit||busy.current||selection||preview)return;
    busy.current=true;setSending(true);
    const id=crypto.randomUUID();
    setEntries(old=>[...old,{id,question,action}]);setInput("");setSelectionError("");setMode("ask");setManagementAction(null);
    try{
      const command=composeKnowledgeCommand(action,question);
      if(command.kind==="plan"){
        const plan=await manage({action:"plan",query:command.query});
        if(!("decision" in plan))throw new Error("Änderungsvorschlag nicht bestätigt.");
        if(plan.decision==="question"){
          const data=await request<{answer:string}>("/api/workforce/knowledge",{question:command.query});
          if(typeof data.answer!=="string"||!data.answer.trim())throw new Error("Ungültige Antwort.");
          update(id,{answer:data.answer+"\n\nEs wurde kein Wissen geändert.",readOnly:true});
        }else if(plan.decision==="capture"){
          setPreview({entryId:id,plan});
        }else if(plan.decision==="revise"){
          const record=await manage({action:"get",record_id:plan.record_id});
          if(!("found" in record)||!record.found||record.status!=="active"||record.text!==plan.previous_text||record.text===plan.text)throw new Error("Der Wissenseintrag ist nicht eindeutig oder hat sich geändert. Bitte erneut prüfen.");
          update(id,{answer:plan.message});
          setSelection({entryId:id,mode:"revise",hits:[],record,newText:plan.text,reason:"Vom Benutzer bestätigte Wissensaktualisierung"});
        }else{
          update(id,{answer:plan.message+"\n\nEs wurde kein Wissen geändert."});
        }
      }else if(command.kind==="find"){
        const s:Selection={entryId:id,mode:command.mode,hits:[],reason:""};
        if(validRecordId(command.query))await loadRecord(command.query,s);
        else if(command.mode==="restore"){
          update(id,{answer:"Bitte gib die ID des archivierten Eintrags an. Die semantische Suche enthält ausschließlich aktive Wissenseinträge."});
        }else{
          const data=await manage({action:"search",query:command.query});
          if(!("results" in data))throw new Error("Suche nicht bestätigt.");
          if(data.results.length===0)update(id,{answer:"Kein eindeutig identifizierbarer aktiver Eintrag gefunden. Es wurde nichts geändert. Präzisiere den Suchbegriff oder verwende die Eintrags-ID. Falls dies neues Wissen ist, wähle „Wissen hinzufügen“."});
          else setSelection({...s,hits:data.results});
        }
      }else{
        const data=await request<{answer:string}>("/api/workforce/knowledge",{question:command.question});
        if(typeof data.answer!=="string"||!data.answer.trim())throw new Error("Ungültige Antwort.");
        update(id,{answer:data.answer,readOnly:true});
      }
    }catch(error){update(id,{error:error instanceof Error?error.message:"Wissensaktion fehlgeschlagen."});}
    finally{finish();}
  }
  async function confirmCapture(){
    if(!preview||busy.current)return;
    const p=preview;
    busy.current=true;setSending(true);
    try{
      const result=await manage({action:"capture",text:p.plan.text,requestId:p.entryId});
      if(!("stored" in result))throw new Error("Speicherung nicht bestätigt.");
      update(p.entryId,{receipt:result,receiptAction:"capture"});
      if(result.stored&&result.created!==false)window.dispatchEvent(new Event(knowledgeChangedEvent));
    }catch(error){update(p.entryId,{error:error instanceof Error?error.message:"Speicherung nicht bestätigt."});}
    finally{setPreview(null);finish();}
  }
  async function choose(id:string){
    if(!selection||busy.current)return;
    busy.current=true;setSending(true);setSelectionError("");
    try{await loadRecord(id,selection);}catch(error){setSelectionError(error instanceof Error?error.message:"Eintrag konnte nicht geladen werden.");}finally{finish();}
  }
  async function confirm(){
    if(!selection?.record||selection.mode==="history"||busy.current)return;
    const s=selection,r=selection.record;
    if(s.reason.trim().length<5||(s.mode==="revise"&&(!s.newText?.trim()||s.newText===r.text||r.status!=="active"))||(s.mode==="archive"&&r.status!=="active")||(s.mode==="restore"&&r.status!=="archived"))return;
    busy.current=true;setSending(true);setSelectionError("");
    try{
      const result=await manage({action:s.mode as Curation,record_id:r.id,expected_version:r.version,reason:s.reason,new_text:s.newText??""});
      if(!("stored" in result))throw new Error("Änderung nicht bestätigt.");
      update(s.entryId,{receipt:result,receiptAction:s.mode as Curation});setSelection(null);
      if(result.stored)window.dispatchEvent(new Event(knowledgeChangedEvent));
    }catch(error){
      // Bei unklarer Ausführung Bestätigung verwerfen; nur über erneuten Abruf neu beginnen.
      update(s.entryId,{error:error instanceof Error?error.message:"Änderung nicht bestätigt. Bitte Eintrag neu laden."});setSelection(null);
    }finally{finish();}
  }
  function closeSelection(){
    if(!selection||busy.current)return;
    update(selection.entryId,{answer:selection.mode==="history"?"Versionshistorie geschlossen.":"Keine Wissensänderung durchgeführt."});
    setSelection(null);setSelectionError("");
  }
  const record=selection?.record;
  const compatible=record&&selection&&(selection.mode==="history"||(selection.mode==="restore"?record.status==="archived":record.status==="active"));
  return <section className="chat-panel knowledge-chat" aria-labelledby="knowledge-chat-title">
    <header className="chat-recipient knowledge-chat-header">
      <span className="knowledge-chat-icon" aria-hidden="true"><svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M7 10 16 4 25 10 22 25 10 27 7 10 16 18 25 10M16 4v14l6 7M10 27l6-9"/>{[[7,10],[16,4],[25,10],[22,25],[10,27],[16,18]].map(([x,y])=><circle key={x+":"+y} cx={x} cy={y} r="2" fill="currentColor" stroke="none"/>)}</svg></span>
      <div className="knowledge-chat-heading"><h2 id="knowledge-chat-title">Frag dein Company Brain</h2><p>Entdecke Antworten oder erweitere dein Unternehmenswissen.</p></div>
      <button type="button" className="secondary chat-refresh" disabled={sending||entries.length===0} onClick={()=>{setEntries([]);setInput("");setMode("ask");setManagementAction(null);setSelection(null);setPreview(null);setSelectionError("");inputRef.current?.focus();}}>+ Neuer Chat</button>
    </header>
    {entries.length>0&&<div className="chat-thread knowledge-chat-thread" role="log" aria-label="Wissenschat" aria-live="polite" ref={thread}>
      {entries.map(item=><div key={item.id} style={{display:"contents"}}>
        <div className="chat-bubble user"><div className="chat-sender"><UserAvatar/>Du · {actions[item.action].label}</div><span className="chat-plain-text">{item.question}</span></div>
        {item.answer&&<div className="chat-bubble agent"><div className="chat-sender">{item.readOnly?"Company Brain · Wissen abgefragt":"Company Brain"}</div><ChatMarkdown text={item.answer}/></div>}
        {item.receipt&&<div className="chat-bubble agent"><div className="chat-sender">Company Brain</div><strong>{item.receiptAction==="archive"?"Wissen archiviert":item.receiptAction==="restore"?"Wissen wiederhergestellt":item.receiptAction==="revise"?"Wissen aktualisiert":item.receipt.created===false?"Eintrag bereits vorhanden":"Wissen gespeichert"}</strong><p>Version {item.receipt.version} · {item.receipt.status==="active"?"Aktiv":"Archiviert"}</p><small style={{overflowWrap:"anywhere"}}>ID: {item.receipt.id}</small>{item.receipt.warning&&<p className="error">{item.receipt.warning}</p>}{item.receipt.status==="active"&&item.receipt.indexed!==true&&<p className={item.receipt.indexed===false?"error":"muted"}>{item.receipt.indexed===false?"Gespeichert, aber noch nicht im Wissensindex verfügbar.":"Indexierung nicht erneut bestätigt."}</p>}</div>}
        {item.error&&<div className="chat-bubble agent"><div className="chat-sender">Company Brain · Aktion nicht bestätigt</div><p className="error" role="alert">{item.error}</p></div>}
      </div>)}
      {preview&&<div className="chat-bubble agent" style={{width:"100%"}}><div className="chat-sender">Company Brain · Änderungsvorschlag</div><strong>Neues Wissen ergänzen</strong><p>{preview.plan.message}</p><div style={{whiteSpace:"pre-wrap",padding:".75rem",border:"1px solid #dfe5ed",borderRadius:8}}>{preview.plan.text}</div><p><small>Bestehende Wissenseinträge werden nicht verändert. Erst nach Bestätigung wird gespeichert.</small></p><div style={{display:"flex",gap:".5rem"}}><button type="button" disabled={sending} onClick={()=>void confirmCapture()}>Wissen speichern</button><button type="button" className="secondary" disabled={sending} onClick={()=>{update(preview.entryId,{answer:"Keine Wissensänderung durchgeführt."});setPreview(null);}}>Abbrechen</button></div></div>}
      {selection&&<div className="chat-bubble agent" style={{width:"100%"}}>
        <div className="chat-sender">Company Brain · {labels[selection.mode]}</div>
        {!record&&<><strong>Welchen Eintrag meinst du?</strong>{selection.hits.map(hit=><div key={hit.id} style={{borderTop:"1px solid #dfe5ed",padding:".75rem 0"}}><div style={{whiteSpace:"pre-wrap"}}>{hit.text}</div><small className="muted">{hit.source||"Quelle unbekannt"} · ID {hit.id}</small><br/><button type="button" className="secondary" disabled={sending} onClick={()=>void choose(hit.id)}>Eintrag auswählen</button></div>)}</>}
        {record&&<>
          <p><strong>Aktueller Eintrag</strong> · Version {record.version} · {record.status==="active"?"Aktiv":"Archiviert"}</p>
          <div style={{whiteSpace:"pre-wrap",background:"#fff",padding:".75rem",borderRadius:8}}>{record.text}</div><small className="muted">ID: {record.id}</small>
          {selection.mode==="history"&&<details open><summary>Versionshistorie (bis zu 50 Versionen)</summary>{record.versions.map((v,i)=><div key={i} style={{borderTop:"1px solid #dfe5ed",padding:".6rem 0"}}><strong>Version {v.version} · {v.change||"Eintrag"}</strong><div style={{whiteSpace:"pre-wrap"}}>{v.text}</div><small>{v.reason} {v.date}</small></div>)}</details>}
          {!compatible&&<p className="error">Diese Aktion ist mit dem aktuellen Status nicht möglich.</p>}
          {compatible&&selection.mode!=="history"&&<div style={{display:"grid",gap:".6rem",marginTop:".8rem"}}>
            {selection.mode==="revise"&&<label>Neuer vollständiger Wissenstext<textarea aria-label="Neuer Wissenstext" maxLength={12000} rows={5} value={selection.newText??""} disabled={sending} onChange={e=>setSelection(old=>old?{...old,newText:e.target.value}:old)}/></label>}
            {selection.mode==="archive"&&<p>Der Eintrag wird aus der aktiven Wissenssuche entfernt. Das Original und die Versionshistorie bleiben erhalten.</p>}
            {selection.mode==="restore"&&<p>Der Eintrag wird wieder in die aktive Wissenssuche aufgenommen.</p>}
            <label>Änderungsgrund<input aria-label="Änderungsgrund" maxLength={2000} value={selection.reason} disabled={sending} onChange={e=>setSelection(old=>old?{...old,reason:e.target.value}:old)} placeholder="Warum soll sich das Wissen ändern?"/></label>
            <button type="button" disabled={sending||selection.reason.trim().length<5||(selection.mode==="revise"&&(!selection.newText?.trim()||selection.newText===record.text))} onClick={()=>void confirm()}>{labels[selection.mode]} bestätigen</button>
          </div>}
        </>}
        {selectionError&&<p className="error" role="alert">{selectionError}</p>}
        <div style={{display:"flex",gap:".5rem",marginTop:".8rem"}}>{record&&selection.hits.length>0&&<button className="secondary" type="button" disabled={sending} onClick={()=>setSelection(old=>old?{...old,record:undefined,newText:undefined,reason:""}:old)}>Zur Trefferliste</button>}<button type="button" className="secondary" disabled={sending} onClick={closeSelection}>{selection.mode==="history"?"Schließen":"Abbrechen"}</button></div>
      </div>}
      {sending&&<div className="chat-thinking" role="status"><span className="chat-thinking-orb" aria-hidden="true"><span>✦</span></span><span className="chat-thinking-copy"><span className="chat-thinking-title">Company Brain arbeitet</span><span className="chat-thinking-subtitle">Deine Wissensanfrage wird bearbeitet.</span></span><span className="chat-thinking-dots" aria-hidden="true"><span/><span/><span/></span></div>}
    </div>}
    {!configured&&<p className="muted" role="status">Die AI-Workforce ist noch nicht verbunden.</p>}
    <form className="chat-composer knowledge-composer" data-mode={mode} onSubmit={ask}>
      <div className="chat-entry"><textarea ref={inputRef} aria-label={action?actions[action].label:"Wissensaktion auswählen"} placeholder={selection||preview?"Bitte zuerst die Wissensaktion abschließen …":action?actions[action].placeholder:"Wähle zuerst eine Wissensaktion …"} value={input} maxLength={maxInputLength} disabled={controlsDisabled||!action} onChange={event=>setInput(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();void ask();}}}/></div>
      <div className="knowledge-mode" role="group" aria-label="Wissensmodus">
        <button type="button" aria-pressed={mode==="ask"} disabled={controlsDisabled} onClick={()=>{setMode("ask");setManagementAction(null);}}>Wissen abfragen</button>
        {canEdit&&<button type="button" aria-pressed={mode==="manage"} disabled={controlsDisabled} onClick={()=>setMode("manage")}>Wissen pflegen</button>}
      </div>
      {canEdit&&mode==="manage"&&<div className="knowledge-actions" role="group" aria-label="Wissensaktion">
        {primaryActions.filter(a=>canAccessKnowledge(access,a)).map(a=><button key={a} type="button" className="secondary" aria-pressed={managementAction===a} disabled={controlsDisabled} onClick={()=>{setManagementAction(a);inputRef.current?.focus();}}>{actions[a].label}</button>)}
        {canManage&&additionalActions.map(a=><button key={a} type="button" className="secondary knowledge-extra" aria-pressed={managementAction===a} disabled={controlsDisabled} onClick={()=>{setManagementAction(a);inputRef.current?.focus();}}>{actions[a].label}</button>)}
      </div>}
      <div className="chat-composer-footer"><span className="chat-hint">{action?actions[action].hint:"Wähle die gewünschte Aktion."}<br/>Enter senden · Shift+Enter Zeilenumbruch{input.length>maxInputLength&&<><br/>Maximal {maxInputLength} Zeichen.</>}{action==="restore"&&input.trim()&&!validRecordId(input.trim())&&<><br/>Bitte eine gültige Eintrags-ID eingeben.</>}</span><button type="submit" disabled={controlsDisabled||!canSubmit}>{sending?"Wird bearbeitet …":action?actions[action].submit:"Aktion wählen"}{!sending&&<span aria-hidden="true"> ↑</span>}</button></div>
    </form>
    <p className="knowledge-chat-note">Fragen werden eigenständig beantwortet. Der Chatverlauf bleibt bis zum Verlassen der Seite erhalten.{canEdit&&" Wissensänderungen sind versioniert."}{canManage&&" Archivierte Einträge kannst du über ihre ID wiederherstellen."}</p>
  </section>;
}
