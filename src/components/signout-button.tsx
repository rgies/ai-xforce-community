"use client";
import { authClient } from "@/lib/auth-client";
import { useRouter } from "next/navigation";
export function SignOutButton() {
  const router = useRouter();
  return <button className="link-button" onClick={async () => {
    await authClient.signOut(); router.replace("/login"); router.refresh();
  }}>Abmelden</button>;
}
