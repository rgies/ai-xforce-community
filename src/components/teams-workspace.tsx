"use client";
import {useEffect,useRef,useState,useCallback,type CSSProperties,type FormEvent} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {TEAM_MISSION_MAX,DEFAULT_TEAM_ID} from "@/lib/team-access-policy";
import {teamChanges,teamDirty} from "@/lib/team-studio-policy";
import {shouldAutoSync} from "@/lib/config-auto-sync";
import {ConfirmDialog} from "./confirm-dialog";
import {PersonnelPreview} from "./personnel-preview";
import {StakeholderPanel} from "./stakeholder-panel";
import {parseStakeholderCatalog,type StakeholderCatalog} from "@/lib/stakeholder-contract";
import "./teams-manager.css";
import {PageHero} from "@/components/page-hero";
import {DashboardGalaxy} from "@/components/dashboard-galaxy";
import {AgentAvatar} from "@/components/dashboard-live-network";
import {agentChatHref,galaxyTeams} from "@/lib/dashboard-galaxy-policy";
import type {DashboardAgent} from "@/lib/dashboard-portrait-policy";
import type {PortalTeam} from "@/lib/team-access-policy";
import {PersonFile} from "@/components/person-file";
import {UserAvatar} from "@/components/user-avatar";
import {teamMembers,teamPeopleChanges,TEAM_CARD_MEMBER_LIMIT,portalRoleLabel,type TeamPerson} from "@/lib/team-people-policy";
import {TeamMemberPicker} from "@/components/team-member-picker";
import "./teams-workspace.css";

type Directory={scope:string;agents:DashboardAgent[];teams:PortalTeam[];people?:TeamPerson[];createEnabled?:boolean;teamLimit?:number};
type Draft={id:string;version:number;name:string;agentIds:string[];personIds:string[];mission?:string};
type Mutation="create"|"update"|"delete";
type Pending={kind:"mutation";action:Mutation;team:Draft}|{kind:"discard";next:()=>void};
const fresh=(supported:boolean):Draft=>({id:"",version:0,name:"",agentIds:[],personIds:[],...(supported?{mission:""}:{})});
const copy=(team:PortalTeam,people:readonly TeamPerson[]):Draft=>({...team,agentIds:[...team.agentIds],personIds:people.filter(p=>p.teamIds.includes(team.id)).map(p=>p.id)});
export function TeamsWorkspace({admin,agents:initialAgents,teams:initialTeams,people:initialPeople=[],status:initialStatus,initialView="teams",initialAgent,initialPerson}:{initialPerson?:string;admin:boolean;agents:DashboardAgent[];teams:PortalTeam[];people?:TeamPerson[];status:string;initialView?:"teams"|"people";initialAgent?:string}){
  const [view,setView]=useState<"teams"|"stakeholders"|"experts"|"skills">("teams");
  // Personalakte im Seitenfenster der Teams-Ansicht; Auswahl über die Personalakten-Spalte oder Teamkarten.
  const [drawer,setDrawer]=useState<{agentId?:string;teamId?:string;hire?:boolean;personId?:string}|null>(initialView==="people"?(initialPerson?{personId:initialPerson}:{agentId:initialAgent}):null);
  const drawerState=useRef({dirty:false,busy:false});
  const reportDrawerState=useCallback((dirty:boolean,busy:boolean)=>{drawerState.current={dirty,busy};},[]);
  const [peopleQuery,setPeopleQuery]=useState(""),[peopleTeam,setPeopleTeam]=useState<string|null>(null);
  const peopleRef=useRef<HTMLElement>(null),drawerRef=useRef<HTMLDialogElement>(null);
  const [drawerLeft,setDrawerLeft]=useState(0);
  const [stakeholderCatalog,setStakeholderCatalog]=useState<StakeholderCatalog|null>(null);
  const [expertCatalog,setExpertCatalog]=useState<StakeholderCatalog|null>(null);
  const [skillCatalog,setSkillCatalog]=useState<StakeholderCatalog|null>(null);
  // Kataloge erst nach dem ersten Teamstand laden: sie fragen dieselbe n8n-Instanz und bremsten sonst den Seitenaufbau.
  const [catalogsDue,setCatalogsDue]=useState(false);
  useEffect(()=>{if(!admin||!catalogsDue)return;const controller=new AbortController();let disposed=false;async function check(kind:"stakeholders"|"experts"|"skills",setCatalog:(c:StakeholderCatalog)=>void){try{const r=await fetch("/api/workforce/"+kind,{cache:"no-store",signal:controller.signal});if(r.ok){const catalog=parseStakeholderCatalog(await r.json(),kind==="skills"?100000:40000);if(!disposed)setCatalog(catalog);}}catch{/* optional capability is not advertised */}}void check("stakeholders",setStakeholderCatalog);void check("experts",setExpertCatalog);void check("skills",setSkillCatalog);return()=>{disposed=true;controller.abort();};},[admin,catalogsDue]);
  const [personnelRevision,setPersonnelRevision]=useState(0);
  const personnelState=useRef({dirty:false,busy:false});
  const reportPersonnelState=useCallback((dirty:boolean,busy:boolean)=>{personnelState.current={dirty,busy};},[]);
  const [denied,setDenied]=useState(false);
  const [data,setData]=useState<Directory|null>(null),[draft,setDraft]=useState<Draft|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[pending,setPending]=useState<Pending|null>(null),[needsReload,setNeedsReload]=useState(false),[search,setSearch]=useState("");
  const lock=useRef(false),editor=useRef<HTMLFormElement>(null),lastAttempt=useRef(0);
  const [lastSync,setLastSync]=useState<number|null>(null),[syncing,setSyncing]=useState(false);
  const noticeRef=useRef<HTMLParagraphElement>(null),showNotice=useRef(false);
  const original=draft?.id?data?.teams.find(t=>t.id===draft.id):undefined;
  const personDelta=draft?teamPeopleChanges(data?.people??[],draft.id,draft.personIds):{add:[],remove:[]};
  const dirty=!!draft&&(teamDirty(original,draft)||personDelta.add.length>0||personDelta.remove.length>0);
  useEffect(()=>{if(!dirty)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[dirty]);
  useEffect(()=>{if(draft)editor.current?.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});},[draft?.id]);
  async function load(){
    lastAttempt.current=Date.now();
    const response=await fetch("/api/workforce/teams",{cache:"no-store"});
    const result=await response.json();
    if(!response.ok){if(response.status===401||response.status===403){setData(null);setDraft(null);setPending(null);setDrawer(null);setDenied(true);}throw Error(result.error||"Teams konnten nicht geladen werden.");}
    setData(result);setLastSync(Date.now());setNeedsReload(false);
  }
  useEffect(()=>{if(admin)void refresh("initial");},[admin]);
  useEffect(()=>{
    if(!admin||denied)return;
    function onReturn(){
      if(shouldAutoSync({now:Date.now(),lastAttempt:lastAttempt.current,visible:document.visibilityState==="visible",blocked:lock.current||!!draft||!!pending||needsReload}))void refresh("auto");
    }
    window.addEventListener("focus",onReturn);
    document.addEventListener("visibilitychange",onReturn);
    return()=>{window.removeEventListener("focus",onReturn);document.removeEventListener("visibilitychange",onReturn);};
  },[admin,denied,draft,pending,needsReload]);
  function changeEditor(next:()=>void){if(lock.current)return;if(dirty)setPending({kind:"discard",next});else next();}
  function open(team:Draft|null){setSearch("");setDraft(team);setNotice("");}
  async function refresh(reason:"initial"|"auto"|"recovery"){
    if(lock.current)return;lock.current=true;setBusy(true);setSyncing(true);setError("");
    try{await load();if(reason==="recovery")setDraft(null);}
    catch(e){setNeedsReload(true);setError(e instanceof Error?e.message:"Synchronisation fehlgeschlagen.");}
    finally{lock.current=false;setBusy(false);setSyncing(false);setCatalogsDue(true);}
  }
  async function submit(action:Mutation,team:Draft){
    if(!admin||denied||!data||lock.current||needsReload)return;
    lock.current=true;setBusy(true);setError("");setNotice("");setPending(null);
    try{
      const response=await fetch("/api/workforce/teams",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({scope:data.scope,action,id:team.id,version:team.version,name:team.name,agentIds:team.agentIds,...(team.mission!==undefined?{mission:team.mission}:{})})});
      const result=await response.json();
      if(!response.ok){if(response.status===401||response.status===403){setData(null);setDraft(null);setDrawer(null);setDenied(true);}
        // Limit: nichts wurde geändert, deshalb keine Synchronisation nötig; Entwurf bleibt offen.
        if(result.code==="limit"){setError(result.error||"Limit erreicht.");return;}
        throw Error(result.error||"Änderung fehlgeschlagen.");}
      // Menschen = Teamfreigaben im Portal; nach dem bestätigten Teamstand in einem eigenen Schritt.
      const people=action==="delete"?{add:[],remove:[]}:teamPeopleChanges(data.people??[],team.id,team.personIds);
      if(people.add.length||people.remove.length){
        const teamId=action==="create"?result.id:team.id;
        const r2=await fetch("/api/workforce/teams",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({scope:data.scope,action:"people",id:teamId,...people})});
        if(!r2.ok){const e2=await r2.json().catch(()=>({}));setDraft(null);setNeedsReload(true);setError("Team gespeichert, Menschen aber nicht zugeordnet: "+(e2.error||"Änderung nicht bestätigt.")+" Bitte synchronisieren und erneut zuordnen.");try{await load();}catch{}return;}
      }
      if(action==="delete"){if(draft?.id===team.id)setDraft(null);}else setDraft(null);
      setNotice(action==="delete"?"Team gelöscht.":"Team erfolgreich gespeichert.");
      try{await load();}catch{setNeedsReload(true);setError("Änderung bestätigt, aber die Übersicht konnte nicht aktualisiert werden. Bitte Synchronisation wiederholen.");}
    }catch(e){setNeedsReload(true);setError((e instanceof Error?e.message:"Anfrage nicht bestätigt.")+" Bitte vor einem erneuten Schreibversuch synchronisieren.");}
    finally{lock.current=false;setBusy(false);}
  }
  function save(event:FormEvent<HTMLFormElement>){event.preventDefault();if(draft&&!lock.current&&!busy&&!needsReload&&draft.name.trim()&&(!draft.id||dirty))setPending({kind:"mutation",action:draft.id?"update":"create",team:{...draft,agentIds:[...draft.agentIds],personIds:[...draft.personIds]}});}
  const names=(ids:readonly string[])=>ids.map(id=>data?.agents.find(a=>a.id===id)?.name??data?.people?.find(p=>p.id===id)?.name??id).join(", ");
  const mutation=pending?.kind==="mutation"?pending:null;
  const delta=mutation?(()=>{const d=teamChanges(data?.teams.find(t=>t.id===mutation.team.id),mutation.team),p=teamPeopleChanges(data?.people??[],mutation.team.id,mutation.team.personIds);return {...d,added:[...d.added,...p.add],removed:[...d.removed,...p.remove]};})():null;
  const blocked=busy||needsReload||denied;
  const teamsFull=!!data&&data.teamLimit!==undefined&&data.teams.length>=data.teamLimit;
  const agents=admin?(data?.agents??[]):initialAgents;
  const teams=admin?(data?.teams??[]):initialTeams;
  const people=admin?(data?.people??[]):initialPeople;
  // Admins erhalten alle Benutzer (für den Team-Editor); Personalakten-Spalte nur mit Team.
  const teamPeople=people.filter(p=>p.teamIds.length>0);
  const status=admin?(data?"ready":error?"unavailable":"loading"):initialStatus;
  const canManage=admin&&!denied;
  const router=useRouter();

  const groups=galaxyTeams(agents,teams);
  const filterTeam=peopleTeam?groups.find(g=>g.id===peopleTeam):undefined;
  const peopleNeedle=peopleQuery.trim().toLowerCase();
  // Personalakten-Liste: KI-Mitarbeiter und Menschen gemeinsam, optional auf ein Team gefiltert („+N · Alle zeigen“).
  const listed=[...(filterTeam?filterTeam.agents:agents).map(a=>({kind:"agent" as const,id:a.id,name:a.name,sub:a.jobTitle??"",agent:a})),...teamPeople.filter(p=>!filterTeam||p.teamIds.includes(filterTeam.id)).map(p=>({kind:"person" as const,id:p.id,name:p.name,sub:portalRoleLabel(p.role),person:p}))]
    .filter(m=>(m.name+" "+m.sub).toLowerCase().includes(peopleNeedle)).sort((a,b)=>a.name.localeCompare(b.name,"de",{sensitivity:"base"}));
  function openPerson(personId:string){if(drawer?.personId===personId)return;leavePersonnel(()=>{drawerState.current={dirty:false,busy:false};setDrawer({personId});});}
  function showTeamPeople(teamId:string){setPeopleQuery("");setPeopleTeam(teamId);peopleRef.current?.scrollIntoView({block:"nearest",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});}
  function openProfile(agentId:string,teamId?:string){if(drawer?.agentId===agentId&&!drawer.hire){setDrawer({agentId,teamId});return;}leavePersonnel(()=>{drawerState.current={dirty:false,busy:false};setPersonnelRevision(n=>n+1);setDrawer({agentId,teamId});});}
  // Nach dem Entlassen gibt es keine Akte mehr zu zeigen: schließen, Meldung oben sichtbar machen.
  function memberDismissed(_workflowId:string,message:string){drawerState.current={dirty:false,busy:false};setDrawer(null);showNotice.current=true;setNotice(message);}
  useEffect(()=>{if(!notice||!showNotice.current)return;showNotice.current=false;noticeRef.current?.scrollIntoView({block:"center",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});},[notice]);
  function closeDrawer(){leavePersonnel(()=>{drawerState.current={dirty:false,busy:false};setDrawer(null);});}
  function drawerChat(agentId:string){const t=drawer?.teamId?groups.find(g=>g.id===drawer.teamId&&g.agents.some(a=>a.id===agentId)):undefined;return agentChatHref(agentId,t?.id);}
  useEffect(()=>{
    if(!drawer)return;
    const el=drawerRef.current;if(el&&!el.open)el.show();
    const measure=()=>{const r=peopleRef.current?.getBoundingClientRect();setDrawerLeft(window.innerWidth>=900&&r&&r.width>0?Math.round(r.right+16):0);};
    measure();window.addEventListener("resize",measure);return()=>window.removeEventListener("resize",measure);
  },[drawer,view]);
  function leavePersonnel(next:()=>void){const other=view!=="teams"?personnelState.current:{dirty:false,busy:false},own=drawer?drawerState.current:{dirty:false,busy:false};if(other.busy||own.busy)return;if(other.dirty||own.dirty)setPending({kind:"discard",next});else next();}
  function editTeam(teamId:string){
    if(!canManage||blocked||!data||pending||lock.current)return;
    const team=data.teams.find(t=>t.id===teamId);
    if(!team)return;
    if(view==="teams"&&draft?.id===teamId){
      editor.current?.scrollIntoView({block:"start",behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
      return;
    }
    leavePersonnel(()=>changeEditor(()=>{setDrawer(null);setView("teams");open(copy(team,data.people??[]));}));
  }
  function selectView(next:"teams"|"stakeholders"|"experts"|"skills"){if(view===next)return;leavePersonnel(()=>changeEditor(()=>{open(null);setDrawer(null);setView(next);}));}
  function hireMember(){if(!canManage||blocked||!data?.createEnabled||pending||lock.current)return;leavePersonnel(()=>changeEditor(()=>{open(null);drawerState.current={dirty:false,busy:false};setPersonnelRevision(n=>n+1);setDrawer({hire:true});}));}
  function goAdmin(event:React.MouseEvent<HTMLAnchorElement>,url:string){event.preventDefault();leavePersonnel(()=>changeEditor(()=>{open(null);router.push(url);}));}

  return <div className="mc stack tw-workspace">
    <PageHero eyebrow="AI-XFORCE · PEOPLE & INTELLIGENCE" title={admin?"Teams":"Deine Teams"} description="Entdecke deine KI-Mitarbeiter, ihre Teams und Missionen." motif="team" visual={<DashboardGalaxy agents={agents} teams={teams} status={status} onMemberSelect={openProfile} people={teamPeople} onPersonSelect={openPerson} onTeamEdit={canManage&&!blocked&&data&&!pending?editTeam:undefined}/>}>
      <div className="xf-hero-metrics"><div><strong>{status==="ready"?teams.length:"–"}</strong><small>Teams</small></div><div><strong>{status==="ready"?agents.length:"–"}</strong><small>KI-Mitarbeiter</small></div>{status==="ready"&&teamPeople.length>0&&<div><strong>{teamPeople.length}</strong><small>Menschen</small></div>}</div>
    </PageHero>
    <nav className="tw-tabs" aria-label="Teams Workspace">
      <button className="secondary" aria-pressed={view==="teams"} onClick={()=>selectView("teams")}>Teams</button>
      {canManage&&stakeholderCatalog&&<button className="secondary" aria-pressed={view==="stakeholders"} onClick={()=>selectView("stakeholders")}>Stakeholder</button>}
      {canManage&&expertCatalog&&<button className="secondary" aria-pressed={view==="experts"} onClick={()=>selectView("experts")}>Experten</button>}
      {canManage&&skillCatalog&&<button className="secondary" aria-pressed={view==="skills"} onClick={()=>selectView("skills")}>Skills</button>}
      {canManage&&<div className="tw-admin-links"><Link className="secondary" href="/dashboard/users" onClick={e=>goAdmin(e,"/dashboard/users")}>Benutzerfreigaben ↗</Link></div>}
    </nav>
    {canManage&&<>{/* Verwaltungsstatus und Wiederherstellung nur für Administratoren */}
    {error&&!draft&&<p className="error" role="alert">{error}</p>}
    {notice&&<p ref={noticeRef} className="success ts-toast" role="status">✓ {notice}</p>}
    
    <div className="ts-sync-row"><span className={"ts-sync"+(needsReload?" warning":"")} role="status"><i aria-hidden="true"/>{syncing?"Wird synchronisiert …":needsReload?"Synchronisation erforderlich":busy?"Änderung wird verarbeitet …":draft?"Auto-Sync während der Bearbeitung pausiert":lastSync!==null?"Synchronisiert · "+new Date(lastSync).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}):"Noch nicht synchronisiert"}</span>{needsReload&&!syncing&&<button type="button" className="secondary" disabled={busy} onClick={()=>changeEditor(()=>void refresh("recovery"))}>Synchronisation wiederholen</button>}</div>
    </>}
    {denied&&<p role="alert" className="error">Deine Verwaltungsberechtigung ist nicht mehr verfügbar. Bitte lade die Seite neu.</p>}
    {status!=="ready"?<p className="panel" role="status">{status==="loading"?"Teams werden geladen …":"Teamverzeichnis momentan nicht verfügbar."}</p>:view==="teams"?<div className="tw-teams-layout"><aside ref={peopleRef} className="tw-people" aria-label="Personalakten"><div className="tw-people-head"><h2>Personalakten</h2><small>{agents.length+teamPeople.length} Akten</small></div><input aria-label="Personalakten durchsuchen" placeholder="Suchen …" value={peopleQuery} onChange={e=>setPeopleQuery(e.target.value)}/>
      {filterTeam&&<div className="tw-people-filter"><span>Team: {filterTeam.name}</span><button type="button" aria-label="Teamfilter entfernen" onClick={()=>setPeopleTeam(null)}>×</button></div>}
      <div className="tw-people-list">{listed.map(m=>{const active=m.kind==="agent"?drawer?.agentId===m.id:drawer?.personId===m.id;return <button type="button" key={m.kind+":"+m.id} className={"tw-person"+(active?" active":"")} aria-current={active?"true":undefined} onClick={()=>m.kind==="agent"?openProfile(m.id):openPerson(m.id)}>{m.kind==="agent"?<span className="tw-avatar"><AgentAvatar agent={m.agent} color="var(--color-avatar-bg)"/><span className="tw-ai-badge">KI</span></span>:<UserAvatar userId={m.id} name={m.name} image={m.person.image} size={37}/>}<span><strong>{m.name}</strong>{m.sub&&<small>{m.sub}</small>}</span></button>;})}</div>
      {!listed.length&&<p className="tw-people-empty">{agents.length+teamPeople.length?"Keine Treffer.":"Keine Personalakten sichtbar."}</p>}
    </aside><section className="stack" aria-label="Teams">
      <div className="ts-toolbar"><div><h2>Deine Teams</h2><small className="muted">Mission und Mitglieder auf einen Blick</small></div>{canManage&&<div className="tw-team-actions"><button type="button" className="xf-primary" disabled={blocked||!data||teamsFull} title={teamsFull?"Limit erreicht: höchstens "+data?.teamLimit+" Teams. Anpassen unter Einstellungen → Limits.":undefined} onClick={()=>changeEditor(()=>open(fresh(data?.teams.every(t=>t.mission!==undefined)??false)))}>＋ Neues Team</button>{data?.createEnabled===true&&<button type="button" className="xf-primary" disabled={blocked||!!pending} onClick={hireMember}>＋ Neues Teammitglied</button>}</div>}</div>
      {canManage&&teamsFull&&<p className="mc-muted">Limit erreicht: höchstens {data?.teamLimit} Teams. Ein Administrator kann es unter Einstellungen → Limits anpassen.</p>}
      <div className="tw-grid">
      {groups.map(t=><article className={"mc-card tw-card"+(draft?.id===t.id?" selected":"")} key={t.id}><div className="tw-card-heading"><h2>{t.name}</h2><small>{teamMembers(t.agents,people,t.id).length} Mitglieder · {t.agents.length} KI{t.id===DEFAULT_TEAM_ID?" · Standard":""}</small></div>
        {t.mission?<details className="tw-mission-details"><summary><span className="tw-mission-preview">{t.mission}</span><span className="tw-mission-toggle"><span className="tw-more">Mission anzeigen ↓</span><span className="tw-less">Mission einklappen ↑</span></span></summary></details>:<p className="muted">Keine Mission definiert.</p>}
        {(()=>{const members=teamMembers(t.agents,people,t.id),more=members.length-TEAM_CARD_MEMBER_LIMIT;return members.length?<div className="tw-members">{members.slice(0,TEAM_CARD_MEMBER_LIMIT).map(m=>m.kind==="agent"?<button type="button" className="tw-member" key={"a:"+m.id} title={(m.agent.jobTitle?m.agent.jobTitle+" · ":"")+"KI-Mitarbeiter"} onClick={()=>openProfile(m.id,t.id)}><span className="tw-avatar"><AgentAvatar agent={m.agent} color="var(--color-avatar-bg)"/><span className="tw-ai-badge">KI</span></span><span>{m.name}</span></button>:<button type="button" className="tw-member" key={"p:"+m.id} title={portalRoleLabel(m.person.role)} onClick={()=>openPerson(m.id)}><UserAvatar userId={m.id} name={m.name} image={m.person.image} size={37}/><span>{m.name}</span></button>)}
          {more>0&&<button type="button" className="tw-member tw-more-members" title="Alle Mitglieder in der Personalakten-Liste zeigen" onClick={()=>showTeamPeople(t.id)}><span className="tw-more-count">+{more}</span><span>Alle zeigen</span></button>}</div>:<p className="mc-muted">Noch keine Mitglieder in diesem Team.</p>;})()}
        {canManage&&<div className="ts-card-foot"><button type="button" className="secondary" disabled={blocked} onClick={()=>editTeam(t.id)}>Bearbeiten ↗</button>{t.id!==DEFAULT_TEAM_ID&&<button type="button" className="ts-delete" disabled={blocked} onClick={()=>changeEditor(()=>setPending({kind:"mutation",action:"delete",team:copy(teams.find(team=>team.id===t.id)!,people)}))}>Löschen</button>}</div>}
      </article>)}
      {!groups.length&&<p className="mc-muted">Noch keine Teams verfügbar.</p>}</div>
    {canManage&&data&&draft&&<form className="ts-editor panel stack" ref={editor} onSubmit={save}>
      <div className="ts-toolbar"><div><div className="eyebrow">TEAM DESIGN</div><h2>{draft.id?"Team konfigurieren":"Neues Team"}</h2></div><small className="muted">{dirty?"Ungespeicherte Änderungen":"Entwurfsmodus"}</small></div>
      <label>Teamname<input required maxLength={80} disabled={blocked} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
      {draft.mission!==undefined?<label>Team-Mission (optional)<textarea rows={5} maxLength={TEAM_MISSION_MAX} disabled={blocked} value={draft.mission} onChange={e=>setDraft({...draft,mission:e.target.value})} placeholder="Welchen Wert schafft das Team? Was ist sein Auftrag und seine strategische Ausrichtung?"/><small className="ts-mission-note"><span>Orientiert Planner und Agenten im gewählten Teamkontext. Die Mission ändert keine Berechtigungen.</span><span>{draft.mission.length} / {TEAM_MISSION_MAX}</span></small></label>:<p className="muted">Team-Missionen werden von dieser AI-Workforce noch nicht unterstützt.</p>}
      <TeamMemberPicker agents={data.agents} people={data.people??[]} agentIds={draft.agentIds} personIds={draft.personIds} disabled={blocked} onChange={(agentIds,personIds)=>setDraft({...draft,agentIds,personIds})}/>
      {error&&<p className="error" role="alert">{error}</p>}
      <div className="ts-savebar"><small className="muted">{dirty?"Änderungen noch nicht gespeichert":"Konfiguration bereit"}</small><div className="ts-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>changeEditor(()=>open(null))}>Abbrechen</button><button type="submit" className="xf-primary" disabled={blocked||!draft.name.trim()||!!draft.id&&!dirty}>{busy?"Speichern …":"Team speichern"}</button></div></div>
    </form>}
    </section></div>:view==="stakeholders"&&canManage&&stakeholderCatalog?<StakeholderPanel key="stakeholders" initial={stakeholderCatalog} onEditState={reportPersonnelState}/>:view==="experts"&&canManage&&expertCatalog?<StakeholderPanel key="experts" kind="experts" initial={expertCatalog} onEditState={reportPersonnelState}/>:view==="skills"&&canManage&&skillCatalog?<StakeholderPanel key="skills" kind="skills" initial={skillCatalog} onEditState={reportPersonnelState}/>:null}
    {canManage&&pending&&<ConfirmDialog title={pending.kind==="discard"?"Änderungen verwerfen?":pending.action==="delete"?"Team löschen?":pending.action==="create"?"Team erstellen?":"Team aktualisieren?"} danger={pending.kind==="discard"||mutation?.action==="delete"} confirmLabel={pending.kind==="discard"?"Verwerfen":mutation?.action==="delete"?"Team löschen":"Änderungen speichern"} onCancel={()=>setPending(null)} onConfirm={()=>{setPending(null);if(pending.kind==="discard")pending.next();else void submit(pending.action,pending.team);}}>
      {pending.kind==="discard"?<p>Deine ungespeicherten Änderungen gehen verloren.</p>:mutation?.action==="delete"?<p>Benutzer verlieren die über das Team <strong>{mutation.team.name}</strong> gewährten Zugriffe. Diese Aktion kann nicht rückgängig gemacht werden.</p>:mutation&&delta?<><p>Du speicherst die Konfiguration von <strong>{mutation.team.name}</strong>.</p><div className="ts-summary"><div><strong>Teammitglieder</strong><span>{mutation.team.agentIds.length+mutation.team.personIds.length} ausgewählt</span></div>{delta.added.length>0&&<div><strong>Hinzugefügt</strong><span>{names(delta.added)}</span></div>}{delta.removed.length>0&&<div><strong>Entfernt</strong><span>{names(delta.removed)}</span></div>}{delta.nameChanged&&<div><strong>Teamname</strong><span>Geändert</span></div>}{mutation.team.mission!==undefined&&<div><strong>Team-Mission</strong><span>{delta.missionChanged?"Geändert":mutation.team.mission.trim()?"Unverändert":"Nicht definiert"}</span></div>}</div><p>Änderungen wirken sich auf alle Benutzer mit dieser Teamfreigabe aus. Die Mission gilt für neue Aufgaben.</p></>:null}
    </ConfirmDialog>}
    {drawer&&<dialog ref={drawerRef} className="tw-drawer" aria-labelledby="tw-drawer-title" style={{"--drawer-left":drawerLeft+"px"} as CSSProperties} onKeyDown={e=>{if(e.key==="Escape"){e.preventDefault();closeDrawer();}}}>
      {drawer.personId?<PersonFile key={drawer.personId} personId={drawer.personId} admin={canManage} agents={agents} titleId="tw-drawer-title" onClose={closeDrawer} onOpenAgent={id=>openProfile(id)}/>:<PersonnelPreview key={personnelRevision} admin={canManage} initialAgent={drawer.agentId} initialCreate={!!drawer.hire} onEditState={reportDrawerState} onSaved={()=>{if(canManage)void refresh("auto");}} embedded={{onClose:closeDrawer,onDismissed:memberDismissed,titleId:"tw-drawer-title",chatHref:drawerChat}}/>}
    </dialog>}
  </div>;
}
