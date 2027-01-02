import { dashboardDirectory } from "@/lib/dashboard-data";
import { dashboardKnowledgeAccess } from "@/lib/knowledge-access";
import { dashboardPlugins } from "@/lib/plugin-access";
import { pluginHref } from "@/lib/plugin-access-policy";
import { getAuth } from "@/lib/auth";
import { isPortalConfigured } from "@/lib/setup-config";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { SignOutButton } from "@/components/signout-button";
import { SettingsMenu } from "@/components/settings-menu";
import { InboxIndicator } from "@/components/inbox";
import { NavMoreMenu, type NavItem } from "@/components/nav-more-menu";
import { isAdministrator, isSystemAdministrator } from "@/lib/agent-access-policy";
import { ActivityProvider } from "@/components/activity-provider";
import { ManualHelper } from "@/components/manual-helper";
import { CurrentUserAvatarProvider, UserAvatar } from "@/components/user-avatar";
import { UsageBanner } from "@/components/usage-banner";
import { SessionKeepAlive } from "@/components/session-keep-alive";
import { SystemHaltBanner, SystemHaltProvider } from "@/components/system-halt";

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
  // Hauptmenüpunkte installierter Plugins (Plugin-Vertrag 7), nur mit Recht dieses Benutzers.
  const plugins = await dashboardPlugins(session.user.id, session.user.role);
  // Unter 700px wandern diese Punkte ins „…“-Menü (globals.css); Übersicht übernimmt dort das Logo.
  const moreItems: NavItem[] = [...plugins.map(p => ({ href: pluginHref(p.id), label: p.label })), ...(isAdmin ? [{ href: "/dashboard/activity", label: "Aktivität" }] : [])];
  return <CurrentUserAvatarProvider key={session.user.id} user={{id:session.user.id,name:session.user.name,image:session.user.image??null}}><SystemHaltProvider><div className="site">
    <header className="topbar">
      <Link href="/dashboard" className="brand" title="Übersicht"><BrandMark size={32} /><span className="brand-name">AI-XForce <small>Portal</small></span></Link>
      <nav aria-label="Hauptnavigation">
        <Link href="/dashboard" className="nav-secondary">Übersicht</Link>
        <Link href="/dashboard/chat">Chat</Link>
        {showTasks && <Link href="/dashboard/tasks">Aufgaben</Link>}
        {showTeams && <Link href="/dashboard/teams">Teams</Link>}
        {knowledgeAccess !== "none" && <Link href="/dashboard/knowledge">Wissen</Link>}
        {plugins.map(p => <Link key={p.id} href={p.href} className="nav-secondary">{p.label}</Link>)}
        {isAdmin && <Link href="/dashboard/activity" className="nav-secondary">Aktivität</Link>}
        <NavMoreMenu items={moreItems} />
      </nav>
      <div className="account"><InboxIndicator /><SettingsMenu isAdmin={isAdmin} isSystemAdmin={isSystemAdmin} /><Link href="/dashboard/profile" className="portal-avatar-name" title="Mein Profil" aria-label="Mein Profil"><UserAvatar size={32}/><span className="account-name">{session.user.name}</span></Link><SignOutButton /></div>
    </header>
    <SystemHaltBanner />
    <UsageBanner />
    <main className="content"><ActivityProvider admin={isAdmin}>{children}</ActivityProvider></main>
    <ManualHelper />
    <SessionKeepAlive />
  </div></SystemHaltProvider></CurrentUserAvatarProvider>;
}
