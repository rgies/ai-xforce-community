"use client";
import {useCallback,useEffect,useId,useMemo,useRef,useState,type ReactNode} from "react";
import {PageHero} from "./page-hero";
import {TaskHeroMotion} from "./task-hero-motion";
import {AGENT_TASK_TOO_LONG,agentTaskTooLong,draftOf,assignmentAvailable,canArchiveTask,canCloseTask,canEditTask,enteredOwnerWait,isActiveTask,taskStatusLabel,visibleTasks,type Task,type TaskDraft,type TaskAgent,type TaskTeam,type TaskWorkflow,type TaskPerson,type TaskReview,type TaskWorkOp,type TaskCalendar as CalendarData} from "@/lib/task-contract";
import {matchesTaskScope,type TaskScope} from "@/lib/task-access-policy";
import {taskSprintId,taskSprintLabel,type TaskSprint} from "@/lib/sprint-policy";
import {BOARD_COLUMNS,boardTasks,isRestingSeries,movedTask,onBoard,taskMoves,type TaskMove} from "@/lib/task-board";
import {ORDER_MAX,orderBoard,placed,readTaskOrder,type OrderChange,type SortColumn,type TaskOrder} from "@/lib/task-order";
import {dayOf,type CalendarMode} from "@/lib/task-calendar";
import {applyChange,clashes,withDay,type TaskChange} from "@/lib/task-edit";
import "./task-workspace.css";
import {TaskBoard} from "./task-board";
import {useConfirmAction} from "./confirm-dialog";
import {TaskCalendar} from "./task-calendar";
import {MoveMenu,Person,slotLabel,useTaskWork,type WorkRequest} from "./task-human";
import {TaskLinkButton} from "./task-link";
import {TaskWindow,type SaveResult} from "./task-window";
import {FocusCard} from "./task-focus-card";
import type {Handover,HandoverContext} from "./task-handover";
import {handoverCard,handoverDraft,handoverPreview,HANDOVER_MS,startsNow,type HandoverTarget} from "@/lib/task-handover";
import {INBOX_EVENT} from "@/lib/approval-policy";
type Directory={agents:TaskAgent[];teams:TaskTeam[]};
type ApiResult={version:1;tasks?:Task[];nextCursor?:number|null;task?:Task;sprint?:TaskSprint|null;automationAvailable?:boolean;manualRepeatAvailable?:boolean;extendedScheduleAvailable?:boolean;permanentDeleteAvailable?:boolean;reviewRatingAvailable?:boolean;runRatingAvailable?:boolean;taskAccessVersion?:1;workflowTasksAvailable?:boolean;workflows?:TaskWorkflow[];deletedId?:number;releasedId?:number;workspaceAvailable?:boolean;workspaceExtras?:boolean;checklistAvailable?:boolean;agentFilesAvailable?:boolean;planCheckAvailable?:boolean;systemReviewAvailable?:boolean;calendar?:CalendarData;people?:TaskPerson[]};
/** `day`: aus dem Kalender angelegt; der Tag wird Start (KI) oder Fälligkeit (Mensch). */
type Creating={day?:string;draft:TaskDraft};
const emptyDraft=():TaskDraft=>({title:"",description:"",expectedOutcome:"",tags:[],assigneeType:"agent",assigneeId:"",teamContextId:"",priority:"normal",dueAt:null,triggerType:"manual",schedule:null,completionMode:"review",reviewerId:"",autonomy:null});
const teamRunAvailable=(t:Task)=>t.assigneeType==="team"&&!!t.runId&&["running","approval","uncertain","review","waiting","agentReview","reviewing"].includes(t.status);
const dateLabel=(v:string|null)=>v?new Date(v).toLocaleDateString("de-DE",{day:"2-digit",month:"short",year:"numeric"}):"Ohne Termin";
type StatusView="active"|"backlog"|"archive";
/** Zuletzt gewählte Ansicht je Browser; fehlt oder klemmt der Speicher, gilt der Standard. */
const VIEW_KEY="xforce:tasks:view";
const storedView=():{view?:string;scope?:string;series?:boolean;calendar?:string}=>{try{const v=JSON.parse(window.localStorage.getItem(VIEW_KEY)??"{}");return v&&typeof v==="object"?v:{};}catch{return {};}};
const WORK_NOTICE:Partial<Record<TaskWorkOp,string>>={start:"Aufgabe begonnen.",return:"Zurück im To-do.",block:"Aufgabe blockiert.",resolve:"Blockade gelöst.",shelve:"Ins Backlog gelegt.",promote:"Ins To-do übernommen.",reopen:"Aufgabe wieder offen.",comment:"Kommentar gespeichert.",finish:"Aufgabe erledigt.",submit:"Zur Abnahme eingereicht.",accept:"Abgenommen.",reject:"Mit Rückmeldung zurückgegeben."};
/** Kommentar und Haken gehören zur Arbeit im Fenster. Nach dem Lösen einer KI-Blockade folgt dort der Start. */
const leaves=(t:Task,op:TaskWorkOp)=>!["comment","check","seen"].includes(op)&&!(op==="resolve"&&t.assigneeType!=="human");
const VIEWS=[["cards","Karten"],["board","Board"],["calendar","Kalender"]] as const;
type View=typeof VIEWS[number][0];
const KINDS=[["human","Mensch"],["agent","KI-Mitarbeiter"],["team","KI-Team"],["workflow","Workflow"]] as const;
type DueFilter=""|"overdue"|"week"|"none";
const DUE_FILTERS=[["","Alle"],["overdue","Überfällig"],["week","Bis in 7 Tagen"],["none","Ohne Datum"]] as const;
/** Datum, das ein Mensch im Blick hat: Fälligkeit, bei Aufgaben für Menschen sonst der Termin. */
const matchesDue=(t:Task,f:DueFilter)=>{if(!f)return true;const at=t.dueAt??(t.assigneeType==="human"?t.nextRunAt:null);if(f==="none")return !at;if(!at)return false;const today=new Date().setHours(0,0,0,0);return f==="overdue"?isActiveTask(t)&&Date.parse(at)<today:Date.parse(at)<today+8*864e5;};
const initials=(s:string)=>s.trim().split(/\s+/).slice(0,2).map(x=>x[0]?.toUpperCase()).join("")||"–";
class RequestError extends Error{constructor(message:string,public readonly status:number){super(message);}}
async function request(payload:Record<string,unknown>):Promise<ApiResult>{
 let r:Response;try{r=await fetch("/api/workforce/tasks",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),cache:"no-store"});}catch{throw Error("Keine Verbindung zum Portal. Bitte prüfe deine Internetverbindung.");}
 let d;try{d=await r.json();}catch{throw Error("Aufgaben-Schnittstelle nicht erreichbar.");}
 if(!r.ok||d?.version!==1)throw new RequestError(typeof d?.error==="string"?d.error:"Aufgaben-Anfrage nicht bestätigt.",r.status);
 return d;
}
function CardActionMenu({task,startable,busy,onDetails,onComplete,onArchive,onMove}:{task:Task;startable:boolean;busy:boolean;onMove:(op:TaskMove["op"])=>void;onDetails:()=>void;onComplete:()=>void;onArchive:()=>void}){
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){setOpen(false);trigger.current?.focus();}};document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape);};},[open]);
 useEffect(()=>{if(busy)setOpen(false);},[busy]);
 const invoke=(action:()=>void)=>{setOpen(false);action();};
 const canClose=task.canManage&&canCloseTask(task),moves=taskMoves(task).filter(m=>m.op!=="open"&&(m.op!=="run"||startable));
 return <div ref={root} className="task-card-menu" onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setOpen(false);}}><button type="button" ref={trigger} className="secondary task-menu-trigger" aria-label={"Weitere Aktionen: "+task.title} aria-expanded={open} disabled={busy} onClick={()=>setOpen(v=>!v)}>⋯</button>{open&&<><span className="task-menu-scrim" aria-hidden="true" onClick={()=>setOpen(false)}/><div className="task-menu-panel" role="group" aria-label="Weitere Aktionen zur Aufgabe"><strong className="task-menu-title">{task.title}</strong>{moves.map(m=><button type="button" key={m.op} onClick={()=>invoke(()=>onMove(m.op))}>{m.label}</button>)}{moves.length>0&&<hr/>}<button type="button" onClick={()=>invoke(onDetails)}>Öffnen</button><TaskLinkButton id={task.id} onDone={()=>setOpen(false)}/>{(canClose||task.canManage&&canArchiveTask(task))&&<><hr/>{canClose&&(task.triggerType!=="manualRepeat"||task.status==="review")&&<button type="button" onClick={()=>invoke(onComplete)}>{task.triggerType==="manualRepeat"?"Abnehmen & aktiv halten":task.triggerType==="recurring"?(task.status==="review"?"Abnehmen & weiterplanen":"Serie beenden"):"Erledigen"}</button>}<button type="button" className="task-menu-danger" onClick={()=>invoke(onArchive)}>Archivieren</button></>}</div></>}</div>;
}
/** Status, Tags und Sortierung in einem Menü; was die Liste einschränkt, steht im Knopf selbst (Entscheidung 2026-12-23). */
function TaskFilterMenu({kinds,onKind,kindOptions,due,onDue,status,board,series,onSeries,active,activeCount,backlogCount,archiveCount,onStatus,tags,selectedTags,onTag,onClearTags,sort,onSort,onReset}:{kinds:string[];onKind:(kind:string)=>void;kindOptions:readonly (readonly [string,string])[];due:DueFilter;onDue:(due:DueFilter)=>void;status:StatusView;board:boolean;series:boolean;onSeries:(on:boolean)=>void;active:boolean;activeCount:number|"";backlogCount:number|null;archiveCount:number|"";onStatus:(status:StatusView)=>void;tags:{name:string;count:number}[];selectedTags:string[];onTag:(tag:string)=>void;onClearTags:()=>void;sort:string;onSort:(sort:string)=>void;onReset:()=>void}){
 const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null),panelId=useId();
 useEffect(()=>{if(!open)return;const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"){setOpen(false);trigger.current?.focus();}};document.addEventListener("pointerdown",outside);document.addEventListener("keydown",escape);return()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("keydown",escape);};},[open]);
 const applied=[...(active?[]:["Archiv"]),...(status==="backlog"?["Backlog"]:[]),...KINDS.filter(([id])=>kinds.includes(id)).map(([,label])=>label),...(due?[DUE_FILTERS.find(([id])=>id===due)![1]]:[]),...selectedTags],label=applied.length?"Filter: "+applied.join(", "):"Filter";
 return <div ref={root} className="task-filter" onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget as Node))setOpen(false);}}>
  <button type="button" ref={trigger} className="task-filter-trigger" data-applied={applied.length>0} aria-expanded={open} aria-controls={open?panelId:undefined} title={applied.length?label:undefined} onClick={()=>setOpen(v=>!v)}><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M4 7h16M7 12h10M10 17h4"/></svg><span>{label}</span></button>
  {open&&<div id={panelId} className="task-filter-panel" role="group" aria-label="Aufgaben filtern und sortieren">
   <div className="task-filter-group"><span>Status</span><div className="task-segments" role="group" aria-label="Status"><button type="button" aria-pressed={status==="active"} onClick={()=>onStatus("active")}>Aktiv <small>{activeCount}</small></button>{backlogCount!==null&&<button type="button" aria-pressed={status==="backlog"} onClick={()=>onStatus("backlog")}>Backlog <small>{backlogCount}</small></button>}<button type="button" aria-pressed={!active} onClick={()=>onStatus("archive")}>Archiv <small>{archiveCount}</small></button></div></div>
   {board&&<label className="task-inline-check"><input type="checkbox" checked={series} onChange={e=>onSeries(e.target.checked)}/>Ruhende Serien und Daueraufträge zeigen</label>}
   {kindOptions.length>1&&<div className="task-filter-group"><span>Wer übernimmt</span><div className="task-tags" role="group" aria-label="Wer übernimmt">{kindOptions.map(([id,label])=><button type="button" key={id} aria-pressed={kinds.includes(id)} onClick={()=>onKind(id)}>{label}</button>)}</div></div>}
   {active&&kindOptions.length>0&&<label className="task-filter-group"><span>Fälligkeit</span><select value={due} onChange={e=>onDue(e.target.value as DueFilter)}>{DUE_FILTERS.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>}
   {tags.length>0&&<div className="task-filter-group"><span>Tags</span><div className="task-tags" role="group" aria-label="Tags"><button type="button" aria-pressed={!selectedTags.length} onClick={onClearTags}>Alle</button>{tags.map(t=><button type="button" key={t.name} aria-pressed={selectedTags.includes(t.name)} onClick={()=>onTag(t.name)}>{t.name} · {t.count}</button>)}</div></div>}
   {active&&!board&&<label className="task-filter-group"><span>Sortierung</span><select value={sort} onChange={e=>onSort(e.target.value)}><option value="priority">Priorität & Termin</option><option value="date">Fälligkeit</option><option value="recent">Zuletzt geändert</option><option value="name">Name A–Z</option></select></label>}
   <button type="button" className="task-filter-reset" disabled={!applied.length&&sort==="priority"} onClick={onReset}>Zurücksetzen</button>
  </div>}
 </div>;
}
function Status({task,sprint}:{task:Task;sprint?:TaskSprint|null}){const s=task.status==="running"?sprint:null;return <span className="task-status" data-status={s&&(s.pending||s.status==="stopped")?"approval":task.status}>{s?taskSprintLabel(s):taskStatusLabel[task.status]}</span>;}
function Avatar({agent,name,team=false,workflow=false}:{agent?:TaskAgent;name:string;team?:boolean;workflow?:boolean}){const [broken,setBroken]=useState(false);useEffect(()=>setBroken(false),[agent?.image]);return <span className="task-avatar" aria-hidden="true">{agent?.image&&!broken?<img src={agent.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={()=>setBroken(true)}/>:workflow?"⚙":team?"✦":initials(name)}</span>;}
/** Neue Aufgabe von einer anderen Seite aus: Es erscheint nur das Fenster mit dieser Vorlage. Gestartet wird erst, wenn `onCreated` sie übernommen hat. */
export type TaskFromPage={draft:Partial<TaskDraft>;onCreated:(task:Task,start:boolean)=>void;onClose:()=>void};
/** `peopleOnly`: Berechtigung „Personenaufgaben“. KI-Mitarbeiter und Teams stehen nicht zur Wahl; den Rahmen setzt der Server. */
export function TaskWorkspace({initialExperimentDraft,sprintTeaser,initialTaskId,fromPage,peopleOnly=false}:{peopleOnly?:boolean;fromPage?:TaskFromPage;initialExperimentDraft?:import("@/lib/learning-experiments").ExperimentTaskDraft;sprintTeaser?:ReactNode;initialTaskId?:number}={}){
 const [tasks,setTasks]=useState<Task[]>([]),[directory,setDirectory]=useState<Directory|null>(null),[cursor,setCursor]=useState<number|null>(null);
 const [automationAvailable,setAutomationAvailable]=useState(false),[extendedScheduleAvailable,setExtendedScheduleAvailable]=useState(false),[manualRepeatAvailable,setManualRepeatAvailable]=useState(false);
 const [loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const [workspace,setWorkspace]=useState(false),[status,setStatus]=useState<StatusView>("active"),[extras,setExtras]=useState(false),[checklists,setChecklists]=useState(false),[aiDraft,setAiDraft]=useState(false),[agentFiles,setAgentFiles]=useState(false),[planCheck,setPlanCheck]=useState(false),[systemReview,setSystemReview]=useState(false),[calMode,setCalMode]=useState<CalendarMode>("month"),[kinds,setKinds]=useState<string[]>([]),[due,setDue]=useState<DueFilter>(""),[view,setView]=useState<View>("cards"),[series,setSeries]=useState(false),[people,setPeople]=useState<TaskPerson[]>([]);
 // Bis n8n antwortet, gilt der heutige Aufbau; sonst stünde erst der hohe Kopf älterer Workflows da und die Seite spränge nach dem Laden.
 const modern=workspace||!loaded;
 const active=status!=="archive",board=workspace&&view==="board"&&status==="active",calendar=extras&&view==="calendar"&&status==="active",[archiveRead,setArchiveRead]=useState(false),archiveCursor=useRef<number|null>(null);
 const [search,setSearch]=useState(""),[selectedTags,setSelectedTags]=useState<string[]>([]),[sort,setSort]=useState("priority");
 const [selected,setSelected]=useState<Task|null>(null),[full,setFull]=useState(false),[session,setSession]=useState(0),[startWith,setStartWith]=useState<"archive"|null>(null),[sprints,setSprints]=useState<Record<number,TaskSprint|null>>({}),[creating,setCreating]=useState<Creating|null>(()=>initialExperimentDraft?{draft:{...emptyDraft(),...initialExperimentDraft,tags:["Learning Brain"]}}:fromPage?{draft:{...emptyDraft(),...fromPage.draft}}:null);
 const [permanentDeleteAvailable,setPermanentDeleteAvailable]=useState(false);
 const [reviewRatingAvailable,setReviewRatingAvailable]=useState(false),[runRatings,setRunRatings]=useState(false);
 const [workflowTasksAvailable,setWorkflowTasksAvailable]=useState(false),[workflows,setWorkflows]=useState<TaskWorkflow[]>([]),[workflowCatalogError,setWorkflowCatalogError]=useState("");
 const workflowCatalogInFlight=useRef(false);
 const [taskAccessEnabled,setTaskAccessEnabled]=useState(false),[scope,setScope]=useState<TaskScope>("all");
 const inFlight=useRef(false),lastRead=useRef(0),mutation=useRef(false),generation=useRef(0),cursorRef=useRef<number|null>(null);
 // Verschobene Karten zeigen sofort ihren neuen Stand; n8n bestätigt der Reihe nach. Mit der neuen Revision oder einem Fehler gilt wieder die Liste.
 const [moving,setMoving]=useState<Record<number,Task>>({}),[spoken,setSpoken]=useState(""),turn=useRef<Promise<unknown>>(Promise.resolve());
 // Übergabe über das Profilbild: Bis die Frist um ist, steht sie nur hier; erst danach speichert und startet n8n.
 const [handovers,setHandovers]=useState<Record<number,Handover>>({}),waiting=useRef(new Map<number,{task:Task;to:HandoverTarget;timer:number}>());
 const shown=useMemo(()=>tasks.map(t=>handovers[t.id]?handoverCard(t,handovers[t.id].to,handovers[t.id].phase):moving[t.id]?.revision===t.revision?moving[t.id]:t),[tasks,moving,handovers]),saving=(t:Task)=>!!moving[t.id];
 const known=directory?.agents??[],agents=peopleOnly?[]:known,teams=peopleOnly?[]:directory?.teams??[];
 /** Neuester bestätigter Stand der geöffneten Aufgabe. Eingereihte Änderungen bauen darauf auf, nicht auf dem Stand beim Klick. */
 const opened=useRef<Task|null>(null),show=useCallback((t:Task|null)=>{opened.current=t;setSelected(t);},[]),refreshOpen=useCallback((t:Task)=>{if(opened.current?.id===t.id&&opened.current.revision<=t.revision){opened.current=t;setSelected(t);setFull(true);}},[]),latest=(t:Task)=>opened.current?.id===t.id&&opened.current.revision>t.revision?opened.current:t;
 /** Der Reihe nach: wartet, bis nichts anderes mehr speichert oder lädt. */
 const queued=<T,>(job:()=>Promise<T>):Promise<T>=>{const next=turn.current.then(async()=>{for(let i=0;i<400&&(mutation.current||inFlight.current);i++)await new Promise(done=>window.setTimeout(done,100));return job();});turn.current=next.catch(()=>{});return next;};
 const assigneeName=useCallback((t:Pick<Task,"assigneeType"|"assigneeId">)=>t.assigneeType==="human"?((t as Task).work?.assigneeName||people.find(p=>p.id===t.assigneeId)?.name||"Person nicht verfügbar"):t.assigneeType==="agent"?(directory?.agents.find(a=>a.id===t.assigneeId)?.name??"Agent nicht verfügbar"):t.assigneeType==="workflow"?(workflows.find(a=>a.id===t.assigneeId)?.name??"Workflow nicht verfügbar"):(directory?.teams.find(a=>a.id===t.assigneeId)?.name??"Team nicht verfügbar"),[directory,workflows,people]);
 const self=people.find(p=>p.self),personImage=(t:Pick<Task,"assigneeId">)=>people.find(p=>p.id===t.assigneeId)?.image;
 const cardImage=(t:Task)=>t.assigneeType==="human"?personImage(t):t.assigneeType==="agent"?known.find(a=>a.id===t.assigneeId)?.image:null;
 const sprintHref=(t:Task)=>sprintTeaser&&t.assigneeType==="team"&&t.runId?"/dashboard/tasks/sprints/"+taskSprintId(t.runId):null;
 const keepSprint=useCallback((id:number,sprint:TaskSprint|null|undefined)=>{if(sprint!==undefined)setSprints(old=>({...old,[id]:sprint}));},[]);
 const contextName=(t:Pick<TaskDraft,"teamContextId">)=>directory?.teams.find(a=>a.id===t.teamContextId)?.name??"Team nicht verfügbar";
 const replaceTask=useCallback((t:Task)=>setTasks(old=>{const existing=old.find(x=>x.id===t.id);if(existing&&existing.revision>t.revision)return old;return [t,...old.filter(x=>x.id!==t.id)];}),[]);
 const loadDirectory=useCallback(async()=>{try{const res=await fetch("/api/workforce/directory?include=portrait,jobTitle",{cache:"no-store"});const d=await res.json();if(!res.ok||d.configured!==true||!Array.isArray(d.agents)||!Array.isArray(d.teams))throw Error();setDirectory({agents:d.agents,teams:d.teams});}catch{setDirectory(null);}},[]);
 const loadWorkflowCatalog=useCallback(async()=>{if(workflowCatalogInFlight.current)return;workflowCatalogInFlight.current=true;try{const data=await request({action:"workflowDirectory"});if(data.workflowTasksAvailable!==true||!Array.isArray(data.workflows))throw Error("Workflow-Verzeichnis nicht bestätigt.");setWorkflows(data.workflows);setWorkflowCatalogError("");}catch(e){setWorkflows([]);setWorkflowCatalogError(e instanceof Error?e.message:"Workflow-Verzeichnis nicht verfügbar.");}finally{workflowCatalogInFlight.current=false;}},[]);
 // Gemerkte Ansicht gleich beim Öffnen: Sie braucht keine Antwort von n8n.
 useEffect(()=>{const v=storedView();if(v.view==="board"||v.view==="calendar")setView(v.view);setCalMode(v.calendar==="month"||v.calendar==="week"||v.calendar==="agenda"?v.calendar:window.matchMedia("(max-width:700px)").matches?"agenda":"month");if(v.scope==="assigned"||v.scope==="mine"||v.scope==="team"&&!peopleOnly)setScope(v.scope);if(v.series===true)setSeries(true);},[peopleOnly]);
 useEffect(()=>{if(!workspace)return;request({action:"people"}).then(d=>setPeople(d.people??[])).catch(()=>setPeople([]));},[workspace]);
 useEffect(()=>{if(!workspace)return;fetch("/api/workforce/task-draft",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(d=>setAiDraft(d?.available===true)).catch(()=>setAiDraft(false));},[workspace]);
 const remember=(patch:{view?:string;scope?:string;series?:boolean;calendar?:string})=>{try{window.localStorage.setItem(VIEW_KEY,JSON.stringify({view,scope:scope==="decisions"||scope==="blocked"?"all":scope,series,calendar:calMode,...patch}));}catch{/* Ohne Speicher gilt beim nächsten Besuch der Standard. */}};
 useEffect(()=>{if(workflowTasksAvailable)void loadWorkflowCatalog();else setWorkflows([]);},[workflowTasksAvailable,loadWorkflowCatalog]);
 const load=useCallback(async(more=false,quiet=false)=>{
  if(inFlight.current||mutation.current)return;inFlight.current=true;const snapshot=++generation.current;
  if(!quiet)setBusy(true);
  try{
   const data=await request({action:"list",view:"board",...(more&&cursorRef.current?{cursor:cursorRef.current}:{})});
   if(!Array.isArray(data.tasks))throw Error("Ungültige Aufgabenliste.");
   if(snapshot!==generation.current)return;
   const page=data.tasks,next=data.nextCursor??null;setAutomationAvailable(data.automationAvailable===true);setReviewRatingAvailable(data.automationAvailable===true&&data.reviewRatingAvailable===true);setRunRatings(data.runRatingAvailable===true);setManualRepeatAvailable(data.automationAvailable===true&&data.manualRepeatAvailable===true);setExtendedScheduleAvailable(data.automationAvailable===true&&data.extendedScheduleAvailable===true);setPermanentDeleteAvailable(data.permanentDeleteAvailable===true);setTaskAccessEnabled(data.taskAccessVersion===1);setWorkspace(data.workspaceAvailable===true);setExtras(data.workspaceExtras===true);setChecklists(data.checklistAvailable===true);setAgentFiles(data.agentFilesAvailable===true);setPlanCheck(data.planCheckAvailable===true);setSystemReview(data.systemReviewAvailable===true);setWorkflowTasksAvailable(data.workflowTasksAvailable===true);if(data.workflowTasksAvailable!==true)setScope(old=>old==="workflow"?"all":old);
   if(!more){const candidates=page.filter(t=>t.canManage&&t.assigneeType==="team"&&t.runId&&t.status==="running").slice(0,5);const updates=await Promise.all(candidates.map(async t=>{try{const d=await request({action:"teamStatus",id:t.id,revision:t.revision});keepSprint(t.id,d.sprint);return d.task??t;}catch{return t;}}));for(const t of updates){const i=page.findIndex(x=>x.id===t.id);if(i>=0)page[i]=t;}}
   if(snapshot!==generation.current)return;
   setTasks(old=>more?[...old,...page.filter(t=>!old.some(x=>x.id===t.id))]:data.workspaceAvailable===true?[...page,...old.filter(t=>!isActiveTask(t)&&!page.some(x=>x.id===t.id))]:page);
   cursorRef.current=next;setCursor(next);setLoaded(true);lastRead.current=Date.now();setError("");
  }catch(e){if(snapshot===generation.current)setError(e instanceof Error?e.message:"Aufgaben konnten nicht geladen werden.");}
  finally{inFlight.current=false;if(!quiet)setBusy(false);}
 },[keepSprint]);
 useEffect(()=>{void load();void loadDirectory();},[load,loadDirectory]);
 // Das Archiv lädt erst, wenn es jemand ansieht; so verdrängen erledigte Aufgaben keine aktiven Aufträge aus der ersten Seite.
 const loadArchive=useCallback(async()=>{setBusy(true);try{const d=await request({action:"list",view:"archive",...(archiveCursor.current?{cursor:archiveCursor.current}:{})}),rows=d.tasks??[];archiveCursor.current=d.nextCursor??null;setTasks(old=>[...old.filter(t=>!rows.some(x=>x.id===t.id)),...rows]);setArchiveRead(true);}catch(e){setError(e instanceof Error?e.message:"Archiv konnte nicht geladen werden.");}finally{setBusy(false);}},[]);
 useEffect(()=>{if(workspace&&status==="archive"&&!archiveRead)void loadArchive();},[workspace,status,archiveRead,loadArchive]);
 const dialogOpen=!!selected||!!creating;
 const [leaving,setLeaving]=useState(0),keepNotice=useRef(false),[landed,setLanded]=useState(0);
 const closeWindow=()=>{setCreating(null);show(null);setStartWith(null);if(keepNotice.current)keepNotice.current=false;else{setError("");setNotice("");}};
 /** Nach einem gelungenen Schritt zurück zu Board, Karten oder Kalender; die Rückmeldung steht dort. */
 const leave=(id:number)=>{if(opened.current?.id!==id)return;keepNotice.current=true;setLeaving(n=>n+1);};
 // Eine neue Karte liegt vielleicht außerhalb des Bildes.
 useEffect(()=>{if(landed)document.querySelector('.focus-card[data-task="'+landed+'"]')?.scrollIntoView({block:"nearest",inline:"nearest"});},[landed]);
 // Event-based sync, and bounded refresh only while an acknowledged run is active.
 useEffect(()=>{const refresh=()=>{if(document.visibilityState==="visible"&&!dialogOpen&&!mutation.current&&Date.now()-lastRead.current>=30000&&!cursorRef.current){void load(false,true);void loadDirectory();if(workflowTasksAvailable)void loadWorkflowCatalog();}};
 window.addEventListener("focus",refresh);document.addEventListener("visibilitychange",refresh);return()=>{window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);};},[dialogOpen,load,loadDirectory,workflowTasksAvailable,loadWorkflowCatalog]);
 // Aufgaben gehören mehreren Menschen: Meldet der Live-Kanal Neues oder ist eine Minute vergangen, still nachladen, nie während eines Dialogs.
 const asking=useRef(false);
 useEffect(()=>{if(!workspace||dialogOpen)return;const refresh=(age:number)=>{if(document.visibilityState==="visible"&&!asking.current&&!mutation.current&&!cursorRef.current&&Date.now()-lastRead.current>=age)void load(false,true);},live=()=>refresh(5000),id=window.setInterval(()=>refresh(55000),15000);window.addEventListener(INBOX_EVENT,live);return()=>{window.clearInterval(id);window.removeEventListener(INBOX_EVENT,live);};},[workspace,dialogOpen,load]);
 // Wechselt ein Auftrag im Hintergrund in Abnahme oder Planfreigabe, zählt die Sprechblase sofort neu (kein zusätzliches Polling).
 const seenTasks=useRef<Task[]>([]);
 useEffect(()=>{if(enteredOwnerWait(seenTasks.current,tasks))window.dispatchEvent(new Event(INBOX_EVENT));seenTasks.current=tasks;},[tasks]);
 const running=tasks.some(t=>["running","agentReview","reviewing"].includes(t.status));
 useEffect(()=>{if(!running||dialogOpen)return;const id=window.setInterval(()=>{if(document.visibilityState==="visible"&&!mutation.current&&!cursorRef.current)void load(false,true);},10000);return()=>window.clearInterval(id);},[running,dialogOpen,load]);
 const readDetail=useCallback(async(t:Task)=>{
  const d=await request({action:"detail",id:t.id});if(!d.task)throw Error("Aufgabe nicht gefunden.");let task=d.task;
  if(task.canManage&&teamRunAvailable(task)){try{const state=await request({action:"teamStatus",id:task.id,revision:task.revision});if(state.task){task=state.task;keepSprint(task.id,state.sprint??null);}}catch{/* Teamzustand nicht bestätigt; gespeicherten Zustand unverändert anzeigen. */}}
  return {task};
 },[keepSprint]);
 /** Aufgabe über ihre Nummer öffnen; das bisherige Fenster bleibt stehen, bis sie geladen ist. */
 const openLinked=useCallback(async(id:number)=>{
  mutation.current=true;setBusy(true);setError("");setNotice("");
  try{const d=await readDetail({id} as Task);replaceTask(d.task);setStartWith(null);setSession(n=>n+1);show(d.task);setFull(true);}
  catch{setError("Die verlinkte Aufgabe ist nicht mehr verfügbar.");}finally{mutation.current=false;setBusy(false);}
 },[readDetail,replaceTask,show]);
 // Direktlink (?task=ID) genau einmal nach dem ersten Laden öffnen; danach den Parameter aus der Adresse nehmen.
 const deepLink=useRef(initialTaskId??null);
 useEffect(()=>{const id=deepLink.current;if(!loaded||!id||mutation.current)return;deepLink.current=null;
  try{const url=new URL(window.location.href);url.searchParams.delete("task");window.history.replaceState(window.history.state,"",url);}catch{/* Adresse bleibt; erneutes Öffnen ist harmlos. */}
  void openLinked(id);
 },[loaded,openLinked]);
 const openTask=async(t:Task,mode:"details"|"archive"="details")=>{
  await turn.current;
  if(mutation.current||inFlight.current)return;mutation.current=true;setBusy(true);setError("");setNotice("");setStartWith(null);setFull(false);if(mode==="details"){setSession(n=>n+1);show(t);}
  try{const d=await readDetail(t);replaceTask(d.task);if(mode==="archive"){setSession(n=>n+1);if(d.task.canManage&&canArchiveTask(d.task))setStartWith("archive");else setNotice("Die Aufgabe lässt sich in ihrem jetzigen Stand nicht archivieren.");}else if(!opened.current)return;show(d.task);setFull(true);}
  catch(e){show(null);setError(e instanceof Error?e.message:"Details nicht verfügbar.");}finally{mutation.current=false;setBusy(false);}
 };
 const syncSelected=useCallback(async(t:Task)=>{
  if(mutation.current||inFlight.current||document.visibilityState!=="visible")return;
  mutation.current=true;
  try{const d=await readDetail(t);replaceTask(d.task);refreshOpen(d.task);setError("");}catch(e){setError(e instanceof Error?e.message:"Status nicht bestätigt.");}finally{mutation.current=false;}
 },[readDetail,replaceTask,refreshOpen]);
 useEffect(()=>{if(!selected||!["running","agentReview","reviewing"].includes(selected.status))return;const id=window.setInterval(()=>void syncSelected(selected),10000);return()=>window.clearInterval(id);},[selected,syncSelected]);
 const clear=()=>{setError("");setNotice("");setSpoken("");};
 // Eigene Reihenfolge auf dem Board: gehört dem Benutzer und liegt im Portal, nicht an der Aufgabe. Ohne bestätigten Stand (`null`) wird nichts überschrieben.
 const [order,setOrder]=useState<TaskOrder|null>(null),orderTurn=useRef<Promise<unknown>>(Promise.resolve()),orderSaves=useRef(0),{confirmAction,confirmationDialog}=useConfirmAction();
 const loadOrder=useCallback(async()=>{if(orderSaves.current)return;try{const r=await fetch("/api/profile/task-order",{cache:"no-store"}),d=await r.json();if(!r.ok||d?.version!==1)throw Error();if(!orderSaves.current)setOrder(readTaskOrder(d.order));}catch{/* Bis zum nächsten Versuch gilt der letzte Stand. */}},[]);
 useEffect(()=>{if(!board)return;let last=Date.now();void loadOrder();const refresh=()=>{if(document.visibilityState==="visible"&&Date.now()-last>=30000){last=Date.now();void loadOrder();}};window.addEventListener("focus",refresh);document.addEventListener("visibilitychange",refresh);return()=>{window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);};},[board,loadOrder]);
 /** Sofort sichtbar, gespeichert der Reihe nach. Scheitert es, gilt wieder der gespeicherte Stand. */
 const saveOrder=(change:OrderChange)=>{
  setOrder(old=>"reset" in change?{}:{...old,[change.column]:change.ids});orderSaves.current++;
  orderTurn.current=orderTurn.current.then(async()=>{let ok=false;try{ok=(await fetch("/api/profile/task-order",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(change)})).ok;}catch{/* unten gemeldet */}orderSaves.current--;if(!ok){setError("Die Reihenfolge wurde nicht gespeichert. Bitte versuche es noch einmal.");void loadOrder();}});
 };
 const sortCard=(column:SortColumn,t:Task,before:number|null,visibleIds:number[])=>{
  if(!order)return;clear();
  // Ausgefilterte Karten behalten ihren Platz; noch nicht geladene bleiben am Ende gemerkt.
  const all=orderBoard(boardTasks(shown,sprints,true),order)[column].map(x=>x.id),known=new Set(shown.map(x=>x.id)),unseen=cursor?(order[column]??[]).filter(id=>!known.has(id)):[],next=visibleIds.filter(id=>id!==t.id),at=before===null?next.length:next.indexOf(before);
  saveOrder({column,ids:[...placed(all,visibleIds,t.id,before),...unseen].slice(0,ORDER_MAX)});
  setSpoken("„"+t.title+"“ steht in "+BOARD_COLUMNS.find(([id])=>id===column)![1]+" an Stelle "+(at+1)+" von "+(next.length+1)+".");
 };
 /** Zieht die Karte sofort um und reiht den Schritt ein; im geöffneten Fenster wartet er auf vorher gespeicherte Felder. */
 const inTurn=(t:Task,op:TaskMove["op"],extra:Record<string,unknown>,send:(quiet:boolean)=>Promise<boolean>)=>{
  const next=selected?null:movedTask(t,op,extra);if(!next)return queued(()=>send(false));
  clear();setMoving(old=>({...old,[t.id]:next}));
  const job=turn.current.then(()=>send(true)).finally(()=>setMoving(old=>{const rest={...old};delete rest[t.id];return rest;}));
  turn.current=job;return job;
 };
 // Auf dem Board bestätigt die Karte selbst; ein Hinweis darüber würde die Spalten verschieben. Verschwindet sie von dort, sagt der Hinweis, wohin.
 const report=(text:string,t:Task,quiet:boolean)=>quiet&&board&&onBoard(t,series)?setSpoken(text):setNotice(text);
 const mutate=async(action:string,from:Task,extra:Record<string,unknown>={},quiet=false)=>{
  const t=latest(from);
  if(!(t.canManage||action==="complete"&&t.canReview)||(action==="delete"&&!t.canDelete)||mutation.current||!quiet&&inFlight.current)return false;mutation.current=true;if(!quiet){setBusy(true);clear();}++generation.current;
  try{const d=await request({action,id:t.id,revision:t.revision,...extra});if(action==="delete"){if(d.deletedId!==t.id)throw Error("Löschung nicht bestätigt.");setTasks(old=>old.filter(x=>x.id!==t.id));closeWindow();setNotice("Aufgabe endgültig gelöscht.");return true;}const updated=d.task;if(!updated)throw Error("Änderung nicht bestätigt.");replaceTask(updated);refreshOpen(updated);if(["complete","cancel"].includes(action))window.dispatchEvent(new Event(INBOX_EVENT));report(action==="cancel"?"Aufgabe archiviert.":action==="reopen"?"Aufgabe reaktiviert.":action==="start"?(t.assigneeType==="team"?"Team-Sprint gestartet. Die Auftragsleitung plant die Arbeitspakete.":"KI-Auftrag angenommen. Die Ausführung erfolgt in n8n."):"Aufgabe aktualisiert.",updated,quiet||opened.current?.id===t.id);leave(t.id);return true;}
  catch(e){setError(e instanceof Error?e.message:"Änderung nicht bestätigt.");return false;}
  finally{mutation.current=false;if(!quiet)setBusy(false);}
 };
 const work:WorkRequest=(t,op,extra={})=>inTurn(t,op,extra,async quiet=>{
  // Ein stilles Nachladen hält den Schritt nicht auf; sein Ergebnis verfällt über `generation`.
  // Abhaken und Kenntnisnahme sperren das Fenster nicht: Wer die Liste durchgeht, soll nicht auf jeden Haken warten.
  const calm=quiet||op==="check"||op==="seen",now=latest(t);
  if(mutation.current||!quiet&&inFlight.current)return false;mutation.current=true;if(!calm)setBusy(true);if(!quiet){setError("");if(op!=="seen")setNotice("");}++generation.current;
  try{const d=await request({action:"work",id:t.id,revision:now.revision,work:{op,...extra}}),u=d.task;if(d.releasedId===t.id){setTasks(old=>old.filter(x=>x.id!==t.id));closeWindow();setNotice("Blockade gelöst. Die Aufgabe geht an ihre zuständige Person zurück.");window.dispatchEvent(new Event(INBOX_EVENT));return true;}if(!u)throw Error("Änderung nicht bestätigt.");replaceTask(u);refreshOpen(u);if(t.work?.notice||u.work?.notice||["accept","reject","resolve","submit"].includes(op))window.dispatchEvent(new Event(INBOX_EVENT));
   if(op==="finish"&&u.status!=="done")setNotice(u.work?.due?"Termin erledigt. Als Nächstes steht der Termin am "+slotLabel(u)+" im To-do.":"Termin erledigt. Die Aufgabe kommt am "+slotLabel(u)+" wieder ins To-do.");else if(WORK_NOTICE[op])report(WORK_NOTICE[op]!,u,quiet||leaves(t,op));if(leaves(t,op))leave(t.id);return true;}
  catch(e){setError(e instanceof Error?e.message:"Änderung nicht bestätigt.");return false;}finally{mutation.current=false;if(!calm)setBusy(false);}
 });
 /** Bewertet einen abgeschlossenen Lauf; das Fenster bleibt offen. */
 const rate=(from:Task,runId:string,review:TaskReview)=>void queued(async()=>{
  const t=latest(from);if(mutation.current||inFlight.current)return false;mutation.current=true;setBusy(true);clear();++generation.current;
  try{const u=(await request({action:"rate",id:t.id,revision:t.revision,runId,review})).task;if(!u)throw Error("Bewertung nicht bestätigt.");replaceTask(u);refreshOpen(u);setNotice("Bewertung gespeichert.");return true;}
  catch(e){setError(e instanceof Error?e.message:"Bewertung nicht bestätigt.");return false;}finally{mutation.current=false;setBusy(false);}
 });
 const endHandover=(id:number)=>setHandovers(old=>{const rest={...old};delete rest[id];return rest;});
 const sendHandover=(id:number)=>{
  const h=waiting.current.get(id);if(!h)return;waiting.current.delete(id);window.clearTimeout(h.timer);setHandovers(old=>({...old,[id]:{to:h.to,phase:"send"}}));
  turn.current=turn.current.then(async()=>{
   for(let i=0;i<100&&mutation.current;i++)await new Promise(r=>window.setTimeout(r,100));
   if(mutation.current){setError("Nicht zugewiesen: Eine andere Änderung läuft noch. Bitte erneut versuchen.");return;}
   mutation.current=true;++generation.current;let saved:Task|undefined;
   try{
    const {task:fresh}=await request({action:"detail",id});if(!fresh?.canManage||fresh.revision!==h.task.revision)throw Error("Die Aufgabe hat sich inzwischen geändert. Bitte erneut zuweisen.");
    const draft=handoverDraft(fresh,h.to,teams);if(agentTaskTooLong(draft))throw Error(AGENT_TASK_TOO_LONG);
    saved=(await request({action:"edit",id,revision:fresh.revision,task:draft,...(extendedScheduleAvailable?{scheduleVersion:3}:{})})).task;if(!saved)throw Error("Zuweisung nicht bestätigt.");replaceTask(saved);
    let last=saved;if(startsNow(draft)){const run=(await request({action:"start",id,revision:saved.revision})).task;if(!run)throw Error("Start nicht bestätigt.");last=run;replaceTask(run);}
    report(h.to.type==="human"?"Zugewiesen an "+h.to.name+".":last.status==="open"?h.to.name+(last.schedule?.paused?" übernimmt. Die Zeitsteuerung ist pausiert.":" übernimmt. Die Aufgabe startet nach Zeitplan."):h.to.type==="team"?h.to.name+" übernimmt. Das Team legt dir zuerst sein Vorgehen zur Freigabe vor.":h.to.name+" arbeitet daran. Das Ergebnis kommt zur Abnahme zurück.",last,matchesTaskScope(last,scope));
   }catch(e){const text=e instanceof Error?e.message:"Änderung nicht bestätigt.";setError(saved?"An "+h.to.name+" zugewiesen, aber nicht gestartet: "+text:"Nicht zugewiesen: "+text);}
   finally{mutation.current=false;}
  }).finally(()=>endHandover(id));
 };
 const pickHandover=(t:Task,to:HandoverTarget)=>{
  if(waiting.current.has(t.id))return;clear();const wait=handoverPreview(t,to).status==="running";
  waiting.current.set(t.id,{task:t,to,timer:wait?window.setTimeout(()=>latestSend.current(t.id),HANDOVER_MS):0});setHandovers(old=>({...old,[t.id]:{to,phase:"wait"}}));
  if(wait)setSpoken(to.name+" übernimmt „"+t.title+"“. Start in "+HANDOVER_MS/1000+" Sekunden, bis dahin rückgängig.");else sendHandover(t.id);
 };
 const undoHandover=(t:Task)=>{const h=waiting.current.get(t.id);if(!h)return;window.clearTimeout(h.timer);waiting.current.delete(t.id);endHandover(t.id);setSpoken("Zurückgenommen. Es wurde nichts gespeichert oder gestartet.");};
 // Wer innerhalb des Portals weitergeht, hat entschieden: Offene Übergaben gehen dann sofort raus. Schließt der Tab, ist nichts geschehen.
 const latestSend=useRef(sendHandover);latestSend.current=sendHandover;
 useEffect(()=>{const open=waiting.current;return()=>{for(const id of [...open.keys()])latestSend.current(id);};},[]);
 const handover:HandoverContext={enabled:checklists&&!!directory,people,agents,teams,pending:handovers,onPick:pickHandover,onUndo:undoHandover};
 const start=(t:Task)=>{void inTurn(t,"run",{},quiet=>mutate("start",t,{},quiet));};
 const loadFull=async(t:Task)=>{await turn.current;setBusy(true);try{const d=await readDetail(t);replaceTask(d.task);refreshOpen(d.task);return d.task;}catch(e){setError(e instanceof Error?e.message:"Details nicht verfügbar.");return null;}finally{setBusy(false);}};
 const taskWork=useTaskWork(work,{people,assigneeName,load:loadFull,onRun:start,onOpen:t=>void openTask(t),agentFiles});
 asking.current=taskWork.asking;
 // Wer eine neue Aufgabe öffnet, hat sie zur Kenntnis genommen; die Nachricht verschwindet.
 const seen=useRef(0);
 useEffect(()=>{if(!selected?.assigned||!selected.work?.notice||busy||seen.current===selected.revision)return;seen.current=selected.revision;void work(selected,"seen");});
 const quickAdd=async(title:string)=>{
  await turn.current;
  if(!self||mutation.current||inFlight.current)return false;mutation.current=true;setBusy(true);setError("");setNotice("");++generation.current;
  try{const d=await request({action:"create",task:{...emptyDraft(),title,assigneeType:"human",assigneeId:self.id,completionMode:"auto"}});if(!d.task)throw Error("Speicherung nicht bestätigt.");replaceTask(d.task);if(scope==="team"||scope==="workflow"){setScope("all");}return true;}
  catch(e){setError(e instanceof Error?e.message:"Speicherung nicht bestätigt.");return false;}finally{mutation.current=false;setBusy(false);}
 };
 // Wer anlegt, ist vorausgewählt; ein Klick auf Zuständig ändert das. Ohne Personenverzeichnis bleibt die Wahl offen.
 const create=(day?:string)=>{show(null);setFull(true);setStartWith(null);setSession(n=>n+1);const draft:TaskDraft={...emptyDraft(),completionMode:automationAvailable?"auto":"review",...(self?{assigneeType:"human" as const,assigneeId:self.id,completionMode:"auto" as const,checklist:[],...(status==="backlog"?{backlog:true}:{})}:{})};setCreating(day?{day,draft:withDay(draft,dayOf(day),day)}:{draft});setError("");setNotice("");};
 // Aus dem Kalender angelegt: Der Tag wechselt mit dem Zuständigen zwischen Fälligkeit und Start; einen dabei gesetzten anderen Zeitpunkt lässt er stehen.
 const draftChanged=(draft:TaskDraft)=>setCreating(old=>old&&{...old,draft:old.day&&(old.draft.assigneeType==="human")!==(draft.assigneeType==="human")&&old.draft.dueAt===draft.dueAt&&JSON.stringify(old.draft.schedule)===JSON.stringify(draft.schedule)?withDay(draft,dayOf(old.day),old.day):draft});
 const createTask=async(how:{start?:boolean;backlog?:boolean})=>{
  await turn.current;if(!creating||mutation.current||inFlight.current)return;const {backlog:_,...rest}=creating.draft,list=rest.checklist?.filter(x=>x.text.trim()),task:TaskDraft={...rest,...(list?{checklist:list}:{}),...(rest.assigneeType==="human"&&!rest.schedule&&how.backlog?{backlog:true}:{})};if(rest.assigneeType!=="human"&&!checklists)delete task.checklist;
  mutation.current=true;setBusy(true);setError("");setNotice("");++generation.current;let made:Task|undefined;
  try{made=(await request({action:"create",task,...(extendedScheduleAvailable?{scheduleVersion:3}:{})})).task;if(!made)throw Error("Speicherung nicht bestätigt.");replaceTask(made);closeWindow();const shelved=made.status==="backlog";setStatus(old=>shelved&&old==="backlog"?old:"active");setScope("all");setSelectedTags([]);setSearch("");setLanded(made.id);const note=autonomyNote(made,task),text="Aufgabe angelegt."+(shelved?" Sie liegt im Backlog.":made.assigneeType==="human"&&!onBoard(made,series)&&made.nextRunAt?" Sie kommt am "+slotLabel(made)+" ins To-do.":"")+note;report(text,made,!note);}
  catch(e){setError(e instanceof Error?e.message:"Speicherung nicht bestätigt.");}finally{mutation.current=false;setBusy(false);}
  if(made&&fromPage)fromPage.onCreated(made,!!how.start);else if(made&&how.start)start(made);
 };
 const autonomyNote=(t:Task,d:TaskDraft)=>(t.autonomy??null)===(d.autonomy??null)?"":" Die Autonomiestufe unterstützt diese AI-Workforce noch nicht; es gilt die Stufe der Personalakte.";
 /** Speichert genau eine Angabe auf dem neuesten Stand. Hat jemand anderes inzwischen gespeichert, gilt sie zusätzlich; nur bei derselben Angabe entscheidet der Mensch. */
 const saveChange=(id:number,change:TaskChange,base:TaskDraft):Promise<SaveResult>=>queued(async()=>{
  mutation.current=true;++generation.current;setNotice("");
  try{for(let i=0;;i++){
    const now=i||opened.current?.id!==id?(await request({action:"detail",id})).task:opened.current;if(!now)return {ok:false,text:"Aufgabe nicht gefunden."};
    if(i){replaceTask(now);refreshOpen(now);}
    if(!now.canManage||!canEditTask(now))return {ok:false,text:"Die Aufgabe lässt sich in ihrem jetzigen Stand nicht ändern."};
    if(clashes(base,draftOf(now),change))return {ok:false,text:"",fresh:now};
    const task=applyChange(draftOf(now),change);if(agentTaskTooLong(task))return {ok:false,text:AGENT_TASK_TOO_LONG};
    try{const saved=(await request({action:"edit",id,revision:now.revision,task,...(extendedScheduleAvailable?{scheduleVersion:3}:{})})).task;if(!saved)throw Error("Speicherung nicht bestätigt.");replaceTask(saved);refreshOpen(saved);const note=autonomyNote(saved,task);return {ok:true,task:saved,...(note?{note:"Gespeichert."+note}:{})};}
    catch(e){if(e instanceof RequestError&&e.status===409&&i<2)continue;throw e;}
   }}catch(e){return {ok:false,text:e instanceof Error?e.message:"Speicherung nicht bestätigt."};}finally{mutation.current=false;}
 });
 /** Aus der blockierten KI-Aufgabe wird eine eigene, in einem Schritt und mit derselben Umrechnung wie beim Zuweisen. */
 const takeOver=async(from:Task,note:string)=>{
  const taken=await queued(async()=>{
   if(!self)return null;mutation.current=true;setBusy(true);clear();++generation.current;
   try{const {task:now}=await request({action:"detail",id:from.id});if(!now?.canManage||now.status!=="blocked"||now.assigneeType==="human")throw Error("Die Aufgabe hat sich inzwischen geändert. Bitte erneut öffnen.");
    const d=await request({action:"edit",id:now.id,revision:now.revision,task:handoverDraft(now,{type:"human",id:self.id},teams),...(extendedScheduleAvailable?{scheduleVersion:3}:{})});if(!d.task)throw Error("Übernahme nicht bestätigt.");
    replaceTask(d.task);refreshOpen(d.task);window.dispatchEvent(new Event(INBOX_EVENT));return d.task;}
   catch(e){setError("Nicht übernommen: "+(e instanceof Error?e.message:"Änderung nicht bestätigt."));return null;}finally{mutation.current=false;setBusy(false);}
  });
  if(!taken)return false;const kept=!note||await work(taken,"comment",{text:note});
  if(kept){if(note)setNotice("Übernommen, du bist jetzt zuständig. Deine Antwort steht als Kommentar an der Aufgabe.");else report("Übernommen, du bist jetzt zuständig.",taken,true);leave(taken.id);}return true;
 };
 const toggleSchedule=async(t:Task)=>{
  await turn.current;
  if(!t.canManage||!t.schedule||mutation.current||inFlight.current)return;mutation.current=true;setBusy(true);setError("");setNotice("");++generation.current;
  try{const {task:fresh}=await readDetail(t);if(!fresh.canManage||!canEditTask(fresh)||!fresh.schedule)throw Error("Die Zeitsteuerung ist im aktuellen Status der Aufgabe nicht umschaltbar.");const paused=!fresh.schedule.paused;
   const d=await request({action:"edit",id:fresh.id,revision:fresh.revision,task:{...draftOf(fresh),schedule:{...fresh.schedule,paused}},...(extendedScheduleAvailable?{scheduleVersion:3}:{})});if(!d.task)throw Error("Änderung nicht bestätigt.");replaceTask(d.task);
   setNotice(paused?"Zeitsteuerung pausiert.":d.task.nextRunAt?"Zeitsteuerung aktiv.":"Zeitsteuerung aktiv, aber ohne künftigen Termin. Bitte die Startzeit in der Aufgabe anpassen.");}
  catch(e){setError(e instanceof Error?e.message:"Änderung nicht bestätigt.");}finally{mutation.current=false;setBusy(false);}
 };
 const matchesFilter=useCallback((t:Task)=>(!kinds.length||kinds.includes(t.assigneeType))&&matchesDue(t,due),[kinds,due]);
 const scopedTasks=useMemo(()=>shown.filter(t=>(!!handovers[t.id]||matchesTaskScope(t,scope,!!sprints[t.id]?.pending)&&matchesFilter(t))&&(status==="backlog"?t.status==="backlog":t.status!=="backlog")),[shown,scope,status,sprints,matchesFilter,handovers]);
 const scoped=scopedTasks.filter(t=>isActiveTask(t)===active),tagCounts=new Map<string,{name:string;count:number}>();
 for(const t of scoped)for(const tag of t.tags){const key=tag.toLocaleLowerCase("de");const p=tagCounts.get(key);tagCounts.set(key,{name:p?.name??tag,count:(p?.count??0)+1});}
 const tagList=[...tagCounts.values()].sort((a,b)=>a.name.localeCompare(b.name,"de"));
 const knownTags=[...new Set(tasks.flatMap(t=>t.tags))].sort((a,b)=>a.localeCompare(b,"de"));
 const visible=useMemo(()=>visibleTasks(scopedTasks,active,search,selectedTags,sort,assigneeName),[scopedTasks,active,search,selectedTags,sort,assigneeName]);
 const toggleTag=(tag:string)=>setSelectedTags(old=>old.includes(tag)?old.filter(x=>x!==tag):[...old,tag]);
 const tab=(v:StatusView)=>{setStatus(v);setSelectedTags([]);};
 const narrowed=!!search.trim()||selectedTags.length>0||scope!=="all"||kinds.length>0||!!due;
 // Der Kalender filtert genauso wie Karten und Board; nur der Zustand (offen, erledigt) entscheidet dort der Termin.
 const calendarFilter=useCallback((rows:Task[])=>{const list=rows.filter(t=>matchesTaskScope(t,scope,!!sprints[t.id]?.pending)&&matchesFilter(t));return [...visibleTasks(list,true,search,selectedTags,sort,assigneeName),...visibleTasks(list,false,search,selectedTags,sort,assigneeName)];},[scope,sprints,matchesFilter,search,selectedTags,sort,assigneeName]);
 const readCalendar=useCallback(async(range:{from:string;to:string;history:boolean})=>{const d=await request({action:"calendar",...range});if(!d.calendar)throw Error("Kalender nicht bestätigt.");return d.calendar;},[]);
 const stamp=useMemo(()=>tasks.map(t=>t.id+":"+t.revision).sort().join(),[tasks]);
 const personal=(id:TaskScope)=>shown.filter(t=>isActiveTask(t)&&t.status!=="backlog"&&matchesTaskScope(t,id,!!sprints[t.id]?.pending)).length;
 const backlogCount=shown.filter(t=>t.status==="backlog").length,activeCount=shown.filter(isActiveTask).length-backlogCount,archived=shown.filter(t=>!isActiveTask(t)).length;
 // Das Board zeigt aktive und kürzlich erledigte Aufträge; Suche und Tags gelten dort genauso.
 const week=Date.now()-7*864e5,boardRows=board?[...visible,...visibleTasks(scopedTasks,false,search,selectedTags,sort,assigneeName).filter(t=>t.status==="done"&&Date.parse(t.completedAt??t.updatedAt)>=week)]:[];
 const chooseScope=(id:TaskScope)=>{setScope(id);setSelectedTags([]);if(id!=="decisions"&&id!=="blocked")remember({scope:id});};
 const chooseView=(id:View)=>{setView(id);if(id!=="cards")setStatus("active");remember({view:id});};
 const newDisabled=!loaded||!directory||(!agents.length&&!people.length&&!(workflowTasksAvailable&&workflows.length))||busy;
 const taskWindow=dialogOpen&&<TaskWindow key={session} task={selected} draft={creating?.draft??null} day={creating?.day?dayOf(creating.day).toLocaleDateString("de-DE",{day:"numeric",month:"long"}):undefined} ai={aiDraft&&!!self&&!fromPage&&!creating?.draft.tags.includes("Learning Brain")} full={full||!!creating} startWith={startWith} busy={busy} error={error} notice={notice}
   ctx={{agents,teams,workflows,people,knownTags,workflowError:workflowCatalogError,onWorkflows:()=>{if(workflowTasksAvailable)void loadWorkflowCatalog();},directory:!!directory,workflowsAvailable:workflowTasksAvailable,automation:automationAvailable,manualRepeat:manualRepeatAvailable,extended:extendedScheduleAvailable,extras,checklists,planCheck,agentFiles,systemReview,ratings:reviewRatingAvailable,runRatings,deletion:permanentDeleteAvailable,access:taskAccessEnabled}}
   sprint={selected?sprints[selected.id]:null} sprintHref={selected?sprintHref(selected):null} question={taskWork.dialog} onCancelQuestion={taskWork.cancel} nameOf={d=>d.assigneeType==="human"&&d.assigneeId!==selected?.assigneeId?people.find(p=>p.id===d.assigneeId)?.name??"Person nicht verfügbar":assigneeName(selected&&d.assigneeId===selected.assigneeId?selected:d)} imageOf={d=>d.assigneeType==="human"?personImage(d):d.assigneeType==="agent"?known.find(a=>a.id===d.assigneeId)?.image:null}
   onDraft={draftChanged} onCreate={createTask} onSave={saveChange} onWork={work} onRate={rate} onTakeOver={takeOver} onStep={taskWork.run} onMutate={(action,t,extra)=>queued(()=>mutate(action,t,extra))} onStart={start} onSync={t=>void syncSelected(t)} onUpdated={t=>{replaceTask(t);refreshOpen(t);}} leaving={leaving} onClose={fromPage?fromPage.onClose:closeWindow} onOpenTask={id=>void queued(()=>openLinked(id))}/>;
 // Von einer anderen Seite aus gibt es nur das Fenster; geschlossen heißt zurück dorthin.
 if(fromPage)return <div className="task-workspace">{taskWindow}{confirmationDialog}</div>;
 return <section className="stack task-workspace" data-compact={modern}>
  <PageHero eyebrow="XFORCE · TASK WORKSPACE" title="Aufgaben" description={peopleOnly?"Aufgaben planen, vergeben und gemeinsam Ergebnisse erreichen.":"Aufgaben planen, an Menschen und KI vergeben und gemeinsam Ergebnisse erreichen."} motif="tasks" visual={<TaskHeroMotion enabled={!dialogOpen}/>}>
   {modern?<div className="xf-hero-metrics task-personal" role="group" aria-label="Mein Arbeitsbereich">{([["assigned","Meine Aufgaben"],["decisions","Entscheidungen"],["blocked","Blockaden"]] as const).map(([id,label])=><button type="button" key={id} data-kind={id} data-some={personal(id)>0} aria-pressed={scope===id} title={id==="assigned"?"Aufgaben, die du selbst erledigst":id==="decisions"?"Wartet auf deine Abnahme oder Freigabe":"Blockierte Aufgaben von dir und Blockaden, die du lösen sollst"} onClick={()=>{setStatus("active");chooseScope(scope===id?"all":id);}}><strong>{loaded?personal(id):"–"}</strong><small>{label}</small></button>)}</div>
   :<div className="xf-hero-metrics"><div><strong>{loaded?activeCount:"–"}</strong><small>Aktiv{cursor?" (geladen)":""}</small></div><div><strong>{loaded?tasks.filter(t=>t.status==="running"||t.status==="inProgress").length:"–"}</strong><small>In Arbeit</small></div><div><strong>{loaded?tasks.filter(t=>["review","approval","agentReview","reviewing"].includes(t.status)||(t.status==="running"&&sprints[t.id]?.pending)).length:"–"}</strong><small>Zur Freigabe / Abnahme</small></div></div>}
  </PageHero>
  {sprintTeaser}
  <div className="task-toolbar">
   {(taskAccessEnabled||!loaded)&&<div className="task-segments task-scope" role="group" aria-label="Aufgaben nach Zugehörigkeit filtern">{(modern?[["all","Alle"],["assigned","Meine"],["mine","Beauftragt"],["team","Team"],["workflow","Workflows"]] as const:[["all","Alle"],["mine","Meine"],["team","Team"],["workflow","Workflows"]] as const).filter(([id])=>(id!=="workflow"||workflowTasksAvailable)&&(id!=="team"||!peopleOnly)).map(([id,label])=><button type="button" key={id} aria-pressed={scope===id} title={id==="assigned"?"Aufgaben, die du selbst erledigst":id==="mine"&&workspace?"Von dir vergebene Aufgaben":undefined} onClick={()=>chooseScope(id)}>{label}</button>)}</div>}
   {modern&&<div className="task-segments task-view" role="group" aria-label="Ansicht">{VIEWS.filter(([id])=>id!=="calendar"||extras||!loaded).map(([id,label])=><button type="button" key={id} aria-pressed={view===id} onClick={()=>chooseView(id)}>{label}</button>)}</div>}
   <div className="task-search" data-hits={loaded&&narrowed&&!calendar}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input aria-label="Aufgaben suchen" placeholder="Aufgaben suchen …" value={search} onChange={e=>setSearch(e.target.value)}/><span role="status">{loaded&&narrowed&&!calendar?(board?boardRows.length:visible.length)+" Treffer":""}</span></div>
   <TaskFilterMenu kinds={kinds} onKind={id=>setKinds(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id])} kindOptions={workspace?KINDS.filter(([id])=>peopleOnly?id==="human":id!=="workflow"||workflowTasksAvailable):[]} due={due} onDue={setDue} status={status} board={board||calendar} series={series} onSeries={v=>{setSeries(v);remember({series:v});}} active={active} activeCount={loaded?activeCount:""} backlogCount={workspace?backlogCount:null} archiveCount={loaded&&(!workspace||archiveRead)?archived:""} onStatus={tab} tags={tagList} selectedTags={selectedTags} onTag={toggleTag} onClearTags={()=>setSelectedTags([])} sort={sort} onSort={setSort} onReset={()=>{tab("active");setSort("priority");setKinds([]);setDue("");}}/>
   <button className="task-primary" disabled={newDisabled} onClick={()=>create()}>＋ Neue Aufgabe</button>
  </div>
  {!dialogOpen&&error&&<div className="error" role="alert">{error} <button className="secondary" disabled={busy} onClick={()=>{void load();void loadDirectory();}}>Erneut prüfen</button></div>}
  {!dialogOpen&&notice&&<p className="success" role="status">{notice}</p>}
  <p className="chat-visually-hidden" role="status">{spoken}</p>
  {loaded&&!directory&&<p className="task-muted">Das aktuelle Agenten- und Teamverzeichnis ist nicht verfügbar. Aufgaben bleiben lesbar; neue Zuordnungen und Starts sind deaktiviert.</p>}
  {!loaded&&!error&&<p className="task-muted" role="status">Aufgaben werden geladen …</p>}
  {loaded&&!board&&!calendar&&visible.length===0&&!(status==="archive"&&workspace&&!archiveRead)&&<div className="task-empty"><strong>{cursor?"Weitere Aufgaben können geladen werden":status==="backlog"&&!narrowed?"Dein Backlog ist leer":tasks.length?"Keine passenden Aufgaben":active?"Bereit für deine erste Aufgabe":"Das Archiv ist noch leer"}</strong>{search||selectedTags.length?"Ändere die Filter oder suche nach einem anderen Begriff.":status==="backlog"?"Hier sammelst du Aufgaben, die noch nicht dran sind. „Neue Aufgabe“ legt sie direkt ins Backlog.":active?peopleOnly?"Lege eine Aufgabe für dich oder jemand anderen an.":"Lege eine Aufgabe für dich, einen KI-Mitarbeiter oder ein Team an.":"Erledigte und abgebrochene Aufgaben erscheinen hier."}{(search||selectedTags.length>0)&&<p><button className="secondary" onClick={()=>{setSearch("");setSelectedTags([]);}}>Filter zurücksetzen</button></p>}</div>}
  {calendar&&loaded&&<TaskCalendar stamp={stamp} load={readCalendar} filter={calendarFilter} assigneeName={assigneeName} mode={calMode} onMode={m=>{setCalMode(m);remember({calendar:m});}} onOpen={t=>void openTask(t)} onNew={newDisabled?undefined:day=>create(day)}/>}
  {board&&loaded&&<><div className="task-board-head"><span>Erledigt: letzte 7 Tage{!series&&boardRows.some(isRestingSeries)?" · "+boardRows.filter(isRestingSeries).length+(boardRows.filter(isRestingSeries).length===1?" ruhende Serie":" ruhende Serien")+" ausgeblendet":""}</span>{order&&Object.keys(order).length>0&&<button type="button" title="Eigene Reihenfolge aufheben und wieder nach Priorität und Termin sortieren" onClick={()=>confirmAction({title:"Automatisch sortieren?",description:"Deine eigene Reihenfolge wird in allen Spalten aufgehoben. Danach gilt wieder Priorität, dann Termin. Die Aufgaben selbst bleiben unverändert.",confirmLabel:"Automatisch sortieren",onConfirm:()=>{clear();saveOrder({reset:true});}})}>Automatisch sortieren</button>}<button type="button" onClick={()=>tab("backlog")}>Backlog ansehen{backlogCount?" ("+backlogCount+")":""} →</button></div>
   <TaskBoard key={scope} tasks={boardRows} order={order} onSort={sortCard} sprints={sprints} series={series} busy={busy} saving={saving} assigneeName={assigneeName} image={cardImage} startable={t=>!!directory&&assignmentAvailable(t,agents,teams,workflows)} sprintHref={sprintHref} onOpen={t=>void openTask(t)} onArchive={t=>void openTask(t,"archive")} onShowArchive={()=>tab("archive")} onStart={start} onMove={taskWork.run} onQuickAdd={quickAdd} handover={handover} animate={!dialogOpen}/></>}
  {board||calendar?null:active?<div className="task-grid">{visible.map(t=>{const human=t.assigneeType==="human",startable=!!directory&&assignmentAvailable(t,agents,teams,workflows);return <FocusCard key={t.id} task={t} cards name={assigneeName(t)} image={cardImage(t)} kind={t.assigneeType==="agent"&&t.teamContextId?"Teamkontext: "+contextName(t):undefined} sprint={sprints[t.id]} sprintHref={sprintHref(t)} reviewer={t.completionMode==="human"?(t.reviewing?"du":t.work?.reviewerName||"andere Person"):t.completionMode==="agent"?known.find(a=>a.id===t.reviewerId)?.name??"Nicht verfügbar":""} startable={startable} busy={busy} saving={saving(t)} animate={!dialogOpen} handover={handover} onOpen={()=>void openTask(t)} onStart={()=>start(t)} onMove={op=>taskWork.run(t,op)}
   extra={!human&&t.schedule&&<button type="button" role="switch" className="task-switch" aria-checked={!t.schedule.paused} aria-label={"Zeitsteuerung: "+t.title} title={!t.canManage?"Nur Leserechte":!canEditTask(t)?"Umschalten nur bei offenen oder wartenden Aufgaben":t.schedule.paused?"Zeitsteuerung pausiert – aktivieren":"Zeitsteuerung aktiv – pausieren"} disabled={busy||!t.canManage||!canEditTask(t)} onClick={()=>void toggleSchedule(t)}/>}
   menu={human?<MoveMenu task={t} busy={busy||saving(t)} onMove={op=>taskWork.run(t,op)} onDetails={()=>void openTask(t)} onArchive={t.canManage?()=>void openTask(t,"archive"):undefined}/>
    :<CardActionMenu task={t} startable={startable} busy={busy||saving(t)} onMove={op=>taskWork.run(t,op)} onDetails={()=>void openTask(t)} onComplete={()=>void mutate("complete",t)} onArchive={()=>void openTask(t,"archive")}/>}/>;})}</div>:visible.length>0&&<div className="task-archive">{visible.map(t=><div className="task-archive-row" key={t.id}>{t.assigneeType==="human"?<Person name={assigneeName(t)} image={personImage(t)}/>:<Avatar agent={t.assigneeType==="agent"?known.find(a=>a.id===t.assigneeId):undefined} name={assigneeName(t)} team={t.assigneeType==="team"} workflow={t.assigneeType==="workflow"}/>}<button className="task-card-link" onClick={()=>void openTask(t)}>{t.title}<small>{assigneeName(t)}{taskAccessEnabled?" · "+(t.mine?"Von dir":t.ownerName||"Auftraggeber unbekannt"):""}{t.tags.length?" · "+t.tags.join(" · "):""}</small></button><Status task={t}/><span className="task-date">{dateLabel(t.completedAt)}</span><button className="secondary" disabled={busy} onClick={()=>void openTask(t)}>Öffnen ›</button></div>)}</div>}
  {status==="archive"&&workspace&&archiveCursor.current&&<div className="task-more"><span className="task-muted">{visible.length} Aufgaben · geladener Ausschnitt</span><button className="secondary" disabled={busy} onClick={()=>void loadArchive()}>Ältere laden</button></div>}
  {!(status==="archive"&&workspace)&&cursor&&<div className="task-more"><span className="task-muted">{visible.length} Aufgaben · geladener Ausschnitt</span><button className="secondary" disabled={busy} onClick={()=>void load(true)}>Weitere Aufgaben laden</button></div>}
  {!dialogOpen&&taskWork.dialog}
  {confirmationDialog}
  {taskWindow}
 </section>;
}
