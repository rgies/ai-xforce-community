import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { UsersManager } from "@/components/users-manager";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session || !String(session.user.role ?? "user").split(",").includes("admin")) notFound();
  return <section className="stack">
    <div className="eyebrow">ADMINISTRATION</div><h1>Benutzerverwaltung</h1>
    <p className="muted">Administratoren können Benutzer anlegen, Rollen ändern, Zugänge sperren und Passwörter zurücksetzen.</p>
    <UsersManager currentUserId={session.user.id} />
  </section>;
}
