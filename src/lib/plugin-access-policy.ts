/** Rechte eines Portal-Benutzers an Plugins mit Hauptmenüpunkt. Reine Portaldaten; KI-Mitarbeiter bleiben davon unberührt (Freigabe in der Personalakte). */
import { isPluginLevel, PLUGIN_ID, pluginLevels, type PluginLevel, type PluginMenu, type PluginMenuPage } from "@/lib/plugins";

/** Ein sichtbarer Hauptmenüpunkt: nur die Seiten, die diese Stufe öffnen darf. */
export type PluginNavItem = { id: string; label: string; href: string; pages: PluginMenuPage[] };
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function levelAllows(have: PluginLevel, need: PluginLevel): boolean {
  return pluginLevels.indexOf(have) >= pluginLevels.indexOf(need);
}

/** Gespeicherte Rechte: unbekannte Einträge zählen nie als Recht. */
export function parsePluginAccess(v: unknown): Record<string, PluginLevel> {
  return isRecord(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, PluginLevel] => PLUGIN_ID.test(e[0]) && isPluginLevel(e[1]))) : {};
}
/** Eingabe der Benutzerverwaltung: streng, nur für installierte Plugins mit Menüpunkt. */
export function pluginAccessInput(v: unknown, known: readonly string[]): Record<string, PluginLevel> | null {
  return isRecord(v) && Object.entries(v).every(([id, level]) => known.includes(id) && isPluginLevel(level)) ? v as Record<string, PluginLevel> : null;
}

export function pluginHref(id: string, page?: string, item?: string): string {
  return "/dashboard/app/" + [id, ...(page ? [page, ...(item ? [item] : [])] : [])].join("/");
}
/** Hauptmenüpunkte eines Benutzers. `levelOf` liefert dessen Stufe je Plugin; ohne erlaubte Seite kein Menüpunkt. */
export function pluginNavigation(plugins: readonly { pluginId: string; menu: PluginMenu | null }[], levelOf: (pluginId: string) => PluginLevel): PluginNavItem[] {
  return plugins.flatMap(({ pluginId, menu }) => {
    const level = levelOf(pluginId), pages = menu?.pages.filter(p => levelAllows(level, p.level)) ?? [];
    return menu && pages.length ? [{ id: pluginId, label: menu.label, href: pluginHref(pluginId, pages[0].key), pages }] : [];
  });
}
