"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";

type Source="portal"|"env"|"none";
type Status={source:Source;host:string;port:number;user:string;from:string;fromName:string;checkedAt:string|null};
type Draft={host:string;port:string;user:string;password:string;from:string;fromName:string};

const stateLabel:Record<Source,string>={portal:"✓ Geprüft",env:"Server-Datei (.env)",none:"Nicht eingerichtet"};
const stateClass:Record<Source,string>={portal:"ok",env:"unknown",none:"failed"};
const when=(iso:string|null)=>iso?new Date(iso).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"";
const isStatus=(v:unknown):v is Status=>{const s=v as Status;return !!s&&["portal","env","none"].includes(s.source)&&typeof s.host==="string"&&typeof s.port==="number"&&typeof s.user==="string"&&typeof s.from==="string"&&typeof s.fromName==="string";};
const draftOf=(s:Status|null):Draft=>({host:s?.host??"",port:String(s?.port??587),user:s?.user??"",password:"",from:s?.from??"",fromName:s?.fromName||"AI-XForce"});

/** n8n Setup → E-Mail: Systemkonto des Portals (Passwort vergessen, Testmail). Gespeichert wird nur nach erfolgreicher SMTP-Anmeldung. */
export function MailSettingsPanel(){
  const [status,setStatus]=useState<Status|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState<""|"save"|"test">("");
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState<Draft>(draftOf(null));
  const [error,setError]=useState(""),[message,setMessage]=useState("");
  const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
  const lastAttempt=useRef(0),sequence=useRef(0),blocked=useRef(true);
  blocked.current=loading||!!busy||editing||confirmationOpen;

  const load=useCallback(async()=>{
    const seq=++sequence.current;lastAttempt.current=Date.now();setLoading(true);setError("");
    try{
      const res=await fetch("/api/portal-mail",{cache:"no-store"}),data=await res.json();
      if(!res.ok)throw Error(data.error||"Status nicht verfügbar.");
      if(!isStatus(data))throw Error("Ungültige Antwort.");
      if(seq===sequence.current)setStatus(data);
    }catch(e){if(seq===sequence.current)setError(e instanceof Error?e.message:"Status nicht verfügbar.");}
    finally{if(seq===sequence.current)setLoading(false);}
  },[]);
  useEffect(()=>{void load();const onVisible=()=>{if(shouldAutoSync({now:Date.now(),lastAttempt:lastAttempt.current,visible:document.visibilityState==="visible",blocked:blocked.current}))void load();};
    document.addEventListener("visibilitychange",onVisible);return()=>{++sequence.current;document.removeEventListener("visibilitychange",onVisible);};},[load]);

  async function post(body:object,kind:"save"|"test"){
    setBusy(kind);setError("");setMessage("");
    try{
      const res=await fetch("/api/portal-mail",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const data=await res.json();if(!res.ok)throw Error(data.error||"Nicht bestätigt.");
      if(!isStatus(data))throw Error("Ungültige Antwort.");
      setStatus(data);lastAttempt.current=Date.now();setMessage(typeof (data as {message?:unknown}).message==="string"?String((data as {message?:unknown}).message):"Erledigt.");
      if(kind==="save"){setEditing(false);setDraft(draftOf(data));}
    }catch(e){setError(e instanceof Error?e.message:"Nicht bestätigt.");}
    finally{setBusy("");}
  }
  const passwordNeeded=!status||status.source!=="portal"||draft.host.trim()!==status.host||draft.user.trim()!==status.user;
  const complete=draft.host.trim()&&draft.user.trim()&&draft.from.trim()&&Number(draft.port)>0&&(!passwordNeeded||draft.password);
  function confirmSave(e:React.FormEvent){
    e.preventDefault();if(!complete||busy)return;
    confirmAction({title:"Systemkonto prüfen und speichern?",confirmLabel:"Prüfen und speichern",
      description:<><p>Das Portal meldet sich mit diesen Angaben beim SMTP-Server an und speichert sie nur bei Erfolg; sonst bleibt der bisherige Zugang aktiv.</p><p className="muted">Das Passwort liegt danach nur geschützt im Portal-Datenverzeichnis und wird nie wieder angezeigt.</p></>,
      onConfirm:()=>void post({action:"save",host:draft.host.trim(),port:Number(draft.port),user:draft.user.trim(),password:draft.password,from:draft.from.trim(),fromName:draft.fromName.trim()},"save")});
  }
  const set=(k:keyof Draft)=>(e:React.ChangeEvent<HTMLInputElement>)=>setDraft(d=>({...d,[k]:e.target.value}));

  return <div className="panel stack">
    <div className="workforce-connection-heading"><h2>E-Mail</h2>{loading&&<span className="muted">Status wird geladen…</span>}</div>
    <p className="muted">Das Systemkonto verschickt Portal-Mails wie „Passwort vergessen“. Wie die KI-Mitarbeiter E-Mails senden, steht in n8n in der Datentabelle „Email Settings“.</p>
    {status&&<article className="provider-key-card">
      <div className="provider-key-head"><strong>Systemkonto</strong><span className={"provider-key-state "+stateClass[status.source]}>{stateLabel[status.source]}</span></div>
      {status.source!=="none"?<dl className="mail-account-facts">
        <div><dt>SMTP-Server</dt><dd>{status.host}</dd></div>
        <div><dt>Port · Verschlüsselung</dt><dd>{status.port} · {status.port===465?"TLS":"STARTTLS"}</dd></div>
        <div><dt>Anmeldename</dt><dd>{status.user}</dd></div>
        <div><dt>Passwort</dt><dd>gespeichert <code>••••••••</code></dd></div>
        <div><dt>Absender</dt><dd>{status.fromName} &lt;{status.from}&gt;</dd></div>
        <div><dt>Genutzt für</dt><dd>Passwort vergessen</dd></div>
      </dl>:<p className="provider-key-meta">Ohne Systemkonto verweist „Passwort vergessen“ an den Administrator.</p>}
      {status.source==="env"&&<p className="provider-key-meta">Die Werte stammen aus der Server-Datei (<code>SMTP_*</code>). Speichern übernimmt sie ins Portal; danach gilt nur noch der Portal-Zugang.</p>}
      {status.checkedAt&&<p className="provider-key-meta">Geprüft · {when(status.checkedAt)}</p>}
      {editing?<form className="stack" onSubmit={confirmSave}>
        <div className="form-grid">
          <label>SMTP-Server<input required value={draft.host} onChange={set("host")} placeholder="smtp.example.com" autoComplete="off" spellCheck={false}/></label>
          <label>Port<input required type="number" min={1} max={65535} value={draft.port} onChange={set("port")}/></label>
          <label>Anmeldename<input required value={draft.user} onChange={set("user")} autoComplete="off" spellCheck={false}/></label>
          <label>Passwort<input type="password" required={passwordNeeded} value={draft.password} onChange={set("password")} autoComplete="new-password" placeholder={passwordNeeded?"":"Leer lassen = unverändert"}/></label>
          <label>Absenderadresse<input required type="email" value={draft.from} onChange={set("from")} placeholder="system@example.com"/></label>
          <label>Absendername<input value={draft.fromName} onChange={set("fromName")} maxLength={80}/></label>
        </div>
        <p className="provider-key-meta">Port 587 nutzt STARTTLS, Port 465 TLS. Unverschlüsselte Verbindungen sind nicht möglich.</p>
        <div className="actions"><button type="submit" disabled={!complete||!!busy}>{busy==="save"?"Wird geprüft…":"Prüfen und speichern"}</button><button type="button" className="secondary" disabled={!!busy} onClick={()=>{setEditing(false);setDraft(draftOf(status));}}>Abbrechen</button></div>
      </form>:<div className="actions">
        <button type="button" className="secondary" disabled={!!busy} onClick={()=>{setDraft(draftOf(status));setEditing(true);setMessage("");}}>{status.source==="none"?"Systemkonto einrichten":"Systemkonto bearbeiten"}</button>
        {status.source!=="none"&&<button type="button" className="secondary" disabled={!!busy} onClick={()=>void post({action:"test"},"test")}>{busy==="test"?"Wird gesendet…":"Testmail an mich senden"}</button>}
      </div>}
    </article>}
    <p className="provider-key-meta">„Vom Server angenommen“ heißt nicht „im Postfach angekommen“. Kommt eine Mail nicht an: Spam-Ordner und die Freigabe der Absenderadresse beim Anbieter (SPF/DKIM) prüfen.</p>
    {error&&<p role="alert" className="error">{error}</p>}
    {message&&<p role="status" className="success">{message}</p>}
    {confirmationDialog}
  </div>;
}
