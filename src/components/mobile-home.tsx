"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChatApprovals } from "@/components/chat-approvals";
import { ChatMarkdown } from "@/components/chat-markdown";
import { InboxIndicator } from "@/components/inbox";
import { MobileHomeMenu, type HomeAccess } from "@/components/mobile-home-menu";
import { useVoiceRecorder, type VoiceProblem } from "@/components/use-voice-recorder";
import { INBOX_EVENT, type Approval, type InboxMessage } from "@/lib/approval-policy";
import { dayOverview, HOME_DESTINATIONS, homeCommand, namedAgent, outcomeTone, settledRequest, speakable, type DayOverview, type Settled } from "@/lib/mobile-home-policy";
import { ORB_LAYERS, ORB_VIEWBOX } from "@/lib/mobile-home-orb";
import { primeSpeech, speak, speechSupported, stopSpeech } from "@/lib/speech";
import type { Task, TaskList } from "@/lib/task-contract";
import { VOICE_PREFIX } from "@/lib/voice-policy";
import "./mobile-home.css";

/**
 * Mobile Startseite (Entscheidung 2026-12-23, Robert): Sprache oder Text statt Übersicht auf dem Smartphone.
 * Kein eigener Router und keine zweite Agenten-Laufzeit: Feste Befehle löst das Portal ohne Modell, alles andere geht als normale
 * Nachricht in den Portal-Chat (Rechte, Verbrauch, Notaus, Deduplizierung dort). Aufträge entstehen nur über die Freigabekarte.
 */
type View = "ready" | "intro" | "text" | "loading" | "thinking" | "overview" | "answer" | "unclear" | "micBlocked" | "misheard" | "failed";
type Tone = "idle" | "listen" | "transcribe" | "route" | "speak" | "confirm" | "success" | "error";
type Agent = { id: string; name: string };
type Directory = { agents: Agent[]; teams: { id: string }[]; route: boolean };
type Stored = Parameters<typeof settledRequest>[0][number];
type Answer = { agentName: string; text: string };

const INTRO_KEY = "xf-home-mic-intro", soundKey = (userId: string) => "xf-home-sound:" + userId;
const SETTLE_MS = 4000, SETTLE_MAX_MS = 200000, MISSING_MS = 30000;
const store = {
  get: (key: string) => { try { return window.localStorage.getItem(key); } catch { return null; } },
  set: (key: string, value: string) => { try { window.localStorage.setItem(key, value); } catch { /* Einstellung gilt dann nur bis zum Neuladen. */ } },
};
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
class HttpError extends Error { constructor(message: string, readonly status: number) { super(message); } }
async function api<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, body === undefined ? { cache: "no-store" } : { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => null) as { error?: unknown } | null;
  if (!response.ok || !data) throw new HttpError(typeof data?.error === "string" ? data.error : "Anfrage fehlgeschlagen.", response.status);
  return data as T;
}
/** Alle Seiten der aktiven Aufträge (höchstens fünf wie in der Nachrichtenzentrale). */
async function activeTasks(): Promise<{ tasks: Task[]; complete: boolean }> {
  const tasks: Task[] = [];
  let cursor: number | null = null;
  for (let page = 0; page < 5; page++) {
    const list: TaskList = await api<TaskList>("/api/workforce/tasks", { action: "list", view: "board", ...(cursor ? { cursor } : {}) });
    tasks.push(...list.tasks); cursor = list.nextCursor;
    if (!cursor) return { tasks, complete: true };
  }
  return { tasks, complete: false };
}

const Icon = ({ children, size = 22 }: { children: ReactNode; size?: number }) => <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
const MicIcon = () => <Icon size={30}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></Icon>;
const StopIcon = () => <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="2" /></svg>;
const KeyboardIcon = () => <Icon><rect x="2.5" y="6" width="19" height="12" rx="2.5" /><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M8 14h8" /></Icon>;
const SoundIcon = ({ on }: { on: boolean }) => <Icon><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />{on ? <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /> : <path d="m16 10 4.5 4.5M20.5 10 16 14.5" />}</Icon>;

/** Bewegt sich nur bei sichtbarem Tab und ohne „Bewegung reduzieren“ (CSS). */
function Orb({ tone, moving }: { tone: Tone; moving: boolean }) {
  const layer = (name: keyof typeof ORB_LAYERS) => <svg className={"mh-orb-" + name} viewBox={ORB_VIEWBOX} dangerouslySetInnerHTML={{ __html: ORB_LAYERS[name] }} />;
  return <div className="mh-orb" data-tone={tone} data-moving={moving} aria-hidden="true">
    <div className="mh-orb-box">{layer("back")}{layer("orbit")}{layer("core")}
      {tone === "confirm" ? <svg className="mh-orb-sign" viewBox={ORB_VIEWBOX}><g transform="translate(144 120) scale(1.333)" strokeWidth="1.7"><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></g></svg>
        : tone === "success" ? <svg className="mh-orb-sign" viewBox={ORB_VIEWBOX}><path d="m138 136 14 14 31-31" strokeWidth="5" /></svg>
          : tone === "error" ? <svg className="mh-orb-sign" viewBox={ORB_VIEWBOX}><path d="M160 120v18m0 9v3" strokeWidth="4" /></svg> : layer("wave")}
    </div>
  </div>;
}

export function MobileHome({ userId, name, access }: { userId: string; name: string; access: HomeAccess }) {
  const router = useRouter();
  const firstName = name.trim().split(/\s+/)[0] || "";
  const [view, setView] = useState<View>("ready"), [question, setQuestion] = useState(""), [draft, setDraft] = useState(""), [error, setError] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null), [overview, setOverview] = useState<DayOverview | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null), [approvals, setApprovals] = useState<Approval[]>([]);
  const [sound, setSound] = useState(false), [canSpeak, setCanSpeak] = useState(false), [speaking, setSpeaking] = useState(false), [soundNote, setSoundNote] = useState("");
  const [phoneHint, setPhoneHint] = useState(false), [visible, setVisible] = useState(true), [checking, setChecking] = useState(false);
  const soundRef = useRef(false), directory = useRef<Promise<Directory> | null>(null), partner = useRef<Agent | null>(null);
  const conversation = useRef<string | null>(null), pending = useRef<string | null>(null), pendingText = useRef("");
  // Jede neue Eingabe oder jedes Weggehen macht ältere Antworten ungültig: Sie bleiben im Chat, springen hier aber nicht mehr auf.
  const turn = useRef(0);
  const inputRef = useRef<HTMLTextAreaElement>(null), cardRef = useRef<HTMLDivElement>(null);
  const targets = HOME_DESTINATIONS.filter(d => d.href === "/dashboard/tasks" ? access.tasks : d.href === "/dashboard/teams" ? access.teams : d.href === "/dashboard/knowledge" ? access.knowledge : d.href === "/dashboard/activity" ? access.admin : true);

  const loadDirectory = useCallback(() => directory.current ??= api<{ configured: boolean; agents?: Agent[]; teams?: { id: string }[]; teamRouteVersion?: number }>("/api/workforce/directory")
    .then(d => ({ agents: d.agents ?? [], teams: d.teams ?? [], route: d.configured && d.teamRouteVersion === 1 }))
    .catch(e => { directory.current = null; throw e; }), []);

  useEffect(() => {
    void loadDirectory().catch(() => { /* Beim Senden wird erneut gelesen und dann gemeldet. */ });
    setCanSpeak(speechSupported()); setPhoneHint(/iPhone/.test(navigator.userAgent));
    const on = store.get(soundKey(userId)) === "1"; soundRef.current = on; setSound(on);
    return () => { turn.current++; stopSpeech(); };
  }, [loadDirectory, userId]);
  // Die Bildschirmtastatur verkleinert nur den sichtbaren Ausschnitt: Höhe mitführen, damit Eingabe und „Senden“ sichtbar bleiben.
  useEffect(() => {
    const viewport = window.visualViewport, root = document.documentElement;
    if (!viewport) return;
    const fit = () => { if (viewport.scale === 1) { root.style.setProperty("--mh-height", Math.round(viewport.height) + "px"); window.scrollTo(0, 0); } };
    fit(); viewport.addEventListener("resize", fit);
    return () => { viewport.removeEventListener("resize", fit); root.style.removeProperty("--mh-height"); };
  }, []);

  const silence = useCallback(() => { stopSpeech(); setSpeaking(false); }, []);
  const say = useCallback((text: string) => {
    setSoundNote("");
    speak(speakable(text), {
      start: () => setSpeaking(true), end: () => setSpeaking(false),
      fail: reason => { setSpeaking(false); setSoundNote(reason === "voice" ? "Auf diesem Gerät gibt es keine deutsche Stimme. Die Antwort steht als Text da." : "Der Browser hat den Ton blockiert. Tippe auf „Vorlesen“."); },
    });
  }, []);
  const show = useCallback((agentName: string, text: string) => {
    setAnswer({ agentName, text }); setView("answer"); cardRef.current?.scrollTo({ top: 0 });
    // Beim Ergebnis einer Freigabe reicht der Satz ohne die Verweise dahinter.
    if (soundRef.current && document.visibilityState === "visible") say(outcomeTone(text) ? text.split(" · [")[0] : text);
  }, [say]);

  const voice = useVoiceRecorder({
    onText: text => void ask(text, true),
    onError: (message: string, problem: VoiceProblem) => { setError(message); setView(problem === "mic" ? "micBlocked" : "misheard"); },
  });
  const { phase } = voice, recording = phase === "recording", busy = phase === "starting" || phase === "transcribing" || view === "thinking" || view === "loading";
  const recorderStop = useRef(voice.stop); recorderStop.current = voice.stop;
  // Beim Wechsel in eine andere App endet die Aufnahme sofort; das Gesagte bleibt erhalten. Vorlesen stoppt ebenfalls.
  useEffect(() => {
    const change = () => { const on = document.visibilityState === "visible"; setVisible(on); if (!on) { recorderStop.current(); silence(); } };
    change(); document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, [silence]);

  function begin(text: string): number {
    silence(); setSoundNote(""); setError(""); setAnswer(null); setOverview(null); setQuestion(text);
    return ++turn.current;
  }
  async function ask(raw: string, spoken = false) {
    const text = raw.trim();
    if (!text) return;
    const command = homeCommand(text, targets);
    if (command?.kind === "navigate") { silence(); router.push(command.href); return; }
    if (command) { await showOverview(text); return; }
    await send(text, spoken);
  }
  async function showOverview(text: string) {
    const run = begin(text);
    setView("loading");
    const [tasks, inbox] = await Promise.allSettled([access.tasks ? activeTasks() : Promise.resolve(null), api<{ messages: InboxMessage[]; partial: boolean }>("/api/workforce/inbox")]);
    if (run !== turn.current) return;
    if (tasks.status === "rejected" && inbox.status === "rejected") { setError("Der Überblick ist gerade nicht erreichbar."); setView("failed"); return; }
    const list = tasks.status === "fulfilled" ? tasks.value : null;
    // Abnahmen, Planfreigaben und neue Aufgaben stehen schon bei den Aufträgen.
    const messages = inbox.status === "fulfilled" ? inbox.value.messages.filter(m => m.kind !== "task").length : 0;
    const next = dayOverview({ tasks: list?.tasks ?? null, messages,
      partial: tasks.status === "rejected" || (list ? !list.complete : false) || inbox.status === "rejected" || inbox.value.partial });
    setOverview(next); setView("overview"); setDraft(""); cardRef.current?.scrollTo({ top: 0 });
    if (soundRef.current && document.visibilityState === "visible") say(next.spoken);
  }
  async function read(id: string, requestId: string): Promise<Settled> {
    return settledRequest((await api<{ messages: Stored[] }>("/api/chat/conversations/" + encodeURIComponent(id))).messages, requestId);
  }
  function answered(result: { agentId: string; agentName: string; reply: string }, agents: readonly Agent[]) {
    pending.current = null; setDraft("");
    // Weiterreden mit demselben KI-Mitarbeiter wie im Chat; neu gewählt wird erst in einem neuen Gespräch oder per Name.
    partner.current = agents.find(a => a.id === result.agentId) ?? partner.current;
    show(result.agentName, result.reply);
  }
  /**
   * Nach einem Fehler oder Verbindungsabbruch (iOS beendet Anfragen beim App-Wechsel) nur den gespeicherten Stand lesen, nie erneut senden.
   * `cause`: Meldung, falls die Nachricht gar nicht angenommen wurde; dann bleibt der Text zum Bearbeiten stehen.
   */
  async function settle(run: number, id: string, requestId: string, agents: readonly Agent[], cause: string, { once = false, refused = false } = {}) {
    const from = Date.now(), until = from + SETTLE_MAX_MS;
    for (;;) {
      let state: Settled | null = null;
      try { state = await read(id, requestId); } catch { /* Verbindung fehlt noch; später erneut lesen. */ }
      if (run !== turn.current) return;
      if (state?.state === "answered") { answered(state, agents); return; }
      // Ohne Antwort des Servers kann die Nachricht noch unterwegs sein: erst nach einer Wartezeit gilt sie als nicht gesendet.
      if (state?.state === "missing" && (refused || Date.now() - from > MISSING_MS)) { pending.current = null; setDraft(pendingText.current); setError(cause); setView("failed"); return; }
      if (state?.state === "uncertain" || once || Date.now() > until) { setView("unclear"); return; }
      await wait(SETTLE_MS);
      if (run !== turn.current) return;
    }
  }
  async function send(text: string, spoken: boolean) {
    const run = begin(text);
    setView("thinking"); setApprovals([]); pendingText.current = text;
    let agents: Agent[] = [], teamRoute = false;
    const requestId = crypto.randomUUID();
    let id = conversation.current;
    try {
      const d = await loadDirectory(); agents = d.agents; teamRoute = d.route && d.teams.length > 0;
      if (!agents.length) throw new HttpError("Dir ist aktuell kein KI-Mitarbeiter freigegeben.", 409);
      if (!id) id = (await api<{ conversation: { id: string } }>("/api/chat/conversations", {})).conversation.id;
      // Inzwischen abgebrochen oder neu gefragt: nichts mehr abschicken.
      if (run !== turn.current) return;
      conversation.current = id; setConversationId(id);
    } catch (e) {
      if (run !== turn.current) return;
      setDraft(text); setError(e instanceof HttpError ? e.message : "Keine Verbindung. Es wurde nichts gesendet."); setView("failed");
      return;
    }
    const agent = namedAgent(text, agents) ?? partner.current ?? null;
    const message = ((spoken ? VOICE_PREFIX : "") + text).slice(0, 8000);
    const direct = agent ?? agents[0];
    const recipient = !agent && teamRoute ? { route: { type: "team", teamId: "global" }, agentName: "alle" } : { agentId: direct.id, agentName: direct.name, teamId: "global" };
    pending.current = requestId;
    try {
      const result = await api<{ agentId: string; agentName: string; reply: string }>("/api/workforce/chat", { ...recipient, message, conversationId: id, requestId });
      if (run === turn.current) answered(result, agents);
    } catch (e) {
      if (run === turn.current) await settle(run, id, requestId, agents, e instanceof HttpError ? e.message : "Keine Verbindung. Es wurde nichts gesendet.", { refused: e instanceof HttpError });
    } finally {
      // Der Lauf kann eine Freigabe ausgelöst haben: Zähler und Freigabekarte sofort nachladen.
      window.dispatchEvent(new Event(INBOX_EVENT));
    }
  }
  async function check() {
    if (!conversation.current || !pending.current || checking) return;
    setChecking(true);
    const run = turn.current, d = await loadDirectory().catch(() => null);
    await settle(run, conversation.current, pending.current, d?.agents ?? [], "Die Nachricht wurde nicht angenommen.", { once: true, refused: true });
    setChecking(false);
  }
  // Nach einer Entscheidung schreibt der Server Ergebnis und Antwort ins Gespräch: die neueste Antwort zeigen.
  const delivered = useCallback(async () => {
    const id = conversation.current, run = turn.current;
    if (!id) return;
    try {
      const { messages } = await api<{ messages: Stored[] }>("/api/chat/conversations/" + encodeURIComponent(id));
      const last = messages.at(-1);
      if (run === turn.current && last?.role === "agent") show(last.agentName, last.content);
    } catch { /* Das Ergebnis steht im Chat. */ }
  }, [show]);

  // Neue Freigabe: an ihren Anfang rollen, damit zuerst zu lesen ist, was passieren soll.
  const revealApproval = useCallback((fresh?: boolean) => { const list = cardRef.current, card = list?.querySelector<HTMLElement>(".chat-approvals");
    if (fresh && list && card) list.scrollTo({ top: list.scrollTop + card.getBoundingClientRect().top - list.getBoundingClientRect().top }); }, []);

  function reset() { turn.current++; silence(); voice.abandon(); setView("ready"); setError(""); setQuestion(""); setSoundNote(""); }
  function newConversation() { reset(); conversation.current = null; partner.current = null; pending.current = null; setConversationId(null); setApprovals([]); setAnswer(null); setOverview(null); setDraft(""); }
  async function record() {
    turn.current++; silence(); setSoundNote(""); setError("");
    if (!store.get(INTRO_KEY) && view !== "intro") {
      const state = await navigator.permissions?.query({ name: "microphone" as PermissionName }).then(p => p.state).catch(() => null);
      if (state !== "granted") { setView("intro"); return; }
    }
    store.set(INTRO_KEY, "1");
    setView("ready"); await voice.start();
  }
  function openText() { silence(); if (view !== "failed") setError(""); turn.current++; setView("text"); requestAnimationFrame(() => inputRef.current?.focus()); }
  function toggleSound() {
    const on = !sound; setSound(on); soundRef.current = on; store.set(soundKey(userId), on ? "1" : "0"); setSoundNote("");
    if (on) primeSpeech(); else silence();
  }
  const prime = () => { if (soundRef.current) primeSpeech(); };
  function main() {
    if (recording) { prime(); voice.stop(); } else if (speaking) silence(); else if (!busy) void record();
  }

  const open = approvals.some(a => a.status === "pending"), outcome = answer ? outcomeTone(answer.text) : null;
  const text: { title: string; sub: string; status: string; tone: Tone } =
    recording ? { title: "Ich höre dir zu.", sub: "Sprich einfach in deinem Tempo.", status: "Aufnahme läuft", tone: "listen" }
      : phase === "starting" ? { title: "Mikrofon wird geöffnet.", sub: "Erlaube den Zugriff, wenn dein Browser fragt.", status: "Einen Moment", tone: "idle" }
        : phase === "transcribing" ? { title: "Ich schreibe mit.", sub: "Deine Aufnahme wird in Text umgewandelt.", status: "Transkribiert", tone: "transcribe" }
          : view === "intro" ? { title: "Mikrofon erlauben", sub: "Sprich deinen Auftrag direkt ein.", status: "Mikrofon aus", tone: "idle" }
            : view === "text" ? { title: "Wie kann ich helfen?", sub: "Du kannst deinen Auftrag auch tippen.", status: "Texteingabe", tone: "idle" }
              : view === "loading" ? { title: "Einen Moment.", sub: "Ich sehe in deinen Aufträgen nach.", status: "Überblick wird geladen", tone: "route" }
                : view === "thinking" ? { title: "Einen Moment.", sub: "Der passende KI-Mitarbeiter arbeitet daran.", status: "Anfrage wird verarbeitet", tone: "route" }
                  : view === "overview" ? { title: "Hier ist dein Überblick.", sub: "Du kannst direkt nachfragen.", status: speaking ? "Spricht" : "Überblick bereit", tone: speaking ? "speak" : "idle" }
                    : view === "answer" ? open ? { title: "Deine Entscheidung.", sub: "Prüfe die Angaben vor der Ausführung.", status: "Bestätigung erforderlich", tone: "confirm" }
                      : { title: outcome === "success" ? "Erledigt." : outcome === "error" ? "Das hat nicht geklappt." : "Hier ist die Antwort.", sub: "Du kannst direkt nachfragen.", status: speaking ? "Spricht" : outcome === "success" ? "Ausführung bestätigt" : outcome === "error" ? "Nicht ausgeführt" : "Antwort bereit", tone: outcome ?? (speaking ? "speak" : "idle") }
                      : view === "unclear" ? { title: "Ausgang noch unklar.", sub: "Der KI-Mitarbeiter hat vielleicht schon gehandelt.", status: "Keine Bestätigung erhalten", tone: "error" }
                        : view === "micBlocked" ? { title: "Mikrofon nicht verfügbar.", sub: "Du kannst sofort per Text weitermachen.", status: "Mikrofon aus", tone: "error" }
                          : view === "misheard" ? { title: "Das hat nicht geklappt.", sub: "Versuche es erneut oder nutze Text.", status: "Aufnahme nicht verarbeitet", tone: "error" }
                            : view === "failed" ? { title: "Nicht gesendet.", sub: "Dein Text ist noch da.", status: "Nicht ausgeführt", tone: "error" }
                              : { title: firstName ? "Hallo " + firstName + "." : "Hallo.", sub: "Was möchtest du erledigen?", status: "Bereit", tone: "idle" };
  const idle = phase === "idle", result = idle && (view === "answer" || view === "overview");
  const chatHref = conversationId ? "/dashboard/chat?conversation=" + encodeURIComponent(conversationId) : "/dashboard/chat";
  const mainLabel = recording ? "Aufnahme beenden" : speaking ? "Ausgabe anhalten" : busy ? "Mikrofon aus" : !voice.supported ? "Mikrofon nicht verfügbar" : result ? "Weiter sprechen" : "Tippen zum Sprechen";

  return <section className="mobile-home" data-view={idle ? view : phase} aria-label="Startseite">
    <header className="mh-top">
      <span className="mh-brand">{/* eslint-disable-next-line @next/next/no-img-element -- statisches App-Symbol */}<img src="/icons/app-192.png" alt="" width={32} height={32} />AI-XForce</span>
      <span className="mh-top-actions"><InboxIndicator /><MobileHomeMenu access={access} /></span>
    </header>
    <div className="mh-stage" data-compact={result || idle && view === "text"}>
      <div className="mh-head"><h1>{text.title}</h1><p>{text.sub}</p></div>
      <Orb tone={text.tone} moving={visible} />
      <p className="mh-status" data-tone={text.tone}><i aria-hidden="true" /><span role="status">{text.status}</span>{recording && <span aria-hidden="true">· {voice.time}</span>}</p>

      <div className="mh-cards" ref={cardRef}>
        {idle && view === "ready" && <button type="button" className="mh-suggestion" onClick={() => { prime(); void ask("Was steht heute an?"); }}><span>„Was steht heute an?“</span><span aria-hidden="true">→</span></button>}
        {idle && view === "intro" && <div className="mh-card"><b className="mh-label">Vor der ersten Aufnahme</b><p>Dein Browser fragt dich nach Zugriff. Du kannst jederzeit per Text fortfahren. Die Aufnahme wird nur in Text umgewandelt und nicht gespeichert.</p>
          <div className="mh-actions"><button type="button" className="mh-soft" onClick={openText}>Text nutzen</button><button type="button" onClick={() => void record()}>Mikrofon erlauben</button></div></div>}
        {recording && <div className="mh-card"><p>Tippe auf Stopp, wenn du fertig bist. Dein Text geht dann direkt an deine KI-Mitarbeiter.</p><div className="mh-actions"><button type="button" className="mh-soft" onClick={() => voice.stop(true)}>Aufnahme verwerfen</button></div></div>}
        {phase === "transcribing" && <div className="mh-actions mh-single"><button type="button" className="mh-soft" onClick={reset}>Abbrechen</button></div>}
        {idle && view === "text" && <form className="mh-card" onSubmit={e => { e.preventDefault(); if (!draft.trim()) return; prime(); inputRef.current?.blur(); void ask(draft); }}>
          <label className="mh-label" htmlFor="mh-input">Deine Nachricht</label>
          <textarea id="mh-input" ref={inputRef} rows={3} maxLength={7900} value={draft} onChange={e => setDraft(e.target.value)} placeholder="Was steht heute an?" enterKeyHint="send"
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
          <div className="mh-actions"><button type="button" className="mh-soft" onClick={reset}>Schließen</button><button type="submit" disabled={!draft.trim()}>Senden</button></div></form>}
        {idle && (view === "thinking" || view === "loading") && <div className="mh-card"><b className="mh-label">Deine Anfrage</b><p className="mh-question">„{question}“</p>
          {view === "thinking" && <div className="mh-actions"><button type="button" className="mh-soft" onClick={newConversation}>Nicht warten</button></div>}
          {view === "thinking" && <small>Die Antwort steht danach auch im Chat.</small>}</div>}
        {idle && view === "overview" && overview && <div className="mh-card"><b className="mh-label">Dein Tag</b><p><strong>{overview.headline}</strong></p>
          {overview.lines.map(line => <p key={line}>{line}</p>)}
          {overview.items.length > 0 && <ul className="mh-items">{overview.items.map(i => <li key={i.id}><Link href={i.href}><span title={i.title}>{i.title}</span><small data-urgent={i.urgent}>{i.note}</small></Link></li>)}</ul>}
          {overview.more > 0 && <small>und {overview.more} weitere</small>}
          <div className="mh-actions">{access.tasks && <Link className="mh-button mh-soft" href="/dashboard/tasks">Aufträge öffnen</Link>}{canSpeak && !speaking && <button type="button" className="mh-soft" onClick={() => say(overview.spoken)}>Vorlesen</button>}</div></div>}
        {idle && view === "answer" && answer && <div className="mh-card"><b className="mh-label">{answer.agentName}</b><p className="mh-question">„{question}“</p><ChatMarkdown text={answer.text} />
          <div className="mh-actions"><Link className="mh-button mh-soft" href={chatHref}>Im Chat öffnen</Link>{canSpeak && !speaking && <button type="button" className="mh-soft" onClick={() => say(answer.text)}>Vorlesen</button>}<button type="button" className="mh-soft" onClick={newConversation}>Neues Gespräch</button></div>
          <small>KI kann Fehler machen. Inhalte können gespeichert werden.</small></div>}
        {idle && view === "answer" && <ChatApprovals conversationId={conversationId} onDelivered={delivered} onLayout={revealApproval} onState={setApprovals} />}
        {idle && view === "unclear" && <div className="mh-card"><p className="mh-question">„{question}“</p><p>Es wird nichts automatisch wiederholt. Prüfe erst den Stand.</p>
          <div className="mh-actions"><Link className="mh-button mh-soft" href={chatHref}>Im Chat öffnen</Link><button type="button" disabled={checking} onClick={() => void check()}>{checking ? "Wird geprüft …" : "Status prüfen"}</button></div></div>}
        {idle && view === "micBlocked" && <div className="mh-card" role="alert"><p>{error}</p><p>Den Zugriff änderst du in den Website-Einstellungen deines Browsers.</p>
          <div className="mh-actions"><button type="button" className="mh-soft" onClick={() => void record()}>Erneut versuchen</button><button type="button" onClick={openText}>Text nutzen</button></div></div>}
        {idle && view === "misheard" && <div className="mh-card" role="alert"><p>{error}</p>
          <div className="mh-actions"><button type="button" className="mh-soft" onClick={openText}>Text nutzen</button>{voice.retry ? <button type="button" onClick={() => { prime(); void voice.upload(voice.retry!); }}>Erneut umwandeln</button> : <button type="button" onClick={() => void record()}>Erneut aufnehmen</button>}</div></div>}
        {idle && view === "failed" && <div className="mh-card" role="alert"><p>{error}</p>{draft && <p className="mh-question">„{draft}“</p>}
          <div className="mh-actions"><button type="button" className="mh-soft" onClick={reset}>Schließen</button>{draft ? <button type="button" onClick={openText}>Text bearbeiten</button> : <button type="button" onClick={() => void showOverview(question)}>Erneut laden</button>}</div></div>}
      </div>
    </div>
    <footer className="mh-dock">
      <div className="mh-dock-row">
        <button type="button" className="mh-round" aria-label="Text eingeben" title="Text eingeben" disabled={recording || busy} aria-pressed={idle && view === "text"} onClick={openText}><KeyboardIcon /></button>
        <button type="button" className="mh-mic" aria-label={mainLabel} title={mainLabel} disabled={!recording && !speaking && (busy || !voice.supported)} onClick={main}>{recording || speaking ? <StopIcon /> : <MicIcon />}</button>
        <button type="button" className="mh-round" aria-label="Antworten vorlesen" title={sound ? "Vorlesen ausschalten" : "Vorlesen einschalten"} aria-pressed={sound} disabled={!canSpeak} onClick={toggleSound}><SoundIcon on={sound} /></button>
      </div>
      <p className="mh-dock-label" role={soundNote ? "status" : undefined}>{soundNote || (speaking && phoneHint ? "Kein Ton? Stummmodus am iPhone prüfen." : mainLabel)}</p>
    </footer>
  </section>;
}
