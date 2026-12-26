"use client";
import Link from "next/link";
import { Fragment, useRef, useState, type ReactNode } from "react";
import { SignOutButton } from "@/components/signout-button";
import { PowerIcon, useSystemHalt } from "@/components/system-halt";
import { HELP_EVENT } from "@/lib/live-policy";

export type HomeAccess = { admin: boolean; system: boolean; tasks: boolean; teams: boolean; knowledge: boolean; plugins: { href: string; label: string }[] };
const icon = (d: ReactNode) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;

/** Menü der mobilen Startseite: ersetzt dort Kopfzeile, Zahnrad und Hilfe-Maskottchen. Rechte prüft jede Seite selbst. */
export function MobileHomeMenu({ access }: { access: HomeAccess }) {
  const dialog = useRef<HTMLDialogElement>(null), halt = useSystemHalt();
  const [help, setHelp] = useState(false);
  const close = () => dialog.current?.close();
  // Die Hilfe gibt es nur, wenn die Workforce das Systemhandbuch anbietet; dann ist das Maskottchen (hier ausgeblendet) vorhanden.
  const open = () => { setHelp(!!document.querySelector(".xfc-launcher")); dialog.current?.showModal(); };
  const row = (href: string, label: string, d: ReactNode) => <Link href={href} className="mh-menu-row" onClick={close}>{icon(d)}<span>{label}</span><span aria-hidden="true">→</span></Link>;
  return <>
    <button type="button" className="mh-round" aria-label="Menü öffnen" title="Menü" aria-haspopup="dialog" onClick={open}>{icon(<path d="M5 7h14M5 12h14M5 17h14" />)}</button>
    <dialog ref={dialog} className="mh-menu-dialog" aria-label="Menü" onClick={e => { if (e.target === dialog.current) close(); }}>
      <div className="mh-menu-head"><h2>Deine AI-XForce</h2><button type="button" className="mh-round" aria-label="Menü schließen" onClick={close}>{icon(<path d="M6 6l12 12M18 6 6 18" />)}</button></div>
      <nav className="mh-menu-group" aria-label="Bereiche">
        {row("/dashboard?view=overview", "Übersicht", <><path d="M4 11.5 12 4l8 7.5" /><path d="M6 10v10h12V10" /></>)}
        {row("/dashboard/chat", "Chat", <path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.3 8.7 8.7 0 0 1-3.9-.9L3 20.5l1.7-4.9a8.1 8.1 0 0 1-.9-3.8A8.4 8.4 0 0 1 12.5 3.5a8.4 8.4 0 0 1 8.5 8Z" />)}
        {access.tasks && row("/dashboard/tasks", "Aufgaben", <path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01" />)}
        {access.teams && row("/dashboard/teams", "Teams", <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6" /></>)}
        {access.knowledge && row("/dashboard/knowledge", "Wissen", <path d="M12 6c-2-1.5-5-2-9-2v14c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2Zm0 0v14" />)}
        {access.plugins.map(p => <Fragment key={p.href}>{row(p.href, p.label, <><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>)}</Fragment>)}
        {access.admin && row("/dashboard/activity", "Aktivität", <path d="M3 12h4l3-8 4 16 3-8h4" />)}
        {row("/dashboard/inbox", "Nachrichten", <><path d="M18 9a6 6 0 1 0-12 0c0 6-2.5 7-2.5 7h17S18 15 18 9" /><path d="M10 20a2 2 0 0 0 4 0" /></>)}
      </nav>
      <nav className="mh-menu-group" aria-label="Einstellungen">
        {row("/dashboard/profile", "Profil", <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>)}
        {access.admin && row("/dashboard/users", "Benutzer", <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M19 8v6M16 11h6" /></>)}
        {access.system && row("/dashboard/limits", "Limits", <><path d="M4.5 18a8.5 8.5 0 1 1 15 0" /><path d="m12 14.5 3.5-4" /></>)}
        {access.system && row("/dashboard/prompts", "System Prompt", <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></>)}
        {access.system && row("/dashboard/workforce", "System Setup", <><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>)}
        {access.system && row("/dashboard/plugins", "Plugins", <path d="M9 3h6v4a2 2 0 1 0 4 0h2v6h-2a2 2 0 1 0 0 4h2v4H3v-6h2a2 2 0 1 0 0-4H3V7h6z" />)}
        {help && <button type="button" className="mh-menu-row" onClick={() => { close(); window.dispatchEvent(new Event(HELP_EVENT)); }}>{icon(<><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.300c-.7.3-1 .8-1 1.700M12 17h.01" /></>)}<span>Hilfe</span><span aria-hidden="true">→</span></button>}
      </nav>
      <div className="mh-menu-foot">
        {access.admin && halt?.canControl && halt.available && !halt.status?.halted && <button type="button" className="mh-menu-halt" onClick={() => { close(); halt.openHalt(); }}><PowerIcon size={16} />Not-Aus</button>}
        <SignOutButton />
      </div>
    </dialog>
  </>;
}
