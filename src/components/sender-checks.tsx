"use client";
import {useState} from "react";
import type {SenderRow} from "@/lib/agent-mail";

const when=(iso:string|null)=>iso?new Date(iso).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"";

/** Modus 3: je KI-Mitarbeiter eine echte Testmail im Namen seiner Adresse über das Systemkonto an den Freigabeempfänger. */
export function SenderChecks({rows,onChecked}:{rows:SenderRow[];onChecked:()=>void}){
  const [busy,setBusy]=useState<number|"all"|null>(null),[error,setError]=useState(""),[message,setMessage]=useState("");
  async function check(memberId:number):Promise<string>{
    const res=await fetch("/api/workforce/email-settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"test",memberId})});
    const data=await res.json().catch(()=>({}));
    if(!res.ok)throw Error(data.error||"Prüfung nicht bestätigt.");
    return typeof data.message==="string"?data.message:"Geprüft.";
  }
  async function run(ids:number[],mode:number|"all"){
    setBusy(mode);setError("");setMessage("");
    const failed:string[]=[];let last="";
    for(const id of ids){try{last=await check(id);}catch(e){failed.push((rows.find(r=>r.memberId===id)?.name??id)+": "+(e instanceof Error?e.message:"Fehler"));}}
    if(failed.length)setError(failed.join(" · "));else setMessage(ids.length>1?"Testmails gesendet. Absender im Posteingang prüfen.":last);
    setBusy(null);onChecked();
  }
  const ready=rows.filter(r=>r.email);
  return <div className="stack">
    <div className="provider-key-head"><strong>Absenderadressen in Modus 3</strong>
      {ready.length>1&&<button type="button" className="secondary" disabled={busy!==null} onClick={()=>void run(ready.map(r=>r.memberId),"all")}>{busy==="all"?"Wird geprüft…":"Alle Absender prüfen"}</button>}
    </div>
    <p className="provider-key-meta">Je Prüfung geht eine Testmail im Namen der Adresse an den Freigabeempfänger. „Angenommen“ heißt: Der Server erlaubt das Senden. Ob er den Absender umschreibt, siehst du nur in der Testmail.</p>
    <div className="setup-table-wrap"><table className="setup-table">
      <thead><tr><th scope="col">KI-Mitarbeiter</th><th scope="col">Adresse (Personalakte)</th><th scope="col">Prüfung „Senden als“</th><th scope="col">Aktionen</th></tr></thead>
      <tbody>{rows.map(r=><tr key={r.memberId}>
        <th scope="row">{r.name}</th>
        <td data-label="Adresse">{r.email||<span className="muted">keine Adresse</span>}</td>
        <td data-label="Prüfung">{!r.email?<span className="muted">Sendet nicht · Adresse in der Personalakte eintragen</span>:r.check?<><span className={"config-badge "+(r.check.status==="accepted"?"ok":"warn")}>{r.check.status==="accepted"?"Angenommen":"Abgelehnt"+(r.check.detail?" ("+r.check.detail+")":"")}</span>{r.check.checkedAt&&<span className="provider-key-meta"> · {when(r.check.checkedAt)}</span>}</>:<span className="muted">Noch nicht geprüft</span>}</td>
        <td data-label="Aktionen"><div className="setup-actions">{r.email&&<button type="button" className="secondary" disabled={busy!==null} onClick={()=>void run([r.memberId],r.memberId)}>{busy===r.memberId?"Wird geprüft…":"Prüfen"}</button>}</div></td>
      </tr>)}</tbody>
    </table></div>
    {error&&<p role="alert" className="error">{error}</p>}
    {message&&<p role="status" className="success">{message}</p>}
  </div>;
}
