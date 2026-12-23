"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { AgentAccessEditor } from "@/components/agent-access-editor";
import { isAdministrator, isSystemAdministrator, roleLabel } from "@/lib/agent-access-policy";
import { pageItems, USER_PAGE_SIZES, type UserRoleFilter, type UserStatusFilter } from "@/lib/user-directory-policy";
import { UserAvatar } from "@/components/user-avatar";
import { useConfirmAction } from "@/components/confirm-dialog";
import { PageHero } from "@/components/page-hero";
import { RoleBadge, UserDialog, UmIcon } from "@/components/user-dialog";
import { UsageBadge, UsageBar, UsageMeterView } from "@/components/usage-meter";
import { PRESET_HINTS, PRESET_LABELS, usagePercent, USAGE_PRESETS, type Presets, type UsageCardView, type UsageMode, type UsagePreset } from "@/lib/usage-policy";

type UserRow = { id: string; name: string; email: string; image?: string | null; role?: string | null; banned?: boolean | null };
type ListResult = { users: UserRow[]; total: number; page: number; size: number; counts: { all: number; active: number; banned: number } };
type PortalRole = "user" | "operator" | "admin";
type UserUsage = UsageCardView & { assigned: UsagePreset | null; credits: { h4: number; d7: number } };
type UsageData = { mode: UsageMode; presets: Presets; users: Record<string, UserUsage> };
type Query = { q: string; role: UserRoleFilter; status: UserStatusFilter; sort: "asc" | "desc"; page: number; size: number };
type Dialog = { kind: "create" } | { kind: "role" | "password" | "access" | "usage"; user: UserRow } | null;
const ROLE_OPTIONS: PortalRole[] = ["user", "operator", "admin"];
const ROLE_HELP: Record<PortalRole, string> = {
  user: "Benutzer erhalten Zugriff über individuelle Teamfreigaben.",
  operator: "Systembetreuer verwalten den laufenden Betrieb; System Setup, System Prompt, Limits und Plugins bleiben Administratoren vorbehalten.",
  admin: "Administratoren haben vollen Zugriff, einschließlich System Setup und Administratorkonten.",
};
const TABS: { status: UserStatusFilter; label: string; count: keyof ListResult["counts"] }[] = [
  { status: "all", label: "Alle", count: "all" }, { status: "active", label: "Aktiv", count: "active" }, { status: "banned", label: "Gesperrt", count: "banned" },
];
const SYNC_AFTER_MS = 30_000;
const roleValue = (role: string | null | undefined): PortalRole =>
  isSystemAdministrator(role) ? "admin" : isAdministrator(role) ? "operator" : "user";
const message = (cause: unknown, fallback: string) => cause instanceof Error && cause.message ? cause.message : fallback;

export function UsersManager({ currentUserId, canManageAdmins }: { currentUserId: string; canManageAdmins: boolean }) {
  const roleOptions = ROLE_OPTIONS.filter(value => canManageAdmins || value !== "admin");
  /** Systembetreuer dürfen Administratorkonten nicht verändern (serverseitig zusätzlich erzwungen). */
  const locked = (user: UserRow) => user.id === currentUserId || (!canManageAdmins && isSystemAdministrator(user.role));
  const { confirmAction, confirmationDialog, confirmationOpen } = useConfirmAction();
  const [query, setQuery] = useState<Query>({ q: "", role: "", status: "all", sort: "asc", page: 1, size: USER_PAGE_SIZES[0] });
  const [search, setSearch] = useState("");
  const [data, setData] = useState<ListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<{ user: UserRow; left: number; top: number } | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [usage, setUsage] = useState<UsageData | null>(null);
  const request = useRef(0), loadedAt = useRef(0), selectAll = useRef<HTMLInputElement>(null);

  const load = useCallback(async (next: Query) => {
    const id = ++request.current;
    setLoading(true);
    try {
      const params = new URLSearchParams({ q: next.q, role: next.role, status: next.status, sort: next.sort, page: String(next.page), size: String(next.size) });
      const response = await fetch("/api/users?" + params, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Benutzerliste konnte nicht geladen werden.");
      if (id !== request.current) return;
      setData(result as ListResult);
      setSelected(old => new Set([...old].filter(userId => (result as ListResult).users.some(user => user.id === userId))));
      loadedAt.current = Date.now();
      // Verbrauch ist eine Zusatzangabe: ohne Messung in n8n bleibt die Spalte weg, die Liste funktioniert weiter.
      const ids = (result as ListResult).users.map(user => user.id).join(",");
      void (ids ? fetch("/api/usage/users?ids=" + encodeURIComponent(ids), { cache: "no-store" }).then(async r => r.ok ? await r.json() as UsageData : null, () => null) : Promise.resolve(null))
        .then(value => { if (id === request.current) setUsage(value); });
      setError(old => old === "Benutzerliste konnte nicht geladen werden." ? "" : old);
    } catch (cause) { if (id === request.current) setError(message(cause, "Benutzerliste konnte nicht geladen werden.")); }
    finally { if (id === request.current) setLoading(false); }
  }, []);

  useEffect(() => { void load(query); }, [load, query]);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(old => old.q === search.trim() ? old : { ...old, q: search.trim(), page: 1 }), 300);
    return () => clearTimeout(timer);
  }, [search]);
  /** Auto-Sync bei Rückkehr in den Tab, aber nie bei offenem Dialog oder laufender Aktion. */
  const quiet = !dialog && !confirmationOpen && !busy && !menu;
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible" && quiet && Date.now() - loadedAt.current > SYNC_AFTER_MS) void load(query); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load, query, quiet]);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(""), 4500); return () => clearTimeout(timer); }, [notice]);
  useEffect(() => {
    if (!menu) return;
    const close = (event: Event) => { if (!(event.target instanceof Element && event.target.closest(".um-menu"))) setMenu(null); };
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(null); };
    const reset = () => setMenu(null);
    document.addEventListener("mousedown", close); document.addEventListener("keydown", key);
    window.addEventListener("resize", reset); window.addEventListener("scroll", reset, true);
    document.querySelector<HTMLButtonElement>(".um-menu button:not([disabled])")?.focus();
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", key); window.removeEventListener("resize", reset); window.removeEventListener("scroll", reset, true); };
  }, [menu]);

  const change = (patch: Partial<Query>) => { setSelected(new Set()); setQuery(old => ({ ...old, page: 1, ...patch })); };
  const refresh = () => load(query);
  const rows = data?.users ?? [];
  const selectable = rows.filter(user => !locked(user));
  const chosen = rows.filter(user => selected.has(user.id) && !locked(user));
  const allChosen = selectable.length > 0 && selectable.every(user => selected.has(user.id));
  useEffect(() => { if (selectAll.current) selectAll.current.indeterminate = !allChosen && selectable.some(user => selected.has(user.id)); });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.size)) : 1;
  const page = data?.page ?? 1;

  function openMenu(user: UserRow, button: HTMLButtonElement) {
    if (menu?.user.id === user.id) { setMenu(null); return; }
    const box = button.getBoundingClientRect(), width = 232, height = usage ? 240 : 200;
    setMenu({ user, left: Math.max(8, Math.min(window.innerWidth - width - 8, box.right - width)),
      top: box.bottom + height + 8 > window.innerHeight ? Math.max(8, box.top - height - 4) : box.bottom + 4 });
  }

  /** Sperren/Entsperren eines oder mehrerer Konten: jedes Zielkonto prüft Better Auth einzeln; Teilerfolge werden gemeldet. */
  function setBanned(targets: UserRow[], ban: boolean, confirmed = false) {
    const list = targets.filter(user => !locked(user) && !!user.banned !== ban);
    if (!list.length || busy) return;
    if (!confirmed) {
      const single = list.length === 1;
      confirmAction({
        title: ban ? (single ? "Zugang sperren?" : `${list.length} Zugänge sperren?`) : (single ? "Zugang entsperren?" : `${list.length} Zugänge entsperren?`),
        description: <>
          <p className="xf-confirm-subject">{single ? list[0].email : list.slice(0, 5).map(user => user.email).join(", ") + (list.length > 5 ? ` und ${list.length - 5} weitere` : "")}</p>
          <p>{ban ? (single ? "Der Benutzer kann sich nicht mehr anmelden; bestehende Sitzungen werden widerrufen." : "Die Benutzer können sich nicht mehr anmelden; bestehende Sitzungen werden widerrufen.")
            : (single ? "Der Benutzer kann sich wieder anmelden." : "Die Benutzer können sich wieder anmelden.")}</p>
        </>,
        confirmLabel: ban ? "Sperren" : "Entsperren", danger: ban,
        onConfirm: () => void setBanned(list, ban, true),
      });
      return;
    }
    void (async () => {
      setBusy(true); setError(""); setNotice("");
      const failed: string[] = [];
      for (const user of list) {
        try {
          const response = ban
            ? await authClient.admin.banUser({ userId: user.id, banReason: "Durch Administrator gesperrt" })
            : await authClient.admin.unbanUser({ userId: user.id });
          if (response.error) throw new Error(response.error.message ?? "Aktion fehlgeschlagen.");
        } catch (cause) { failed.push(user.email + " (" + message(cause, "Aktion fehlgeschlagen.") + ")"); }
      }
      const done = list.length - failed.length, verb = ban ? "gesperrt" : "entsperrt";
      if (failed.length) setError(`${done} von ${list.length} ${verb}. Nicht ${verb}: ${failed.join(", ")}`);
      else setNotice(list.length === 1 ? (ban ? "Benutzer gesperrt; Sitzungen widerrufen." : "Benutzer entsperrt.") : `${done} Benutzer ${verb}.`);
      setSelected(new Set());
      setBusy(false);
      await refresh();
    })();
  }

  return <>
    {confirmationDialog}
    <nav className="um-crumb" aria-label="Brotkrumen"><span>Einstellungen</span><UmIcon name="right" /><strong aria-current="page">Benutzerverwaltung</strong></nav>
    <PageHero eyebrow="ADMINISTRATION" title="Benutzerverwaltung" description="Konten, Rollen und Zugriffsrechte zentral verwalten." motif="users"
      action={<button type="button" className="um-hero-cta" onClick={() => { setError(""); setDialog({ kind: "create" }); }}><UmIcon name="plus" />Benutzer hinzufügen</button>} />
    {error && <p className="error um-error" role="alert">{error}</p>}
    <section className="um-surface" aria-busy={loading}>
      <div className="um-tabs" role="tablist" aria-label="Status">
        {TABS.map(tab => <button key={tab.status} type="button" role="tab" aria-selected={query.status === tab.status}
          className={query.status === tab.status ? "um-tab active" : "um-tab"} onClick={() => change({ status: tab.status })}>
          {tab.label}<span className="um-count">{data ? data.counts[tab.count] : "–"}</span>
        </button>)}
      </div>
      <div className="um-toolbar">
        <label className="um-search"><UmIcon name="search" />
          <input type="search" aria-label="Name oder E-Mail suchen" placeholder="Name oder E-Mail suchen …" value={search} maxLength={100} onChange={event => setSearch(event.target.value)} /></label>
        <select aria-label="Rolle filtern" value={query.role} onChange={event => change({ role: event.target.value as UserRoleFilter })}>
          <option value="">Alle Rollen</option>{ROLE_OPTIONS.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}
        </select>
        <select className="um-mobile-sort" aria-label="Sortierung" value={query.sort} onChange={event => change({ sort: event.target.value as Query["sort"] })}>
          <option value="asc">Name A–Z</option><option value="desc">Name Z–A</option>
        </select>
        <span className="um-result">{data && <>{data.total}<span className="um-result-label"> Benutzer</span></>}</span>
      </div>
      {chosen.length > 0 && <div className="um-bulk">
        <span>{chosen.length} ausgewählt</span>
        <button type="button" className="um-button um-danger-text" disabled={busy || !chosen.some(user => !user.banned)} onClick={() => setBanned(chosen, true)}><UmIcon name="lock" />Sperren</button>
        <button type="button" className="um-button" disabled={busy || !chosen.some(user => user.banned)} onClick={() => setBanned(chosen, false)}><UmIcon name="unlock" />Entsperren</button>
        <button type="button" className="um-link" onClick={() => setSelected(new Set())}>Auswahl aufheben</button>
      </div>}
      <table className={usage ? "um-table with-usage" : "um-table"}>
        <thead><tr>
          <th><input ref={selectAll} type="checkbox" className="um-check" aria-label="Alle Benutzer dieser Seite auswählen" disabled={!selectable.length || busy}
            checked={allChosen} onChange={event => setSelected(event.target.checked ? new Set(selectable.map(user => user.id)) : new Set())} /></th>
          <th aria-sort={query.sort === "asc" ? "ascending" : "descending"}><button type="button" className="um-sort" onClick={() => change({ sort: query.sort === "asc" ? "desc" : "asc" })}>
            Name / E-Mail<UmIcon name={query.sort === "asc" ? "up" : "down"} /></button></th>
          <th>Rolle</th><th>Status</th>{usage && <th className="um-usage">Verbrauch</th>}<th>Aktionen</th>
        </tr></thead>
        <tbody>
          {rows.map(user => <tr key={user.id} className={selected.has(user.id) ? "selected" : undefined}>
            <td><input type="checkbox" className="um-check" aria-label={user.name + " auswählen"} disabled={locked(user) || busy}
              checked={selected.has(user.id)} onChange={event => setSelected(old => { const next = new Set(old); if (event.target.checked) next.add(user.id); else next.delete(user.id); return next; })} /></td>
            <td><div className="um-identity">
              <UserAvatar userId={user.id} name={user.name} image={user.image} size={34} />
              <div className="um-identity-copy">
                <span className="um-name" title={user.name}>{user.name}{user.id === currentUserId && <span className="um-self">Du</span>}</span>
                <span className="um-email" title={user.email}>{user.email}</span>
              </div>
            </div></td>
            <td><RoleBadge role={user.role} /></td>
            <td><span className={user.banned ? "um-status banned" : "um-status"}><i />{user.banned ? "Gesperrt" : "Aktiv"}</span></td>
            {usage && <td className="um-usage"><UsageCell usage={usage.users[user.id]} name={user.name} /></td>}
            <td><button type="button" className="um-icon-button" aria-label={"Aktionen für " + user.name} aria-haspopup="menu" aria-expanded={menu?.user.id === user.id}
              disabled={busy} onClick={event => openMenu(user, event.currentTarget)}><UmIcon name="more" /></button></td>
          </tr>)}
          {data && !rows.length && <tr className="um-empty"><td colSpan={usage ? 6 : 5}>{query.q || query.role || query.status !== "all" ? "Keine Benutzer zu dieser Auswahl gefunden." : "Noch keine Benutzer vorhanden."}</td></tr>}
          {!data && <tr className="um-empty"><td colSpan={usage ? 6 : 5}>{loading ? "Benutzer werden geladen …" : "Benutzerliste nicht verfügbar."}</td></tr>}
        </tbody>
      </table>
      {data && data.total > 0 && <div className="um-footer">
        <span>{(page - 1) * data.size + 1}–{Math.min(page * data.size, data.total)} von {data.total} Benutzern</span>
        <nav className="um-pager" aria-label="Seiten">
          <button type="button" aria-label="Vorherige Seite" disabled={page <= 1} onClick={() => { setSelected(new Set()); setQuery(old => ({ ...old, page: page - 1 })); }}><UmIcon name="left" /></button>
          {pageItems(page, pages).map((item, index) => item === "…" ? <span key={"gap" + index}>…</span>
            : <button key={item} type="button" className={item === page ? "current" : undefined} aria-current={item === page ? "page" : undefined}
              onClick={() => { setSelected(new Set()); setQuery(old => ({ ...old, page: item })); }}>{item}</button>)}
          <button type="button" aria-label="Nächste Seite" disabled={page >= pages} onClick={() => { setSelected(new Set()); setQuery(old => ({ ...old, page: page + 1 })); }}><UmIcon name="right" /></button>
        </nav>
        <label className="um-pagesize">Pro Seite<select value={query.size} onChange={event => change({ size: Number(event.target.value) })}>
          {USER_PAGE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
        </select></label>
      </div>}
    </section>
    {menu && <div className="um-menu" role="menu" aria-label={"Aktionen für " + menu.user.name} style={{ left: menu.left, top: menu.top }}>
      <button type="button" role="menuitem" disabled={locked(menu.user)} onClick={() => { setDialog({ kind: "role", user: menu.user }); setMenu(null); }}><UmIcon name="user" />Rolle ändern</button>
      {!isAdministrator(menu.user.role) && <button type="button" role="menuitem" onClick={() => { setDialog({ kind: "access", user: menu.user }); setMenu(null); }}><UmIcon name="shield" />Berechtigungen</button>}
      <button type="button" role="menuitem" disabled={!canManageAdmins && isSystemAdministrator(menu.user.role)} onClick={() => { setDialog({ kind: "password", user: menu.user }); setMenu(null); }}><UmIcon name="key" />Passwort setzen</button>
      {usage?.users[menu.user.id] && <button type="button" role="menuitem" disabled={!canManageAdmins && locked(menu.user)} onClick={() => { setDialog({ kind: "usage", user: menu.user }); setMenu(null); }}><UmIcon name="gear" />Verbrauchslimit</button>}
      <hr />
      <button type="button" role="menuitem" className={menu.user.banned ? undefined : "um-danger-text"} disabled={locked(menu.user)}
        onClick={() => { const user = menu.user; setMenu(null); setBanned([user], !user.banned); }}>
        <UmIcon name={menu.user.banned ? "unlock" : "lock"} />{menu.user.banned ? "Zugang entsperren" : "Zugang sperren"}</button>
    </div>}
    {dialog?.kind === "create" && <CreateUserDialog roleOptions={roleOptions} onClose={() => setDialog(null)}
      onCreated={() => { setDialog(null); setNotice("Benutzer angelegt. Zugangsdaten bitte sicher und getrennt übergeben."); void refresh(); }} />}
    {dialog?.kind === "role" && <RoleDialog user={dialog.user} roleOptions={roleOptions} onClose={() => setDialog(null)}
      onChanged={() => { setDialog(null); setNotice("Rolle aktualisiert."); void refresh(); }} />}
    {dialog?.kind === "password" && <PasswordDialog user={dialog.user} onClose={() => setDialog(null)}
      onChanged={() => { setDialog(null); setNotice("Passwort geändert und Sitzungen widerrufen. Neues Passwort sicher übermitteln."); }} />}
    {dialog?.kind === "access" && <AgentAccessEditor key={dialog.user.id} user={dialog.user} onClose={() => setDialog(null)}
      onSaved={text => { setDialog(null); setNotice(text); }} />}
    {dialog?.kind === "usage" && usage?.users[dialog.user.id] && <UsageDialog user={dialog.user} usage={usage.users[dialog.user.id]} presets={usage.presets} mode={usage.mode} onClose={() => setDialog(null)}
      onSaved={() => { setDialog(null); setNotice("Verbrauchslimit gespeichert."); void refresh(); }} />}
    {notice && <div className="um-toast" role="status"><UmIcon name="check" />{notice}</div>}
  </>;
}

function UsageCell({ usage, name }: { usage: UserUsage | undefined; name: string }) {
  if (!usage) return <span className="um-muted">–</span>;
  return <div className="usage-mini-list"><span><UsageBadge preset={usage.preset} /></span>
    {usage.h4 && usage.d7 && ([["4 Std.", usage.h4], ["7 Tage", usage.d7]] as const).map(([label, meter]) =>
      <div key={label} className="usage-mini"><small>{label}</small><UsageBar percent={meter.percent} label={`Verbrauch ${label} von ${name}`} /><span>{meter.percent}&nbsp;%</span></div>)}</div>;
}

/** Preset wählen; die Balken zeigen den bisherigen Verbrauch im gewählten Preset. */
function UsageDialog({ user, usage, presets, mode, onClose, onSaved }: { user: UserRow; usage: UserUsage; presets: Presets; mode: UsageMode; onClose: () => void; onSaved: () => void }) {
  const [preset, setPreset] = useState<UsagePreset>(usage.preset);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  // Auch die ausdrückliche Zuweisung des geltenden Standards ist eine Änderung: sie folgt dem Standard danach nicht mehr.
  const unchanged = preset === usage.assigned;
  async function submit() {
    if (unchanged) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/usage/users", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: user.id, preset, expectedPreset: usage.assigned }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Speichern nicht bestätigt.");
      onSaved();
    } catch (cause) { setError(message(cause, "Speichern nicht bestätigt.")); setBusy(false); }
  }
  const after = (kind: "h4" | "d7") => preset === "none" ? null : { percent: usagePercent(usage.credits[kind], presets[preset][kind]), resetsAt: usage[kind]?.resetsAt ?? null };
  const h4 = after("h4"), d7 = after("d7");
  return <UserDialog drawer title="Verbrauchslimit" description={user.name + " · " + user.email} busy={busy} onClose={onClose} onSubmit={() => void submit()}
    footer={<><button type="button" className="um-button" disabled={busy} onClick={onClose}>Abbrechen</button>
      <button type="submit" className="um-button um-primary" disabled={busy || unchanged}>{busy ? "Speichert …" : "Preset speichern"}</button></>}>
    <div className="um-choice-list" role="radiogroup" aria-label="Preset">
      {[...USAGE_PRESETS, "none" as const].map(value => <label key={value} className="um-choice"><input type="radio" name="usage-preset" value={value} checked={preset === value} disabled={busy} onChange={() => setPreset(value)} />
        <span><span className="um-choice-title">{PRESET_LABELS[value]}</span><small>{PRESET_HINTS[value]}</small></span>
        {usage.preset === value && <span className="um-choice-end">{usage.assigned ? "Aktuell" : "Aktuell (Standard)"}</span>}</label>)}
    </div>
    {h4 && d7 ? <><h3 className="um-usage-title">{preset === usage.preset ? "Aktueller Verbrauch" : "Verbrauch nach dem Wechsel"}</h3>
      <UsageMeterView label="4 Stunden" meter={h4} note={usage.h4 && preset !== usage.preset ? `bisher ${usage.h4.percent} %` : h4.resetsAt ? undefined : "Kein laufendes Zeitfenster"} />
      <UsageMeterView label="7 Tage" meter={d7} note={usage.d7 && preset !== usage.preset ? `bisher ${usage.d7.percent} %` : d7.resetsAt ? undefined : "Kein laufendes Zeitfenster"} /></>
      : <p className="um-muted">Der Verbrauch wird weiter gemessen und zählt zum Verbrauch der Installation.</p>}
    <div className="um-note"><UmIcon name="info" /><span>{mode === "enforce" ? "Bei 100 % pausieren neue Anfragen bis zum Reset. Ein größeres Preset gilt sofort." : "Zurzeit wird nur gemessen. Gesperrt wird niemand."}</span></div>
    {error && <p className="error" role="alert">{error}</p>}
  </UserDialog>;
}

function PasswordField({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  const [visible, setVisible] = useState(false);
  return <div className="um-password">
    <input type={visible ? "text" : "password"} required minLength={12} maxLength={128} autoComplete="new-password" placeholder={placeholder}
      value={value} onChange={event => onChange(event.target.value)} />
    <button type="button" className="um-icon-button" aria-label={visible ? "Passwort verbergen" : "Passwort anzeigen"} aria-pressed={visible} onClick={() => setVisible(old => !old)}><UmIcon name="eye" /></button>
  </div>;
}

function CreateUserDialog({ roleOptions, onClose, onCreated }: { roleOptions: PortalRole[]; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState(""), [email, setEmail] = useState(""), [password, setPassword] = useState("");
  const [role, setRole] = useState<PortalRole>("user");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit() {
    setBusy(true); setError("");
    try {
      const { error: createError } = await authClient.admin.createUser({ name: name.trim(), email: email.trim(), password, role });
      if (createError) throw new Error(createError.message ?? "Benutzer konnte nicht erstellt werden.");
      onCreated();
    } catch (cause) { setError(message(cause, "Benutzer konnte nicht erstellt werden.")); setBusy(false); }
  }
  return <UserDialog title="Benutzer hinzufügen" description="Neues Portalkonto anlegen." busy={busy} onClose={onClose} onSubmit={() => void submit()}
    footer={<><button type="button" className="um-button" disabled={busy} onClick={onClose}>Abbrechen</button>
      <button type="submit" className="um-button um-primary" disabled={busy}>{busy ? "Legt an …" : "Benutzer anlegen"}</button></>}>
    <label className="um-field">Name<input required maxLength={100} placeholder="Vor- und Nachname" value={name} onChange={event => setName(event.target.value)} /></label>
    <label className="um-field">E-Mail<input type="email" required maxLength={254} placeholder="name@example.org" value={email} onChange={event => setEmail(event.target.value)} /></label>
    <label className="um-field">Rolle<select value={role} onChange={event => setRole(event.target.value as PortalRole)}>
      {roleOptions.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}
    </select><span className="um-help">{ROLE_HELP[role]}</span></label>
    <label className="um-field">Startpasswort<PasswordField value={password} onChange={setPassword} placeholder="Mindestens 12 Zeichen" /></label>
    <div className="um-note"><UmIcon name="info" /><span>Es wird keine E-Mail verschickt. Die Zugangsdaten anschließend sicher und getrennt übermitteln.</span></div>
    {error && <p className="error" role="alert">{error}</p>}
  </UserDialog>;
}

function RoleDialog({ user, roleOptions, onClose, onChanged }: { user: UserRow; roleOptions: PortalRole[]; onClose: () => void; onChanged: () => void }) {
  const current = roleValue(user.role);
  const [role, setRole] = useState<PortalRole>(current);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit() {
    if (role === current) return;
    setBusy(true); setError("");
    try {
      const { error: changeError } = await authClient.admin.setRole({ userId: user.id, role });
      if (changeError) throw new Error(changeError.message ?? "Rollenänderung fehlgeschlagen.");
      onChanged();
    } catch (cause) { setError(message(cause, "Rollenänderung fehlgeschlagen.")); setBusy(false); }
  }
  return <UserDialog title="Rolle ändern" description={user.name + " · " + user.email} busy={busy} onClose={onClose} onSubmit={() => void submit()}
    footer={<><button type="button" className="um-button" disabled={busy} onClick={onClose}>Abbrechen</button>
      <button type="submit" className="um-button um-primary" disabled={busy || role === current}>{busy ? "Ändert …" : "Rolle ändern"}</button></>}>
    <label className="um-field">Rolle<select value={role} onChange={event => setRole(event.target.value as PortalRole)}>
      {roleOptions.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}
    </select><span className="um-help">{ROLE_HELP[role]}</span></label>
    <div className="um-note"><UmIcon name="info" /><span>Die Berechtigungen des Benutzers ändern sich sofort entsprechend.</span></div>
    {error && <p className="error" role="alert">{error}</p>}
  </UserDialog>;
}

function PasswordDialog({ user, onClose, onChanged }: { user: UserRow; onClose: () => void; onChanged: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit() {
    if (password.length < 12) return;
    setBusy(true); setError("");
    try {
      const { error: resetError } = await authClient.admin.setUserPassword({ userId: user.id, newPassword: password });
      if (resetError) throw new Error(resetError.message ?? "Passwortänderung fehlgeschlagen.");
      const { error: revokeError } = await authClient.admin.revokeUserSessions({ userId: user.id });
      if (revokeError) throw new Error("Passwort gesetzt, aber Sitzungswiderruf fehlgeschlagen. Bitte sofort prüfen.");
      onChanged();
    } catch (cause) { setError(message(cause, "Passwortänderung fehlgeschlagen.")); setBusy(false); }
  }
  return <UserDialog title="Passwort setzen" description={user.name + " · " + user.email} busy={busy} onClose={onClose} onSubmit={() => void submit()}
    footer={<><button type="button" className="um-button" disabled={busy} onClick={onClose}>Abbrechen</button>
      <button type="submit" className="um-button um-primary" disabled={busy}>{busy ? "Speichert …" : "Passwort setzen"}</button></>}>
    <label className="um-field">Neues Passwort<PasswordField value={password} onChange={setPassword} placeholder="Mindestens 12 Zeichen" /></label>
    <div className="um-note"><UmIcon name="info" /><span>Bestehende Sitzungen werden widerrufen. Das neue Passwort sicher und getrennt übermitteln.</span></div>
    {error && <p className="error" role="alert">{error}</p>}
  </UserDialog>;
}
