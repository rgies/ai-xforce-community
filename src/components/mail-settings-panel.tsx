"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {parseAgentMailStatus,parseSenderRows,validAddress,type AgentMailMode,type AgentMailStatus,type SenderRow} from "@/lib/agent-mail";
import {MailboxAccounts} from "@/components/mailbox-accounts";
import {EmailAllowlist} from "@/components/email-allowlist";
import {SenderChecks} from "@/components/sender-checks";
import {ConfigCardHead,SetupInfo,SetupSegments,type SectionStatus} from "@/components/system-config-ui";

type Source="portal"|"env"|"none";
type Status={source:Source;host:string;port:number;user:string;from:string;fromName:string;checkedAt:string|null};
type Draft={host:string;port:string;user:string;password:string;from:string;fromName:string};
export type MailSub="systemkonto"|"mitarbeiter"|"whitelist";

const stateLabel:Record<Source,string>={portal:"✓ Geprüft",env:"Server-Datei (.env)",none:"Nicht eingerichtet"};
const stateClass:Record<Source,string>={portal:"ok",env:"link",none:"warn"};
const when=(iso:string|null)=>iso?new Date(iso).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"";
const isStatus=(v:unknown):v is Status=>{const s=v as Status;return !!s&&["portal","env","none"].includes(s.source)&&typeof s.host==="string"&&typeof s.port==="number"&&typeof s.user==="string"&&typeof s.from==="string"&&typeof s.fromName==="string";};
const draftOf=(s:Status|null):Draft=>({host:s?.host??"",port:String(s?.port??587),user:s?.user??"",password:"",from:s?.from??"",fromName:s?.fromName||"AI-XForce"});

/** System Setup › E-Mail: Systemkonto des Portals (Passwort vergessen, Testmail), E-Mail der KI-Mitarbeiter und Whitelist.
 *  Gespeichert wird nur nach erfolgreicher SMTP-Anmeldung. */
const modeInfo:{mode:1|2|3|4;title:string;text:string;ready:boolean}[]=[
  {mode:1,title:"Kein E-Mail-Versand",text:"KI-Mitarbeiter senden keine E-Mails; das Werkzeug ist für alle gesperrt.",ready:true},
  {mode:2,title:"Ein gemeinsames Konto",text:"Alle senden über das Systemkonto mit dessen Adresse; Absendername ist der KI-Mitarbeiter. Keine eigene Adresse nötig.",ready:true},
  {mode:3,title:"Systemkonto, eigene Absenderadresse",text:"Anmeldung über das Systemkonto, Absender ist die Adresse aus der Personalakte. Der Anbieter muss das Senden unter diesen Adressen erlauben; prüfbar je Adresse.",ready:true},
  {mode:4,title:"Eigenes Postfach je KI-Mitarbeiter",text:"Jeder sendet mit der Adresse aus seiner Personalakte und eigenem Zugang. Wer kein eingerichtetes Postfach hat, sendet nicht.",ready:true},
];

export function MailSettingsPanel({connected,onStatus,sub="systemkonto",onSub}:{connected:boolean;onStatus?:(status:SectionStatus)=>void;sub?:MailSub;onSub?:(sub:MailSub)=>void}){
  const [status,setStatus]=useState<Status|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState<""|"save"|"test">("");
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState<Draft>(draftOf(null));
  const [error,setError]=useState(""),[message,setMessage]=useState("");
  const [agents,setAgents]=useState<AgentMailStatus|null>(null),[agentsError,setAgentsError]=useState(""),[senders,setSenders]=useState<SenderRow[]|null>(null);
  const [alsoAgents,setAlsoAgents]=useState(true),[agentDraft,setAgentDraft]=useState<{mode:AgentMailMode;recipient:string}|null>(null),[agentBusy,setAgentBusy]=useState<""|"save"|"test">("");
  const [agentError,setAgentError]=useState(""),[agentMessage,setAgentMessage]=useState("");
  const [mailboxes,setMailboxes]=useState<{ready:number;total:number}|null>(null);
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

  useEffect(()=>{
    if(!status){onStatus?.(error?{state:"warn",badge:"Nicht verfügbar",detail:error}:{state:"pending",detail:"Wird geladen…"});return;}
    const badge=status.source==="portal"?"Systemkonto geprüft":status.source==="env"?"Systemkonto aus Server-Datei":"Systemkonto fehlt";
    const detail=!connected?"KI-Mitarbeiter nach der Verbindung":!agents?(agentsError?"KI-Mitarbeiter nicht verfügbar":"KI-Mitarbeiter werden geladen…")
      :agents.mode===4?(mailboxes?mailboxes.ready+" von "+mailboxes.total+" Postfächern bereit":"Postfächer werden geladen…")
      :agents.mode===1?"Kein Versand der KI-Mitarbeiter":"Modus "+agents.mode+" · "+modeInfo[agents.mode-1].title;
    onStatus?.({state:status.source==="portal"?"ok":status.source==="env"?"info":"warn",badge,detail});
  },[status,error,connected,agents,agentsError,mailboxes,onStatus]);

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
    setAgentBusy(kind);setAgentError("");setAgentMessage("");
    try{
      const res=await fetch("/api/workforce/email-settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const data=await res.json();if(!res.ok)throw Error(data.error||"Nicht bestätigt.");
      if(kind==="save"){const parsed=parseAgentMailStatus(data);if(!parsed)throw Error("Ungültige Antwort.");setAgents(parsed);setAgentDraft(null);setAgentMessage("E-Mail der KI-Mitarbeiter gespeichert.");if(parsed.mode===3)void load();}
      else setAgentMessage(typeof data.message==="string"?data.message:"Testmail gesendet.");
      lastAttempt.current=Date.now();
    }catch(e){setAgentError(e instanceof Error?e.message:"Nicht bestätigt.");}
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
  const onMailboxes=useCallback((ready:number,total:number)=>setMailboxes({ready,total}),[]);
  // Ohne Verbindung gibt es nur das Systemkonto; die Unterbereiche erscheinen erst mit n8n.
  const current:MailSub=connected?sub:"systemkonto";

  return <div className="stack">
    {connected&&<SetupSegments label="E-Mail-Bereiche" active={current} onSelect={id=>onSub?.(id as MailSub)}
      items={[{id:"systemkonto",label:"Systemkonto"},{id:"mitarbeiter",label:"KI-Mitarbeiter"},{id:"whitelist",label:"Whitelist"}]}/>}

    <div hidden={current!=="systemkonto"} className="stack setup-sub">
      <section className="config-card">
        <ConfigCardHead title="Systemkonto" text="SMTP-Konfiguration"
          aside={status?<span className={"config-badge "+stateClass[status.source]}>{stateLabel[status.source]}</span>:loading?<span>Status wird geladen…</span>:undefined}/>
        {status&&(editing?<form className="stack" onSubmit={confirmSave}>
          <div className="form-grid">
            <label>SMTP-Server<input required value={draft.host} onChange={set("host")} placeholder="smtp.example.com" autoComplete="off" spellCheck={false}/></label>
            <label>Port<input required type="number" min={1} max={65535} value={draft.port} onChange={set("port")}/></label>
            <label>Anmeldename<input required value={draft.user} onChange={set("user")} autoComplete="off" spellCheck={false}/></label>
            <label>Passwort<input type="password" required={passwordNeeded} value={draft.password} onChange={set("password")} autoComplete="new-password" placeholder={passwordNeeded?"":"Leer lassen = unverändert"}/></label>
            <label>Absenderadresse<input required type="email" value={draft.from} onChange={set("from")} placeholder="system@example.com"/></label>
            <label>Absendername<input value={draft.fromName} onChange={set("fromName")} maxLength={80}/></label>
          </div>
          <p className="config-note">Port 587 nutzt STARTTLS, Port 465 TLS. Unverschlüsselte Verbindungen sind nicht möglich.</p>
          {agents&&<label className="checkbox-label"><input type="checkbox" checked={alsoAgents} onChange={e=>setAlsoAgents(e.target.checked)}/>Auch für E-Mails der KI-Mitarbeiter (n8n-Credential „AI-XForce SMTP“, Absenderadresse)</label>}
          <div className="config-card-foot"><button type="button" className="secondary" disabled={!!busy} onClick={()=>{setEditing(false);setDraft(draftOf(status));}}>Abbrechen</button><button type="submit" disabled={!complete||!!busy}>{busy==="save"?"Wird geprüft…":"Prüfen und speichern"}</button></div>
        </form>:<>
          {status.source!=="none"?<dl className="config-facts">
            <div><dt>SMTP-Server</dt><dd>{status.host}</dd></div>
            <div><dt>Port · Verschlüsselung</dt><dd>{status.port} · {status.port===465?"TLS":"STARTTLS"}</dd></div>
            <div><dt>Anmeldename</dt><dd>{status.user}</dd></div>
            <div><dt>Passwort</dt><dd>Gespeichert · <span aria-label="verborgen">••••••••</span></dd></div>
            <div><dt>Absender</dt><dd>{status.fromName} &lt;{status.from}&gt;</dd></div>
            <div><dt>Genutzt für</dt><dd>Passwort vergessen{(agents?.mode===2||agents?.mode===3)&&!smtpDiffers?" · KI-Mitarbeiter":""}</dd></div>
            {status.checkedAt&&<div><dt>Geprüft</dt><dd>{when(status.checkedAt)}</dd></div>}
          </dl>:<p className="config-note">Ohne Systemkonto verweist „Passwort vergessen“ an den Administrator.</p>}
          {status.source==="env"&&<p className="config-note">Die Werte stammen aus der Server-Datei (<code>SMTP_*</code>). Speichern übernimmt sie ins Portal; danach gilt nur noch der Portal-Zugang.</p>}
          <div className="config-card-foot">
            {status.source!=="none"&&<button type="button" className="secondary" disabled={!!busy} onClick={()=>void post({action:"test"},"test")}>{busy==="test"?"Wird gesendet…":"Testmail an mich senden"}</button>}
            <button type="button" disabled={!!busy} onClick={()=>{setDraft(draftOf(status));setEditing(true);setMessage("");}}>{status.source==="none"?"Systemkonto einrichten":"Bearbeiten"}</button>
          </div>
        </>)}
        {error&&<p role="alert" className="error">{error}</p>}
        {message&&<p role="status" className="success">{message}</p>}
      </section>
      <SetupInfo>Der SMTP-Zugang wird beim Speichern geprüft. Passwörter werden nicht erneut angezeigt.</SetupInfo>
    </div>

    {connected&&<div hidden={current!=="mitarbeiter"} className="stack setup-sub">
      <section className="config-card">
        {!agents?<><ConfigCardHead title="E-Mail der KI-Mitarbeiter" text="Betriebsmodus und Freigabeempfänger"/><p className="config-note">{agentsError||"Wird geladen…"}</p></>
        :agentDraft?<>
          <ConfigCardHead title="E-Mail der KI-Mitarbeiter" text="Betriebsmodus und Freigabeempfänger ändern"/>
          <form className="stack" onSubmit={confirmAgentSave}>
            <fieldset className="mail-mode-options"><legend>Betriebsmodus</legend>
              {modeInfo.map(m=><label key={m.mode} className="checkbox-label"><input type="radio" name="mail-mode" disabled={!m.ready} checked={agentDraft.mode===m.mode} onChange={()=>m.ready&&setAgentDraft({...agentDraft,mode:m.mode})}/><span><strong>{m.mode} · {m.title}</strong><br/><span className="provider-key-meta">{m.text}</span></span></label>)}
            </fieldset>
            <label>Empfänger (Freigabeempfänger)<input required type="email" value={agentDraft.recipient} onChange={e=>setAgentDraft({...agentDraft,recipient:e.target.value})}/></label>
            <div className="config-card-foot"><button type="button" className="secondary" disabled={!!agentBusy} onClick={()=>setAgentDraft(null)}>Abbrechen</button><button type="submit" disabled={!validAddress(agentDraft.recipient.trim())||!!agentBusy}>{agentBusy==="save"?"Wird gespeichert…":"Speichern"}</button></div>
          </form>
        </>:<>
          <ConfigCardHead title={modeInfo[agents.mode-1].title} text={"Modus "+agents.mode+" · Freigabeempfänger: "+(agents.approvalRecipient||"nicht gesetzt")}
            aside={<button type="button" className="secondary" disabled={!!agentBusy} onClick={()=>{setAgentDraft({mode:agents.mode,recipient:agents.approvalRecipient});setAgentMessage("");setAgentError("");}}>Ändern</button>}/>
          <p className="config-note">{modeInfo[agents.mode-1].text}</p>
          {agents.mode!==4&&agents.mode!==1&&<dl className="config-facts">
            <div><dt>Absender</dt><dd>{agents.mode>=3?"Adresse aus der Personalakte":agents.senderEmail||"nicht gesetzt"}</dd></div>
            <div><dt>SMTP in n8n</dt><dd>{agents.smtp?agents.smtp.user+" @ "+agents.smtp.host:"per Skript gesetzt oder unbekannt"}</dd></div>
            {agents.smtp?.checkedAt&&<div><dt>Zugang zuletzt gesetzt</dt><dd>{when(agents.smtp.checkedAt)}</dd></div>}
          </dl>}
          {agents.mode===1&&!agents.senderEmail&&<p className="config-warning">Absender nicht gesetzt – nötig, sobald der Versand aktiv ist.</p>}
          {smtpDiffers&&agents.mode!==4&&<p className="config-warning">Der Zugang in n8n weicht vom Systemkonto des Portals ab. „Bearbeiten“ im Systemkonto mit Häkchen „Auch für E-Mails der KI-Mitarbeiter“ gleicht beide an.</p>}
          {agents.mode===2&&<div className="config-card-foot"><button type="button" className="secondary" disabled={!!agentBusy} onClick={()=>void agentPost({action:"test"},"test")}>{agentBusy==="test"?"Wird gesendet…":"Testmail über n8n"}</button></div>}
        </>}
        {agentError&&<p role="alert" className="error">KI-Mitarbeiter: {agentError}</p>}
        {agentMessage&&<p role="status" className="success">{agentMessage}</p>}
      </section>
      {agents&&!agentDraft&&agents.mode===3&&<section className="config-card">{senders?<SenderChecks rows={senders} onChecked={()=>void load()}/>:<p className="config-note">Absenderliste nicht verfügbar.</p>}</section>}
      {agents&&agents.mode===4&&<MailboxAccounts onSummary={onMailboxes} defaults={agents.smtp?.host?{host:agents.smtp.host,port:agents.smtp.port??587}:status&&status.source!=="none"?{host:status.host,port:status.port}:null}/>}
      <SetupInfo>Die Einstellungen der KI-Mitarbeiter liegen in n8n (Datentabelle „Email Settings“, Credential „AI-XForce SMTP“) und lassen sich dort auch ohne Portal pflegen. „Vom Server angenommen“ heißt nicht „im Postfach angekommen“. Kommt eine Mail nicht an: Spam-Ordner und die Freigabe der Absenderadresse beim Anbieter (SPF/DKIM) prüfen.</SetupInfo>
    </div>}

    {connected&&<div hidden={current!=="whitelist"} className="stack setup-sub">
      {agents&&agents.mode>1?<EmailAllowlist/>:<section className="config-card"><ConfigCardHead title="Whitelist" text="Erlaubte Absender und Empfänger"/>
        <p className="config-note">{!agents?(agentsError||"Wird geladen…"):"Die Whitelist gilt ab Modus 2. Im Modus 1 senden und empfangen KI-Mitarbeiter keine E-Mails."}</p>
        {agents&&<div className="config-card-foot"><button type="button" className="secondary" onClick={()=>onSub?.("mitarbeiter")}>Betriebsmodus ändern</button></div>}</section>}
    </div>}
    {confirmationDialog}
  </div>;
}
