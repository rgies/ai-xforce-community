import {NextRequest,NextResponse} from "next/server";
import {getAuth} from "@/lib/auth";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig,type WorkforceConfig} from "@/lib/workforce-config";
import {taskCaller} from "@/lib/task-server";
import {TaskGatewayError} from "@/lib/task-gateway";
import {taskPeople} from "@/lib/task-people";
import {mayAssignTask} from "@/lib/task-access-policy";
import {isSystemHalted} from "@/lib/system-halt-server";
import {limitText,parseDraftAnswer,parseDraftRequest,safeBlock,type Assignee} from "@/lib/task-draft";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const BROKEN="Die KI ist gerade nicht erreichbar. Dein Text bleibt stehen, die Felder unten kannst du auch selbst ausfüllen.";
/** Höchstens ein Entwurf je Person gleichzeitig; ein Abbruch im Browser gibt den Platz sofort frei. */
const active=new Set<string>();
/** Bereitschaft der Workforce, je Verbindung kurz gemerkt: Ohne den n8n-Workflow bietet das Portal das KI-Feld nicht an. */
let ready:{url:string;until:number;value:boolean}|null=null;
async function post(config:WorkforceConfig,body:object,signal:AbortSignal):Promise<Response>{
 const url=new URL(config.directoryUrl);if(!url.pathname.endsWith("/directory"))throw Error("Ungültige Verzeichnis-URL.");
 url.pathname=url.pathname.slice(0,-"/directory".length)+"/task-draft";
 return fetch(url,{method:"POST",headers:{"X-Internal-Token":config.headerToken,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),cache:"no-store",redirect:"error",signal});
}
export async function GET(request:NextRequest){
 const blocked=await guardWorkforceRequest(request);if(blocked)return blocked;
 const config=readWorkforceConfig();if(!config)return reply({version:1,available:false});
 if(!ready||ready.url!==config.directoryUrl||ready.until<Date.now()){
  let value=false;try{const r=await post(config,{version:1,check:true},AbortSignal.timeout(8000)),d=r.ok?await r.json():null;value=d?.version===1&&d.ready===true;}catch{/* nicht verfügbar */}
  ready={url:config.directoryUrl,until:Date.now()+(value?600_000:60_000),value};
 }
 return reply({version:1,available:ready.value});
}
export async function POST(request:NextRequest){
 const blocked=await guardWorkforceRequest(request,{write:true});if(blocked)return blocked;
 let user="";
 try{
  const raw=await request.text();if(raw.length>64000)return reply({error:"Anfrage zu groß."},413);
  let input;try{input=parseDraftRequest(JSON.parse(raw));}catch(e){return reply({error:e instanceof Error&&!(e instanceof SyntaxError)?e.message:"Ungültige Anfrage."},400);}
  const session=await getAuth().api.getSession({headers:request.headers});if(!session)return reply({error:"Anmeldung erforderlich."},401);
  const config=readWorkforceConfig();if(!config)return reply({error:"AI-Workforce nicht verbunden."},503);
  if(await isSystemHalted())return reply({error:"Die AI-Workforce ist angehalten (Not-Aus). Von Hand anlegen geht weiterhin."},423);
  if(active.has(session.user.id))return reply({error:"Ein Entwurf entsteht gerade schon."},409);
  user=session.user.id;active.add(user);
  const {admin,directory,scoped,access,actor,userContext}=await taskCaller(session.user,config);
  if(!scoped||!directory||!access)return reply({error:"KI-Entwürfe werden von dieser Workforce noch nicht unterstützt."},409);
  // Kandidaten nur, wem diese Person die Aufgabe auch von Hand geben könnte; dieselbe Regel wie beim Anlegen.
  const live=directory.agents.map(a=>a.id),may=(type:"agent"|"team",id:string)=>mayAssignTask(actor,{assigneeType:type,assigneeId:id,teamContextId:""},live,access.teams);
  const people=await taskPeople({id:session.user.id,admin},config.directoryUrl),candidates={agents:live.filter(id=>may("agent",id)).slice(0,200).map(id=>({id})),teams:access.teams.filter(t=>may("team",t.id)).slice(0,200).map(t=>({id:t.id})),people:people.slice(0,200).map(p=>({id:p.id,name:p.name,self:p.self}))};
  const allowed=(a:Assignee)=>(a.type==="human"?candidates.people:a.type==="team"?candidates.teams:candidates.agents).some(x=>x.id===a.id);
  const response=await post(config,{version:1,userContext:{personId:userContext.personId,role:userContext.role},...input,candidates},AbortSignal.any([request.signal,AbortSignal.timeout(90_000)]));
  if(response.status===429)return reply({error:limitText(safeBlock((await response.json().catch(()=>null))?.block)),limited:true},429);
  if(response.status===404){ready=null;return reply({error:"KI-Entwürfe sind in dieser AI-Workforce nicht verfügbar. Die Felder unten kannst du selbst ausfüllen."},404);}
  if(!response.ok)return reply({error:BROKEN},502);
  return reply({version:1,...parseDraftAnswer(await response.json(),allowed)});
 }catch(e){return e instanceof TaskGatewayError?reply({error:e.message},e.status):reply({error:BROKEN},502);}
 finally{if(user)active.delete(user);}
}
