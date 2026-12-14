/** Shared, installation-neutral Team API v1 contract. No server credentials here. */
export const TEAM_RECIPIENT_ID = "virtual:team";
export const GLOBAL_TEAM_ID = "global";
export function validExecutionTeamId(value:unknown):value is string {
  return typeof value==="string"&&(value===GLOBAL_TEAM_ID||value==="default"||/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value));
}
/** Only explicit, leading mentions select a context. Reserved aliases win over team names. */
export function resolveTeamMention(text:string,selectedTeamId:string,teams:readonly {id:string;name:string}[]):{teamId:string|null;text:string}|null {
  const clean=text.trim();
  const match=(name:string)=>clean.slice(0,name.length+1).toLocaleLowerCase("de")===("@"+name).toLocaleLowerCase("de")&&(clean.length===name.length+1||/\s/.test(clean[name.length+1]));
  const rest=(name:string)=>clean.slice(name.length+1).trim();
  // Benannte Teams zuerst: „@Team Nord …“ oder „@Alle Projekte …“ meinen das Team, nicht @Team bzw. @alle.
  const named=[...teams].sort((a,b)=>b.name.length-a.name.length).find(t=>match(t.name));
  if(named)return {teamId:named.id,text:rest(named.name)};
  if(match("alle"))return {teamId:GLOBAL_TEAM_ID,text:rest("alle")};
  if(match("team"))return {teamId:selectedTeamId&&teams.some(t=>t.id===selectedTeamId)?selectedTeamId:null,text:rest("team")};
  return null;
}
export function canUseTeamChat(admin:boolean,teamIds:readonly string[],teamId:string):boolean {
  return admin || (teamId!==GLOBAL_TEAM_ID && teamIds.includes(teamId));
}
export function parseUserTeamChatCapabilities(value:unknown):boolean {
  return parseScopedTeamCapabilities(value)&&(value as {userTeamChatVersion?:unknown}).userTeamChatVersion===1;
}
export function parseScopedTeamCapabilities(value:unknown):boolean {
  const x=value as {version?:unknown;available?:unknown;scopedTeams?:unknown}|null;
  return x?.version===1&&x.available===true&&x.scopedTeams===true;
}
export const TEAM_STATUSES = ["planning","draft","approved","running","completed","failed","blocked","uncertain"] as const;
export type TeamStatus = typeof TEAM_STATUSES[number];
export type TeamStep = { step:number; agentId:string; agentName:string; title:string; instruction:string; deliverable:string; dependsOn:number[]; status:"pending"; useAttachments?:boolean };
export type TeamPlan = { version:1; strategy?:"D"; teamId:string; teamMission?:string; goal:string; title:string; leaderId:string; leaderName:string; leaderReason:string; steps:TeamStep[]; attachmentNames?:string[] };
export type TeamResult = { step:number; output:string; status:"done"|"blocked"|"uncertain" };
export type TeamRun = { planId:string; teamId:string; revision:number; goal:string; plan:TeamPlan|null; status:TeamStatus; currentStep:number; results:TeamResult[]; updatedAt:string };
const record = (v:unknown): Record<string,unknown>|null => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string,unknown> : null;
const str = (v:unknown,max:number):v is string => typeof v==="string" && !!v.trim() && v.length<=max;
const int = (v:unknown,min:number,max:number):v is number => typeof v==="number" && Number.isInteger(v) && v>=min && v<=max;
const uuid = (v:unknown):v is string => typeof v==="string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const agentId = (v:unknown):v is string => typeof v==="string" && /^[A-Za-z0-9_-]{3,80}$/.test(v);
const invalid = ():never => {throw Error("Ungültige Team-API-Antwort.");};
export function parseTeamResponse(value:unknown): TeamRun|null {
  const x=record(value);if(!x||x.version!==1||!("run" in x))return invalid();
  if(x.run===null)return null;
  const r=record(x.run);
  if(!r||!uuid(r.planId)||!int(r.revision,1,1000000)||!str(r.goal,8000)||!TEAM_STATUSES.includes(r.status as TeamStatus)||!int(r.currentStep,0,6)||!Array.isArray(r.results)||r.results.length>6||!str(r.updatedAt,80)||!Number.isFinite(Date.parse(r.updatedAt)))return invalid();
  const teamId=r.teamId??GLOBAL_TEAM_ID;
  if(!validExecutionTeamId(teamId))return invalid();
  const status=r.status as TeamStatus;
  let plan:TeamPlan|null=null;
  if(r.plan!==null){
    const p=record(r.plan);if(!p||p.version!==1||(p.teamId??GLOBAL_TEAM_ID)!==teamId||p.goal!==r.goal||!str(p.title,200)||!agentId(p.leaderId)||!str(p.leaderName,200)||!str(p.leaderReason,1500)||!Array.isArray(p.steps)||p.steps.length<2||p.steps.length>6)return invalid();
    const mission=p.teamMission;
    if(mission!==undefined&&(typeof mission!=="string"||mission.length>2000||mission.trim()!==mission||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(mission)||(teamId===GLOBAL_TEAM_ID&&mission!=="")))return invalid();
    const names=p.attachmentNames;
    if(names!==undefined&&(!Array.isArray(names)||names.length>10||!names.every(n=>str(n,200))))return invalid();
    const steps:TeamStep[]=p.steps.map((raw,i)=>{
      const s=record(raw);if(!s||s.step!==i+1||!agentId(s.agentId)||!str(s.agentName,200)||!str(s.title,200)||!str(s.instruction,3000)||!str(s.deliverable,1000)||s.status!=="pending"||!Array.isArray(s.dependsOn)||s.dependsOn.length!==(i===0?0:1)||(i>0&&s.dependsOn[0]!==i))return invalid();
      if(s.useAttachments!==undefined&&typeof s.useAttachments!=="boolean")return invalid();
      if(s.useAttachments===true&&!(Array.isArray(names)&&names.length))return invalid();
      return {step:i+1,agentId:s.agentId,agentName:s.agentName,title:s.title,instruction:s.instruction,deliverable:s.deliverable,dependsOn:i===0?[]:[i],status:"pending",...(s.useAttachments===true?{useAttachments:true}:{})};
    });
    // Reflective single intelligence is the sole exception to the multi-agent rule.
    // The workforce validates the phase graph and permissions; retain the explicit discriminator across both server and browser parsing.
    const reflective=p.strategy==="D";
    if(reflective?((steps.length!==5&&steps.length!==6)||steps.some(s=>s.agentId!==p.leaderId||s.agentName!==p.leaderName)):new Set(steps.map(s=>s.agentId)).size<2)return invalid();
    if(steps.at(-1)?.agentId!==p.leaderId||steps.at(-1)?.agentName!==p.leaderName)return invalid();
    if(Array.isArray(names)&&names.length&&!steps[0].useAttachments)return invalid();
    plan={version:1,...(reflective?{strategy:"D" as const}:{}),teamId,...(Array.isArray(names)&&names.length?{attachmentNames:names as string[]}:{}),...(typeof mission==="string"?{teamMission:mission}:{}),goal:r.goal,title:p.title,leaderId:p.leaderId,leaderName:p.leaderName,leaderReason:p.leaderReason,steps};
  }
  const results:TeamResult[]=r.results.map((raw,i)=>{
    const q=record(raw);if(!q||q.step!==i+1||typeof q.output!=="string"||q.output.length>120000||!["done","blocked","uncertain"].includes(String(q.status)))return invalid();
    return {step:i+1,output:q.output,status:q.status as TeamResult["status"]};
  });
  const count=plan?.steps.length??0;
  if(r.currentStep>count||results.length>r.currentStep||(["draft","approved","running","completed","blocked"].includes(status)&&!plan)||(["draft","approved","planning","failed"].includes(status)&&(r.currentStep!==0||results.length!==0))||(status==="completed"&&(results.length!==count||results.some(q=>q.status!=="done")))||(status==="blocked"&&results.at(-1)?.status!=="blocked")||results.slice(0,-1).some(q=>q.status!=="done"))return invalid();
  return {planId:r.planId,teamId,revision:r.revision,goal:r.goal,plan,status,currentStep:r.currentStep,results,updatedAt:r.updatedAt};
}
export function parseTeamCapabilities(value:unknown):boolean {const x=record(value);return x?.version===1&&x.available===true;}
export const isTeamBusy=(run:TeamRun|null|undefined)=>!!run&&["planning","approved","running"].includes(run.status);
export const canApproveTeam=(run:TeamRun|null|undefined)=>!!run?.plan&&run.status==="draft";
export const canReviseTeam=(run:TeamRun|null|undefined)=>!!run&&["draft","failed"].includes(run.status);
export const hasTeamMention=(text:string)=>/^@team(?:\s|$)/i.test(text.trim());
export const teamMessageText=(text:string)=>text.trim().replace(/^@team(?:\s|$)/i,"").trim();

/** planId is the original persisted @Team requestId, not the latest revision or a timestamp.
 * Keep the live card at that request (after its adjacent V1 acknowledgement, if present).
 * Do not use the last Team message: it may be a revision or a rejected duplicate.
 */
export function teamPlanAnchor(
  messages: readonly {id:string;role:"user"|"agent";agentId:string;content:string}[],
  planId:string,
): string|null {
  const index=messages.findIndex(m=>m.id===planId&&m.role==="user"&&m.agentId===TEAM_RECIPIENT_ID);
  if(index<0)return null;
  const next=messages[index+1];
  if(next?.role==="agent"&&next.agentId===TEAM_RECIPIENT_ID&&next.content.startsWith("Team Execution Plan · Version 1 vorbereitet."))return next.id;
  return messages[index].id;
}

/** Status follows the persisted Team request, never the mutable composer selection. */
export function teamStatusContext(messages:readonly {role:"user"|"agent";agentId:string;teamId?:string;status:string}[]):{teamId:string;confirmed:boolean}|null {
  const request=[...messages].reverse().find(m=>m.role==="user"&&m.agentId===TEAM_RECIPIENT_ID);
  if(!request)return null;
  const teamId=request.teamId??GLOBAL_TEAM_ID;
  return {teamId,confirmed:messages.some(m=>m.role==="user"&&m.agentId===TEAM_RECIPIENT_ID&&(m.teamId??GLOBAL_TEAM_ID)===teamId&&m.status==="completed")};
}
/** A missing or foreign run must not erase a previously confirmed plan. */
export function checkedTeamStatus(value:unknown,teamId:string,expected:boolean):TeamRun|null {
  const run=parseTeamResponse(value);
  if((run&&run.teamId!==teamId)||(!run&&expected))throw Error("Team-Status widerspricht dem gespeicherten Auftrag.");
  return run;
}
