import { AuthBrand } from "@/components/auth-brand";
import { LoginForm } from "@/components/login-form";
import { getAuth } from "@/lib/auth";
import { isPortalConfigured } from "@/lib/setup-config";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (!isPortalConfigured()) redirect("/setup");
  const session = await getAuth().api.getSession({ headers: await headers() });
  if (session) redirect("/dashboard");
  return <main className="auth-layout"><section className="auth-card">
    <AuthBrand />
    <h1 className="auth-heading">Willkommen zurück.</h1>
    <p className="muted auth-intro">Melde dich an, um auf deine AI-Workforce zuzugreifen.</p>
    <LoginForm />
  </section></main>;
}
