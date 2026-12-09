"use client";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {ChatMarkdown} from "@/components/chat-markdown";
import {UserAvatar} from "@/components/user-avatar";
import {brainDialogChangedEvent,brainUuid,implementationStates,parseBrainDialogRequest,type Brain,type BrainCuration,type BrainDialogResponse,type BrainRecord,type LearningInput} from "@/lib/brain-dialog";
import {sendBrainDialogRequest as request} from "@/lib/brain-dialog-client";
import "./knowledge-map.css";

type Action="ask"|"capture"|"history"|BrainCuration;
type Entry={id:string;question:string;label:string;result?:BrainDialogResponse;message?:string;error?:string};
type Pending={kind:"capture";entryId:string;text:string;title:string;observation:string;source:string;recommendation:string;category:NonNullable<LearningInput["category"]>;evidence:"hypothesis"|"observation"}|{kind:"curate";entryId:string;action:BrainCuration;record:BrainRecord;text:string;reason:string};
const statusLabels:Record<string,string>={hypothesis:"Hypothese",observation:"Beobachtung",validated:"Validiert",refuted:"Widerlegt",active:"Aktiv",archived:"Archiviert",open:"Offen",in_progress:"In Arbeit",on_hold:"Zurückgestellt",partially_implemented:"Teilweise umgesetzt",done:"Umgesetzt",rejected:"Verworfen"};
const curationLabels:Record<BrainCuration,string>={revise:"Idee aktualisieren",archive:"Idee archivieren",restore:"Wiederherstellen",set_implementation_status:"Umsetzungsstand ändern"};
const categoryLabels:Record<NonNullable<LearningInput["category"]>,string>={general:"Allgemein",system:"System",collaboration:"Zusammenarbeit",method:"Methodik",customer:"Kundenarbeit",experiment:"Experiment"};
function RecordDetail({record}:{record:BrainRecord}){
 return <><strong>{record.title}</strong><p className="chat-plain-text">{record.text}</p>
  {record.version&&<p>Version {record.version} · {statusLabels[record.status??""]??record.status} · {statusLabels[record.implementation_status??""]??record.implementation_status}</p>}
  {record.evidence_status&&<p>Evidenz: {statusLabels[record.evidence_status]??record.evidence_status}</p>}
  {record.observation&&<p><strong>Beobachtung:</strong> {record.observation}</p>}
  {record.source&&<p><strong>Quelle:</strong> {record.source}</p>}
  {record.recommendation&&<p><strong>Empfehlung:</strong> {record.recommendation}</p>}
  {record.validation_evidence&&<p><strong>Validierungsbeleg:</strong> {record.validation_evidence}</p>}
  <small style={{overflowWrap:"anywhere"}}>ID: {record.id}</small>
  {record.versions&&<details><summary>Versionshistorie ({record.versions.length})</summary>{record.versions.map(v=><div key={v.version} className="brain-version"><strong>Version {v.version} · {v.change}</strong><p className="chat-plain-text">{v.text}</p><small>{v.reason} · {new Date(v.date).toLocaleDateString("de-DE")}</small></div>)}</details>}
 </>;
}
export function BrainDialog({brain,configured}:{brain:Brain;configured:boolean}){
 const learning=brain==="learning",name=learning?"Learning Brain":"Innovation Brain",term=learning?"Erkenntnisse":"Ideen";
 const [mode,setMode]=useState<"ask"|"manage">("ask"),[action,setAction]=useState<Action>("ask");
 const [input,setInput]=useState(""),[entries,setEntries]=useState<Entry[]>([]),[pending,setPending]=useState<Pending|null>(null),[sending,setSending]=useState(false),[pendingError,setPendingError]=useState("");
 const lock=useRef(false),thread=useRef<HTMLDivElement>(null),inputRef=useRef<HTMLTextAreaElement>(null);
 const actions:Action[]=learning?["capture","history"]:["capture","revise","archive","restore","set_implementation_status","history"];
 const label=(a:Action)=>a==="ask"?term+" abfragen":a==="capture"?learning?"Erkenntnis hinzufügen":"Idee hinzufügen":a==="history"?learning?"Erkenntnis abrufen":"Versionshistorie":curationLabels[a];
 const selected=mode==="ask"?"ask":action==="ask"?"capture":action;
 const idAction=selected!=="ask"&&selected!=="capture";
 const placeholder=selected==="ask"?learning?"Was haben wir gelernt?":"Was möchtest du über unsere Ideen wissen?":selected==="capture"?learning?"Welche Erkenntnis möchtest du festhalten?":"Welche Idee möchtest du festhalten?":"ID des Eintrags …";
 const blocked=!configured||sending||!!pending;
 const canSubmit=!blocked&&!!input.trim()&&(!idAction||brainUuid(input.trim()));
 useEffect(()=>{if(thread.current)thread.current.scrollTop=thread.current.scrollHeight;},[entries,sending,pending?.entryId]);
 const update=(id:string,patch:Partial<Entry>)=>setEntries(old=>old.map(e=>e.id===id?{...e,...patch}:e));
 const finish=()=>{lock.current=false;setSending(false);requestAnimationFrame(()=>inputRef.current?.focus());};
 const begin=()=>{if(lock.current)return false;lock.current=true;setSending(true);return true;};
 async function run(event?:FormEvent){
  event?.preventDefault();
  if(!canSubmit||lock.current)return;
  const value=input.trim(),id=crypto.randomUUID(),a=selected;
  setEntries(old=>[...old,{id,question:value,label:label(a)}]);setInput("");setPendingError("");
  if(a==="capture"){setPending({kind:"capture",entryId:id,text:value,title:value.split("\n")[0].slice(0,200),observation:"",source:"",recommendation:"",category:"general",evidence:"hypothesis"});return;}
  if(!begin())return;
  try{
   const r=await request(a==="ask"?{brain,action:"ask",text:value}:{brain,action:"get",record_id:value});
   if(a==="ask"||a==="history"){update(id,{result:r});return;}
   if(r.action!=="get"||!r.found||!r.record.version){update(id,{message:"Eintrag nicht gefunden. Es wurde nichts verändert."});return;}
   if((a==="restore"&&r.record.status!=="archived")||(a!=="restore"&&r.record.status!=="active")){update(id,{result:r,message:"Die gewählte Aktion ist für diesen Status nicht möglich."});return;}
   setPending({kind:"curate",entryId:id,action:a,record:r.record,text:a==="set_implementation_status"?r.record.implementation_status??"open":r.record.text,reason:""});
  }catch(e){update(id,{error:e instanceof Error?e.message:"Brain-Aktion fehlgeschlagen."});}
  finally{finish();}
 }
 async function confirm(){
  if(!pending||lock.current)return;const p=pending;
  const raw=p.kind==="capture"?{brain,action:"capture",approved:true,request_id:p.entryId,text:p.text,...(learning?{learning:{title:p.title,...(p.observation.trim()?{observation:p.observation}:{}),...(p.source.trim()?{source:p.source}:{}),recommendation:p.recommendation,category:p.category,evidence_status:p.evidence}}:{})}:{brain:"innovation",action:p.action,approved:true,record_id:p.record.id,expected_version:p.record.version,reason:p.reason,text:p.text};
  const parsed=parseBrainDialogRequest(raw);if(!parsed){setPendingError("Bitte vollständige Eingaben und Quellen prüfen.");return;}
  if(!begin())return;setPendingError("");
  try{const r=await request(parsed);if(!("stored" in r)||!r.stored)throw Error("Speicherung nicht bestätigt.");update(p.entryId,{result:r});window.dispatchEvent(new CustomEvent(brainDialogChangedEvent,{detail:brain}));setPending(null);setMode("ask");setAction("ask");}
  catch(e){update(p.entryId,{error:e instanceof Error?e.message:"Speicherung nicht bestätigt."});setPending(null);}
  finally{finish();}
 }
 const cancel=()=>{if(!pending||lock.current)return;update(pending.entryId,{message:"Keine Änderung durchgeführt."});setPending(null);setPendingError("");};
 const editCapture=(patch:Partial<Extract<Pending,{kind:"capture"}>>)=>setPending(p=>p?.kind==="capture"?{...p,...patch}:p);
 const editCuration=(patch:Partial<Extract<Pending,{kind:"curate"}>>)=>setPending(p=>p?.kind==="curate"?{...p,...patch}:p);
 return <section className="chat-panel knowledge-chat" aria-labelledby={"brain-dialog-"+brain}>
  <header className="chat-recipient knowledge-chat-header"><span className="knowledge-chat-icon" aria-hidden="true"><svg viewBox="0 0 32 32" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M7 10 16 4 25 10 22 25 10 27 7 10 16 18 25 10M16 4v14l6 7M10 27l6-9"/>{[[7,10],[16,4],[25,10],[22,25],[10,27],[16,18]].map(([x,y])=><circle key={x+":"+y} cx={x} cy={y} r="2" fill="currentColor" stroke="none"/>)}</svg></span>
   <div className="knowledge-chat-heading"><h2 id={"brain-dialog-"+brain}>Frag dein {name}</h2><p>{learning?"Entdecke Erkenntnisse oder erweitere dein Lerngedächtnis.":"Entdecke Ideen oder erweitere dein Innovationsgedächtnis."}</p></div>
   <button type="button" className="secondary chat-refresh" disabled={sending||!!pending||entries.length===0} onClick={()=>{setEntries([]);setInput("");setMode("ask");setAction("ask");inputRef.current?.focus();}}>+ Neuer Chat</button>
  </header>
  {entries.length>0&&<div className="chat-thread knowledge-chat-thread" role="log" aria-label={name+"-Chat"} aria-live="polite" ref={thread}>
   {entries.map(e=><div key={e.id} style={{display:"contents"}}>
    <div className="chat-bubble user"><div className="chat-sender"><UserAvatar/>Du · {e.label}</div><span className="chat-plain-text">{e.question}</span></div>
    {e.result&&<div className="chat-bubble agent"><div className="chat-sender">{name}</div>
     {"answer" in e.result&&<><ChatMarkdown text={e.result.answer}/>{e.result.sources.length>0&&<details><summary>Quellen ({e.result.sources.length})</summary>{e.result.sources.map(s=><div key={s.id} className="brain-version"><strong>{s.title}</strong><p>{statusLabels[s.status]??s.status}</p><small style={{overflowWrap:"anywhere"}}>{s.id}</small></div>)}</details>}</>}
     {"found" in e.result&&(e.result.found?<RecordDetail record={e.result.record}/>:<p>Eintrag nicht gefunden.</p>)}
     {"stored" in e.result&&<><strong>{e.result.action==="capture"?(e.result.created?learning?"Erkenntnis gespeichert":"Idee gespeichert":"Eintrag bereits vorhanden"):"Änderung gespeichert"}</strong><p style={{overflowWrap:"anywhere"}}>ID: {e.result.id}</p>{e.result.warning&&<p className="error">{e.result.warning}</p>}</>}
    </div>}
    {e.message&&<div className="chat-bubble agent"><div className="chat-sender">{name}</div><p>{e.message}</p></div>}
    {e.error&&<div className="chat-bubble agent"><div className="chat-sender">{name} · Aktion nicht bestätigt</div><p role="alert" className="error">{e.error}</p></div>}
   </div>)}
   {pending&&<div className="chat-bubble agent brain-confirm" style={{width:"100%"}}><div className="chat-sender">{name} · {pending.kind==="capture"?"Vorschau":curationLabels[pending.action]}</div>
    {pending.kind==="capture"?<>
     <strong>{learning?"Neue Erkenntnis ergänzen":"Neue Idee erfassen"}</strong>
     {learning&&<label>Titel<input maxLength={200} value={pending.title} disabled={sending} onChange={e=>editCapture({title:e.target.value})}/></label>}
     <label>{learning?"Erkenntnis":"Originaltext"}<textarea rows={4} maxLength={8000} value={pending.text} disabled={sending} onChange={e=>editCapture({text:e.target.value})}/></label>
     {learning&&<><div className="brain-fields"><label>Evidenzstatus<select value={pending.evidence} disabled={sending} onChange={e=>editCapture({evidence:e.target.value as "observation"|"hypothesis"})}><option value="hypothesis">Hypothese</option><option value="observation">Dokumentierte Beobachtung</option></select></label><label>Kategorie<select value={pending.category} disabled={sending} onChange={e=>editCapture({category:e.target.value as NonNullable<LearningInput["category"]>})}>{Object.entries(categoryLabels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label></div>
      <label>Beobachtung {pending.evidence==="hypothesis"?"(optional)":""}<textarea rows={2} maxLength={12000} value={pending.observation} disabled={sending} onChange={e=>editCapture({observation:e.target.value})}/></label>
      <label>Quelle {pending.evidence==="hypothesis"?"(optional)":""}<input maxLength={800} value={pending.source} disabled={sending} onChange={e=>editCapture({source:e.target.value})} placeholder="Nachvollziehbarer interner Quellenbezug"/></label>
      <label>Empfehlung (optional)<textarea rows={2} maxLength={12000} value={pending.recommendation} disabled={sending} onChange={e=>editCapture({recommendation:e.target.value})}/></label>
      <small>Nur anonymisierte, organisationsweit geeignete Erkenntnisse. Keine Zugangsdaten, personenbezogenen oder vertraulichen Inhalte. Frühere Learnings bleiben unverändert.</small></>}
     {!learning&&<small>Der Originaltext wird gespeichert, die Idee wird im bestehenden Innovation Brain strukturiert. Erst nach Bestätigung erfolgt die Speicherung.</small>}
    </>:<>
     <RecordDetail record={pending.record}/>
     {pending.action==="revise"&&<label>Neuer vollständiger Ideentext<textarea rows={5} maxLength={12000} value={pending.text} disabled={sending} onChange={e=>editCuration({text:e.target.value})}/></label>}
     {pending.action==="set_implementation_status"&&<label>Umsetzungsstand<select value={pending.text} disabled={sending} onChange={e=>editCuration({text:e.target.value})}>{implementationStates.map(v=><option key={v} value={v}>{statusLabels[v]}</option>)}</select></label>}
     <label>Änderungsgrund<input maxLength={2000} value={pending.reason} disabled={sending} onChange={e=>editCuration({reason:e.target.value})}/></label>
     <small>Die bisherige Version bleibt erhalten. Die Änderung erfolgt erst nach Bestätigung.</small>
    </>}
    {pendingError&&<p role="alert" className="error">{pendingError}</p>}
    <div className="brain-confirm-actions"><button type="button" disabled={sending} onClick={()=>void confirm()}>{pending.kind==="capture"?learning?"Erkenntnis speichern":"Idee speichern":"Änderung bestätigen"}</button><button type="button" className="secondary" disabled={sending} onClick={cancel}>Abbrechen</button></div>
   </div>}
   {sending&&<div className="chat-thinking" role="status"><span className="chat-thinking-orb" aria-hidden="true"><span>✦</span></span><span className="chat-thinking-copy"><span className="chat-thinking-title">{name} arbeitet</span><span className="chat-thinking-subtitle">Deine Anfrage wird bearbeitet.</span></span><span className="chat-thinking-dots" aria-hidden="true"><span/><span/><span/></span></div>}
  </div>}
  {!configured&&<p className="muted" role="status">Die AI-Workforce ist noch nicht verbunden.</p>}
  <form className="chat-composer knowledge-composer" data-mode={mode} onSubmit={run}>
   <div className="chat-entry"><textarea ref={inputRef} aria-label={label(selected)} placeholder={pending?"Bitte zuerst die Pflegeaktion abschließen …":placeholder} value={input} maxLength={8000} disabled={blocked} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void run();}}}/></div>
   <div className="knowledge-mode" role="group" aria-label={name+"-Modus"}><button type="button" aria-pressed={mode==="ask"} disabled={blocked} onClick={()=>{setMode("ask");setAction("ask");}}>{term} abfragen</button><button type="button" aria-pressed={mode==="manage"} disabled={blocked} onClick={()=>{setMode("manage");setAction("capture");}}>{term} pflegen</button></div>
   {mode==="manage"&&<div className="knowledge-actions" role="group" aria-label="Pflegeaktion">{actions.map(a=><button key={a} type="button" className="secondary" aria-pressed={selected===a} disabled={blocked} onClick={()=>{setAction(a);inputRef.current?.focus();}}>{label(a)}</button>)}</div>}
   <div className="chat-composer-footer"><span className="chat-hint">{selected==="ask"?"Lesender Zugriff auf das "+name+".":selected==="capture"?"Speichern erst nach deiner Bestätigung.":"Verwende die ID eines Eintrags."}<br/>Enter senden · Shift+Enter Zeilenumbruch</span><button type="submit" disabled={!canSubmit}>{sending?"Wird bearbeitet …":selected==="ask"?"Fragen":selected==="capture"?"Vorschau":"Eintrag laden"}{!sending&&<span aria-hidden="true"> ↑</span>}</button></div>
  </form>
  <p className="knowledge-chat-note">Fragen werden eigenständig beantwortet. Der Chatverlauf bleibt bis zum Verlassen der Seite erhalten. {learning?"Erkenntnisse bleiben mit ihrer Evidenz erhalten; Korrekturen als neue Erkenntnis erfassen.":"Ideenänderungen sind versioniert. Archivierte Ideen kannst du über ihre ID wiederherstellen."}</p>
 </section>;
}
