import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { PluginPageView } from "@/components/plugin-page";
import { isSystemAdministrator } from "@/lib/agent-access-policy";
import { dashboardPlugins, pluginIcon } from "@/lib/plugin-access";
import { PLUGIN_ID } from "@/lib/plugins";

export const dynamic = "force-dynamic";

export default async function PluginDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getAuth().api.getSession({ headers: await headers() });
  const { id } = await params;
  if (!session) redirect("/login");
  if (!isSystemAdministrator(session.user.role) || !PLUGIN_ID.test(id)) notFound();
  const app = (await dashboardPlugins(session.user.id, session.user.role)).find(p => p.id === id) ?? null;
  return <PluginPageView id={id} app={app} icon={pluginIcon(id)} />;
}
