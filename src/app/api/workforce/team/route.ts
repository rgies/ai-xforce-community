import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { getAuth } from "@/lib/auth";
import { isAdministrator } from "@/lib/agent-access-policy";
import { directoryScope, getUserAgentAccess } from "@/lib/agent-access";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { validChatUuid, chatError } from "@/lib/chat-auth";
import { ownsConversation } from "@/lib/chat-store";
import { postTeamRequest, TeamGatewayError } from "@/lib/team-gateway";
import { readWorkforceTeams } from "@/lib/team-directory-gateway";
import { canUseTeamChat, parseUserTeamChatCapabilities, parseTeamCapabilities, validExecutionTeamId, parseTeamResponse } from "@/lib/team-contract";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const error=(message:string,status:number)=>reply({error:message},status);
/**
 * Team-Pläne im Chat sind abgelöst (Roadmap 14): ein Team im Chat beantwortet der passende KI-Mitarbeiter (chat-v2 route),
 * Team-Aufträge entstehen unter Aufträge. Übrig bleibt nur das Lesen alter Pläne (D3): Fähigkeit und Status.
 */
const actions=["capabilities","status"];
const retired=["plan","revise","approve"];
export async function POST(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{write:true});
  if(blocked)return blocked;
  let action="";
  try {
    const parsed=await request.json() as unknown;
    if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return error("Ungültige Team-Anfrage.",400);
    const body=parsed as Record<string,unknown>;
    action=typeof body.action==="string"?body.action:"";
    if(retired.includes(action))return error("Team-Pläne im Chat gibt es nicht mehr. Bitte das Team per @ ansprechen oder unter Aufgaben einen Team-Auftrag anlegen.",410);
    if(!actions.includes(action))return error("Ungültige Team-Aktion.",400);
    const session=await getAuth().api.getSession({headers:request.headers});
    if(!session)return error("Anmeldung erforderlich.",401);
    const admin=isAdministrator(session.user.role);
    const userId=session.user.id;
    const config=readWorkforceConfig();
    if(!config)return action==="capabilities"?reply({version:1,available:false}):error("AI-Workforce nicht verbunden.",409);
    const conversationId=typeof body.conversationId==="string"?body.conversationId:"";
    if(action==="status"){
      if(!validChatUuid(conversationId))return error("Chat nicht gefunden.",404);
      if(!await ownsConversation(userId,conversationId))return error("Chat nicht gefunden.",404);
    }
    const sessionId=createHash("sha256").update(userId+"\0"+(action==="capabilities"?"team-capabilities":conversationId)).digest("hex").slice(0,40);
    // The existing portal grants are the only authority; never accept role or team grants from the browser.
    const grant=!admin?await getUserAgentAccess(userId,directoryScope(config.directoryUrl)):null;
    if(!admin&&grant?.teamChatEnabled!==true)return action==="capabilities"?reply({version:1,available:false}):error("Team-Chat ist für dich nicht freigegeben.",403);
    const liveTeams=!admin?await readWorkforceTeams(config):null;
    const taskTeamIds=liveTeams?.filter(t=>grant?.teamIds.includes(t.id)).map(t=>t.id)??[];
    const capabilityTeam=liveTeams?.find(t=>taskTeamIds.includes(t.id)&&t.agentIds.length>=2);
    if(!admin&&action==="capabilities"&&!capabilityTeam)return reply({version:1,available:false});
    const teamId=action==="capabilities"&&!admin?capabilityTeam!.id:body.teamId??"global";
    if(!validExecutionTeamId(teamId))return error("Ungültiger Teamkontext.",400);
    if(!canUseTeamChat(admin,taskTeamIds,teamId))return error("Team nicht freigegeben.",403);
    const userContext={personId:"portal:"+createHash("sha256").update(userId).digest("hex").slice(0,40),displayName:session.user.name.replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120)||"Benutzer",role:admin?"admin":"user",type:"human",channel:"PortalChat",...(!admin?{taskTeamIds}:{})};
    const payload:Record<string,unknown>={action,sessionId,userContext,teamId};
    if(action==="capabilities"){
      try{const result=await postTeamRequest(config,payload);return reply({version:1,available:admin?parseTeamCapabilities(result):parseUserTeamChatCapabilities(result)});}
      catch{return reply({version:1,available:false});}
    }
    const run=parseTeamResponse(await postTeamRequest(config,payload));
    if(run&&run.teamId!==teamId)throw Error("Team-Status passt nicht zum angefragten Kontext.");
    return reply({version:1,run});
  } catch(cause){
    if(cause instanceof SyntaxError)return error("Ungültige Team-Anfrage.",400);
    if(cause instanceof TeamGatewayError)return error(cause.message,cause.status);
    if(action==="capabilities")return reply({version:1,available:false});
    if(!action)return chatError();
    return error("Team-Status derzeit nicht bestätigt.",502);
  }
}
