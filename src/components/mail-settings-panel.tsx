"use client";
import {useCallback,useEffect,useMemo,useRef,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {parseAgentMailStatus,parseSenderRows,type AgentMailMode,type AgentMailStatus,type SenderRow} from "@/lib/agent-mail";
import {MailboxAccounts} from "@/components/mailbox-accounts";
import {EmailAllowlist} from "@/components/email-allowlist";
import {SenderChecks} from "@/components/sender-checks";
import {ConfigCardHead,SetupInfo,SetupSegments,type SectionStatus} from "@/components/system-config-ui";
import {EmailModeDrawer,EmailModeHero,EmailModeRules,EmailModeTiles,type ModeReadiness} from "@/components/email-mode";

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
export type EmailModeState={mode:AgentMailMode;ready:ModeReadiness|null;recipient:string};

export function MailSettingsPanel({connected,onStatus,onMode,sub="systemkonto",onSub}:{connected:boolean;onStatus?:(status:SectionStatus)=>void;onMode?:(state:EmailModeState|null,error:string)=>void;sub?:MailSub;onSub?:(sub:MailSub)=>void}){
  const [status,setStatus]=useState<Status|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState<""|"save"|"test">("");
  const [editing,setEditing]=useState(false),[draft,setDraft]=useState<Draft>(draftOf(null));
  const [error,setError]=useState(""),[message,setMessage]=useState("");
  const [agents,setAgents]=useState<AgentMailStatus|null>(null),[agentsError,setAgentsError]=useState(""),[senders,setSenders]=useState<SenderRow[]|null>(null);
  const [alsoAgents,setAlsoAgents]=useState(true),[modeDrawer,setModeDrawer]=useState<AgentMailMode|null>(null),[agentBusy,setAgentBusy]=useState<""|"save"|"test">("");
  const [agentError,setAgentError]=useState(""),[agentMessage,setAgentMessage]=useState("");
  const [mailboxes,setMailboxes]=useState<{ready:number;total:number}|null>(null);
  // Stabil halten: als Effekt-Abhängigkeit würde ein neues Objekt je Render eine Schleife mit dem Elternstatus auslösen.
  const readiness=useMemo(()=>readinessOf(agents,senders,mailboxes),[agents,senders,mailboxes]);
  const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
  const lastAttempt=useRef(0),sequence=useRef(0),blocked=useRef(true);
  blocked.current=loading||!!busy||editing||modeDrawer!==null||!!agentBusy||confirmationOpen;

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
      :agents.mode===1?"Modus 1 · Kein Versand":"Modus "+agents.mode+(readiness?" · "+readiness.label:"");
    onStatus?.({state:status.source==="portal"?"ok":status.source==="env"?"info":"warn",badge,detail});
  },[status,error,connected,agents,agentsError,mailboxes,readiness,onStatus]);
  useEffect(()=>{onMode?.(agents?{mode:agents.mode,ready:readiness,recipient:agents.approvalRecipient}:null,connected?agentsError:"");},[agents,readiness,agentsError,connected,onMode]);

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
      if(kind==="save"){const parsed=parseAgentMailStatus(data);if(!parsed)throw Error("Ungültige Antwort.");setAgents(parsed);setModeDrawer(null);setAgentMessage("E-Mail-Modus gespeichert: M"+parsed.mode+".");if(parsed.mode===3)void load();}
      else setAgentMessage(typeof data.message==="string"?data.message:"Testmail gesendet.");
      lastAttempt.current=Date.now();
    }catch(e){setAgentError(e instanceof Error?e.message:"Nicht bestätigt.");}
    finally{setAgentBusy("");}
  }
  const smtpDiffers=!!(agents?.smtp&&status&&status.source!=="none"&&(agents.smtp.host!==status.host||agents.smtp.user!==status.user));
  const set=(k:keyof Draft)=>(e:React.ChangeEvent<HTMLInputElement>)=>setDraft(d=>({...d,[k]:e.target.value}));
  const onMailboxes=useCallback((ready:number,total:number)=>setMailboxes({ready,total}),[]);
  // Ohne Verbindung gibt es nur das Systemkonto; die Unterbereiche erscheinen erst mit n8n.
  const current:MailSub=connected?sub:"systemkonto";

  const agentsLabel=agents?.mode===4?"Postfächer":agents?.mode===3?"Absenderadressen":"KI-Mitarbeiter";
  return <div className="stack">
    {connected&&(agents?<>
      <EmailModeHero mode={agents.mode} ready={readiness} recipient={agents.approvalRecipient} onChange={()=>{setAgentError("");setModeDrawer(agents.mode);}}/>
      <EmailModeTiles mode={agents.mode} disabled={!!agentBusy} onPick={m=>{setAgentError("");setModeDrawer(m);}}/>
      <EmailModeRules mode={agents.mode} recipient={agents.approvalRecipient}/>
      {agentMessage&&<p role="status" className="success">{agentMessage}</p>}
    </>:<section className="config-card"><ConfigCardHead title="E-Mail-Modus" text="Betriebsmodus der KI-Mitarbeiter"/><p className="config-note">{agentsError||"Wird geladen…"}</p></section>)}
    {connected&&<SetupSegments label="E-Mail-Bereiche" active={current} onSelect={id=>onSub?.(id as MailSub)}
      items={[{id:"systemkonto",label:"Systemkonto"},{id:"mitarbeiter",label:agentsLabel},{id:"whitelist",label:"Whitelist"}]}/>}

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
      {!agents?<section className="config-card"><p className="config-note">{agentsError||"Wird geladen…"}</p></section>
      :agents.mode===4?<MailboxAccounts onSummary={onMailboxes} defaults={agents.smtp?.host?{host:agents.smtp.host,port:agents.smtp.port??587}:status&&status.source!=="none"?{host:status.host,port:status.port}:null}/>
      :agents.mode===3?<section className="config-card">{senders?<SenderChecks rows={senders} onChecked={()=>void load()}/>:<p className="config-note">Absenderliste nicht verfügbar.</p>}</section>
      :<section className="config-card">
        <ConfigCardHead title="KI-Mitarbeiter" text={agents.mode===1?"Kein Versand – keine Einrichtung nötig":"Alle senden über das Systemkonto"}/>
        {agents.mode===2&&<dl className="config-facts">
          <div><dt>Absender</dt><dd>{agents.senderEmail||"nicht gesetzt"}</dd></div>
          <div><dt>SMTP in n8n</dt><dd>{agents.smtp?agents.smtp.user+" @ "+agents.smtp.host:"per Skript gesetzt oder unbekannt"}</dd></div>
          {agents.smtp?.checkedAt&&<div><dt>Zugang zuletzt gesetzt</dt><dd>{when(agents.smtp.checkedAt)}</dd></div>}
        </dl>}
        {agents.mode===1&&!agents.senderEmail&&<p className="config-warning">Absender nicht gesetzt – nötig, sobald der Versand aktiv ist.</p>}
        {agents.mode===2&&<div className="config-card-foot"><button type="button" className="secondary" disabled={!!agentBusy} onClick={()=>void agentPost({action:"test"},"test")}>{agentBusy==="test"?"Wird gesendet…":"Testmail über n8n"}</button></div>}
      </section>}
      {agents&&smtpDiffers&&agents.mode!==4&&<p className="config-warning">Der Zugang in n8n weicht vom Systemkonto des Portals ab. „Bearbeiten“ im Systemkonto mit Häkchen „Auch für E-Mails der KI-Mitarbeiter“ gleicht beide an.</p>}
      {agentError&&modeDrawer===null&&<p role="alert" className="error">KI-Mitarbeiter: {agentError}</p>}
      <SetupInfo>Die Einstellungen der KI-Mitarbeiter liegen in n8n (Datentabelle „Email Settings“, Credential „AI-XForce SMTP“) und lassen sich dort auch ohne Portal pflegen. „Vom Server angenommen“ heißt nicht „im Postfach angekommen“. Kommt eine Mail nicht an: Spam-Ordner und die Freigabe der Absenderadresse beim Anbieter (SPF/DKIM) prüfen.</SetupInfo>
    </div>}

    {connected&&<div hidden={current!=="whitelist"} className="stack setup-sub">
      {agents&&agents.mode>1?<EmailAllowlist/>:<section className="config-card"><ConfigCardHead title="Whitelist" text="Erlaubte Absender und Empfänger"/>
        <p className="config-note">{!agents?(agentsError||"Wird geladen…"):"Die Whitelist gilt ab Modus 2. Im Modus 1 senden und empfangen KI-Mitarbeiter keine E-Mails."}</p>
        {agents&&<div className="config-card-foot"><button type="button" className="secondary" onClick={()=>setModeDrawer(2)}>E-Mail-Modus ändern</button></div>}</section>}
    </div>}
    {agents&&modeDrawer!==null&&<EmailModeDrawer current={agents.mode} initial={modeDrawer} recipient={agents.approvalRecipient} busy={agentBusy==="save"} error={agentError}
      onClose={()=>setModeDrawer(null)} onSave={(mode,approvalRecipient)=>void agentPost({action:"set",mode,approvalRecipient},"save")}
      extra={m=>m===4&&mailboxes?<p>{mailboxes.ready} von {mailboxes.total} Postfächern sind bereit; die übrigen KI-Mitarbeiter senden nicht.</p>
        :m===3&&senders?.some(r=>!r.email)?<p>{senders.filter(r=>!r.email).length} KI-Mitarbeiter ohne Adresse in der Personalakte senden nicht.</p>:null}/>}
    {confirmationDialog}
  </div>;
}

/** Stand der Einrichtung im aktuellen Modus; null, solange die nötigen Daten noch laden. */
function readinessOf(agents:AgentMailStatus|null,senders:SenderRow[]|null,mailboxes:{ready:number;total:number}|null):ModeReadiness|null{
  if(!agents)return null;
  if(agents.mode===1)return {label:"Keine Einrichtung nötig",ok:true};
  if(agents.mode===2)return agents.smtp?{label:"✓ Systemkonto in n8n",ok:true}:{label:"Systemkonto in n8n fehlt",ok:false};
  if(agents.mode===3){
    if(!senders)return null;
    const withMail=senders.filter(r=>r.email),accepted=withMail.filter(r=>r.check?.status==="accepted").length;
    return {label:accepted+" von "+withMail.length+" Adressen angenommen",ok:withMail.length>0&&accepted===withMail.length};
  }
  return mailboxes?{label:mailboxes.ready+" von "+mailboxes.total+" Postfächern bereit",ok:mailboxes.total>0&&mailboxes.ready===mailboxes.total}:null;
}
