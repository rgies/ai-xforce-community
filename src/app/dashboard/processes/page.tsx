import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Frühere Seite „n8n Prozesse“: seit 2026-12-17 Reiter „Prozesse“ im System Setup. Alte Lesezeichen leiten dorthin. */
export default async function ProcessesPage() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session) redirect("/login");
  if (!String(session.user.role ?? "user").split(",").includes("admin")) notFound();
  redirect("/dashboard/workforce#prozesse");
}
