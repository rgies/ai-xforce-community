import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { isWorkspaceView, isInnovationStatusFilter, parseWorkspacePage } from "@/lib/knowledge-workspace";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function GET(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{admin:true});
  if(blocked)return blocked;
  const view=request.nextUrl.searchParams.get("view"), q=request.nextUrl.searchParams.get("q")??"";
  const raw=request.nextUrl.searchParams.get("offset")??"0", offset=Number(raw);
  if(!isWorkspaceView(view)||q.length>200||!/^\d+$/.test(raw)||!Number.isSafeInteger(offset)||offset>100000)return json({error:"Ungültige Leseparameter."},400);
  const rawFilter=request.nextUrl.searchParams.get("status_filter");
  if(rawFilter!==null&&(!isInnovationStatusFilter(rawFilter)||view!=="innovation"))return json({error:"Ungültiger Statusfilter."},400);
  const filter=isInnovationStatusFilter(rawFilter)?rawFilter:undefined;
  try{
    const config=readWorkforceConfig();
    if(!config)return json({error:"Bitte zuerst AI-Workforce verbinden."},409);
    const url=new URL(config.directoryUrl);
    if(!url.pathname.endsWith("/directory"))return json({error:"Ungültige Verzeichnis-URL."},409);
    url.pathname=url.pathname.slice(0,-"/directory".length)+"/knowledge-workspace";
    url.search="";url.hash="";
    url.searchParams.set("view",view);url.searchParams.set("q",q.trim());url.searchParams.set("offset",String(offset));
    if(filter!==undefined)url.searchParams.set("status_filter",filter);
    const response=await fetch(url,{headers:{"X-Internal-Token":config.headerToken,Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(25000)});
    if(!response.ok)return json({error:response.status===404?"Innovation und Learning Brain sind in dieser Installation noch nicht angebunden.":"Wissensbereich derzeit nicht verfügbar."},502);
    const data=parseWorkspacePage(await response.json(),view,offset,filter);
    return data?json(data):json({error:filter!==undefined?"Statusfilter nicht bestätigt. Bitte AI-Workforce aktualisieren.":"Ungültige Workspace-Daten."},502);
  }catch{return json({error:"Wissensbereich derzeit nicht verfügbar."},502);}
}
