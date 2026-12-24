"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { costLabel, filterSprintRows, pendingTitle, progressText, SPRINT_LIMITS, sprintCounts, waitsOnViewer, type SprintChip } from "@/lib/sprint-policy";
import { Avatars, Meter, pct, sprintApi, StatusPill, useSprintSync, type SprintDetailData, type SprintListData } from "./sprint-ui";

const chips: { id: SprintChip; label: string }[] = [{ id: "all", label: "Alle" }, { id: "waiting", label: "Wartet auf mich" }, { id: "running", label: "Laufend" }, { id: "stopped", label: "Gestoppt" }];

export function SprintList({ initialFilter }: { initialFilter?: string }) {
  const [data, setData] = useState<SprintListData | null>(null), [error, setError] = useState("");
  const [archive, setArchive] = useState(false), [chip, setChip] = useState<SprintChip>(initialFilter === "waiting" ? "waiting" : "all"), [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const load = useCallback(() => { sprintApi<SprintListData>("").then(d => { setData(d); setError(""); }).catch(e => setError(e instanceof Error ? e.message : "Team-Sprints nicht erreichbar.")); }, []);
  useEffect(() => { load(); }, [load]);
  useSprintSync(load, { active: !!data?.rows.some(r => r.status === "running"), intervalMs: 60000, maxPolls: 10 });
  const counts = data ? sprintCounts(data.rows, data.viewer) : null;
  const visible = useMemo(() => data ? filterSprintRows(data.rows, data.viewer, archive, chip, search) : [], [data, archive, chip, search]);
  return <section className="stack sprint-page">
    <nav className="sprint-crumbs" aria-label="Pfad"><Link href="/dashboard/tasks">Aufgaben</Link><span>/</span><strong>Team-Sprints</strong><Link className="sprint-crumb-back" href="/dashboard/tasks">← Zurück zu Aufgaben</Link></nav>
    <header className="sprint-hero">
      <div><span className="sprint-eyebrow">XFORCE · SPRINT CONTROL CENTER</span><h1>Team-Sprints</h1><p>Deine KI-Teams. Gemeinsame Ziele. Volle Kontrolle.</p></div>
      <div className="sprint-hero-stats">
        {[["Laufend", counts?.running], ["Warten auf dich", counts?.waiting], ["Gestoppt", counts?.stopped], ["Abgeschlossen", counts?.done]].map(([label, n]) =>
          <div key={label as string}><strong>{n ?? "–"}</strong><small>{label}</small></div>)}
      </div>
    </header>
    <div className="sprint-toolbar">
      <div className="sprint-tabs" role="tablist" aria-label="Sprintansicht">
        <button role="tab" aria-selected={!archive} onClick={() => setArchive(false)}>Aktiv <small>{counts?.active ?? ""}</small></button>
        <button role="tab" aria-selected={archive} onClick={() => setArchive(true)}>Archiv <small>{counts?.archive ?? ""}</small></button>
      </div>
      {!archive && <div className="sprint-chips" role="group" aria-label="Status">{chips.map(c => <button key={c.id} type="button" aria-pressed={chip === c.id} data-chip={c.id} onClick={() => setChip(c.id)}>
        {c.label}{c.id !== "all" && counts ? <small> {c.id === "waiting" ? counts.waiting : c.id === "running" ? counts.running : counts.stopped}</small> : null}</button>)}</div>}
      <input aria-label="Team-Sprints suchen" placeholder="Team-Sprints suchen …" value={search} onChange={e => setSearch(e.target.value)} />
      <button disabled={!data?.teams.length} onClick={() => setCreating(v => !v)} aria-expanded={creating}>＋ Neuer Team-Sprint</button>
    </div>
    {creating && data && <SprintStartForm teams={data.teams} onClose={() => setCreating(false)} onUncertain={load} />}
    {error && <div className="error" role="alert">{error} <button className="secondary" onClick={load}>Erneut prüfen</button></div>}
    {!archive && !!counts?.waiting && <div className="sprint-attention" role="status"><span aria-hidden="true">!</span>{counts.waiting === 1 ? "1 Entscheidung benötigt" : counts.waiting + " Entscheidungen benötigen"} deine Aufmerksamkeit</div>}
    {data && !visible.length && <p className="sprint-empty">{archive ? "Noch keine abgeschlossenen Team-Sprints." : "Keine Team-Sprints für diese Auswahl."}</p>}
    <div className="sprint-rows">{data && visible.map(r => {
      const mine = waitsOnViewer(r, data.viewer);
      return <article key={r.orderId} className="sprint-row" data-state={mine ? "waiting" : r.status}>
        <div className="sprint-row-main">
          <strong className="sprint-clamp" title={r.title}>{r.title}{r.testMode && <span className="sprint-test">TEST</span>}</strong>
          {!!r.members.length && <span className="sprint-row-team"><Avatars names={r.members} size="sm" /><span className="sprint-clamp">{r.members.join(" · ")}</span></span>}
          <small>Verantwortlich: <b>{r.owner?.displayName ?? "nicht hinterlegt"}</b>{r.teamName && <> · {r.teamName}</>}</small>
        </div>
        <div className="sprint-row-cell">
          {mine ? <span className="sprint-wait-pill">● Wartet auf dich</span> : <StatusPill status={r.status} />}
          <small>{r.pending ? "Nächste Entscheidung" : "Status"}<b className="sprint-clamp" title={r.pending?.text}>{r.pending ? (r.pending.packageId ? r.pending.packageId + " · " : "") + (r.pending.text || pendingTitle[r.pending.kind]) : r.status === "running" ? progressText(r) : r.status === "stopped" ? "Sprint gestoppt" : "Beendet"}</b></small>
        </div>
        <div className="sprint-row-cell"><small>{r.approach === "agile" ? "Erfolgskriterien" : "Arbeitspakete"}</small><b>{r.progress.done} / {r.progress.total}</b><Meter value={pct(r.progress.done, r.progress.total)} tone="done" /></div>
        <div className="sprint-row-cell"><small>Agentenläufe</small><b>{r.usage.runs} / {r.limits.maxRuns ?? "–"}</b><Meter value={pct(r.usage.runs, r.limits.maxRuns)} /></div>
        <div className="sprint-row-cell"><small>Budget</small><b title={r.usage.costUnknownRuns ? r.usage.costUnknownRuns + " Läufe ohne Kostenangabe" : undefined}>{costLabel(r.usage, r.limits.maxCostUsd)}</b><Meter value={pct(r.usage.costUsd, r.limits.maxCostUsd)} /></div>
        <Link className="sprint-button" href={"/dashboard/tasks/sprints/" + r.orderId}>Öffnen →</Link>
      </article>;
    })}</div>
  </section>;
}

const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

/** Direkter Start mit eigenen Grenzen; aus dem Chat und aus Aufträgen starten Sprints über einen Teamauftrag. */
function SprintStartForm({ teams, onClose, onUncertain }: { teams: SprintListData["teams"]; onClose: () => void; onUncertain: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(""), [briefing, setBriefing] = useState(""), [teamId, setTeamId] = useState(teams[0]?.id ?? "");
  const [maxRuns, setMaxRuns] = useState(""), [maxCost, setMaxCost] = useState(""), [endsAt, setEndsAt] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const now = new Date();
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const d = await sprintApi<SprintDetailData>("", { action: "start", title, briefing, teamId,
        limits: { maxRuns: maxRuns ? Number(maxRuns) : null, maxCostUsd: maxCost ? Math.round(Number(maxCost.replace(",", ".")) * 100) / 100 : null, endsAt: endsAt ? new Date(endsAt).toISOString() : null } });
      router.push("/dashboard/tasks/sprints/" + d.order.orderId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Start nicht bestätigt.");
      onUncertain();
      setBusy(false);
    }
  }
  return <form className="sprint-start panel" onSubmit={submit} aria-label="Neuer Team-Sprint">
    <div className="sprint-start-head"><h2>Neuer Team-Sprint</h2><button type="button" className="secondary" onClick={onClose} disabled={busy}>Schließen</button></div>
    <label>Titel<input required maxLength={SPRINT_LIMITS.titleMax} value={title} onChange={e => setTitle(e.target.value)} placeholder="z. B. Webinar vor Weihnachten umsetzen" /></label>
    <label>Briefing<textarea required rows={5} maxLength={SPRINT_LIMITS.briefingMax} value={briefing} onChange={e => setBriefing(e.target.value)} placeholder="Ziel, Zielgruppe, Termine, Kanäle, Vorgaben …" /></label>
    <div className="sprint-start-grid">
      <label>Team<select value={teamId} onChange={e => setTeamId(e.target.value)}>{teams.map(t => <option key={t.id} value={t.id}>{t.name} ({t.members} KI)</option>)}</select></label>
      <label>Max. Agentenläufe (optional)<input type="number" min={1} max={SPRINT_LIMITS.maxRunsMax} step={1} placeholder="passend zum Plan" value={maxRuns} onChange={e => setMaxRuns(e.target.value)} /></label>
      <label>Max. Budget in US$ (optional)<input type="number" min={0.01} max={SPRINT_LIMITS.maxCostUsdMax} step={0.01} placeholder="passend zum Auftrag" value={maxCost} onChange={e => setMaxCost(e.target.value)} /></label>
      <label>Sprintende (optional)<input type="datetime-local" min={localInput(now)} max={localInput(new Date(now.getTime() + SPRINT_LIMITS.endsAtMaxDays * 864e5))} value={endsAt} onChange={e => setEndsAt(e.target.value)} /></label>
    </div>
    <p className="sprint-muted">Die Auftragsleitung schlägt Vorgehensweise, Ziel, Erfolgskriterien und Budget vor. Das Team beginnt erst nach deiner Freigabe.</p>
    {error && <div className="error" role="alert">{error}</div>}
    <div className="sprint-start-actions"><button type="submit" disabled={busy || !title.trim() || !briefing.trim() || !teamId}>{busy ? "Wird angelegt …" : "Team-Sprint planen"}</button></div>
  </form>;
}
