import Link from "next/link";
import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { LimitsPanel } from "@/components/limits-panel";
import { AgentLimitsPanel } from "@/components/agent-limits-panel";
import { UsageSettingsPanel } from "@/components/usage-settings-panel";
import { isSystemAdministrator } from "@/lib/agent-access-policy";
import "@/components/notification-settings.css";

export const dynamic = "force-dynamic";
const TABS = [["usage", "Verbrauch"], ["counts", "Mengen"], ["execution", "Agentenausführung"]] as const;
const INTRO = {
  usage: "Legt fest, wie viel Modellnutzung ein Benutzer in 4 Stunden und in 7 Tagen verbrauchen darf, und zeigt den Verbrauch der ganzen Installation.",
  counts: "Legt fest, wie viele Teams, AI-Mitarbeiter, AI-Stakeholder, AI-Experten, Skills, Benutzer und Plugins diese Installation höchstens umfasst.",
  execution: "Legt fest, wie viele Arbeitsschritte ein KI-Mitarbeiter pro Auftrag ausführen darf.",
};

export default async function LimitsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  if (!isSystemAdministrator(session.user.role)) notFound();
  const requested = (await searchParams).tab;
  const tab = TABS.find(([id]) => id === requested)?.[0] ?? "usage";
  return <section className="stack">
    <div className="eyebrow">ADMINISTRATION</div>
    <h1>Limits</h1>
    <nav className="profile-tabs" aria-label="Limitbereiche">
      {TABS.map(([id, label]) => <Link key={id} href={id === "usage" ? "/dashboard/limits" : "/dashboard/limits?tab=" + id} aria-current={tab === id ? "page" : undefined}>{label}</Link>)}
    </nav>
    <p className="muted">{INTRO[tab]} Nur Administratoren sehen und ändern diese Werte.</p>
    {tab === "usage" && <UsageSettingsPanel />}
    {tab === "counts" && <LimitsPanel />}
    {tab === "execution" && <AgentLimitsPanel />}
  </section>;
}
