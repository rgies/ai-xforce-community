import {NextRequest,NextResponse} from "next/server";
import {getAuth} from "@/lib/auth";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {pluginPageAccess} from "@/lib/plugin-access";
import {ITEM_ID,parsePluginAction,parsePluginPage,parsePluginTarget} from "@/lib/plugins";
import {callPluginFacade,pluginDocument,PluginFacadeError} from "@/lib/plugins-facade";
import {portalPersonId} from "@/lib/sprint-server";
import {TaskGatewayError} from "@/lib/task-gateway";
import {taskReceipt} from "@/lib/task-server";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const fail=(e:unknown)=>e instanceof PluginFacadeError?reply({error:e.message},e.status===207?502:e.status):e instanceof TaskGatewayError?reply({error:e.message},e.status):reply({error:"Seite nicht verfügbar."},502);
type Params={params:Promise<{id:string;page:string}>};

/** Seite, Eintrag und geprüfter Betrachter. Person und Stufe bestimmt allein der Portalserver; das Plugin bietet danach nur erlaubte Aktionen an. */
async function resolve(request:NextRequest,{params}:Params,write:boolean){
  const blocked=await guardWorkforceRequest(request,{write});if(blocked)return blocked;
  const session=await getAuth().api.getSession({headers:request.headers});if(!session)return reply({error:"Anmeldung erforderlich."},401);
  const {id,page}=await params,item=request.nextUrl.searchParams.get("item");
  if(item!==null&&!ITEM_ID.test(item))return reply({error:"Ungültiger Eintrag."},400);
  const access=await pluginPageAccess(session.user.id,session.user.role,id,page);
  // Fehlendes Recht und unbekannte Seite sind nicht unterscheidbar.
  if(!access)return reply({error:"Seite nicht verfügbar oder keine Berechtigung."},404);
  const name=session.user.name.replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120)||"Benutzer";
  return {id,name,user:session.user,context:{page,...(item?{item}:{}),viewer:{personId:portalPersonId(session.user.id),name,level:access.level}}};
}
async function describe(id:string,context:object){
  const page=parsePluginPage(await callPluginFacade("plugin/"+id,{action:"describe",...context},30000));
  if(!page)throw new PluginFacadeError(502,"Das Plugin liefert keine gültige Seite.");
  return page;
}

export async function GET(request:NextRequest,context:Params){
  try{
    const r=await resolve(request,context,false);if(r instanceof NextResponse)return r;
    return reply({version:1,page:await describe(r.id,r.context)});
  }catch(e){return fail(e);}
}

/** Aktion: nur, was die Seite diesem Benutzer gerade selbst anbietet. Werte gehen nur an n8n, nie in Portal-Daten oder Logs. */
export async function POST(request:NextRequest,context:Params){
  try{
    const r=await resolve(request,context,true);if(r instanceof NextResponse)return r;
    const raw=await request.text();if(raw.length>80000)return reply({error:"Anfrage zu groß."},413);
    let body:unknown=null;try{body=JSON.parse(raw);}catch{body=null;}
    const action=parsePluginAction(body,await describe(r.id,r.context));
    if(!action||action.action==="describe")return reply({error:"Diese Aktion ist hier nicht (mehr) möglich. Bitte die Seite neu öffnen."},409);
    // Titel, Zuständige und Ergebnis einer Aufgabe kommen aus der Tasks API, nie aus dem Browser.
    const {task,view,...call}=action,values=task===undefined?{}:{values:await taskReceipt(r.user,task)};
    const result=await callPluginFacade("plugin/"+r.id,{...call,...values,...r.context,actor:r.name},60000) as {message?:unknown;open?:unknown}|null;
    if(view)return reply({version:1,document:pluginDocument(result)});
    const message=typeof result?.message==="string"?result.message.slice(0,300):"Erledigt.",open=parsePluginTarget(result?.open);
    // Das Plugin kann nach der Aktion auf einen anderen Eintrag führen, etwa nach dem Anlegen oder Löschen.
    return reply({version:1,message,...(open?{open}:{page:await describe(r.id,r.context)})});
  }catch(e){return fail(e);}
}
