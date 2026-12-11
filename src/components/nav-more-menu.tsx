"use client";

import Link from "next/link";
import { useMenuDisclosure } from "@/components/settings-menu";

export type NavItem = { href: string; label: string };

/** „…“-Menü der Hauptnavigation; nur auf schmalen Bildschirmen sichtbar (globals.css). */
export function NavMoreMenu({ items }: { items: NavItem[] }) {
  const { open, setOpen, root, trigger, pathname } = useMenuDisclosure();
  if (!items.length) return null;
  const active = items.some(item => pathname.startsWith(item.href));
  return <div className="settings-menu nav-more" ref={root} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button ref={trigger} type="button" className="settings-trigger nav-more-trigger" title="Weitere Menüpunkte"
      aria-label="Weitere Menüpunkte" aria-expanded={open} aria-controls="nav-more-links" data-active={active || undefined}
      onClick={() => setOpen(value => !value)}>
      <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">
        <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
      </svg>
    </button>
    <div id="nav-more-links" className="settings-links" hidden={!open}>
      {items.map(item => <Link key={item.href} href={item.href} onClick={() => setOpen(false)}
        aria-current={pathname.startsWith(item.href) ? "page" : undefined}>{item.label}</Link>)}
    </div>
  </div>;
}
