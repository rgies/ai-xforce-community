"use client";
import {useCallback,useEffect,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import type {MailboxRow,MailServer} from "@/lib/agent-mail";
import "./plugins.css";
import "./agent-triggers.css";
import {parseTriggers,type AgentTrigger} from "@/lib/agent-triggers";
const TRIGGER={active:"Abruf aktiv",paused:"Auslöser pausiert",error:"Auslöser gestört",unknown:"Auslöser unbekannt"} as const;

type Draft={memberId:number;smtpHost:string;smtpPort:string;smtpUser:string;smtpPassword:string;imap:boolean;sameLogin:boolean;imapHost:string;imapPort:string;imapUser:string;imapPassword:string};
const label=(s:MailServer|null|undefined)=>!s?"–":s.status==="ok"?"Geprüft":s.status==="failed"?"Anmeldung fehlgeschlagen":"Ungeprüft";
const tone=(s:MailServer|null|undefined)=>!s?"":s.status==="ok"?"ok":s.status==="failed"?"failed":"unknown";
const when=(iso:string|null)=>iso?new Date(iso).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"";
const isRows=(v:unknown):v is MailboxRow[]=>Array.isArray(v)&&v.every(r=>r&&typeof r==="object"&&Number.isSafeInteger((r as MailboxRow).memberId)&&typeof (r as MailboxRow).name==="string");
function draftOf(r:MailboxRow,defaults:{host:string;port:number}|null):Draft{
  const a=r.account;
  return {memberId:r.memberId,smtpHost:a?.smtp.host||defaults?.host||"",smtpPort:String(a?.smtp.port??defaults?.port??587),smtpUser:a?.smtp.user||r.email,smtpPassword:"",
    imap:!!a?.imap,sameLogin:!a?.imap||a.imap.user===a.smtp.user,imapHost:a?.imap?.host||"",imapPort:String(a?.imap?.port??993),imapUser:a?.imap?.user||"",imapPassword:""};
}

/** Modus 4: eigenes Postfach je KI-Mitarbeiter. Passwörter gehen nur an n8n (ein Credential je Agent) und werden nie angezeigt. */
export function MailboxAccounts({defaults}:{defaults:{host:string;port:number}|null}){
  const [rows,setRows]=useState<MailboxRow[]|null>(null),[error,setError]=useState(""),[message,setMessage]=useState("");
  const [draft,setDraft]=useState<Draft|null>(null),[busy,setBusy]=useState(false),[triggers,setTriggers]=useState<AgentTrigger[]|null>(null);
  const {confirmAction,confirmationDialog}=useConfirmAction();
  const load=useCallback(async()=>{
    setError("");
    // Auslöser nur für die Statusanzeige; ohne Auslöser-Fassade (ältere n8n) bleibt die Spalte bei „Abruf über Auslöser“.
    void fetch("/api/workforce/triggers",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(d=>setTriggers(d?parseTriggers(d)?.filter(t=>t.type==="email")??null:null)).catch(()=>setTriggers(null));
    try{const res=await fetch("/api/workforce/email-accounts",{cache:"no-store"}),data=await res.json();if(!res.ok)throw Error(data.error||"Postfächer nicht verfügbar.");if(!isRows(data.rows))throw Error("Ungültige Antwort.");setRows(data.rows);}
    catch(e){setError(e instanceof Error?e.message:"Postfächer nicht verfügbar.");}
  },[]);
  useEffect(()=>{void load();},[load]);
  async function post(body:object){
    setBusy(true);setError("");setMessage("");
    try{
      const res=await fetch("/api/workforce/email-accounts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const data=await res.json();if(!res.ok)throw Error(data.error||"Nicht bestätigt.");if(!isRows(data.rows))throw Error("Ungültige Antwort.");
      setRows(data.rows);setDraft(null);
      const text=typeof data.message==="string"?data.message:"Gespeichert.";
      if(/fehlgeschlagen/.test(text))setError("Gespeichert, aber: "+text+". Zugangsdaten prüfen.");else setMessage(text);
    }catch(e){setError(e instanceof Error?e.message:"Nicht bestätigt.");}
    finally{setBusy(false);}
  }
  const row=draft?rows?.find(r=>r.memberId===draft.memberId)??null:null;
  const isNew=!row?.account,needImapPassword=!!draft?.imap&&!draft.sameLogin&&!row?.account?.imap;
  const complete=!!draft&&draft.smtpHost.trim()&&draft.smtpUser.trim()&&Number(draft.smtpPort)>0&&(!isNew||draft.smtpPassword)&&
    (!draft.imap||(draft.imapHost.trim()&&Number(draft.imapPort)>0&&(draft.sameLogin||(draft.imapUser.trim()&&(!needImapPassword||draft.imapPassword)))&&(!draft.sameLogin||!!row?.account?.imap||!!draft.smtpPassword)));
  function save(e:React.FormEvent){
    e.preventDefault();if(!draft||!complete||busy)return;
    const imap=draft.imap?{host:draft.imapHost.trim(),port:Number(draft.imapPort),user:draft.sameLogin?draft.smtpUser.trim():draft.imapUser.trim(),
      ...(draft.sameLogin?(draft.smtpPassword?{password:draft.smtpPassword}:{}):(draft.imapPassword?{password:draft.imapPassword}:{}))}:null;
    void post({action:"set",memberId:draft.memberId,smtp:{host:draft.smtpHost.trim(),port:Number(draft.smtpPort),user:draft.smtpUser.trim(),...(draft.smtpPassword?{password:draft.smtpPassword}:{})},imap});
  }
  function remove(r:MailboxRow){
    confirmAction({title:"Postfach von "+r.name+" entfernen?",confirmLabel:"Entfernen",danger:true,
      description:<p>Die Zugangsdaten werden in n8n gelöscht. {r.name} kann in Modus 4 danach keine E-Mails mehr senden. Die Adresse in der Personalakte bleibt.</p>,
      onConfirm:()=>void post({action:"remove",memberId:r.memberId})});
  }
  const set=(k:keyof Draft)=>(e:React.ChangeEvent<HTMLInputElement>)=>setDraft(d=>d?{...d,[k]:e.target.type==="checkbox"?e.target.checked:e.target.value}:d);
  const ready=rows?.filter(r=>r.account?.smtp.status==="ok"&&r.account.address===r.email).length??0;

  return <div className="stack">
    <div className="provider-key-head"><strong>Postfächer der KI-Mitarbeiter</strong>{rows&&<span className={"provider-key-state "+(ready===rows.length?"ok":"unknown")}>{ready} von {rows.length} bereit</span>}</div>
    <p className="provider-key-meta">Jeder KI-Mitarbeiter sendet mit eigener Adresse (aus der Personalakte) und eigenem Zugang. Der Empfangszugang (IMAP) wird nur abgerufen, wenn in der Personalakte unter Fähigkeiten › Auslöser ein E-Mail-Eingang eingerichtet ist.</p>
    {!rows?<p className="provider-key-meta">{error||"Wird geladen…"}</p>:<div className="table-wrap mailbox-wrap"><table className="mailbox-table">
      <thead><tr><th scope="col">KI-Mitarbeiter</th><th scope="col">Adresse</th><th scope="col">Senden (SMTP)</th><th scope="col">Empfang (IMAP)</th><th scope="col"><span className="chat-visually-hidden">Aktion</span></th></tr></thead>
      <tbody>{rows.map(r=>{const a=r.account,stale=!!a&&a.address!==r.email,t=triggers?.find(x=>x.memberId===r.memberId);return <tr key={r.memberId}>
        <th scope="row" data-label="KI-Mitarbeiter">{r.name}</th>
        <td data-label="Adresse">{r.email||<span className="muted">keine Adresse</span>}</td>
        <td data-label="Senden (SMTP)">{a?<span className={"provider-key-state "+(stale?"failed":tone(a.smtp))}>{stale?"Adresse geändert – neu speichern":label(a.smtp)}</span>:<span className="muted">kein Konto</span>}</td>
        <td data-label="Empfang (IMAP)">{a?.imap?<span className={"provider-key-state "+(t?(t.status==="active"?tone(a.imap):t.status==="error"?"failed":"unknown"):tone(a.imap))}>{label(a.imap)} · {t?TRIGGER[t.status]:triggers?"kein Auslöser":"Abruf über Auslöser"}</span>:<span className="muted">nicht hinterlegt</span>}</td>
        <td data-label="Aktion"><div className="mailbox-actions">
          <button type="button" className="secondary" disabled={busy||!r.email} title={r.email?undefined:"Zuerst eine E-Mail-Adresse in der Personalakte eintragen"} onClick={()=>{setDraft(draftOf(r,defaults));setMessage("");setError("");}}>{a?"Bearbeiten":"Einrichten"}</button>
          {a&&<button type="button" className="secondary" disabled={busy} onClick={()=>remove(r)}>Entfernen</button>}
        </div></td>
      </tr>;})}</tbody></table></div>}
    {draft&&row&&<form className="stack provider-key-card" onSubmit={save}>
      <div className="provider-key-head"><strong>Postfach von {row.name}</strong><span className="provider-key-meta">{row.email}</span></div>
      <div className="form-grid">
        <label>SMTP-Server<input required value={draft.smtpHost} onChange={set("smtpHost")} autoComplete="off" spellCheck={false}/></label>
        <label>Port<input required type="number" min={1} max={65535} value={draft.smtpPort} onChange={set("smtpPort")}/></label>
        <label>Anmeldename<input required value={draft.smtpUser} onChange={set("smtpUser")} autoComplete="off" spellCheck={false}/></label>
        <label>Passwort<input type="password" required={isNew} value={draft.smtpPassword} onChange={set("smtpPassword")} autoComplete="new-password" placeholder={isNew?"":"Leer lassen = unverändert"}/></label>
      </div>
      <label className="checkbox-label"><input type="checkbox" checked={draft.imap} onChange={set("imap")}/>Empfang (IMAP) hinterlegen – wird gespeichert und geprüft; abgerufen erst mit einem E-Mail-Eingang (Auslöser)</label>
      {draft.imap&&<>
        <div className="form-grid">
          <label>IMAP-Server<input required value={draft.imapHost} onChange={set("imapHost")} autoComplete="off" spellCheck={false}/></label>
          <label>Port<input required type="number" min={1} max={65535} value={draft.imapPort} onChange={set("imapPort")}/></label>
        </div>
        <label className="checkbox-label"><input type="checkbox" checked={draft.sameLogin} onChange={set("sameLogin")}/>Gleiche Anmeldedaten wie beim Senden</label>
        {!draft.sameLogin&&<div className="form-grid">
          <label>IMAP-Anmeldename<input required value={draft.imapUser} onChange={set("imapUser")} autoComplete="off" spellCheck={false}/></label>
          <label>IMAP-Passwort<input type="password" required={needImapPassword} value={draft.imapPassword} onChange={set("imapPassword")} autoComplete="new-password" placeholder={needImapPassword?"":"Leer lassen = unverändert"}/></label>
        </div>}
        {draft.sameLogin&&!row.account?.imap&&!draft.smtpPassword&&<p className="provider-key-meta">Für einen neuen IMAP-Zugang mit gleichen Anmeldedaten bitte das Passwort oben eingeben.</p>}
      </>}
      <p className="provider-key-meta">Beim Speichern prüft n8n die Anmeldung. Die Passwörter liegen danach nur im n8n-Credential des KI-Mitarbeiters und werden nie angezeigt.</p>
      <div className="actions"><button type="submit" disabled={!complete||busy}>{busy?"Wird geprüft…":"Prüfen und speichern"}</button><button type="button" className="secondary" disabled={busy} onClick={()=>setDraft(null)}>Abbrechen</button></div>
    </form>}
    {rows&&rows.some(r=>r.account?.checkedAt)&&<p className="provider-key-meta">Zuletzt geprüft · {when(rows.map(r=>r.account?.checkedAt??"").sort().pop()||null)}</p>}
    {error&&rows&&<p role="alert" className="error">{error}</p>}
    {message&&<p role="status" className="success">{message}</p>}
    {confirmationDialog}
  </div>;
}
