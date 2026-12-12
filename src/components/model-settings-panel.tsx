"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {parseModelSettingsView,sameModelSettings,validModelId,validModelDescription,providerForModel,providerLabel,modelIdPrefixHint,descriptionForModel,type ModelProvider,type ModelSettings,type ModelSettingsView} from "@/lib/model-settings";
import {shouldAutoSync} from "@/lib/config-auto-sync";

function parseView(data:unknown):ModelSettingsView{
 if(!data||typeof data!=="object"||!("connectionRevision" in data)||typeof data.connectionRevision!=="string")throw Error("Ungültige Modellkatalog-Antwort.");
 const {connectionRevision,...view}=data;
 return parseModelSettingsView(view,connectionRevision);
}
const settings=(x:ModelSettings):ModelSettings=>({defaultModelId:x.defaultModelId,allowedModelIds:x.allowedModelIds.slice(),...(x.modelDescriptions!==undefined?{modelDescriptions:{...x.modelDescriptions}}:{})});
export function ModelSettingsPanel(){
 const [base,setBase]=useState<ModelSettingsView|null>(null),[draft,setDraft]=useState<ModelSettings|null>(null);
 const [newId,setNewId]=useState(""),[newProvider,setNewProvider]=useState<ModelProvider>("openai"),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[uncertain,setUncertain]=useState(false);
 const [error,setError]=useState(""),[message,setMessage]=useState("");
 const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
 const lastAttempt=useRef(0),sequence=useRef(0),blocked=useRef(true),savingRef=useRef(false);
 const dirty=!!(base&&draft&&!sameModelSettings(base,draft));
 blocked.current=dirty||!!newId||loading||saving||uncertain||confirmationOpen;
 const load=useCallback(async()=>{
  const seq=++sequence.current;lastAttempt.current=Date.now();setLoading(true);setError("");setMessage("");
  try{
   const res=await fetch("/api/workforce/model-settings",{cache:"no-store"}),data=await res.json();
   if(!res.ok)throw Error(data.error||"Modellkatalog nicht verfügbar.");
   const view=parseView(data);if(seq!==sequence.current)return;
   setBase(view);setDraft(settings(view));setNewId("");setNewProvider(view.supportedProviders?.[0]??"openai");setUncertain(false);
  }catch(e){if(seq===sequence.current){setError(e instanceof Error?e.message:"Modellkatalog nicht verfügbar.");setUncertain(true);}}
  finally{if(seq===sequence.current)setLoading(false);}
 },[]);
 useEffect(()=>{void load();const onVisible=()=>{if(shouldAutoSync({now:Date.now(),lastAttempt:lastAttempt.current,visible:document.visibilityState==="visible",blocked:blocked.current}))void load();};
 document.addEventListener("visibilitychange",onVisible);return()=>{++sequence.current;document.removeEventListener("visibilitychange",onVisible);};},[load]);
 const disabled=loading||saving||uncertain||confirmationOpen;
 const used=base?.usedModelIds??[];
 const providers=base?.supportedProviders??["openai"];
 const hasDescriptions=base?.version===2;
 const canAdd=validModelId(newId.trim())&&providerForModel(newId.trim())===newProvider&&providers.includes(newProvider)&&!!draft&&!draft.allowedModelIds.includes(newId.trim())&&draft.allowedModelIds.length<100;
 const missing=draft?used.filter(id=>!draft.allowedModelIds.includes(id)):[];
 function add(){
  if(!draft||disabled)return;const id=newId.trim();
  if(!canAdd)return;
  setDraft({...draft,allowedModelIds:[...draft.allowedModelIds,id]});setNewId("");setMessage("");
 }
 function remove(id:string){if(!draft||disabled||id===draft.defaultModelId||used.includes(id))return;const modelDescriptions=Object.fromEntries(Object.entries(draft.modelDescriptions??{}).filter(([key])=>key!==id));setDraft({...draft,allowedModelIds:draft.allowedModelIds.filter(x=>x!==id),...(hasDescriptions?{modelDescriptions}:{})});setMessage("");}
 function describe(id:string,description:string){if(!draft||disabled||!hasDescriptions||!validModelDescription(description))return;setDraft({...draft,modelDescriptions:{...draft.modelDescriptions,[id]:description}});setMessage("");}
 async function save(){
  if(!base||!draft||savingRef.current||!dirty||missing.length)return;
  savingRef.current=true;setSaving(true);setMessage("");setError("");
  try{
   const res=await fetch("/api/workforce/model-settings",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({connectionRevision:base.connectionRevision,expected:settings(base),changes:draft})});
   const data=await res.json();if(!res.ok)throw Error(data.error||"Speichern nicht bestätigt.");
   const view=parseView(data);if(!sameModelSettings(view,draft))throw Error("Speichern nicht eindeutig bestätigt.");
   setBase(view);setDraft(settings(view));setMessage("Modellkonfiguration gespeichert.");lastAttempt.current=Date.now();
  }catch(e){setError(e instanceof Error?e.message:"Speichern nicht eindeutig bestätigt.");setUncertain(true);}
  finally{savingRef.current=false;setSaving(false);}
 }
 function confirmSave(){if(!base||!draft||disabled||!dirty||missing.length)return;
  const changedDefault=base.defaultModelId!==draft.defaultModelId;
  confirmAction({title:"Modellkonfiguration speichern?",description:changedDefault?"Der Systemstandard wird auf "+draft.defaultModelId+" geändert. Das gilt ab dem nächsten Auftrag für Universal Agents ohne individuelle Auswahl und kann deren Kosten und Verhalten ändern.":"Die geänderte Freigabeliste steht Universal Agents ab dem nächsten Auftrag zur Verfügung.",confirmLabel:"Speichern",onConfirm:()=>void save()});
 }
 function reload(){if(dirty)confirmAction({title:"Modellkatalog erneut lesen?",description:"Nicht gespeicherte Änderungen werden verworfen. Es wird nichts geschrieben.",confirmLabel:"Stand prüfen",onConfirm:()=>void load()});else void load();}
 return <section className="panel stack">
  <h2>KI-Modelle</h2>
  <p className="muted">Zentrale Modellfreigabe für Universal Agents. Die Auswahl erscheint in den Personalakten. Custom Agents behalten ihre individuellen n8n-Modelle.</p>
  {loading&&<p role="status" className="muted">Modellkatalog wird gelesen…</p>}
  {base&&draft&&<>
   {!hasDescriptions&&<p className="muted">Diese n8n-Fassade unterstützt bisher nur OpenAI und keine Modellbeschreibungen.</p>}
   <label>Systemstandard<select value={draft.defaultModelId} disabled={disabled} onChange={e=>{setDraft({...draft,defaultModelId:e.target.value});setMessage("");}}>{draft.allowedModelIds.map(id=><option key={id} value={id}>{id} · {providerLabel(providerForModel(id))}</option>)}</select></label>
   <h3>Freigegebene Modelle</h3>
   <div className="stack">{draft.allowedModelIds.map(id=><div key={id} className="panel stack"><div className="actions" style={{justifyContent:"space-between",alignItems:"center",flexWrap:"wrap"}}>
    <span style={{overflowWrap:"anywhere"}}><strong>{id}</strong> <small className="muted">· {providerLabel(providerForModel(id))}</small>{id===draft.defaultModelId&&<small className="muted"> · Standard</small>}{used.includes(id)&&<small className="muted"> · Zugewiesen</small>}</span>
    <button type="button" className="secondary" disabled={disabled||id===draft.defaultModelId||used.includes(id)} title={id===draft.defaultModelId?"Zuerst einen anderen Standard wählen":used.includes(id)?"In einer Personalakte zugewiesen":"Modell aus Freigabeliste entfernen"} onClick={()=>remove(id)}>Entfernen</button>
   </div>{hasDescriptions&&<label>Beschreibung<textarea rows={2} maxLength={400} value={descriptionForModel(draft.modelDescriptions,id)} placeholder="z. B. Günstiges Modell, gut geeignet für einfache Aufgaben" disabled={disabled} onChange={e=>describe(id,e.target.value)}/></label>}</div>)}</div>
   {hasDescriptions&&<label>Anbieter für neues Modell<select value={newProvider} disabled={disabled} onChange={e=>{setNewProvider(e.target.value as ModelProvider);setNewId("");}}>{providers.map(p=><option key={p} value={p}>{providerLabel(p as ModelProvider)}</option>)}</select></label>}
   <label>Modell-ID hinzufügen<input value={newId} maxLength={128} disabled={disabled} placeholder={"z. B. "+modelIdPrefixHint(newProvider)} onChange={e=>setNewId(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();add();}}}/></label>
   <div className="actions"><button type="button" className="secondary" disabled={disabled||!canAdd} onClick={add}>Modell hinzufügen</button></div>
   {newId.trim()&&validModelId(newId.trim())&&providerForModel(newId.trim())!==newProvider&&<p className="error">Gemini-IDs beginnen mit gemini-, Claude-IDs mit claude-; bitte den passenden Anbieter wählen.</p>}
   <small className="muted">Die Modell-ID muss zum angeschlossenen Anbieter und seinen n8n-Credentials passen. Beschreibungen dienen nur der Auswahlhilfe. Die Freigabe prüft keine Provider-Verfügbarkeit und startet keinen kostenpflichtigen Test. Gemini- und Claude-Kosten sind derzeit nicht vollständig berechenbar.</small>
   {!!missing.length&&<p role="alert" className="error">Noch zugewiesene Modelle fehlen in der Freigabeliste: {missing.join(", ")}. Bitte ergänzen oder die Personalakten korrigieren.</p>}
   <div className="actions"><button type="button" disabled={disabled||!dirty||!!missing.length||!!newId.trim()} onClick={confirmSave}>{saving?"Speichert…":"Modellkonfiguration speichern"}</button><button type="button" className="secondary" disabled={loading||saving||confirmationOpen||(!dirty&&!newId)} onClick={()=>{setDraft(settings(base));setNewId("");setMessage("");}}>Änderungen verwerfen</button></div>
  </>}
  {error&&<p role="alert" className="error">{error}</p>}
  {uncertain&&<button type="button" className="secondary" disabled={loading||saving||confirmationOpen} onClick={reload}>Stand prüfen</button>}
  {message&&<p role="status" className="success">{message}</p>}
  {confirmationDialog}
 </section>;
}
