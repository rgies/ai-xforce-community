import type { WorkforceConfig } from "@/lib/workforce-config";
import type { ChatAttachmentInput } from "@/lib/chat-attachment-policy";
import type { TeamRouting } from "@/lib/team-route-policy";
import { createHash } from "node:crypto";

export const EMAIL_DRAFT_GUIDANCE = '\n\n[Portal-Ausgabeformat: Nur wenn du einen E-Mail-Entwurf im Chat lieferst, gib den vollständigen Entwurf einmal als Markdown-Codeblock mit Sprache email-draft aus. Inhalt: gültiges JSON mit to (bekannte E-Mail-Adresse oder leer), subject und body (Klartext mit \\n). Keine Adresse erfinden. Bestehende Versand- und Freigaberegeln bleiben unverändert. Kein Codeblock bei anderen Aufgaben. Wenn du eine Smart-Files-Datei als Arbeitsergebnis bereitstellst, nenne ihre tatsächliche asset:UUID-Referenz aus dem Tool-Ergebnis einmal in der Antwort.]';

export function portalChatMessage(message: string): string {
  const clean = message.trim();
  return clean.length + EMAIL_DRAFT_GUIDANCE.length <= 8000
    ? clean + EMAIL_DRAFT_GUIDANCE : clean;
}

export function workforceAttachmentBody(payload:Record<string,unknown>,attachments:readonly ChatAttachmentInput[]=[],stableRequests=false):string|FormData {
  let body: string | FormData = JSON.stringify(payload);
  if(attachments.length){
    const form=new FormData();
    form.set("payload",JSON.stringify({...payload,attachmentManifest:attachments.map((file,index)=>({
      name:file.name,mimeType:file.mimeType,size:file.size,...(file.text===undefined?{binaryField:"attachment_"+index,...(stableRequests?{requestId:file.id}:{})}:{text:file.text}),
    }))}));
    attachments.forEach((file,index)=>{
      if(file.text===undefined)form.set("attachment_"+index,new Blob([new Uint8Array(file.data)],{type:file.mimeType}),file.name);
    });
    body=form;
  }
  return body;
}

const routingText = (value: unknown, max: number) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";

/** Auswahl aus der Fassade: nur gültig, wenn Team und Mitarbeiter zur Antwort passen. */
export function parseTeamRouting(value: unknown, teamId: string, agentId: string): TeamRouting | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if (r.teamId !== teamId || r.agentId !== agentId || !/^[A-Za-z0-9_-]{3,80}$/.test(agentId) || (r.mode !== "rule" && r.mode !== "model")) return null;
  const agentName = routingText(r.agentName, 100);
  if (!agentName) return null;
  const alternatives = (Array.isArray(r.alternatives) ? r.alternatives : [])
    .filter((a): a is { agentId: string; agentName: string } => !!a && typeof a === "object" && typeof (a as { agentId?: unknown }).agentId === "string" && /^[A-Za-z0-9_-]{3,80}$/.test((a as { agentId: string }).agentId) && (a as { agentId: string }).agentId !== agentId && !!routingText((a as { agentName?: unknown }).agentName, 100))
    .slice(0, 2).map(a => ({ agentId: a.agentId, agentName: routingText(a.agentName, 100) }));
  return { teamId, teamName: routingText(r.teamName, 100), agentId, agentName, reason: routingText(r.reason, 160), mode: r.mode, alternatives };
}

export type WorkforceAgent = { id: string; name: string; email: string };
export type WorkforceExpert = { name: string; description: string };
export type WorkforceDirectory = {
  version: 1;
  agents: WorkforceAgent[];
  experts: WorkforceExpert[];
  teamContext?: boolean;
  personalContext?: boolean;
  taskAccessVersion?: 1;
  chatAttachmentsVersion?: 1;
  smartFilesVersion?: 1;
  smartFilesFormatsVersion?: 1;
  /** chat-v2 akzeptiert route {type:"team",teamId}; n8n wählt den KI-Mitarbeiter. */
  teamRouteVersion?: 1;
  /** chat-v2 akzeptiert sharedContext getrennt von der eigenen Nachricht. */
  sharedContextVersion?: 1;
  /** POST /human-log: Nachrichten nur zwischen Menschen als Protokolleintrag fürs Company Brain. */
  humanLogVersion?: 1;
};

export type WorkforceChatResult = {
  version: 2;
  mode: "operational" | "conversation";
  agentId: string;
  agentName: string;
  reply: string;
  teamId?: string;
  routing?: TeamRouting;
};

export type WorkforceUserContext = {
  personId: string;
  displayName: string;
  role: "admin" | "user";
  type: "human";
  channel: "PortalChat";
  personalContext?: import("./personal-context").PersonalContext;
  taskTeamIds?: string[];
};

export interface WorkforceGateway {
  getDirectory(): Promise<WorkforceDirectory>;
  getN8nVersion(): Promise<string | null>;
  logHumanMessage(request: { sessionId: string; message: string; userContext: WorkforceUserContext }): Promise<void>;
  sendMessage(request: { agentId?: string; route?: { teamId: string }; sharedContext?: string; message: string; sessionId: string; teamId?: string; userContext: WorkforceUserContext; attachments?: readonly ChatAttachmentInput[]; stableFileRequests?: boolean }): Promise<WorkforceChatResult>;
}

/**
 * Gleichzeitige, identische Lesezugriffe auf die AI-Workforce teilen sich eine laufende Anfrage.
 * Keine Zwischenspeicherung: ist die Anfrage beendet, holt der nächste Aufruf wieder frisch.
 * Seitenaufrufe starten viele Portal-Routen parallel (Verzeichnis, Nachrichtenzentrale, Teams),
 * die sonst dieselben n8n-Fassaden mehrfach gleichzeitig abfragen. Jeder Aufrufer erhält eine eigene Kopie.
 */
type Store = Map<string, Promise<unknown>>;
const store: Store = ((globalThis as { __aiXforceSharedReads?: Store }).__aiXforceSharedReads ??= new Map());

/** Obergrenze für eine geteilte Abfrage: Endet sie nicht (trotz eigener Zeitlimits), warten sonst alle späteren Seitenaufrufe auf sie. */
export const SHARED_READ_DEADLINE_MS = 30000;

export function shareRead<T>(key: string, load: () => Promise<T>, deadlineMs = SHARED_READ_DEADLINE_MS): Promise<T> {
  let pending = store.get(key) as Promise<T> | undefined;
  if (!pending) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Die AI-Workforce hat nicht rechtzeitig geantwortet.")), deadlineMs);
    });
    const started: Promise<T> = Promise.race([load(), deadline])
      .finally(() => { clearTimeout(timer); if (store.get(key) === started) store.delete(key); });
    store.set(key, started);
    pending = started;
  }
  return pending.then(value => structuredClone(value));
}

/** Schlüssel je Fassade und Zugang, ohne das Token selbst im Speicher abzulegen. */
export function sharedReadKey(kind: string, url: string, token: string): string {
  return kind + "\n" + url + "\n" + createHash("sha256").update(token).digest("hex").slice(0, 16);
}

async function fetchDirectory(config: WorkforceConfig): Promise<WorkforceDirectory> {
  let response: Response;
  try {
    response = await fetch(config.directoryUrl, {
      method: "GET",
      headers: { "X-Internal-Token": config.headerToken, Accept: "application/json" },
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    throw new Error("Die AI-Workforce-Fassade ist nicht erreichbar.");
  }
  if (!response.ok) {
    throw new Error("Die AI-Workforce-Fassade meldet HTTP " + response.status +
      ". Bitte Webhook-Adresse und Header-Authentifizierung prüfen.");
  }
  let data: unknown;
  try { data = await response.json(); }
  catch { throw new Error("Die AI-Workforce-Fassade hat kein gültiges JSON geliefert."); }
  if (!data || typeof data !== "object") throw new Error("Ungültiges Verzeichnisformat.");
  const directory = data as Partial<WorkforceDirectory>;
  if (directory.version !== 1 || !Array.isArray(directory.agents) ||
      !Array.isArray(directory.experts) ||
      directory.agents.length > 200 || directory.experts.length > 200 ||
      !directory.agents.every(a => a && typeof a.id === "string" &&
        typeof a.name === "string" && typeof a.email === "string") ||
      !directory.experts.every(e => e && typeof e.name === "string" &&
        typeof e.description === "string")) {
    throw new Error("Ungültiges Verzeichnisformat der AI-Workforce-Fassade.");
  }
  return {
    version: 1,
    ...(directory.teamContext===true?{teamContext:true}:{}),
    ...(directory.personalContext===true?{personalContext:true}:{}),
    ...(directory.taskAccessVersion===1?{taskAccessVersion:1 as const}:{}),
    ...(directory.chatAttachmentsVersion===1?{chatAttachmentsVersion:1 as const}:{}),
    ...(directory.smartFilesVersion===1?{smartFilesVersion:1 as const}:{}),
    ...(directory.smartFilesVersion===1&&directory.smartFilesFormatsVersion===1?{smartFilesFormatsVersion:1 as const}:{}),
    ...(directory.teamRouteVersion===1?{teamRouteVersion:1 as const}:{}),
    ...(directory.sharedContextVersion===1?{sharedContextVersion:1 as const}:{}),
    ...(directory.humanLogVersion===1?{humanLogVersion:1 as const}:{}),
    agents: directory.agents.map(a => ({ id: a.id, name: a.name, email: a.email })),
    experts: directory.experts.map(e => ({ name: e.name, description: e.description })),
  };
}

export function createWorkforceGateway(config: WorkforceConfig): WorkforceGateway {
  return {
    // Gleichzeitige Seitenaufrufe teilen sich eine laufende Verzeichnisabfrage (Workforce Capabilities liest mehrere Workflows).
    getDirectory() {
      return shareRead(sharedReadKey("directory", config.directoryUrl, config.headerToken), () => fetchDirectory(config));
    },
    async getN8nVersion() {
      try {
        const url = new URL(config.directoryUrl);
        if (!url.pathname.endsWith("/directory")) return null;
        url.pathname = url.pathname.slice(0, -"/directory".length) + "/system-version";
        const response = await fetch(url, {
          method: "GET",
          headers: { "X-Internal-Token": config.headerToken, Accept: "application/json" },
          signal: AbortSignal.timeout(4000),
          cache: "no-store",
          redirect: "error",
        });
        if (!response.ok) return null;
        const data = await response.json();
        const value = data?.n8nVersion;
        return data?.version === 1 && typeof value === "string" && value.length <= 80 &&
          /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(value) ? value : null;
      } catch {
        // Optional capability: an older facade or missing metrics must not fail the connection test.
        return null;
      }
    },
    async logHumanMessage({ sessionId, message, userContext }) {
      if (!/^[a-f0-9]{40}$/.test(sessionId) || !message.trim() || message.length > 8000 || !/^portal:[a-f0-9]{40}$/.test(userContext.personId)) {
        throw new Error("Ungültiger Protokolleintrag.");
      }
      const url = new URL(config.directoryUrl);
      if (!url.pathname.endsWith("/directory")) throw new Error("Die Verzeichnis-URL muss auf /directory enden.");
      url.pathname = url.pathname.slice(0, -"/directory".length) + "/human-log";
      const { personId, displayName, role, type, channel } = userContext;
      const response = await fetch(url, {
        method: "POST",
        headers: { "X-Internal-Token": config.headerToken, "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ sessionId, message: message.trim(), userContext: { personId, displayName, role, type, channel } }),
        signal: AbortSignal.timeout(15000), cache: "no-store", redirect: "error",
      });
      if (!response.ok) throw new Error("Protokolleintrag nicht bestätigt (HTTP " + response.status + ").");
    },
    async sendMessage(request) {
      const { agentId="", route, sharedContext, message, sessionId, userContext, attachments=[], stableFileRequests=false } = request;
      const teamId = route ? route.teamId : request.teamId ?? "global";
      if ((route ? agentId !== "" : !/^[A-Za-z0-9_-]{3,80}$/.test(agentId)) ||
          (sharedContext !== undefined && (typeof sharedContext !== "string" || sharedContext.length > 8000)) ||
          typeof teamId!=="string"||!/^(global|default|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(teamId)||
          !message.trim() || message.length > 8000 ||
          !/^[a-f0-9]{40}$/.test(sessionId) ||
          !userContext || !/^portal:[a-f0-9]{40}$/.test(userContext.personId) ||
          typeof userContext.displayName !== "string" || !userContext.displayName.trim() ||
          userContext.displayName.length > 120 || /[\u0000-\u001f\u007f]/.test(userContext.displayName) ||
          !["admin", "user"].includes(userContext.role) || userContext.type !== "human" || userContext.channel !== "PortalChat") {
        throw new Error("Ungültige Chat-Eingabe.");
      }
      const url = new URL(config.directoryUrl);
      if (!url.pathname.endsWith("/directory")) {
        throw new Error("Die Verzeichnis-URL muss auf /directory enden.");
      }
      // REST-Fassade: dieselbe Basis und derselbe Header-Token, kein zweiter Zugang.
      url.pathname = url.pathname.slice(0, -"/directory".length) + "/chat-v2";
      const payload = { ...(route ? { route: { type: "team", teamId } } : { agentId, ...(teamId==="global"?{}:{teamId}) }),
        message: portalChatMessage(message), sessionId, userContext, ...(sharedContext ? { sharedContext } : {}) };
      const body=workforceAttachmentBody(payload,attachments,stableFileRequests);
      let response: Response;
      try {
        response = await fetch(url, {
          method: "POST",
          headers: {
            "X-Internal-Token": config.headerToken,
            ...(typeof body==="string"?{"Content-Type":"application/json"}:{}),
            Accept: "application/json",
          },
          body,
          signal: AbortSignal.timeout(180000),
          cache: "no-store",
          redirect: "error",
        });
      } catch {
        throw new Error(
          "Die Chat-Anfrage konnte nicht bestätigt werden. Bei Zeitüberschreitung kann der Auftrag trotzdem laufen; bitte nicht blind erneut senden."
        );
      }
      if (!response.ok) {
        throw new Error(
          "Die AI-Workforce-Fassade meldet HTTP " + response.status +
          ". Der Auftrag wurde möglicherweise nicht ausgeführt."
        );
      }
      let data: unknown;
      try { data = await response.json(); }
      catch { throw new Error("Die Chat-Fassade hat kein gültiges JSON geliefert."); }
      if (!data || typeof data !== "object") throw new Error("Ungültige Chat-Antwort.");
      const result = data as Partial<WorkforceChatResult>;
      // Both human roles use the same contract. Older facades may still return conversation mode.
      // Authorization is enforced before dispatch, never inferred from a response mode.
      const answeredBy = typeof result.agentId === "string" ? result.agentId : "";
      // Team als Empfänger: n8n nennt den gewählten Mitarbeiter samt Auswahl; ohne gültige Auswahl keine Anzeige.
      const routing = route ? parseTeamRouting(result.routing, teamId, answeredBy) : null;
      if (result.version !== 2 || (result.mode !== "operational" && result.mode !== "conversation") ||
          (route ? !routing : answeredBy !== agentId) ||
          (result.teamId??"global")!==teamId ||
          typeof result.agentName !== "string" || typeof result.reply !== "string" ||
          !result.reply.trim()) throw new Error("Ungültige Chat-Antwort.");
      return {
        version: 2, mode: result.mode, agentId: answeredBy, agentName: result.agentName, reply: result.reply, teamId,
        ...(routing ? { routing } : {}),
      };
    },
  };
}
