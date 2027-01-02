/**
 * Merkt sich je Tab die zuletzt geöffnete Seite, damit es nach einer abgelaufenen Anmeldung dort weitergeht.
 * Bewusst sessionStorage statt Adressparameter: kein fremdes Ziel über einen Link, und es greift auch dann,
 * wenn der Server weiterleitet und die Seite nicht kennt. Abmelden löscht den Eintrag.
 */
const KEY = "portal-return";

/** Nur Seiten des eigenen Dashboards, sonst null. */
export function safeReturnPath(value: unknown): string | null {
  return typeof value === "string" && value.length <= 2000 && /^\/dashboard(?:[/?#][^\\\s]*)?$/.test(value) ? value : null;
}

export function rememberReturnPath(): void {
  const path = safeReturnPath(window.location.pathname + window.location.search + window.location.hash);
  try { if (path) window.sessionStorage.setItem(KEY, path); } catch { /* ohne Speicher geht es zur Übersicht */ }
}

export function clearReturnPath(): void {
  try { window.sessionStorage.removeItem(KEY); } catch { /* nichts gespeichert */ }
}

export function takeReturnPath(): string {
  let path: string | null = null;
  try { path = safeReturnPath(window.sessionStorage.getItem(KEY)); } catch { /* ohne Speicher zur Übersicht */ }
  clearReturnPath();
  return path ?? "/dashboard";
}
