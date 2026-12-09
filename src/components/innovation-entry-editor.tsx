"use client";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {brainUuid,buildInnovationArchive,buildInnovationEntryChange,implementationStates,isClosedImplementationStatus,type BrainRecord,type InnovationEditAction} from "@/lib/brain-dialog";
import {useConfirmAction} from "@/components/confirm-dialog";
import {sendBrainDialogRequest} from "@/lib/brain-dialog-client";

const statusLabels:Record<string,string>={open:"Offen",in_progress:"In Arbeit",on_hold:"Zurückgestellt",partially_implemented:"Teilweise umgesetzt",done:"Umgesetzt",rejected:"Verworfen"};
const label=(action:InnovationEditAction)=>action==="revise"?"Inhalt bearbeiten":"Status ändern";
const currentValue=(r:BrainRecord,action:InnovationEditAction)=>action==="revise"?r.text:r.implementation_status??"";
async function readIdea(id:string){
 const r=await sendBrainDialogRequest({brain:"innovation",action:"get",record_id:id});
 if(r.action!=="get"||!r.found||r.record.id!==id||r.record.status!=="active"||!r.record.version)throw Error("Aktive Idee nicht gefunden. Bitte die Liste aktualisieren.");
 return r.record;
}
export function InnovationEntryEditor({id,status,disabled,onStart,onEnd}:{id:string;status:string;disabled:boolean;onStart:()=>boolean;onEnd:(changed:boolean,message?:string,warning?:boolean)=>void}){
 const {confirmAction,confirmationDialog}=useConfirmAction();
 const [action,setAction]=useState<InnovationEditAction|null>(null);
 const [record,setRecord]=useState<BrainRecord|null>(null);
 const [value,setValue]=useState(""),[reason,setReason]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const [uncertain,setUncertain]=useState(false),[latest,setLatest]=useState<BrainRecord|null>(null);
 const lock=useRef(false);
 useEffect(()=>{
  if(!action||!record||(value===currentValue(record,action)&&!uncertain))return;
  const protect=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};
  window.addEventListener("beforeunload",protect);
  return ()=>window.removeEventListener("beforeunload",protect);
 },[action,record,value,uncertain]);
 if(!brainUuid(id))return null;
 const adopt=(r:BrainRecord,a:InnovationEditAction)=>{setRecord(r);setValue(currentValue(r,a));setLatest(null);setUncertain(false);setError("");};
 const close=(changed=false,message?:string,warning=false)=>{
  setAction(null);setRecord(null);setValue("");setReason("");setError("");setUncertain(false);setLatest(null);
  onEnd(changed,message,warning);
 };
 async function start(a:InnovationEditAction){
  if(disabled||lock.current||!onStart())return;
  lock.current=true;setBusy(true);setAction(a);setError("");setReason(a==="revise"?"Inhalt manuell überarbeitet.":"Umsetzungsstand manuell aktualisiert.");
  try{adopt(await readIdea(id),a);}
  catch(e){setError(e instanceof Error?e.message:"Eintrag konnte nicht geladen werden.");}
  finally{lock.current=false;setBusy(false);}
 }
 async function archive(){
  if(disabled||lock.current||!onStart())return;
  lock.current=true;setBusy(true);setError("");
  try{
   const r=await readIdea(id);
   const request=buildInnovationArchive(r);
   if(!request)throw Error("Nur abgeschlossene Ideen können gelöscht werden. Bitte die Liste aktualisieren.");
   const res=await sendBrainDialogRequest(request);
   if(!("stored" in res)||!res.stored)throw Error("Löschen nicht bestätigt.");
   onEnd(true,"Idee gelöscht. Sie ist archiviert und lässt sich über den Innovation-Brain-Dialog wiederherstellen.");
  }catch(e){onEnd(false,e instanceof Error?e.message:"Löschen nicht bestätigt. Bitte Liste prüfen.",true);}
  finally{lock.current=false;setBusy(false);}
 }
 const askArchive=()=>confirmAction({title:"Idee löschen?",description:<><p>Die Idee verschwindet aus allen Listen.</p><p className="muted">Sie wird archiviert, nicht vernichtet: Originalfassung und Versionen bleiben erhalten und lassen sich über den Innovation-Brain-Dialog wiederherstellen.</p></>,confirmLabel:"Löschen",danger:true,onConfirm:()=>void archive()});
 async function check(){
  if(!action||lock.current)return;
  lock.current=true;setBusy(true);setError("");
  try{
   const r=await readIdea(id);
   if(!record){adopt(r,action);return;}
   if(r.version!==record.version||currentValue(r,action)!==currentValue(record,action)){
    setLatest(r);setUncertain(true);setError("Der Eintrag wurde inzwischen geändert. Vergleiche den aktuellen Stand. Dein Entwurf bleibt erhalten, bis du die neue Version übernimmst oder abbrichst.");
   }else{setUncertain(false);setLatest(null);}
  }catch(e){setError(e instanceof Error?e.message:"Aktueller Stand nicht bestätigt.");}
  finally{lock.current=false;setBusy(false);}
 }
 const request=action&&record?buildInnovationEntryChange(record,action,value,reason):null;
 async function save(e:FormEvent<HTMLFormElement>){
  e.preventDefault();
  if(!request||uncertain||lock.current)return;
  lock.current=true;setBusy(true);setError("");
  try{
   const r=await sendBrainDialogRequest(request);
   if(!("stored" in r)||!r.stored)throw Error("Änderung nicht bestätigt.");
   const warning=r.warning||(r.indexed===false?"Änderung gespeichert, Suchindex noch nicht bestätigt.":"");
   close(true,warning||"Änderung gespeichert.",Boolean(warning));
  }catch(e){setUncertain(true);setError(e instanceof Error?e.message:"Änderung nicht bestätigt. Bitte Status prüfen.");}
  finally{lock.current=false;setBusy(false);}
 }
 return <div className="kw-idea-editor">
  {!action?<div className="kw-idea-actions">
   <button type="button" disabled={disabled} onClick={()=>void start("revise")}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m15 5 4 4M4 20l5-1L20 8l-4-4L5 15z"/></svg> Inhalt bearbeiten</button>
   <button type="button" disabled={disabled} onClick={()=>void start("set_implementation_status")}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m5 12 4 4 10-10"/></svg> Status ändern</button>
   {isClosedImplementationStatus(status)&&<button type="button" className="kw-idea-delete" disabled={disabled||busy} onClick={askArchive}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13"/></svg> Löschen</button>}
   {confirmationDialog}
  </div>:<>
   <div className="kw-idea-editor-heading"><strong>{label(action)}</strong>{record&&<small>Version {record.version}</small>}</div>
   {busy&&<p role="status">{record?"Änderung wird geprüft …":"Aktueller Eintrag wird geladen …"}</p>}
   {error&&<p role="alert" className="kw-error">{error}</p>}
   {latest&&<div className="kw-idea-conflict"><strong>Aktueller Stand · Version {latest.version}</strong><p>{action==="revise"?latest.text:statusLabels[latest.implementation_status??""]??latest.implementation_status}</p><button type="button" disabled={busy} onClick={()=>adopt(latest,action)}>Aktuelle Version übernehmen</button><small>Dadurch wird der Entwurf durch den aktuellen Stand ersetzt.</small></div>}
   {record&&<form className="kw-idea-form" onSubmit={save}>
    {action==="revise"?<label>Ideentext<textarea rows={6} value={value} maxLength={12000} required disabled={busy} onChange={e=>setValue(e.target.value)}/><small>Der Titel wird aus der ersten Zeile abgeleitet. Bisherige automatisch abgeleitete Zusammenfassungen, Themen und offene Fragen werden bei Textänderung zurückgesetzt.</small></label>:<label>Umsetzungsstatus<select value={value} disabled={busy} onChange={e=>setValue(e.target.value)}>{implementationStates.map(s=><option key={s} value={s}>{statusLabels[s]}</option>)}</select></label>}
    <label>Änderungsgrund<input value={reason} required minLength={5} maxLength={2000} disabled={busy} onChange={e=>setReason(e.target.value)}/></label>
    <small>Die bisherige Version bleibt in der Historie erhalten.</small>
    <div className="kw-idea-actions"><button type="submit" className="kw-idea-save" disabled={busy||uncertain||!request}>Speichern</button><button type="button" disabled={busy} onClick={()=>close(uncertain)}>Abbrechen</button>{uncertain&&<button type="button" disabled={busy} onClick={()=>void check()}>Status prüfen</button>}</div>
   </form>}
   {!record&&!busy&&<div className="kw-idea-actions"><button type="button" onClick={()=>void check()}>Erneut laden</button><button type="button" onClick={()=>close()}>Abbrechen</button></div>}
  </>}
 </div>;
}
