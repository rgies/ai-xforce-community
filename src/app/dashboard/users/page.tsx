import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { UsersManager } from "@/components/users-manager";
import { isAdministrator, isSystemAdministrator } from "@/lib/agent-access-policy";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session || !isAdministrator(session.user.role)) notFound();
  return <section className="stack">
    <div className="eyebrow">ADMINISTRATION</div><h1>Benutzerverwaltung</h1>
    <p className="muted">Administratoren und Systembetreuer können Benutzer anlegen, Rollen ändern, Zugänge sperren und Passwörter zurücksetzen. Administratorkonten verwalten nur Administratoren.</p>
    <UsersManager currentUserId={session.user.id} canManageAdmins={isSystemAdministrator(session.user.role)} />
  </section>;
}
