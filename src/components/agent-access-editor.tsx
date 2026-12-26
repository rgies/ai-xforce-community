"use client";

import { useEffect, useState } from "react";

import type { PortalTeam } from "@/lib/team-access-policy";
import { knowledgeLevels, type KnowledgeAccess } from "@/lib/knowledge-access-policy";
import { taskLevelLabels, taskLevels, type TaskLevel } from "@/lib/task-access-policy";
import { pluginLevels, type PluginLevel } from "@/lib/plugins";
import { UserAvatar } from "@/components/user-avatar";
import { RoleBadge, UserDialog, UmIcon } from "@/components/user-dialog";
const levelLabels: Record<KnowledgeAccess, [string,string]> = {
  none: ["Kein Zugriff","Der Wissensbereich bleibt ausgeblendet."],
  reader: ["Leser","Wissen entdecken, suchen und abfragen."],
  editor: ["Redakteur","Zusätzlich Wissen hinzufügen und aktualisieren."],
  manager: ["Wissensmanager","Zusätzlich archivieren, wiederherstellen und Versionshistorie einsehen."],
};
const taskLevelNotes: Record<TaskLevel, string> = {
  none: "Nur Chat. Der Bereich Aufgaben bleibt ausgeblendet.",
  personal: "Eigene Aufgaben anlegen, erledigen und an Menschen vergeben. Keine Aufträge an KI-Mitarbeiter oder KI-Teams.",
  team: "Zusätzlich Aufgaben der freigegebenen Teams sehen und Aufträge an ihre KI-Mitarbeiter und KI-Teams geben, auch Team-Sprints.",
};
// Die Stufen gibt der Kern vor; ein Plugin erklärt sie nur mit eigenen Worten.
const pluginLevelLabels: Record<PluginLevel, [string,string]> = {
  none: ["Kein Zugriff","Der Menüpunkt bleibt ausgeblendet."],
  reader: ["Lesen","Inhalte ansehen."],
  editor: ["Bearbeiten","Zusätzlich anlegen und ändern."],
  manager: ["Verwalten","Zusätzlich endgültig löschen."],
};
type Access = { plugins?: { id: string; label: string; levels: Partial<Record<PluginLevel, string>> }[]; pluginAccess?: Record<string, PluginLevel>; scope: string; teams: PortalTeam[]; teamIds: string[]; taskAccess: TaskLevel; knowledgeAccess: KnowledgeAccess; teamChatEnabled: boolean };
type Target = { id: string; name: string; email: string; image?: string | null; role?: string | null };

/** Teamfreigaben, Aufgaben-, Company-Brain- und Plugin-Zugriff eines Benutzers als Drawer der Benutzerverwaltung. */
export function AgentAccessEditor({ user, onClose, onSaved }: { user: Target; onClose: () => void; onSaved: (message: string) => void }) {
  const [access, setAccess] = useState<Access | null>(null);
  const [selectedTeams,setSelectedTeams] = useState<string[]>([]);
  const [knowledgeAccess,setKnowledgeAccess] = useState<KnowledgeAccess>("none");
  const [taskAccess,setTaskAccess] = useState<TaskLevel>("none");
  const [teamChatEnabled,setTeamChatEnabled] = useState(false);
  const [pluginAccess,setPluginAccess] = useState<Record<string, PluginLevel>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = "/api/users/" + encodeURIComponent(user.id) + "/agent-access";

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
          setTaskAccess(data.taskAccess ?? 'none');
          setTeamChatEnabled(data.teamChatEnabled === true);
          setPluginAccess(Object.fromEntries((data.plugins ?? []).map((p: { id: string }) => [p.id, data.pluginAccess?.[p.id] ?? "none"])));
        }
      } catch (cause) { if (!cancelled) setError(cause instanceof Error ? cause.message : "Laden fehlgeschlagen."); }
    })();
    return () => { cancelled = true; };
  }, [url]);

  async function save() {
    if (!access || busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope: access.scope, teamIds: selectedTeams, taskAccess, knowledgeAccess, teamChatEnabled, ...(access.plugins?.length ? { pluginAccess } : {}) }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Speichern fehlgeschlagen.");
      onSaved("Berechtigungen für " + user.name + " gespeichert.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Speichern fehlgeschlagen."); setBusy(false); }
  }

  return <UserDialog drawer busy={busy} title="Berechtigungen" description="Zugriff auf Teams, Aufgaben, gemeinsames Wissen und Plugins steuern."
    onClose={onClose} onSubmit={() => void save()}
    footer={<><button type="button" className="um-button" disabled={busy} onClick={onClose}>Abbrechen</button>
      <button type="submit" className="um-button um-primary" disabled={busy || !access}>{busy ? "Speichert …" : "Berechtigungen speichern"}</button></>}>
    <div className="um-identity um-drawer-identity">
      <UserAvatar userId={user.id} name={user.name} image={user.image} size={46} />
      <div className="um-identity-copy"><span className="um-name" title={user.name}>{user.name}</span><span className="um-email" title={user.email}>{user.email}</span></div>
      <RoleBadge role={user.role} />
    </div>
    {!access && !error && <p className="um-muted">Lade Teams …</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {access && <>
      <div className="um-section-head"><h3>Teamfreigaben</h3><span>{selectedTeams.length} von {access.teams.length}</span></div>
      <p className="um-section-note">Freigegebene Teams umfassen alle aktuellen und zukünftigen KI-Mitarbeiter. Ohne Teamfreigabe besteht kein Agentenzugriff. Wer einem Team angehört, kann es im Chat per @ ansprechen.</p>
      {access.teams.length ? <div className="um-choice-list">
        {access.teams.map(team=><label key={team.id} className="um-choice">
          <input type="checkbox" className="um-check" disabled={busy} checked={selectedTeams.includes(team.id)}
            onChange={event=>setSelectedTeams(old=>event.target.checked?[...old,team.id]:old.filter(id=>id!==team.id))}/>
          <span className="um-choice-title">{team.name}</span>
          <span className="um-choice-end">{team.agentIds.length} KI-Mitarbeiter</span>
        </label>)}
      </div> : <p className="um-muted">Noch keine Teams vorhanden.</p>}
      <fieldset className="um-fieldset" disabled={busy}>
        <legend className="um-section-head"><h3>Aufgaben</h3></legend>
        <p className="um-section-note">Was der Benutzer unter Aufgaben sehen und vergeben darf.</p>
        <div className="um-choice-list">
          {taskLevels.map(level=><label key={level} className="um-choice">
            <input type="radio" name="task-access" checked={taskAccess===level} onChange={()=>setTaskAccess(level)}/>
            <span><span className="um-choice-title">{taskLevelLabels[level]}</span><small>{taskLevelNotes[level]}</small></span>
          </label>)}
        </div>
      </fieldset>
      <fieldset className="um-fieldset" disabled={busy}>
        <legend className="um-section-head"><h3>Company Brain</h3></legend>
        <p className="um-section-note">Direkter Zugriff auf gemeinsames Wissen. KI-Mitarbeiter bleiben davon unberührt.</p>
        <div className="um-choice-list">
          {knowledgeLevels.map(level=><label key={level} className="um-choice">
            <input type="radio" name="knowledge-access" checked={knowledgeAccess===level} onChange={()=>setKnowledgeAccess(level)}/>
            <span><span className="um-choice-title">{levelLabels[level][0]}</span><small>{levelLabels[level][1]}</small></span>
          </label>)}
        </div>
      </fieldset>
      {access.plugins?.map(plugin=><fieldset key={plugin.id} className="um-fieldset" disabled={busy}>
        <legend className="um-section-head"><h3>{plugin.label}</h3><span>Plugin</span></legend>
        <p className="um-section-note">Zugriff auf den Menüpunkt {plugin.label}. KI-Mitarbeiter bleiben davon unberührt: Was sie nutzen, steht in ihrer Personalakte.</p>
        <div className="um-choice-list">
          {pluginLevels.map(level=><label key={level} className="um-choice">
            <input type="radio" name={"plugin-access-"+plugin.id} checked={(pluginAccess[plugin.id]??"none")===level} onChange={()=>setPluginAccess(old=>({...old,[plugin.id]:level}))}/>
            <span><span className="um-choice-title">{pluginLevelLabels[level][0]}</span><small>{plugin.levels[level]??pluginLevelLabels[level][1]}</small></span>
          </label>)}
        </div>
      </fieldset>)}
      <div className="um-note"><UmIcon name="info" /><span>Bereits delegierte Serien bleiben unabhängig von Login und Aufgabenrecht aktiv; bei Austritt, Teamwechsel oder Entzug unter Aufgaben prüfen und bei Bedarf übernehmen oder pausieren.</span></div>
    </>}
  </UserDialog>;
}
