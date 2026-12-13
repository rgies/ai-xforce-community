"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { INBOX_EVENT } from "@/lib/approval-policy";
import { isLiveConnected } from "@/lib/live-client";
import { LIVE_CHAT_EVENT, LIVE_STATUS_EVENT } from "@/lib/live-policy";
import { findMention, insertMention, leadingAgentMention } from "@/lib/chat-mentions";
import { ChatMarkdown } from "@/components/chat-markdown";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ImageLightbox } from "@/components/image-lightbox";
import { CHAT_FILE_ACCEPT, chatFileError, chatFileSize, chatFileType, isChatImage, chatAttachmentRetentionHint, type ChatAttachmentMeta } from "@/lib/chat-attachment-policy";
import { UserAvatar, useCurrentAvatar } from "@/components/user-avatar";
import { PEOPLE_RECIPIENT_ID, leadingPersonMention, personRecipient, recipientPersonId } from "@/lib/shared-chat-policy";
import { initials } from "@/lib/avatar-policy";
import { agentsForTeam, teamChatEntry, scopedAgentChatEntry, type PortalTeam } from "@/lib/team-access-policy";
import { TeamPlanCard } from "@/components/team-plan-card";
import { PersonnelPreview } from "@/components/personnel-preview";
import { PersonFile } from "@/components/person-file";
import type { DashboardAgent } from "@/lib/dashboard-portrait-policy";
import { agentChatHref } from "@/lib/dashboard-galaxy-policy";
import { TEAM_ROUTE_ID, type TeamRouting } from "@/lib/team-route-policy";
import { TEAM_RECIPIENT_ID, canApproveTeam, canReviseTeam, isTeamBusy, resolveTeamMention, GLOBAL_TEAM_ID, teamPlanAnchor, teamStatusContext, checkedTeamStatus, type TeamRun } from "@/lib/team-contract";

type Agent = { id: string; name: string; jobTitle?: string; image?: string; scopeId?:string };
type Person = { id: string; name: string; image: string | null; role?: string; teams?: string[] };
type Conversation = { id: string; title: string; createdAt: string; updatedAt: string; pinnedAt?: string | null; ownerId?: string; members?: Person[]; unread?: number };

// Pinned conversations first, then by last activity, matching the server order.
function sortConversations(list: Conversation[]) {
  return [...list].sort((a, b) => Number(Boolean(b.pinnedAt)) - Number(Boolean(a.pinnedAt))
    || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}
// Opening the chat continues the most recently active conversation, pinned or not.
function mostRecent(list: Conversation[]) {
  return list.reduce<Conversation | undefined>((best, c) => !best || Date.parse(c.updatedAt) > Date.parse(best.updatedAt) ? c : best, undefined);
}
type Message = {
  id: string;
  role: "user" | "agent";
  agentId: string;
  agentName: string;
  teamId?:string;
  content: string;
  status: "pending" | "completed" | "uncertain";
  createdAt: string;
  attachments?: ChatAttachmentMeta[];
  senderId?: string | null;
  senderName?: string | null;
  routing?: TeamRouting | null;
};

// All timestamps are stored as instants; grouping and display use the browser's local day.
const chatDate = new Intl.DateTimeFormat("de-DE", { dateStyle: "long" });
const chatTime = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" });
const chatFullDate = new Intl.DateTimeFormat("de-DE", { dateStyle: "full", timeStyle: "medium" });
function chatDay(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : chatDate.format(date);
}

const JUMP_THRESHOLD = 160;

// Marks the search hit without changing the stored title; skips locales where lowercasing changes length.
function highlightTitle(title: string, term: string) {
  const lower = title.toLocaleLowerCase("de");
  const index = term ? lower.indexOf(term) : -1;
  if (index < 0 || lower.length !== title.length) return title;
  return <>{title.slice(0, index)}<mark>{title.slice(index, index + term.length)}</mark>{title.slice(index + term.length)}</>;
}

const PinIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 17v5M9 3h6l-1 6 4 4v2H6v-2l4-4z"/></svg>;
const TrashIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M5 6l1 14h12l1-14"/></svg>;
const CopyIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>;
const CheckIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>;

// Copies the stored message text (agent answers keep their Markdown); the header slot next to the time costs no extra space.
function ChatCopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  async function copy() {
    try { await navigator.clipboard.writeText(text); setState("copied"); } catch { setState("failed"); }
  }
  return <>
    <span className={"chat-copy-status " + state} role="status">{state === "copied" ? "Kopiert" : state === "failed" ? "Kopieren nicht möglich" : ""}</span>
    <button type="button" className={"chat-copy " + state} onClick={() => void copy()} aria-label="Nachricht kopieren" title="Kopieren">
      {state === "copied" ? <CheckIcon /> : <CopyIcon />}
    </button>
  </>;
}
const PencilIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>;

// The existing directory returns only authorized, validated portraits.
function LocalChatImage({file}:{file:File}){
  const [url,setUrl]=useState("");
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    setOpen(false);
    setUrl("");
    if(!isChatImage(chatFileType(file.name)??""))return;
    const local=URL.createObjectURL(file);setUrl(local);return()=>URL.revokeObjectURL(local);
  },[file]);
  return url?<><button type="button" className="xf-image-thumbnail" aria-label={file.name+" groß anzeigen"} onClick={()=>setOpen(true)}><img src={url} alt={file.name} style={{width:56,height:44,objectFit:"cover",borderRadius:5,display:"block"}}/></button>
    {open&&<ImageLightbox images={[{src:url,name:file.name,downloadUrl:url}]} initialIndex={0} onClose={()=>setOpen(false)}/>}</>:null;
}
function ChatAttachments({files}:{files:ChatAttachmentMeta[]}){
  const [selection,setSelection]=useState<{images:{src:string;name:string;downloadUrl:string}[];index:number}|null>(null);
  const images=files.filter(file=>file.id&&isChatImage(file.mimeType)).map(file=>{
    const downloadUrl="/api/chat/attachments/"+encodeURIComponent(file.id);
    return {src:downloadUrl+"?preview=1",name:file.name,downloadUrl};
  });
  return <>
    <div style={{display:"flex",gap:".4rem",flexWrap:"wrap",marginTop:".6rem"}}>{files.map((file,index)=>{
      const downloadUrl="/api/chat/attachments/"+encodeURIComponent(file.id);
      const imageIndex=images.findIndex(image=>image.downloadUrl===downloadUrl);
      return <span key={file.id||index} style={{padding:".3rem .5rem",border:"1px solid #d6e0ea",borderRadius:8,fontSize:".8rem"}}>
        {imageIndex>=0&&<button type="button" className="xf-image-thumbnail" aria-label={file.name+" groß anzeigen"} onClick={()=>setSelection({images,index:imageIndex})}><img loading="lazy" src={images[imageIndex].src} alt={file.name} style={{display:"block",maxWidth:180,maxHeight:120,objectFit:"contain",borderRadius:6}}/></button>}
        {file.id?<a href={downloadUrl} download={file.name}>📎 {file.name}</a>:<>📎 {file.name}</>} <small title={chatAttachmentRetentionHint(file)}>{chatFileSize(file.size)}</small>
      </span>;
    })}</div>
    {selection&&<ImageLightbox images={selection.images} initialIndex={selection.index} onClose={()=>setSelection(null)}/>}
  </>;
}
function ChatPortrait({ image, name, thinking = false }: { image?: string; name?: string; thinking?: boolean }) {
  const [failed, setFailed] = useState(false);
  // Ohne (ladbares) Bild zeigt ein KI-Mitarbeiter wie unter Teams einen Kreis mit Initialen.
  if (!thinking && !name && (!image || failed)) return null;
  const content = image && !failed
    ? <img src={image} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    : thinking ? <span>✦</span> : <span className="chat-sender-initials">{initials(name ?? "")}</span>;
  return <span className={thinking ? "chat-thinking-orb" : "chat-sender-portrait"} aria-hidden="true">{content}</span>;
}

function ChatIdentity({ onOpen, label, children }: { onOpen?: () => void; label: string; children: ReactNode }) {
  return onOpen ? <button type="button" className="chat-sender-identity chat-portrait-button" aria-label={label} title={label} onClick={onOpen}>{children}</button>
    : <span className="chat-sender-identity">{children}</span>;
}

class ChatApiError extends Error{constructor(message:string,readonly status:number){super(message);}}
async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...options });
  const data = await response.json();
  if (!response.ok) throw new ChatApiError(data.error || "Anfrage fehlgeschlagen.",response.status);
  return data as T;
}

function chatRequest(body:Record<string,unknown>,files:readonly File[]=[]):RequestInit{
  if(!files.length)return {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)};
  const form=new FormData();form.set("payload",JSON.stringify(body));files.forEach(file=>form.append("files",file,file.name));
  return {method:"POST",body:form};
}
function teamApi<T>(body:Record<string,unknown>,signal?:AbortSignal,files:readonly File[]=[]):Promise<T>{
  return api<T>("/api/workforce/team",{...chatRequest(body,files),signal});
}

/** Unter einer Antwort auf eine Team-Nachricht: warum dieser KI-Mitarbeiter, und andere fragen. */
function ChatRouting({routing,teamName,open,disabled,options,onToggle,onAsk,onChoose}:{routing:TeamRouting;teamName:string;open:boolean;disabled:boolean;options:{agentId:string;agentName:string}[];onToggle:()=>void;onAsk:(agentId:string)=>void;onChoose:()=>void}){
  return <div className="chat-routing">
    <span className="chat-routing-reason" title={routing.reason||undefined}>über {teamName} gewählt{routing.reason?" · "+routing.reason:""}</span>
    <button type="button" className="chat-routing-switch" aria-expanded={open} disabled={disabled} onClick={onToggle}>Andere fragen</button>
    {open&&<div className="chat-routing-options" role="group" aria-label="Anderen KI-Mitarbeiter fragen">
      {options.map(o=><button key={o.agentId} type="button" className="secondary" onClick={()=>onAsk(o.agentId)}>{o.agentName}</button>)}
      <button type="button" className="secondary" onClick={onChoose}>Andere wählen …</button>
    </div>}
  </div>;
}

export function ChatPanel({ initialAgentId,initialTeamId,initialConversationId,initialPersonId,admin=false }: { initialAgentId?: string;initialTeamId?:string;initialConversationId?:string;initialPersonId?:string;admin?:boolean } = {}) {
  const me = useCurrentAvatar();
  // Menschen im Chat: erreichbare Portal-Benutzer (Admins alle, sonst gemeinsames Team).
  const [people, setPeople] = useState<Person[]>([]);
  const [agents, setAgents] = useState<DashboardAgent[]>([]);
  const [teams,setTeams]=useState<PortalTeam[]>([]);
  const [teamFilter,setTeamFilter]=useState("");
  const [teamAvailable,setTeamAvailable]=useState(false);
  // Team als Empfänger (teamRouteVersion 1): n8n wählt den passenden KI-Mitarbeiter; ersetzt den Team-Plan im Chat.
  const [teamRoute,setTeamRoute]=useState(false);
  const [switchFor,setSwitchFor]=useState<string|null>(null);
  const [globalTeamAvailable,setGlobalTeamAvailable]=useState(false);
  const [scopedTeams,setScopedTeams]=useState(false);
  const [teamContext,setTeamContext]=useState(false);
  const [teamSnapshot,setTeamSnapshot]=useState<{conversationId:string;teamId:string;run:TeamRun|null;known:boolean;error:string}|null>(null);
  const [teamRefresh,setTeamRefresh]=useState(0);
  const [selectedAgentId, setSelectedAgentId] = useState("");
  // Personalakte im Seitenfenster: getrennte Identitäten für Menschen und KI-Mitarbeiter.
  const [profile, setProfile] = useState<{ kind: "agent" | "person"; id: string } | null>(null);
  const [profileRevision, setProfileRevision] = useState(0);
  const [profileDiscard, setProfileDiscard] = useState<(() => void) | null>(null);
  const profileState = useRef({ dirty: false, busy: false });
  const profileRef = useRef<HTMLDialogElement>(null);
  const reportProfileState = useCallback((dirty: boolean, busy: boolean) => { profileState.current = { dirty, busy }; }, []);
  function leaveProfile(next: () => void) {
    if (profileState.current.busy) return;
    if (profileState.current.dirty) setProfileDiscard(() => next); else next();
  }
  function openProfile(kind: "agent" | "person", id: string) {
    if (profile?.kind === kind && profile.id === id) return;
    leaveProfile(() => { profileState.current = { dirty: false, busy: false }; setProfileRevision(n => n + 1); setProfile({ kind, id }); });
  }
  function profileOpener(agentId?: string) {
    const agent = agentId && agentId !== TEAM_RECIPIENT_ID ? agents.find(a => a.id === agentId) : undefined;
    return agent ? () => openProfile("agent", agent.id) : undefined;
  }
  function personProfileOpener(personId: string) {
    // Die erreichbaren Personen aus der API, nicht historische Gesprächsteilnehmer, bestimmen den sichtbaren Einstieg.
    return personId && (personId === me.id || admin || people.some(p => p.id === personId)) ? () => openProfile("person", personId) : undefined;
  }
  function closeProfile() { leaveProfile(() => { profileState.current = { dirty: false, busy: false }; setProfile(null); }); }
  useEffect(() => { const el = profileRef.current; if (profile && el && !el.open) el.show(); }, [profile]);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [files,setFiles]=useState<File[]>([]);
  const [uploadsAvailable,setUploadsAvailable]=useState(false);
  const [teamUploadsAvailable,setTeamUploadsAvailable]=useState(false);
  const fileInputRef=useRef<HTMLInputElement>(null);
  const [caret, setCaret] = useState(0);
  const [activeOption, setActiveOption] = useState(0);
  const [sending, setSending] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  const [approveTarget,setApproveTarget]=useState<{conversationId:string;planId:string;revision:number;teamId:string;title:string;steps:number}|null>(null);
  const [waitingAgent, setWaitingAgent] = useState<Agent | null>(null);
  const [error, setError] = useState("");
  const [syncError, setSyncError] = useState("");
  const retryHistoryRef = useRef<(() => void) | null>(null);
  const stickToBottom = useRef(true);
  const [showJump, setShowJump] = useState(false);
  const [query, setQuery] = useState("");
  const [renameTarget, setRenameTarget] = useState<{ id: string; value: string } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [recipientOpen, setRecipientOpen] = useState(false);
  const [rowMenu, setRowMenu] = useState<{ id: string; top: number; left: number } | null>(null);
  // Phones only (CSS): the conversation list collapses behind a toggle so the chat itself gets the screen.
  const [listOpen, setListOpen] = useState(false);
  const rowMenuRef = useRef<HTMLDivElement>(null);
  const rowMenuTrigger = useRef<HTMLButtonElement | null>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const recipientRef = useRef<HTMLDivElement>(null);
  const recipientChipRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const sendingRef = useRef(false);
  const activeRef = useRef<string | null>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        // Chat history stays available even when the external AI-Workforce is offline.
        const [directoryResult, historyResult, teamResult] = await Promise.allSettled([
          api<{ configured: boolean; agents: DashboardAgent[]; teams?: PortalTeam[]; teamContext?:boolean; chatAttachmentsVersion?:1; teamRouteVersion?:1 }>("/api/workforce/directory?include=jobTitle,portrait"),
          api<{ conversations: Conversation[] }>("/api/chat/conversations"),
          teamApi<{version:number;available:boolean;globalAvailable?:boolean;scopedTeams?:boolean;teamAttachmentsVersion?:1}>({action:"capabilities"}),
        ]);
        const peopleList = await api<{ people: Person[] }>("/api/chat/people").then(v => v.people ?? []).catch(() => [] as Person[]);
        if (!cancelled) setPeople(peopleList);
        if (cancelled) return;
        if (directoryResult.status === "fulfilled") {
          const realAgents = directoryResult.value.agents ?? [];
          setTeams(directoryResult.value.teams??[]);
          const hasTeam=teamResult.status==="fulfilled"&&teamResult.value.version===1&&teamResult.value.available===true&&Boolean(directoryResult.value.configured);
          const route=Boolean(directoryResult.value.configured)&&directoryResult.value.teamRouteVersion===1;
          setTeamRoute(route);
          const hasGlobal=route||hasTeam&&teamResult.status==="fulfilled"&&teamResult.value.globalAvailable===true;
          setTeamAvailable(hasTeam);
          setGlobalTeamAvailable(hasGlobal);
          setTeamUploadsAvailable(hasTeam&&teamResult.status==="fulfilled"&&teamResult.value.teamAttachmentsVersion===1);
          setTeamContext(directoryResult.value.teamContext===true);
          setUploadsAvailable(directoryResult.value.chatAttachmentsVersion===1);
          setScopedTeams(hasTeam&&teamResult.status==="fulfilled"&&teamResult.value.scopedTeams===true&&directoryResult.value.teamContext===true);
          setAgents(realAgents);
          if(initialTeamId===GLOBAL_TEAM_ID&&!initialAgentId){
            setTeamFilter("");
            setSelectedAgentId(hasGlobal?TEAM_RECIPIENT_ID:"");
            if(!hasGlobal)setError("Der globale Team-Chat ist derzeit nicht verfügbar.");
          }else if(initialTeamId&&initialAgentId){
            const recipient=scopedAgentChatEntry(realAgents,directoryResult.value.teams??[],initialTeamId,initialAgentId,directoryResult.value.teamContext===true);
            setTeamFilter(initialTeamId);
            setSelectedAgentId(recipient);
            if(!recipient)setError("Agent oder Teamkontext nicht freigegeben oder nicht verfügbar. Bitte einen gültigen Empfänger wählen.");
          }else if(initialTeamId){
            const known=(directoryResult.value.teams??[]).find(t=>t.id===initialTeamId);
            const entry=route&&known&&directoryResult.value.teamContext===true?(realAgents.some(a=>known.agentIds.includes(a.id))?"ready":"unknown"):teamChatEntry(realAgents,directoryResult.value.teams??[],initialTeamId,directoryResult.value.teamContext===true,hasTeam&&teamResult.status==="fulfilled"&&teamResult.value.scopedTeams===true);
            setTeamFilter(initialTeamId);
            setSelectedAgentId(entry==="ready"?TEAM_RECIPIENT_ID:"");
            if(entry!=="ready")setError(entry==="unknown"?"Dieses Team ist nicht freigegeben oder nicht mehr verfügbar.":entry==="context-unavailable"?"Der Teamkontext ist derzeit nicht verfügbar.":"Team-Aufträge sind aktuell nicht verfügbar. Du kannst einen freigegebenen KI-Mitarbeiter im Team auswählen.");
          }else setSelectedAgentId(initialAgentId ? (realAgents.find(a => a.id === initialAgentId)?.id || "") : (realAgents[0]?.id || ""));
          setConfigured(Boolean(directoryResult.value.configured));
        } else {
          setConfigured(false);
          setUploadsAvailable(false);
          setError("AI-Workforce derzeit nicht erreichbar. Gespeicherte Gespräche bleiben lesbar.");
        }
        if (historyResult.status === "fulfilled") {
          setConversations(historyResult.value.conversations);
          const requested = initialConversationId ? historyResult.value.conversations.find(c => c.id === initialConversationId)?.id : undefined;
          // Aus Dashboard oder Personalakte: das letzte Gespräch nur mit diesem Menschen, sonst ein neues mit ihm als Empfänger.
          const withPerson = initialPersonId ? mostRecent(historyResult.value.conversations.filter(c => c.members?.length === 1 && c.members[0].id === initialPersonId))?.id : undefined;
          if (initialPersonId) setSelectedAgentId(personRecipient(initialPersonId));
          const first = requested ?? withPerson ?? (initialAgentId || initialPersonId ? null : initialTeamId ? null : mostRecent(historyResult.value.conversations)?.id || null);
          activeRef.current = first;
          setActiveConversationId(first);
        } else {
          setError(historyResult.reason instanceof Error
            ? historyResult.reason.message : "Chat-Historie konnte nicht geladen werden.");
        }
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Chat konnte nicht geladen werden.");
      } finally {
        if (!cancelled) setLoadingConversations(false);
      }
    })();
    return () => { cancelled = true; };
  }, [initialAgentId,initialTeamId,initialConversationId,initialPersonId]);

  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      return;
    }
    setSyncError("");
    // When sending the very first message, avoid overwriting the optimistic entry.
    if (sendingRef.current) return;
    let cancelled = false;
    setLoadingMessages(true);
    void api<{ conversation: Conversation; messages: Message[] }>(
      "/api/chat/conversations/" + encodeURIComponent(activeConversationId),
    ).then(data => {
      if (cancelled) return;
      setMessages(data.messages);
      window.dispatchEvent(new Event(INBOX_EVENT));
      setConversations(previous => previous.map(c => c.id === activeConversationId ? { ...c, unread: 0 } : c));
      const lastUserMessage = [...data.messages].reverse().find(m => m.role === "user");
      // "Alle im Gespräch" nur, solange noch andere Menschen dabei sind (nach Verlassen sonst ein leerer Empfänger).
      const lastReply = [...data.messages].reverse().find(m => m.role === "agent");
      if (lastUserMessage && !lastUserMessage.agentId && conversations.find(c => c.id === activeConversationId)?.members?.length) setSelectedAgentId(PEOPLE_RECIPIENT_ID);
      // Nach einer Nachricht an ein Team geht es mit dem gewählten KI-Mitarbeiter weiter.
      else if (lastUserMessage?.agentId === TEAM_ROUTE_ID && lastReply?.routing && agents.some(a => a.id === lastReply.agentId)) {
        setTeamFilter(lastReply.routing.teamId === GLOBAL_TEAM_ID ? "" : lastReply.routing.teamId);
        setSelectedAgentId(lastReply.agentId);
      }
      else if (lastUserMessage && (agents.some(a => a.id === lastUserMessage.agentId)||lastUserMessage.agentId===TEAM_RECIPIENT_ID)) {
        const scope=lastUserMessage.teamId??GLOBAL_TEAM_ID;
        setTeamFilter(scope===GLOBAL_TEAM_ID?"":scope);
        setSelectedAgentId(lastUserMessage.agentId);
      }
    }).catch(cause => {
      if (!cancelled) setSyncError(cause instanceof Error ? cause.message : "Verlauf konnte nicht geladen werden.");
    }).finally(() => {
      if (!cancelled) setLoadingMessages(false);
    });
    return () => { cancelled = true; };
  // Agents are initialized before the initial conversation ID is set.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConversationId]);

  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    if (stickToBottom.current) el.scrollTop = el.scrollHeight;
    setShowJump(el.scrollHeight - el.scrollTop - el.clientHeight > JUMP_THRESHOLD);
  }, [messages, sending, loadingMessages]);

  // The workspace fills the visible area below the unchanged hero; history scrolls inside it.
  useEffect(() => {
    const el = workspaceRef.current;
    if (!el) return;
    const top = (node: HTMLElement | null) => Math.max(0, Math.round((node?.getBoundingClientRect().top ?? 0) + window.scrollY)) + "px";
    // --chat-panel-top: on phones the panel sits below the (collapsible) conversation list.
    const measure = () => { el.style.setProperty("--chat-top", top(el)); el.style.setProperty("--chat-panel-top", top(panelRef.current)); };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [loadingConversations, listOpen]);

  // Auto-grow the composer up to its CSS max-height.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [input]);

  useEffect(() => {
    if (!recipientOpen) return;
    function outside(event: PointerEvent) {
      if (!recipientRef.current?.contains(event.target as Node)) setRecipientOpen(false);
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") { setRecipientOpen(false); recipientChipRef.current?.focus(); }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [recipientOpen]);

  // Row menu: focus the first entry, close on outside click, Escape, scrolling or resizing.
  useEffect(() => {
    if (!rowMenu) return;
    rowMenuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    function outside(event: PointerEvent) {
      const target = event.target as Node;
      if (!rowMenuRef.current?.contains(target) && !rowMenuTrigger.current?.contains(target)) setRowMenu(null);
    }
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") { setRowMenu(null); rowMenuTrigger.current?.focus(); }
    }
    function close(event: Event) { if (!rowMenuRef.current?.contains(event.target as Node)) setRowMenu(null); }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape);
      window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close);
    };
  }, [rowMenu]);

  // Only fresh pending messages need periodic history reads. Old/uncertain requests
  // remain visible and are checked on tab return, never resubmitted.
  const activeConversation = conversations.find(c => c.id === activeConversationId);
  const shared = !!activeConversation?.members?.length;
  const pendingUntil = messages.reduce((until, item) => item.role === "user" && item.status === "pending"
    ? Math.max(until, Date.parse(item.createdAt) + 180_000 || 0) : until, 0);
  useEffect(() => {
    if (!activeConversationId || sending || mutating || loadingMessages) return;
    const id = activeConversationId;
    let cancelled = false, inFlight = false, lastAttempt = Date.now(), lastChange = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    function eligible() {
      return !cancelled && !sendingRef.current && activeRef.current === id && document.visibilityState === "visible";
    }
    function schedule() {
      if (timer) clearTimeout(timer);
      // Gemeinsame Gespräche: mit Live-Stream kommen Änderungen sofort; ohne ihn alle 5 s nachsehen, höchstens 30 Minuten ohne neue Nachricht.
      if (eligible() && (Date.now() + 5000 <= pendingUntil || shared && !live && Date.now() - lastChange < 30 * 60_000)) timer = setTimeout(() => void refresh(), 5000);
    }
    async function refresh() {
      if (!eligible() || inFlight) return;
      if (timer) clearTimeout(timer);
      inFlight = true;
      lastAttempt = Date.now();
      try {
        const data = await api<{ conversation: Conversation; messages: Message[] }>(
          "/api/chat/conversations/" + encodeURIComponent(id), { signal: controller.signal });
        if (cancelled || sendingRef.current || activeRef.current !== id) return;
        // Do not touch the composer or recipient; skip identical snapshots.
        setMessages(previous => { if (JSON.stringify(previous) === JSON.stringify(data.messages)) return previous; lastChange = Date.now(); return data.messages; });
        // Der Abruf hat das Gespräch als gelesen markiert: Sprechblase danach neu zählen (das Live-Signal kam schon vorher an).
        if (shared) window.dispatchEvent(new Event(INBOX_EVENT));
        // Mitglieder und Besitzer kommen aus der Liste; der Einzelabruf liefert nur Titel und Zeiten.
        setConversations(previous => previous.map(item => item.id === id ? { ...item, ...data.conversation, ownerId: item.ownerId, members: item.members, pinnedAt: item.pinnedAt, unread: 0 } : item));
        setSyncError("");
      } catch {
        if (!cancelled && !sendingRef.current && activeRef.current === id) setSyncError("Chatverlauf konnte nicht synchronisiert werden.");
      } finally { inFlight = false; schedule(); }
    }
    function onReturn() {
      if (timer) clearTimeout(timer);
      if (!eligible()) return;
      if (Date.now() - lastAttempt >= 30_000 || Date.now() < pendingUntil) void refresh();
      else schedule();
    }
    retryHistoryRef.current = () => { void refresh(); };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    window.addEventListener("online", onReturn);
    schedule();
    return () => {
      cancelled = true; controller.abort(); if (timer) clearTimeout(timer);
      retryHistoryRef.current = null;
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("online", onReturn);
    };
  }, [activeConversationId, sending, mutating, loadingMessages, pendingUntil, shared, live]);

  // Live-Signale: offenes Gespräch sofort nachladen, die Liste (Ungelesen, neue Gespräche) kurz gebündelt.
  const reloadRef = useRef<() => Promise<void>>(async () => {});
  reloadRef.current = reloadConversations;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onChat = (e: Event) => {
      const id = (e as CustomEvent<{ conversationId: string }>).detail?.conversationId;
      if (id && id === activeRef.current) retryHistoryRef.current?.();
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { reloadRef.current().catch(() => { /* Liste bleibt */ }); }, 400);
    };
    const onStatus = (e: Event) => {
      const connected = !!(e as CustomEvent<{ connected: boolean }>).detail?.connected;
      setLive(connected);
      if (connected) retryHistoryRef.current?.(); // Lücke nachholen
    };
    setLive(isLiveConnected());
    window.addEventListener(LIVE_CHAT_EVENT, onChat);
    window.addEventListener(LIVE_STATUS_EVENT, onStatus);
    return () => { if (timer) clearTimeout(timer); window.removeEventListener(LIVE_CHAT_EVENT, onChat); window.removeEventListener(LIVE_STATUS_EVENT, onStatus); };
  }, []);

  const scopedAgents=useMemo(()=>agentsForTeam(agents,teams,teamFilter),[agents,teams,teamFilter]);
  // Gemeinsames Gespräch (D1): ein Team nur, wenn alle Menschen darin es nutzen dürfen; „alle“ nur unter Administratoren. Der Server prüft dasselbe.
  const otherHumans=useMemo(()=>{
    if(!shared||!activeConversation)return [];
    const ids=[activeConversation.ownerId,...(activeConversation.members??[]).map(m=>m.id)].filter((id):id is string=>!!id&&id!==me.id);
    return ids.map(id=>people.find(p=>p.id===id)??null);
  },[shared,activeConversation,people,me.id]);
  const routeAllowed=useCallback((teamId:string|null)=>{
    if(!teamRoute||!teamId)return false;
    if(teamId===GLOBAL_TEAM_ID)return !shared||admin&&otherHumans.every(p=>p?.role==="admin");
    const team=teams.find(t=>t.id===teamId);
    return !!team&&agents.some(a=>team.agentIds.includes(a.id))&&otherHumans.every(p=>!!p&&(p.role==="admin"||!!p.teams?.includes(team.name)));
  },[teamRoute,shared,admin,otherHumans,teams,agents]);
  const teamEntry=teamRoute?routeAllowed(teamFilter||GLOBAL_TEAM_ID):teamAvailable&&(teamFilter?scopedTeams&&scopedAgents.length>=2:globalTeamAvailable);
  const visibleAgents=useMemo<Agent[]>(()=>[...scopedAgents,...(teamEntry?[{id:TEAM_RECIPIENT_ID,name:teamFilter?"Gesamtes Team":"alle",jobTitle:teamRoute?"Passender KI-Mitarbeiter antwortet":teamFilter?"Aktuelles Team · Execution Plan":"Gesamte Workforce · Execution Plan"}]:[])],[scopedAgents,teamEntry,teamRoute,teamFilter]);
  const selectedScope=teamFilter||GLOBAL_TEAM_ID;
  const searchTerm = query.trim().toLocaleLowerCase("de");
  const visibleConversations = useMemo(() => {
    const sorted = sortConversations(conversations);
    return searchTerm ? sorted.filter(c => c.title.toLocaleLowerCase("de").includes(searchTerm)) : sorted;
  }, [conversations, searchTerm]);
  const mention = useMemo(() => findMention(input, caret), [input, caret]);
  // Erreichbare Menschen plus Mitglieder des offenen Gesprächs (auch wenn kein gemeinsames Team mehr besteht).
  const reachablePeople = useMemo<Person[]>(() => {
    const all = new Map(people.map(p => [p.id, p]));
    for (const m of activeConversation?.members ?? []) if (!all.has(m.id)) all.set(m.id, m);
    return [...all.values()].sort((a, b) => a.name.localeCompare(b.name, "de", { sensitivity: "base" }));
  }, [people, activeConversation]);
  const personTarget = recipientPersonId(selectedAgentId);
  const suggestions = useMemo(() => {
    if (!mention) return [];
    const term = mention.query.toLocaleLowerCase("de");
    const collective:Agent[]=teamRoute?[
      ...(teamFilter&&routeAllowed(teamFilter)?[{id:"mention:current",name:"Team",scopeId:teamFilter,jobTitle:"Aktuelles Team · passender KI-Mitarbeiter"}]:[]),
      ...(routeAllowed(GLOBAL_TEAM_ID)?[{id:"mention:global",name:"alle",scopeId:GLOBAL_TEAM_ID,jobTitle:"Alle Teams · passender KI-Mitarbeiter"}]:[]),
      ...teams.filter(t=>routeAllowed(t.id)&&!["team","alle"].includes(t.name.toLocaleLowerCase("de"))).map(t=>({id:"mention:"+t.id,name:t.name,scopeId:t.id,jobTitle:"Team · passender KI-Mitarbeiter"})),
    ]:globalTeamAvailable?[{id:"mention:global",name:"alle",scopeId:GLOBAL_TEAM_ID,jobTitle:"Gesamte Workforce · Execution Plan"}]:[];
    if(!teamRoute&&scopedTeams){
      if(teamFilter&&scopedAgents.length>=2)collective.unshift({id:"mention:current",name:"Team",scopeId:teamFilter,jobTitle:"Aktuell ausgewähltes Team"});
      collective.push(...teams.filter(t=>t.agentIds.length>=2&&!["team","alle"].includes(t.name.toLocaleLowerCase("de"))).map(t=>({id:"mention:"+t.id,name:t.name,scopeId:t.id,jobTitle:"Team · Execution Plan"})));
    }
    const humans:Agent[]=reachablePeople.map(p=>({id:personRecipient(p.id),name:p.name,jobTitle:"Mensch"}));
    return [...collective,...scopedAgents,...humans].filter(a=>a.name.toLocaleLowerCase("de").includes(term)).slice(0,8);
  }, [mention,globalTeamAvailable,scopedTeams,teamFilter,scopedAgents,teams,reachablePeople,teamRoute,routeAllowed]);
  const visibleOption = Math.min(activeOption, suggestions.length - 1);
  const statusContext=teamStatusContext(messages);
  const statusTeamId=statusContext?.teamId;
  const hasTeamMessages=!!statusContext;
  const snapshot=teamSnapshot?.conversationId===activeConversationId&&teamSnapshot?.teamId===statusTeamId?teamSnapshot:null;
  const teamRun=snapshot?.run??null;
  const expectsTeamRun=!!teamRun||statusContext?.confirmed===true;
  const planAnchor=teamRun?teamPlanAnchor(messages,teamRun.planId):null;
  const teamStatusKnown=!hasTeamMessages||snapshot?.known===true;
  const explicitTeam=resolveTeamMention(input,teamFilter,teams);
  const explicitAgent=explicitTeam?null:leadingAgentMention(input,agents);
  const teamTarget=explicitTeam!==null||(!explicitAgent&&selectedAgentId===TEAM_RECIPIENT_ID);
  const targetScope=explicitTeam?explicitTeam.teamId:selectedScope;
  const teamSendBlocked=teamRoute?teamTarget&&!routeAllowed(targetScope):teamTarget&&(!teamAvailable||!targetScope||(targetScope===GLOBAL_TEAM_ID?!globalTeamAvailable:!scopedTeams)||!teamStatusKnown||!!teamRun&&(!canReviseTeam(teamRun)||teamRun.teamId!==targetScope));

  // Read only: one visible-tab status poll per conversation while a plan is active.
  useEffect(()=>{
    if(!activeConversationId||!teamAvailable||!statusTeamId||sending||mutating||loadingMessages)return;
    const id: string=activeConversationId,scope:string=statusTeamId;
    let cancelled=false,inFlight=false;let timer:ReturnType<typeof setTimeout>|undefined;
    const controller=new AbortController();
    function schedule(delay:number){if(!cancelled&&document.visibilityState==="visible")timer=setTimeout(()=>void poll(),delay);}
    async function poll(){
      if(cancelled||inFlight||document.visibilityState!=="visible")return;
      if(timer)clearTimeout(timer);inFlight=true;
      try{
        const data=await teamApi<unknown>({action:"status",conversationId:id,teamId:scope},controller.signal);
        if(cancelled||activeRef.current!==id)return;
        const run=checkedTeamStatus(data,scope,expectsTeamRun);
        setTeamSnapshot({conversationId:id,teamId:scope,run,known:true,error:""});
        if(isTeamBusy(run))schedule(5000);
      }catch{
        if(cancelled||activeRef.current!==id)return;
        setTeamSnapshot(prev=>({conversationId:id,teamId:scope,run:prev?.conversationId===id&&prev.teamId===scope?prev.run:null,known:false,error:"Team-Status derzeit nicht bestätigt."}));
        schedule(10000);
      }finally{inFlight=false;}
    }
    function visible(){if(timer)clearTimeout(timer);if(document.visibilityState==="visible")void poll();}
    document.addEventListener("visibilitychange",visible);void poll();
    return()=>{cancelled=true;controller.abort();if(timer)clearTimeout(timer);document.removeEventListener("visibilitychange",visible);};
  },[activeConversationId,teamAvailable,statusTeamId,expectsTeamRun,sending,mutating,loadingMessages,teamRefresh]);

  function requestTeamApproval(){
    const id=activeRef.current,run=teamRun;
    if(!id||!run||!canApproveTeam(run)||!teamStatusKnown||sending||mutating||approveTarget)return;
    setApproveTarget({conversationId:id,planId:run.planId,revision:run.revision,teamId:run.teamId,title:run.plan?.title||"Team-Auftrag",steps:run.plan?.steps.length??0});
  }
  async function approveTeamPlan(){
    const target=approveTarget,id=activeRef.current,run=teamRun;
    setApproveTarget(null);
    if(!target||!id||!run||!canApproveTeam(run)||!teamStatusKnown||sending||mutating||id!==target.conversationId||run.planId!==target.planId||run.revision!==target.revision||run.teamId!==target.teamId){
      setError("Der Plan oder sein Status hat sich geändert. Bitte prüfe ihn erneut.");return;
    }
    setMutating(true);setError("");
    try{
      const data=await teamApi<{version:number;run:TeamRun}>({action:"approve",conversationId:id,planId:run.planId,revision:run.revision,teamId:run.teamId});
      if(activeRef.current===id)setTeamSnapshot({conversationId:id,teamId:run.teamId,run:data.run,known:true,error:""});
    }catch(cause){setError(cause instanceof Error?cause.message:"Freigabe nicht bestätigt.");}
    finally{setMutating(false);setTeamRefresh(v=>v+1);}
  }

  async function reloadConversations() {
    const data = await api<{ conversations: Conversation[] }>("/api/chat/conversations");
    setConversations(data.conversations);
  }

  async function reloadMessages(id: string) {
    const data = await api<{ conversation: Conversation; messages: Message[] }>(
      "/api/chat/conversations/" + encodeURIComponent(id),
    );
    if (activeRef.current === id) setMessages(data.messages);
  }

  async function createConversation() {
    const data = await api<{ conversation: Conversation }>("/api/chat/conversations", {
      method: "POST",
    });
    setConversations(previous => [data.conversation, ...previous]);
    stickToBottom.current = true;
    activeRef.current = data.conversation.id;
    setActiveConversationId(data.conversation.id);
    setMessages([]);
    setInput(""); setCaret(0); setFiles([]);
    return data.conversation;
  }

  async function newChat() {
    if (sending || mutating) return;
    setMutating(true); setError(""); setQuery(""); setListOpen(false);
    try {
      await createConversation();
      inputRef.current?.focus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Neuer Chat konnte nicht erstellt werden.");
    } finally { setMutating(false); }
  }

  function selectConversation(id: string) {
    setListOpen(false);
    if (sending || mutating || id === activeRef.current) return;
    stickToBottom.current = true;
    setError(""); setSyncError(""); setMessages([]); setInput(""); setCaret(0); setFiles([]);
    activeRef.current = id;
    setActiveConversationId(id);
  }

  async function removeConversation(id: string) {
    if (sending || mutating) return;
    setDeleteTarget(null);
    setMutating(true); setError("");
    try {
      await api<{ deleted: boolean }>("/api/chat/conversations/" + encodeURIComponent(id), {
        method: "DELETE",
      });
      const remaining = conversations.filter(c => c.id !== id);
      setConversations(remaining);
      if (activeRef.current === id) {
        const next = mostRecent(remaining)?.id || null;
        stickToBottom.current = true;
        activeRef.current = next;
        setActiveConversationId(next);
        setMessages([]); setFiles([]);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chat konnte nicht gelöscht werden.");
    } finally { setMutating(false); }
  }

  async function saveRename() {
    const target = renameTarget;
    if (!target || renaming) return;
    const title = target.value.replace(/\s+/g, " ").trim();
    if (!title) { setError("Bitte einen Namen für das Gespräch eingeben."); return; }
    if (conversations.find(c => c.id === target.id)?.title === title) { setRenameTarget(null); return; }
    setRenaming(true); setError("");
    try {
      const data = await api<{ conversation: Conversation }>("/api/chat/conversations/" + encodeURIComponent(target.id), {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }),
      });
      setConversations(previous => previous.map(c => c.id === data.conversation.id ? { ...c, title: data.conversation.title } : c));
      setRenameTarget(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Name konnte nicht gespeichert werden.");
    } finally { setRenaming(false); }
  }

  function openRowMenu(conversation: Conversation, trigger: HTMLButtonElement) {
    if (rowMenu?.id === conversation.id) { setRowMenu(null); return; }
    const rect = trigger.getBoundingClientRect(), width = 210, height = 150;
    rowMenuTrigger.current = trigger;
    setRowMenu({
      id: conversation.id,
      left: Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)),
      top: rect.bottom + 4 + height > window.innerHeight ? Math.max(8, rect.top - height - 4) : rect.bottom + 4,
    });
  }

  function rowMenuKeys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Tab") { setRowMenu(null); return; }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  }

  async function togglePin(conversation: Conversation) {
    setRowMenu(null); setError("");
    try {
      const data = await api<{ conversation: Conversation }>("/api/chat/conversations/" + encodeURIComponent(conversation.id), {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pinned: !conversation.pinnedAt }),
      });
      setConversations(previous => previous.map(c => c.id === data.conversation.id ? { ...c, pinnedAt: data.conversation.pinnedAt } : c));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Anheften konnte nicht gespeichert werden.");
    }
  }

  function jumpToLatest() {
    const el = threadRef.current;
    if (!el) return;
    stickToBottom.current = true;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ top: el.scrollHeight, behavior: reduced ? "auto" : "smooth" });
  }

  function updateInput(value: string, position: number) {
    setInput(value); setCaret(position); setActiveOption(0);
  }

  function chooseMention(agent: Agent) {
    if (!mention) return;
    const result = insertMention(input, mention, agent.name);
    setInput(result.text);
    setCaret(result.caret);
    if(agent.scopeId){setTeamFilter(agent.scopeId===GLOBAL_TEAM_ID?"":agent.scopeId);setSelectedAgentId(TEAM_RECIPIENT_ID);}
    else setSelectedAgentId(agent.id);
    setActiveOption(0);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(result.caret, result.caret);
    });
  }

  function addFiles(incoming:File[]) {
    if(!(teamTarget&&!teamRoute?teamUploadsAvailable:uploadsAvailable)||sending||mutating||loadingMessages){if(incoming.length)setError("Datei-Uploads sind für diesen Empfänger derzeit nicht verfügbar.");return;}
    const next=[...files,...incoming];const invalid=chatFileError(next);
    if(invalid){setError(invalid);return;}
    setFiles(next);setError("");
  }

  /** Nachricht an Menschen: speichert ohne KI-Aufruf; `person` holt einen Menschen dazu, sonst gehen sie an alle im Gespräch. */
  async function sendToPeople(text:string,person:Person|null){
    if(!text||sending||mutating||loadingConversations||loadingMessages)return;
    if(!person&&!shared){setError("Wähle einen Menschen als Empfänger.");return;}
    const selectedFiles=files;
    const invalidFiles=chatFileError(selectedFiles);if(invalidFiles){setError(invalidFiles);return;}
    stickToBottom.current=true;setError("");setSyncError("");setSending(true);setWaitingAgent(null);sendingRef.current=true;
    let id=activeRef.current;const requestId=crypto.randomUUID();
    try{
      if(!id)id=(await createConversation()).id;
      const conversationId=id;
      setMessages(previous=>[...previous,{id:requestId,role:"user",agentId:"",agentName:"",content:text,status:"completed",createdAt:new Date().toISOString(),senderId:me.id,senderName:me.name,
        attachments:selectedFiles.map(file=>({id:"",name:file.name,mimeType:chatFileType(file.name)!,size:file.size}))}]);
      setInput("");setCaret(0);setFiles([]);
      const already=activeConversation?.members?.some(m=>m.id===person?.id)||activeConversation?.ownerId===person?.id;
      await api<{ok:boolean}>("/api/chat/conversations/"+encodeURIComponent(conversationId)+"/messages",chatRequest({requestId,message:text,...(person&&!already?{add:[person.id]}:{})},selectedFiles));
      setSelectedAgentId(PEOPLE_RECIPIENT_ID);
    }catch(cause){
      if(cause instanceof ChatApiError&&[400,403,409,413].includes(cause.status)){setInput(text);setCaret(text.length);setFiles(selectedFiles);setMessages(previous=>previous.filter(m=>m.id!==requestId));}
      setError(cause instanceof Error?cause.message:"Senden fehlgeschlagen.");
    }finally{
      if(id){try{await reloadMessages(id);setSyncError("");}catch{setSyncError("Chatverlauf konnte nicht synchronisiert werden.");}}
      try{await reloadConversations();}catch{/* keep existing list */}
      sendingRef.current=false;setSending(false);
    }
  }
  async function sendMessage() {
    const text = input.trim();
    // Menschen: führende @Erwähnung oder gewählter Empfänger „Mensch“ bzw. „Alle im Gespräch“ (ohne @KI-Mitarbeiter/Team).
    const personMention=leadingPersonMention(text,reachablePeople);
    if(personMention){void sendToPeople(text,personMention);return;}
    if((personTarget||selectedAgentId===PEOPLE_RECIPIENT_ID)&&!text.startsWith("@")){void sendToPeople(text,personTarget?reachablePeople.find(p=>p.id===personTarget)??{id:personTarget,name:"",image:null}:null);return;}
    const mention=resolveTeamMention(text,teamFilter,teams);
    const scope=mention?mention.teamId:selectedScope;
    const direct=mention?null:leadingAgentMention(text,agents);
    if(text.startsWith("@")&&!mention&&!direct){setError("Unbekannter oder mehrdeutiger @Empfänger. Bitte Agent oder Team aus der Auswahl wählen.");return;}
    const isTeam=mention!==null||(!direct&&selectedAgentId===TEAM_RECIPIENT_ID);
    if(!scope){setError("Bitte zuerst ein konkretes Team auswählen.");return;}
    const scopeTeam=teams.find(t=>t.id===scope);
    const agent:Agent|undefined=isTeam?{id:TEAM_RECIPIENT_ID,name:scope===GLOBAL_TEAM_ID?"alle":scopeTeam?.name??"Team"}:scopedAgents.find(a=>a.id===(direct?.id??selectedAgentId));
    if(direct&&!agent){setError("Dieser Agent gehört nicht zum ausgewählten Team.");return;}
    if (!agent || !text || sending || mutating || loadingConversations || loadingMessages) return;
    if(files.length&&!(isTeam&&!teamRoute?teamUploadsAvailable:uploadsAvailable)){setError("Datei-Uploads sind für diesen Empfänger derzeit nicht verfügbar. Bitte Empfänger ändern oder Anhänge entfernen.");return;}
    const selectedFiles=files;
    const invalidFiles=chatFileError(selectedFiles);if(invalidFiles){setError(invalidFiles);return;}
    if(scope!==GLOBAL_TEAM_ID&&(!teamContext||!scopeTeam)){setError("Teamkontext nicht verfügbar. Bitte Team neu auswählen oder die Browserseite neu laden.");return;}
    if(isTeam&&teamRoute&&!routeAllowed(scope)){setError(shared?"Dieses Team dürfen nicht alle Menschen im Gespräch nutzen. Bitte ein gemeinsames Team oder einen KI-Mitarbeiter wählen.":"Dieses Team ist als Empfänger nicht verfügbar.");return;}
    if(isTeam&&!teamRoute&&(teamSendBlocked||scope!==GLOBAL_TEAM_ID&&(!scopeTeam||scopeTeam.agentIds.length<2))){setError("Team-Auftrag nicht verfügbar, Teamkontext geändert oder Plan bereits abgeschlossen. Für ein neues Ziel einen neuen Chat öffnen.");return;}
    const teamText=isTeam?(mention?.text??text):"";
    if(isTeam&&(!teamText||teamText.length>(teamRun&&!teamRoute?4000:8000))){setError(teamRoute?"Bitte eine Nachricht an das Team eingeben.":"Bitte ein Ziel oder eine konkrete Plananpassung eingeben.");return;}
    if(isTeam){setTeamFilter(scope===GLOBAL_TEAM_ID?"":scope);setSelectedAgentId(TEAM_RECIPIENT_ID);}
    else if(direct)setSelectedAgentId(direct.id);
    stickToBottom.current = true;
    setError(""); setSyncError(""); setSending(true); setWaitingAgent(agent); sendingRef.current = true;
    let id = activeRef.current;
    const requestId = crypto.randomUUID();
    try {
      if (!id) id = (await createConversation()).id;
      const conversationId = id;
      const routed=isTeam&&teamRoute;
      const optimistic: Message = {
        id: requestId, role: "user", agentId: routed?TEAM_ROUTE_ID:agent.id, agentName: agent.name, teamId:scope,
        content: routed?teamText:text, status: "pending", createdAt: new Date().toISOString(),
        attachments:selectedFiles.map(file=>({id:"",name:file.name,mimeType:chatFileType(file.name)!,size:file.size})),
      };
      setMessages(previous => [...previous, optimistic]);
      setInput(""); setCaret(0); setFiles([]);

      if(isTeam&&!teamRoute){
        const data=await teamApi<{version:number;run:TeamRun}>(teamRun?{action:"revise",conversationId,requestId,planId:teamRun.planId,revision:teamRun.revision,teamId:scope,feedback:teamText}:{action:"plan",conversationId,requestId,teamId:scope,goal:teamText},undefined,selectedFiles);
        if(activeRef.current===conversationId)setTeamSnapshot({conversationId,teamId:scope,run:data.run,known:true,error:""});
        setMessages(previous=>previous.map(m=>m.id===requestId?{...m,status:"completed" as const}:m));
        return;
      }
      const payload=routed?{route:{type:"team",teamId:scope},agentName:agent.name,message:teamText,conversationId,requestId}:{agentId:agent.id,agentName:agent.name,message:text,conversationId, requestId,teamId:scope};
      const result = await api<{ agentId: string; agentName: string; reply: string; routing?: TeamRouting }>("/api/workforce/chat",chatRequest(payload,selectedFiles));
      // Show the answer immediately, even if reloading the saved history fails.
      setMessages(previous => [...previous.map(m =>
        m.id === requestId ? { ...m, status: "completed" as const, agentName: routed ? m.agentName : result.agentName } : m
      ), {
        id: crypto.randomUUID(), role: "agent", agentId: routed ? result.agentId : agent.id,
        agentName: result.agentName, teamId:scope, content: result.reply,
        status: "completed", createdAt: new Date().toISOString(), routing: result.routing ?? null,
      }]);
      // Weiterreden mit dem gewählten KI-Mitarbeiter; neu gewählt wird nur bei erneutem @Team oder per „Andere fragen“.
      if(routed&&result.routing&&activeRef.current===conversationId&&agents.some(a=>a.id===result.agentId))setSelectedAgentId(result.agentId);
    } catch (cause) {
      // Restore only definitely rejected drafts, never ambiguous/duplicate executions.
      if(cause instanceof ChatApiError&&[400,413,429].includes(cause.status)){setInput(text);setCaret(text.length);setFiles(selectedFiles);}
      // Never retry automatically: the agent may already have acted.
      setError(cause instanceof Error ? cause.message : "Senden fehlgeschlagen.");
    } finally {
      if (id) {
        try { await reloadMessages(id); setSyncError(""); } catch { setSyncError("Chatverlauf konnte nicht synchronisiert werden."); }
      }
      try { await reloadConversations(); } catch { /* keep existing list */ }
      sendingRef.current = false;
      setSending(false);
      if(isTeam&&!teamRoute)setTeamRefresh(v=>v+1);
      // Der Auftrag kann eine Freigabe ausgelöst haben: Nachrichtenzähler der Kopfzeile sofort neu laden.
      window.dispatchEvent(new Event(INBOX_EVENT));
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (mention && suggestions.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault(); setActiveOption(index => (index + 1) % suggestions.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault(); setActiveOption(index => (index - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault(); chooseMention(suggestions[Math.max(0, visibleOption)]);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault(); void sendMessage();
    }
  }

  const planCard=teamRun?<TeamPlanCard key={teamRun.planId} run={teamRun} teamName={teamRun.teamId===GLOBAL_TEAM_ID?"alle":teams.find(t=>t.id===teamRun.teamId)?.name??"Nicht mehr verfügbares Team"} disabled={sending||mutating||!teamStatusKnown||teamRun.teamId!==GLOBAL_TEAM_ID&&!scopedTeams} onApprove={requestTeamApproval} onRevise={()=>{setTeamFilter(teamRun.teamId===GLOBAL_TEAM_ID?"":teamRun.teamId);setSelectedAgentId(TEAM_RECIPIENT_ID);inputRef.current?.focus();}}/>:null;

  if (loadingConversations) return <p className="muted">Gespräche und Agenten werden geladen …</p>;
  // Do not hide saved conversations when agents are unavailable.
  // Sending stays disabled until a valid agent list has loaded.

  const recipientName = selectedAgentId === PEOPLE_RECIPIENT_ID ? "Alle im Gespräch" : personTarget ? reachablePeople.find(p => p.id === personTarget)?.name ?? "Mensch"
    : visibleAgents.find(a => a.id === selectedAgentId)?.name ?? (visibleAgents.length || reachablePeople.length ? "Empfänger wählen" : "Keine Agenten verfügbar");
  const memberNames = (c?: Conversation) => (c?.members ?? []).map(m => m.name).join(", ");
  const showTeamContext = teams.length > 0 && teamContext || !!teamFilter;
  const teamLabel = teamFilter ? teams.find(t => t.id === teamFilter)?.name ?? "Nicht verfügbares Team" : "Global";
  const sendLabel = sending ? "Wird ausgeführt …" : teamTarget && !teamRoute ? (teamRun?"Plan anpassen":"Plan erstellen") : "Senden";
  const canAttach = teamTarget && !teamRoute ? teamUploadsAvailable : uploadsAvailable;
  const rowMenuConversation = rowMenu ? conversations.find(c => c.id === rowMenu.id) ?? null : null;
  const activeTitle = conversations.find(c => c.id === activeConversationId)?.title ?? "";

  return <div className="chat-workspace" ref={workspaceRef}>
    {approveTarget&&<ConfirmDialog title={"Plan V"+approveTarget.revision+" freigeben?"} confirmLabel="Freigeben & starten" onCancel={()=>setApproveTarget(null)} onConfirm={()=>void approveTeamPlan()}>
      <p>Die aufgeführten Arbeitsschritte werden nach deiner Freigabe gestartet.</p>
      <p className="xf-confirm-subject">{approveTarget.title}<br/><small>{approveTarget.steps} {approveTarget.steps===1?"Schritt":"Schritte"}</small></p>
      <p className="xf-confirm-note">Die Ausführung erfolgt durch die KI-Mitarbeiter des Plans.</p>
    </ConfirmDialog>}
    {deleteTarget && <ConfirmDialog title={deleteTarget.ownerId && deleteTarget.ownerId !== me.id ? "Gespräch verlassen?" : "Gespräch löschen?"} confirmLabel={deleteTarget.ownerId && deleteTarget.ownerId !== me.id ? "Verlassen" : "Gespräch löschen"} danger
      icon={<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2M5 6l1 14h12l1-14M10 10v6M14 10v6"/></svg>}
      onCancel={() => setDeleteTarget(null)} onConfirm={() => void removeConversation(deleteTarget.id)}>
      <p>{deleteTarget.ownerId && deleteTarget.ownerId !== me.id ? "Das Gespräch verschwindet aus deiner Liste; die anderen schreiben weiter." : deleteTarget.members?.length ? "Das Gespräch wird für alle Beteiligten dauerhaft gelöscht." : "Möchtest du dieses Gespräch dauerhaft löschen?"}</p>
      <p className="xf-confirm-subject" title={deleteTarget.title}><span className="xf-confirm-subject-title">{deleteTarget.title}</span></p>
      <p className="xf-confirm-note">Laufende Team-Aufträge werden dadurch nicht abgebrochen.</p>
    </ConfirmDialog>}
    <aside className={"chat-sidebar" + (listOpen ? " list-open" : "")} aria-label="Gespeicherte Gespräche">
      <div className="chat-sidebar-top">
      <button type="button" className="chat-new-button" onClick={() => void newChat()}
        disabled={sending || mutating}>+ Neuer Chat</button>
      <button type="button" className="chat-list-toggle" aria-expanded={listOpen} aria-controls="chat-conversation-list"
        title={activeTitle || "Deine Gespräche"} onClick={() => setListOpen(open => !open)}>
        <span className="chat-list-toggle-label">{activeTitle || "Deine Gespräche"}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d={listOpen ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"}/></svg>
      </button>
      </div>
      {conversations.length > 0 && <div className="chat-search">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input type="search" aria-label="Gespräche durchsuchen" placeholder="Gespräche durchsuchen …" value={query}
          onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Escape") setQuery(""); }} />
      </div>}
      <div className="chat-sidebar-heading"><span>Deine Gespräche</span>
        {searchTerm && <span className="chat-sidebar-count" role="status">{visibleConversations.length} Treffer</span>}</div>
      <div className="chat-conversation-list" id="chat-conversation-list">
        {conversations.length === 0 && <p className="chat-sidebar-empty">Noch keine Gespräche gespeichert.</p>}
        {searchTerm && visibleConversations.length === 0 && <div className="chat-sidebar-empty chat-search-empty">
          <span>Keine Gespräche zu „{query.trim()}“</span>
          <button type="button" className="secondary" onClick={() => setQuery("")}>Suche zurücksetzen</button>
        </div>}
        {visibleConversations.map((conversation, index) => <Fragment key={conversation.id}>
          {index === 0 && conversation.pinnedAt && <div className="chat-list-label">Angeheftet</div>}
          {index > 0 && !conversation.pinnedAt && visibleConversations[index - 1].pinnedAt && <hr className="chat-list-divider" />}
          {renameTarget?.id === conversation.id
          ? <form className="chat-conversation-rename" onSubmit={event => { event.preventDefault(); void saveRename(); }}>
            <input autoFocus aria-label="Neuer Name des Gesprächs" value={renameTarget.value} maxLength={120} disabled={renaming}
              onFocus={event => event.currentTarget.select()}
              onChange={event => setRenameTarget({ id: conversation.id, value: event.target.value })}
              onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); setRenameTarget(null); } }} />
            <button type="submit" className="chat-conversation-action" title="Namen speichern" aria-label="Namen speichern"
              disabled={renaming || !renameTarget.value.trim()}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>
            </button>
            <button type="button" className="chat-conversation-action" title="Abbrechen" aria-label="Umbenennen abbrechen"
              disabled={renaming} onClick={() => setRenameTarget(null)}>×</button>
          </form>
          : <div className={"chat-conversation-row" + (conversation.id === activeConversationId ? " selected" : "") + (rowMenu?.id === conversation.id ? " menu-open" : "")}>
          <button type="button" className="chat-conversation-choice"
            title={conversation.title} disabled={sending || mutating}
            aria-current={conversation.id === activeConversationId ? "page" : undefined}
            onClick={() => selectConversation(conversation.id)}
            onDoubleClick={() => setRenameTarget({ id: conversation.id, value: conversation.title })}>
            {highlightTitle(conversation.title, searchTerm)}
            {!!conversation.members?.length && <small className="chat-conversation-members">mit {memberNames(conversation)}</small>}
          </button>
          {!!conversation.unread && conversation.id !== activeConversationId && <b className="chat-unread" aria-label={conversation.unread + " ungelesen"}>{conversation.unread}</b>}
          <button type="button" className="chat-conversation-more" title="Weitere Aktionen"
            aria-label={'Aktionen für Gespräch "' + conversation.title + '"'} aria-haspopup="menu"
            aria-expanded={rowMenu?.id === conversation.id} aria-controls={rowMenu?.id === conversation.id ? "chat-row-menu" : undefined}
            onClick={event => openRowMenu(conversation, event.currentTarget)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>
          </button>
        </div>}
        </Fragment>)}
      </div>
      {rowMenuConversation && <div id="chat-row-menu" ref={rowMenuRef} className="chat-conversation-menu" role="menu"
        aria-label={'Aktionen für Gespräch "' + rowMenuConversation.title + '"'} style={{ top: rowMenu!.top, left: rowMenu!.left }} onKeyDown={rowMenuKeys}>
        {/* Umbenennen gilt für alle Beteiligten und bleibt dem Besitzer vorbehalten. */}
        {(!rowMenuConversation.ownerId || rowMenuConversation.ownerId === me.id) && <button type="button" role="menuitem" disabled={mutating || renaming}
          onClick={() => { setRowMenu(null); setRenameTarget({ id: rowMenuConversation.id, value: rowMenuConversation.title }); }}>
          <PencilIcon />Umbenennen
        </button>}
        <button type="button" role="menuitem" disabled={mutating} onClick={() => void togglePin(rowMenuConversation)}>
          <PinIcon />{rowMenuConversation.pinnedAt ? "Lösen" : "Anheften"}
        </button>
        <button type="button" role="menuitem" className="danger" disabled={sending || mutating}
          onClick={() => { setRowMenu(null); setDeleteTarget(rowMenuConversation); }}>
          <TrashIcon />{rowMenuConversation.ownerId && rowMenuConversation.ownerId !== me.id ? "Verlassen" : "Löschen"}
        </button>
      </div>}
    </aside>

    <div className="chat-panel" ref={panelRef}>
      <div className="chat-thread-frame">
      <div className="chat-thread" ref={threadRef} onScroll={event => {
        const el = event.currentTarget;
        const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
        stickToBottom.current = distance <= 48;
        setShowJump(distance > JUMP_THRESHOLD);
      }} role="log" aria-label="Chatverlauf" aria-live="polite">
        {loadingMessages && <p className="muted">Gespräch wird geladen …</p>}
        {!loadingMessages && messages.length === 0 && <div className="chat-empty">
          <h2>Was möchtest du erledigen?</h2>
          <p>Wähle einen KI-Mitarbeiter oder Menschen aus oder tippe <strong>@</strong>, um direkt zu wählen.</p>
        </div>}
        {!loadingMessages&&planCard&&!planAnchor&&<><p className="team-plan-note">Der ursprüngliche Team-Auftrag ist im geladenen Verlauf nicht vorhanden.</p>{planCard}</>}
        {messages.map((item, index) => <Fragment key={item.id}>
          {chatDay(item.createdAt) && (index === 0 || chatDay(item.createdAt) !== chatDay(messages[index - 1].createdAt)) &&
            <div className="muted" style={{ display: "flex", alignItems: "center", gap: ".75rem", fontSize: ".75rem", textAlign: "center" }}>
              <span aria-hidden="true" style={{ flex: 1, height: 1, background: "currentColor", opacity: .2 }} />
              <span>{chatDay(item.createdAt) === chatDay(new Date().toISOString()) ? "Heute, " : ""}{chatDay(item.createdAt)}</span>
              <span aria-hidden="true" style={{ flex: 1, height: 1, background: "currentColor", opacity: .2 }} />
            </div>}
          <div
          className={"chat-bubble " + (item.role === "user" && !(item.senderId && item.senderId !== me.id) ? "user" : "agent") + (item.role === "user" && item.senderId && item.senderId !== me.id ? " person" : "")}>
          <div className="chat-sender">
            <ChatIdentity onOpen={item.role === "user" ? personProfileOpener(item.senderId ?? me.id) : profileOpener(item.agentId)} label={"Personalakte von " + (item.role === "user" ? (item.senderId && item.senderId !== me.id ? item.senderName || "dieser Person" : me.name) : item.agentName) + " öffnen"}>
            {item.role === "user" && (item.senderId && item.senderId !== me.id
              ? <UserAvatar userId={item.senderId} name={item.senderName ?? ""} image={reachablePeople.find(p => p.id === item.senderId)?.image ?? null}/>
              : <UserAvatar/>)}
            {item.role === "agent" && <ChatPortrait key={agents.find(a => a.id === item.agentId)?.image ?? ""} image={agents.find(a => a.id === item.agentId)?.image} name={item.agentId !== TEAM_RECIPIENT_ID ? agents.find(a => a.id === item.agentId)?.name ?? item.agentName : undefined} />}
            <span>{item.role === "user"
              ? (item.senderId && item.senderId !== me.id ? (item.senderName || "Jemand") : "Du") + (item.agentId ? " → " + (agents.find(a => a.id === item.agentId)?.name || item.agentName) : shared ? "" : " → Mensch")
              : item.agentName}
            {item.teamId&&item.teamId!==GLOBAL_TEAM_ID&&item.agentId!==TEAM_RECIPIENT_ID&&item.agentId!==TEAM_ROUTE_ID&&<small> · {teams.find(t=>t.id===item.teamId)?.name??"Team"}</small>}</span>
            </ChatIdentity>
            <span className="chat-sender-meta">
              {item.content.trim() && <ChatCopyButton text={item.content} />}
              {chatDay(item.createdAt) && <time dateTime={item.createdAt} title={chatFullDate.format(new Date(item.createdAt))} style={{ whiteSpace: "nowrap" }}>{chatTime.format(new Date(item.createdAt))}</time>}
            </span>
          </div>
          {item.role === "agent"
            ? <ChatMarkdown text={item.content} />
            : <span className="chat-plain-text">{item.content}</span>}
          {Boolean(item.attachments?.length)&&<ChatAttachments files={item.attachments!}/>}
          {item.role === "agent" && item.routing && <ChatRouting routing={item.routing} teamName={item.routing.teamId===GLOBAL_TEAM_ID?"alle":teams.find(t=>t.id===item.routing!.teamId)?.name??item.routing.teamName}
            open={switchFor===item.id} disabled={sending||mutating} onToggle={()=>setSwitchFor(v=>v===item.id?null:item.id)}
            options={item.routing.alternatives.filter(a=>agents.some(x=>x.id===a.agentId))}
            onAsk={agentId=>{const r=item.routing!;setTeamFilter(r.teamId===GLOBAL_TEAM_ID?"":r.teamId);setSelectedAgentId(agentId);setSwitchFor(null);inputRef.current?.focus();}}
            onChoose={()=>{setSwitchFor(null);setRecipientOpen(true);}}/>}
          {item.role === "user" && item.status === "pending" &&
            <div className="chat-message-status">Bearbeitung angefragt · Status wird automatisch geprüft</div>}
          {item.role === "user" && item.status === "uncertain" &&
            <div className="chat-message-status">Antwortstatus unklar · bitte nicht blind erneut senden</div>}
        </div>
          {item.id===planAnchor&&planCard}
        </Fragment>)}
        {hasTeamMessages&&snapshot?.error&&<p className="team-plan-note" role="status">{snapshot.error} Bitte nicht erneut freigeben.</p>}
        {hasTeamMessages&&!teamAvailable&&<p className="team-plan-note">Team-Status nicht verfügbar. Gespeicherte Nachrichten bleiben lesbar.</p>}
        {sending && <div className="chat-thinking" role="status" aria-live="polite" aria-atomic="true">
          <ChatPortrait key={waitingAgent?.image ?? ""} image={waitingAgent?.image} thinking />
          <span className="chat-thinking-copy">
            <span className="chat-thinking-title">{waitingAgent?.name} arbeitet an deiner Antwort</span>
            <span className="chat-thinking-subtitle">Die AI-Workforce bearbeitet deine Nachricht.</span>
          </span>
          <span className="chat-thinking-dots" aria-hidden="true"><span /><span /><span /></span>
        </div>}
      </div>
      {showJump && <button type="button" className="chat-jump" onClick={jumpToLatest}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>
        Zur neuesten Nachricht
      </button>}
      </div>
      {configured === false && <p className="muted" role="status">
        Die AI-Workforce ist nicht verbunden oder vorübergehend nicht erreichbar. Gespeicherte Gespräche bleiben lesbar.
      </p>}
      {error && <p className="error" role="alert">{error}</p>}
      {syncError && activeConversationId && <p className="muted" role="status">{syncError} {<button type="button" className="secondary" disabled={sending || mutating || loadingMessages} onClick={() => retryHistoryRef.current?.()}>Erneut versuchen</button>}</p>}
      <div className="chat-dock">
      {/* Fester Hinweis (Entscheidung 2026-12-13): KI-Antworten prüfen; Inhalte gehen in Gedächtnis und Company Brain. */}
      <p className="chat-notice">KI kann Fehler machen. Inhalte können gespeichert werden.</p>
      <div className="chat-composer" onDragOver={event=>{if(event.dataTransfer.types.includes("Files"))event.preventDefault();}} onDrop={event=>{if(event.dataTransfer.files.length){event.preventDefault();addFiles(Array.from(event.dataTransfer.files));}}}>
        {explicitTeam&&explicitTeam.teamId===null&&<p className="muted" role="status">@Team benötigt einen ausgewählten Teamkontext. Für die gesamte Workforce nutze @alle.</p>}
        {files.length>0&&<div aria-label="Ausgewählte Anhänge" style={{display:"flex",gap:".5rem",flexWrap:"wrap"}}>{files.map((file,index)=><span key={index} style={{display:"inline-flex",alignItems:"center",gap:".4rem",border:"1px solid #d6e0ea",borderRadius:8,padding:".35rem .5rem",fontSize:".8rem"}}><LocalChatImage file={file}/>📎 {file.name} <small>{chatFileSize(file.size)}</small><button className="secondary" type="button" aria-label={file.name+" entfernen"} disabled={sending} onClick={()=>setFiles(previous=>previous.filter((_,i)=>i!==index))}>×</button></span>)}</div>}
        <div className="chat-bar">
          {canAttach&&<><input ref={fileInputRef} type="file" accept={CHAT_FILE_ACCEPT} multiple hidden onChange={event=>{addFiles(Array.from(event.currentTarget.files??[]));event.currentTarget.value="";}}/><button type="button" className="chat-icon-button" aria-label="Datei anhängen" disabled={sending||mutating||loadingMessages} title="PDF, Word, Excel, JPG, PNG, TXT, MD, CSV hinzufügen" onClick={()=>fileInputRef.current?.click()}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5 5 0 01-7.1-7.1l8.6-8.6a3.3 3.3 0 014.7 4.7l-8.6 8.6a1.7 1.7 0 01-2.4-2.4l7.9-7.9"/></svg></button></>}
          <div className="chat-recipient-picker" ref={recipientRef}>
            <button type="button" ref={recipientChipRef} className="chat-recipient-chip" aria-haspopup="true" aria-expanded={recipientOpen}
              aria-controls="chat-recipient-menu" title="Empfänger und Teamkontext wählen" disabled={sending}
              onClick={() => setRecipientOpen(open => !open)}>
              <span className="chat-recipient-name">{recipientName}</span>
              {showTeamContext && <span className="chat-recipient-team">· {teamLabel}</span>}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d={recipientOpen ? "M18 15l-6-6-6 6" : "M6 9l6 6 6-6"}/></svg>
            </button>
            {recipientOpen && <div id="chat-recipient-menu" className="chat-recipient-menu" role="group" aria-label="Empfänger wählen">
          {showTeamContext&&<><label htmlFor="chat-team-filter">Teamkontext</label><select id="chat-team-filter" value={teamFilter} disabled={sending||mutating||loadingMessages} onChange={e=>{
            const next=e.target.value;setTeamFilter(next);const list=agentsForTeam(agents,teams,next);
            if(selectedAgentId===TEAM_RECIPIENT_ID&&teamAvailable&&(next?scopedTeams&&list.length>=2:globalTeamAvailable))return;
            if(!list.some(a=>a.id===selectedAgentId))setSelectedAgentId(list[0]?.id??"");
          }}><option value="">Global · alle freigegebenen Agenten</option>{teamFilter&&!teams.some(t=>t.id===teamFilter)&&<option value={teamFilter}>Nicht verfügbares Team</option>}{teams.map(t=><option key={t.id} value={t.id} disabled={!teamContext}>{t.name}</option>)}</select></>}
          <label htmlFor="chat-agent">Nachricht an</label>
          <select id="chat-agent" aria-label="Agent auswählen" value={selectedAgentId}
            disabled={sending || visibleAgents.length === 0 && reachablePeople.length === 0}
            onChange={event => { setSelectedAgentId(event.target.value); setRecipientOpen(false); inputRef.current?.focus(); }}>
            {(!selectedAgentId||visibleAgents.length===0&&reachablePeople.length===0)&&<option value="">{visibleAgents.length||reachablePeople.length?"Empfänger auswählen":"Keine Agenten verfügbar"}</option>}
            {reachablePeople.length>0||shared?<optgroup label="KI-Mitarbeiter">{visibleAgents.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</optgroup>:visibleAgents.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
            {(reachablePeople.length>0||shared)&&<optgroup label="Menschen">{shared&&<option value={PEOPLE_RECIPIENT_ID}>Alle im Gespräch ({memberNames(activeConversation)})</option>}{reachablePeople.map(p=><option key={p.id} value={personRecipient(p.id)}>{p.name}</option>)}</optgroup>}
          </select>
            </div>}
          </div>
        <div className="chat-entry">
          {mention && suggestions.length > 0 && <div className="chat-suggestions"
            role="listbox" aria-label="Agenten-Schnellauswahl">
            {suggestions.map((agent, index) => <button type="button" role="option"
              aria-selected={index === visibleOption} key={agent.id}
              className={"chat-suggestion" + (index === visibleOption ? " active" : "")}
              onMouseDown={event => event.preventDefault()}
              onClick={() => chooseMention(agent)}>
              <span>@{agent.name}</span>{agent.jobTitle && <small>{agent.jobTitle}</small>}
            </button>)}
          </div>}
          <textarea ref={inputRef} rows={1} aria-label="Chat-Nachricht" aria-describedby="chat-ai-notice chat-input-keys" value={input}
            placeholder={teamTarget?(teamRun&&canReviseTeam(teamRun)?"Was soll am Plan geändert werden?":"Beschreibe dein Ziel für das Team …"):personTarget||selectedAgentId===PEOPLE_RECIPIENT_ID?"Nachricht an "+recipientName+" … @ holt KI-Mitarbeiter dazu":"Nachricht schreiben … @ für KI-Mitarbeiter oder Menschen"} maxLength={teamTarget&&teamRun?4000:8000}
            disabled={sending || mutating || loadingMessages || visibleAgents.length === 0 && reachablePeople.length === 0}
            onChange={event => updateInput(event.target.value, event.target.selectionStart)}
            onClick={event => setCaret(event.currentTarget.selectionStart)}
            onKeyUp={event => {
              if (!["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) {
                setCaret(event.currentTarget.selectionStart);
              }
            }}
            onKeyDown={handleKeyDown}
          />
          <span id="chat-input-keys" className="chat-visually-hidden">Enter senden · Shift+Enter Zeilenumbruch · @Name wählt Agent oder Team</span>
        </div>
          <button type="button" className={"chat-send" + (teamTarget && !sending ? " chat-send-text" : "")} aria-label={sendLabel} title={sendLabel}
            disabled={sending || mutating || loadingMessages || (!selectedAgentId&&!explicitTeam&&!explicitAgent) || !input.trim() || teamSendBlocked || (files.length>0&&!canAttach)}
            onClick={() => void sendMessage()}>
            {teamTarget && !sending ? sendLabel : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>}
          </button>
        </div>
      </div>
      <p id="chat-ai-notice" className="chat-visually-hidden">
        KI-generierte Inhalte können fehlerhaft sein. Prüfe wichtige Informationen und Ergebnisse vor ihrer Verwendung.
      </p>
      </div>
    </div>
    {profile && <dialog ref={profileRef} className="tw-drawer" aria-labelledby="chat-profile-title" onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); closeProfile(); } }}>
      {profile.kind === "person" ? <PersonFile key={profile.id} personId={profile.id} admin={admin} agents={agents} titleId="chat-profile-title" onClose={closeProfile} onOpenAgent={id => profileOpener(id)?.()} />
      : <PersonnelPreview key={profileRevision} admin={admin} initialAgent={profile.id} onEditState={reportProfileState}
        embedded={{ onClose: closeProfile, titleId: "chat-profile-title", chatHref: id => id === selectedAgentId ? null : agentChatHref(id) }} />}
    </dialog>}
    {profileDiscard && <ConfirmDialog title="Änderungen verwerfen?" danger confirmLabel="Verwerfen" onCancel={() => setProfileDiscard(null)} onConfirm={() => { const next = profileDiscard; setProfileDiscard(null); next(); }}>
      <p>Deine ungespeicherten Änderungen in der Personalakte gehen verloren.</p>
    </ConfirmDialog>}
  </div>;
}
