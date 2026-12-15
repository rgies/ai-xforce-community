"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChatMarkdown } from "./chat-markdown";
import { useConfirmAction } from "./confirm-dialog";
import {
  BOARD_COLUMNS, boardColumns, costLabel, dependentPackages, isFinalSprint, packageColumn, pendingTitle,
  type BoardColumn, type SprintOrder, type SprintPackage, type SprintPending,
} from "@/lib/sprint-policy";
import { Avatars, Meter, pct, sprintApi, SprintApiError, StatusPill, useSprintSync, when, initials, type SprintDetailData } from "./sprint-ui";

type Act = (body: Record<string, unknown>, done?: (d: SprintDetailData) => string) => Promise<boolean>;
const typeLabel: Record<SprintPackage["type"], string> = { work: "Arbeit", approval: "Freigabe", action: "Aktion" };
const columnLabel: Record<BoardColumn, string> = { open: "Offen", working: "In Arbeit", waiting: "Wartet auf dich", scheduled: "Geplant", done: "Erledigt" };
const toolLabel = (t?: string) => t === "linkedin" ? "LinkedIn" : t === "landingpage" ? "Landingpage" : t || "Aktion";
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

export function SprintDetail({ orderId }: { orderId: string }) {
  const [data, setData] = useState<SprintDetailData | null>(null), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false), [showLog, setShowLog] = useState(false), [menu, setMenu] = useState(false), [selected, setSelected] = useState<string | null>(null);
  const { confirmAction, confirmationDialog } = useConfirmAction();
  const load = useCallback(() => {
    sprintApi<SprintDetailData>("?orderId=" + encodeURIComponent(orderId)).then(d => { setData(d); setError(""); })
      .catch(e => setError(e instanceof SprintApiError && e.status === 404 ? "Sprint nicht gefunden oder Team-Sprints nicht verfügbar." : e instanceof Error ? e.message : "Sprint nicht erreichbar."));
  }, [orderId]);
  useEffect(() => { load(); }, [load]);
  const resetPolling = useSprintSync(load, { active: data?.order.status === "running", intervalMs: 30000, maxPolls: 20 });
  const act: Act = async (body, done) => {
    if (busy) return false;
    setBusy(true); setError(""); setNotice("");
    try {
      const d = await sprintApi<SprintDetailData>("", { orderId, ...body });
      setData(d); setNotice(done ? done(d) : "Gespeichert."); resetPolling(); return true;
    } catch (e) {
      // Unklarer Ausgang: Stand neu lesen, nie automatisch erneut senden.
      setError(e instanceof Error ? e.message : "Sprint-Aktion nicht bestätigt."); load(); return false;
    } finally { setBusy(false); }
  };
  if (!data) return <section className="stack sprint-page"><Crumbs title="" />{error ? <div className="error" role="alert">{error} <button className="secondary" onClick={load}>Erneut prüfen</button></div> : <p className="sprint-muted">Sprint wird geladen …</p>}</section>;
  const { order, canAct } = data;
  const cols = boardColumns(order);
  const active = order.packages.filter(p => p.status !== "dropped");
  const passed = active.filter(p => p.status === "passed").length;
  const tools = [...new Set(order.packages.filter(p => p.type === "action" && p.status !== "dropped").map(p => toolLabel(p.tool)))];
  const pkg = selected ? order.packages.find(p => p.id === selected) ?? null : null;
  const cancel = () => confirmAction({ title: "Sprint abbrechen?", danger: true, confirmLabel: "Sprint endgültig abbrechen",
    description: <p>Alle offenen Arbeitspakete werden gestrichen, geplante Veröffentlichungen entfallen. Ein abgebrochener Sprint lässt sich nicht fortsetzen.</p>,
    onConfirm: () => void act({ action: "cancel" }, () => "Sprint abgebrochen.") });
  return <section className="stack sprint-page">
    <Crumbs title={order.title} />
    <header className="sprint-hero sprint-detail-hero">
      <div className="sprint-detail-top">
        <div className="sprint-detail-title">
          <div className="sprint-teaser-tag"><span className="sprint-eyebrow">TEAM-SPRINT</span><StatusPill status={order.status} dark />{order.testMode && <span className="sprint-test">TEST</span>}</div>
          <h1>{order.title}</h1>
          {order.goal && <p>{order.goal}</p>}
          <small>Verantwortlich: <b>{order.owner?.displayName ?? "nicht hinterlegt"}</b>{data.teamName && <> · {data.teamName}</>}</small>
        </div>
        <div className="sprint-detail-controls">
          <Avatars names={data.members.map(m => m.name)} />
          {canAct && <>
            <button className="sprint-ghost" disabled={busy} onClick={() => void act({ action: order.status === "stopped" ? "resume" : "stop" }, d => d.order.status === "stopped" ? "Sprint gestoppt. Es startet kein neues Arbeitspaket." : "Sprint fortgesetzt." + (d.overdue?.length ? " Verpasste Termine (" + d.overdue.join(", ") + ") liegen zur Entscheidung vor." : ""))}>
              {order.status === "stopped" ? "▶ Fortsetzen" : "■ Stoppen"}</button>
            <div className="sprint-menu" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMenu(false); }}>
              <button className="sprint-ghost" aria-label="Weitere Aktionen" aria-expanded={menu} disabled={busy} onClick={() => setMenu(v => !v)}>⋯</button>
              {menu && <div className="sprint-menu-panel" role="group" aria-label="Weitere Sprintaktionen"><button type="button" onClick={() => { setMenu(false); cancel(); }}>Sprint abbrechen …</button></div>}
            </div>
          </>}
          {!canAct && !isFinalSprint(order.status) && <span className="sprint-readonly">Nur lesen</span>}
        </div>
      </div>
      <div className="sprint-kpi-cards">
        <div><span>Fortschritt</span><div className="sprint-kpi-line"><strong>{passed} / {active.length} erledigt</strong><em>{pct(passed, active.length)} %</em></div>
          <div className="sprint-segments">{active.map(p => <span key={p.id} data-done={p.status === "passed"} title={p.id + " · " + p.title} />)}</div></div>
        <div><span>Agentenläufe</span><strong>{order.usage.runs} / {order.limits.maxRuns ?? "–"}</strong><Meter value={pct(order.usage.runs, order.limits.maxRuns)} /></div>
        <div><span>Budget</span><strong>{costLabel(order.usage, order.limits.maxCostUsd)}</strong><Meter value={pct(order.usage.costUsd, order.limits.maxCostUsd)} />
          {order.usage.costUnknownRuns > 0 && <small>{order.usage.costUnknownRuns} Läufe ohne Kostenangabe (z. B. Prüfer)</small>}</div>
        <div><span>Außenwirkung</span><strong>Nur nach Freigabe</strong><small>{tools.length ? tools.join(" · ") : "Keine Veröffentlichung geplant"}</small></div>
      </div>
    </header>
    {error && <div className="error" role="alert">{error} <button className="secondary" onClick={load}>Stand neu laden</button></div>}
    {notice && <p className="success" role="status">{notice}</p>}
    {order.pending && !isFinalSprint(order.status) && (canAct
      ? <DecisionCard key={order.pending.kind + (order.pending.packageId ?? "") + (order.pending.at ?? "")} order={order} pending={order.pending} busy={busy} act={act} open={setSelected} askConfirm={confirmAction} cancel={cancel} />
      : <div className="sprint-readonly-note"><strong>{order.pending.packageId ? order.pending.packageId + " · " + (order.packages.find(p => p.id === order.pending?.packageId)?.title ?? "") : pendingTitle[order.pending.kind]}</strong> wartet auf Freigabe durch {order.owner?.displayName ?? "den Verantwortlichen"} (Verantwortlicher).</div>)}
    {order.status === "done" && <p className="success">Sprint abgeschlossen: alle Arbeitspakete sind erledigt oder gestrichen.</p>}
    {order.status === "cancelled" && <p className="sprint-muted">Sprint abgebrochen.</p>}
    <div className="sprint-board-head"><h2>Arbeitspakete</h2>
      <span className="sprint-muted">{cols.done.filter(p => p.status === "passed").length} erledigt · {cols.working.length} in Arbeit · {cols.waiting.length} wartet auf dich · {cols.scheduled.length} geplant</span>
      <button className="secondary" aria-pressed={showLog} onClick={() => setShowLog(v => !v)}>{showLog ? "Protokoll ausblenden" : "Protokoll einblenden"}</button></div>
    <div className="sprint-board-wrap">
      <div className="sprint-board">{BOARD_COLUMNS.map(c => <div key={c.id} className="sprint-column" data-column={c.id}>
        <div className="sprint-column-head"><span><i aria-hidden="true" />{c.title}</span><span>{cols[c.id].length}</span></div>
        {!cols[c.id].length && c.id === "scheduled" && <small className="sprint-muted">Freigegebene Aktionen warten hier auf ihren Termin.</small>}
        {cols[c.id].map(p => <button type="button" key={p.id} className="sprint-card" data-column={c.id} data-dropped={p.status === "dropped"} onClick={() => setSelected(p.id)}>
          <span className="sprint-card-title"><small>{p.id}</small><b>{p.title}</b></span>
          {p.type === "action" && p.notBefore && <span className="sprint-scheduled">◷ Termin: {when(p.notBefore)}</span>}
          <span className="sprint-card-foot"><span className="sprint-person"><span className="sprint-avatar" aria-hidden="true">{initials(p.assignee)}</span>{p.assignee}</span>
            {p.status === "dropped" ? <span className="sprint-tag">gestrichen</span> : p.status === "passed" ? <span className="sprint-done" aria-label="erledigt">✓</span>
              : c.id === "working" && order.status === "running" ? <span className="sprint-spinner" aria-label="in Arbeit" /> : c.id === "open" && p.dependsOn.length ? <span className="sprint-tag">braucht {p.dependsOn.join(", ")}</span> : null}</span>
        </button>)}
      </div>)}</div>
      {showLog && <aside className="sprint-log" aria-label="Aktivitätsprotokoll"><div className="sprint-log-head"><h2>Aktivitätsprotokoll</h2><button className="secondary" onClick={() => setShowLog(false)} aria-label="Protokoll schließen">×</button></div>
        {!order.log.length && <p className="sprint-muted">Noch keine Einträge.</p>}
        <ol>{[...order.log].reverse().map((e, i) => <li key={i} data-action={e.action}><i aria-hidden="true" /><div><strong>{e.detail || e.action}</strong><small>{e.actor} · {when(e.at)}</small></div></li>)}</ol>
      </aside>}
    </div>
    {pkg && <PackageDrawer key={pkg.id} pkg={pkg} order={order} data={data} busy={busy} act={act} askConfirm={confirmAction} onClose={() => setSelected(null)} />}
    {confirmationDialog}
  </section>;
}

function Crumbs({ title }: { title: string }) {
  return <nav className="sprint-crumbs" aria-label="Pfad"><Link href="/dashboard/tasks">Aufträge</Link><span>/</span><Link href="/dashboard/tasks/sprints">Team-Sprints</Link>{title && <><span>/</span><strong className="sprint-clamp" title={title}>{title}</strong></>}</nav>;
}

type Confirm = ReturnType<typeof useConfirmAction>["confirmAction"];
function DecisionCard({ order, pending, busy, act, open, askConfirm, cancel }: { order: SprintOrder; pending: SprintPending; busy: boolean; act: Act; open: (id: string) => void; askConfirm: Confirm; cancel: () => void }) {
  const [text, setText] = useState(""), [runs, setRuns] = useState("10"), [cost, setCost] = useState("5"), [date, setDate] = useState("");
  const pkg = pending.packageId ? order.packages.find(p => p.id === pending.packageId) ?? null : null;
  const reply = (decision: string, extra: Record<string, unknown> = {}, msg = "Entscheidung übermittelt.") => void act({ action: "reply", decision, ...(text.trim() ? { text } : {}), ...extra }, () => msg);
  const reject = () => pkg && askConfirm({ title: "Ablehnen und " + pkg.id + " streichen?", danger: true, confirmLabel: "Ablehnen",
    description: <DropWarning order={order} id={pkg.id} />, onConfirm: () => void act({ action: "package", packageId: pkg.id, op: "drop", ...(text.trim() ? { text } : {}) }, d => "Abgelehnt, " + pkg.id + " gestrichen." + (d.blocked?.length ? " Blockiert: " + d.blocked.join(", ") + "." : "")) });
  const textarea = (label: string, placeholder: string) => <label className="sprint-field">{label}<textarea rows={3} maxLength={8000} value={text} onChange={e => setText(e.target.value)} placeholder={placeholder} /></label>;
  let body: ReactNode = null, buttons: ReactNode = null;
  if (pending.kind === "approval" || pending.kind === "action") {
    const deps = pkg?.dependsOn.map(id => order.packages.find(p => p.id === id)).filter((p): p is SprintPackage => !!p) ?? [];
    body = <>
      {pending.kind === "action" ? <ActionPreview pending={pending} /> : deps.length > 0 && <div className="sprint-decision-box">{deps.map(d => <button key={d.id} type="button" className="link-button" onClick={() => open(d.id)}>{d.id} · {d.title}: Ergebnis ansehen ↗</button>)}</div>}
      {textarea("Hinweis oder Änderungswunsch", "Optional bei Freigabe, Pflicht bei „Ändern“")}
      {pending.kind === "action" && <small>Freigabe gilt nur für diese Version. {pending.notBefore ? "Geplant ab " + when(pending.notBefore) + "." : "Wird sofort nach Freigabe ausgeführt."}</small>}
    </>;
    buttons = <>
      <button disabled={busy} onClick={() => pending.kind === "action"
        ? askConfirm({ title: toolLabel(pending.tool) + " freigeben?", confirmLabel: "Freigeben", description: <p>Genau dieser Inhalt wird {pending.notBefore ? "ab " + when(pending.notBefore) : "sofort"} veröffentlicht.</p>, onConfirm: () => reply("approve", {}, "Freigegeben.") })
        : reply("approve", {}, "Freigegeben.")}>Freigeben</button>
      <button className="secondary" disabled={busy || !text.trim()} onClick={() => reply("revise", {}, "Änderungswunsch übergeben.")}>Ändern</button>
      {pkg && <button className="sprint-danger-link" disabled={busy} onClick={reject}>Ablehnen</button>}
    </>;
  } else if (pending.kind === "question" || pending.kind === "execution" || pending.kind === "stuck") {
    const openPkgs = order.packages.filter(p => p.status === "open");
    body = <>
      {pending.kind === "stuck" && <div className="sprint-decision-box">{openPkgs.map(p => <button key={p.id} type="button" className="link-button" onClick={() => open(p.id)}>{p.id} · {p.title} öffnen ↗</button>)}
        <small>Pakete neu starten oder streichen und danach hier antworten, damit das Team weitermacht.</small></div>}
      {pkg && pending.kind !== "stuck" && <button type="button" className="link-button" onClick={() => open(pkg.id)}>{pkg.id} · {pkg.title} öffnen ↗</button>}
      {textarea("Deine Antwort", "Antwort an das Team")}
    </>;
    buttons = <button disabled={busy || !text.trim()} onClick={() => reply("answer", {}, "Antwort übergeben.")}>Antworten</button>;
  } else if (pending.kind === "limit") {
    body = <div className="sprint-inline-fields">
      <label className="sprint-field">+ Agentenläufe<input type="number" min={0} max={200} step={1} value={runs} onChange={e => setRuns(e.target.value)} /></label>
      <label className="sprint-field">+ Budget (US$)<input type="number" min={0} max={200} step={0.01} value={cost} onChange={e => setCost(e.target.value)} /></label>
    </div>;
    buttons = <>
      <button disabled={busy || (!Number(runs) && !Number(cost))} onClick={() => void act({ action: "budget", addRuns: Number(runs) || 0, addCostUsd: Math.round((Number(cost) || 0) * 100) / 100 }, d => "Grenzen erhöht." + (d.resumed ? " Sprint läuft weiter." : ""))}>Erhöhen & fortsetzen</button>
      <button className="sprint-danger-link" disabled={busy} onClick={cancel}>Sprint abbrechen …</button>
    </>;
  } else if (pending.kind === "overdue" && pkg) {
    body = <label className="sprint-field">Neuer Termin<input type="datetime-local" min={localInput(new Date())} value={date} onChange={e => setDate(e.target.value)} /></label>;
    buttons = <>
      <button disabled={busy} onClick={() => askConfirm({ title: "Jetzt veröffentlichen?", confirmLabel: "Jetzt veröffentlichen", description: <p>{pkg.id} · {pkg.title} wird beim nächsten Arbeitsschritt ausgeführt.</p>, onConfirm: () => reply("publish-now", {}, "Wird jetzt ausgeführt.") })}>Jetzt</button>
      <button className="secondary" disabled={busy || !date} onClick={() => reply("reschedule", { notBefore: new Date(date).toISOString() }, "Neuer Termin gesetzt.")}>Neuer Termin</button>
      <button className="sprint-danger-link" disabled={busy} onClick={() => askConfirm({ title: pkg.id + " streichen?", danger: true, confirmLabel: "Streichen", description: <DropWarning order={order} id={pkg.id} />, onConfirm: () => reply("drop", {}, pkg.id + " gestrichen.") })}>Streichen</button>
    </>;
  }
  return <section className="sprint-decision" aria-label="Deine Entscheidung">
    <div className="sprint-decision-main">
      <span className="sprint-decision-badge">DEINE ENTSCHEIDUNG{pending.packageId ? " · " + pending.packageId : ""}</span>
      <h2>{pkg?.title ?? pendingTitle[pending.kind]}</h2>
      <p className="sprint-prewrap">{pending.text}</p>
      {body}
    </div>
    <div className="sprint-decision-actions">{buttons}</div>
  </section>;
}

function ActionPreview({ pending }: { pending: SprintPending }) {
  const p = pending.payload ?? {}, seo = (p.seo ?? {}) as { title?: string; description?: string };
  return <div className="sprint-decision-box">
    <strong>{toolLabel(pending.tool)}</strong>
    {typeof p.content === "string" && <p className="sprint-prewrap">{p.content}</p>}
    {typeof p.imageLink === "string" && p.imageLink && <a href={p.imageLink} target="_blank" rel="noopener noreferrer">Bild ansehen ↗</a>}
    {typeof p.title === "string" && <span><b>Titel:</b> {p.title}</span>}
    {typeof p.slug === "string" && <span><b>Adresse:</b> …/{p.slug}</span>}
    {seo.title && <span><b>SEO:</b> {seo.title} – {seo.description}</span>}
    {typeof p.html === "string" && <details><summary>Seiteninhalt (HTML-Quelltext)</summary><pre className="sprint-code">{p.html}</pre></details>}
  </div>;
}

function DropWarning({ order, id }: { order: SprintOrder; id: string }) {
  const deps = dependentPackages(order.packages, id);
  return <p>{deps.length ? "Davon abhängige Pakete können danach nicht mehr starten: " + deps.join(", ") + "." : "Kein anderes offenes Paket hängt von " + id + " ab."}</p>;
}

function PackageDrawer({ pkg, order, data, busy, act, askConfirm, onClose }: { pkg: SprintPackage; order: SprintOrder; data: SprintDetailData; busy: boolean; act: Act; askConfirm: Confirm; onClose: () => void }) {
  const [hint, setHint] = useState(""), [assignee, setAssignee] = useState(pkg.assignee);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus(); const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", esc); return () => document.removeEventListener("keydown", esc); }, [onClose]);
  const column = packageColumn(pkg, order);
  const canEdit = data.canAct && !isFinalSprint(order.status);
  const cost = pkg.history.reduce((s, h) => s + (h.costUsd ?? 0), 0), unknown = pkg.history.some(h => h.verdict !== "restart" && h.costUsd === null);
  const deps = pkg.dependsOn.map(id => { const d = order.packages.find(p => p.id === id); return id + (d?.status === "passed" ? " ✓" : d?.status === "dropped" ? " (gestrichen)" : ""); });
  const op = (body: Record<string, unknown>, msg: (d: SprintDetailData) => string) => act({ action: "package", packageId: pkg.id, ...body }, msg);
  return <div className="sprint-drawer-layer">
    <button type="button" className="sprint-drawer-backdrop" aria-label="Paket-Detail schließen" onClick={onClose} />
    <aside className="sprint-drawer" aria-label={"Paket " + pkg.id}>
      <div className="sprint-drawer-head">
        <div className="sprint-drawer-meta"><small>{pkg.id} · {typeLabel[pkg.type]}</small>
          <span className="sprint-pill" data-column={pkg.status === "dropped" ? "dropped" : column}>{pkg.status === "dropped" ? "Gestrichen" : columnLabel[column]}{pkg.attempts ? " · Versuch " + pkg.attempts : ""}</span>
          <button ref={close} className="secondary" aria-label="Schließen" onClick={onClose}>×</button></div>
        <h2>{pkg.title}</h2>
        <div className="sprint-drawer-facts"><span className="sprint-person"><span className="sprint-avatar" aria-hidden="true">{initials(pkg.assignee)}</span>{pkg.assignee}</span>
          {deps.length > 0 && <span>Braucht: {deps.join(", ")}</span>}
          {pkg.type !== "approval" && <span>Kosten bisher: {pkg.attempts * 2} Läufe · {unknown ? "≥ " : ""}{cost.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} US$</span>}</div>
      </div>
      <section><h3>Anweisung</h3><p className="sprint-prewrap">{pkg.description}</p><div className="sprint-criterion"><b>Prüfkriterium:</b> {pkg.acceptance}</div>
        {pkg.type === "action" && <small>{toolLabel(pkg.tool)} · {pkg.notBefore ? "Termin: " + when(pkg.notBefore) : "sofort nach Freigabe"}{pkg.execution ? " · " + pkg.execution.detail : ""}</small>}</section>
      {pkg.result && <section><h3>Ergebnis</h3>{pkg.result.summary && <p>{pkg.result.summary}</p>}{pkg.result.content && <details><summary>Vollständiges Ergebnis</summary><ChatMarkdown text={pkg.result.content} /></details>}</section>}
      {(pkg.history.length > 0 || pkg.feedback.length > 0) && <section><h3>Versuche</h3>
        {[...pkg.history].reverse().map((h, i) => <div key={i} className="sprint-attempt" data-verdict={h.verdict}>
          <div><strong>{h.verdict === "restart" ? "Neu gestartet" : "Versuch " + h.attempt + " · " + (h.verdict === "pass" ? "Prüfung bestanden" : h.verdict === "question" ? "Rückfrage" : "Prüfung nicht bestanden")}</strong><small>{h.agent} · {when(h.at)}{h.costUsd !== null && h.verdict !== "restart" ? " · " + h.costUsd.toLocaleString("de-DE", { maximumFractionDigits: 2 }) + " US$" : ""}</small></div>
          {h.reason && <p><b>{h.verdict === "question" ? "Frage:" : h.verdict === "restart" ? "Hinweis:" : "Prüfer:"}</b> {h.reason}</p>}
          {h.error && <p className="sprint-muted">Fehler: {h.error}</p>}
          {h.output && <details><summary>Ergebnis von Versuch {h.attempt} ansehen</summary><ChatMarkdown text={h.output} /></details>}
        </div>)}
        {pkg.feedback.length > 0 && <div className="sprint-entries"><b>Rückmeldungen</b>{pkg.feedback.map((f, i) => <p key={i}><small>{f.by} · {when(f.at)}</small> {f.text}</p>)}</div>}
      </section>}
      {pkg.hints.length > 0 && <section><h3>Hinweise</h3><div className="sprint-entries">{pkg.hints.map((f, i) => <p key={i}><small>{f.by} · {when(f.at)}</small> {f.text}</p>)}</div></section>}
      {canEdit && <section>
        <label className="sprint-field"><h3>Hinweis an {pkg.type === "approval" ? "das Team" : pkg.assignee}</h3><textarea rows={3} maxLength={2000} value={hint} onChange={e => setHint(e.target.value)} placeholder="z. B. Bitte einen Block mit Live-Demo einplanen." /></label>
        <small className="sprint-muted">Gilt nur für dieses Paket und fließt in den nächsten Versuch ein.</small>
        <div className="sprint-row-actions">
          <button disabled={busy || !hint.trim() || pkg.status !== "open"} onClick={() => void op({ op: "hint", text: hint }, () => "Hinweis an " + pkg.assignee + " übergeben.").then(ok => { if (ok) setHint(""); })}>Hinweis geben</button>
          <button className="secondary" disabled={busy} onClick={() => askConfirm({ title: pkg.id + " neu starten?", confirmLabel: "Neu starten", description: <p>Ergebnis und Versuchszähler werden zurückgesetzt{hint.trim() ? "; dein Hinweis wird mitgegeben" : ""}. Der Versuchszähler beginnt wieder bei 1.</p>,
            onConfirm: () => void op({ op: "restart", ...(hint.trim() ? { text: hint } : {}) }, () => pkg.id + " neu gestartet.").then(ok => { if (ok) setHint(""); }) })}>Neu starten</button>
        </div>
      </section>}
      {canEdit && pkg.status === "open" && <section className="sprint-drawer-change"><h3>Paket ändern</h3>
        {pkg.type !== "approval" && <div className="sprint-inline-fields"><label className="sprint-field">Zuständig<select value={assignee} onChange={e => setAssignee(e.target.value)}>
          {!data.members.some(m => m.name === pkg.assignee) && <option value={pkg.assignee}>{pkg.assignee}</option>}
          {data.members.map(m => <option key={m.id} value={m.name}>{m.name}</option>)}</select></label>
          <button className="secondary" disabled={busy || assignee === pkg.assignee} onClick={() => void op({ op: "reassign", assignee }, () => pkg.id + " ist jetzt bei " + assignee + ".")}>Übernehmen</button></div>}
        <div className="sprint-row-actions"><DropWarning order={order} id={pkg.id} />
          <button className="sprint-danger-outline" disabled={busy} onClick={() => askConfirm({ title: pkg.id + " streichen?", danger: true, confirmLabel: "Paket streichen", description: <DropWarning order={order} id={pkg.id} />,
            onConfirm: () => void op({ op: "drop" }, d => pkg.id + " gestrichen." + (d.blocked?.length ? " Blockiert: " + d.blocked.join(", ") + "." : "")) })}>Paket streichen</button></div>
      </section>}
    </aside>
  </div>;
}
