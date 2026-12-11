import {NextRequest,NextResponse} from "next/server";
import {createHash} from "node:crypto";
import {getAuth} from "@/lib/auth";
import {isAdministrator} from "@/lib/agent-access-policy";
import {getDirectoryAccess} from "@/lib/agent-access";
import {createWorkforceGateway} from "@/lib/workforce-gateway";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig} from "@/lib/workforce-config";
import {parseMemoryRequest,parseMemoryResponse} from "@/lib/agent-memory";
import {readPersonalProfile} from "@/lib/profile-store";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});

/** Langzeitgedächtnis eines KI-Mitarbeiters: jede Person sieht und pflegt nur ihre eigenen Erinnerungen. */
export async function POST(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{write:true});if(blocked)return blocked;
  let mutation=false;
  try{
    if(Number(request.headers.get("content-length")||0)>10000)return reply({error:"Anfrage zu groß."},413);
    const raw=await request.text();if(raw.length>10000)return reply({error:"Anfrage zu groß."},413);
    const req=parseMemoryRequest(JSON.parse(raw));
    if(!req)return reply({error:"Ungültige Anfrage."},400);
    mutation=!["stats","list","search"].includes(req.action);
    const session=await getAuth().api.getSession({headers:request.headers});
    if(!session)return reply({error:"Anmeldung erforderlich."},401);
    const admin=isAdministrator(session.user.role);
    const config=readWorkforceConfig();if(!config)return reply({error:"AI-Workforce nicht verbunden."},503);
    const directory=await createWorkforceGateway(config).getDirectory();
    const live=directory.agents.map(a=>a.id);
    if(!live.includes(req.agentId))return reply({error:"KI-Mitarbeiter nicht gefunden."},404);
    if(!admin){
      const {grants}=await getDirectoryAccess(session.user.id,session.user.role,config.directoryUrl,live);
      if(!grants?.includes(req.agentId))return reply({error:"Keine Freigabe für diesen KI-Mitarbeiter."},403);
    }
    const url=new URL(config.directoryUrl);
    if(!url.pathname.endsWith("/directory"))return reply({error:"Ungültige Verzeichnis-URL."},409);
    url.pathname=url.pathname.slice(0,-"/directory".length)+"/memory";
    const userContext={personId:"portal:"+createHash("sha256").update(session.user.id).digest("hex").slice(0,40),role:admin?"admin":"user"};
    const response=await fetch(url,{method:"POST",headers:{"X-Internal-Token":config.headerToken,"Content-Type":"application/json",Accept:"application/json"},
      body:JSON.stringify({...req,userContext}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(mutation?60000:30000)});
    const value:unknown=await response.json().catch(()=>null);
    const facadeError=value&&typeof value==="object"&&(value as {version?:unknown}).version===1&&typeof (value as {error?:unknown}).error==="string"?(value as {error:string}).error.slice(0,200):null;
    if(!response.ok){
      if(facadeError&&(response.status===400||response.status===404))return reply({error:facadeError},response.status);
      return reply({error:response.status===404?"Die Gedächtnis-Schnittstelle ist in dieser Workforce noch nicht eingerichtet.":mutation?"Änderung nicht bestätigt. Bitte neu laden; nicht blind erneut ausführen.":"Gedächtnis nicht verfügbar."},502);
    }
    const data=parseMemoryResponse(req.action,value,admin);
    if(!data)throw Error("Ungültige Antwort.");
    // Anzeigename für „<Name> hat …“ ausschließlich aus dem eigenen Profil, nie aus dem Browser.
    const personName="memories" in data?await readPersonalProfile(session.user.id,session.user.name).then(p=>(p.preferredName||p.firstName).slice(0,50)).catch(()=>""):undefined;
    return reply({version:1,...data,...(personName!==undefined?{personName}:{})},req.action==="create"?201:200);
  }catch(error){
    if(error instanceof SyntaxError)return reply({error:"Ungültige Anfrage."},400);
    return reply({error:mutation?"Änderung nicht bestätigt. Bitte neu laden; nicht blind erneut ausführen.":"Gedächtnis nicht verfügbar."},502);
  }
}
