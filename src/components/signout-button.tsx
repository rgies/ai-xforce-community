"use client";
import { authClient } from "@/lib/auth-client";
import { clearReturnPath } from "@/lib/login-return";
import { disablePush } from "@/lib/push-client";
import { useRouter } from "next/navigation";
export function SignOutButton() {
  const router = useRouter();
  return <button className="link-button signout-button" title="Abmelden" aria-label="Abmelden" onClick={async () => {
    // Auf geteilten Geräten keine Mitteilungen mehr für dieses Konto.
    await disablePush().catch(() => {});
    await authClient.signOut(); clearReturnPath(); router.replace("/login"); router.refresh();
  }}><span className="signout-label">Abmelden</span>
    <svg className="signout-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" />
    </svg></button>;
}
