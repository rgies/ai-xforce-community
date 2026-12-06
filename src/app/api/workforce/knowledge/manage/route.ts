import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { authorizeKnowledge } from "@/lib/knowledge-access";
import { canAccessKnowledge } from "@/lib/knowledge-access-policy";
import { parseManagementRequest, parseManagementData } from "@/lib/knowledge-management";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});

export async function POST(request:NextRequest){
  const access=await authorizeKnowledge(request,"get",true);
  if(access instanceof NextResponse)return access;
  try{
    if(Number(request.headers.get("content-length")||0)>100000)return json({error:"Anfrage zu groß."},413);
    const raw=await request.text();
    if(raw.length>100000)return json({error:"Anfrage zu groß."},413);
    const action=parseManagementRequest(JSON.parse(raw));
    if(!action)return json({error:"Ungültige Wissensaktion."},400);
    const {session,config,level}=access;
    if(!canAccessKnowledge(level,action.action))return json({error:"Keine Berechtigung für diese Wissensaktion."},403);
    const url=new URL(config.directoryUrl);
    if(!url.pathname.endsWith("/directory"))return json({error:"Ungültige Verzeichnis-URL."},409);
    url.pathname=url.pathname.slice(0,-"/directory".length)+"/knowledge-manage";
    let body:object=action;
    if(action.action==="capture"){
      const key=createHash("sha256").update(JSON.stringify([session.user.id,config.directoryUrl,action.requestId])).digest("hex");
      body={action:action.action,text:action.text,source:"AI-XForce Portal · "+String(session.user.email||session.user.id).slice(0,125),client_key:key};
    }
    if(action.action==="revise"||action.action==="archive"||action.action==="restore"){
      body={...action,reason:("AI-XForce Portal · "+String(session.user.email||session.user.id).slice(0,125)+": "+action.reason).slice(0,2000)};
    }
    const call=(payload:object)=>fetch(url,{method:"POST",headers:{"X-Internal-Token":config.headerToken,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(payload),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(180000)});
    // Redakteure dürfen archivierte Einträge weder lesen noch über revise reaktivieren.
    if(level==="editor"&&action.action==="revise"){
      const currentResponse=await call({action:"get",record_id:action.record_id});
      if(!currentResponse.ok)return json({error:"Aktueller Wissenseintrag nicht verfügbar."},502);
      const current=parseManagementData("get",await currentResponse.json());
      if(!current||!("found" in current)||!current.found||current.id!==action.record_id||current.status!=="active"||current.version!==action.expected_version)
        return json({error:"Eintrag nicht aktiv oder Version geändert. Bitte neu laden."},409);
    }
    const response=await call(body);
    if(!response.ok)return json({error:response.status===404?"Die Wissenspflege-Schnittstelle ist noch nicht eingerichtet.":"Wissensaktion nicht bestätigt (HTTP "+response.status+"). Bitte Eintrag neu laden; nicht blind erneut ausführen."},502);
    const data=parseManagementData(action.action,await response.json());
    if(!data)return json({error:"Wissensaktion nicht bestätigt. Bitte Eintrag neu laden; nicht blind erneut ausführen."},502);
    if(action.action==="get"&&level!=="manager"&&"found" in data&&data.found){
      if(data.status!=="active")return json({found:false});
      return json({...data,versions:[]});
    }
    return json(data);
  }catch(error){
    if(error instanceof SyntaxError)return json({error:"Ungültige Anfrage oder Antwort."},400);
    return json({error:"Wissensaktion nicht bestätigt. Bitte Eintrag neu laden; nicht blind erneut ausführen."},502);
  }
}
