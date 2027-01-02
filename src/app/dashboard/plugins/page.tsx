import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { PluginsPanel } from "@/components/plugins-panel";
import { isSystemAdministrator } from "@/lib/agent-access-policy";

export const dynamic = "force-dynamic";

export default async function PluginsPage() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  if (!isSystemAdministrator(session.user.role)) notFound();
  return <section className="stack">
    <div className="eyebrow">EINSTELLUNGEN · PLUGINS</div>
    <h1>Plugins</h1>
    <p className="muted">Zusätzliche Fähigkeiten für die AI-Workforce aus dem geprüften AI-XForce-Katalog. Installiert wird in n8n; Werkzeuge eines Plugins erscheinen im Katalog der Personalakten und sind erst nach Freigabe nutzbar.</p>
    <PluginsPanel />
  </section>;
}
