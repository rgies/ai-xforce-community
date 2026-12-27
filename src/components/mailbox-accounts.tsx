"use client";
import {useCallback,useEffect,useState} from "react";
import {useConfirmAction} from "@/components/confirm-dialog";
import {suggestAuthservId,type MailboxRow,type MailServer} from "@/lib/agent-mail";
import {ConfigCardHead,ConfigDrawer,SetupInfo,TablePager,TableToolbar,clampPage,pageSlice} from "@/components/system-config-ui";
import "./agent-triggers.css";
import {parseTriggers,type AgentTrigger} from "@/lib/agent-triggers";
const TRIGGER={active:"Abruf aktiv",paused:"Auslöser pausiert",error:"Auslöser gestört",unknown:"Auslöser unbekannt"} as const;

type Draft={memberId:number;smtpHost:string;smtpPort:string;smtpUser:string;smtpPassword:string;imap:boolean;sameLogin:boolean;imapHost:string;imapPort:string;imapUser:string;imapPassword:string;authservId:string};
const label=(s:MailServer|null|undefined)=>!s?"–":s.status==="ok"?"✓ Geprüft":s.status==="failed"?"Anmeldung fehlgeschlagen":"Ungeprüft";
const tone=(s:MailServer|null|undefined)=>!s?"":s.status==="ok"?"ok":s.status==="failed"?"warn":"";
const when=(iso:string|null)=>iso?new Date(iso).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"}):"";
const isRows=(v:unknown):v is MailboxRow[]=>Array.isArray(v)&&v.every(r=>r&&typeof r==="object"&&Number.isSafeInteger((r as MailboxRow).memberId)&&typeof (r as MailboxRow).name==="string");
const isReady=(r:MailboxRow)=>r.account?.smtp.status==="ok"&&r.account.address===r.email;
function draftOf(r:MailboxRow,rows:MailboxRow[],defaults:{host:string;port:number}|null):Draft{
  const a=r.account;
  return {memberId:r.memberId,smtpHost:a?.smtp.host||defaults?.host||"",smtpPort:String(a?.smtp.port??defaults?.port??587),smtpUser:a?.smtp.user||r.email,smtpPassword:"",
    imap:!!a?.imap,sameLogin:!a?.imap||a.imap.user===a.smtp.user,imapHost:a?.imap?.host||"",imapPort:String(a?.imap?.port??993),imapUser:a?.imap?.user||"",imapPassword:"",
    authservId:a?.imap?.authservId||suggestAuthservId(rows,a?.imap?.host||"")};
}

/** Modus 4: eigenes Postfach je KI-Mitarbeiter. Passwörter gehen nur an n8n (ein Credential je Agent) und werden nie angezeigt. */
export function MailboxAccounts({defaults,onSummary}:{defaults:{host:string;port:number}|null;onSummary?:(ready:number,total:number)=>void}){
  const [rows,setRows]=useState<MailboxRow[]|null>(null),[error,setError]=useState(""),[message,setMessage]=useState("");
  const [draft,setDraft]=useState<Draft|null>(null),[busy,setBusy]=useState(false),[triggers,setTriggers]=useState<AgentTrigger[]|null>(null);
  const [query,setQuery]=useState(""),[filter,setFilter]=useState("all"),[page,setPage]=useState(0);
  const {confirmAction,confirmationDialog,confirmationOpen}=useConfirmAction();
  const load=useCallback(async()=>{
    setError("");
    // Auslöser nur für die Statusanzeige; ohne Auslöser-Fassade (ältere n8n) bleibt die Spalte bei „Abruf über Auslöser“.
    void fetch("/api/workforce/triggers",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(d=>setTriggers(d?parseTriggers(d)?.filter(t=>t.type==="email")??null:null)).catch(()=>setTriggers(null));
    try{const res=await fetch("/api/workforce/email-accounts",{cache:"no-store"}),data=await res.json();if(!res.ok)throw Error(data.error||"Postfächer nicht verfügbar.");if(!isRows(data.rows))throw Error("Ungültige Antwort.");setRows(data.rows);}
    catch(e){setError(e instanceof Error?e.message:"Postfächer nicht verfügbar.");}
  },[]);
  useEffect(()=>{void load();},[load]);
  const ready=rows?.filter(isReady).length??0;
  useEffect(()=>{if(rows)onSummary?.(ready,rows.length);},[rows,ready,onSummary]);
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
    (!draft.imap||(draft.imapHost.trim()&&/^[a-z0-9.-]{0,253}$/i.test(draft.authservId.trim())&&Number(draft.imapPort)>0&&(draft.sameLogin||(draft.imapUser.trim()&&(!needImapPassword||draft.imapPassword)))&&(!draft.sameLogin||!!row?.account?.imap||!!draft.smtpPassword)));
  function save(e:React.FormEvent){
    e.preventDefault();if(!draft||!complete||busy)return;
    const imap=draft.imap?{host:draft.imapHost.trim(),port:Number(draft.imapPort),authservId:draft.authservId.trim().toLowerCase(),user:draft.sameLogin?draft.smtpUser.trim():draft.imapUser.trim(),
      ...(draft.sameLogin?(draft.smtpPassword?{password:draft.smtpPassword}:{}):(draft.imapPassword?{password:draft.imapPassword}:{}))}:null;
    void post({action:"set",memberId:draft.memberId,smtp:{host:draft.smtpHost.trim(),port:Number(draft.smtpPort),user:draft.smtpUser.trim(),...(draft.smtpPassword?{password:draft.smtpPassword}:{})},imap});
  }
  function remove(r:MailboxRow){
    confirmAction({title:"Postfach von "+r.name+" entfernen?",confirmLabel:"Entfernen",danger:true,
      description:<p>Die Zugangsdaten werden in n8n gelöscht. {r.name} kann in Modus 4 danach keine E-Mails mehr senden. Die Adresse in der Personalakte bleibt.</p>,
      onConfirm:()=>void post({action:"remove",memberId:r.memberId})});
  }
  const closeDrawer=useCallback(()=>{if(!busy)setDraft(null);},[busy]);
  const set=(k:keyof Draft)=>(e:React.ChangeEvent<HTMLInputElement>)=>setDraft(d=>d?{...d,[k]:e.target.type==="checkbox"?e.target.checked:e.target.value}:d);
  // Vorschlag aus einem Postfach beim selben IMAP-Server; ein selbst eingetragener Wert bleibt stehen.
  const setImapHost=(e:React.ChangeEvent<HTMLInputElement>)=>{const host=e.target.value,all=rows??[];
    setDraft(d=>d?{...d,imapHost:host,authservId:!d.authservId||d.authservId===suggestAuthservId(all,d.imapHost)?suggestAuthservId(all,host):d.authservId}:d);};
  const q=query.trim().toLowerCase();
  const visible=(rows??[]).filter(r=>(!q||r.name.toLowerCase().includes(q)||r.email.toLowerCase().includes(q))&&(filter==="all"||(filter==="ready")===isReady(r)));
  const shown=pageSlice(visible,clampPage(page,visible.length));

  return <section className="config-card">
    <ConfigCardHead title="Postfächer" text="Eigene Adresse und eigener Zugang je KI-Mitarbeiter"
      aside={rows&&<span className={"config-badge "+(ready===rows.length?"ok":"link")}>{ready} von {rows.length} bereit</span>}/>
    {!rows?<p className="config-note">{error||"Wird geladen…"}</p>:<>
      <TableToolbar query={query} onQuery={v=>{setQuery(v);setPage(0);}} placeholder="KI-Mitarbeiter suchen…" filter={filter} onFilter={v=>{setFilter(v);setPage(0);}}
        options={[{value:"all",label:"Alle"},{value:"ready",label:"Bereit"},{value:"open",label:"Offen"}]}/>
      <div className="setup-table-wrap mailbox-wrap"><table className="setup-table">
        <thead><tr><th scope="col">KI-Mitarbeiter</th><th scope="col">Senden (SMTP)</th><th scope="col">Empfang (IMAP)</th><th scope="col">Aktionen</th></tr></thead>
        <tbody>{shown.map(r=>{const a=r.account,stale=!!a&&a.address!==r.email,t=triggers?.find(x=>x.memberId===r.memberId);return <tr key={r.memberId}>
          <th scope="row"><strong>{r.name}</strong><small>{r.email||"Keine Adresse"}</small></th>
          <td data-label="Senden (SMTP)">{a?<span className={"config-badge "+(stale?"warn":tone(a.smtp))}>{stale?"Adresse geändert – neu speichern":label(a.smtp)}</span>:<span className="config-badge">Kein Konto</span>}</td>
          <td data-label="Empfang (IMAP)">{a?.imap?<span className={"config-badge "+(t?(t.status==="active"?tone(a.imap):t.status==="error"?"warn":""):tone(a.imap))}>{t?(t.status==="active"&&a.imap.status==="ok"?"✓ ":"")+TRIGGER[t.status]:triggers?label(a.imap)+" · kein Auslöser":label(a.imap)+" · Abruf über Auslöser"}</span>:<span className="config-badge">Nicht hinterlegt</span>}{a?.imap&&!a.imap.authservId&&<> <span className="config-badge warn">authserv-id fehlt</span></>}</td>
          <td data-label="Aktionen"><div className="setup-actions">
            <button type="button" className="secondary" disabled={busy||!r.email} title={r.email?undefined:"Zuerst eine E-Mail-Adresse in der Personalakte eintragen"} onClick={()=>{setDraft(draftOf(r,rows,defaults));setMessage("");setError("");}}>{a?"Bearbeiten":"Einrichten"}</button>
            {a&&<button type="button" className="secondary danger" disabled={busy} onClick={()=>remove(r)}>Entfernen</button>}
          </div></td>
        </tr>;})}
        {!shown.length&&<tr><td colSpan={4} className="setup-table-empty">{rows.length?"Keine Treffer.":"Keine KI-Mitarbeiter gefunden."}</td></tr>}</tbody></table></div>
      <TablePager page={clampPage(page,visible.length)} total={visible.length} noun="KI-Mitarbeitern" onPage={setPage}/>
    </>}
    {rows&&rows.some(r=>r.account?.checkedAt)&&<p className="config-note">Zuletzt geprüft · {when(rows.map(r=>r.account?.checkedAt??"").sort().pop()||null)}. Der Empfangszugang (IMAP) wird nur abgerufen, wenn in der Personalakte unter Fähigkeiten › Auslöser ein E-Mail-Eingang eingerichtet ist.</p>}
    {error&&rows&&!draft&&<p role="alert" className="error">{error}</p>}
    {message&&<p role="status" className="success">{message}</p>}
    {draft&&row&&<ConfigDrawer id="mailbox-drawer-title" title={row.account?"Postfach bearbeiten":"Postfach einrichten"} subtitle={row.name+" · "+row.email} onClose={closeDrawer} blockEscape={confirmationOpen}
      footer={<><button type="button" className="secondary" disabled={busy} onClick={()=>setDraft(null)}>Abbrechen</button><button type="submit" form="mailbox-form" disabled={!complete||busy}>{busy?"Wird geprüft…":"Prüfen und speichern"}</button></>}>
      <form id="mailbox-form" className="stack" onSubmit={save}>
        <h3 className="setup-drawer-section">Senden · SMTP</h3>
        <div className="setup-field-row">
          <label>SMTP-Server<input required value={draft.smtpHost} onChange={set("smtpHost")} autoComplete="off" spellCheck={false}/></label>
          <label>Port<input required type="number" min={1} max={65535} value={draft.smtpPort} onChange={set("smtpPort")}/></label>
        </div>
        <label>Anmeldename<input required value={draft.smtpUser} onChange={set("smtpUser")} autoComplete="off" spellCheck={false}/></label>
        <label>Passwort<input type="password" required={isNew} value={draft.smtpPassword} onChange={set("smtpPassword")} autoComplete="new-password" placeholder={isNew?"":"•••••••• · unverändert"}/></label>
        <label className="checkbox-label"><input type="checkbox" checked={draft.imap} onChange={set("imap")}/>Empfang (IMAP) hinterlegen</label>
        {draft.imap&&<>
          <div className="setup-field-row">
            <label>IMAP-Server<input required value={draft.imapHost} onChange={setImapHost} autoComplete="off" spellCheck={false}/></label>
            <label>Port<input required type="number" min={1} max={65535} value={draft.imapPort} onChange={set("imapPort")}/></label>
          </div>
          <label className="checkbox-label"><input type="checkbox" checked={draft.sameLogin} onChange={set("sameLogin")}/>Gleiche Anmeldedaten verwenden</label>
          {!draft.sameLogin&&<>
            <label>IMAP-Anmeldename<input required value={draft.imapUser} onChange={set("imapUser")} autoComplete="off" spellCheck={false}/></label>
            <label>IMAP-Passwort<input type="password" required={needImapPassword} value={draft.imapPassword} onChange={set("imapPassword")} autoComplete="new-password" placeholder={needImapPassword?"":"•••••••• · unverändert"}/></label>
          </>}
          {draft.sameLogin&&!row.account?.imap&&!draft.smtpPassword&&<p className="config-note">Für einen neuen IMAP-Zugang mit gleichen Anmeldedaten bitte oben das Passwort eingeben.</p>}
          <label>authserv-id des Mailservers<input value={draft.authservId} onChange={set("authservId")} maxLength={253} placeholder="mx.example.com" autoComplete="off" autoCapitalize="none" spellCheck={false}/></label>
          <p className="config-note">Steht in jeder empfangenen Mail im Kopf „Authentication-Results:“ vor dem ersten Semikolon und ist bei allen Postfächern desselben Mailservers gleich. Nur damit lässt sich die Echtheit eingehender Mails prüfen; ohne sie lässt sich kein E-Mail-Eingang einrichten.</p>
          <p className="config-note">Abgerufen wird erst, wenn in der Personalakte ein E-Mail-Eingang (Auslöser) eingerichtet ist.</p>
        </>}
        <SetupInfo>Die Zugangsdaten werden beim Speichern geprüft. Passwörter bleiben geschützt und liegen nur im n8n-Credential des KI-Mitarbeiters.</SetupInfo>
        {error&&<p role="alert" className="error">{error}</p>}
      </form>
    </ConfigDrawer>}
    {confirmationDialog}
  </section>;
}
