"use client";
import "./manual-helper.css";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ChatMarkdown } from "@/components/chat-markdown";
import { HELP_EVENT } from "@/lib/live-policy";

// Hilfe-Maskottchen: erscheint nur, wenn die Workforce das Systemhandbuch anbietet.
const maxQuestionLength = 1000;
const examples = ["Was kann das AI-XForce Portal?", "Welche KI-Mitarbeiter gibt es und wofür sind sie zuständig?", "Wie lege ich eine Aufgabe für einen KI-Mitarbeiter an?"];
type Entry = { id: number; role: "user" | "bot" | "error"; text: string; sources?: string[]; question?: string };

export function ManualHelper() {
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [motion, setMotion] = useState(false);
  const [unread, setUnread] = useState(false);
  const nextId = useRef(1);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const navy = `xfc-navy-${uid}`, cyan = `xfc-cyan-${uid}`, panelId = `xfc-panel-${uid}`, titleId = `xfc-title-${uid}`;

  useEffect(() => {
    let cancelled = false;
    fetch("/api/workforce/manual", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!cancelled && d?.available === true) setAvailable(true); })
      .catch(() => {});
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setMotion(!media.matches);
    update();
    media.addEventListener("change", update);
    return () => { cancelled = true; media.removeEventListener("change", update); };
  }, []);

  useEffect(() => { const show = () => setOpen(true); window.addEventListener(HELP_EVENT, show); return () => window.removeEventListener(HELP_EVENT, show); }, []);
  useEffect(() => { if (open) { setUnread(false); inputRef.current?.focus(); } }, [open]);
  useEffect(() => { threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight }); }, [entries, busy]);

  const close = useCallback(() => { setOpen(false); buttonRef.current?.focus(); }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  const ask = async (raw: string) => {
    const question = raw.trim();
    if (!question || busy || question.length > maxQuestionLength) return;
    const add = (e: Omit<Entry, "id">) => setEntries((list) => [...list, { ...e, id: nextId.current++ }]);
    add({ role: "user", text: question });
    setDraft("");
    setBusy(true);
    try {
      const response = await fetch("/api/workforce/manual", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question }) });
      const data = await response.json().catch(() => null);
      if (!response.ok || typeof data?.answer !== "string") throw new Error(typeof data?.error === "string" ? data.error : "Das Systemhandbuch hat nicht geantwortet.");
      add({ role: "bot", text: data.answer, sources: Array.isArray(data.sources) ? data.sources : [] });
      if (!document.getElementById(panelId)) setUnread(true);
    } catch (error) {
      add({ role: "error", text: error instanceof Error ? error.message : "Das Systemhandbuch hat nicht geantwortet.", question });
    } finally { setBusy(false); }
  };

  if (!available) return null;
  return <>
    {open && <section id={panelId} className="xfc-panel" role="dialog" aria-modal="false" aria-labelledby={titleId}>
      <header className="xfc-panel-head">
        <div><h2 id={titleId}>XForce AI Bot</h2><p>Fragen zum System – Antworten aus dem Systemhandbuch</p></div>
        <button type="button" className="xfc-panel-close" onClick={close} aria-label="Hilfe schließen">×</button>
      </header>
      <div className="xfc-thread" ref={threadRef} aria-live="polite">
        {!entries.length && <div className="xfc-empty">Frag mich etwas zu Portal, KI-Mitarbeitern, Workflows oder Tools.
          <div className="xfc-examples">{examples.map((q) => <button key={q} type="button" className="secondary" onClick={() => ask(q)}>{q}</button>)}</div></div>}
        {entries.map((e) => e.role === "user" ? <div key={e.id} className="xfc-msg user">{e.text}</div>
          : e.role === "bot" ? <div key={e.id} className="xfc-msg bot"><ChatMarkdown text={e.text}/>{!!e.sources?.length && <span className="xfc-sources">Quellen: {e.sources.join(", ")}</span>}</div>
          : <div key={e.id} className="xfc-msg error" role="alert">{e.text} {e.question && <button type="button" className="link-button" disabled={busy} onClick={() => ask(e.question!)}>Erneut fragen</button>}</div>)}
        {busy && <div className="chat-thinking" role="status"><span className="chat-thinking-orb" aria-hidden="true"><span>✦</span></span><span className="chat-thinking-copy"><span className="chat-thinking-title">Suche im Handbuch</span><span className="chat-thinking-subtitle">Ich prüfe Workflows, KI-Mitarbeiter und Tools.</span></span><span className="chat-thinking-dots" aria-hidden="true"><span/><span/><span/></span></div>}
      </div>
      <form className="xfc-form" onSubmit={(e) => { e.preventDefault(); void ask(draft); }}>
        <textarea ref={inputRef} rows={1} value={draft} maxLength={maxQuestionLength} placeholder="Deine Frage …" aria-label="Frage an das Systemhandbuch"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(draft); } }}/>
        <button type="submit" disabled={busy || !draft.trim()}>Fragen</button>
      </form>
      <p className="xfc-hint">Antworten können unvollständig sein. Nichts wird automatisch ausgeführt.</p>
    </section>}
    <div className="xfc-launcher" data-open={open} data-motion={motion ? "on" : "off"} data-unread={unread} data-busy={busy}>
      <button ref={buttonRef} type="button" className="xfc-button" aria-expanded={open} aria-controls={open ? panelId : undefined}
        aria-label={open ? "XForce AI Bot – Hilfe schließen" : "XForce AI Bot – Hilfe öffnen"} onClick={() => (open ? close() : setOpen(true))}>
        <svg className="xfc-icon" viewBox="0 0 112 112" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id={navy} x1="0" y1="0" x2="1" y2="1"><stop offset="0" className="xfc-navy-a"/><stop offset="1" className="xfc-navy-b"/></linearGradient>
            <radialGradient id={cyan}><stop offset="0" className="xfc-cyan-a"/><stop offset="1" className="xfc-cyan-b"/></radialGradient>
          </defs>
          <circle className="xfc-alert" cx="56" cy="56" r="55" fill="none" strokeWidth="2"/>
          <circle className="xfc-disc" cx="56" cy="56" r="52" fill={`url(#${navy})`} strokeWidth="2"/>
          <g className="xfc-face">
            <path className="xfc-antenna" d="M56 35 V22" strokeWidth="4" strokeLinecap="round"/>
            <circle className="xfc-spark" cx="56" cy="21" r="4.3" fill={`url(#${cyan})`}/>
            <rect className="xfc-head" x="25" y="35" width="62" height="47" rx="18" strokeWidth="3"/>
            <rect className="xfc-visor" x="33" y="47" width="46" height="23" rx="9"/>
            <rect className="xfc-eye" x="42" y="52" width="7" height="11" rx="3.5"/>
            <rect className="xfc-eye" x="63" y="52" width="7" height="11" rx="3.5"/>
          </g>
          <path className="xfc-close" d="M42 42 L70 70 M70 42 L42 70" strokeWidth="5" strokeLinecap="round"/>
        </svg>
      </button>
      <span className="xfc-tooltip" aria-hidden="true">Wie kann ich helfen?</span>
    </div>
  </>;
}
