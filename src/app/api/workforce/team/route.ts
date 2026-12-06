import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { ChatUploadError, readChatRequest, isMultipartChat, acquireChatUpload } from "@/lib/chat-attachment-input";
import { readPersonalProfile } from "@/lib/profile-store";
import { toPersonalContext } from "@/lib/personal-context";
import { getAuth } from "@/lib/auth";
import { isAdministrator } from "@/lib/agent-access-policy";
import { directoryScope, getUserAgentAccess } from "@/lib/agent-access";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { validChatUuid, chatError } from "@/lib/chat-auth";
import { beginUserMessage, completeUserMessage, markMessageUncertain, ownsConversation, adoptSmartChatAttachment } from "@/lib/chat-store";
import { createWorkforceGateway } from "@/lib/workforce-gateway";
import { canUseSmartFile, smartFileScope, verifySmartOriginal } from "@/lib/smart-file-gateway";
import { postTeamRequest, TeamGatewayError } from "@/lib/team-gateway";
import { readWorkforceTeams } from "@/lib/team-directory-gateway";
import { canUseTeamChat, parseUserTeamChatCapabilities, parseTeamCapabilities, parseScopedTeamCapabilities, validExecutionTeamId, parseTeamResponse, TEAM_RECIPIENT_ID } from "@/lib/team-contract";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
const error=(message:string,status:number)=>reply({error:message},status);
const actions=["capabilities","status","plan","revise","approve"];
export async function POST(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{write:true});
  if(blocked)return blocked;
  let begun:{conversationId:string;requestId:string}|null=null;
  let action="";
  let releaseUpload:(()=>void)|undefined;
  try {
    if(isMultipartChat(request))releaseUpload=acquireChatUpload();
    const {payload:parsed,attachments}=await readChatRequest(request,20_000);
    if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return error("Ungültige Team-Anfrage.",400);
    const body=parsed as Record<string,unknown>;
    action=typeof body.action==="string"?body.action:"";
    if(!actions.includes(action))return error("Ungültige Team-Aktion.",400);
    if(attachments.length&&!["plan","revise"].includes(action))return error("Dateien nur bei Team-Planung oder Plananpassung möglich.",400);
    const session=await getAuth().api.getSession({headers:request.headers});
    if(!session)return error("Anmeldung erforderlich.",401);
    const admin=isAdministrator(session.user.role);
    const userId=session.user.id;
    const config=readWorkforceConfig();
    if(!config)return action==="capabilities"?reply({version:1,available:false}):error("AI-Workforce nicht verbunden.",409);
    const conversationId=typeof body.conversationId==="string"?body.conversationId:"";
    if(action!=="capabilities"){
      if(!validChatUuid(conversationId))return error("Chat nicht gefunden.",404);
      if(!await ownsConversation(userId,conversationId))return error("Chat nicht gefunden.",404);
    }
    const sessionId=createHash("sha256").update(userId+"\0"+(action==="capabilities"?"team-capabilities":conversationId)).digest("hex").slice(0,40);
    // The existing portal grants are the only authority; never accept role or team grants from the browser.
    const grant=!admin?await getUserAgentAccess(userId,directoryScope(config.directoryUrl)):null;
    if(!admin&&grant?.teamChatEnabled!==true)return action==="capabilities"?reply({version:1,available:false,globalAvailable:false}):error("Team-Chat ist für dich nicht freigegeben.",403);
    const liveTeams=!admin?await readWorkforceTeams(config):null;
    const taskTeamIds=liveTeams?.filter(t=>grant?.teamIds.includes(t.id)).map(t=>t.id)??[];
    const capabilityTeam=liveTeams?.find(t=>taskTeamIds.includes(t.id)&&t.agentIds.length>=2);
    if(!admin&&action==="capabilities"&&!capabilityTeam)return reply({version:1,available:false,globalAvailable:false});
    const teamId=action==="capabilities"&&!admin?capabilityTeam!.id:body.teamId??"global";
    if(!validExecutionTeamId(teamId))return error("Ungültiger Teamkontext.",400);
    if(!canUseTeamChat(admin,taskTeamIds,teamId))return error("Team nicht freigegeben.",403);
    const userContext={personId:"portal:"+createHash("sha256").update(userId).digest("hex").slice(0,40),displayName:session.user.name.replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,120)||"Benutzer",role:admin?"admin":"user",type:"human",channel:"PortalChat",...(!admin?{taskTeamIds}:{}),...(["plan","revise","approve"].includes(action)?{personalContext:toPersonalContext(await readPersonalProfile(userId,session.user.name))}:{})};
    const payload:Record<string,unknown>={action,sessionId,userContext,teamId};
    let recipientName="alle";
    if(action==="capabilities"){
      try{const result=await postTeamRequest(config,payload);const available=admin?parseTeamCapabilities(result):parseUserTeamChatCapabilities(result);return reply({version:1,available,globalAvailable:admin&&available,scopedTeams:available&&parseScopedTeamCapabilities(result),teamAttachmentsVersion:available&&(result as {teamAttachmentsVersion?:unknown})?.teamAttachmentsVersion===1?1:undefined});}
      catch{return reply({version:1,available:false});}
    }
    if(teamId!=="global"&&action!=="status"){
      const capabilities=await postTeamRequest(config,{...payload,action:"capabilities"});
      if(!parseScopedTeamCapabilities(capabilities)||!admin&&!parseUserTeamChatCapabilities(capabilities))return error("Teambezogene Ausführung wird noch nicht unterstützt.",409);
      const team=(liveTeams??await readWorkforceTeams(config)).find(t=>t.id===teamId);
      if(!team||team.agentIds.length<2)return error("Das Team ist nicht verfügbar oder hat weniger als zwei KI-Mitarbeitende.",409);
      recipientName=team.name;
    }
    if(action==="revise"||action==="approve"){
      if(typeof body.planId!=="string"||!validChatUuid(body.planId)||typeof body.revision!=="number"||!Number.isInteger(body.revision)||body.revision<1)return error("Gültige Planversion erforderlich.",400);
      payload.planId=body.planId;payload.revision=body.revision;
    }
    if(attachments.length){
      const caps=await postTeamRequest(config,{...payload,action:"capabilities"}) as {teamAttachmentsVersion?:unknown};
      if(caps?.teamAttachmentsVersion!==1)return error("Datei-Uploads für Teamaufträge werden von dieser Workforce noch nicht unterstützt.",409);
    }
    if(action==="plan"||action==="revise"){
      const field=action==="plan"?"goal":"feedback";
      const text=typeof body[field]==="string"?(body[field] as string).trim():"";
      const requestId=typeof body.requestId==="string"?body.requestId:"";
      if(!text||text.length>(action==="plan"?8000:4000)||!validChatUuid(requestId))return error("Gültiger Team-Auftrag erforderlich.",400);
      payload[field]=text;payload.requestId=requestId;
      const started=await beginUserMessage({userId,conversationId,requestId,agentId:TEAM_RECIPIENT_ID,agentName:recipientName,text,teamId,attachments});
      if(started==="not-found")return error("Chat nicht gefunden.",404);
      if(started==="duplicate")return error("Diese Nachricht wurde bereits angenommen. Bitte Status aktualisieren.",409);
      begun={conversationId,requestId};
    }
    // Only the persisted, explicit action crosses the trusted facade. Never forward a client-supplied identity or plan.
    const run=parseTeamResponse(await postTeamRequest(config,payload,attachments));
    if(action==="status"&&run&&run.teamId!==teamId)throw Error("Team-Status passt nicht zum angefragten Kontext.");
    if(action!=="status"){
      if(!run||run.teamId!==teamId||(action==="plan"&&run.planId!==payload.requestId)||(action!=="plan"&&run.planId!==payload.planId)||(action==="revise"&&run.revision!==Number(payload.revision)+1)||(action==="approve"&&(run.revision!==payload.revision||run.status!=="approved"))||((action==="plan"||action==="revise")&&run.status!=="draft"))throw Error("Team-Antwort passt nicht zum Auftrag.");
    }
    if(begun&&run){
      const completedRequestId=begun.requestId;
      await completeUserMessage({...begun,agentId:TEAM_RECIPIENT_ID,agentName:recipientName,teamId,reply:"Team Execution Plan · Version "+run.revision+" vorbereitet. Bitte den Plan prüfen und ausdrücklich freigeben."});
      begun=null;
      // Optional archive transfer only after the plan revision was committed. The approved n8n snapshot stays intact.
      if(attachments.length){
        const signal=AbortSignal.timeout(15000);
        try{
          const directory=await createWorkforceGateway(config).getDirectory();
          if(directory.smartFilesVersion===1){
            const scope=smartFileScope(userId,conversationId,teamId,TEAM_RECIPIENT_ID);
            for(const file of attachments.filter(file=>canUseSmartFile(file,directory.smartFilesFormatsVersion===1))){
              if(signal.aborted)break;
              try{
                const ref=await verifySmartOriginal(config,scope,file,signal,directory.smartFilesFormatsVersion===1);
                if(!signal.aborted)await adoptSmartChatAttachment(userId,conversationId,completedRequestId,file,ref);
              }catch{/* Original remains in portal on any failed readback. */}
            }
          }
        }catch{/* No agent replay; the confirmed plan and local file remain intact. */}
      }
    }
    return reply({version:1,run},action==="approve"?202:200);
  } catch(cause){
    if(begun){try{await markMessageUncertain(begun.conversationId,begun.requestId);}catch{/* status remains unconfirmed */}}
    if(cause instanceof ChatUploadError)return error(cause.message,cause.status);
    if(cause instanceof SyntaxError)return error("Ungültige Team-Anfrage.",400);
    if(cause instanceof TeamGatewayError)return error(cause.message,cause.status);
    if(action==="capabilities")return reply({version:1,available:false});
    if(!action)return chatError();
    return error("Team-Anfrage nicht bestätigt. Bitte Status prüfen und nicht blind erneut senden.",502);
  }finally{releaseUpload?.();}
}
