"use client";

import { useEffect, useId, useRef, type FormEvent, type ReactNode } from "react";
import { isAdministrator, isSystemAdministrator, roleLabel } from "@/lib/agent-access-policy";
import "./users-manager.css";

/** Native Modal-Dialog der Benutzerverwaltung (zentriert oder als Drawer rechts). Escape schließt, Klick daneben nicht (Entwürfe schützen). */
export function UserDialog({ title, description, drawer = false, busy = false, onClose, onSubmit, footer, children }: {
  title: string; description?: string; drawer?: boolean; busy?: boolean; onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void; footer: ReactNode; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null), id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    dialog.querySelector<HTMLElement>(".um-dialog-body input:not([disabled]), .um-dialog-body select, .um-dialog-body button")?.focus();
    return () => { dialog.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={ref} className={drawer ? "um-dialog um-drawer" : "um-dialog"} aria-labelledby={id}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <form className="um-dialog-form" onSubmit={event => { event.preventDefault(); onSubmit(event); }}>
      <header className="um-dialog-head">
        <div><h2 id={id}>{title}</h2>{description && <p>{description}</p>}</div>
        <button type="button" className="um-icon-button" onClick={onClose} disabled={busy} aria-label="Schließen"><UmIcon name="x" /></button>
      </header>
      <div className="um-dialog-body">{children}</div>
      <footer className="um-dialog-foot">{footer}</footer>
    </form>
  </dialog>;
}

const paths: Record<string, ReactNode> = {
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  up: <path d="m7 10 5-5 5 5M12 5v14" />,
  down: <path d="m7 14 5 5 5-5M12 5v14" />,
  left: <path d="m15 18-6-6 6-6" />,
  right: <path d="m9 18 6-6-6-6" />,
  shield: <><path d="m12 22 7-4V5l-7-3-7 3v13z" /><path d="m9 12 2 2 4-4" /></>,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1" /></>,
  lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>,
  unlock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 7-2" /></>,
  key: <><circle cx="7.5" cy="15.5" r="4.5" /><path d="m11 12 9-9 2 2-3 3 2 2-2 2-2-2" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21v-2a8 8 0 0 1 16 0v2" /></>,
  x: <path d="m6 6 12 12M18 6 6 18" />,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
  check: <path d="m5 12 4 4L19 6" />,
  eye: <><path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Z" /><circle cx="12" cy="12" r="3" /></>,
};
export function UmIcon({ name }: { name: keyof typeof paths | string }) {
  return <svg className="um-icon" viewBox="0 0 24 24" aria-hidden="true">{paths[name]}</svg>;
}

/** Rollenabzeichen: Administrator (Schild), Systembetreuer (Zahnrad), Benutzer neutral. */
export function RoleBadge({ role }: { role: string | null | undefined }) {
  const kind = isSystemAdministrator(role) ? "admin" : isAdministrator(role) ? "operator" : "user";
  return <span className={"um-role um-role-" + kind}>{kind === "admin" ? <UmIcon name="shield" /> : kind === "operator" ? <UmIcon name="gear" /> : null}{roleLabel(role)}</span>;
}
