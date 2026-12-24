"use client";

import {useEffect,useRef,useState,type ChangeEvent,type DragEvent} from "react";
import {parsePersonnel,type Personnel} from "@/lib/personnel-preview";
import {capabilityDisplayLabel,capabilityKeys,normalizeRuntimeAgentCreate,parseLiveCapabilities,type CapabilityGroup,type CapabilityGroups} from "@/lib/personnel-management";
import {MAX_AGENT_FILE_CHARS,importCreateBody,importFollowUp,planAgentImport,raisedAutonomy,readAgentFile,type ReadAgentFile} from "@/lib/agent-file";
import {DEFAULT_AUTONOMY,autonomyLabel} from "@/lib/autonomy";

const groupLabels:Record<CapabilityGroup,string>={Tools:"Tool",Skills:"Skill",Stakeholder:"Stakeholder",Experts:"Experte"};
const personnelApi="/api/workforce/personnel";
const post=(body:object)=>fetch(personnelApi,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});

/** Einstellung aus einer Exportdatei: Datei prüfen → Abgleich mit diesem System → anlegen, danach genau eine Veröffentlichung für den Rest. */
export function ImportAgent({teams,existing,onBack,onClose,onBusy,onImported}:{teams:{id:string;name:string}[];existing:Personnel[];onBack:()=>void;onClose:()=>void;onBusy:(busy:boolean)=>void;onImported:(p:Personnel,notes:string[])=>void}){
  const [file,setFile]=useState<ReadAgentFile|null>(null),[name,setName]=useState(""),[teamIds,setTeamIds]=useState<string[]>([]),[acceptAutonomy,setAcceptAutonomy]=useState(false);
  const [catalog,setCatalog]=useState<CapabilityGroups|null>(null),[catalogReady,setCatalogReady]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[uncertain,setUncertain]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  // Der Fähigkeitenkatalog ist für alle KI-Mitarbeiter der Runtime derselbe.
  const reference=existing.find(p=>p.modelConfiguration&&p.workflowId);
  const referenceId=reference?.memberId;
  useEffect(()=>{
    if(referenceId===undefined){setCatalogReady(true);return;}
    const controller=new AbortController();
    void (async()=>{
      try{
        const res=await fetch(personnelApi+"?view=capabilities&memberId="+referenceId,{cache:"no-store",signal:controller.signal});
        const live=res.ok?parseLiveCapabilities(await res.json(),referenceId):null;
        if(!controller.signal.aborted&&live?.policyEditable)setCatalog(live.catalog);
      }catch{/* Ohne Katalog werden keine Fähigkeiten freigegeben; der Dialog sagt es. */}
      finally{if(!controller.signal.aborted)setCatalogReady(true);}
    })();
    return()=>controller.abort();
  },[referenceId]);
  const agent=file?.agent;
  const plan=agent?planAgentImport(agent,{teams,catalog,allowedModelIds:reference?.modelConfiguration?.allowedModelIds??null}):null;
  const taken=existing.some(p=>p.profile.name.trim().toLowerCase()===name.trim().toLowerCase());
  const accepted=plan?capabilityKeys.reduce((n,k)=>n+plan.capabilities[k].length,0):0;

  async function open(f:File|undefined){
    if(!f||busy||uncertain)return;
    setError("");
    try{
      if(f.size>MAX_AGENT_FILE_CHARS*2)throw Error("Die Datei ist zu groß für den Export eines KI-Mitarbeiters.");
      const next=readAgentFile(await f.text());
      setFile(next);setName(next.agent.name);setAcceptAutonomy(false);
      setTeamIds(planAgentImport(next.agent,{teams,catalog:null,allowedModelIds:null}).teamIds);
    }catch(e){setFile(null);setError(e instanceof Error?e.message:"Die Datei konnte nicht gelesen werden.");}
  }
  function choose(e:ChangeEvent<HTMLInputElement>){const f=e.target.files?.[0];e.target.value="";void open(f);}
  function drop(e:DragEvent){e.preventDefault();void open(e.dataTransfer.files[0]);}

  /** Alles, was die Anlage nicht kennt (Bild, Sprache, Zeitzone, Signatur, Modell, Autonomie). Scheitert es, bleibt der Mitarbeiter mit Standardwerten nutzbar. */
  async function complete(created:Personnel):Promise<{record:Personnel;notes:string[]}>{
    const notes:string[]=[];
    try{
      const res=await fetch(personnelApi,{cache:"no-store"});
      const v=await res.json();
      const current=res.ok&&Array.isArray(v.rows)?parsePersonnel(JSON.stringify(v.rows)).find(p=>p.memberId===created.memberId):undefined;
      if(!current)throw Error();
      const change=importFollowUp(current,agent!,acceptAutonomy);
      if(!change)return {record:current,notes};
      const saved=await post({action:"publish",memberId:current.memberId,expectedVersion:current.version,...change});
      const result=await saved.json();
      if(!saved.ok||result.ok!==true||!result.record)throw Error();
      return {record:parsePersonnel(JSON.stringify([result.record]))[0],notes};
    }catch{
      notes.push("Profilbild, Sprache, Zeitzone, Signatur, Modell und Autonomiestufe konnten nicht bestätigt werden. Bitte in der Personalakte prüfen.");
      return {record:created,notes};
    }
  }
  async function run(){
    if(!agent||!plan||busy||uncertain||!catalogReady)return;
    let draft;try{draft=normalizeRuntimeAgentCreate(importCreateBody(agent,plan,name,teamIds));}catch(e){setError(e instanceof Error?e.message:"Ungültige Angaben.");return;}
    setBusy(true);onBusy(true);setError("");
    try{
      const res=await post({action:"createRuntimeAgent",draft});
      const v=await res.json().catch(()=>({}));
      if(!res.ok){
        // 400, 409 und 413 lehnen vor dem Schreiben ab; alles andere ist unklar und wird nicht wiederholt.
        if(![400,409,413].includes(res.status))setUncertain(true);
        setError((typeof v.error==="string"?v.error:"Anlage nicht bestätigt.")+(res.status===409?" Auch Namen entlassener KI-Mitarbeiter bleiben belegt.":""));return;
      }
      if(v.ok!==true||!v.record)throw Error("Anlage nicht eindeutig bestätigt.");
      const created=parsePersonnel(JSON.stringify([v.record]))[0];
      if(created.profile.name!==draft.name||created.workflowId!=="runtime-"+created.memberId)throw Error("Anlage nicht eindeutig bestätigt.");
      const {record,notes}=await complete(created);
      onImported(record,notes);
    }catch(e){setUncertain(true);setError((e instanceof Error?e.message:"Anlage fehlgeschlagen.")+" Bitte Stand prüfen, nicht erneut importieren.");}
    finally{setBusy(false);onBusy(false);}
  }

  const hints=agent&&plan?[
    ...file.notes,
    ...(plan.missingTeams.length?["Diese Teams gibt es hier nicht: "+plan.missingTeams.join(", ")+"."]:[]),
    ...(plan.modelMissing?["Das Modell "+agent.modelId+" ist hier nicht freigegeben; es gilt der Systemstandard."]:[]),
    ...(agent.email||agent.phone?["E-Mail-Adresse und Telefonnummer werden nicht übernommen, damit sie nicht doppelt vergeben sind: "+[agent.email,agent.phone].filter(Boolean).join(" · ")]:[]),
  ]:[];
  return <article className="hire-card hire-manual stack" onDragOver={e=>e.preventDefault()} onDrop={drop}>
    <h2>Aus Datei importieren</h2>
    <p className="muted">Wähle die Exportdatei eines KI-Mitarbeiters. Auch Exporte aus älteren AI-XForce-Versionen lassen sich einlesen. Es entsteht immer ein neues Teammitglied, bestehende Personalakten bleiben unverändert.</p>
    <input ref={input} type="file" hidden accept=".json,application/json" onChange={choose}/>
    {!agent&&<button type="button" className="secondary import-drop" onClick={()=>input.current?.click()}>Exportdatei auswählen oder hierher ziehen</button>}
    {agent&&plan&&<>
      <div className="import-head"><strong>{agent.name} {agent.symbol} · {agent.jobTitle}</strong><small className="muted">{[file.personnelVersion&&"Personalakte "+file.personnelVersion,file.exportedAt&&"exportiert am "+new Date(file.exportedAt).toLocaleDateString("de-DE")].filter(Boolean).join(" · ")}</small></div>
      <label>Name<input maxLength={100} disabled={busy||uncertain} value={name} onChange={e=>setName(e.target.value)}/></label>
      {taken&&<p className="error">Diesen Namen gibt es bereits. Bitte einen anderen wählen.</p>}
      {teams.length>0&&<div className="stack hire-teams"><span className="hire-label">Teams</span><div className="hire-chips" role="group" aria-label="Teams">{teams.map(t=><button type="button" key={t.id} aria-pressed={teamIds.includes(t.id)} className={"hire-chip"+(teamIds.includes(t.id)?" on":"")} disabled={busy||uncertain} onClick={()=>setTeamIds(v=>v.includes(t.id)?v.filter(x=>x!==t.id):[...v,t.id])}>{t.name}</button>)}</div></div>}
      {raisedAutonomy(agent)&&<label className="hire-cap"><input type="checkbox" checked={acceptAutonomy} disabled={busy||uncertain} onChange={e=>setAcceptAutonomy(e.target.checked)}/><span><strong>Autonomie aus der Datei übernehmen: {autonomyLabel(agent.autonomy!)}</strong><small className="muted import-note">Ohne Häkchen gilt der Standard, {autonomyLabel(DEFAULT_AUTONOMY)}.</small></span></label>}
      <div className="hire-info"><strong>Fähigkeiten</strong>{!catalogReady?<small role="status">Katalog wird gelesen …</small>:<>
        <small>{accepted} von {accepted+plan.missing.length} werden freigegeben.</small>
        {plan.missing.length>0&&<small>{catalog?"Hier nicht vorhanden":"Katalog nicht lesbar, deshalb nicht freigegeben"}: {plan.missing.map(m=>capabilityDisplayLabel(m.name,m.group)+" ("+groupLabels[m.group]+")").join(", ")}. {catalog?"Plugin oder Skill zuerst einrichten oder später in der Personalakte freigeben.":"Bitte später in der Personalakte freigeben."}</small>}
      </>}</div>
      {hints.length>0&&<div className="hire-info"><strong>Hinweise</strong>{hints.map(h=><small key={h}>{h}</small>)}</div>}
      <small className="muted">Nicht Teil der Datei: Erinnerungen, Chats, Auslöser, Bezugsperson, Erreichbarkeit und Zugangsdaten.</small>
    </>}
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="hire-actions">{!uncertain&&<button type="button" className="link-button" disabled={busy} onClick={onBack}>‹ Zurück</button>}{agent&&!uncertain&&<button type="button" className="link-button" disabled={busy} onClick={()=>input.current?.click()}>Andere Datei wählen</button>}<span/>{uncertain?<button type="button" className="secondary" onClick={onClose}>Schließen und Stand prüfen</button>:agent&&<button type="button" className="hire-primary" disabled={busy||!catalogReady||!name.trim()||taken} onClick={()=>void run()}>{busy?"Wird importiert …":"Jetzt importieren"}</button>}</div>
  </article>;
}
