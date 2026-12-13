/**
 * Team als Empfänger im Chat (teamRouteVersion 1). Reine Regeln ohne Imports.
 * n8n wählt genau einen KI-Mitarbeiter; das Portal prüft Rechte vorher und die Auswahl danach.
 */
export const TEAM_ROUTE_ID = "route:team";

export type TeamRouting = {
  teamId: string; teamName: string; agentId: string; agentName: string;
  reason: string; mode: "rule" | "model"; alternatives: { agentId: string; agentName: string }[];
};

/** Gemeinsame Gespräche: Team als Empfänger nur, wenn alle Menschen darin dieses Team nutzen dürfen (Admins alle). „Alle“ nur unter Admins. */
export function teamRouteAllowedFor(teamId: string, humans: readonly ({ admin: boolean; teamIds: readonly string[] } | null)[]): boolean {
  return humans.every(h => !!h && (h.admin || (teamId !== "global" && h.teamIds.includes(teamId))));
}
