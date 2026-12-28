"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {providerForModel,providerLabel,validModelId,type ModelProvider} from "@/lib/model-settings";
import {keyProviderForModel,type ProviderKeyStatus} from "@/lib/provider-keys";
import {anyProviderClass,classChoices,fixedUsage,parseSystemModelsClient,priceFor,suggestClass,usageCounts,type SystemModelClass,type SystemModelsView} from "@/lib/system-models";
import {ConfigCardHead,ConfigDrawer,SetupInfo,TablePager,clampPage,pageSlice} from "@/components/system-config-ui";
import "./system-models.css";

const usd=(v:number)=>"$"+v.toFixed(2);
const plural=(n:number,one:string,many:string)=>n+" "+(n===1?one:many);
const parseView=parseSystemModelsClient;

/** System Setup › KI-Modelle: Modellklassen der Kernprozesse außerhalb der Agenten und fest eingetragene Modelle (n8n führend). */
export function SystemModelsPanel({keyStatus,catalog}:{keyStatus?:ProviderKeyStatus[]|null;catalog:string[]}){
 const [view,setView]=useState<SystemModelsView|null>(null),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
 const [error,setError]=useState(""),[message,setMessage]=useState(""),[editing,setEditing]=useState<SystemModelClass|null>(null),[draft,setDraft]=useState("");
 const [query,setQuery]=useState(""),[page,setPage]=useState(0);
 const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
 const lastAttempt=useRef(0),sequence=useRef(0),blocked=useRef(true),savingRef=useRef(false);
 blocked.current=!!editing||loading||saving||confirmationOpen;
 const load=useCallback(async()=>{
  const seq=++sequence.current;lastAttempt.current=Date.now();setLoading(true);setError("");
  try{
   const res=await fetch("/api/workforce/system-models",{cache:"no-store"}),data=await res.json();
   if(!res.ok)throw Error(data.error||"Systemmodelle nicht verfügbar.");
   const next=parseView(data);if(seq===sequence.current)setView(next);
  }catch(e){if(seq===sequence.current){setView(null);setError(e instanceof Error?e.message:"Systemmodelle nicht verfügbar.");}}
  finally{if(seq===sequence.current)setLoading(false);}
 },[]);
 useEffect(()=>{void load();const onVisible=()=>{if(shouldAutoSync({now:Date.now(),lastAttempt:lastAttempt.current,visible:document.visibilityState==="visible",blocked:blocked.current}))void load();};
 document.addEventListener("visibilitychange",onVisible);return()=>{++sequence.current;document.removeEventListener("visibilitychange",onVisible);};},[load]);

 const keyOf=(p:ModelProvider)=>keyStatus?.find(k=>k.provider===keyProviderForModel(p))??null;
 const keyBadge=(p:ModelProvider)=>{const key=keyOf(p);return !key?null:key.status==="ok"?<span className="config-badge ok">Bereit</span>:<span className="config-badge warn">{key.status==="none"?"Schlüssel fehlt":key.status==="failed"?"Schlüssel fehlerhaft":"Schlüssel ungeprüft"}</span>;};
 const fixed=view?fixedUsage(view.usage):[];
 const q=query.trim().toLowerCase();
 const shown=fixed.filter(u=>!q||u.workflowName.toLowerCase().includes(q)||u.nodeName.toLowerCase().includes(q)||(u.modelId??"").toLowerCase().includes(q));
 const current=clampPage(page,shown.length);
 const priceText=(id:string)=>{const p=view?priceFor(view.prices,id):null;return p?<><span>{usd(p.inputUsd)} Eingabe</span>{p.outputUsd!==null&&<small>{usd(p.outputUsd)} Ausgabe</small>}</>:<span className="system-models-missing">Preis nicht hinterlegt</span>;};

 const choices=editing?.kind==="chat"?classChoices(editing,catalog,p=>{const key=keyOf(p);return !!key&&key.status!=="none";}):[];
 const changed=!!editing&&draft!==editing.modelId&&validModelId(draft);
 function edit(c:SystemModelClass){setEditing(c);setDraft(c.modelId);setMessage("");setError("");}
 function close(){if(saving)return;if(changed)confirmAction({title:"Änderung verwerfen?",description:"Das Systemmodell wurde noch nicht gespeichert.",confirmLabel:"Verwerfen",onConfirm:()=>setEditing(null)});else setEditing(null);}
 async function save(){
  if(!view||!editing||savingRef.current||!changed)return;
  savingRef.current=true;setSaving(true);setError("");
  try{
   const res=await fetch("/api/workforce/system-models",{method:"PUT",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({connectionRevision:view.connectionRevision,expected:{classKey:editing.classKey,modelId:editing.modelId},changes:{classKey:editing.classKey,modelId:draft}})});
   const data=await res.json();if(!res.ok)throw Error(data.error||"Speichern nicht bestätigt.");
   setView(parseView(data));setMessage("Klasse „"+editing.label+"“ nutzt jetzt "+draft+".");setEditing(null);lastAttempt.current=Date.now();
  }catch(e){setError(e instanceof Error?e.message:"Speichern nicht eindeutig bestätigt.");}
  finally{savingRef.current=false;setSaving(false);}
 }
 function confirmSave(){
  if(!editing||!view||!changed)return;
  const n=usageCounts(view.usage,editing.classKey),a=priceFor(view.prices,editing.modelId),b=priceFor(view.prices,draft);
  const factor=a&&b&&a.inputUsd>0?" Eingabepreis "+(b.inputUsd/a.inputUsd).toLocaleString("de-DE",{maximumFractionDigits:1})+"-fach.":"";
  confirmAction({title:"Systemmodell ändern?",confirmLabel:"Speichern",
   description:"„"+editing.label+"“ wechselt von "+editing.modelId+" auf "+draft+"."+factor+" Gilt ab dem nächsten Lauf für "+plural(n.workflows,"Workflow","Workflows")+" und kann Kosten und Verhalten ändern.",
   onConfirm:()=>void save()});
 }

 return <>
  <section className="config-card system-models">
   <ConfigCardHead title="Systemmodelle" text="Modelle der Kernprozesse außerhalb der Agenten – je Klasse an einer Stelle gepflegt"
    aside={view?<span className="config-badge ok">{plural(view.classes.length,"Klasse","Klassen")}</span>:loading?<span>Wird gelesen…</span>:undefined}/>
   {loading&&!view&&<p role="status" className="config-note">Systemmodelle werden aus n8n gelesen …</p>}
   {!editing&&error&&<p role="alert" className="error">{error} <button type="button" className="secondary" disabled={loading} onClick={()=>void load()}>Erneut versuchen</button></p>}
   {!editing&&message&&<p role="status" className="success">{message}</p>}
   {view&&<>
    <div className="setup-table-wrap"><table className="setup-table system-models-table">
     <thead><tr><th scope="col">Klasse</th><th scope="col">Modell</th><th scope="col">Preis je 1 Mio. Token</th><th scope="col">Verwendung</th><th scope="col">Status</th><th scope="col">Aktion</th></tr></thead>
     <tbody>{view.classes.map(c=>{const n=usageCounts(view.usage,c.classKey);return <tr key={c.classKey}>
      <th scope="row"><strong>{c.label} <code>{c.classKey}</code></strong><small>{c.purpose}</small></th>
      <td data-label="Modell"><code className="system-models-id">{c.modelId}</code></td>
      <td data-label="Preis"><span className="system-models-stack">{priceText(c.modelId)}</span></td>
      <td data-label="Verwendung"><span className="system-models-stack"><span>{plural(n.workflows,"Workflow","Workflows")}</span><small>{plural(n.nodes,"Node","Nodes")}</small></span></td>
      <td data-label="Status">{c.locked?<span className="config-badge">Gesperrt</span>:keyBadge(c.provider)}</td>
      <td data-label="Aktion"><div className="setup-actions"><button type="button" className="secondary" disabled={loading||saving} onClick={()=>edit(c)}>{c.locked?"Ansehen":"Bearbeiten"}</button></div></td>
     </tr>;})}
     {!view.classes.length&&<tr><td colSpan={6} className="setup-table-empty">In n8n sind noch keine Modellklassen angelegt.</td></tr>}</tbody>
    </table></div>
    <SetupInfo>Ein Modellwechsel gilt ab dem nächsten Lauf für alle Workflows der Klasse. Gesperrte Klassen (Embedding) lassen sich nicht wechseln, weil gespeicherte Vektoren sonst unbrauchbar werden. Ohne Portal pflegbar in der n8n-Tabelle „System Model Classes“. Nicht enthalten: Agentenmodelle und Custom Agents.</SetupInfo>
   </>}
  </section>
  {view&&<section className="config-card system-models">
   <ConfigCardHead title="Fest eingetragene Modelle" text="Modell-Nodes außerhalb der Agenten, die noch eine eigene Modell-ID tragen statt einer Klasse. Modelle von Experten und Stakeholdern änderst du unter Teams."
    aside={<span className={"config-badge "+(fixed.length?"warn":"ok")}>{fixed.length?fixed.length+" offen":"Keine"}</span>}/>
   {fixed.length>0?<>
    <div className="setup-toolbar"><label className="setup-search"><span className="chat-visually-hidden">Workflow oder Modell suchen</span>
     <input type="search" value={query} placeholder="Workflow oder Modell suchen…" onChange={e=>{setQuery(e.target.value);setPage(0);}}/></label></div>
    <div className="setup-table-wrap"><table className="setup-table system-models-table">
     <thead><tr><th scope="col">Workflow</th><th scope="col">Node</th><th scope="col">Modell</th><th scope="col">Passende Klasse</th></tr></thead>
     <tbody>{pageSlice(shown,current).map(u=>{const s=suggestClass(view.classes,u.modelId);return <tr key={u.workflowId+"/"+u.nodeName}>
      <th scope="row"><strong title={u.workflowName}>{u.workflowName}</strong></th>
      <td data-label="Node">{u.nodeName}</td>
      <td data-label="Modell">{u.modelId?<code className="system-models-id">{u.modelId}</code>:<span className="system-models-missing">Nicht fest eingetragen</span>}</td>
      <td data-label="Passende Klasse">{s?<span className="config-badge link">{s.label}</span>:"–"}</td>
     </tr>;})}
     {!shown.length&&<tr><td colSpan={4} className="setup-table-empty">Keine Treffer.</td></tr>}</tbody>
    </table></div>
    {shown.length>0&&<TablePager page={current} total={shown.length} noun="Nodes" onPage={setPage}/>}
   </>:<p className="config-note">Alle Modell-Nodes außerhalb der Agenten nutzen eine Klasse.</p>}
   <p className="config-note">Geprüft {new Date(view.scannedAt).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"})} beim Öffnen dieses Reiters.</p>
  </section>}
  {editing&&view&&<ConfigDrawer id="system-model-drawer-title" title={editing.label} subtitle={<><code>{editing.classKey}</code> · {editing.purpose}</>} onClose={close} blockEscape={confirmationOpen}
   footer={editing.locked?undefined:<><button type="button" className="secondary" disabled={saving||!changed} onClick={()=>setDraft(editing.modelId)}>Änderungen verwerfen</button>
    <button type="button" disabled={saving||!changed||confirmationOpen} onClick={confirmSave}>{saving?"Speichert…":"Speichern"}</button></>}>
   {editing.locked?<p className="config-warning" role="status"><strong aria-hidden="true">!</strong><span>Diese Klasse ist gesperrt: Ein Wechsel des Embedding-Modells macht alle gespeicherten Vektoren unbrauchbar und braucht eine Neuindexierung. Aktuell: <code>{editing.modelId}</code>.</span></p>
   :editing.kind==="chat"?<fieldset className="system-models-choices"><legend>Modell</legend>
     {choices.map(id=><label key={id} className={"system-models-choice"+(draft===id?" selected":"")}>
      <input type="radio" name="system-model" checked={draft===id} disabled={saving} onChange={()=>setDraft(id)}/>
      <span className="system-models-stack"><code className="system-models-id">{id}</code><small>{anyProviderClass(editing.classKey)&&providerLabel(providerForModel(id))+" · "}{(()=>{const p=priceFor(view.prices,id);return p?usd(p.inputUsd)+" Eingabe"+(p.outputUsd!==null?" · "+usd(p.outputUsd)+" Ausgabe":""):"Preis nicht hinterlegt";})()}</small></span>
      {id===editing.modelId&&<span className="config-badge link">Aktuell</span>}
     </label>)}
     <small className="muted">{anyProviderClass(editing.classKey)?"Auswahl aus allen freigegebenen Modellen des Modellkatalogs. Weitere Anbieter erscheinen, sobald ihr Schlüssel hinterlegt und ein Modell freigegeben ist. Ein anderer Anbieter als bei „Anspruchsvoll“ findet eher blinde Flecken, weil diese Klasse den Plan schreibt.":"Auswahl aus den freigegebenen OpenAI-Modellen des Modellkatalogs."} Preise aus der Tabelle ModelPricing, Standard-Tarif.</small>
    </fieldset>
   :<label>Modell-ID{editing.kind==="transcription"&&<small className="muted"> · Abrechnung pro Audiominute</small>}<input value={draft} maxLength={128} disabled={saving} onChange={e=>setDraft(e.target.value.trim())}/><small className="muted">OpenAI-Modell-ID für diese Klasse, z. B. für Bilder <code>gpt-image-…</code>, für Transkription <code>gpt-transcribe</code>.</small></label>}
   {changed&&<p className="config-warning" role="status"><strong aria-hidden="true">!</strong><span>Wechsel von <strong>{editing.modelId}</strong> auf <strong>{draft}</strong>. Gilt ab dem nächsten Lauf für {plural(usageCounts(view.usage,editing.classKey).workflows,"Workflow","Workflows")} dieser Klasse.</span></p>}
   {error&&<p role="alert" className="error">{error}</p>}
   <div className="stack"><h3 className="setup-drawer-section">Verwendungen</h3>
    <ul className="system-models-usage">{view.usage.filter(u=>u.classKey===editing.classKey).map(u=><li key={u.workflowId+"/"+u.nodeName}><span>{u.workflowName}</span><small>{u.nodeName}</small></li>)}
     {!view.usage.some(u=>u.classKey===editing.classKey)&&<li><span className="muted">Noch kein Workflow nutzt diese Klasse.</span></li>}</ul></div>
   <SetupInfo>Fehlt die Klasse in n8n, laufen die Workflows mit ihrem hinterlegten Ersatzmodell weiter.</SetupInfo>
  </ConfigDrawer>}
  {confirmationDialog}
 </>;
}
