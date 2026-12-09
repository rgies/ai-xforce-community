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
import "./teams-workspace.css";

type Directory={scope:string;agents:DashboardAgent[];teams:PortalTeam[];createEnabled?:boolean};
type Draft={id:string;version:number;name:string;agentIds:string[];mission?:string};
type Mutation="create"|"update"|"delete";
type Pending={kind:"mutation";action:Mutation;team:Draft}|{kind:"discard";next:()=>void};
const fresh=(supported:boolean):Draft=>({id:"",version:0,name:"",agentIds:[],...(supported?{mission:""}:{})});
const copy=(team:PortalTeam):Draft=>({...team,agentIds:[...team.agentIds]});
const colors=["#dceafb","#e0f0e6","#faeed2","#ede4f8","#fae3e4"];
export function TeamsWorkspace({admin,agents:initialAgents,teams:initialTeams,status:initialStatus,initialView="teams",initialAgent}:{admin:boolean;agents:DashboardAgent[];teams:PortalTeam[];status:string;initialView?:"teams"|"people";initialAgent?:string}){
  const [view,setView]=useState<"teams"|"stakeholders"|"experts"|"skills">("teams");
  // Personalakte im Seitenfenster der Teams-Ansicht; Auswahl über die Personalakten-Spalte oder Teamkarten.
  const [drawer,setDrawer]=useState<{agentId?:string;teamId?:string;hire?:boolean}|null>(initialView==="people"?{agentId:initialAgent}:null);
  const drawerState=useRef({dirty:false,busy:false});
  const reportDrawerState=useCallback((dirty:boolean,busy:boolean)=>{drawerState.current={dirty,busy};},[]);
  const [peopleQuery,setPeopleQuery]=useState("");
  const peopleRef=useRef<HTMLElement>(null),drawerRef=useRef<HTMLDialogElement>(null);
  const [drawerLeft,setDrawerLeft]=useState(0);
  const [stakeholderCatalog,setStakeholderCatalog]=useState<StakeholderCatalog|null>(null);
  const [expertCatalog,setExpertCatalog]=useState<StakeholderCatalog|null>(null);
  const [skillCatalog,setSkillCatalog]=useState<StakeholderCatalog|null>(null);
  useEffect(()=>{if(!admin)return;const controller=new AbortController();let disposed=false;async function check(kind:"stakeholders"|"experts"|"skills",setCatalog:(c:StakeholderCatalog)=>void){try{const r=await fetch("/api/workforce/"+kind,{cache:"no-store",signal:controller.signal});if(r.ok){const catalog=parseStakeholderCatalog(await r.json(),kind==="skills"?100000:40000);if(!disposed)setCatalog(catalog);}}catch{/* optional capability is not advertised */}}void check("stakeholders",setStakeholderCatalog);void check("experts",setExpertCatalog);void check("skills",setSkillCatalog);return()=>{disposed=true;controller.abort();};},[admin]);
  const [personnelRevision,setPersonnelRevision]=useState(0);
  const personnelState=useRef({dirty:false,busy:false});
  const reportPersonnelState=useCallback((dirty:boolean,busy:boolean)=>{personnelState.current={dirty,busy};},[]);
  const [denied,setDenied]=useState(false);
  const [data,setData]=useState<Directory|null>(null),[draft,setDraft]=useState<Draft|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState(""),[pending,setPending]=useState<Pending|null>(null),[needsReload,setNeedsReload]=useState(false),[search,setSearch]=useState("");
  const lock=useRef(false),editor=useRef<HTMLFormElement>(null),lastAttempt=useRef(0);
  const [lastSync,setLastSync]=useState<number|null>(null),[syncing,setSyncing]=useState(false);
  const original=draft?.id?data?.teams.find(t=>t.id===draft.id):undefined;
  const dirty=!!draft&&teamDirty(original,draft);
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
    finally{lock.current=false;setBusy(false);setSyncing(false);}
  }
  async function submit(action:Mutation,team:Draft){
    if(!admin||denied||!data||lock.current||needsReload)return;
    lock.current=true;setBusy(true);setError("");setNotice("");setPending(null);
    try{
      const response=await fetch("/api/workforce/teams",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({scope:data.scope,action,...team})});
      const result=await response.json();
      if(!response.ok){if(response.status===401||response.status===403){setData(null);setDraft(null);setDrawer(null);setDenied(true);}throw Error(result.error||"Änderung fehlgeschlagen.");}
      if(action==="delete"){if(draft?.id===team.id)setDraft(null);}else setDraft(null);
      setNotice(action==="delete"?"Team gelöscht.":"Team erfolgreich gespeichert.");
      try{await load();}catch{setNeedsReload(true);setError("Änderung bestätigt, aber die Übersicht konnte nicht aktualisiert werden. Bitte Synchronisation wiederholen.");}
    }catch(e){setNeedsReload(true);setError((e instanceof Error?e.message:"Anfrage nicht bestätigt.")+" Bitte vor einem erneuten Schreibversuch synchronisieren.");}
    finally{lock.current=false;setBusy(false);}
  }
  function save(event:FormEvent<HTMLFormElement>){event.preventDefault();if(draft&&!lock.current&&!busy&&!needsReload&&draft.name.trim()&&(!draft.id||dirty))setPending({kind:"mutation",action:draft.id?"update":"create",team:{...draft,agentIds:[...draft.agentIds]}});}
  const names=(ids:readonly string[])=>ids.map(id=>data?.agents.find(a=>a.id===id)?.name??id).join(", ");
  const mutation=pending?.kind==="mutation"?pending:null;
  const delta=mutation?teamChanges(data?.teams.find(t=>t.id===mutation.team.id),mutation.team):null;
  const blocked=busy||needsReload||denied;
  const agents=admin?(data?.agents??[]):initialAgents;
  const teams=admin?(data?.teams??[]):initialTeams;
  const status=admin?(data?"ready":error?"unavailable":"loading"):initialStatus;
  const canManage=admin&&!denied;
  const router=useRouter();

  const groups=galaxyTeams(agents,teams);
  function openProfile(agentId:string,teamId?:string){if(drawer?.agentId===agentId&&!drawer.hire){setDrawer({agentId,teamId});return;}leavePersonnel(()=>{drawerState.current={dirty:false,busy:false};setPersonnelRevision(n=>n+1);setDrawer({agentId,teamId});});}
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
    leavePersonnel(()=>changeEditor(()=>{setDrawer(null);setView("teams");open(copy(team));}));
  }
  function selectView(next:"teams"|"stakeholders"|"experts"|"skills"){if(view===next)return;leavePersonnel(()=>changeEditor(()=>{open(null);setDrawer(null);setView(next);}));}
  function hireMember(){if(!canManage||blocked||!data?.createEnabled||pending||lock.current)return;leavePersonnel(()=>changeEditor(()=>{open(null);drawerState.current={dirty:false,busy:false};setPersonnelRevision(n=>n+1);setDrawer({hire:true});}));}
  function goAdmin(event:React.MouseEvent<HTMLAnchorElement>,url:string){event.preventDefault();leavePersonnel(()=>changeEditor(()=>{open(null);router.push(url);}));}

  return <div className="mc stack tw-workspace">
    <PageHero eyebrow="AI-XFORCE · PEOPLE & INTELLIGENCE" title={admin?"Teams":"Deine Teams"} description="Entdecke deine KI-Mitarbeiter, ihre Teams und Missionen." motif="team" visual={<DashboardGalaxy agents={agents} teams={teams} status={status} onMemberSelect={openProfile} onTeamEdit={canManage&&!blocked&&data&&!pending?editTeam:undefined}/>}>
      <div className="xf-hero-metrics"><div><strong>{status==="ready"?teams.length:"–"}</strong><small>Teams</small></div><div><strong>{status==="ready"?agents.length:"–"}</strong><small>KI-Mitarbeiter</small></div></div>
    </PageHero>
    <nav className="tw-tabs" aria-label="Teams Workspace">
      <button className="secondary" aria-pressed={view==="teams"} onClick={()=>selectView("teams")}>Teams</button>
      {canManage&&stakeholderCatalog&&<button className="secondary" aria-pressed={view==="stakeholders"} onClick={()=>selectView("stakeholders")}>Stakeholder</button>}
      {canManage&&expertCatalog&&<button className="secondary" aria-pressed={view==="experts"} onClick={()=>selectView("experts")}>Experten</button>}
      {canManage&&skillCatalog&&<button className="secondary" aria-pressed={view==="skills"} onClick={()=>selectView("skills")}>Skills</button>}
      {canManage&&<div className="tw-admin-links"><Link className="secondary" href="/dashboard/users" onClick={e=>goAdmin(e,"/dashboard/users")}>Benutzerfreigaben ↗</Link></div>}
    </nav>
    {canManage&&<>{/* Verwaltungsstatus und Wiederherstellung nur für Administratoren */}
    {error&&<p className="error" role="alert">{error}</p>}
    {notice&&<p className="success ts-toast" role="status">✓ {notice}</p>}
    
    <div className="ts-sync-row"><span className={"ts-sync"+(needsReload?" warning":"")} role="status"><i aria-hidden="true"/>{syncing?"Wird synchronisiert …":needsReload?"Synchronisation erforderlich":busy?"Änderung wird verarbeitet …":draft?"Auto-Sync während der Bearbeitung pausiert":lastSync!==null?"Synchronisiert · "+new Date(lastSync).toLocaleTimeString("de-DE",{hour:"2-digit",minute:"2-digit"}):"Noch nicht synchronisiert"}</span>{needsReload&&!syncing&&<button type="button" className="secondary" disabled={busy} onClick={()=>changeEditor(()=>void refresh("recovery"))}>Synchronisation wiederholen</button>}</div>
    </>}
    {denied&&<p role="alert" className="error">Deine Verwaltungsberechtigung ist nicht mehr verfügbar. Bitte lade die Seite neu.</p>}
    {status!=="ready"?<p className="panel" role="status">{status==="loading"?"Teams werden geladen …":"Teamverzeichnis momentan nicht verfügbar."}</p>:view==="teams"?<div className="tw-teams-layout"><aside ref={peopleRef} className="tw-people" aria-label="Personalakten"><div className="tw-people-head"><h2>Personalakten</h2><small>{agents.length} Akten</small></div><input aria-label="Personalakten durchsuchen" placeholder="Suchen …" value={peopleQuery} onChange={e=>setPeopleQuery(e.target.value)}/>
      <div className="tw-people-list">{agents.filter(a=>[a.name,a.jobTitle].filter(Boolean).join(" ").toLowerCase().includes(peopleQuery.trim().toLowerCase())).map(a=><button type="button" key={a.id} className={"tw-person"+(drawer?.agentId===a.id?" active":"")} aria-current={drawer?.agentId===a.id?"true":undefined} onClick={()=>openProfile(a.id)}><AgentAvatar agent={a} color="#dceafb"/><span><strong>{a.name}</strong>{a.jobTitle&&<small>{a.jobTitle}</small>}</span></button>)}</div>
      {!agents.length&&<p className="tw-people-empty">Keine KI-Mitarbeiter sichtbar.</p>}
    </aside><section className="stack" aria-label="Teams">
      <div className="ts-toolbar"><div><h2>Deine Teams</h2><small className="muted">Mission und Mitglieder auf einen Blick</small></div>{canManage&&<div className="tw-team-actions">{data?.createEnabled===true&&<button type="button" className="xf-primary" disabled={blocked||!!pending} onClick={hireMember}>＋ Neues Teammitglied</button>}<button type="button" className="xf-primary" disabled={blocked||!data} onClick={()=>changeEditor(()=>open(fresh(data?.teams.every(t=>t.mission!==undefined)??false)))}>＋ Neues Team</button></div>}</div>
      <div className="tw-grid">
      {groups.map(t=><article className={"mc-card tw-card"+(draft?.id===t.id?" selected":"")} key={t.id}><div className="tw-card-heading"><h2>{t.name}</h2><small>{t.agents.length} KI-Mitarbeiter{t.id===DEFAULT_TEAM_ID?" · Standard":""}</small></div>
        {t.mission?<details className="tw-mission-details"><summary><span className="tw-mission-preview">{t.mission}</span><span className="tw-mission-toggle"><span className="tw-more">Mission anzeigen ↓</span><span className="tw-less">Mission einklappen ↑</span></span></summary></details>:<p className="muted">Keine Mission definiert.</p>}
        <div className="tw-members">{t.agents.map(a=><button type="button" className="tw-member" key={a.id} title={a.jobTitle} onClick={()=>openProfile(a.id,t.id)}><AgentAvatar agent={a} color="#dceafb"/><span>{a.name}</span></button>)}</div>
        {!t.agents.length&&<p className="mc-muted">Keine KI-Mitarbeiter in diesem Team.</p>}
        {canManage&&<div className="ts-card-foot"><button type="button" className="secondary" disabled={blocked} onClick={()=>editTeam(t.id)}>Bearbeiten ↗</button>{t.id!==DEFAULT_TEAM_ID&&<button type="button" className="ts-delete" disabled={blocked} onClick={()=>changeEditor(()=>setPending({kind:"mutation",action:"delete",team:copy(teams.find(team=>team.id===t.id)!)}))}>Löschen</button>}</div>}
      </article>)}
      {!groups.length&&<p className="mc-muted">Noch keine Teams verfügbar.</p>}</div>
    {canManage&&data&&draft&&<form className="ts-editor panel stack" ref={editor} onSubmit={save}>
      <div className="ts-toolbar"><div><div className="eyebrow">TEAM DESIGN</div><h2>{draft.id?"Team konfigurieren":"Neues Team"}</h2></div><small className="muted">{dirty?"Ungespeicherte Änderungen":"Entwurfsmodus"}</small></div>
      <label>Teamname<input required maxLength={80} disabled={blocked} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
      {draft.mission!==undefined?<label>Team-Mission (optional)<textarea rows={5} maxLength={TEAM_MISSION_MAX} disabled={blocked} value={draft.mission} onChange={e=>setDraft({...draft,mission:e.target.value})} placeholder="Welchen Wert schafft das Team? Was ist sein Auftrag und seine strategische Ausrichtung?"/><small className="ts-mission-note"><span>Orientiert Planner und Agenten im gewählten Teamkontext. Die Mission ändert keine Berechtigungen.</span><span>{draft.mission.length} / {TEAM_MISSION_MAX}</span></small></label>:<p className="muted">Team-Missionen werden von dieser AI-Workforce noch nicht unterstützt.</p>}
      <div className="ts-toolbar"><h3>Teammitglieder</h3><small className="muted">{draft.agentIds.length} ausgewählt</small></div>
      {data.agents.length>8&&<input aria-label="Agenten suchen" placeholder="Agenten suchen …" value={search} onChange={e=>setSearch(e.target.value)}/>}
      <div className="ts-member-grid">{data.agents.filter(a=>[a.name,a.jobTitle].filter(Boolean).join(" ").toLowerCase().includes(search.toLowerCase())).map((a,i)=><label className={"ts-member"+(draft.agentIds.includes(a.id)?" selected":"")} key={a.id}>
        <AgentAvatar agent={a} color={colors[i%colors.length]}/><span className="ts-member-text"><strong>{a.name}</strong>{a.jobTitle&&<small>{a.jobTitle}</small>}</span><input type="checkbox" disabled={blocked} checked={draft.agentIds.includes(a.id)} onChange={e=>setDraft({...draft,agentIds:e.target.checked?[...draft.agentIds,a.id]:draft.agentIds.filter(id=>id!==a.id)})}/>
      </label>)}</div>
      <div className="ts-savebar"><small className="muted">{dirty?"Änderungen noch nicht gespeichert":"Konfiguration bereit"}</small><div className="ts-actions"><button type="button" className="secondary" disabled={busy} onClick={()=>changeEditor(()=>open(null))}>Abbrechen</button><button type="submit" className="xf-primary" disabled={blocked||!draft.name.trim()||!!draft.id&&!dirty}>{busy?"Speichern …":"Team speichern"}</button></div></div>
    </form>}
    </section></div>:view==="stakeholders"&&canManage&&stakeholderCatalog?<StakeholderPanel key="stakeholders" initial={stakeholderCatalog} onEditState={reportPersonnelState}/>:view==="experts"&&canManage&&expertCatalog?<StakeholderPanel key="experts" kind="experts" initial={expertCatalog} onEditState={reportPersonnelState}/>:view==="skills"&&canManage&&skillCatalog?<StakeholderPanel key="skills" kind="skills" initial={skillCatalog} onEditState={reportPersonnelState}/>:null}
    {canManage&&pending&&<ConfirmDialog title={pending.kind==="discard"?"Änderungen verwerfen?":pending.action==="delete"?"Team löschen?":pending.action==="create"?"Team erstellen?":"Team aktualisieren?"} danger={pending.kind==="discard"||mutation?.action==="delete"} confirmLabel={pending.kind==="discard"?"Verwerfen":mutation?.action==="delete"?"Team löschen":"Änderungen speichern"} onCancel={()=>setPending(null)} onConfirm={()=>{setPending(null);if(pending.kind==="discard")pending.next();else void submit(pending.action,pending.team);}}>
      {pending.kind==="discard"?<p>Deine ungespeicherten Änderungen gehen verloren.</p>:mutation?.action==="delete"?<p>Benutzer verlieren die über das Team <strong>{mutation.team.name}</strong> gewährten Zugriffe. Diese Aktion kann nicht rückgängig gemacht werden.</p>:mutation&&delta?<><p>Du speicherst die Konfiguration von <strong>{mutation.team.name}</strong>.</p><div className="ts-summary"><div><strong>Teammitglieder</strong><span>{mutation.team.agentIds.length} ausgewählt</span></div>{delta.added.length>0&&<div><strong>Hinzugefügt</strong><span>{names(delta.added)}</span></div>}{delta.removed.length>0&&<div><strong>Entfernt</strong><span>{names(delta.removed)}</span></div>}{delta.nameChanged&&<div><strong>Teamname</strong><span>Geändert</span></div>}{mutation.team.mission!==undefined&&<div><strong>Team-Mission</strong><span>{delta.missionChanged?"Geändert":mutation.team.mission.trim()?"Unverändert":"Nicht definiert"}</span></div>}</div><p>Änderungen wirken sich auf alle Benutzer mit dieser Teamfreigabe aus. Die Mission gilt für neue Aufträge.</p></>:null}
    </ConfirmDialog>}
    {drawer&&<dialog ref={drawerRef} className="tw-drawer" aria-labelledby="tw-drawer-title" style={{"--drawer-left":drawerLeft+"px"} as CSSProperties} onKeyDown={e=>{if(e.key==="Escape"){e.preventDefault();closeDrawer();}}}>
      <PersonnelPreview key={personnelRevision} admin={canManage} initialAgent={drawer.agentId} initialCreate={!!drawer.hire} onEditState={reportDrawerState} onSaved={()=>{if(canManage)void refresh("auto");}} embedded={{onClose:closeDrawer,titleId:"tw-drawer-title",chatHref:drawerChat}}/>
    </dialog>}
  </div>;
}
