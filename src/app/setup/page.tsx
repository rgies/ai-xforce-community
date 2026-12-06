import { redirect } from "next/navigation";
import { readPortalConfig } from "@/lib/setup-config";
import { SetupWizard } from "@/components/setup-wizard";

export const dynamic = "force-dynamic";

export default function SetupPage() {
  const config = readPortalConfig();
  if (config?.stage === "complete") redirect("/login");
  return <SetupWizard pending={config?.stage === "pending"} />;
}
