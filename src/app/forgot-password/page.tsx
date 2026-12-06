import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthBrand } from "@/components/auth-brand";
import { ForgotPasswordForm } from "@/components/password-reset-forms";
import { isPortalConfigured } from "@/lib/setup-config";
import { readResetMailConfig } from "@/lib/reset-mail";

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  if (!isPortalConfigured()) redirect("/setup");
  return <main className="auth-layout"><section className="auth-card">
    <AuthBrand />
    <h1 className="auth-heading">Passwort vergessen?</h1>
    {readResetMailConfig() ? <>
      <p className="muted auth-intro">Gib deine E-Mail-Adresse ein, um ein neues Passwort festzulegen.</p>
      <ForgotPasswordForm />
    </> : <p className="muted auth-intro">Der E-Mail-Versand ist noch nicht eingerichtet. Bitte wende dich an deinen Administrator.</p>}
    <div className="auth-back"><Link href="/login">Zurück zur Anmeldung</Link></div>
  </section></main>;
}
