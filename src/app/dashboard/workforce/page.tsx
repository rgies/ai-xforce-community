import { getAuth } from "@/lib/auth";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { WorkforceSettings } from "@/components/workforce-settings";

export const dynamic = "force-dynamic";

export default async function WorkforcePage() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (!session || !String(session.user.role ?? "user").split(",").includes("admin")) notFound();
  return <section className="stack">
    <WorkforceSettings />
  </section>;
}
