import {NextRequest,NextResponse} from "next/server";
import {randomUUID} from "node:crypto";
import {getAuth} from "@/lib/auth";
import {isAdministrator} from "@/lib/agent-access-policy";
import {taskCaller} from "@/lib/task-server";
import {removeTaskFiles} from "@/lib/smart-file-gateway";
import {mayAssignTask,validTaskProjection} from "@/lib/task-access-policy";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig} from "@/lib/workforce-config";
import {readPersonalProfile} from "@/lib/profile-store";
import {toPersonalContext} from "@/lib/personal-context";
import {postTaskRequest,TaskGatewayError} from "@/lib/task-gateway";
import {AGENT_TASK_TOO_LONG,agentTaskTooLong,parseTaskDraft,parseTaskList,parseTaskRow,parseTaskDeletion,parseTaskReview,parseTaskWorkflowDirectory,parseTaskWork,parseCalendarRange,parseTaskCalendar,validTaskId,type TaskCalendar,type TaskPerson} from "@/lib/task-contract";
import {parseTaskSprint} from "@/lib/sprint-policy";
import {taskPeople} from "@/lib/task-people";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const actions=["list","detail","create","edit","complete","cancel","reopen","delete","start","teamStatus","workflowDirectory","people","work","rate","calendar"];
const CALENDAR_PAGES=5;
export async function POST(request:NextRequest){
 const blocked=await guardWorkforceRequest(request,{write:true});if(blocked)return blocked;
 try{
  if(Number(request.headers.get("content-length")||0)>64000)return reply({error:"Anfrage zu groß."},413);
  const raw=await request.text();if(raw.length>64000)return reply({error:"Anfrage zu groß."},413);
  const b:unknown=JSON.parse(raw);
  if(!b||typeof b!=="object"||Array.isArray(b))return reply({error:"Ungültige Anfrage."},400);
  const body=b as Record<string,unknown>,action=body.action;
  if(typeof action!=="string"||!actions.includes(action))return reply({error:"Ungültige Aktion."},400);
  const session=await getAuth().api.getSession({headers:request.headers});
  if(!session)return reply({error:"Anmeldung erforderlich."},401);
  const admin=isAdministrator(session.user.role);
  if(action==="delete"&&!admin)return reply({error:"Administratorrechte erforderlich."},403);
  if(action==="workflowDirectory"&&!admin)return reply({error:"Administratorrechte erforderlich."},403);
  const config=readWorkforceConfig();if(!config)return reply({error:"AI-Workforce nicht verbunden."},503);
  const userId=session.user.id;
  const caller=await taskCaller(session.user,config),{directory,scoped,access,actor}=caller;
  const userContext={...caller.userContext,...(["create","edit","start"].includes(action)?{personalContext:toPersonalContext(await readPersonalProfile(userId,session.user.name))}:{})};
  if(!scoped&&!admin)return reply({error:"Aufgabenberechtigungen werden von dieser Workforce noch nicht unterstützt."},409);
  if(action==="start"&&caller.level!=="team")return reply({error:"Aufträge an KI-Mitarbeiter und KI-Teams sind für dich nicht freigegeben."},403);
  if(action==="workflowDirectory"&&!scoped)return reply({error:"Workflow-Aufgaben werden von dieser Workforce noch nicht unterstützt."},409);
  const payload:Record<string,unknown>={action,userContext,...caller.base};
  let directoryPeople:TaskPerson[]|null=null;
  const people=async()=>directoryPeople??=await taskPeople({id:userId,admin},config.directoryUrl);
  if(action==="people")return reply({version:1,people:scoped?await people():[]});
  if(action==="calendar"){
    if(!scoped)return reply({error:"Der Kalender wird von dieser Workforce noch nicht unterstützt."},409);
    let range;try{range=parseCalendarRange(body);}catch{return reply({error:"Ungültiger Zeitraum: höchstens 93 Tage."},400);}
    const all:TaskCalendar={events:[],tasks:[],nextCursor:null};
    for(let page=0;page<CALENDAR_PAGES;page++){
      const part=parseTaskCalendar(await postTaskRequest(config,{...payload,...range,...(all.nextCursor?{cursor:all.nextCursor}:{})}));
      if(!part.tasks.every(t=>validTaskProjection(actor,t)))throw Error("Aufgabenberechtigungen stimmen nicht überein.");
      all.events.push(...part.events);all.tasks.push(...part.tasks);all.nextCursor=part.nextCursor;if(!all.nextCursor)break;
    }
    return reply({version:1,calendar:all});
  }
  if(action==="list"&&body.view!==undefined){if(body.view!=="board"&&body.view!=="archive")return reply({error:"Ungültige Ansicht."},400);if(scoped)payload.view=body.view==="board"?"active":"archive";}
  if(action==="work"){if(!scoped)return reply({error:"Aufgaben für Menschen werden von dieser Workforce noch nicht unterstützt."},409);try{Object.assign(payload,parseTaskWork(body.work));}catch{return reply({error:"Ungültige Aufgabenaktion."},400);}
    if(payload.resolverId){const person=(await people()).find(p=>p.id===payload.resolverId);if(!person)return reply({error:"Diese Person ist nicht verfügbar oder nicht in einem deiner Teams."},403);payload.resolverName=person.name;}}
  if(action==="list"&&body.cursor!==undefined&&body.cursor!==null){if(!validTaskId(body.cursor))return reply({error:"Ungültiger Cursor."},400);payload.cursor=body.cursor;}
  if(!["list","create","workflowDirectory"].includes(action)){
    if(!validTaskId(body.id)||(action!=="detail"&&!validTaskId(body.revision)))return reply({error:"Aufgaben-ID oder Revision fehlt."},400);
    payload.id=body.id;if(action!=="detail")payload.revision=body.revision;
  }
  if(action==="create"||action==="edit"){try{const task=parseTaskDraft(body.task);if(agentTaskTooLong(task))return reply({error:AGENT_TASK_TOO_LONG},400);if(task.assigneeType==="workflow"&&(!admin||!scoped))return reply({error:"Workflow-Aufgaben erfordern Administratorrechte und eine kompatible Workforce."},403);if(scoped&&directory&&access&&!mayAssignTask(actor,task,directory.agents.map(a=>a.id),access.teams))return reply({error:"KI-Mitarbeiter, Team oder Prüfer nicht verfügbar oder nicht freigegeben."},403);payload.task=task;
    // Zuständige Personen nur aus dem Benutzerverzeichnis; beim Bearbeiten darf die bisherige Person bleiben, das prüft n8n.
    if(task.assigneeType==="human"){if(!scoped)return reply({error:"Aufgaben für Menschen werden von dieser Workforce noch nicht unterstützt."},409);const person=(await people()).find(p=>p.id===task.assigneeId);if(!person&&action==="create")return reply({error:"Diese Person ist nicht verfügbar oder nicht in einem deiner Teams."},403);if(person)payload.assigneeName=person.name;}
    if(task.completionMode==="human"){if(!scoped)return reply({error:"Die Abnahme durch eine andere Person wird von dieser Workforce noch nicht unterstützt."},409);const person=(await people()).find(p=>p.id===task.reviewerId);if(!person&&action==="create")return reply({error:"Diese Person ist als Prüfer nicht verfügbar oder nicht in einem deiner Teams."},403);if(person)payload.reviewerName=person.name;}
    if(body.scheduleVersion===3||task.assigneeType==="human"||task.schedule?.frequency==="monthlyWeekday"||task.schedule?.interval!==undefined||task.schedule?.weekdays!==undefined)payload.action=action==="create"?"createV3":"editV3";else if(task.triggerType!=="manual"||task.completionMode!=="review")payload.action=action==="create"?"createV2":"editV2";}catch{return reply({error:"Aufgabenfelder oder Zuordnung ungültig."},400);}}
  if(action==="complete"&&body.review!==undefined){try{const review=parseTaskReview(body.review);if(review)payload.review=review;}catch{return reply({error:"Ungültige Bewertung."},400);}}
  if(action==="rate"){
    if(!scoped)return reply({error:"Nachträgliche Bewertungen werden von dieser Workforce noch nicht unterstützt."},409);
    if(typeof body.runId!=="string"||!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(body.runId))return reply({error:"Ungültiger Lauf."},400);
    try{const review=parseTaskReview(body.review);if(!review)return reply({error:"Bitte eine Stufe wählen oder einen Satz schreiben."},400);payload.review=review;payload.runId=body.runId;}catch{return reply({error:"Ungültige Bewertung."},400);}
  }
  if(action==="start")payload.runId=randomUUID();
  // Übersicht: alle aktiven Aufträge und was in den letzten 7 Tagen erledigt wurde; das Archiv lädt erst auf Wunsch.
  const recent=action==="list"&&body.view==="board"&&scoped&&!payload.cursor?postTaskRequest(config,{...payload,view:"recent"}).catch(()=>null):null;
  const value=await postTaskRequest(config,payload);
  if(action==="workflowDirectory")return reply({version:1,workflowTasksAvailable:true,workflows:parseTaskWorkflowDirectory(value)});
  if(action==="list"){const list=parseTaskList(value,scoped),done=recent&&list.workspaceAvailable?await recent:null;if(done){const known=new Set(list.tasks.map(t=>t.id));list.tasks.push(...parseTaskList(done,scoped).tasks.filter(t=>!known.has(t.id)));}if(scoped&&(!list.tasks.every(t=>validTaskProjection(actor,t))||(!admin&&(list.permanentDeleteAvailable||list.workflowTasksAvailable))))throw Error("Aufgabenberechtigungen stimmen nicht überein.");return reply({version:1,...list});}
  if(action==="delete"){const deletedId=parseTaskDeletion(value,payload.id as number);
    // Dateien gehören zur Aufgabe; scheitert das Aufräumen, bleiben sie ohne Aufgabe unerreichbar.
    if(scoped)await removeTaskFiles(config,deletedId).catch(()=>{});return reply({version:1,deletedId});}
  if(!value||typeof value!=="object"||(value as {version?:unknown}).version!==1)throw Error("Ungültige API-Antwort.");
  const data=value as {task?:unknown;sprint?:unknown};const task=parseTaskRow(data.task,false,scoped);
  // Wer nur die Blockade lösen sollte, verliert danach den Zugriff.
  if(action==="work"&&payload.op==="resolve"&&task.id===payload.id&&!validTaskProjection(actor,task))return reply({version:1,releasedId:task.id});
  if(scoped&&(!validTaskProjection(actor,task)||(action!=="detail"&&!(action==="work"?task.work:task.canManage||action==="complete"&&task.reviewing))))throw Error("Aufgabenberechtigungen stimmen nicht überein.");
  if(action!=="create"&&task.id!==payload.id)throw Error("Aufgaben-ID stimmt nicht überein.");
  if(action==="start"&&(task.runId!==payload.runId||task.status!=="running"))throw Error("Start nicht bestätigt.");
  return reply({version:1,task,...(action==="teamStatus"?{sprint:parseTaskSprint(data.sprint)}:{})},action==="start"?202:200);
 }catch(e){if(e instanceof SyntaxError)return reply({error:"Ungültige Anfrage."},400);if(e instanceof TaskGatewayError)return reply({error:e.message},e.status);return reply({error:"Aufgaben-Anfrage nicht bestätigt. Bitte Status prüfen und nicht blind erneut senden."},502);}
}
