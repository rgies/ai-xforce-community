import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { LimitsPanel } from "@/components/limits-panel";
import { AgentLimitsPanel } from "@/components/agent-limits-panel";
import { isSystemAdministrator } from "@/lib/agent-access-policy";

export const dynamic = "force-dynamic";

export default async function LimitsPage() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session || !isSystemAdministrator(session.user.role)) notFound();
  return <section className="stack">
    <div className="eyebrow">ADMINISTRATION</div>
    <h1>Limits</h1>
    <p className="muted">Legt fest, wie viele Teams, AI-Mitarbeiter, AI-Stakeholder, AI-Experten, Skills und Benutzer diese Installation höchstens umfasst und wie viele Arbeitsschritte ein KI-Mitarbeiter pro Auftrag ausführen darf. Nur Administratoren sehen und ändern diese Werte.</p>
    <LimitsPanel />
    <AgentLimitsPanel />
  </section>;
}
