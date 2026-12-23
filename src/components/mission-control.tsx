import { Suspense } from "react";
import Link from "next/link";
import { dashboardDirectory, dashboardActivity, dashboardPrompt } from "@/lib/dashboard-data";
import { isAdministrator, isSystemAdministrator } from "@/lib/agent-access-policy";
import { dashboardVisualDirectory, type DashboardAgent } from "@/lib/dashboard-portraits";
import { readVisibleTeamPeople } from "@/lib/team-people-server";
import type { TeamPerson } from "@/lib/team-people-policy";
import { DashboardGalaxy } from "@/components/dashboard-galaxy";
import type { PortalTeam } from "@/lib/team-access-policy";
import { DashboardTeamGrid } from "@/components/dashboard-team-grid";
import { DashboardActivityChart } from "@/components/dashboard-activity-chart";
import { ActivityBlock, DashboardCostMetric } from "@/components/activity-monitor";
import { LocalTime } from "@/components/local-time";
import { UsageCard } from "@/components/usage-card";

type Identity = {userId:string;name:string;role:string|null|undefined};
function HeroFrame({name,agents,status,teams=[],people,globalChat=false,teamChatEnabled=false}:{name:string;agents:DashboardAgent[];status:string;teams?:PortalTeam[];people?:TeamPerson[];globalChat?:boolean;teamChatEnabled?:boolean}){
  return <section className="mc-hero">
    <div><div className="mc-eyebrow"><span className={status==="ready"?"mc-dot ready":"mc-dot"}/> YOUR INTELLIGENT WORKFORCE</div>
      <h1>Dein Team.<br/>Mehr Möglichkeiten.</h1>
      <p className="mc-greeting">Willkommen, {name}.</p>
      <p>{status==="loading"?"Dein persönliches Team wird geladen …":status==="ready"?(agents.length?agents.length+" "+(agents.length===1?"KI-Mitarbeiter steht":"KI-Mitarbeiter stehen")+" dir zur Verfügung. Entdecke ihre Möglichkeiten und bringe deine nächste Idee ins Rollen.":"Dir sind aktuell keine Agenten freigegeben."):"Dein persönlicher Zugang zur AI-Workforce. Das Teamverzeichnis ist aktuell nicht verfügbar."}</p>
      <div className="mc-actions">{agents.length>0&&<><Link className="mc-primary" href="/dashboard/chat">＋ Chat starten</Link><a className="mc-secondary" href="#my-team">Team entdecken ↗</a></>}<Link className="mc-secondary" href="/dashboard/profile">Mein Profil</Link></div>
    </div><DashboardGalaxy agents={agents} teams={teams} people={people} status={status} globalChat={globalChat} teamChatEnabled={teamChatEnabled}/>
  </section>;
}
async function Hero({userId,role,name}:Identity){const d=await dashboardVisualDirectory(userId,role);const people=d.status==="ready"?await readVisibleTeamPeople({id:userId,admin:isAdministrator(role)},(d.teams??[]).map(t=>t.id)):null;return <HeroFrame name={name} agents={d.agents} status={d.status} teams={d.teams} people={people?.length?people:undefined} globalChat={isAdministrator(role)&&d.status==="ready"&&d.agents.length>0} teamChatEnabled={d.teamChatEnabled===true}/>;}
function Metric({label,value,detail,href}:{label:string;value:string|number;detail:string;href?:string}){
  const body=<><span className="mc-muted">{label}</span><strong className="mc-number">{value}</strong><span className="mc-muted">{detail}</span></>;
  return href?<Link href={href} className="mc-card mc-metric">{body}</Link>:<div className="mc-card mc-metric">{body}</div>;
}
async function DirectoryMetric({userId,role}:Identity){const d=await dashboardDirectory(userId,role);return d.status==="ready"?<Metric label="KI-Mitarbeiter" value={d.agents.length} detail="Für dich freigegeben" href="#my-team"/>:null;}
async function ActivityMetrics({userId}:Identity){const a=await dashboardActivity(userId);if(!a)return null;return <><Metric label="Meine Gespräche" value={a.conversations} detail="Gespeicherte Portal-Chats" href="/dashboard/chat"/><Metric label="Chat-Anfragen heute" value={a.days.at(-1)?.requests??0} detail="Eigene Anfragen · UTC" href="/dashboard/chat"/></>;}
async function ActivityChart({userId}:Identity){const a=await dashboardActivity(userId);return a?<DashboardActivityChart days={a.days}/>:<section className="mc-card"><h2>Meine Anfragen</h2><p className="mc-muted">Chat-Statistik momentan nicht verfügbar.</p></section>;}
async function Health({userId,role}:Identity){const [d,p,a]=await Promise.all([dashboardDirectory(userId,role),dashboardPrompt(role),dashboardActivity(userId)]);
  const rows=[["AI-XForce Portal","Seite erreichbar",true],["Teamverzeichnis",d.status==="ready"?"Erreichbar":d.status==="not-configured"?"Nicht eingerichtet":d.status==="access-unavailable"?"Freigabeprüfung fehlgeschlagen":"Nicht erreichbar",d.status==="ready"],["Portal-Chat-Historie",a?"Lesbar":"Nicht erreichbar",!!a]];
  if(p.status==="ready")rows.push(["Master Prompt","Version "+p.version,true]);else if(p.status==="unavailable")rows.push(["Master Prompt","Nicht verfügbar",false]);
  return <section className="mc-card"><div className="mc-card-head"><h2>System Health</h2><a className="mc-small-link" href="/dashboard?view=overview">↻ Neu laden</a></div>
    {rows.map(([label,value,ok])=><div key={String(label)} className="mc-status"><strong>{label}</strong><span className={ok?"mc-ok":"mc-warn"}>{value}</span></div>)}
    <p className="mc-muted">Status beim Laden dieser Seite. Keine Agenten-Ausführung ausgelöst.</p></section>;
}
async function Team({userId,role}:Identity){const d=await dashboardVisualDirectory(userId,role);if(d.status!=="ready")return null;return <section id="my-team" className="mc-team-section">
  <div className="mc-section-head"><div><h2>Dein AI-Team</h2><p className="mc-muted">Individuelle Kompetenzen. Gemeinsame Wirkung.</p></div>{d.agents.length>0&&<Link className="mc-small-link" href="/dashboard/teams">Teams öffnen ↗</Link>}</div>
  <DashboardTeamGrid agents={d.agents} teams={d.teams??[]}/>
  </section>;}
async function SystemActivity({userId,role}:Identity){const d=await dashboardVisualDirectory(userId,role);return <ActivityBlock agents={d.agents}/>;}
async function Recent({userId}:Identity){const a=await dashboardActivity(userId);if(!a)return null;return <section className="mc-card"><div className="mc-card-head"><h2>Letzte Gespräche</h2><Link className="mc-small-link" href="/dashboard/chat">Verlauf ↗</Link></div>
    {a.recent.length?<ul className="mc-recent">{a.recent.map(c=><li key={c.id}><Link className="mc-recent-row" href={"/dashboard/chat?conversation="+encodeURIComponent(c.id)}><span className="mc-icon" aria-hidden="true">◫</span><span className="mc-recent-text"><strong title={c.title}>{c.title}</strong><LocalTime value={c.updatedAt}/></span><span className="mc-arrow" aria-hidden="true">↗</span></Link></li>)}</ul>:<p className="mc-muted">Deine letzten Gespräche erscheinen hier.</p>}
  </section>;}
async function QuickActions({userId,role}:Identity){const admin=isAdministrator(role);const d=await dashboardDirectory(userId,role);const p=admin?await dashboardPrompt(role):null;
  const links=[...(d.agents.length?[["＋","Chat starten","/dashboard/chat"],["♙","Team entdecken","/dashboard/teams"]]:[]),...(p?.status==="ready"?[["≡","Master Prompt verwalten","/dashboard/prompts"]]:[]),...(admin?[["⚙","Benutzer & Berechtigungen","/dashboard/users"]]:[]),...(isSystemAdministrator(role)?[["↔","System Setup","/dashboard/workforce"]]:[]),["◎","Mein Profil","/dashboard/profile"]];
  return <section className="mc-card"><div className="mc-card-head"><h2>Schnellzugriffe</h2></div>{links.map(([symbol,label,href])=><Link className="mc-quick" key={href} href={href}><span className="mc-icon">{symbol}</span>{label}<span className="mc-arrow">↗</span></Link>)}</section>;
}
const Loading=()=> <div className="mc-card mc-muted" role="status">Wird geladen …</div>;
export function MissionControl(identity:Identity){
  const admin=isAdministrator(identity.role);
  return <div className="mc">
    <Suspense fallback={<HeroFrame name={identity.name} agents={[]} status="loading"/>}><Hero {...identity}/></Suspense>
    <UsageCard/>
    <div className="mc-section-head"><h2>Deine Workforce in Zahlen</h2><span className="mc-muted">Aktuelle Daten</span></div>
    <div className="mc-metrics"><Suspense fallback={null}><DirectoryMetric {...identity}/></Suspense><Suspense fallback={<Loading/>}><ActivityMetrics {...identity}/></Suspense>{admin&&<DashboardCostMetric/>}</div>
    <div className="mc-split"><Suspense fallback={<Loading/>}><ActivityChart {...identity}/></Suspense>{admin&&<Suspense fallback={<Loading/>}><Health {...identity}/></Suspense>}</div>
    {admin&&<Suspense fallback={<Loading/>}><SystemActivity {...identity}/></Suspense>}
    <Suspense fallback={null}><Team {...identity}/></Suspense>
    <div className="mc-split"><Suspense fallback={<Loading/>}><Recent {...identity}/></Suspense><Suspense fallback={<Loading/>}><QuickActions {...identity}/></Suspense></div>
    <footer className="mc-footer"><span>AI-XForce · Human meets AI</span><span>Live-Daten · Berechtigungsbasiert</span></footer>
  </div>;
}
