import { dashboardPlugins } from "@/lib/plugin-access";
import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { MissionControl } from "@/components/mission-control";
import { MobileHome } from "@/components/mobile-home";
import { isAdministrator, isSystemAdministrator } from "@/lib/agent-access-policy";
import { dashboardDirectory } from "@/lib/dashboard-data";
import { dashboardKnowledgeAccess } from "@/lib/knowledge-access";
import { isPhone } from "@/lib/mobile-home-policy";
import { speechReady } from "@/lib/speech-gateway";

export const dynamic = "force-dynamic";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  const requestHeaders = await headers();
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) redirect("/login");
  const { id, name, role } = session.user;
  // Smartphones starten mit Sprache oder Text; die Übersicht bleibt dort über das Menü erreichbar (?view=overview).
  if ((await searchParams).view !== "overview" && isPhone(requestHeaders.get("user-agent"), requestHeaders.get("sec-ch-ua-mobile"))) {
    const admin = isAdministrator(role);
    // Dieselben Bedingungen wie die Menüpunkte im Layout; beide Abfragen sind je Seitenaufruf zwischengespeichert.
    const [knowledge, directory, plugins] = await Promise.all([dashboardKnowledgeAccess(id, role), admin ? null : dashboardDirectory(id, role), dashboardPlugins(id, role)]);
    return <MobileHome name={name} speech={speechReady() ? "online" : "device"} access={{ admin, system: isSystemAdministrator(role), knowledge: knowledge !== "none",
      tasks: admin || directory?.taskAccessVersion === 1, teams: admin || !!directory?.teams?.length, plugins: plugins.map(p => ({ href: p.href, label: p.label })) }} />;
  }
  return <MissionControl userId={id} name={name} role={role} />;
}
