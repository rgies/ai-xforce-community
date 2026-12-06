import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { readPersonalProfile } from "@/lib/profile-store";
import { ProfileForm } from "@/components/profile-form";
import { ProfileAvatarEditor } from "@/components/profile-avatar-editor";
import { ChangePasswordForm } from "@/components/change-password-form";

export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  return <section className="stack">
    <div className="eyebrow">MEIN KONTO</div>
    <h1>Profil</h1>
    <div className="panel stack">
      <h2>Persönliche Daten</h2>
      <ProfileAvatarEditor />
      <hr/>
      <ProfileForm profile={await readPersonalProfile(session.user.id,session.user.name)} email={session.user.email} />
    </div>
    <div className="panel stack">
      <h2>Passwort ändern</h2>
      <ChangePasswordForm />
    </div>
  </section>;
}
