import {NextRequest,NextResponse} from "next/server";
import {getAuth} from "@/lib/auth";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {profilePlugins} from "@/lib/plugin-access";
import {parsePluginAction,parsePluginPage,PLUGIN_ID} from "@/lib/plugins";
import {callPluginFacade,pluginDocument,PluginFacadeError} from "@/lib/plugins-facade";
import {portalPersonId} from "@/lib/sprint-server";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const fail=(e:unknown)=>e instanceof PluginFacadeError?reply({error:e.message},e.status===207?502:e.status):reply({error:"Seite nicht verfügbar."},502);
type Params={params:Promise<{id:string}>};

/** Reiter eines Plugins im Profil. Die Person kommt allein aus der Anmeldung: Niemand, auch kein Administrator, öffnet die Seite eines anderen. */
async function resolve(request:NextRequest,{params}:Params,write:boolean){
  const blocked=await guardWorkforceRequest(request,{write});if(blocked)return blocked;
  const session=await getAuth().api.getSession({headers:request.headers});if(!session)return reply({error:"Anmeldung erforderlich."},401);
  const {id}=await params;
  if(!PLUGIN_ID.test(id)||!(await profilePlugins()).some(p=>p.id===id))return reply({error:"Seite nicht verfügbar."},404);
  const name=session.user.name.replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120)||"Benutzer";
  return {id,name,context:{profile:true,viewer:{personId:portalPersonId(session.user.id),name}}};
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

/** Aktion: nur, was die eigene Seite gerade anbietet. Werte (auch Passwörter) gehen nur an n8n, nie in Portal-Daten oder Logs. */
export async function POST(request:NextRequest,context:Params){
  try{
    const r=await resolve(request,context,true);if(r instanceof NextResponse)return r;
    const raw=await request.text();if(raw.length>80000)return reply({error:"Anfrage zu groß."},413);
    let body:unknown=null;try{body=JSON.parse(raw);}catch{body=null;}
    const action=parsePluginAction(body,await describe(r.id,r.context));
    if(!action||action.action==="describe")return reply({error:"Diese Aktion ist hier nicht (mehr) möglich. Bitte die Seite neu öffnen."},409);
    const {view,...call}=action,result=await callPluginFacade("plugin/"+r.id,{...call,...r.context,actor:r.name},60000) as {message?:unknown}|null;
    if(view)return reply({version:1,document:pluginDocument(result)});
    const message=typeof result?.message==="string"?result.message.slice(0,300):"Erledigt.";
    return reply({version:1,message,page:await describe(r.id,r.context)});
  }catch(e){return fail(e);}
}
