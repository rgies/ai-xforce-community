import { NextRequest, NextResponse } from "next/server";
import { authorizeKnowledge } from "@/lib/knowledge-access";
import { parseKnowledgeGraph } from "@/lib/knowledge-graph";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(request:NextRequest){
 const access=await authorizeKnowledge(request,"graph");if(access instanceof NextResponse)return access;
 try{
  const {config}=access;
  const url=new URL(config.directoryUrl);if(!url.pathname.endsWith("/directory"))return json({error:"Ungültige Verzeichnis-URL."},409);
  url.pathname=url.pathname.slice(0,-"/directory".length)+"/knowledge-graph";
  const response=await fetch(url,{headers:{"X-Internal-Token":config.headerToken,Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(25000)});
  if(!response.ok)return json({error:response.status===404?"Die Wissenslandkarte-Schnittstelle ist noch nicht eingerichtet.":"Wissenslandkarte derzeit nicht verfügbar."},502);
  const graph=parseKnowledgeGraph(await response.json());
  if(!graph)return json({error:"Ungültige Graphdaten."},502);
  return json(graph);
 }catch{return json({error:"Wissenslandkarte derzeit nicht verfügbar."},502);}
}
