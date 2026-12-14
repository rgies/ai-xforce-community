"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";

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

export function SettingsMenu({ isAdmin, isSystemAdmin }: { isAdmin: boolean; isSystemAdmin: boolean }) {
  const { open, setOpen, root, trigger, pathname } = useMenuDisclosure();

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
      <Link href="/dashboard/profile" onClick={() => setOpen(false)} aria-current={pathname === "/dashboard/profile" ? "page" : undefined}>Profil</Link>
      {isAdmin && <Link href="/dashboard/users" onClick={() => setOpen(false)} aria-current={pathname === "/dashboard/users" ? "page" : undefined}>Benutzer</Link>}
      {isSystemAdmin && <Link href="/dashboard/limits" onClick={() => setOpen(false)} aria-current={pathname === "/dashboard/limits" ? "page" : undefined}>Limits</Link>}
      {isSystemAdmin && <Link href="/dashboard/prompts" onClick={() => setOpen(false)} aria-current={pathname === "/dashboard/prompts" ? "page" : undefined}>System Prompt</Link>}
      {isSystemAdmin && <Link href="/dashboard/processes" onClick={() => setOpen(false)} aria-current={pathname === "/dashboard/processes" ? "page" : undefined}>n8n Prozesse</Link>}
      {isSystemAdmin && <Link href="/dashboard/workforce" onClick={() => setOpen(false)} aria-current={pathname === "/dashboard/workforce" ? "page" : undefined}>n8n Setup</Link>}
      {isSystemAdmin && <Link href="/dashboard/plugins" onClick={() => setOpen(false)} aria-current={pathname.startsWith("/dashboard/plugins") ? "page" : undefined}>Plugins</Link>}
    </div>
  </div>;
}
