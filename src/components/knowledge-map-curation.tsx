"use client";
import {useEffect,useRef,useState} from "react";
import {validRecordId,type KnowledgeRecord,type KnowledgePlan,type ManagementRequest,type ManagementData,type WriteResult} from "@/lib/knowledge-management";

export type MapCurationMode="capture"|"revise"|"archive"|"history"|"restore";
export type MapCuration={mode:MapCurationMode;record?:KnowledgeRecord};
const titles:Record<MapCurationMode,string>={capture:"Wissen hinzufügen",revise:"Wissen bearbeiten",archive:"Wissen archivieren",history:"Versionshistorie",restore:"Wissen wiederherstellen"};
async function manage(body:ManagementRequest):Promise<ManagementData>{
 const response=await fetch("/api/workforce/knowledge/manage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),cache:"no-store"});
 const data=await response.json();
 if(!response.ok)throw Error(data.error||"Wissensaktion nicht bestätigt.");
 return data as ManagementData;
}
export function KnowledgeMapCuration({initial,onClose,onWritten,onUncertain}:{initial:MapCuration;onClose:()=>void;onWritten:(result:WriteResult)=>void;onUncertain:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),busy=useRef(false),requestId=useRef("");
 const [mode,setMode]=useState(initial.mode),[record,setRecord]=useState(initial.record),[input,setInput]=useState(initial.record?.text??""),[reason,setReason]=useState(""),[id,setId]=useState(""),[plan,setPlan]=useState<KnowledgePlan|null>(null),[pending,setPending]=useState(false),[error,setError]=useState(""),[uncertain,setUncertain]=useState(false);
 useEffect(()=>{const el=dialog.current;if(el&&!el.open)el.showModal();return()=>{if(el?.open)el.close();};},[]);
 async function run(task:()=>Promise<void>,writing=false){
  if(busy.current||uncertain)return;
  busy.current=true;setPending(true);setError("");
  try{await task();}catch(e){setError(e instanceof Error?e.message:"Wissensaktion fehlgeschlagen.");if(writing){setUncertain(true);onUncertain();}}
  finally{busy.current=false;setPending(false);}
 }
 async function loadRecord(recordId:string){
  const result=await manage({action:"get",record_id:recordId});
  if(!("found" in result)||!result.found||result.id!==recordId)throw Error("Eintrag nicht gefunden.");
  return result;
 }
 function prepare(){void run(async()=>{
  setPlan(null);
  const result=await manage({action:"plan",query:input.trim()});
  if(!("decision" in result))throw Error("Änderungsvorschlag nicht bestätigt.");
  if(result.decision==="revise"){
   const current=await loadRecord(result.record_id);
   if(current.status!=="active"||current.text!==result.previous_text||current.text===result.text)throw Error("Eintrag hat sich geändert. Bitte erneut prüfen.");
   setRecord(current);setInput(result.text);setReason("");setMode("revise");
  }else if(result.decision==="capture"){requestId.current=crypto.randomUUID();}
  setPlan(result);
 });}
 const canCurate=!!record&&(mode==="revise"||mode==="archive"||mode==="restore")&&reason.trim().length>=5&&(mode==="restore"?record.status==="archived":record.status==="active")&&(mode!=="revise"||(!!input.trim()&&input!==record.text&&input.length<=12000));
 function confirm(){void run(async()=>{
  let result:ManagementData;
  if(mode==="capture"&&plan?.decision==="capture"&&requestId.current)result=await manage({action:"capture",text:plan.text,requestId:requestId.current});
  else if(canCurate&&record&&(mode==="revise"||mode==="archive"||mode==="restore"))result=await manage({action:mode,record_id:record.id,expected_version:record.version,reason:reason.trim(),new_text:mode==="revise"?input:""});
  else return;
  if(!("stored" in result)||!result.stored||(mode!=="capture"&&(result.id!==record?.id||result.status!==(mode==="archive"?"archived":"active")||result.version<=(record?.version??0))))throw Error("Änderung nicht eindeutig bestätigt. Bitte Eintrag neu laden.");
  onWritten(result);onClose();
 },true);}
 const history=mode==="history";
 return <dialog ref={dialog} className="km-curation-dialog" aria-label={titles[mode]} onCancel={e=>{e.preventDefault();e.stopPropagation();if(!busy.current)onClose();}} onKeyDown={e=>{if(e.key==="Escape")e.stopPropagation();}}>
  <header><h3>{titles[mode]}</h3><button type="button" className="km-icon" aria-label="Schließen" disabled={pending} onClick={onClose}>×</button></header>
  {mode==="capture"&&<><label>Neue Information<textarea rows={5} maxLength={8000} value={input} disabled={pending||uncertain} onChange={e=>{setInput(e.target.value);setPlan(null);}} placeholder="Was soll das Company Brain wissen?"/></label><button type="button" disabled={pending||uncertain||!input.trim()} onClick={prepare}>Auf vorhandenes Wissen prüfen</button></>}
  {plan&&<div className="km-curation-preview"><p>{plan.message}</p>{mode==="capture"&&plan.decision==="capture"?<><strong>Vorgeschlagener neuer Eintrag</strong><p>{plan.text}</p><small>Erst nach Bestätigung wird gespeichert.</small></>:mode==="capture"?<small>Es wurde kein Wissen geändert.</small>:null}</div>}
  {(mode==="restore"||history)&&!record&&<><label>Eintrags-ID<input value={id} disabled={pending||uncertain} onChange={e=>setId(e.target.value)} placeholder="ID des Wissenseintrags"/></label><button type="button" disabled={pending||uncertain||!validRecordId(id.trim())} onClick={()=>void run(async()=>{setRecord(await loadRecord(id.trim()));})}>Eintrag laden</button></>}
  {record&&mode!=="capture"&&<><div className="km-curation-preview"><strong>Aktueller Eintrag · Version {record.version} · {record.status==="active"?"Aktiv":"Archiviert"}</strong><p>{record.text}</p><small>ID: {record.id}</small></div>
   {history?<><div className="km-curation-versions">{record.versions.length?record.versions.map(v=><details key={v.version}><summary>Version {v.version} · {v.change||"Eintrag"}</summary><p>{v.text}</p><small>{v.reason} · {v.date}</small></details>):<p>Keine weiteren Versionen verfügbar.</p>}</div>{record.status==="archived"&&<button type="button" onClick={()=>{setMode("restore");setReason("");}}>Wiederherstellen</button>}</>:<>
    {mode==="revise"&&<label>Neuer vollständiger Wissenstext<textarea rows={5} maxLength={12000} value={input} disabled={pending||uncertain} onChange={e=>setInput(e.target.value)}/></label>}
    {mode==="archive"&&<p>Der Eintrag wird aus dem aktiven Wissensbestand entfernt. Versionen bleiben erhalten.</p>}
    {mode==="restore"&&<p>{record.status==="archived"?"Der Eintrag wird wieder in den aktiven Wissensbestand aufgenommen.":"Dieser Eintrag ist bereits aktiv."}</p>}
    <label>Änderungsgrund<input maxLength={2000} value={reason} disabled={pending||uncertain} onChange={e=>setReason(e.target.value)} placeholder="Warum soll sich das Wissen ändern?"/></label>
   </>}
  </>}
  {pending&&<p role="status">Company Brain arbeitet …</p>}
  {error&&<p role="alert" className="km-curation-error">{error}{uncertain?" Bitte schließen und den Eintrag neu laden; nicht blind erneut ausführen.":""}</p>}
  <footer><button type="button" disabled={pending} onClick={onClose}>{history||uncertain?"Schließen":"Abbrechen"}</button>{!history&&(canCurate||(mode==="capture"&&plan?.decision==="capture"))&&<button type="button" className="km-curation-primary" disabled={pending||uncertain} onClick={confirm}>{mode==="capture"?"Wissen speichern":titles[mode]+" bestätigen"}</button>}</footer>
 </dialog>;
}
