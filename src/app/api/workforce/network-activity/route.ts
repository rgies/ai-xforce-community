import { NextRequest, NextResponse } from "next/server";
import { installationKey,fetchActivity,readHistory,readCatalog,readSummary,readAgentHistory,readWorkActivity,readTrend,readProviderCosts,readCost,readTrace,withCachedCosts,CostBusy } from "@/lib/activity-server";
import { isExecutionId,parseExecutionRows } from "@/lib/activity-policy";
import { getAuth } from "@/lib/auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { getDirectoryAccess } from "@/lib/agent-access";
import { validExecutionTeamId } from "@/lib/team-contract";
import { canUseAgent, isAdministrator } from "@/lib/agent-access-policy";
import { ensureChatSchema, portalDataPool } from "@/lib/chat-store";
import { createWorkforceGateway } from "@/lib/workforce-gateway";
import { readCreditEntry } from "@/lib/openai-credit";
import { estimateCredit } from "@/lib/openai-credit-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (body: object, status = 200) => NextResponse.json(body, {status, headers: {"Cache-Control":"no-store"}});
import { createNetworkSnapshotReader, parseActiveTeamSteps, type ActivityEntry, type ScopedPendingEntry } from "@/lib/network-polling-policy";

// Only the admin branch uses this process-local cache. Each request still authenticates.
// installationKey hashes config.directoryUrl, config.headerToken, config.updatedAt.
const readSharedActivity = createNetworkSnapshotReader();
const rangeValid=(since:string,until:string)=>Number.isFinite(Date.parse(since))&&Number.isFinite(Date.parse(until))&&Date.parse(until)>Date.parse(since)&&Date.parse(until)-Date.parse(since)<=32*86400000;

/** Preserve exact saved context. Never correlate a pending request to a running execution by agent ID. */
async function readOwnPending(userId:string,role:string|null|undefined,directoryUrl:string):Promise<ScopedPendingEntry[]> {
  await ensureChatSchema();
  const result=await portalDataPool().query(`
      SELECT DISTINCT m.agent_id AS "agentId", m.team_id AS "teamId"
      FROM ai_portal.messages m
      JOIN ai_portal.conversations c ON c.id=m.conversation_id
      WHERE c.user_id=$1 AND m.role='user' AND m.status='pending'
        AND m.created_at > NOW() - interval '3 minutes'
      LIMIT 200`,[userId]);
  const rows=result.rows.filter((r):r is {agentId:string;teamId:string}=>typeof r.agentId==="string"&&/^[A-Za-z0-9_-]{3,80}$/.test(r.agentId)&&validExecutionTeamId(r.teamId));
  if(!rows.length)return [];
  if(isAdministrator(role))return rows.map(r=>({...r,status:"pending"}));
  const {grants,teams}=await getDirectoryAccess(userId,role,directoryUrl,rows.map(r=>r.agentId));
  return rows.filter(r=>canUseAgent(grants,r.agentId)&&(r.teamId==="global"||teams.some(t=>t.id===r.teamId&&t.agentIds.includes(r.agentId)))).map(r=>({...r,status:"pending"}));
}

// Global execution presence is admin-only and optional. It is never inferred from chat logs.
// The facade must return an authoritative snapshot, not historical executions or LLM output.
export async function GET(request: NextRequest) {
  try {
    const session = await getAuth().api.getSession({headers: request.headers});
    if (!session) return json({error:"Anmeldung erforderlich."},401);
    const config = readWorkforceConfig();
    const view=request.nextUrl.searchParams.get("view")??"live";
    if(view!=="live"&&!isAdministrator(session.user.role))return json({error:"Keine Berechtigung."},403);
    if (!config) return json({scope:"unavailable", entries:[]},view==="live"?200:503);
    if(view!=="live"){
      if(request.headers.get("sec-fetch-site")==="cross-site")return json({error:"Ungültige Herkunft."},403);
      const p=request.nextUrl.searchParams;
      if(view==="recent"){
        const [recent,catalog]=await Promise.all([readHistory(config).catch(()=>null),readCatalog(config).catch(()=>null)]);
        return json({recent,catalog,revision:config.updatedAt});
      }
      if(view==="history"){
        const cursor=p.get("cursor")??"";
        if(cursor.length>2000||!/^[A-Za-z0-9_+=/.-]*$/.test(cursor))return json({error:"Ungültiger Cursor."},400);
        return json({...await readHistory(config,cursor),revision:config.updatedAt});
      }
      if(view==="workActivity"){
        const since=p.get("since")??"",until=p.get("until")??"";
        if(!rangeValid(since,until))return json({error:"Ungültiger Zeitraum."},400);
        return json({...await readWorkActivity(config,new Date(since).toISOString(),new Date(until).toISOString()),revision:config.updatedAt});
      }
      if(view==="agentHistory"){
        const cursor=p.get("cursor")??"",since=p.get("since")??"",until=p.get("until")??"";
        if(cursor.length>16000||!/^[A-Za-z0-9_-]*$/.test(cursor)||!rangeValid(since,until))return json({error:"Ungültiger Filter."},400);
        return json({...await readAgentHistory(config,cursor,new Date(since).toISOString(),new Date(until).toISOString()),revision:config.updatedAt});
      }
      if(view==="providerCosts"){
        const [costs,entry]=await Promise.all([readProviderCosts(config),readCreditEntry().catch(()=>undefined)]);
        return json({...costs,credit:entry&&estimateCredit(costs,entry),revision:config.updatedAt});
      }
      if(view==="trend"){
        const mode=p.get("mode")??"days",timeZone=p.get("timeZone")??"UTC";
        if((mode!=="days"&&mode!=="months")||!/^[A-Za-z0-9_+./-]{1,80}$/.test(timeZone))return json({error:"Ungültiger Zeitraum."},400);
        try{new Intl.DateTimeFormat("de-DE",{timeZone});}catch{return json({error:"Ungültige Zeitzone."},400);}
        return json({...await readTrend(config,mode,timeZone),revision:config.updatedAt});
      }
      if(view==="summary"){
        const since=p.get("since")??"",until=p.get("until")??"",timeZone=p.get("timeZone")??"UTC";
        if(!rangeValid(since,until)||timeZone.length>80)return json({error:"Ungültiger Zeitraum."},400);
        try{new Intl.DateTimeFormat("de-DE",{timeZone});}catch{return json({error:"Ungültige Zeitzone."},400);}
        return json({...await readSummary(config,new Date(since).toISOString(),new Date(until).toISOString(),timeZone,p.get("hourly")==="1"),revision:config.updatedAt});
      }
      if(view==="cost"){
        const id=p.get("executionId");if(!isExecutionId(id))return json({error:"Ungültige Execution-ID."},400);
        try{return json({...await readCost(config,id,p.get("automatic")==="1"),revision:config.updatedAt});}catch(e){return json({error:e instanceof CostBusy?"Eine Kostenberechnung läuft bereits.":"Kosten momentan nicht verfügbar."},e instanceof CostBusy?429:503);}
      }
      if(view==="trace"){
        const id=p.get("executionId");if(!isExecutionId(id))return json({error:"Ungültige Execution-ID."},400);
        try{return json({...await readTrace(config,id),revision:config.updatedAt});}catch(e){return json({error:e instanceof CostBusy?"Eine Analyse läuft bereits.":"Detailtrace momentan nicht verfügbar."},e instanceof CostBusy?429:503);}
      }
      return json({error:"Unbekannte Ansicht."},400);
    }
    const pendingPromise=readOwnPending(session.user.id,session.user.role,config.directoryUrl).catch(()=>undefined);
    if (isAdministrator(session.user.role)) {
      try {
        const livePromise = readSharedActivity(
          installationKey(config),
          async () => {
            const directory = await createWorkforceGateway(config).getDirectory();
            return new Set(directory.agents.map(a => a.id));
          },
          async () => {
            const d=await fetchActivity(config,{},3000,150_000) as {version?:number;complete?:boolean;entries?:ActivityEntry[];activeExecutions?:unknown;activeTeamSteps?:unknown;activeCount?:unknown;activeTruncated?:unknown};
            if (d?.version !== 1 || d.complete !== true || !Array.isArray(d.entries) || d.entries.length > 200 ||
                !d.entries.every((e: ActivityEntry) => e && typeof e.agentId === "string" && /^[A-Za-z0-9_-]{3,80}$/.test(e.agentId) && ["running","waiting"].includes(e.status))) throw Error("Invalid snapshot");
            const activeExecutions=d.activeExecutions===undefined?undefined:parseExecutionRows(d.activeExecutions,200);
            const activeCount=typeof d.activeCount==="number"&&Number.isInteger(d.activeCount)&&d.activeCount>=0?d.activeCount:undefined;
            return {entries:d.entries.map(e => ({agentId:e.agentId,status:e.status})),activeExecutions,activeTeamSteps:parseActiveTeamSteps(d.activeTeamSteps,activeExecutions),activeCount,activeTruncated:d.activeTruncated===true};
          },
        );
        const [live,teamEntries]=await Promise.all([livePromise,pendingPromise]);
        const activeExecutions=live.activeExecutions?withCachedCosts(config,live.activeExecutions):undefined;
        return json({scope:"workforce",...live,teamEntries,activeExecutions,revision:config.updatedAt});
      } catch { /* optional facade; use only the authenticated user's pending chats below */ }
    }
    const teamEntries=await pendingPromise;
    if(!teamEntries)return json({scope:"unavailable",entries:[]},503);
    // Global personal view still deduplicates agents; named views use the exact saved pairs.
    const entries=[...new Set(teamEntries.map(r=>r.agentId))].map(agentId=>({agentId,status:"pending"}));
    return json({scope:"personal",entries,teamEntries});
  } catch { return json({scope:"unavailable",entries:[]},503); }
}
