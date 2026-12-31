import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { PluginAppView } from "@/components/plugin-page";
import { dashboardDirectory } from "@/lib/dashboard-data";
import { dashboardPlugins } from "@/lib/plugin-access";
import { ITEM_ID } from "@/lib/plugins";

export const dynamic = "force-dynamic";

/** Hauptmenü-Seiten von Plugins: /dashboard/app/<plugin>/<seite>[/<eintrag>]. Ohne Recht gibt es die Seite nicht. */
export default async function PluginAppPage({ params }: { params: Promise<{ path: string[] }> }) {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const [id, page, item, ...rest] = (await params).path;
  const plugin = (await dashboardPlugins(session.user.id, session.user.role)).find(p => p.id === id);
  if (!plugin || rest.length || (item !== undefined && !ITEM_ID.test(item))) notFound();
  if (!page) redirect(plugin.href);
  if (!plugin.pages.some(p => p.key === page)) notFound();
  // Abgeben kann nur, wer Aufgaben nutzen darf; die Rechte prüft die Tasks API bei jedem Schritt erneut.
  const directory = await dashboardDirectory(session.user.id, session.user.role);
  return <PluginAppView key={page + "/" + (item ?? "")} plugin={plugin} page={page} item={item} tasks={directory.taskAccessVersion === 1 ? directory.taskLevel : "none"} />;
}
