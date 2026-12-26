import {NextRequest,NextResponse} from "next/server";
import {getAuth} from "@/lib/auth";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {parseInstalledPlugins,parsePluginCatalog,parsePluginRequest} from "@/lib/plugins";
import {callPluginFacade,PluginFacadeError,readInstalledPluginCount} from "@/lib/plugins-facade";
import {checkPortalLimit} from "@/lib/portal-limits";
import {clearPluginAccess,directoryScope} from "@/lib/agent-access";
import {rememberPluginIcons,rememberPlugins} from "@/lib/plugin-access";
import {readWorkforceConfig} from "@/lib/workforce-config";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const fail=(e:unknown)=>e instanceof PluginFacadeError?reply({error:e.message,details:e.details},e.status===207?502:e.status):reply({error:"Plugins nicht verfügbar."},502);

/** Installierte Plugins und Katalog. Ist der Katalog nicht erreichbar, bleibt die Liste der installierten Plugins nutzbar. */
async function overview(){
  const [installed,catalog]=await Promise.allSettled([callPluginFacade("plugins",{action:"list"}),callPluginFacade("plugins",{action:"catalog"},20000)]);
  if(installed.status==="rejected")throw installed.reason;
  const plugins=parseInstalledPlugins(installed.value);if(!plugins)throw new PluginFacadeError(502,"Ungültige Antwort der Workforce.");
  rememberPlugins(plugins);
  const parsed=catalog.status==="fulfilled"?parsePluginCatalog(catalog.value):null;
  if(parsed)rememberPluginIcons(parsed);
  const catalogError=catalog.status==="rejected"?(catalog.reason instanceof PluginFacadeError?catalog.reason.message:"Plugin-Katalog nicht erreichbar."):parsed?null:"Ungültige Antwort des Katalogs.";
  return {version:1,installed:plugins,catalog:parsed??[],catalogError};
}

export async function GET(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{admin:true,system:true});if(blocked)return blocked;
  try{return reply(await overview());}catch(e){return fail(e);}
}

export async function POST(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{admin:true,system:true,write:true});if(blocked)return blocked;
  try{
    const raw=await request.text();if(raw.length>500)return reply({error:"Anfrage zu groß."},413);
    let req=null;try{req=parsePluginRequest(JSON.parse(raw));}catch{req=null;}
    if(!req)return reply({error:"Ungültige Anfrage."},400);
    const session=await getAuth().api.getSession({headers:request.headers});
    const actor=(session?.user.name??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120)||"Administrator";
    // Limit „Plugins“ nur vor einer Neuinstallation; Update, Reparatur und Rückfall ändern die Anzahl nicht.
    if(req.action==="install"){const limit=await checkPortalLimit("plugins",await readInstalledPluginCount());if(limit)return reply({error:limit},409);}
    // Installieren kann einige Minuten dauern (Anlegen, Veröffentlichen, Agent Tools); nie automatisch wiederholen.
    try{await callPluginFacade("plugins",{...req,actor},req.action==="remove"?120000:290000);}
    catch(e){
      // Gescheitertes Update oder gescheiterter Rückfall: die installierte Version sofort und genau einmal neu einspielen.
      if(!(e instanceof PluginFacadeError)||!e.repair)throw e;
      let restored=false;try{await callPluginFacade("plugins",{action:"repair",pluginId:req.pluginId,actor},290000);restored=true;}catch{restored=false;}
      throw new PluginFacadeError(502,e.message.replace(/ Die bisherige Version wird wiederhergestellt\.$/,"")+(restored?" Die bisherige Version ist wiederhergestellt.":" Wiederherstellen fehlgeschlagen; bitte „Reparieren“ wählen."),e.details);
    }
    // Mit den Daten verschwinden auch die Benutzerrechte an diesem Plugin; ohne `purge` bleiben beide für eine Neuinstallation stehen.
    if(req.action==="remove"&&req.purge){const url=readWorkforceConfig()?.directoryUrl;if(url)await clearPluginAccess(directoryScope(url),req.pluginId);}
    return reply(await overview());
  }catch(e){return fail(e);}
}
