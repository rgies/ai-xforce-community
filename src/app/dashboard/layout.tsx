import { dashboardDirectory } from "@/lib/dashboard-data";
import { dashboardKnowledgeAccess } from "@/lib/knowledge-access";
import { getAuth } from "@/lib/auth";
import { isPortalConfigured } from "@/lib/setup-config";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { SignOutButton } from "@/components/signout-button";
import { SettingsMenu } from "@/components/settings-menu";
import { isAdministrator, isSystemAdministrator } from "@/lib/agent-access-policy";
import { ActivityProvider } from "@/components/activity-provider";
import { ManualHelper } from "@/components/manual-helper";
import { CurrentUserAvatarProvider, UserAvatar } from "@/components/user-avatar";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  if (!isPortalConfigured()) redirect("/setup");
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const isAdmin = isAdministrator(session.user.role);
  const isSystemAdmin = isSystemAdministrator(session.user.role);
  const knowledgeAccess = await dashboardKnowledgeAccess(session.user.id, session.user.role);
  const directory = isAdmin ? null : await dashboardDirectory(session.user.id, session.user.role);
  const showTeams = isAdmin || !!directory?.teams?.length;
  const showTasks = isAdmin || directory?.taskAccessVersion === 1;
  return <CurrentUserAvatarProvider key={session.user.id} user={{id:session.user.id,name:session.user.name,image:session.user.image??null}}><div className="site">
    <header className="topbar">
      <Link href="/dashboard" className="brand">AI-XForce <span>Portal</span></Link>
      <nav aria-label="Hauptnavigation">
        <Link href="/dashboard">Übersicht</Link>
        <Link href="/dashboard/chat">Chat</Link>
        {showTasks && <Link href="/dashboard/tasks">Aufgaben</Link>}
        {showTeams && <Link href="/dashboard/teams">Teams</Link>}
        {knowledgeAccess !== "none" && <Link href="/dashboard/knowledge">Wissen</Link>}
        {isAdmin && <Link href="/dashboard/activity">Aktivität</Link>}
      </nav>
      <div className="account"><SettingsMenu isAdmin={isAdmin} isSystemAdmin={isSystemAdmin} /><Link href="/dashboard/profile" className="portal-avatar-name" title="Mein Profil"><UserAvatar size={32}/><span>{session.user.name}</span></Link><SignOutButton /></div>
    </header>
    <main className="content"><ActivityProvider admin={isAdmin}>{children}</ActivityProvider></main>
    <ManualHelper />
  </div></CurrentUserAvatarProvider>;
}
