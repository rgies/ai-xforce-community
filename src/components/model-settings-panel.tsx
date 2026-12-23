"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {parseModelSettingsView,sameModelSettings,validModelId,validModelDescription,providerForModel,providerLabel,descriptionForModel,type ModelProvider,type ModelSettings,type ModelSettingsView} from "@/lib/model-settings";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {ConfigCardHead,ConfigDrawer,SetupInfo,icons,type SectionStatus} from "@/components/system-config-ui";
import {ProviderModelPicker} from "@/components/provider-model-picker";
import {ModelTierControl,useModelTiers} from "@/components/model-tiers";
import {keyProviderForModel,providerKeyInfo,type ProviderKeyStatus} from "@/lib/provider-keys";

function parseView(data:unknown):ModelSettingsView{
 if(!data||typeof data!=="object"||!("connectionRevision" in data)||typeof data.connectionRevision!=="string")throw Error("Ungültige Modellkatalog-Antwort.");
 const {connectionRevision,...view}=data;
 return parseModelSettingsView(view,connectionRevision);
}
const settings=(x:ModelSettings):ModelSettings=>({defaultModelId:x.defaultModelId,allowedModelIds:x.allowedModelIds.slice(),...(x.modelDescriptions!==undefined?{modelDescriptions:{...x.modelDescriptions}}:{})});
/** KI-Modelle: Lesemodus als Karte, Bearbeitung im Drawer. `providers` (Schlüsselstatus) zeigt, ob freigegebene Modelle nutzbar sind. */
export function ModelSettingsPanel({keyStatus,onStatus,onShowProviders,onCatalog}:{keyStatus?:ProviderKeyStatus[]|null;onStatus?:(status:SectionStatus)=>void;onShowProviders?:()=>void;onCatalog?:(allowedModelIds:string[])=>void}){
 const [base,setBase]=useState<ModelSettingsView|null>(null),[draft,setDraft]=useState<ModelSettings|null>(null);
 const [newId,setNewId]=useState(""),[newProvider,setNewProvider]=useState<ModelProvider>("openai"),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[uncertain,setUncertain]=useState(false);
 const [error,setError]=useState(""),[message,setMessage]=useState(""),[open,setOpen]=useState(false);
 const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
 const tiers=useModelTiers();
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
 const missing=draft?used.filter(id=>!draft.allowedModelIds.includes(id)):[];
useEffect(()=>{onCatalog?.(base?.allowedModelIds??[]);},[base,onCatalog]);
 useEffect(()=>{onStatus?.(base?{state:"info",badge:base.allowedModelIds.length+" freigegeben",detail:base.defaultModelId}:uncertain?{state:"warn",badge:"Nicht verfügbar",detail:"Modellkatalog nicht lesbar"}:{state:"pending",detail:"Wird geladen…"});},[base,uncertain,onStatus]);
 function close(){if(saving)return;if(dirty||newId.trim())confirmAction({title:"Änderungen verwerfen?",description:"Die Modellkonfiguration wurde noch nicht gespeichert.",confirmLabel:"Verwerfen",onConfirm:()=>{if(base)setDraft(settings(base));setNewId("");setOpen(false);}});else setOpen(false);}
 const unconfirmed=base&&keyStatus?[...new Set(base.allowedModelIds.map(id=>keyProviderForModel(providerForModel(id))))].map(id=>keyStatus.find(p=>p.provider===id)).filter((p):p is ProviderKeyStatus=>!!p&&p.status!=="ok"):[];
 function add(id:string){
  if(!draft||disabled||!validModelId(id)||!providers.includes(providerForModel(id))||draft.allowedModelIds.includes(id)||draft.allowedModelIds.length>=100)return;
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
   setBase(view);setDraft(settings(view));setMessage("Modellkonfiguration gespeichert.");setOpen(false);lastAttempt.current=Date.now();
  }catch(e){setError(e instanceof Error?e.message:"Speichern nicht eindeutig bestätigt.");setUncertain(true);}
  finally{savingRef.current=false;setSaving(false);}
 }
 function confirmSave(){if(!base||!draft||disabled||!dirty||missing.length)return;
  const changedDefault=base.defaultModelId!==draft.defaultModelId;
  confirmAction({title:"Modellkonfiguration speichern?",description:changedDefault?"Der Systemstandard wird auf "+draft.defaultModelId+" geändert. Das gilt ab dem nächsten Auftrag für Universal Agents ohne individuelle Auswahl und kann deren Kosten und Verhalten ändern.":"Die geänderte Freigabeliste steht Universal Agents ab dem nächsten Auftrag zur Verfügung.",confirmLabel:"Speichern",onConfirm:()=>void save()});
 }
 function reload(){if(dirty)confirmAction({title:"Modellkatalog erneut lesen?",description:"Nicht gespeicherte Änderungen werden verworfen. Es wird nichts geschrieben.",confirmLabel:"Stand prüfen",onConfirm:()=>void load()});else void load();}
 return <section className="config-card">
  <ConfigCardHead title="KI-Modelle" text="Freigaben für Universal Agents"
   aside={base?<button type="button" disabled={loading||saving||uncertain} onClick={()=>{setMessage("");setError("");setOpen(true);}}>Konfiguration bearbeiten</button>:loading?<span>Wird gelesen…</span>:undefined}/>
  {base&&<>
   <div className="config-default"><span><small>Systemstandard</small><strong>{base.defaultModelId}</strong></span><span className="config-badge link">Standard</span></div>
   {unconfirmed.map(p=><p key={p.provider} className="config-warning" role="status"><strong aria-hidden="true">!</strong><span>Verfügbarkeit nicht bestätigt: {p.status==="failed"?"Der Test des "+providerKeyInfo[p.provider].label+"-Schlüssels ist fehlgeschlagen.":p.status==="none"?"Der "+providerKeyInfo[p.provider].label+"-Schlüssel ist nicht eingerichtet.":"Der "+providerKeyInfo[p.provider].label+"-Schlüssel ist noch ungeprüft."} <a href="#ki-anbieter" onClick={e=>{if(onShowProviders){e.preventDefault();onShowProviders();}}}>Jetzt testen</a></span></p>)}
   {tiers.state&&<p className="config-note">Die Stufe legt fest, wie stark ein Modell den Verbrauch belastet: Klein zählt {tiers.state.tierWeights.small}-fach, Mittel {tiers.state.tierWeights.medium}-fach, Groß {tiers.state.tierWeights.large}-fach. Ein Klick speichert und gilt für neue Läufe.</p>}
   {tiers.error&&<p role="alert" className="error">{tiers.error}</p>}
   <ul className="config-models">{base.allowedModelIds.map(id=><li key={id} className="usage-tier-row"><span className="config-model-icon">{icons.cube}</span><div>
    <strong>{id}</strong>
    <small>{providerLabel(providerForModel(id))}{descriptionForModel(base.modelDescriptions,id)?" · "+descriptionForModel(base.modelDescriptions,id):""}</small>
    {tiers.state&&!tiers.state.modelTiers[id.toLowerCase()]&&<small className="usage-tier-open">Ohne Stufe: zählt als Groß, bis du eine wählst.</small>}
   </div><ModelTierControl id={id} tiers={tiers}/><span className="config-model-badges">{id===base.defaultModelId&&<span className="config-badge link">Standard</span>}{base.usedModelIds.includes(id)&&<span className="config-badge link">Zugewiesen</span>}</span></li>)}</ul>
   <SetupInfo>Die freigegebenen Modelle stehen in den Personalakten der Universal Agents zur Verfügung. Individuell konfigurierte Custom Agents bleiben unverändert.</SetupInfo>
  </>}
  {loading&&!base&&<p role="status" className="config-note">Modellkatalog wird gelesen…</p>}
  {!open&&error&&<p role="alert" className="error">{error}</p>}
  {!open&&uncertain&&<div className="config-card-foot"><button type="button" className="secondary" disabled={loading||saving||confirmationOpen} onClick={reload}>Stand prüfen</button></div>}
  {!open&&message&&<p role="status" className="success">{message}</p>}
  {open&&<ConfigDrawer id="model-drawer-title" title="Modellkonfiguration bearbeiten" subtitle="Die Auswahl erscheint in den Personalakten. Custom Agents behalten ihre individuellen n8n-Modelle." onClose={close} blockEscape={confirmationOpen}
   footer={base&&draft?<><button type="button" className="secondary" disabled={loading||saving||confirmationOpen||(!dirty&&!newId)} onClick={()=>{setDraft(settings(base));setNewId("");setMessage("");}}>Änderungen verwerfen</button><button type="button" disabled={disabled||!dirty||!!missing.length||!!newId.trim()} onClick={confirmSave}>{saving?"Speichert…":"Modellkonfiguration speichern"}</button></>:undefined}>
  {base&&draft&&<>
   {!hasDescriptions&&<p className="muted">Diese n8n-Fassade unterstützt bisher nur OpenAI und keine Modellbeschreibungen.</p>}
   <label>Systemstandard<select value={draft.defaultModelId} disabled={disabled} onChange={e=>{setDraft({...draft,defaultModelId:e.target.value});setMessage("");}}>{draft.allowedModelIds.map(id=><option key={id} value={id}>{id} · {providerLabel(providerForModel(id))}</option>)}</select></label>
   <h3 className="setup-drawer-section">Freigegebene Modelle</h3>
   <div className="stack">{draft.allowedModelIds.map(id=><div key={id} className="config-model-edit stack"><div className="config-model-edit-head">
    <span><strong>{id}</strong> <small className="muted">· {providerLabel(providerForModel(id))}</small>{id===draft.defaultModelId&&<small className="muted"> · Standard</small>}{used.includes(id)&&<small className="muted"> · Zugewiesen</small>}</span>
    <button type="button" className="secondary" disabled={disabled||id===draft.defaultModelId||used.includes(id)} title={id===draft.defaultModelId?"Zuerst einen anderen Standard wählen":used.includes(id)?"In einer Personalakte zugewiesen":"Modell aus Freigabeliste entfernen"} onClick={()=>remove(id)}>Entfernen</button>
   </div>{hasDescriptions&&<label>Beschreibung<textarea rows={2} maxLength={400} value={descriptionForModel(draft.modelDescriptions,id)} placeholder="z. B. Günstiges Modell, gut geeignet für einfache Aufgaben" disabled={disabled} onChange={e=>describe(id,e.target.value)}/></label>}</div>)}</div>
   {hasDescriptions&&<label>Anbieter für neues Modell<select value={newProvider} disabled={disabled} onChange={e=>{setNewProvider(e.target.value as ModelProvider);setNewId("");}}>{providers.map(p=><option key={p} value={p}>{providerLabel(p as ModelProvider)}</option>)}</select></label>}
   <ProviderModelPicker provider={newProvider} value={newId} onChange={setNewId} onAdd={add} allowed={draft.allowedModelIds} disabled={disabled} full={draft.allowedModelIds.length>=100}/>
   {dirty&&!!newId.trim()&&<p className="muted">Zum Speichern das Modell hinzufügen oder das Suchfeld leeren.</p>}
   <small className="muted">Die Liste zeigt die Textmodelle, die für den hinterlegten Schlüssel verfügbar sind; ob ein Modell mit Werkzeugen gut arbeitet, zeigt erst ein Testauftrag. Bildmodelle wählst du im Plugin Bildgenerator. Beschreibungen dienen nur der Auswahlhilfe. Gemini- und Claude-Kosten sind derzeit nicht vollständig berechenbar.</small>
   {!!missing.length&&<p role="alert" className="error">Noch zugewiesene Modelle fehlen in der Freigabeliste: {missing.join(", ")}. Bitte ergänzen oder die Personalakten korrigieren.</p>}
  </>}
  {error&&<p role="alert" className="error">{error}</p>}
  {uncertain&&<button type="button" className="secondary" disabled={loading||saving||confirmationOpen} onClick={reload}>Stand prüfen</button>}
  {message&&<p role="status" className="success">{message}</p>}
  </ConfigDrawer>}
  {confirmationDialog}
 </section>;
}
