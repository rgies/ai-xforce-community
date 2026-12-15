"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {parseAgentMailStatus,parseSenderRows,validAddress,type AgentMailMode,type AgentMailStatus,type SenderRow} from "@/lib/agent-mail";
import {MailboxAccounts} from "@/components/mailbox-accounts";
import {EmailAllowlist} from "@/components/email-allowlist";
import {SenderChecks} from "@/components/sender-checks";
import {ConfigCardHead,icons,type SectionStatus} from "@/components/system-config-ui";

type Source="portal"|"env"|"none";
type Status={source:Source;host:string;port:number;user:string;from:string;fromName:string;checkedAt:string|null};
type Draft={host:string;port:string;user:string;password:string;from:string;fromName:string};

const stateLabel:Record<Source,string>={portal:"✓ Geprüft",env:"Server-Datei (.env)",none:"Nicht eingerichtet"};
const stateClass:Record<Source,string>={portal:"ok",env:"unknown",none:"failed"};
const when=(iso:string|null)=>iso?new Date(iso).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"";
const isStatus=(v:unknown):v is Status=>{const s=v as Status;return !!s&&["portal","env","none"].includes(s.source)&&typeof s.host==="string"&&typeof s.port==="number"&&typeof s.user==="string"&&typeof s.from==="string"&&typeof s.fromName==="string";};
const draftOf=(s:Status|null):Draft=>({host:s?.host??"",port:String(s?.port??587),user:s?.user??"",password:"",from:s?.from??"",fromName:s?.fromName||"AI-XForce"});

/** n8n Setup → E-Mail: Systemkonto des Portals (Passwort vergessen, Testmail). Gespeichert wird nur nach erfolgreicher SMTP-Anmeldung. */
const modeInfo:{mode:1|2|3|4;title:string;text:string;ready:boolean}[]=[
  {mode:1,title:"Kein E-Mail-Versand",text:"KI-Mitarbeiter senden keine E-Mails; das Werkzeug ist für alle gesperrt.",ready:true},
  {mode:2,title:"Ein gemeinsames Konto",text:"Alle senden über das Systemkonto mit dessen Adresse; Absendername ist der KI-Mitarbeiter. Keine eigene Adresse nötig.",ready:true},
  {mode:3,title:"Systemkonto, eigene Absenderadresse",text:"Anmeldung über das Systemkonto, Absender ist die Adresse aus der Personalakte. Der Anbieter muss das Senden unter diesen Adressen erlauben; prüfbar je Adresse.",ready:true},
  {mode:4,title:"Eigenes Postfach je KI-Mitarbeiter",text:"Jeder sendet mit der Adresse aus seiner Personalakte und eigenem Zugang. Wer kein eingerichtetes Postfach hat, sendet nicht.",ready:true},
];

export function MailSettingsPanel({connected,onStatus}:{connected:boolean;onStatus?:(status:SectionStatus)=>void}){
  const [status,setStatus]=useState<Status|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState<""|"save"|"test">("");
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState<Draft>(draftOf(null));
  const [error,setError]=useState(""),[message,setMessage]=useState("");
  const [agents,setAgents]=useState<AgentMailStatus|null>(null),[agentsError,setAgentsError]=useState(""),[senders,setSenders]=useState<SenderRow[]|null>(null);
  const [alsoAgents,setAlsoAgents]=useState(true),[agentDraft,setAgentDraft]=useState<{mode:AgentMailMode;recipient:string}|null>(null),[agentBusy,setAgentBusy]=useState<""|"save"|"test">("");
  const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
  const lastAttempt=useRef(0),sequence=useRef(0),blocked=useRef(true);
  blocked.current=loading||!!busy||editing||!!agentDraft||!!agentBusy||confirmationOpen;

  const load=useCallback(async()=>{
    const seq=++sequence.current;lastAttempt.current=Date.now();setLoading(true);setError("");
    try{
      const res=await fetch("/api/portal-mail",{cache:"no-store"}),data=await res.json();
      if(!res.ok)throw Error(data.error||"Status nicht verfügbar.");
      if(!isStatus(data))throw Error("Ungültige Antwort.");
      if(seq===sequence.current)setStatus(data);
      if(connected){
        const r=await fetch("/api/workforce/email-settings",{cache:"no-store"}),d=await r.json().catch(()=>({}));
        const parsed=r.ok?parseAgentMailStatus(d):null;
        if(seq===sequence.current){setAgents(parsed);setSenders(parseSenderRows(d.senders));setAgentsError(parsed?"":(d.error||"E-Mail-Einstellungen in n8n nicht verfügbar."));}
      }
    }catch(e){if(seq===sequence.current)setError(e instanceof Error?e.message:"Status nicht verfügbar.");}
    finally{if(seq===sequence.current)setLoading(false);}
  },[connected]);
  useEffect(()=>{void load();const onVisible=()=>{if(shouldAutoSync({now:Date.now(),lastAttempt:lastAttempt.current,visible:document.visibilityState==="visible",blocked:blocked.current}))void load();};
    document.addEventListener("visibilitychange",onVisible);return()=>{++sequence.current;document.removeEventListener("visibilitychange",onVisible);};},[load]);

  useEffect(()=>{onStatus?.(status?{state:status.source==="portal"?"ok":status.source==="env"?"info":"warn",detail:status.source==="portal"?"Systemkonto geprüft":status.source==="env"?"Systemkonto aus Server-Datei":"Systemkonto fehlt"}:error?{state:"warn",detail:"Status nicht verfügbar"}:{state:"pending",detail:"Wird geladen…"});},[status,error,onStatus]);

  async function post(body:object,kind:"save"|"test"){
    setBusy(kind);setError("");setMessage("");
    try{
      const res=await fetch("/api/portal-mail",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const data=await res.json();if(!res.ok)throw Error(data.error||"Nicht bestätigt.");
      if(!isStatus(data))throw Error("Ungültige Antwort.");
      setStatus(data);lastAttempt.current=Date.now();
      const text=typeof (data as {message?:unknown}).message==="string"?String((data as {message?:unknown}).message):"Erledigt.";
      if((data as {agents?:{ok?:boolean}}).agents?.ok===false)setError(text);else setMessage(text);
      if(kind==="save"){setEditing(false);setDraft(draftOf(data));void load();}
    }catch(e){setError(e instanceof Error?e.message:"Nicht bestätigt.");}
    finally{setBusy("");}
  }
  const passwordNeeded=!status||status.source!=="portal"||draft.host.trim()!==status.host||draft.user.trim()!==status.user;
  const complete=draft.host.trim()&&draft.user.trim()&&draft.from.trim()&&Number(draft.port)>0&&(!passwordNeeded||draft.password);
  function confirmSave(e:React.FormEvent){
    e.preventDefault();if(!complete||busy)return;
    confirmAction({title:"Systemkonto prüfen und speichern?",confirmLabel:"Prüfen und speichern",
      description:<><p>Das Portal meldet sich mit diesen Angaben beim SMTP-Server an und speichert sie nur bei Erfolg; sonst bleibt der bisherige Zugang aktiv.</p><p className="muted">Das Passwort liegt danach nur geschützt im Portal-Datenverzeichnis und wird nie wieder angezeigt.</p></>,
      onConfirm:()=>void post({action:"save",host:draft.host.trim(),port:Number(draft.port),user:draft.user.trim(),password:draft.password,from:draft.from.trim(),fromName:draft.fromName.trim(),agents:!!agents&&alsoAgents},"save")});
  }
  async function agentPost(body:object,kind:"save"|"test"){
    setAgentBusy(kind);setError("");setMessage("");
    try{
      const res=await fetch("/api/workforce/email-settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const data=await res.json();if(!res.ok)throw Error(data.error||"Nicht bestätigt.");
      if(kind==="save"){const parsed=parseAgentMailStatus(data);if(!parsed)throw Error("Ungültige Antwort.");setAgents(parsed);setAgentDraft(null);setMessage("E-Mail der KI-Mitarbeiter gespeichert.");if(parsed.mode===3)void load();}
      else setMessage(typeof data.message==="string"?data.message:"Testmail gesendet.");
      lastAttempt.current=Date.now();
    }catch(e){setError("KI-Mitarbeiter: "+(e instanceof Error?e.message:"Nicht bestätigt."));}
    finally{setAgentBusy("");}
  }
  function confirmAgentSave(e:React.FormEvent){
    e.preventDefault();if(!agentDraft||!agents||!validAddress(agentDraft.recipient.trim())||agentBusy)return;
    confirmAction({title:"E-Mail der KI-Mitarbeiter speichern?",confirmLabel:"Speichern",
      description:<p>{agentDraft.mode===1?"Kein KI-Mitarbeiter kann danach E-Mails senden, auch bereits freigegebene nicht.":agentDraft.mode===4?"KI-Mitarbeiter senden danach nur noch über ihr eigenes Postfach; wer keins hat, kann nicht senden.":agentDraft.mode===3?"KI-Mitarbeiter senden danach über das Systemkonto mit der Adresse aus ihrer Personalakte; wer keine Adresse hat, kann nicht senden. Lehnt der Anbieter eine Adresse ab, scheitert der Versand.":"Jeder KI-Mitarbeiter kann im Admin-Chat über das Systemkonto an den Empfänger senden."} Die Einstellung gilt sofort, auch für schon freigegebene E-Mails.</p>,
      onConfirm:()=>void agentPost({action:"set",mode:agentDraft.mode,approvalRecipient:agentDraft.recipient.trim()},"save")});
  }
  const smtpDiffers=!!(agents?.smtp&&status&&status.source!=="none"&&(agents.smtp.host!==status.host||agents.smtp.user!==status.user));
  const set=(k:keyof Draft)=>(e:React.ChangeEvent<HTMLInputElement>)=>setDraft(d=>({...d,[k]:e.target.value}));

  return <section id="email" className="config-card">
    <ConfigCardHead icon={icons.mail} title="E-Mail" text="Systemkonto und E-Mail der KI-Mitarbeiter verwalten." aside={loading&&!status?<span>Status wird geladen…</span>:undefined}/>
    {status&&<article className="provider-key-card">
      <div className="provider-key-head"><strong>Systemkonto</strong><span className={"provider-key-state "+stateClass[status.source]}>{stateLabel[status.source]}</span></div>
      {status.source!=="none"?<dl className="mail-account-facts">
        <div><dt>SMTP-Server</dt><dd>{status.host}</dd></div>
        <div><dt>Port · Verschlüsselung</dt><dd>{status.port} · {status.port===465?"TLS":"STARTTLS"}</dd></div>
        <div><dt>Anmeldename</dt><dd>{status.user}</dd></div>
        <div><dt>Passwort</dt><dd>gespeichert <code>••••••••</code></dd></div>
        <div><dt>Absender</dt><dd>{status.fromName} &lt;{status.from}&gt;</dd></div>
        <div><dt>Genutzt für</dt><dd>Passwort vergessen{(agents?.mode===2||agents?.mode===3)&&!smtpDiffers?" · KI-Mitarbeiter":""}</dd></div>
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
        {agents&&<label className="checkbox-label"><input type="checkbox" checked={alsoAgents} onChange={e=>setAlsoAgents(e.target.checked)}/>Auch für E-Mails der KI-Mitarbeiter (n8n-Credential „AI-XForce SMTP“, Absenderadresse)</label>}
        <div className="actions"><button type="submit" disabled={!complete||!!busy}>{busy==="save"?"Wird geprüft…":"Prüfen und speichern"}</button><button type="button" className="secondary" disabled={!!busy} onClick={()=>{setEditing(false);setDraft(draftOf(status));}}>Abbrechen</button></div>
      </form>:<div className="actions">
        <button type="button" className="secondary" disabled={!!busy} onClick={()=>{setDraft(draftOf(status));setEditing(true);setMessage("");}}>{status.source==="none"?"Systemkonto einrichten":"Systemkonto bearbeiten"}</button>
        {status.source!=="none"&&<button type="button" className="secondary" disabled={!!busy} onClick={()=>void post({action:"test"},"test")}>{busy==="test"?"Wird gesendet…":"Testmail an mich senden"}</button>}
      </div>}
    </article>}
    {connected&&<article className="provider-key-card">
      <div className="provider-key-head"><strong>E-Mail der KI-Mitarbeiter</strong>{agents&&<span className={"provider-key-state "+(agents.mode===1?"unknown":"ok")}>Modus {agents.mode}{agents.mode===1?" · Kein Versand":""}</span>}</div>
      {!agents?<p className="provider-key-meta">{agentsError||"Wird geladen…"}</p>:agentDraft?<form className="stack" onSubmit={confirmAgentSave}>
        <fieldset className="mail-mode-options"><legend>Betriebsmodus</legend>
          {modeInfo.map(m=><label key={m.mode} className="checkbox-label"><input type="radio" name="mail-mode" disabled={!m.ready} checked={agentDraft.mode===m.mode} onChange={()=>m.ready&&setAgentDraft({...agentDraft,mode:m.mode})}/><span><strong>{m.mode} · {m.title}</strong><br/><span className="provider-key-meta">{m.text}</span></span></label>)}
        </fieldset>
        <label>Empfänger (Freigabeempfänger)<input required type="email" value={agentDraft.recipient} onChange={e=>setAgentDraft({...agentDraft,recipient:e.target.value})}/></label>
        <div className="actions"><button type="submit" disabled={!validAddress(agentDraft.recipient.trim())||!!agentBusy}>{agentBusy==="save"?"Wird gespeichert…":"Speichern"}</button><button type="button" className="secondary" disabled={!!agentBusy} onClick={()=>setAgentDraft(null)}>Abbrechen</button></div>
      </form>:<>
        <dl className="mail-account-facts">
          <div><dt>Betriebsmodus</dt><dd>{modeInfo.find(m=>m.mode===agents.mode)?.title}</dd></div>
          <div><dt>Absender</dt><dd>{agents.mode>=3?"Adresse aus der Personalakte":agents.senderEmail||"nicht gesetzt"}</dd></div>
          <div><dt>Empfänger</dt><dd>{agents.approvalRecipient||"nicht gesetzt"}</dd></div>
          {agents.mode!==4&&<div><dt>SMTP in n8n</dt><dd>{agents.smtp?agents.smtp.user+" @ "+agents.smtp.host:"per Skript gesetzt oder unbekannt"}</dd></div>}
        </dl>
        {agents.mode===3&&(senders?<SenderChecks rows={senders} onChecked={()=>void load()}/>:<p className="provider-key-meta">Absenderliste nicht verfügbar.</p>)}
        {agents.mode===4&&<MailboxAccounts defaults={agents.smtp?.host?{host:agents.smtp.host,port:agents.smtp.port??587}:status&&status.source!=="none"?{host:status.host,port:status.port}:null}/>}
        {agents.mode===1&&!agents.senderEmail&&<p className="config-warning">Absender nicht gesetzt – nötig, sobald der Versand aktiv ist.</p>}
        {smtpDiffers&&agents.mode!==4&&<p className="provider-key-meta">Der Zugang in n8n weicht vom Systemkonto des Portals ab. „Systemkonto bearbeiten“ mit Häkchen „Auch für E-Mails der KI-Mitarbeiter“ gleicht beide an.</p>}
        {agents.smtp?.checkedAt&&<p className="provider-key-meta">Zugang zuletzt gesetzt · {when(agents.smtp.checkedAt)}</p>}
        <div className="actions">
          <button type="button" className="secondary" disabled={!!agentBusy} onClick={()=>{setAgentDraft({mode:agents.mode,recipient:agents.approvalRecipient});setMessage("");}}>Modus und Empfänger ändern</button>
          {agents.mode===2&&<button type="button" className="secondary" disabled={!!agentBusy} onClick={()=>void agentPost({action:"test"},"test")}>{agentBusy==="test"?"Wird gesendet…":"Testmail über n8n"}</button>}
        </div>
      </>}
    </article>}
    {connected&&agents&&agents.mode>1&&<EmailAllowlist/>}
    <p className="config-note">Die Einstellungen der KI-Mitarbeiter liegen in n8n (Datentabelle „Email Settings“, Credential „AI-XForce SMTP“) und lassen sich dort auch ohne Portal pflegen. „Vom Server angenommen“ heißt nicht „im Postfach angekommen“. Kommt eine Mail nicht an: Spam-Ordner und die Freigabe der Absenderadresse beim Anbieter (SPF/DKIM) prüfen.</p>
    {error&&<p role="alert" className="error">{error}</p>}
    {message&&<p role="status" className="success">{message}</p>}
    {confirmationDialog}
  </section>;
}
