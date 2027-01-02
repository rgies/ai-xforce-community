import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { UsersManager } from "@/components/users-manager";
import { isAdministrator, isSystemAdministrator } from "@/lib/agent-access-policy";

export const dynamic = "force-dynamic";

/** Administratoren und Systembetreuer; Administratorkonten verwalten nur Administratoren (serverseitig im Auth-Hook erzwungen). */
export default async function UsersPage() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  if (!isAdministrator(session.user.role)) notFound();
  return <section className="stack um-page">
    <UsersManager currentUserId={session.user.id} canManageAdmins={isSystemAdministrator(session.user.role)} />
  </section>;
}
