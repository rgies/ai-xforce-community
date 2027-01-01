"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {creditHint,creditText,OPENAI_BILLING_URL,parseCreditInput,type CreditEstimate} from "@/lib/openai-credit-policy";
import {formatUsd} from "@/lib/provider-cost-policy";
import {ConfigCardHead,ConfigDrawer,SetupInfo} from "@/components/system-config-ui";

type State={entry:{balanceUsd:number;enteredAt:string}|null;estimate:CreditEstimate|null};
const when=(iso:string)=>new Date(iso).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"});

/** OpenAI-Guthaben (geschätzt): eingetragener Stand minus gemeldete Kosten. Braucht den Admin-Schlüssel für den Kostenabruf. */
export function OpenAiCreditCard({hasAdminKey}:{hasAdminKey:boolean}){
  const [state,setState]=useState<State|null>(null),[editing,setEditing]=useState(false),[draft,setDraft]=useState("");
  const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
  const lastAttempt=useRef(0),sequence=useRef(0),blocked=useRef(true);
  blocked.current=loading||busy||editing;
  const load=useCallback(async()=>{
    const seq=++sequence.current;lastAttempt.current=Date.now();setLoading(true);
    try{
      const res=await fetch("/api/workforce/openai-credit",{cache:"no-store"}),data=await res.json();
      if(!res.ok)throw Error(data.error||"Guthaben nicht verfügbar.");
      if(seq===sequence.current){setState(data);setError("");}
    }catch(e){if(seq===sequence.current)setError(e instanceof Error?e.message:"Guthaben nicht verfügbar.");}
    finally{if(seq===sequence.current)setLoading(false);}
  },[]);
  useEffect(()=>{if(!hasAdminKey)return;void load();
    const onVisible=()=>{if(shouldAutoSync({now:Date.now(),lastAttempt:lastAttempt.current,visible:document.visibilityState==="visible",blocked:blocked.current}))void load();};
    document.addEventListener("visibilitychange",onVisible);return()=>{++sequence.current;document.removeEventListener("visibilitychange",onVisible);};},[load,hasAdminKey]);
  async function save(balanceUsd:number|null){
    if(busy)return;
    ++sequence.current;setLoading(false);setBusy(true);setError("");setMessage("");
    try{
      const res=await fetch("/api/workforce/openai-credit",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({balanceUsd})}),data=await res.json();
      if(!res.ok)throw Error(data.error||"Speichern nicht bestätigt. Bitte Stand prüfen.");
      setState(data);setEditing(false);setMessage(balanceUsd===null?"Schätzung ausgeschaltet.":"Guthaben gespeichert.");
    }catch(e){setError(e instanceof Error?e.message:"Speichern nicht bestätigt. Bitte Stand prüfen.");}
    finally{setBusy(false);}
  }
  const close=useCallback(()=>{if(!busy){setEditing(false);setError("");}},[busy]);
  const open=()=>{setDraft("");setError("");setMessage("");setEditing(true);};
  const {entry,estimate}=state??{entry:null,estimate:null},value=parseCreditInput(draft);
  const hint=estimate?creditHint(estimate):"",warn=!!estimate&&(estimate.state!=="ok"||estimate.low);
  return <section className="config-card" id="openai-guthaben">
    <ConfigCardHead title="OpenAI-Guthaben" text="Geschätzt aus deiner letzten Eingabe und den gemeldeten Kosten"
      aside={hasAdminKey&&entry&&estimate?<span className={"config-badge "+(warn?"warn":"ok")}>{creditText(estimate)}</span>:undefined}/>
    {!hasAdminKey?<p className="config-note">Dafür zuerst oben den Schlüssel „OpenAI Admin“ einrichten; er liefert die Kosten.</p>:<>
      <p className="config-note">{!state?(loading?"Wird geladen…":"Stand unbekannt."):!entry?"Noch kein Guthaben eingetragen.":
        "Eingetragen: "+formatUsd(entry.balanceUsd)+" am "+when(entry.enteredAt)+(estimate?.state==="ok"&&estimate.dailyUsd!==null?" · Verbrauch zuletzt "+formatUsd(estimate.dailyUsd)+" pro Tag":"")+(estimate?"":" · Kosten gerade nicht verfügbar")}</p>
      {hint&&<p className="config-warning" role="status"><strong aria-hidden="true">!</strong><span>{hint}</span></p>}
      {error&&!editing&&<p role="alert" className="error">{error}</p>}
      {message&&<p role="status" className="success">{message}</p>}
      <div className="config-card-foot"><button type="button" disabled={!state||busy} onClick={open}>{entry?"Neuen Stand eintragen":"Guthaben eintragen"}</button></div>
    </>}
    {editing&&<ConfigDrawer id="openai-credit-title" title="Guthaben eintragen" subtitle="Stand aus der OpenAI-Abrechnung" onClose={close}
      footer={<><button type="button" className="secondary" disabled={busy} onClick={close}>Abbrechen</button><button type="submit" form="openai-credit-form" disabled={value===null||busy}>{busy?"Wird gespeichert…":"Speichern"}</button></>}>
      <form id="openai-credit-form" className="stack" onSubmit={e=>{e.preventDefault();if(value!==null)void save(value);}}>
        <p><a className="config-link" href={OPENAI_BILLING_URL} target="_blank" rel="noopener noreferrer">OpenAI-Abrechnung öffnen ↗</a></p>
        <label>Aktuelles Guthaben in US-Dollar<input inputMode="decimal" autoComplete="off" value={draft} placeholder="z. B. 84,20" onChange={e=>setDraft(e.target.value)} autoFocus/></label>
        {draft.trim()&&value===null&&<p className="config-note">Bitte einen Betrag ohne Tausenderpunkt eingeben, zum Beispiel 1234,50.</p>}
        <SetupInfo>OpenAI gibt den Stand nicht per Schnittstelle heraus. Nach jeder Aufladung hier den neuen Stand eintragen. Administratoren bekommen eine Nachricht, sobald das Guthaben für weniger als 7 Tage reicht.</SetupInfo>
        {error&&<p role="alert" className="error">{error}</p>}
        {entry&&<button type="button" className="secondary" disabled={busy} onClick={()=>void save(null)}>Schätzung ausschalten</button>}
      </form>
    </ConfigDrawer>}
  </section>;
}
