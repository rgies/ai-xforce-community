import { dashboardKnowledgeAccess } from "@/lib/knowledge-access";
import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { KnowledgeMap } from "@/components/knowledge-map";
import { KnowledgeChat } from "@/components/knowledge-chat";
import { BrainDialog } from "@/components/brain-dialog";
import { KnowledgeWorkspaceLibrary } from "@/components/knowledge-workspace-library";
import { isWorkspaceView } from "@/lib/knowledge-workspace";
import { isAdministrator } from "@/lib/agent-access-policy";
import { readWorkforceConfig } from "@/lib/workforce-config";
export const dynamic = "force-dynamic";
const url=(view:string)=>"/dashboard/knowledge"+(view==="company"?"":"?view="+view);
const learningTabs=[["learning","Learnings"],["patterns","Lernmuster"],["article","Artikelentwürfe"],["improvement","Verbesserungspotenziale"],["innovation_transfer","Innovationsimpulse"]] as const;
export default async function KnowledgePage({searchParams}:{searchParams:Promise<{view?:string|string[]}>}) {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const knowledgeAccess = await dashboardKnowledgeAccess(session.user.id, session.user.role);
  if (knowledgeAccess === "none") redirect("/dashboard");
  const admin=isAdministrator(session.user.role);
  const requested=(await searchParams).view;
  const view=admin&&isWorkspaceView(requested)?requested:"company";
  const learning=view!=="company"&&view!=="innovation";
  let configured = false;
  try { configured = Boolean(readWorkforceConfig()); } catch { /* show unavailable */ }
  return <>
    {admin&&<nav className="kw-navigation" aria-label="Organisationales Gedächtnis">
      <Link href={url("company")} aria-current={view==="company"?"page":undefined}><strong>Company Brain</strong><small>Was wissen wir?</small></Link>
      <Link href={url("innovation")} aria-current={view==="innovation"?"page":undefined}><strong>Innovation Brain</strong><small>Was könnten wir tun?</small></Link>
      <Link href={url("learning")} aria-current={learning?"page":undefined}><strong>Learning Brain</strong><small>Was haben wir gelernt?</small></Link>
    </nav>}
    {learning&&<nav className="kw-subnavigation" aria-label="Learning Brain Bereiche">{learningTabs.map(([key,label])=><Link key={key} href={url(key)} aria-current={view===key?"page":undefined}>{label}</Link>)}</nav>}
    {view==="company"?<section key="workspace:company" className="knowledge-workspace" aria-label="Company Brain Workspace">
      <KnowledgeMap configured={configured} access={knowledgeAccess} />
      <KnowledgeChat configured={configured} access={knowledgeAccess} />
    </section>:<section key={learning?"workspace:learning":"workspace:innovation"} className="knowledge-workspace kw-brain-workspace" aria-label={learning?"Learning Brain Workspace":"Innovation Brain Workspace"}><KnowledgeWorkspaceLibrary key={"library:"+view} view={view} configured={configured}/><BrainDialog key={learning?"dialog:learning":"dialog:innovation"} brain={learning?"learning":"innovation"} configured={configured}/></section>}
  </>;
}
