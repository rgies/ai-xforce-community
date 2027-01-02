/**
 * Anmeldung gilt 7 Tage ab der letzten Nutzung, verlängert höchstens einmal je Tag.
 * deferSessionRefresh: Seiten und API-Routen prüfen die Sitzung nur lesend. Sie können kein Cookie setzen und
 * würden sonst nur die Datenbank verlängern, während das Cookie abläuft. Verlängert wird allein über
 * POST /api/auth/get-session aus dem Browser (SessionKeepAlive).
 */
export const PORTAL_SESSION = {
  expiresIn: 60 * 60 * 24 * 7,
  updateAge: 60 * 60 * 24,
  deferSessionRefresh: true,
} as const;
