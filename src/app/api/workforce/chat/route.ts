import { pushInboxSoon } from "@/lib/push-server";
import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { ChatUploadError, readChatRequest, isMultipartChat, acquireChatUpload } from "@/lib/chat-attachment-input";
import { readPersonalProfile } from "@/lib/profile-store";
import { toPersonalContext } from "@/lib/personal-context";
import { contextEmail } from "@/lib/agent-mail";
import { getAuth } from "@/lib/auth";
import { validExecutionTeamId } from "@/lib/team-contract";
import { getDirectoryAccess } from "@/lib/agent-access";
import { canUseAgent, isAdministrator } from "@/lib/agent-access-policy";
import { chatTaskTeams } from "@/lib/task-access-policy";
import { validChatUuid, chatError } from "@/lib/chat-auth";
import {
  PRIVATE_REPLY_WITHHELD, beginUserMessage, completeUserMessage, markMessageUncertain, adoptSmartChatAttachment, attachSmartImageResult,
  conversationAccess, humanContextSinceAgent, conversationContextSince,
} from "@/lib/chat-store";
import { sharedConversationMessage, sharedConversationContext } from "@/lib/shared-chat-policy";
import { TEAM_ROUTE_ID, teamRouteAllowedFor } from "@/lib/team-route-policy";
import { directDirectory } from "@/lib/direct-server";
import { guardWorkforceRequest, workforceError } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { createWorkforceGateway, type WorkforceUserContext } from "@/lib/workforce-gateway";
import { presentSmartAssetReferences } from "@/lib/chat-attachment-policy";
import { canUseSmartFile, smartFileScope, verifySmartOriginal, smartImageCandidates, verifySmartImageResult } from "@/lib/smart-file-gateway";
import { isSystemHalted } from "@/lib/system-halt-server";
import { readUsageBlock, USAGE_BLOCKED, usageBlockedText } from "@/lib/usage-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  // Agentenfreigaben werden serverseitig vor Speicherung und Ausführung geprüft.
  // Gesprächseigentum und die Portal-Sitzung werden vor jeder Agentenaktion geprüft.
  const blocked = await guardWorkforceRequest(request, { write: true });
  if (blocked) return blocked;
  // Notaus: kein neuer Agentenauftrag, solange das System angehalten ist (n8n prüft zusätzlich selbst).
  if (await isSystemHalted()) return NextResponse.json({ error: "Das System ist per Notaus angehalten. KI-Mitarbeiter nehmen erst nach dem Wiederstart Aufträge an." }, { status: 423 });
  let releaseUpload:(()=>void)|undefined;
  try {
    if(isMultipartChat(request))releaseUpload=acquireChatUpload();
    const {payload,attachments}=await readChatRequest(request);
    if (!payload || typeof payload !== "object") {
      return NextResponse.json({ error: "Nachricht fehlt." }, { status: 400 });
    }
    const body = payload as Record<string, unknown>;
    // Team als Empfänger (teamRouteVersion 1): route statt agentId; n8n wählt genau einen KI-Mitarbeiter.
    const route = body.route as { type?: unknown; teamId?: unknown } | undefined;
    const isRoute = route !== undefined;
    if (isRoute && (!route || typeof route !== "object" || Array.isArray(route) || route.type !== "team" ||
        !validExecutionTeamId(route.teamId) || body.agentId !== undefined || (body.teamId !== undefined && body.teamId !== route.teamId))) {
      return NextResponse.json({ error: "Ungültiger Team-Empfänger." }, { status: 400 });
    }
    if ((!isRoute && (typeof body.agentId !== "string" || !/^[A-Za-z0-9_-]{3,80}$/.test(body.agentId))) ||
        typeof body.message !== "string" ||
        typeof body.conversationId !== "string" || typeof body.requestId !== "string" ||
        !validChatUuid(body.conversationId) || !validChatUuid(body.requestId) ||
        !body.message.trim() || body.message.length > 8000) {
      return NextResponse.json({
        error: "Bitte einen Agenten und eine gültige Nachricht auswählen.",
      }, { status: 400 });
    }
    const teamId=isRoute?route!.teamId as string:body.teamId??"global";
    if(!validExecutionTeamId(teamId))return NextResponse.json({error:"Ungültiger Teamkontext."},{status:400});
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return NextResponse.json({ error: "Anmeldung erforderlich." }, { status: 401 });

    const config = readWorkforceConfig();
    if (!config) return NextResponse.json({ error: "AI-Workforce ist noch nicht verbunden." }, { status: 409 });
    // Verbrauchslimit vor dem Speichern: die Nachricht bleibt im Eingabefeld. Gilt auch für KI-Mitarbeiter mit eigenem Workflow.
    const usageBlock = await readUsageBlock(session.user.id);
    if (usageBlock) return NextResponse.json({ error: usageBlockedText(usageBlock) }, { status: USAGE_BLOCKED });

    // Agentenname dient nur der Anzeige im privaten Chatprotokoll.
    // Der ausführende Workflow wird in n8n über die agentId verifiziert.
    const agentName = typeof body.agentName === "string" &&
      body.agentName.trim().length > 0 && body.agentName.length <= 100
      ? body.agentName.trim() : isRoute ? (teamId === "global" ? "alle" : "Team") : body.agentId as string;
    const userId = session.user.id;
    const userContext:WorkforceUserContext = {
      personId: "portal:" + createHash("sha256").update(userId).digest("hex").slice(0, 40),
      displayName: session.user.name.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) || "Benutzer",
      role: isAdministrator(session.user.role) ? "admin" as const : "user" as const,
      type: "human" as const,
      channel: "PortalChat" as const,
      ...contextEmail(session.user.email),
      personalContext:toPersonalContext(await readPersonalProfile(userId,session.user.name)),
    };
    // Trust by Design: the authenticated role is identity/administration context, not an agent capability.
    const conversationId = body.conversationId;
    const requestId = body.requestId;
    const agentId = isRoute ? "" : body.agentId as string;
    const message = body.message.trim();

    // Gesprächsmitglieder vor dem Speichern: entscheidet über Teamfreigabe (D1) und getrennten Kontext.
    let access: Awaited<ReturnType<typeof conversationAccess>> = null;
    try { access = await conversationAccess(userId, conversationId); }
    catch { return chatError(); }
    const shared = !!access?.memberIds.length;
    if (access && access.ownerId === userId && !shared) userContext.directChat = true;
    // Agentenwechsel: Verlauf seit der letzten Antwort dieses KI-Mitarbeiters (bei @Team: die letzten Nachrichten).
    let switchContext: { name: string; text: string }[] = [];
    try { if (access) switchContext = await conversationContextSince(conversationId, requestId, isRoute ? null : agentId); }
    catch { /* Kontext ist optional. */ }

    let stableFileRequests=false,extendedFileFormats=false,separateContext=false;
    try {
      if(teamId!=="global"||userContext.role==="user"||attachments.length||isRoute||shared||switchContext.length){
        const directory=await createWorkforceGateway(config).getDirectory();
        separateContext=directory.sharedContextVersion===1;
        if(isRoute&&directory.teamRouteVersion!==1)return NextResponse.json({error:"Ein Team als Empfänger wird von dieser Workforce noch nicht unterstützt."},{status:409});
        if(attachments.length&&directory.chatAttachmentsVersion!==1)return NextResponse.json({error:"Datei-Uploads werden von dieser Workforce noch nicht unterstützt."},{status:409});
        stableFileRequests=directory.smartFilesVersion===1;
        extendedFileFormats=stableFileRequests&&directory.smartFilesFormatsVersion===1;
        if(teamId!=="global"&&directory.teamContext!==true)return NextResponse.json({error:"Teamkontext wird von dieser Workforce noch nicht unterstützt."},{status:409});
        const access=await getDirectoryAccess(userId,session.user.role,config.directoryUrl,directory.agents.map(a=>a.id));
        const grants=access.grants;
        if(isRoute){
          // Teammitgliedschaft genügt (D2); die Auswahl in n8n bleibt auf die freigegebenen Teams begrenzt.
          if(teamId!=="global"?!access.teams.some(t=>t.id===teamId&&t.agentIds.length>0):!access.teams.length)return NextResponse.json({error:"Dieses Team ist für dich nicht freigegeben."},{ status: 403 });
          userContext.taskTeamIds=userContext.role==="admin"?[]:access.teams.map(t=>t.id);
        }else{
          if (!canUseAgent(grants, agentId)) return NextResponse.json({error:"Dieser Agent ist für dich nicht freigegeben."},{ status: 403 });
          if(teamId!=="global"&&!access.teams.some(t=>t.id===teamId&&t.agentIds.includes(agentId)))return NextResponse.json({error:"Agent oder Team nicht freigegeben."},{ status: 403 });
          // Aufgabenwerkzeuge des KI-Mitarbeiters nur im Rahmen der Aufgabenberechtigung; ohne Angabe lehnt n8n sie ab.
          const taskTeams=directory.taskAccessVersion===1?userContext.role==="admin"?[]:chatTaskTeams(access.taskLevel,access.teams.map(t=>t.id),teamId):undefined;
          if(taskTeams)userContext.taskTeamIds=taskTeams;
        }
      }
    } catch {
      return NextResponse.json({ error: "Agentenberechtigungen konnten nicht geprüft werden." }, { status: 503 });
    }
    // Gemeinsames Gespräch (D1): ein Team nur, wenn alle Menschen darin es nutzen dürfen; „alle“ nur unter Administratoren.
    if (isRoute && shared && access) {
      try {
        const { people } = await directDirectory(session.user);
        const humans = [access.ownerId, ...access.memberIds].map(id => people.get(id) ?? null);
        if (!teamRouteAllowedFor(teamId, humans)) return NextResponse.json({ error: teamId === "global" ? "„alle“ ist in einem gemeinsamen Gespräch nicht verfügbar. Bitte ein Team wählen, das alle hier nutzen dürfen." : "Dieses Team dürfen nicht alle Menschen im Gespräch nutzen. Bitte ein gemeinsames Team oder einen KI-Mitarbeiter wählen." }, { status: 403 });
      } catch {
        return NextResponse.json({ error: "Teamfreigaben im Gespräch konnten nicht geprüft werden." }, { status: 503 });
      }
    }

    let started: Awaited<ReturnType<typeof beginUserMessage>>;
    try {
      started = await beginUserMessage({
        userId, conversationId, requestId, agentId: isRoute ? TEAM_ROUTE_ID : agentId, agentName, text: message, teamId, attachments,
        senderName: userContext.displayName,
      });
    } catch {
      return chatError();
    }
    if (started === "not-found") {
      return NextResponse.json({ error: "Chat nicht gefunden." }, { status: 404 });
    }
    if (started === "duplicate") {
      return NextResponse.json({
        error: "Diese Nachricht wurde bereits angenommen. Bitte den Chatverlauf prüfen und nicht erneut senden.",
      }, { status: 409 });
    }

    // Preserve the exact memory identity used before persistence was introduced. In a shared conversation
    // every person talks to the same agent session: the one of the conversation owner.
    let context: { name: string; text: string }[] = [];
    try { if (shared) context = await humanContextSinceAgent(conversationId, requestId); }
    catch { /* Kontext ist optional; die Nachricht selbst ist gespeichert. */ }
    const sessionId = createHash("sha256")
      .update((access?.ownerId ?? userId) + "\0" + conversationId)
      .digest("hex")
      .slice(0, 40);
    // Neuere Fassaden bekommen den bisherigen Verlauf getrennt (nur Kontext, nie unter dem Absender protokolliert):
    // Nachrichten anderer Menschen und Antworten anderer KI-Mitarbeiter seit der letzten Antwort dieses Agenten.
    const agentMessage = shared && !separateContext ? sharedConversationMessage(userContext.displayName, message, context) : message;
    const sharedContext = separateContext && (shared || switchContext.length) ? sharedConversationContext(switchContext, shared, !isRoute) : undefined;

    try {
      const result = await createWorkforceGateway(config).sendMessage({
        ...(isRoute ? { route: { teamId } } : { agentId, teamId }), message: agentMessage, sharedContext, sessionId, userContext, attachments, stableFileRequests,
      });
      const {replyId,withheld}=await completeUserMessage({
        conversationId, requestId, agentId: result.agentId,
        agentName: result.agentName, reply: result.reply, teamId, ...(result.routing ? { routing: result.routing } : {}), ...(result.private ? { private: true } : {}),
      });
      if(withheld)return NextResponse.json({...result,reply:PRIVATE_REPLY_WITHHELD},{headers:{"Cache-Control":"no-store"}});
      // Gemeinsames Gespräch: die KI-Antwort ist für die anderen Menschen neu (Web Push).
      if (access) pushInboxSoon([access.ownerId, ...access.memberIds].filter(u => u !== userId));
      // Bound the entire optional post-processing phase; never repeat the completed agent action.
      // Old file APIs do not supply result metadata, so text-only replies remain compatible.
      const verifiedAssetIds:string[]=[];
      if(result.mode==="operational"){
        const signal=AbortSignal.timeout(15000),scope=smartFileScope(userId,conversationId,teamId,result.agentId);
        let remaining=20*1024*1024;
        for(const assetId of smartImageCandidates(result.reply)){
          if(signal.aborted||remaining<=0)break;
          try{
            const file=await verifySmartImageResult(config,scope,assetId,signal,remaining);
            remaining-=file.size;
            if(!signal.aborted&&await attachSmartImageResult(userId,conversationId,replyId,file))verifiedAssetIds.push(file.assetId);
          }catch{/* Unverified references are never exposed as downloadable results. */}
        }
        // Keep local uploads if the optional file service or verification fails.
        if(stableFileRequests)
        for(const file of attachments.filter(file=>canUseSmartFile(file,extendedFileFormats))){
          if(signal.aborted)break;
          try{
            const ref=await verifySmartOriginal(config,scope,file,signal,extendedFileFormats);
            if(!signal.aborted)await adoptSmartChatAttachment(userId,conversationId,requestId,file,ref);
          }catch{/* Local original stays available. */}
        }
      }
      return NextResponse.json({...result,reply:presentSmartAssetReferences(result.reply,verifiedAssetIds)}, {
        headers: { "Cache-Control": "no-store" },
      });
    } catch (error) {
      // The agent may already have acted. Record uncertainty; never retry automatically.
      try { await markMessageUncertain(conversationId, requestId); } catch { /* DB may be unavailable */ }
      return workforceError(error);
    }
  } catch (error) {
    if(error instanceof ChatUploadError)return NextResponse.json({error:error.message},{status:error.status});
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 });
    }
    return workforceError(error);
  } finally {releaseUpload?.();}
}
