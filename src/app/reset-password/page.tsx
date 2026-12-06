import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthBrand } from "@/components/auth-brand";
import { ResetPasswordForm } from "@/components/password-reset-forms";
import { isPortalConfigured } from "@/lib/setup-config";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({ searchParams }: {
  searchParams: Promise<{ token?: string | string[]; error?: string | string[] }>;
}) {
  if (!isPortalConfigured()) redirect("/setup");
  const { token, error } = await searchParams;
  return <main className="auth-layout"><section className="auth-card">
    <AuthBrand />
    <h1 className="auth-heading">Neues Passwort</h1>
    {typeof token === "string" && token && !error ? <>
      <p className="muted auth-intro">Wähle ein neues Passwort mit mindestens 12 Zeichen.</p>
      <ResetPasswordForm token={token} />
    </> : <p className="error" role="alert">Dieser Link ist ungültig oder abgelaufen. <Link href="/forgot-password">Neuen Link anfordern</Link>.</p>}
    <div className="auth-back"><Link href="/login">Zurück zur Anmeldung</Link></div>
  </section></main>;
}
