"use client";
import {useEffect,useRef,useState} from "react";
import type {FormEvent} from "react";
import Link from "next/link";
import {parseProposalRef,parseExperimentDetail,parseExperimentRequest,parseExperimentReceipt,parseExperimentSummary,type ExperimentDetail,type ExperimentSummary,type ExperimentRequest} from "@/lib/learning-experiments";
const endpoint="/api/workforce/knowledge/experiments";
const outcomes={target_met:"Ziel erreicht",target_missed:"Ziel verfehlt",guard_failed:"Qualitätsgrenze verletzt"};
async function read(params:URLSearchParams,signal?:AbortSignal){const r=await fetch(endpoint+"?"+params,{cache:"no-store",signal});if(!r.ok)throw Error("Experiment-Schnittstelle derzeit nicht verfügbar.");return await r.json() as unknown;}
async function write(request:ExperimentRequest){const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(request)});if(!r.ok)throw Error("Speicherung nicht bestätigt. Bitte Status prüfen; nicht blind erneut senden.");return await r.json() as unknown;}
export function LearningExperimentMetrics({revision}:{revision:number}){
 const [data,setData]=useState<ExperimentSummary|null>(null),[error,setError]=useState(false);
 useEffect(()=>{const c=new AbortController();void read(new URLSearchParams({action:"summary"}),c.signal).then(v=>{const parsed=parseExperimentSummary(v);if(!parsed)throw Error();if(!c.signal.aborted){setData(parsed);setError(false);}}).catch(()=>{if(!c.signal.aborted){setData(null);setError(true);}});return ()=>c.abort();},[revision]);
 if(error)return <p className="kw-meta">Wirksamkeitskennzahlen derzeit nicht verfügbar.</p>;
 if(!data)return null;
 return <div className="kw-experiment-metrics" aria-label="Wirksamkeitsmessung">{[["Geplant",data.planned],["Ausgewertet",data.evaluated],["Ziel erreicht",data.target_met],["Ziel verfehlt",data.target_missed],["Qualitätsgrenze verletzt",data.guard_failed]].map(([label,count])=><div key={label}><strong>{count}</strong><small>{label}</small></div>)}</div>;
}
export function LearningExperiment({proposalId,onChanged}:{proposalId:string;onChanged:()=>void}){
 const ref=parseProposalRef(proposalId);
 const [detail,setDetail]=useState<ExperimentDetail|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[opened,setOpened]=useState(false),[uncertain,setUncertain]=useState(false);
 const lock=useRef(false);
 if(!ref)return null;
 const load=async()=>{if(lock.current)return;lock.current=true;setBusy(true);setError("");setOpened(true);try{const d=parseExperimentDetail(await read(new URLSearchParams({action:"get",transfer_id:ref.transfer_id,proposal_index:String(ref.proposal_index)})));if(!d)throw Error("Ungültige Experimentdaten.");setDetail(d);setUncertain(false);}catch(e){setError(e instanceof Error?e.message:"Status nicht bestätigt.");}finally{lock.current=false;setBusy(false);}};
 const submit=async(e:FormEvent<HTMLFormElement>)=>{
  e.preventDefault();if(lock.current||uncertain)return;const f=new FormData(e.currentTarget),s=(k:string)=>String(f.get(k)??""),num=(k:string)=>s(k).trim()?Number(s(k)):NaN;
  const request=parseExperimentRequest(detail?.found?{action:"evaluate",payload:{approved:f.get("approved")==="on",experiment_id:detail.experiment_id,task_id:num("task_id"),evaluation:{actual:num("actual"),guard_passed:s("guard_passed")==="yes",evidence:s("evidence"),assessment:s("assessment")}}}:{action:"plan",payload:{...ref,approved:f.get("approved")==="on",plan:{metric:s("metric"),unit:s("unit"),baseline:num("baseline"),target:num("target"),direction:s("direction"),method:s("method"),guard:s("guard"),baseline_evidence:s("baseline_evidence")}}});
  if(!request){setError("Bitte vollständige, gültige Messdaten und die Freigabe prüfen.");return;}
  lock.current=true;setBusy(true);setError("");
  try{
   const result=await write(request);
   if(request.action==="evaluate"){if(!parseExperimentReceipt(result,request.payload.experiment_id))throw Error("Evaluation nicht bestätigt.");const d=parseExperimentDetail(await read(new URLSearchParams({action:"get",experiment_id:request.payload.experiment_id})));if(!d?.found||!d.already_evaluated)throw Error("Gespeicherte Evaluation nicht bestätigt.");setDetail(d);}
   else{const d=parseExperimentDetail(result);if(!d?.found)throw Error("Messplan nicht bestätigt.");setDetail(d);}
   onChanged();
  }catch(e){setError(e instanceof Error?e.message:"Status nicht bestätigt.");setUncertain(true);}finally{lock.current=false;setBusy(false);}
 };
 return <div className="kw-experiment"><h3>Lernexperiment</h3>
  {!opened?<button type="button" onClick={()=>void load()}>Experiment öffnen</button>:<>
   {busy&&<p role="status">Wird geprüft …</p>}
   {error&&<p role="alert" className="kw-error">{error}</p>}
   {(uncertain||(!detail&&!busy))&&<button type="button" disabled={busy} onClick={()=>void load()}>Status prüfen</button>}
   {detail&&!detail.found&&<form className="kw-exp-form" onSubmit={submit}>
    <p>Messung vor der Umsetzung festlegen. Es wird keine Aufgabe automatisch angelegt oder gestartet.</p>
    <div className="kw-exp-grid"><label>Messgröße<input name="metric" required maxLength={150} placeholder="z. B. Laufzeit"/></label><label>Einheit<input name="unit" required maxLength={50} placeholder="z. B. Sekunden"/></label><label>Baseline<input name="baseline" type="number" step="any" required/></label><label>Zielwert<input name="target" type="number" step="any" required/></label><label>Richtung<select name="direction" required><option value="lower">Niedriger ist besser</option><option value="higher">Höher ist besser</option></select></label></div>
    <label>Messmethode<textarea name="method" rows={2} maxLength={1500} required placeholder="Gleiche Testfälle, Messbedingungen und Stichprobe"/></label><label>Qualitätsgrenze<textarea name="guard" rows={2} maxLength={500} required placeholder="Was darf sich nicht verschlechtern?"/></label><label>Baseline-Beleg<input name="baseline_evidence" required maxLength={1000} placeholder="Interne Referenz auf Messung"/></label>
    <label className="kw-exp-check"><input name="approved" type="checkbox" required/> Ich gebe den Messplan für einen reversiblen Test frei. Keine produktive Änderung.</label>
    <button type="submit" disabled={busy||uncertain}>Messplan verbindlich speichern</button>
   </form>}
   {detail?.found&&<><div className="kw-exp-grid kw-exp-values"><div><strong>Messgröße</strong><p>{detail.experiment.plan.metric}</p></div><div><strong>Baseline → Ziel</strong><p>{detail.experiment.plan.baseline} → {detail.experiment.plan.target} {detail.experiment.plan.unit}</p></div><div><strong>Messmethode</strong><p>{detail.experiment.plan.method}</p></div><div><strong>Qualitätsgrenze</strong><p>{detail.experiment.plan.guard}</p></div></div>
    {detail.experiment.evaluation?<div className="kw-exp-result"><strong>{outcomes[detail.experiment.evaluation.outcome]}</strong><p>Ist: {detail.experiment.evaluation.actual} {detail.experiment.plan.unit} · Aufgabe #{detail.experiment.task_id}</p><p>{detail.experiment.evaluation.assessment}</p><small>Learning: {detail.experiment.learning_id}</small></div>:<>
     <Link className="kw-exp-link" href={"/dashboard/tasks?experiment="+detail.experiment_id}>Aufgabe vorbereiten</Link>
     <p>Bestehenden Auftrag verwenden, falls bereits angelegt. Nach manuellem Start und persönlicher Abnahme hier die Aufgaben-ID und die belegte Messung erfassen.</p>
     <form className="kw-exp-form" onSubmit={submit}><div className="kw-exp-grid"><label>Aufgaben-ID<input type="number" min={1} max={2147483647} step={1} name="task_id" required/></label><label>Istwert ({detail.experiment.plan.unit})<input type="number" name="actual" step="any" required/></label><label>Qualitätsgrenze eingehalten?<select name="guard_passed" required defaultValue=""><option value="" disabled>Bitte auswählen</option><option value="yes">Ja</option><option value="no">Nein</option></select></label></div><label>Messbeleg<input name="evidence" required maxLength={1000}/></label><label>Auswertung und Einschränkungen<textarea name="assessment" required rows={3} maxLength={1500}/></label><label className="kw-exp-check"><input type="checkbox" name="approved" required/> Ich bestätige die belegte Messung und die Eignung des anonymisierten Ergebnisses für das gemeinsame Lerngedächtnis.</label><button type="submit" disabled={busy||uncertain}>Evaluation speichern</button></form>
    </>}
   </>}
  </>}
 </div>;
}
