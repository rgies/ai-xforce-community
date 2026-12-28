"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChatMarkdown } from "./chat-markdown";
import { useConfirmAction } from "./confirm-dialog";
import {
  approachLabel, approachText, bestAvailable, BOARD_COLUMNS, boardColumns, costLabel, criterionDone, criterionLabel, dependentPackages, evaluationText, isFinalSprint, packageColumn, pendingTitle, planCheckText, SPRINT_APPROACHES, stepKindLabel,
  type BoardColumn, type SprintApproach, type SprintOrder, type SprintPackage, type SprintPending,
} from "@/lib/sprint-policy";
import { Avatars, Meter, pct, sprintApi, SprintApiError, StatusPill, useSprintSync, when, initials, type SprintDetailData } from "./sprint-ui";

/** Eine Rückmeldung gilt nur, bis der Sprint weiter ist: neue Entscheidung, Planung fertig oder Status geändert. */
const stage = (o: SprintOrder) => [o.status, o.planning, o.pending?.kind, o.pending?.at].join("|");

type Act = (body: Record<string, unknown>, done?: (d: SprintDetailData) => string) => Promise<boolean>;
const typeLabel: Record<SprintPackage["type"], string> = { work: "Arbeit", approval: "Freigabe", action: "Aktion" };
const columnLabel: Record<BoardColumn, string> = { open: "Offen", working: "In Arbeit", waiting: "Wartet auf dich", done: "Erledigt" };
const toolLabel = (t?: string) => t === "linkedin" ? "LinkedIn" : t === "landingpage" ? "Landingpage" : t || "Aktion";

export function SprintDetail({ orderId }: { orderId: string }) {
  const [data, setData] = useState<SprintDetailData | null>(null), [error, setError] = useState(""), [notice, setNotice] = useState<{ text: string; stage: string } | null>(null);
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
    setBusy(true); setError(""); setNotice(null);
    try {
      const d = await sprintApi<SprintDetailData>("", { orderId, ...body });
      setData(d); setNotice({ text: done ? done(d) : "Gespeichert.", stage: stage(d.order) }); resetPolling(); return true;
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
  const agile = order.approach === "agile", met = order.criteria.filter(criterionDone).length, evaluating = evaluationText(order);
  const tools = [...new Set(order.packages.filter(p => p.type === "action" && p.status !== "dropped").map(p => toolLabel(p.tool)))];
  const pkg = selected ? order.packages.find(p => p.id === selected) ?? null : null;
  const cancel = () => confirmAction({ title: "Sprint abbrechen?", danger: true, confirmLabel: "Sprint endgültig abbrechen",
    description: <p>Alle offenen Arbeitspakete werden gestrichen; ein gerade laufendes Paket läuft noch zu Ende. Bereits angefragte Freigaben in der Nachrichtenzentrale bleiben stehen. Ein abgebrochener Sprint lässt sich nicht fortsetzen.</p>,
    onConfirm: () => void act({ action: "cancel" }, () => "Sprint abgebrochen.") });
  return <section className="stack sprint-page">
    <Crumbs title={order.title} />
    <header className="sprint-hero sprint-detail-hero">
      <div className="sprint-detail-top">
        <div className="sprint-detail-title">
          <div className="sprint-teaser-tag"><span className="sprint-eyebrow">TEAM-SPRINT{order.approach && " · " + approachLabel[order.approach].toUpperCase()}</span><StatusPill status={order.status} dark />{order.testMode && <span className="sprint-test">TEST</span>}</div>
          <h1>{order.title}</h1>
          {order.goal && <p>{order.goal}</p>}
          <small>Verantwortlich: <b>{order.owner?.displayName ?? "nicht hinterlegt"}</b>{data.teamName && <> · {data.teamName}</>}</small>
        </div>
        <div className="sprint-detail-controls">
          <Avatars names={data.members.map(m => m.name)} />
          {canAct && <>
            <button className="sprint-ghost" disabled={busy} onClick={() => void act({ action: order.status === "stopped" ? "resume" : "stop" }, d => d.order.status === "stopped" ? "Sprint gestoppt. Es startet kein neues Arbeitspaket." : "Sprint fortgesetzt.")}>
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
        {agile ? <div><span>Stand am Ziel</span><div className="sprint-kpi-line"><strong>{met} / {order.criteria.length} Kriterien</strong><em>{pct(met, order.criteria.length)} %</em></div>
          <div className="sprint-segments">{order.criteria.map(k => <span key={k.id} data-done={criterionDone(k)} data-partial={k.state === "partial"} title={criterionLabel[k.state] + ": " + k.text} />)}</div></div>
        : <div><span>Fortschritt</span><div className="sprint-kpi-line"><strong>{passed} / {active.length} erledigt</strong><em>{pct(passed, active.length)} %</em></div>
          <div className="sprint-segments">{active.map(p => <span key={p.id} data-done={p.status === "passed"} title={p.id + " · " + p.title} />)}</div></div>}
        <div><span>Agentenläufe</span><strong>{order.usage.runs} / {order.limits.maxRuns ?? "–"}</strong><Meter value={pct(order.usage.runs, order.limits.maxRuns)} /></div>
        <div><span>Budget</span><strong>{costLabel(order.usage, order.limits.maxCostUsd)}</strong><Meter value={pct(order.usage.costUsd, order.limits.maxCostUsd)} />
          {order.usage.costUnknownRuns > 0 && <small>{order.usage.costUnknownRuns === 1 ? "1 Lauf" : order.usage.costUnknownRuns + " Läufe"} ohne Kostenangabe</small>}</div>
        <div><span>Außenwirkung</span><strong>Über das Autonomie-Gate</strong><small>{tools.length ? tools.join(" · ") : "Freigaben je nach Autonomiestufe der KI-Mitarbeiter"}</small></div>
      </div>
    </header>
    {error && <div className="error" role="alert">{error} <button className="secondary" onClick={load}>Stand neu laden</button></div>}
    {notice?.stage === stage(order) && <p className="success" role="status">{notice.text}</p>}
    {order.pending && !isFinalSprint(order.status) && (canAct
      ? <DecisionCard key={order.pending.kind + (order.pending.packageId ?? "") + (order.pending.at ?? "")} order={order} pending={order.pending} busy={busy} act={act} open={setSelected} askConfirm={confirmAction} cancel={cancel} />
      : <div className="sprint-readonly-note"><strong>{order.pending.packageId ? order.pending.packageId + " · " + (order.packages.find(p => p.id === order.pending?.packageId)?.title ?? "") : pendingTitle[order.pending.kind]}</strong> wartet auf Freigabe durch {order.owner?.displayName ?? "den Verantwortlichen"} (Verantwortlicher).</div>)}
    {order.planning && !order.pending && order.status === "running" && <p className="sprint-readonly-note" role="status">{order.planCheck?.running ? "Der Plan steht. Eine Gegenprüfung sucht jetzt nach Schwachstellen, danach liegt er dir zur Freigabe vor." : "Die Auftragsleitung bereitet das Vorgehen vor. Danach liegt es dir zur Freigabe vor."}</p>}
    {evaluating && <p className="sprint-readonly-note" role="status">{evaluating}</p>}
    {order.status === "done" && <p className="success">{!agile ? "Sprint abgeschlossen: alle Arbeitspakete sind erledigt oder gestrichen." : met === order.criteria.length ? "Sprint abgeschlossen: Die unabhängige Endprüfung bestätigt alle Erfolgskriterien." : "Sprint abgeschlossen: Der erreichte Stand wurde mit offenen Kriterien übernommen."}</p>}
    {order.status === "cancelled" && <p className="sprint-muted">Sprint abgebrochen.</p>}
    {agile && order.pending?.kind !== "plan" && !order.planning && <GoalProgress order={order} open={setSelected} />}
    <div className="sprint-board-head"><h2>{agile ? "Schritte" : "Arbeitspakete"}</h2>
      <span className="sprint-muted">{cols.done.filter(p => p.status === "passed").length} erledigt · {cols.working.length} in Arbeit · {cols.waiting.length} wartet auf dich</span>
      <button className="secondary" aria-pressed={showLog} onClick={() => setShowLog(v => !v)}>{showLog ? "Protokoll ausblenden" : "Protokoll einblenden"}</button></div>
    <div className="sprint-board-wrap">
      <div className="sprint-board">{BOARD_COLUMNS.map(c => <div key={c.id} className="sprint-column" data-column={c.id}>
        <div className="sprint-column-head"><span><i aria-hidden="true" />{c.title}</span><span>{cols[c.id].length}</span></div>
        {cols[c.id].map(p => <button type="button" key={p.id} className="sprint-card" data-column={c.id} data-dropped={p.status === "dropped"} onClick={() => setSelected(p.id)}>
          <span className="sprint-card-title"><small>{p.id}</small><b>{p.title}</b></span>
          {agile && p.kind && <span className="sprint-tag">{stepKindLabel[p.kind]}{p.target && order.results.length > 1 ? ": " + (order.results.find(r => r.id === p.target)?.title ?? p.target) : ""}{order.results.some(r => r.step === p.id) ? " · gültige Fassung" : ""}</span>}
          {p.awaiting && p.status === "open" && <span className="sprint-scheduled">Freigabe offen{p.awaiting.length ? ": " + p.awaiting.join(", ") : ""}</span>}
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
  return <nav className="sprint-crumbs" aria-label="Pfad"><Link href="/dashboard/tasks">Aufgaben</Link><span>/</span><Link href="/dashboard/tasks/sprints">Team-Sprints</Link>{title && <><span>/</span><strong className="sprint-clamp" title={title}>{title}</strong></>}</nav>;
}

/** Agil: Ergebnisse, Stand je Erfolgskriterium und die Entscheidungen der Auftragsleitung, neueste zuerst. */
function GoalProgress({ order, open }: { order: SprintOrder; open: (id: string) => void }) {
  return <section className="sprint-goal" aria-label="Stand am Ziel">
    <div>{order.results.length > 1 && <><h2>Ergebnisse</h2><ul className="sprint-criteria sprint-results">{order.results.map(r => <li key={r.id} data-state={r.waived ? "waived" : r.step ? "met" : "open"}><span className="sprint-state">{r.waived ? "Entfällt" : r.step ? "Liegt vor" : "Steht aus"}</span><div><b>{r.title}</b>{r.step && <button type="button" className="link-button" onClick={() => open(r.step!)}>{r.step} ansehen ↗</button>}</div></li>)}</ul></>}
      <h2>Erfolgskriterien</h2><ul className="sprint-criteria">{order.criteria.map(k => <li key={k.id} data-state={k.state}><span className="sprint-state">{criterionLabel[k.state]}</span><div><b>{k.text}</b>{k.evidence && <small>{k.evidence}</small>}</div></li>)}</ul></div>
    <div><h2>Warum dieser Schritt</h2>{!order.rounds.length && <p className="sprint-muted">Nach dem ersten Ergebnis steht hier, was die Auftragsleitung daraus gelernt hat und wie sie weitermacht.</p>}
      <ol className="sprint-rounds">{[...order.rounds].reverse().map(r => <li key={r.round}><small>Runde {r.round} · {r.met} von {r.total} erfüllt · {when(r.at)}</small><p>{r.why}</p>
        {r.learned && <p className="sprint-muted">Erkenntnis: {r.learned}</p>}{r.next && <button type="button" className="link-button" onClick={() => open(r.next!)}>{r.next} · {order.packages.find(p => p.id === r.next)?.title ?? "Schritt"} ↗</button>}</li>)}</ol></div>
  </section>;
}

type Confirm = ReturnType<typeof useConfirmAction>["confirmAction"];
function DecisionCard({ order, pending, busy, act, open, askConfirm, cancel }: { order: SprintOrder; pending: SprintPending; busy: boolean; act: Act; open: (id: string) => void; askConfirm: Confirm; cancel: () => void }) {
  const [text, setText] = useState(""), [runs, setRuns] = useState("10"), [cost, setCost] = useState(order.approach ? "1" : "5"), [approach, setApproach] = useState<SprintApproach | null>(order.approach);
  const pkg = pending.packageId ? order.packages.find(p => p.id === pending.packageId) ?? null : null;
  const reply = (decision: string, extra: Record<string, unknown> = {}, msg = "Entscheidung übermittelt.") => void act({ action: "reply", decision, ...(text.trim() ? { text } : {}), ...extra }, () => msg);
  const reject = () => pkg && askConfirm({ title: "Ablehnen und " + pkg.id + " streichen?", danger: true, confirmLabel: "Ablehnen",
    description: <DropWarning order={order} id={pkg.id} />, onConfirm: () => void act({ action: "package", packageId: pkg.id, op: "drop", ...(text.trim() ? { text } : {}) }, d => "Abgelehnt, " + pkg.id + " gestrichen." + (d.blocked?.length ? " Blockiert: " + d.blocked.join(", ") + "." : "")) });
  const textarea = (label: string, placeholder: string) => <label className="sprint-field">{label}<textarea rows={3} maxLength={8000} value={text} onChange={e => setText(e.target.value)} placeholder={placeholder} /></label>;
  // Agil: an jeder offenen Entscheidung lässt sich der erreichte Stand übernehmen.
  const acceptButton = bestAvailable(order) && <button className="secondary" disabled={busy} onClick={() => askConfirm({ title: "Stand übernehmen?", confirmLabel: "Übernehmen und beenden",
    description: <p>Der Sprint endet mit: {order.results.filter(r => r.step).map(r => r.title).join(" · ")}.{order.results.some(r => !r.step && !r.waived) && " Es fehlt: " + order.results.filter(r => !r.step && !r.waived).map(r => r.title).join(" · ") + "."} Offene Kriterien bleiben offen: {order.criteria.filter(k => !criterionDone(k)).map(k => k.text).join(" · ") || "keine"}.</p>, onConfirm: () => reply("accept", {}, "Übernommen.") })}>Stand übernehmen</button>;
  let body: ReactNode = null, buttons: ReactNode = null;
  if (pending.kind === "plan") {
    const agile = order.approach === "agile", single = order.approach === "single", change = approach !== order.approach, check = order.planCheck;
    body = <>
      {order.approach && <div className="sprint-approach"><b>Vorgehensweise</b><div className="sprint-tabs" role="group" aria-label="Vorgehensweise">{SPRINT_APPROACHES.map(a => <button key={a} type="button" aria-pressed={approach === a} aria-selected={approach === a} disabled={busy} onClick={() => setApproach(a)}>{approachLabel[a]}</button>)}</div>
        <small>{approach && approachText[approach]}{!change && order.approachReason && " Begründung: " + order.approachReason}</small></div>}
      {!change && order.results.length > 0 && <div><b>{order.results.length === 1 ? "Ergebnis" : "Ergebnisse"}</b><ul className="sprint-plan">{order.results.map(r => <li key={r.id}>{r.title}</li>)}</ul></div>}
      {order.criteria.length > 0 && <div><b>Erfolgskriterien</b><ul className="sprint-plan">{order.criteria.map(k => <li key={k.id}>{k.text}</li>)}</ul></div>}
      {!change && <b>{agile ? "Erster Schritt" : single ? "Auftrag" : "Arbeitspakete"}</b>}
      {!change && <ol className="sprint-plan">{order.packages.map(p => <li key={p.id}><button type="button" className="link-button" onClick={() => open(p.id)}>{p.title}</button><span className="sprint-muted">{p.type === "approval" ? "Deine Freigabe" : p.assignee}{p.dependsOn.length ? " · nach " + p.dependsOn.join(", ") : ""}</span>{p.type === "work" && p.acceptance && <details><summary>Abnahmekriterien</summary><p className="sprint-prewrap">{p.acceptance}</p></details>}</li>)}</ol>}
      {!change && check && <div className="sprint-approach"><b>Gegenprüfung</b><small>{planCheckText(check)}</small>
        {check.open.length > 0 && <><small>Das kannst nur du klären:</small><ul className="sprint-plan">{check.open.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
        {check.fixed.length > 0 && <><small>Diese Mängel hat die Auftragsleitung danach überarbeitet:</small><ul className="sprint-plan">{check.fixed.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
        {(!check.done || check.failed) && !order.testMode && <button type="button" className="link-button" disabled={busy || !!text.trim()} onClick={() => reply("revise", { planCheck: true }, "Der Plan wird jetzt gegengeprüft und dir danach erneut vorgelegt.")}>Plan jetzt gegenprüfen lassen</button>}</div>}
      {textarea("Hinweis oder Änderungswunsch", change ? "Optional" : "Optional bei Freigabe, Pflicht bei „Plan ändern lassen“")}
      {!change && <small>{agile ? "Bearbeiter wechseln: Schritt öffnen." : single ? "Bearbeiter wechseln: Auftrag öffnen." : "Bearbeiter wechseln oder Pakete streichen: Paket öffnen."}</small>}
    </>;
    buttons = <>
      {change ? <button disabled={busy} onClick={() => reply("revise", { approach }, "Die Auftragsleitung stellt das Vorgehen um und legt es dir erneut vor.")}>Vorgehen umstellen</button> : <>
        <button disabled={busy} onClick={() => reply("approve", {}, agile ? "Freigegeben. Das Team beginnt mit dem ersten Schritt." : single ? "Freigegeben. " + order.packages[0]?.assignee + " beginnt." : "Plan freigegeben. Das Team beginnt.")}>{agile ? "Ziel freigeben und starten" : single ? order.packages[0]?.assignee + " beauftragen" : "Plan freigeben"}</button>
        <button className="secondary" disabled={busy || !text.trim()} onClick={() => reply("revise", {}, "Die Auftragsleitung überarbeitet den Plan.")}>Plan ändern lassen</button></>}
      <button className="sprint-danger-link" disabled={busy} onClick={cancel}>Sprint abbrechen …</button>
    </>;
  } else if (pending.kind === "approval") {
    const deps = pkg?.dependsOn.map(id => order.packages.find(p => p.id === id)).filter((p): p is SprintPackage => !!p) ?? [];
    body = <>
      {deps.length > 0 && <div className="sprint-decision-box">{deps.map(d => <button key={d.id} type="button" className="link-button" onClick={() => open(d.id)}>{d.id} · {d.title}: Ergebnis ansehen ↗</button>)}</div>}
      {textarea("Hinweis oder Änderungswunsch", "Optional bei Freigabe, Pflicht bei „Ändern“")}
    </>;
    buttons = <>
      <button disabled={busy} onClick={() => reply("approve", {}, "Freigegeben.")}>Freigeben</button>
      <button className="secondary" disabled={busy || !text.trim()} onClick={() => reply("revise", {}, "Änderungswunsch übergeben.")}>Ändern</button>
      {pkg && <button className="sprint-danger-link" disabled={busy} onClick={reject}>Ablehnen</button>}
    </>;
  } else if (pending.kind === "question" || pending.kind === "stuck" || pending.kind === "stalled") {
    const openPkgs = order.packages.filter(p => p.status === "open");
    body = <>
      {pending.kind === "stuck" && <div className="sprint-decision-box">{openPkgs.map(p => <button key={p.id} type="button" className="link-button" onClick={() => open(p.id)}>{p.id} · {p.title} öffnen ↗</button>)}
        <small>Pakete neu starten oder streichen und danach hier antworten, damit das Team weitermacht.</small></div>}
      {pkg && pending.kind !== "stuck" && <button type="button" className="link-button" onClick={() => open(pkg.id)}>{pkg.id} · {pkg.title} öffnen ↗</button>}
      {pending.kind === "stalled" ? textarea("Hinweis oder geändertes Ziel", "Optional, z. B.: Das zweite Kriterium entfällt") : textarea("Deine Antwort", "Antwort an das Team")}
    </>;
    buttons = <>{pending.kind === "stalled" ? <button disabled={busy} onClick={() => reply("answer", { text: text.trim() || "Weiter mit dem Vorschlag der Auftragsleitung." }, "Die Auftragsleitung macht weiter.")}>Weitermachen</button>
      : <button disabled={busy || !text.trim()} onClick={() => reply("answer", {}, "Antwort übergeben.")}>Antworten</button>}{acceptButton}</>;
  } else if (pending.kind === "limit") {
    body = <div className="sprint-inline-fields">
      <label className="sprint-field">+ Agentenläufe<input type="number" min={0} max={200} step={1} value={runs} onChange={e => setRuns(e.target.value)} /></label>
      <label className="sprint-field">+ Budget (US$)<input type="number" min={0} max={200} step={0.01} value={cost} onChange={e => setCost(e.target.value)} /></label>
    </div>;
    buttons = <>
      <button disabled={busy || (!Number(runs) && !Number(cost))} onClick={() => void act({ action: "budget", addRuns: Number(runs) || 0, addCostUsd: Math.round((Number(cost) || 0) * 100) / 100 }, d => "Grenzen erhöht." + (d.resumed ? " Sprint läuft weiter." : ""))}>Erhöhen & fortsetzen</button>
      {acceptButton}
      <button className="sprint-danger-link" disabled={busy} onClick={cancel}>Sprint abbrechen …</button>
    </>;
  }
  return <section className="sprint-decision" aria-label="Deine Entscheidung">
    <div className="sprint-decision-main">
      <span className="sprint-decision-badge">DEINE ENTSCHEIDUNG{pending.packageId ? " · " + pending.packageId : ""}</span>
      <h2>{pkg?.title ?? (pending.kind === "plan" && order.approach === "agile" ? "Ziel und Vorgehen freigeben" : pending.kind === "plan" && order.approach === "single" ? "Ein KI-Mitarbeiter reicht" : pendingTitle[pending.kind])}</h2>
      <p className="sprint-prewrap">{pending.text}</p>
      {body}
    </div>
    <div className="sprint-decision-actions">{buttons}</div>
  </section>;
}

function DropWarning({ order, id }: { order: SprintOrder; id: string }) {
  const deps = dependentPackages(order.packages, id);
  if (order.pending?.kind === "plan") return <p>{deps.length ? "Gestrichen fällt das Paket aus dem Plan; " + deps.join(", ") + (deps.length === 1 ? " läuft" : " laufen") + " dann ohne diese Vorarbeit." : "Gestrichen fällt das Paket aus dem Plan. Kein anderes Paket baut darauf auf."}</p>;
  return <p>{deps.length ? "Davon abhängige Pakete können danach nicht mehr starten: " + deps.join(", ") + "." : "Kein anderes offenes Paket hängt von " + id + " ab."}</p>;
}

function PackageDrawer({ pkg, order, data, busy, act, askConfirm, onClose }: { pkg: SprintPackage; order: SprintOrder; data: SprintDetailData; busy: boolean; act: Act; askConfirm: Confirm; onClose: () => void }) {
  const [hint, setHint] = useState(""), [assignee, setAssignee] = useState(pkg.assignee);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => { close.current?.focus(); const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; document.addEventListener("keydown", esc); return () => document.removeEventListener("keydown", esc); }, [onClose]);
  const column = packageColumn(pkg, order);
  const planStage = order.pending?.kind === "plan";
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
          {pkg.type !== "approval" && <span>Kosten bisher: {pkg.attempts * (order.approach === "agile" ? 1 : 2)} Läufe · {unknown ? "≥ " : ""}{cost.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} US$</span>}</div>
      </div>
      <section><h3>Anweisung</h3><p className="sprint-prewrap">{pkg.description}</p><div className="sprint-criterion sprint-prewrap"><b>Abnahmekriterien:</b>{pkg.acceptance.startsWith("- ") ? "\n" : " "}{pkg.acceptance}</div>
        {pkg.type === "action" && <small>{toolLabel(pkg.tool)} · {pkg.notBefore ? "Termin: " + when(pkg.notBefore) : "sofort nach Freigabe"}{pkg.execution ? " · " + pkg.execution.detail : ""}</small>}</section>
      {pkg.awaiting && pkg.status === "open" && <section><h3>Wartet auf Freigabe</h3><p>{pkg.awaiting.join(", ") || "Aktion"}: Entscheide in der <Link href="/dashboard/inbox">Nachrichtenzentrale</Link>. Danach arbeitet {pkg.assignee} automatisch weiter.</p></section>}
      {pkg.result && <section><h3>Ergebnis</h3>{pkg.result.summary && <p>{pkg.result.summary}</p>}{pkg.result.content && <details><summary>Vollständiges Ergebnis</summary><ChatMarkdown text={pkg.result.content} /></details>}</section>}
      {!!pkg.corrections?.length && <section><h3>Korrekturen an Vorarbeiten</h3><ul className="sprint-plan">{pkg.corrections.map((c, i) => <li key={i}>{c}</li>)}</ul></section>}
      {(pkg.history.length > 0 || pkg.feedback.length > 0) && <section><h3>Versuche</h3>
        {[...pkg.history].reverse().map((h, i) => <div key={i} className="sprint-attempt" data-verdict={h.verdict}>
          <div><strong>{h.verdict === "restart" ? "Neu gestartet" : "Versuch " + h.attempt + " · " + (h.verdict === "done" ? "Ergebnis geliefert" : h.verdict === "pass" ? "Prüfung bestanden" : h.verdict === "question" ? "Rückfrage" : h.verdict === "return" ? "Vorarbeit zurückgegeben" : "Prüfung nicht bestanden")}</strong><small>{h.agent} · {when(h.at)}{h.costUsd !== null && h.verdict !== "restart" ? " · " + h.costUsd.toLocaleString("de-DE", { maximumFractionDigits: 2 }) + " US$" : ""}</small></div>
          {h.reason && <p><b>{h.verdict === "question" ? "Frage:" : h.verdict === "restart" ? "Hinweis:" : h.verdict === "return" ? "Rückgabe:" : "Prüfer:"}</b> {h.reason}</p>}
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
          {!planStage && !pkg.awaiting && <button className="secondary" disabled={busy} onClick={() => askConfirm({ title: pkg.id + " neu starten?", confirmLabel: "Neu starten", description: <p>Ergebnis und Versuchszähler werden zurückgesetzt{hint.trim() ? "; dein Hinweis wird mitgegeben" : ""}. Der Versuchszähler beginnt wieder bei 1.</p>,
            onConfirm: () => void op({ op: "restart", ...(hint.trim() ? { text: hint } : {}) }, () => pkg.id + " neu gestartet.").then(ok => { if (ok) setHint(""); }) })}>Neu starten</button>}
        </div>
      </section>}
      {canEdit && pkg.status === "open" && <section className="sprint-drawer-change"><h3>Paket ändern</h3>
        {pkg.type !== "approval" && !pkg.awaiting && <div className="sprint-inline-fields"><label className="sprint-field">Zuständig<select value={assignee} onChange={e => setAssignee(e.target.value)}>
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
