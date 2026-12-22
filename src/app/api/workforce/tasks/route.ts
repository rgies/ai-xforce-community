import {NextRequest,NextResponse} from "next/server";
import {createHash,randomUUID} from "node:crypto";
import { contextEmail } from "@/lib/agent-mail";
import {getAuth} from "@/lib/auth";
import {isAdministrator} from "@/lib/agent-access-policy";
import {createWorkforceGateway} from "@/lib/workforce-gateway";
import {getDirectoryAccess} from "@/lib/agent-access";
import {mayAssignTask,validTaskProjection,type TaskAccessActor} from "@/lib/task-access-policy";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig} from "@/lib/workforce-config";
import {readPersonalProfile} from "@/lib/profile-store";
import {toPersonalContext} from "@/lib/personal-context";
import {postTaskRequest,TaskGatewayError} from "@/lib/task-gateway";
import {parseTaskDraft,parseTaskList,parseTaskRow,parseTaskDeletion,parseTaskReview,parseTaskWorkflowDirectory,validTaskId} from "@/lib/task-contract";
import {parseTeamResponse} from "@/lib/team-contract";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const actions=["list","detail","create","edit","complete","cancel","reopen","delete","start","teamStatus","approve","workflowDirectory"];
export async function POST(request:NextRequest){
 const blocked=await guardWorkforceRequest(request,{write:true});if(blocked)return blocked;
 try{
  if(Number(request.headers.get("content-length")||0)>20000)return reply({error:"Anfrage zu groß."},413);
  const raw=await request.text();if(raw.length>20000)return reply({error:"Anfrage zu groß."},413);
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
  const userContext={personId:"portal:"+createHash("sha256").update(userId).digest("hex").slice(0,40),displayName:session.user.name.replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120)||"Benutzer",role:admin?"admin" as const:"user" as const,type:"human",channel:"PortalChat",...contextEmail(session.user.email),...(["create","edit","start","approve"].includes(action)?{personalContext:toPersonalContext(await readPersonalProfile(userId,session.user.name))}:{})};
  // A legacy facade is admin-only and owner-isolated. Normal users require a confirmed capability.
  const directory=await createWorkforceGateway(config).getDirectory().catch(()=>null);
  const scoped=directory?.taskAccessVersion===1;
  if(!scoped&&!admin)return reply({error:"Auftragsberechtigungen werden von dieser Workforce noch nicht unterstützt."},409);
  if(action==="workflowDirectory"&&!scoped)return reply({error:"Workflow-Aufträge werden von dieser Workforce noch nicht unterstützt."},409);
  const access=scoped&&directory?await getDirectoryAccess(userId,session.user.role,config.directoryUrl,directory.agents.map(a=>a.id)):null;
  const actor:TaskAccessActor={personId:userContext.personId,role:userContext.role,teamIds:admin?[]:access?.teams.map(t=>t.id)??[]};
  const payload:Record<string,unknown>={action,userContext,...(scoped?{taskAccess:{version:1,source:"portal",teamIds:actor.teamIds}}:{})};
  if(action==="list"&&body.cursor!==undefined&&body.cursor!==null){if(!validTaskId(body.cursor))return reply({error:"Ungültiger Cursor."},400);payload.cursor=body.cursor;}
  if(!["list","create","workflowDirectory"].includes(action)){
    if(!validTaskId(body.id)||(action!=="detail"&&!validTaskId(body.revision)))return reply({error:"Auftrags-ID oder Revision fehlt."},400);
    payload.id=body.id;if(action!=="detail")payload.revision=body.revision;
  }
  if(action==="create"||action==="edit"){try{const task=parseTaskDraft(body.task);if(task.assigneeType==="workflow"&&(!admin||!scoped))return reply({error:"Workflow-Aufträge erfordern Administratorrechte und eine kompatible Workforce."},403);if(scoped&&directory&&access&&!mayAssignTask(actor,task,directory.agents.map(a=>a.id),access.teams))return reply({error:"KI-Mitarbeiter, Team oder Prüfer nicht verfügbar oder nicht freigegeben."},403);payload.task=task;if(body.scheduleVersion===3||task.schedule?.frequency==="monthlyWeekday"||task.schedule?.interval!==undefined||task.schedule?.weekdays!==undefined)payload.action=action==="create"?"createV3":"editV3";else if(task.triggerType!=="manual"||task.completionMode!=="review")payload.action=action==="create"?"createV2":"editV2";}catch{return reply({error:"Auftragsfelder oder Zuordnung ungültig."},400);}}
  if(action==="complete"&&body.review!==undefined){try{const review=parseTaskReview(body.review);if(review)payload.review=review;}catch{return reply({error:"Ungültige Bewertung."},400);}}
  if(action==="start")payload.runId=randomUUID();
  if(action==="approve"){if(!validTaskId(body.planRevision))return reply({error:"Planversion fehlt."},400);payload.planRevision=body.planRevision;}
  const value=await postTaskRequest(config,payload);
  if(action==="workflowDirectory")return reply({version:1,workflowTasksAvailable:true,workflows:parseTaskWorkflowDirectory(value)});
  if(action==="list"){const list=parseTaskList(value,scoped);if(scoped&&(!list.tasks.every(t=>validTaskProjection(actor,t))||(!admin&&(list.permanentDeleteAvailable||list.workflowTasksAvailable))))throw Error("Auftragsberechtigungen stimmen nicht überein.");return reply({version:1,...list});}
  if(action==="delete")return reply({version:1,deletedId:parseTaskDeletion(value,payload.id as number)});
  if(!value||typeof value!=="object"||(value as {version?:unknown}).version!==1)throw Error("Ungültige API-Antwort.");
  const data=value as {task?:unknown;run?:unknown};const task=parseTaskRow(data.task,false,scoped);
  if(scoped&&(!validTaskProjection(actor,task)||(action!=="detail"&&!task.canManage)))throw Error("Auftragsberechtigungen stimmen nicht überein.");
  if(action!=="create"&&task.id!==payload.id)throw Error("Auftrags-ID stimmt nicht überein.");
  if(action==="start"&&(task.runId!==payload.runId||task.status!=="running"))throw Error("Start nicht bestätigt.");
  if(action==="approve"&&task.status!=="running")throw Error("Freigabe nicht bestätigt.");
  const run=action==="teamStatus"?parseTeamResponse({version:1,run:data.run}):null;
  if(run&&(run.planId!==task.runId||run.teamId!==task.assigneeId))throw Error("Teamlauf stimmt nicht überein.");
  return reply({version:1,task,...(action==="teamStatus"?{run}:{})},["start","approve"].includes(action)?202:200);
 }catch(e){if(e instanceof SyntaxError)return reply({error:"Ungültige Anfrage."},400);if(e instanceof TaskGatewayError)return reply({error:e.message},e.status);return reply({error:"Auftrags-Anfrage nicht bestätigt. Bitte Status prüfen und nicht blind erneut senden."},502);}
}
