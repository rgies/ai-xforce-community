"use client";
import {useEffect,useState,type ReactNode} from "react";
import Link from "next/link";
import {UserAvatar} from "@/components/user-avatar";
import {AgentAvatar} from "@/components/dashboard-live-network";
import {MemoryPanel} from "@/components/memory-panel";
import {knowledgeAccessLabel,type PortalPersonRole,type PersonFile as PersonFileData} from "@/lib/team-people-policy";
import {taskLevelLabels} from "@/lib/task-access-policy";
import type {DashboardAgent} from "@/lib/dashboard-portrait-policy";
import "./personnel-preview.css";
import "./personnel-dna.css";
import "./person-file.css";

type Tab="Übersicht"|"Profil"|"Zusammenarbeit"|"Erinnerungen"|"Zugriff";

const ROLE:Record<PortalPersonRole,{label:string;text:string}>={
  admin:{label:"Administrator",text:"Systemweite Rolle mit Zugriff auf alle Teams, Benutzer und Einstellungen. Die teambezogenen Zugriffsrechte werden getrennt ausgewiesen."},
  operator:{label:"Systembetreuer",text:"Betreut KI-Mitarbeiter, Teams und Einstellungen des Systems. Die teambezogenen Zugriffsrechte werden getrennt ausgewiesen."},
  user:{label:"Benutzer",text:"Arbeitet in den freigegebenen Teams mit KI-Mitarbeitern und Menschen zusammen."},
};
const KNOWLEDGE=[["reader","Lesen"],["editor","Bearbeiten"],["manager","Verwalten"],["none","Kein Zugriff"]] as const;
const TASK_PILL={none:"none",personal:"reader",team:"manager"} as const;
const knowledgeClass=(access:string)=>KNOWLEDGE.some(([k])=>k===access)?access:"none";

/** Führendes Emoji eines Teamnamens als Symbol, sonst der Anfangsbuchstabe. */
export function teamBadge(name:string):{icon:string;label:string;emoji:boolean}{
  const emoji=name.match(/^\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*\s*/u)?.[0];
  const label=emoji?name.slice(emoji.length).trim()||name:name;
  return {icon:emoji?emoji.trim():(label.trim()[0]??"·").toUpperCase(),label,emoji:!!emoji};
}

const Pencil=()=><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>;
const NODES=[[20,40],[64,20],[137,18],[164,59],[131,100],[85,130],[22,115],[49,82]] as const;
const Network=()=><svg viewBox="0 0 180 150" className="person-file-network" aria-hidden="true">
  <g className="lines"><circle cx="94" cy="72" r="65"/><circle cx="94" cy="72" r="49"/><path d="M20 40L64 20L137 18L164 59L131 100L85 130L22 115L49 82L20 40M64 20L94 72L137 18M49 82L94 72L164 59M22 115L94 72L85 130M131 100L94 72"/></g>
  {NODES.map(([x,y],i)=><circle key={i} className="node" cx={x} cy={y} r="2.8"/>)}
  <circle className="core" cx="94" cy="72" r="10"/><circle className="core-dot" cx="94" cy="69" r="2.6"/><path className="core-dot" d="M88.5 77.5a5.5 4 0 0 1 11 0z"/>
</svg>;

function Card({icon,title,sub,action,children}:{icon:string;title:string;sub?:string;action?:ReactNode;children?:ReactNode}){
  return <article className="person-file-card"><header><span className="person-file-icon" aria-hidden="true">{icon}</span><div><h3>{title}</h3>{sub&&<small>{sub}</small>}</div>{action}</header>{children}</article>;
}
const More=({label,onClick}:{label:string;onClick:()=>void})=><button type="button" className="person-file-more" onClick={onClick}>{label} ›</button>;
const Lock=({children}:{children:ReactNode})=><small className="person-file-lock"><span aria-hidden="true">🔒</span> {children}</small>;

/** Personalakte eines Menschen im Seitenfenster (Teams, Chat); nur Portaldaten, keine n8n-Personalakte. */
export function PersonFile({personId,admin,agents,titleId,onClose,onOpenAgent}:{personId:string;admin:boolean;agents:DashboardAgent[];titleId:string;onClose:()=>void;onOpenAgent:(agentId:string)=>void}){
  const [person,setPerson]=useState<PersonFileData|null>(null),[error,setError]=useState(""),[tab,setTab]=useState<Tab>("Übersicht"),[memoryAgent,setMemoryAgent]=useState("");
  useEffect(()=>{
    const controller=new AbortController();setPerson(null);setError("");setTab("Übersicht");
    fetch("/api/workforce/people?"+new URLSearchParams({id:personId}),{cache:"no-store",signal:controller.signal})
      .then(async r=>{const v=await r.json().catch(()=>null);if(!r.ok||v?.version!==1)throw Error(v?.error||"Personalakte nicht verfügbar.");setPerson(v.person);})
      .catch(e=>{if(!controller.signal.aborted)setError(e instanceof Error?e.message:"Personalakte nicht verfügbar.");});
    return()=>controller.abort();
  },[personId]);
  const contacts=person?agents.filter(a=>person.contactFor.includes(a.id)):[];
  const tabs:Tab[]=["Übersicht","Profil","Zusammenarbeit",...(person?.self?["Erinnerungen" as const]:[]),...(person?.private?["Zugriff" as const]:[])];
  const memoryId=memoryAgent||agents[0]?.id||"",memoryName=agents.find(a=>a.id===memoryId)?.name??"";
  const own=!!person?.self,my=(mine:string,other:string)=>own?mine:other;
  const role=person?ROLE[person.role]:ROLE.user;
  const firstName=person?.firstName||person?.name.split(/\s+/)[0]||"";
  const editProfile=own?"/dashboard/profile":admin?"/dashboard/users":"";
  const knowledge=person?.private?knowledgeAccessLabel(person.private.knowledgeAccess):"";
  const teamsHeading=my("Meine Teams","Teams"),contactHeading="Bezugsperson für KI-Mitarbeiter";
  const teamCount=(n:number)=>n+" "+(n===1?"Teammitgliedschaft":"Teammitgliedschaften"),agentCount=(n:number)=>n+" "+(n===1?"zugeordneter KI-Mitarbeiter":"zugeordnete KI-Mitarbeiter");
  return <div className="person-file">
    <div className="personnel-drawer-bar"><span className="eyebrow" id={titleId}>AI-XFORCE · PERSONALAKTE{person?" · "+person.name:""}</span>{person&&!own&&<Link className="personnel-chat" href={"/dashboard/chat?"+new URLSearchParams({dm:person.id})}>Nachricht senden</Link>}{admin&&<Link className="person-file-admin" href="/dashboard/users">Verwaltung</Link>}<button type="button" className="secondary personnel-close" aria-label="Personalakte schließen" onClick={onClose}>×</button></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {!person&&!error&&<p className="muted" role="status">Personalakte wird geladen …</p>}
    {person&&<>
      <div className="person-file-hero">
        <div className="person-file-top">
          <div className="person-file-avatar">
            <UserAvatar userId={person.id} name={person.name} image={person.image} size={112}/>
            {own&&<Link className="person-file-pencil" href="/dashboard/profile" aria-label="Profilbild ändern" title="Profilbild ändern"><Pencil/></Link>}
          </div>
          <div className="person-file-hero-text">
            <div className="eyebrow">PERSONALAKTE · MENSCH</div>
            <h1>{person.name}</h1>
            {person.profession&&<h2>{person.profession}</h2>}
            <span className="person-file-role"><span aria-hidden="true">◆</span> {role.label}</span>
          </div>
          <Network/>
        </div>
        {(person.mission||own)&&<div className="person-file-mission">
          <div className="eyebrow"><span><span aria-hidden="true">◎</span> {my("MEINE MISSION","MISSION")}</span>{own&&<Link className="person-file-pencil inline" href="/dashboard/profile" aria-label="Mission bearbeiten" title="Mission bearbeiten"><Pencil/></Link>}</div>
          <p>{person.mission||"Noch keine Mission formuliert."}</p>
        </div>}
      </div>
      <nav className="personnel-tabs person-file-tabs" aria-label="Personalakte">{tabs.map(t=><button key={t} type="button" aria-current={tab===t?"page":undefined} className={tab===t?"active":""} onClick={()=>setTab(t)}>{t}</button>)}</nav>

      {tab==="Übersicht"&&<section className="person-file-page">
        <div className="person-file-heading"><h2>Was {firstName} ausmacht</h2><p className="muted">Rolle, Verantwortung und Zusammenarbeit auf einen Blick.</p></div>
        <div className="person-file-grid">
          <Card icon="♧" title={teamsHeading} action={person.teams.length?<More label="Alle Teams" onClick={()=>setTab("Zusammenarbeit")}/>:undefined}>
            <p className="person-file-count"><strong>{person.teams.length}</strong> {person.teams.length===1?"Team":"Teams"}</p>
            {person.teams.length?<ul className="person-file-team-list">{person.teams.map(t=>{const b=teamBadge(t.name);return <li key={t.id}><span className="person-file-team-icon" aria-hidden="true">{b.icon}</span><strong title={t.name}>{b.label}</strong><small>Mitglied</small></li>;})}</ul>:<p className="muted">Keinem Team zugeordnet.</p>}
          </Card>
          <Card icon="◎" title="Bezugsperson" action={contacts.length?<More label="Details" onClick={()=>setTab("Zusammenarbeit")}/>:undefined}>
            <p className="person-file-count"><strong>{contacts.length}</strong> KI-Mitarbeiter</p>
            {contacts.length?<div className="person-file-chips">{contacts.map(a=><button type="button" key={a.id} title={a.jobTitle||"KI-Mitarbeiter"} onClick={()=>onOpenAgent(a.id)}><span className="person-file-agent-avatar"><AgentAvatar agent={a} color="var(--color-avatar-bg)"/><span className="person-file-ai-badge">KI</span></span>{a.name}</button>)}</div>:<p className="muted">Für keinen sichtbaren KI-Mitarbeiter als Bezugsperson eingetragen.</p>}
            <small className="muted">Ansprechpartner für erforderliche Freigaben bei autonom ausgelösten Aktionen.</small>
          </Card>
          <Card icon="♙" title={my("Persönliches Profil","Profil")} sub="Funktion und Kontakt" action={<More label="Anzeigen" onClick={()=>setTab("Profil")}/>}>
            <p className="person-file-strong">{person.profession||"Keine Funktion angegeben"}</p>
          </Card>
          {own&&<Card icon="◉" title="Persönliches Gedächtnis" action={<More label="Anzeigen" onClick={()=>setTab("Erinnerungen")}/>}>
            <p className="muted">Meine Erinnerungen bei KI-Mitarbeitern</p>
            <Lock>Nur für mich sichtbar</Lock>
          </Card>}
          {!own&&person.private&&<Card icon="◇" title="Zugriff" sub="Rolle und Teamwissen" action={<More label="Anzeigen" onClick={()=>setTab("Zugriff")}/>}>
            <p className="person-file-strong">{role.label}</p><small className="muted">Teamwissen: {knowledge}</small>
          </Card>}
        </div>
      </section>}

      {tab==="Profil"&&<section className="person-file-page">
        <div className="person-file-heading"><h2>{my("Persönliches Profil","Profil")}</h2></div>
        <Card icon="♙" title="Persönliche Angaben" action={editProfile?<Link className="person-file-more" href={editProfile}>Bearbeiten ›</Link>:undefined}>
          <dl className="person-file-facts">
            <div><dt>Vorname</dt><dd>{person.firstName||person.name}</dd></div>
            <div><dt>Nachname</dt><dd>{person.lastName||"–"}</dd></div>
            <div><dt>Berufliche Funktion</dt><dd>{person.profession||"Nicht angegeben"}</dd></div>
            {person.private&&<div><dt>E-Mail-Adresse · Privat</dt><dd>{person.private.email}</dd></div>}
          </dl>
          {person.private&&<Lock>Die E-Mail-Adresse ist nur für {my("dich","die Person")} und berechtigte Administratoren sichtbar.</Lock>}
        </Card>
        {person.private&&<Card icon="≡" title="Über mich" action={own?<Link className="person-file-more" href="/dashboard/profile">Bearbeiten ›</Link>:undefined}>
          <p className="person-file-bio">{person.private.bio||(own?"Noch nichts über dich eingetragen.":"Noch nichts eingetragen.")}</p>
          <Lock>Nur für {my("dich","die Person")} und berechtigte Administratoren sichtbar.</Lock>
        </Card>}
      </section>}

      {tab==="Zusammenarbeit"&&<section className="person-file-page">
        <div className="person-file-heading"><h2>Zusammenarbeit</h2><p className="muted">Mitgliedschaften und Verantwortlichkeiten innerhalb der AI-XForce.</p></div>
        <Card icon="♧" title={teamsHeading} sub={teamCount(person.teams.length)}>
          {person.teams.length?<ul className="person-file-tiles">{person.teams.map(t=>{const b=teamBadge(t.name);return <li key={t.id}><span className="person-file-team-icon" aria-hidden="true">{b.icon}</span><div><strong title={t.name}>{b.label}</strong><small>Teammitglied</small></div></li>;})}</ul>:<p className="muted">Keinem Team zugeordnet.</p>}
        </Card>
        <Card icon="◎" title={contactHeading} sub={agentCount(contacts.length)}>
          {contacts.length?<ul className="person-file-tiles agents">{contacts.map(a=><li key={a.id}><button type="button" onClick={()=>onOpenAgent(a.id)}><span className="person-file-agent-avatar"><AgentAvatar agent={a} color="var(--color-avatar-bg)"/><span className="person-file-ai-badge">KI</span></span><div><strong title={a.name}>{a.name}</strong><small title={a.jobTitle}>{a.jobTitle||"KI-Mitarbeiter"}</small></div></button></li>)}</ul>:<p className="muted">Für keinen sichtbaren KI-Mitarbeiter als Bezugsperson eingetragen.</p>}
          <small className="muted">Die Bezugsperson entscheidet über erforderliche Freigaben, wenn kein Mensch die Aktion ausgelöst hat.</small>
        </Card>
      </section>}

      {tab==="Erinnerungen"&&own&&<section className="person-file-page">
        <div className="person-file-heading"><h2>Mein persönliches Gedächtnis</h2></div>
        <p className="person-file-note"><span aria-hidden="true">🔒</span> Deine persönlichen Erinnerungen sind ausschließlich für dich sichtbar.</p>
        {agents.length?<>
          <div className="person-file-card"><label className="person-file-select">KI-Mitarbeiter auswählen<select value={memoryId} onChange={e=>setMemoryAgent(e.target.value)}>{agents.map(a=><option key={a.id} value={a.id}>{a.name}{a.jobTitle?" · "+a.jobTitle:""}</option>)}</select></label></div>
          {memoryId&&<MemoryPanel key={memoryId} agentId={memoryId} agentName={memoryName} admin={admin} embedded/>}
        </>:<p className="muted">Keine KI-Mitarbeiter sichtbar.</p>}
      </section>}

      {tab==="Zugriff"&&person.private&&<section className="person-file-page">
        <div className="person-file-heading"><h2>Rollen und Zugriffsrechte</h2><p className="muted">Systemrolle und tatsächlich wirksame Berechtigungen.</p></div>
        <article className="person-file-card person-file-role-card"><span className="person-file-role-icon" aria-hidden="true">⬟</span><div><small className="muted">Portal-Rolle</small><h3>{role.label}</h3></div><p className="muted">{role.text}</p></article>
        <Card icon="▤" title="Teambezogene Berechtigungen" sub="Wirksame Zugriffsrechte für jedes Team">
          {person.teams.length?<div className="table-wrap"><table className="person-file-table"><thead><tr><th scope="col">Team</th><th scope="col">Team-Chat</th><th scope="col">Teamwissen</th></tr></thead>
            <tbody>{person.teams.map(t=>{const b=teamBadge(t.name);return <tr key={t.id}><th scope="row">{b.emoji&&<span aria-hidden="true">{b.icon} </span>}{b.label}</th><td><span className="person-file-pill reader">Erlaubt</span></td><td><span className={"person-file-pill "+knowledgeClass(person.private!.knowledgeAccess)}>{KNOWLEDGE.find(([k])=>k===knowledgeClass(person.private!.knowledgeAccess))?.[1]}</span></td></tr>;})}</tbody></table></div>:<p className="muted">Keinem Team zugeordnet, daher keine teambezogenen Rechte.</p>}
          <small className="muted">Team-Chat ergibt sich aus der Teammitgliedschaft. {person.role==="user"?"Das Recht am Teamwissen gilt für alle Teams und wird in der Benutzerverwaltung gepflegt.":"Als "+role.label+" verwaltet "+my("du","die Person")+" das Teamwissen immer, unabhängig von der Einstellung in der Benutzerverwaltung."}</small>
          <div className="person-file-legend"><small className="muted">Stufen für Teamwissen</small><div>{KNOWLEDGE.map(([k,l])=><span key={k} className={"person-file-pill "+k}>{l}</span>)}</div></div>
        </Card>
        <Card icon="☑" title="Aufgaben" sub="Zugriff auf den Bereich Aufgaben">
          <table className="person-file-table plain"><tbody><tr><th scope="row">Aufgaben</th><td><span className={"person-file-pill "+TASK_PILL[person.private.taskAccess]}>{taskLevelLabels[person.private.taskAccess]}</span></td></tr></tbody></table>
        </Card>
        {!!person.private.plugins?.length&&<Card icon="▦" title="Plugins" sub="Zugriff auf Menüpunkte aus Plugins">
          <table className="person-file-table plain"><tbody>{person.private.plugins.map(p=><tr key={p.id}><th scope="row">{p.label}</th><td><span className={"person-file-pill "+knowledgeClass(p.level)}>{knowledgeAccessLabel(p.level)}</span></td></tr>)}</tbody></table>
        </Card>}
        <Card icon="◇" title="Sichtbarkeit persönlicher Daten" sub="Bestehende Datenschutzregeln">
          <table className="person-file-table plain"><tbody>
            <tr><th scope="row">Name, Funktion, Mission</th><td>Gemeinsame Teams und Administratoren</td></tr>
            <tr><th scope="row">Profilbild</th><td>Alle angemeldeten Benutzer</td></tr>
            <tr><th scope="row">E-Mail und „Über mich“</th><td>{my("Ich","Die Person")} und Administratoren</td></tr>
            <tr><th scope="row">Persönliche Erinnerungen</th><td>{my("Nur ich","Nur die Person selbst")}</td></tr>
          </tbody></table>
        </Card>
      </section>}
    </>}
  </div>;
}
