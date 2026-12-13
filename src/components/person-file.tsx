"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {UserAvatar} from "@/components/user-avatar";
import {AgentAvatar} from "@/components/dashboard-live-network";
import {MemoryPanel} from "@/components/memory-panel";
import {knowledgeAccessLabel,portalRoleLabel,type PersonFile as PersonFileData} from "@/lib/team-people-policy";
import type {DashboardAgent} from "@/lib/dashboard-portrait-policy";
import "./personnel-preview.css";
import "./person-file.css";

type Tab="Profil"|"Zusammenarbeit"|"Erinnerungen";

/** Personalakte eines Menschen im Seitenfenster der Teams-Ansicht; nur Portaldaten, keine n8n-Personalakte. */
export function PersonFile({personId,admin,agents,titleId,onClose,onOpenAgent}:{personId:string;admin:boolean;agents:DashboardAgent[];titleId:string;onClose:()=>void;onOpenAgent:(agentId:string)=>void}){
  const [person,setPerson]=useState<PersonFileData|null>(null),[error,setError]=useState(""),[tab,setTab]=useState<Tab>("Profil"),[memoryAgent,setMemoryAgent]=useState("");
  useEffect(()=>{
    const controller=new AbortController();setPerson(null);setError("");setTab("Profil");
    fetch("/api/workforce/people?"+new URLSearchParams({id:personId}),{cache:"no-store",signal:controller.signal})
      .then(async r=>{const v=await r.json().catch(()=>null);if(!r.ok||v?.version!==1)throw Error(v?.error||"Personalakte nicht verfügbar.");setPerson(v.person);})
      .catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Personalakte nicht verfügbar.");});
    return()=>controller.abort();
  },[personId]);
  const contacts=person?agents.filter(a=>person.contactFor.includes(a.id)):[];
  const tabs:Tab[]=person?.self?["Profil","Zusammenarbeit","Erinnerungen"]:["Profil","Zusammenarbeit"];
  const memoryId=memoryAgent||agents[0]?.id||"",memoryName=agents.find(a=>a.id===memoryId)?.name??"";
  return <div className="person-file">
    <div className="personnel-drawer-bar"><span className="eyebrow" id={titleId}>AI-XFORCE · PERSONALAKTE{person?" · "+person.name:""}</span><span className="personnel-test-label">Mensch</span>{person&&!person.self&&<Link className="personnel-chat" href={"/dashboard/chat?"+new URLSearchParams({dm:person.id})}>Nachricht senden</Link>}<button type="button" className="secondary personnel-close" aria-label="Personalakte schließen" onClick={onClose}>×</button></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {!person&&!error&&<p className="muted" role="status">Personalakte wird geladen …</p>}
    {person&&<>
      <div className="person-file-hero">
        <UserAvatar userId={person.id} name={person.name} image={person.image} size={72}/>
        <div className="person-file-hero-text"><div className="eyebrow">MENSCH · {portalRoleLabel(person.role).toUpperCase()}</div><h1>{person.name}</h1>{person.profession&&<h2>{person.profession}</h2>}
          <div className="person-file-chips">{person.teams.map(t=><span key={t.id}>{t.name}</span>)}</div></div>
      </div>
      <nav className="personnel-tabs" aria-label="Personalakte">{tabs.map(t=><button key={t} type="button" aria-current={tab===t?"page":undefined} className={tab===t?"active":""} onClick={()=>setTab(t)}>{t}</button>)}</nav>
      {tab==="Profil"&&<div className="stack">
        <section className="person-file-section"><h3>Persönliche Angaben</h3>
          <dl className="person-file-facts"><div><dt>Funktion</dt><dd>{person.profession||"Nicht angegeben"}</dd></div><div><dt>Portal-Rolle</dt><dd>{portalRoleLabel(person.role)}</dd></div>{person.private&&<div><dt>E-Mail</dt><dd>{person.private.email}</dd></div>}</dl>
          {person.private?.bio&&<p className="person-file-bio">{person.private.bio}</p>}
          {person.private&&<small className="muted">E-Mail und „Über mich“ sehen nur {person.self?"du":"die Person"} und Administratoren.</small>}
          {person.self&&<Link className="person-file-link" href="/dashboard/profile">Eigenes Profil bearbeiten ↗</Link>}
        </section>
        <section className="person-file-section"><h3>Teams und Zugriff</h3>
          {person.teams.length?person.teams.map(t=><div className="person-file-row" key={t.id}><strong>{t.name}</strong>{person.private&&<span className="muted">{person.private.teamChatEnabled?"Teamchat erlaubt":"Kein Teamchat"} · Wissen: {knowledgeAccessLabel(person.private.knowledgeAccess)}</span>}</div>):<p className="muted">Keinem Team zugeordnet.</p>}
          {admin&&<Link className="person-file-link" href="/dashboard/users">In Benutzerverwaltung bearbeiten ↗</Link>}
        </section>
      </div>}
      {tab==="Zusammenarbeit"&&<section className="person-file-section"><h3>Bezugsperson für</h3>
        {contacts.length?<div className="person-file-chips agents">{contacts.map(a=><button type="button" key={a.id} onClick={()=>onOpenAgent(a.id)}><AgentAvatar agent={a} color="var(--color-avatar-bg)"/>{a.name} (KI)</button>)}</div>:<p className="muted">Für keinen sichtbaren KI-Mitarbeiter als Bezugsperson eingetragen.</p>}
        <small className="muted">Die Bezugsperson entscheidet Freigaben eines KI-Mitarbeiters, wenn niemand die Aktion ausgelöst hat.</small>
      </section>}
      {tab==="Erinnerungen"&&person.self&&<section className="person-file-section"><h3>Was KI-Mitarbeiter sich über dich merken</h3>
        <small className="muted">Nur für dich sichtbar. Jeder Eintrag lässt sich bearbeiten oder löschen.</small>
        {agents.length?<><label className="person-file-select">KI-Mitarbeiter<select value={memoryId} onChange={e=>setMemoryAgent(e.target.value)}>{agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          {memoryId&&<MemoryPanel key={memoryId} agentId={memoryId} agentName={memoryName} admin={admin}/>}</>:<p className="muted">Keine KI-Mitarbeiter sichtbar.</p>}
      </section>}
    </>}
  </div>;
}
