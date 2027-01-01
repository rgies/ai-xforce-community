import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isAdministrator, isSystemAdministrator } from "@/lib/agent-access-policy";
import { dashboardVisualDirectory } from "@/lib/dashboard-portraits";
import { ActivityMonitor } from "@/components/activity-monitor";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { safeN8nMainUrl } from "@/lib/n8n-links";
import { Suspense } from "react";
export const dynamic = "force-dynamic";
export default async function ActivityPage(){
  const session=await getAuth().api.getSession({headers:await headers()});
  if(!session)redirect("/login");
  if(!isAdministrator(session.user.role))redirect("/dashboard");
  let n8nMainUrl="";
  try { n8nMainUrl=safeN8nMainUrl(readWorkforceConfig()?.n8nMainUrl); } catch { /* Optional admin links must not block activity. */ }
  // Seite sofort ausliefern: Die Aktivitätsdaten (ActivityProvider) laden parallel zum Agentenverzeichnis statt danach.
  return <Suspense fallback={<div className="mc-card mc-muted" role="status">Wird geladen …</div>}><Monitor userId={session.user.id} role={session.user.role} n8nMainUrl={n8nMainUrl}/></Suspense>;
}
async function Monitor({userId,role,n8nMainUrl}:{userId:string;role:string|null|undefined;n8nMainUrl:string}){
  const directory=await dashboardVisualDirectory(userId,role);
  return <ActivityMonitor agents={directory.agents} n8nMainUrl={n8nMainUrl} canEditCredit={isSystemAdministrator(role)}/>;
}
