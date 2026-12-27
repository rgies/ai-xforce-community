import { cache } from "react";
import { directoryScope, getUserAgentAccess } from "@/lib/agent-access";
import { isAdministrator } from "@/lib/agent-access-policy";
import { levelAllows, pluginNavigation, type PluginNavItem } from "@/lib/plugin-access-policy";
import { parseInstalledPlugins, type InstalledPlugin, type PluginLevel, type PluginMenuPage } from "@/lib/plugins";
import { callPluginFacade } from "@/lib/plugins-facade";
import { readWorkforceConfig } from "@/lib/workforce-config";

/**
 * Installierte Plugins für Menü und Rechte. Das Menü steht auf jeder Seite, deshalb gemerkt: höchstens eine Abfrage je Minute, im Hintergrund.
 * Fällt n8n aus, gilt die letzte Liste weiter; Rechte werden dagegen bei jedem Aufruf frisch gelesen.
 */
const FRESH_MS = 60_000, RETRY_MS = 15_000;
type Shared = { known: { url: string; plugins: InstalledPlugin[]; next: number } | null; loading: { url: string; run: Promise<InstalledPlugin[]> } | null; icons?: Record<string, string> };
// Next.js lädt dieses Modul für Seiten und API-Routen getrennt; nur so sieht das Menü eine Installation oder Entfernung sofort.
const shared: Shared = (globalThis as { xforcePluginMenu?: Shared }).xforcePluginMenu ??= { known: null, loading: null };

export function rememberPlugins(plugins: InstalledPlugin[]) {
  const url = readWorkforceConfig()?.directoryUrl;
  if (url) shared.known = { url, plugins, next: Date.now() + FRESH_MS };
}
/** Symbole aus dem geprüften Katalog für die Einrichtungsseite; gemerkt beim Öffnen der Pluginliste, damit die Seite nicht auf den Katalog wartet. */
export function rememberPluginIcons(catalog: readonly { id: string; icon: string | null }[]) {
  shared.icons = Object.fromEntries(catalog.flatMap(p => p.icon ? [[p.id, p.icon]] : []));
}
export function pluginIcon(id: string): string | null {
  return shared.icons && Object.hasOwn(shared.icons, id) ? shared.icons[id] : null;
}
function load(url: string): Promise<InstalledPlugin[]> {
  if (shared.loading?.url === url) return shared.loading.run;
  const before = shared.known;
  const run = (async () => {
    let next: NonNullable<Shared["known"]>;
    try {
      const plugins = parseInstalledPlugins(await callPluginFacade("plugins", { action: "list" }, 8000));
      if (!plugins) throw Error("Ungültige Pluginliste.");
      next = { url, plugins, next: Date.now() + FRESH_MS };
    } catch {
      next = { url, plugins: before?.url === url ? before.plugins : [], next: Date.now() + RETRY_MS };
    }
    shared.loading = null;
    // Eine Installation oder Entfernung während der Abfrage ist neuer als deren Antwort.
    if (shared.known === before) shared.known = next;
    return shared.known?.url === url ? shared.known.plugins : next.plugins;
  })();
  shared.loading = { url, run };
  return run;
}
export async function installedPlugins(): Promise<InstalledPlugin[]> {
  const url = readWorkforceConfig()?.directoryUrl;
  if (!url) return [];
  if (shared.known?.url !== url) return load(url);
  if (Date.now() >= shared.known.next) void load(url);
  return shared.known.plugins;
}

async function levels(userId: string, role: string | null | undefined): Promise<(pluginId: string) => PluginLevel> {
  if (isAdministrator(role)) return () => "manager";
  const url = readWorkforceConfig()?.directoryUrl;
  const access = url ? (await getUserAgentAccess(userId, directoryScope(url)))?.pluginAccess : undefined;
  return id => access && Object.hasOwn(access, id) ? access[id] : "none";
}

/** Menüpunkte dieses Benutzers; ein Fehler blendet nur sie aus, nie das übrige Portal. */
export const dashboardPlugins = cache(async (userId: string, role: string | null | undefined): Promise<PluginNavItem[]> => {
  try {
    const plugins = (await installedPlugins()).filter(p => p.menu);
    return plugins.length ? pluginNavigation(plugins, await levels(userId, role)) : [];
  } catch { return []; }
});

/** Plugins mit einem Reiter im Profil; ein Fehler blendet nur die Reiter aus. */
export async function profilePlugins(): Promise<{ id: string; label: string }[]> {
  try { return (await installedPlugins()).flatMap(p => p.profile ? [{ id: p.pluginId, label: p.profile.label }] : []); } catch { return []; }
}

/** Darf dieser Benutzer diese Seite öffnen? Null, wenn nicht oder unbekannt; beides ist nach außen nicht unterscheidbar. */
export async function pluginPageAccess(userId: string, role: string | null | undefined, pluginId: string, pageKey: string): Promise<{ page: PluginMenuPage; level: PluginLevel } | null> {
  const page = (await installedPlugins()).find(p => p.pluginId === pluginId)?.menu?.pages.find(p => p.key === pageKey);
  if (!page) return null;
  const level = (await levels(userId, role))(pluginId);
  return levelAllows(level, page.level) ? { page, level } : null;
}
