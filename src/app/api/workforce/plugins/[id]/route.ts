import {NextRequest,NextResponse} from "next/server";
import {getAuth} from "@/lib/auth";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {parsePluginAction,parsePluginPage,PLUGIN_ID} from "@/lib/plugins";
import {callPluginFacade,pluginDocument,PluginFacadeError} from "@/lib/plugins-facade";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const fail=(e:unknown)=>e instanceof PluginFacadeError?reply({error:e.message},e.status===207?502:e.status):reply({error:"Plugin-Seite nicht verfügbar."},502);

async function describe(id:string){
  const page=parsePluginPage(await callPluginFacade("plugin/"+id,{action:"describe"},30000));
  if(!page)throw new PluginFacadeError(502,"Das Plugin liefert keine gültige Seite.");
  return page;
}

/** Inhalt der Plugin-Seite: liefert das Plugin selbst (Statusliste, Formular, Zeilenliste). */
export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  const blocked=await guardWorkforceRequest(request,{admin:true,system:true});if(blocked)return blocked;
  const {id}=await params;if(!PLUGIN_ID.test(id))return reply({error:"Ungültige Plugin-ID."},400);
  try{return reply({version:1,page:await describe(id)});}catch(e){return fail(e);}
}

/** Aktion auf der Plugin-Seite: nur Aktionen, die die aktuelle Seite anbietet. Werte (auch Schlüsseldateien) gehen nur an n8n, nie in Portal-Daten oder Logs. */
export async function POST(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  const blocked=await guardWorkforceRequest(request,{admin:true,system:true,write:true});if(blocked)return blocked;
  const {id}=await params;if(!PLUGIN_ID.test(id))return reply({error:"Ungültige Plugin-ID."},400);
  try{
    const raw=await request.text();if(raw.length>80000)return reply({error:"Anfrage zu groß."},413);
    let body:unknown=null;try{body=JSON.parse(raw);}catch{body=null;}
    const action=parsePluginAction(body,await describe(id));
    if(!action||action.action==="describe")return reply({error:"Ungültige Aktion."},400);
    const session=await getAuth().api.getSession({headers:request.headers});
    const actor=(session?.user.name??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120)||"Administrator";
    const {view,...call}=action,result=await callPluginFacade("plugin/"+id,{...call,actor},60000) as {message?:unknown}|null;
    if(view)return reply({version:1,document:pluginDocument(result)});
    const message=typeof result?.message==="string"?result.message.slice(0,300):"Erledigt.";
    return reply({version:1,message,page:await describe(id)});
  }catch(e){return fail(e);}
}
