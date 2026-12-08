import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ProcessesPanel } from "@/components/processes-panel";

export const dynamic = "force-dynamic";

export default async function ProcessesPage() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session || !String(session.user.role ?? "user").split(",").includes("admin")) notFound();
  return <section className="stack">
    <div className="eyebrow">ADMINISTRATION · WORKFORCE</div>
    <h1>n8n Prozesse</h1>
    <p className="muted">Alle zeitgesteuerten Workflows der AI-Workforce mit Zeitplan, Zustand und Kosten. Ein- und Ausschalten wirkt sofort in n8n.</p>
    <ProcessesPanel />
  </section>;
}
