"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {parseProviderKeyList,providerKeyInfo,validProviderKey,type ProviderId,type ProviderKeyStatus} from "@/lib/provider-keys";

const stateLabel={ok:"✓ Verbunden",failed:"⚠ Test fehlgeschlagen",unknown:"Nicht geprüft"} as const;
const when=(iso:string|null)=>iso?new Date(iso).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"";

/** KI-Anbieter: Status je Schlüssel, gespeicherte Schlüssel testen, neue Schlüssel prüfen und ersetzen. */
export function ProviderKeysPanel(){
  const [providers,setProviders]=useState<ProviderKeyStatus[]|null>(null);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState<ProviderId|null>(null);
  const [editing,setEditing]=useState<ProviderId|null>(null),[draft,setDraft]=useState("");
  const [error,setError]=useState(""),[message,setMessage]=useState("");
  const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
  const lastAttempt=useRef(0),sequence=useRef(0),blocked=useRef(true);
  blocked.current=loading||!!busy||!!editing||confirmationOpen;

  const load=useCallback(async()=>{
    const seq=++sequence.current;lastAttempt.current=Date.now();setLoading(true);setError("");
    try{
      const res=await fetch("/api/workforce/provider-keys",{cache:"no-store"}),data=await res.json();
      if(!res.ok)throw Error(data.error||"Anbieterstatus nicht verfügbar.");
      const list=parseProviderKeyList(data);if(!list)throw Error("Ungültige Antwort.");
      if(seq===sequence.current)setProviders(list);
    }catch(e){if(seq===sequence.current)setError(e instanceof Error?e.message:"Anbieterstatus nicht verfügbar.");}
    finally{if(seq===sequence.current)setLoading(false);}
  },[]);
  useEffect(()=>{void load();const onVisible=()=>{if(shouldAutoSync({now:Date.now(),lastAttempt:lastAttempt.current,visible:document.visibilityState==="visible",blocked:blocked.current}))void load();};
    document.addEventListener("visibilitychange",onVisible);return()=>{++sequence.current;document.removeEventListener("visibilitychange",onVisible);};},[load]);

  async function send(provider:ProviderId,key?:string){
    setBusy(provider);setError("");setMessage("");
    try{
      const res=await fetch("/api/workforce/provider-keys",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(key===undefined?{action:"test",provider}:{action:"set",provider,key})});
      const data=await res.json();if(!res.ok)throw Error(data.error||"Nicht bestätigt.");
      const list=parseProviderKeyList(data);if(!list)throw Error("Ungültige Antwort.");
      setProviders(list);lastAttempt.current=Date.now();
      const now=list.find(p=>p.provider===provider);
      setMessage(key===undefined?providerKeyInfo[provider].label+": "+(now?.message||"geprüft"):providerKeyInfo[provider].label+": Schlüssel geprüft und gespeichert.");
      if(key!==undefined){setEditing(null);setDraft("");}
    }catch(e){setError(providerKeyInfo[provider].label+": "+(e instanceof Error?e.message:"Nicht bestätigt."));}
    finally{setBusy(null);}
  }
  function confirmReplace(provider:ProviderId){
    const key=draft.trim();if(!validProviderKey(provider,key)||busy)return;
    confirmAction({title:providerKeyInfo[provider].label+"-Schlüssel ersetzen?",confirmLabel:"Prüfen und ersetzen",
      description:<><p>Der neue Schlüssel wird zuerst beim Anbieter geprüft und nur bei Erfolg in n8n gespeichert; sonst bleibt der bisherige unverändert.</p><p className="muted">Laufende Agenten nutzen ihn ab ihrer nächsten Modellanfrage. Den alten Schlüssel danach beim Anbieter widerrufen.</p></>,
      onConfirm:()=>void send(provider,key)});
  }
  function closeEditor(){setEditing(null);setDraft("");}

  return <div className="panel stack">
    <div className="workforce-connection-heading"><h2>KI-Anbieter</h2>{loading&&<span className="muted">Status wird geladen…</span>}</div>
    <p className="muted">Schlüssel für Modellnutzung und Kostenabruf. Sie liegen nur als n8n-Credentials vor; das Portal zeigt danach nur die letzten vier Zeichen. Per Skript gesetzte Schlüssel erscheinen als „Nicht geprüft“, bis du sie testest.</p>
    {providers&&<div className="provider-key-grid">{providers.map(p=>{const info=providerKeyInfo[p.provider],open=editing===p.provider,valid=validProviderKey(p.provider,draft);
      return <article key={p.provider} className="provider-key-card">
        <div className="provider-key-head"><strong>{info.label}</strong><span className={"provider-key-state "+p.status}>{stateLabel[p.status]}</span></div>
        <div className="provider-key-row"><span>{info.purpose}</span>{p.last4&&<code>…{p.last4}</code>}</div>
        <p className="provider-key-meta">{p.checkedAt?(p.message||"Geprüft")+" · "+when(p.checkedAt):info.hint}</p>
        {open?<form className="stack" onSubmit={e=>{e.preventDefault();confirmReplace(p.provider);}}>
          <label>Neuer Schlüssel<input type="password" autoComplete="off" spellCheck={false} value={draft} placeholder={info.placeholder} onChange={e=>setDraft(e.target.value)} autoFocus/></label>
          {draft&&!valid&&<p className="provider-key-meta">Das Format passt nicht zu {info.label}.</p>}
          <div className="actions"><button type="submit" disabled={!valid||!!busy}>{busy===p.provider?"Wird geprüft…":"Prüfen und speichern"}</button><button type="button" className="secondary" onClick={closeEditor} disabled={busy===p.provider}>Abbrechen</button></div>
        </form>:<div className="actions">
          <button type="button" className="secondary" disabled={!!busy||!!editing} onClick={()=>{setDraft("");setEditing(p.provider);}}>Schlüssel ersetzen</button>
          <button type="button" className="secondary" disabled={!!busy||!!editing} onClick={()=>void send(p.provider)}>{busy===p.provider?"Wird getestet…":"Testen"}</button>
        </div>}
      </article>;})}</div>}
    {error&&<p role="alert" className="error">{error}</p>}
    {message&&<p role="status" className="success">{message}</p>}
    {confirmationDialog}
  </div>;
}
