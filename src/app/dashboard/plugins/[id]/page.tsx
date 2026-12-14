import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { PluginPageView } from "@/components/plugin-page";
import { isSystemAdministrator } from "@/lib/agent-access-policy";
import { PLUGIN_ID } from "@/lib/plugins";

export const dynamic = "force-dynamic";

export default async function PluginDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getAuth().api.getSession({ headers: await headers() });
  const { id } = await params;
  if (!session || !isSystemAdministrator(session.user.role) || !PLUGIN_ID.test(id)) notFound();
  return <PluginPageView id={id} />;
}
