"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {parseProviderKeyList,providerKeyInfo,validProviderKey,type ProviderId,type ProviderKeyStatus} from "@/lib/provider-keys";
import {ConfigCardHead,ConfigDrawer,SetupInfo} from "@/components/system-config-ui";

const stateLabel={ok:"✓ Verbunden",failed:"! Test fehlgeschlagen",unknown:"Nicht geprüft"} as const;
const stateTone={ok:"ok",failed:"warn",unknown:""} as const;
const when=(iso:string|null)=>iso?new Date(iso).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"";
/** Kurzform eines Prüffehlers, z. B. „HTTP 401“, sonst „Details“. */
const shortError=(message:string)=>message.match(/\bHTTP\s?\d{3}\b/i)?.[0].toUpperCase().replace(/HTTP\s?/,"HTTP ")??"";

/** KI-Anbieter: Status je Schlüssel, gespeicherte Schlüssel testen, neue Schlüssel prüfen und ersetzen. */
export function ProviderKeysPanel({onProviders}:{onProviders?:(list:ProviderKeyStatus[]|null)=>void}){
  const [providers,setProviders]=useState<ProviderKeyStatus[]|null>(null);
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState<ProviderId|null>(null);
  const [editing,setEditing]=useState<ProviderId|null>(null),[draft,setDraft]=useState(""),[details,setDetails]=useState<ProviderId|null>(null);
  const [error,setError]=useState(""),[message,setMessage]=useState("");
  const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
  const lastAttempt=useRef(0),sequence=useRef(0),blocked=useRef(true);
  blocked.current=loading||!!busy||!!editing||confirmationOpen;
  useEffect(()=>{onProviders?.(providers);},[providers,onProviders]);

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
  const closeEditor=useCallback(()=>{if(busy)return;setEditing(null);setDraft("");},[busy]);

  const checked=providers?.filter(p=>p.status==="ok").length??0;
  const edited=editing?providerKeyInfo[editing]:null,valid=editing?validProviderKey(editing,draft.trim()):false;
  return <div className="stack">
    <section className="config-card">
      <ConfigCardHead title="KI-Anbieter" text="API-Schlüssel, Modellnutzung und Kostenabruf"
        aside={loading&&!providers?<span>Status wird geladen…</span>:providers&&<span className={"config-badge "+(checked===providers.length?"ok":"link")}>{checked} von {providers.length} geprüft</span>}/>
      {providers&&<div className="setup-table-wrap"><table className="setup-table">
        <thead><tr><th scope="col">Anbieter</th><th scope="col">Status</th><th scope="col">Aktionen</th></tr></thead>
        <tbody>{providers.map(p=>{const info=providerKeyInfo[p.provider],code=shortError(p.message);
          return <tr key={p.provider}>
            <th scope="row"><span className="setup-provider"><span className="config-monogram" aria-hidden="true">{info.short}</span>
              <span><strong>{info.label}{info.required&&" · Pflicht"}</strong><small>{info.purpose}{p.last4&&<> · <code>…{p.last4}</code></>}</small></span></span></th>
            <td data-label="Status"><span className="setup-status-cell">
              <span className={"config-badge "+stateTone[p.status]+(info.required&&p.status==="unknown"?" warn":"")} title={p.checkedAt?(p.message||"Geprüft")+" · "+when(p.checkedAt):info.hint}>{stateLabel[p.status]}</span>
              {p.status==="failed"&&<button type="button" className="setup-details" aria-expanded={details===p.provider} onClick={()=>setDetails(d=>d===p.provider?null:p.provider)}>{code?code+" · ":""}Details ›</button>}
            </span>
            {details===p.provider&&p.status==="failed"&&<small className="setup-detail-text">{p.message||"Keine Fehlermeldung"}{p.checkedAt&&" · "+when(p.checkedAt)}</small>}</td>
            <td data-label="Aktionen"><div className="setup-actions">
              <button type="button" className="secondary" disabled={!!busy||!!editing} onClick={()=>void send(p.provider)}>{busy===p.provider?"Wird getestet…":"Testen"}</button>
              <button type="button" className="secondary" aria-label={info.label+"-Schlüssel ersetzen"} disabled={!!busy||!!editing} onClick={()=>{setDraft("");setEditing(p.provider);setMessage("");setError("");}}>Ersetzen</button>
            </div></td>
          </tr>;})}</tbody>
      </table></div>}
      {error&&!editing&&<p role="alert" className="error">{error}</p>}
      {message&&<p role="status" className="success">{message}</p>}
    </section>
    <SetupInfo>Pflicht ist nur der OpenAI-Schlüssel; optionale Anbieter lassen sich separat prüfen. Schlüssel bleiben in den n8n-Credentials, das Portal zeigt danach nur die letzten vier Zeichen. Per Skript gesetzte Schlüssel bleiben „Nicht geprüft“, bis sie getestet sind.</SetupInfo>
    {editing&&edited&&<ConfigDrawer id="provider-key-drawer-title" title={edited.label+"-Schlüssel ersetzen"} subtitle={edited.purpose} onClose={closeEditor} blockEscape={confirmationOpen}
      footer={<><button type="button" className="secondary" onClick={closeEditor} disabled={busy===editing}>Abbrechen</button><button type="submit" form="provider-key-form" disabled={!valid||!!busy}>{busy===editing?"Wird geprüft…":"Prüfen und speichern"}</button></>}>
      <form id="provider-key-form" className="stack" onSubmit={e=>{e.preventDefault();confirmReplace(editing);}}>
        <label>Neuer Schlüssel<input type="password" autoComplete="off" spellCheck={false} value={draft} placeholder={edited.placeholder} onChange={e=>setDraft(e.target.value)} autoFocus/></label>
        {draft&&!valid&&<p className="config-note">Das Format passt nicht zu {edited.label}.</p>}
        <SetupInfo>{edited.hint} Der Schlüssel wird zuerst beim Anbieter geprüft und nur bei Erfolg in n8n gespeichert.</SetupInfo>
        {error&&<p role="alert" className="error">{error}</p>}
      </form>
    </ConfigDrawer>}
    {confirmationDialog}
  </div>;
}
