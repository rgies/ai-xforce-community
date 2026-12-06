import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isAdministrator } from "@/lib/agent-access-policy";
import { dashboardVisualDirectory } from "@/lib/dashboard-portraits";
import { ActivityMonitor } from "@/components/activity-monitor";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { safeN8nMainUrl } from "@/lib/n8n-links";
export const dynamic = "force-dynamic";
export default async function ActivityPage(){
  const session=await getAuth().api.getSession({headers:await headers()});
  if(!session)redirect("/login");
  if(!isAdministrator(session.user.role))redirect("/dashboard");
  const directory=await dashboardVisualDirectory(session.user.id,session.user.role);
  let n8nMainUrl="";
  try { n8nMainUrl=safeN8nMainUrl(readWorkforceConfig()?.n8nMainUrl); } catch { /* Optional admin links must not block activity. */ }
  return <ActivityMonitor agents={directory.agents} n8nMainUrl={n8nMainUrl}/>;
}
