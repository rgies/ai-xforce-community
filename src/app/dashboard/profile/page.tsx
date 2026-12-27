import Link from "next/link";
import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { readPersonalProfile } from "@/lib/profile-store";
import { ProfileForm } from "@/components/profile-form";
import { ProfileAvatarEditor } from "@/components/profile-avatar-editor";
import { ChangePasswordForm } from "@/components/change-password-form";
import { NotificationSettingsForm } from "@/components/notification-settings";
import { PluginProfileView } from "@/components/plugin-page";
import { profilePlugins } from "@/lib/plugin-access";

export const dynamic = "force-dynamic";
const TABS = [["data", "Persönliche Daten"], ["password", "Passwort ändern"], ["notifications", "Benachrichtigungen"]] as const;

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const requested = (await searchParams).tab;
  // Reiter von Plugins stehen hinter den eigenen, z. B. das persönliche Postfach.
  const plugins = await profilePlugins();
  const tabs: (readonly [string, string])[] = [...TABS, ...plugins.map(p => ["plugin-" + p.id, p.label] as const)];
  const tab = tabs.find(([id]) => id === requested)?.[0] ?? "data";
  const plugin = plugins.find(p => "plugin-" + p.id === tab);
  return <section className="stack">
    <div className="eyebrow">MEIN KONTO</div>
    <h1>Profil</h1>
    <nav className="profile-tabs" aria-label="Profilbereiche">
      {tabs.map(([id, label]) => <Link key={id} href={id === "data" ? "/dashboard/profile" : "/dashboard/profile?tab=" + id} aria-current={tab === id ? "page" : undefined}>{label}</Link>)}
    </nav>
    {tab === "data" && <div className="panel stack">
      <h2>Persönliche Daten</h2>
      <ProfileAvatarEditor />
      <hr/>
      <ProfileForm profile={await readPersonalProfile(session.user.id,session.user.name)} email={session.user.email} />
    </div>}
    {tab === "password" && <div className="panel stack">
      <h2>Passwort ändern</h2>
      <ChangePasswordForm />
    </div>}
    {tab === "notifications" && <div className="panel stack">
      <h2>Benachrichtigungen</h2>
      <NotificationSettingsForm email={session.user.email} />
    </div>}
    {plugin && <PluginProfileView key={plugin.id} id={plugin.id} />}
  </section>;
}
