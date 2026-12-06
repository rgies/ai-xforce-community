"use client";

import { useEffect, useState, type FormEvent } from "react";

import type { PortalTeam } from "@/lib/team-access-policy";
import { knowledgeLevels, type KnowledgeAccess } from "@/lib/knowledge-access-policy";
const levelLabels: Record<KnowledgeAccess, [string,string]> = {
  none: ["Kein Zugriff","Der Wissensbereich bleibt ausgeblendet."],
  reader: ["Leser","Wissen entdecken, suchen und abfragen."],
  editor: ["Redakteur","Zusätzlich Wissen hinzufügen und aktualisieren."],
  manager: ["Wissensmanager","Zusätzlich archivieren, wiederherstellen und Versionshistorie einsehen."],
};
type Access = { scope: string; teams: PortalTeam[]; teamIds: string[]; knowledgeAccess: KnowledgeAccess; teamChatEnabled: boolean };

export function AgentAccessEditor({ userId, email, onClose }: { userId: string; email: string; onClose: () => void }) {
  const [access, setAccess] = useState<Access | null>(null);
  const [selectedTeams,setSelectedTeams] = useState<string[]>([]);
  const [knowledgeAccess,setKnowledgeAccess] = useState<KnowledgeAccess>("none");
  const [teamChatEnabled,setTeamChatEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const url = "/api/users/" + encodeURIComponent(userId) + "/agent-access";

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(url, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Teamfreigaben konnten nicht geladen werden.");
        if (!cancelled) {
          setAccess(data);
          setSelectedTeams(data.teamIds ?? []);
          setKnowledgeAccess(data.knowledgeAccess ?? 'none');
          setTeamChatEnabled(data.teamChatEnabled === true);
        }
      } catch (cause) { if (!cancelled) setError(cause instanceof Error ? cause.message : "Laden fehlgeschlagen."); }
    })();
    return () => { cancelled = true; };
  }, [url]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!access || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: access.scope, teamIds: selectedTeams, knowledgeAccess, teamChatEnabled }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Speichern fehlgeschlagen.");
      setSelectedTeams(data.teamIds ?? []);
      setKnowledgeAccess(data.knowledgeAccess ?? "none");
      setTeamChatEnabled(data.teamChatEnabled === true);
      setNotice("Berechtigungen gespeichert.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Speichern fehlgeschlagen."); }
    finally { setBusy(false); }
  }

  return <form className="stack" onSubmit={save}>
    <h2>Berechtigungen für {email}</h2>
    <h3>Teamfreigaben</h3>
    <p className="muted">Wähle die Teams, auf die dieser Benutzer Zugriff erhält. Die Freigabe umfasst alle aktuellen und künftig hinzugefügten Mitglieder. Ohne Teamfreigabe besteht kein Agentenzugriff.</p>
    {!access && !error && <p className="muted">Lade Teams …</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="success" role="status">{notice}</p>}
    {access && <>
      {access.teams.map(team=><label key={team.id} className="checkbox-label">
        <input type="checkbox" disabled={busy} checked={selectedTeams.includes(team.id)}
          onChange={event=>{setSelectedTeams(old=>event.target.checked?[...old,team.id]:old.filter(id=>id!==team.id));setNotice("");}}/>
        {team.name} <span className="muted">{team.agentIds.length} Agenten</span>
      </label>)}
      <p className="muted">{selectedTeams.length} von {access.teams.length} Teams freigegeben</p>
      <p className="muted">Aufgaben: Die Sichtbarkeit und Beauftragung ergeben sich aus diesen Teamfreigaben. Bereits ausdrücklich delegierte Aufgabenserien bleiben unabhängig vom Login aktiv; bei Austritt oder Teamwechsel bitte im Aufgabenbereich prüfen und bei Bedarf übernehmen oder pausieren.</p>
      <fieldset className="stack" disabled={busy}>
        <legend>Team-Chat</legend>
        <label className="checkbox-label"><input type="checkbox" checked={teamChatEnabled} onChange={event=>{setTeamChatEnabled(event.target.checked);setNotice("");}}/><span><strong>Team-Chat erlauben</strong><br/><span className="muted">Experimentelle Zusammenarbeit mit ganzen freigegebenen Teams. Kann erhöhte KI-Kosten verursachen. Einzelchats bleiben unabhängig davon möglich.</span></span></label>
      </fieldset>
      <fieldset className="stack" disabled={busy}>
        <legend>Company Brain</legend>
        <p className="muted">Direkter menschlicher Zugriff auf gemeinsames Wissen. KI-Mitarbeiter bleiben davon unberührt.</p>
        {knowledgeLevels.map(level=><label key={level} className="checkbox-label">
          <input type="radio" name="knowledge-access" checked={knowledgeAccess===level} onChange={()=>{setKnowledgeAccess(level);setNotice("");}}/>
          <span><strong>{levelLabels[level][0]}</strong><br/><span className="muted">{levelLabels[level][1]}</span></span>
        </label>)}
      </fieldset>
    </>}
    <div className="actions">
      <button type="submit" disabled={busy || !access}>Berechtigungen speichern</button>
      <button type="button" className="secondary" disabled={busy} onClick={onClose}>Schließen</button>
    </div>
  </form>;
}
