"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { PowerIcon, useSystemHalt } from "@/components/system-halt";

/** Gemeinsames Auf-/Zuklappen für Kopfzeilenmenüs: schließt bei Seitenwechsel, Klick außerhalb und Escape. */
export function useMenuDisclosure() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    function keyboard(event: KeyboardEvent) {
      if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", keyboard);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", keyboard);
    };
  }, [open]);

  return { open, setOpen, root, trigger, pathname };
}

/** Symbole der Einstellungseinträge (gleiche Strichstärke wie die Reiter im System Setup). */
const paths = {
  profile: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6" /></>,
  limits: <><path d="M4.5 18a8.5 8.5 0 1 1 15 0" /><path d="m12 14.5 3.5-4" /><circle cx="12" cy="15" r="1.2" /></>,
  prompt: <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></>,
  setup: <><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>,
  plugins: <><path d="M9 3h6v4a2 2 0 1 0 4 0h2v6h-2a2 2 0 1 0 0 4h2v4H3v-6h2a2 2 0 1 0 0-4H3V7h6z" /></>,
};
function MenuIcon({ name }: { name: keyof typeof paths }) {
  return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export function SettingsMenu({ isAdmin, isSystemAdmin }: { isAdmin: boolean; isSystemAdmin: boolean }) {
  const { open, setOpen, root, trigger, pathname } = useMenuDisclosure();
  const halt = useSystemHalt();

  return <div className="settings-menu" ref={root} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button ref={trigger} type="button" className="settings-trigger" title="Einstellungen"
      aria-label="Einstellungen" aria-expanded={open} aria-controls="settings-links"
      onClick={() => setOpen(value => !value)}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.08a1.65 1.65 0 0 0-1.08-1.52 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.08A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33 1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.08A1.65 1.65 0 0 0 15 4.6a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82 1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.08A1.65 1.65 0 0 0 19.4 15Z" />
      </svg>
    </button>
    <div id="settings-links" className="settings-links" hidden={!open}>
      <Link href="/dashboard/profile" onClick={() => setOpen(false)} aria-current={pathname === "/dashboard/profile" ? "page" : undefined}><MenuIcon name="profile" />Profil</Link>
      {isAdmin && <Link href="/dashboard/users" onClick={() => setOpen(false)} aria-current={pathname === "/dashboard/users" ? "page" : undefined}><MenuIcon name="users" />Benutzer</Link>}
      {isSystemAdmin && <Link href="/dashboard/limits" onClick={() => setOpen(false)} aria-current={pathname === "/dashboard/limits" ? "page" : undefined}><MenuIcon name="limits" />Limits</Link>}
      {isSystemAdmin && <Link href="/dashboard/prompts" onClick={() => setOpen(false)} aria-current={pathname === "/dashboard/prompts" ? "page" : undefined}><MenuIcon name="prompt" />System Prompt</Link>}
      {isSystemAdmin && <Link href="/dashboard/workforce" onClick={() => setOpen(false)} aria-current={pathname === "/dashboard/workforce" ? "page" : undefined}><MenuIcon name="setup" />System Setup</Link>}
      {isSystemAdmin && <Link href="/dashboard/plugins" onClick={() => setOpen(false)} aria-current={pathname.startsWith("/dashboard/plugins") ? "page" : undefined}><MenuIcon name="plugins" />Plugins</Link>}
      {isAdmin && halt?.canControl && halt.available && !halt.status?.halted && <button type="button" className="settings-halt" onClick={() => { setOpen(false); halt.openHalt(); }}><PowerIcon size={16} />Not-Aus</button>}
    </div>
  </div>;
}
