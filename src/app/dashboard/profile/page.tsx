import Link from "next/link";
import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { readPersonalProfile } from "@/lib/profile-store";
import { ProfileForm } from "@/components/profile-form";
import { ProfileAvatarEditor } from "@/components/profile-avatar-editor";
import { ChangePasswordForm } from "@/components/change-password-form";
import { NotificationSettingsForm } from "@/components/notification-settings";

export const dynamic = "force-dynamic";
const TABS = [["data", "Persönliche Daten"], ["password", "Passwort ändern"], ["notifications", "Benachrichtigungen"]] as const;
type Tab = typeof TABS[number][0];

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  const requested = (await searchParams).tab;
  const tab: Tab = TABS.find(([id]) => id === requested)?.[0] ?? "data";
  return <section className="stack">
    <div className="eyebrow">MEIN KONTO</div>
    <h1>Profil</h1>
    <nav className="profile-tabs" aria-label="Profilbereiche">
      {TABS.map(([id, label]) => <Link key={id} href={id === "data" ? "/dashboard/profile" : "/dashboard/profile?tab=" + id} aria-current={tab === id ? "page" : undefined}>{label}</Link>)}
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
  </section>;
}
