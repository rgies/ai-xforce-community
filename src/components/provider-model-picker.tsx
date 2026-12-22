"use client";
import {useEffect,useState} from "react";
import {filterProviderModels,keyProviderForModel,parseProviderModelList,type ProviderModelList} from "@/lib/provider-keys";
import {modelIdPrefixHint,providerForModel,providerLabel,validModelId,type ModelProvider} from "@/lib/model-settings";

type State={provider:ModelProvider;list:ProviderModelList|null;error:string};
/** Modell wählen: Suchfeld mit der Modellliste des Anbieters (über n8n). Ohne Liste bleibt die freie Eingabe der Modell-ID. */
export function ProviderModelPicker({provider,value,onChange,onAdd,allowed,disabled,full}:{provider:ModelProvider;value:string;onChange:(value:string)=>void;onAdd:(id:string)=>void;allowed:string[];disabled:boolean;full:boolean}){
 const [state,setState]=useState<State|null>(null),[attempt,setAttempt]=useState(0),[added,setAdded]=useState("");
 useEffect(()=>{
  const abort=new AbortController(),key=keyProviderForModel(provider);setState(null);setAdded("");
  void(async()=>{
   try{
    const res=await fetch("/api/workforce/provider-keys?models="+key,{cache:"no-store",signal:abort.signal}),data=await res.json();
    if(!res.ok)throw Error(data.error||"Modellliste nicht verfügbar.");
    const list=parseProviderModelList(data,key);if(!list)throw Error("Modellliste nicht verfügbar.");
    setState({provider,list,error:list.status==="ok"?"":list.status==="not-configured"?"Der "+providerLabel(provider)+"-Schlüssel fehlt oder wird abgelehnt.":providerLabel(provider)+" ist gerade nicht erreichbar."});
   }catch(e){if(!abort.signal.aborted)setState({provider,list:null,error:e instanceof Error?e.message:"Modellliste nicht verfügbar."});}
  })();
  return()=>abort.abort();
 },[provider,attempt]);
 // Beim Anbieterwechsel nie kurz die Liste des vorigen Anbieters zeigen.
 const current=state?.provider===provider?state:null,models=current?.list?.status==="ok"?current.list.models:null;
 const id=value.trim(),shown=models?filterProviderModels(models,value):[],listed=!!models?.some(m=>m.id===id);
 const canAdd=!disabled&&!full&&validModelId(id)&&providerForModel(id)===provider&&!allowed.includes(id);
 function add(modelId:string){if(disabled||full||allowed.includes(modelId))return;onAdd(modelId);setAdded(modelId);}
 return <div className="stack model-picker">
  <label>{models?"Modell suchen oder ID eingeben":"Modell-ID hinzufügen"}<input value={value} maxLength={128} disabled={disabled} autoComplete="off" spellCheck={false} placeholder={"z. B. "+modelIdPrefixHint(provider)}
   onChange={e=>{onChange(e.target.value);setAdded("");}}
   onKeyDown={e=>{if(e.key!=="Enter")return;e.preventDefault();
    // Mit Liste fügt Enter nur eindeutige Treffer hinzu, nie einen halben Suchbegriff.
    if(!models||listed){if(canAdd)add(id);}else if(shown.length===1)add(shown[0].id);}}/></label>
  {!current&&<p role="status" className="muted model-picker-note">Modelle von {providerLabel(provider)} werden geladen…</p>}
  {current?.error&&<p role="status" className="muted model-picker-note">{current.error} Du kannst die Modell-ID von Hand eintragen. <button type="button" className="secondary" disabled={disabled} onClick={()=>setAttempt(n=>n+1)}>Erneut laden</button></p>}
  {models&&(shown.length?<ul className="model-picker-list" aria-label={"Verfügbare Modelle von "+providerLabel(provider)}>{shown.map(m=>{const has=allowed.includes(m.id);return <li key={m.id}>
   <button type="button" disabled={disabled||full||has} aria-label={has?m.id+", bereits freigegeben":m.id+" hinzufügen"} onClick={()=>add(m.id)}>
    <span><strong>{m.id}</strong>{m.label!==m.id&&<small>{m.label}</small>}</span><span className={"config-badge"+(has?"":" link")} aria-hidden="true">{has?"Freigegeben":"＋ Hinzufügen"}</span>
   </button></li>;})}</ul>:<p role="status" className="muted model-picker-note">{models.length?"Kein gelistetes Modell passt zur Suche.":"Der Anbieter meldet keine Textmodelle."}</p>)}
  {(!models||canAdd&&!listed)&&<div className="actions"><button type="button" className="secondary" disabled={!canAdd} onClick={()=>add(id)}>{models?"Nicht gelistete ID hinzufügen":"Modell hinzufügen"}</button></div>}
  {id&&validModelId(id)&&providerForModel(id)!==provider&&!shown.length&&<p className="error">Gemini-IDs beginnen mit gemini-, Claude-IDs mit claude-; bitte den passenden Anbieter wählen.</p>}
  {full&&<p className="muted model-picker-note">Höchstens 100 Modelle können freigegeben sein.</p>}
  <p role="status" className={added?"success":"chat-visually-hidden"}>{added&&added+" hinzugefügt. Zum Übernehmen speichern."}</p>
 </div>;
}
