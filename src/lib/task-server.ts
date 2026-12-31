import {createHash} from "node:crypto";
import {isAdministrator} from "@/lib/agent-access-policy";
import {getDirectoryAccess} from "@/lib/agent-access";
import {contextEmail} from "@/lib/agent-mail";
import {taskTeamGrants,validTaskProjection,type TaskAccessActor} from "@/lib/task-access-policy";
import {parseTaskRow,type Task} from "@/lib/task-contract";
import {postTaskRequest,TaskGatewayError} from "@/lib/task-gateway";
import {createWorkforceGateway} from "@/lib/workforce-gateway";
import {readWorkforceConfig,type WorkforceConfig} from "@/lib/workforce-config";
type User={id:string;name:string;email?:string|null;role?:string|null};
/** Identität und Teamfreigaben eines angemeldeten Menschen für die Tasks API: nur aus Sitzung und Verzeichnis, nie aus der Anfrage. Ohne Zugriff auf Aufgaben endet jede Anfrage hier mit 403. */
export async function taskCaller(user:User,config:WorkforceConfig){
 const admin=isAdministrator(user.role);
 const userContext={personId:"portal:"+createHash("sha256").update(user.id).digest("hex").slice(0,40),displayName:user.name.replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120)||"Benutzer",role:admin?"admin" as const:"user" as const,type:"human",channel:"PortalChat",...contextEmail(user.email??"")};
 // A legacy facade is admin-only and owner-isolated. Normal users require a confirmed capability.
 const directory=await createWorkforceGateway(config).getDirectory().catch(()=>null),scoped=directory?.taskAccessVersion===1;
 const access=scoped&&directory?await getDirectoryAccess(user.id,user.role,config.directoryUrl,directory.agents.map(a=>a.id)):null;
 const level=admin?"team":access?.taskLevel??"none";if(access&&level==="none")throw new TaskGatewayError(403,"Aufgaben sind für dich nicht freigegeben.");
 const actor:TaskAccessActor={personId:userContext.personId,role:userContext.role,teamIds:admin?[]:taskTeamGrants(level,access?.teams.map(t=>t.id)??[])};
 return {admin,level,directory,scoped,access,actor,userContext,base:scoped?{taskAccess:{version:1,source:"portal",teamIds:actor.teamIds},workspaceVersion:2,workspaceMinor:1}:{}};
}
export type TaskCaller=Awaited<ReturnType<typeof taskCaller>>;
/** Angaben zu einer Aufgabe für ein Plugin, frisch gelesen und nur, wenn dieser Benutzer sie sehen darf. Aus dem Browser kommt allein die Nummer. */
export async function taskReceipt(user:User,id:number):Promise<Record<string,string>>{
 const config=readWorkforceConfig();if(!config)throw new TaskGatewayError(503,"AI-Workforce nicht verbunden.");
 const caller=await taskCaller(user,config),task=await taskRequest(config,caller,{action:"detail",id});if(task.id!==id)throw Error("Aufgaben-ID stimmt nicht überein.");
 const name=task.assigneeType==="human"?task.work?.assigneeName:task.assigneeType==="agent"?caller.directory?.agents.find(a=>a.id===task.assigneeId)?.name:task.assigneeType==="team"?caller.access?.teams.find(t=>t.id===task.assigneeId)?.name:"Workflow";
 return {task:String(id),title:task.title,assignee:name||"KI-Mitarbeiter",kind:task.assigneeType,status:task.status,result:task.result.slice(0,20000)};
}
/** Eine Aufgabe mit bestätigten Rechten; die Tasks API entscheidet, das Portal prüft die Projektion gegen. */
export async function taskRequest(config:WorkforceConfig,caller:TaskCaller,payload:Record<string,unknown>):Promise<Task>{
 const value=await postTaskRequest(config,{...payload,userContext:caller.userContext,...caller.base}) as {version?:unknown;task?:unknown}|null;
 if(value?.version!==1)throw Error("Ungültige API-Antwort.");
 const task=parseTaskRow(value.task,false,caller.scoped);
 if(caller.scoped&&!validTaskProjection(caller.actor,task))throw Error("Aufgabenberechtigungen stimmen nicht überein.");
 return task;
}
