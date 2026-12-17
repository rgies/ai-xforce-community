"use client";

import { useEffect, useState } from "react";
import {agentsForTeam,type PortalTeam} from "@/lib/team-access-policy";

type Agent = { id: string; name: string; email: string };
type Expert = { name: string; description: string };

export function AgentsOverview() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [teams,setTeams]=useState<PortalTeam[]>([]);
  const [filter,setFilter]=useState("");
  const [experts, setExperts] = useState<Expert[]>([]);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/workforce/directory", { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Verzeichnis konnte nicht geladen werden.");
        if (!cancelled) {
          setAgents(data.agents ?? []);
          setTeams(data.teams??[]);
          setExperts(data.experts ?? []);
          setConfigured(Boolean(data.configured));
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Verzeichnis konnte nicht geladen werden.");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (error) return <p role="alert" className="error">{error}</p>;
  if (configured === null) return <p className="muted">Lade Verzeichnis aus der AI-Workforce…</p>;
  if (!configured) return <div className="panel">Die AI-Workforce-Fassade ist noch nicht verbunden. Ein Administrator kann sie unter Einstellungen › System Setup konfigurieren.</div>;
  const visible=agentsForTeam(agents,teams,filter);
  return <>
    {teams.length>0&&<label>Team anzeigen<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Alle freigegebenen Agenten</option>{teams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
    <section className="stack">
      <h2>Agenten ({visible.length})</h2>
      {visible.length ? <div className="agent-grid">{visible.map(agent =>
        <article key={agent.id} className="panel stack">
          <h2>{agent.name}</h2>
          <p className="muted">{agent.email}</p>
        </article>
      )}</div> : <p className="muted">Keine Agenten im Verzeichnis vorhanden.</p>}
    </section>
    <section className="stack">
      <h2>Experten ({experts.length})</h2>
      {experts.length ? <div className="agent-grid">{experts.map(expert =>
        <article key={expert.name} className="panel stack">
          <h2>{expert.name}</h2>
          <p className="muted">{expert.description}</p>
        </article>
      )}</div> : <p className="muted">Keine Experten im Verzeichnis vorhanden.</p>}
    </section>
  </>;
}
