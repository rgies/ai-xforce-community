"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { AgentAccessEditor } from "@/components/agent-access-editor";
import { isAdministrator, isSystemAdministrator, roleLabel } from "@/lib/agent-access-policy";
import { UserAvatar } from "@/components/user-avatar";
import { useConfirmAction } from "@/components/confirm-dialog";

type UserRow = { id: string; name: string; email: string; image?:string|null; role?: string | null; banned?: boolean | null };
type PortalRole = "user" | "operator" | "admin";
const ROLE_OPTIONS: PortalRole[] = ["user", "operator", "admin"];
const roleValue = (role: string | null | undefined): PortalRole =>
  isSystemAdministrator(role) ? "admin" : isAdministrator(role) ? "operator" : "user";

export function UsersManager({ currentUserId, canManageAdmins }: { currentUserId: string; canManageAdmins: boolean }) {
  const roleOptions = ROLE_OPTIONS.filter(value => canManageAdmins || value !== "admin");
  /** Systembetreuer dürfen Administratorkonten nicht verändern (serverseitig zusätzlich erzwungen). */
  const locked = (user: UserRow) => user.id === currentUserId || (!canManageAdmins && isSystemAdministrator(user.role));
  const {confirmAction,confirmationDialog}=useConfirmAction();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<PortalRole>("user");
  const [passwordTarget, setPasswordTarget] = useState<UserRow | null>(null);
  const [accessTarget, setAccessTarget] = useState<UserRow | null>(null);
  const [newAdminPassword, setNewAdminPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const { data, error: readError } = await authClient.admin.listUsers({ query: { limit: 100 } });
    if (readError) { setError("Benutzerliste konnte nicht geladen werden."); return; }
    setUsers((data?.users ?? []) as UserRow[]);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(""); setNotice(""); setBusy(true);
    try {
      const { error: createError } = await authClient.admin.createUser({ name, email, password, role });
      if (createError) throw new Error(createError.message ?? "Benutzer konnte nicht erstellt werden.");
      setName(""); setEmail(""); setPassword(""); setRole("user");
      setNotice("Benutzer angelegt. Zugangsdaten bitte sicher und getrennt übergeben.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Fehler"); }
    finally { setBusy(false); }
  }

  async function changeRole(user: UserRow, nextRole: PortalRole, confirmed=false) {
    if (locked(user) || busy || nextRole === roleValue(user.role)) return;
    if (!confirmed) {confirmAction({title:"Benutzerrolle ändern?",description:<><p className="xf-confirm-subject">{user.email}</p><p>Neue Rolle: <strong>{roleLabel(nextRole)}</strong></p><p className="xf-confirm-note">Die Berechtigungen des Benutzers ändern sich entsprechend.</p></>,confirmLabel:"Rolle ändern",onConfirm:()=>void changeRole(user,nextRole,true)});return;}
    setError(""); setNotice(""); setBusy(true);
    try {
      const { error: changeError } = await authClient.admin.setRole({ userId: user.id, role: nextRole });
      if (changeError) throw new Error(changeError.message ?? "Rollenänderung fehlgeschlagen.");
      setAccessTarget(null); await load(); setNotice("Rolle aktualisiert.");
    } catch (e) { setError(e instanceof Error ? e.message : "Fehler"); }
    finally { setBusy(false); }
  }

  async function toggleBan(user: UserRow, confirmed=false) {
    if (locked(user) || busy) return;
    if (!confirmed) {confirmAction({title:user.banned?"Zugang entsperren?":"Zugang sperren?",description:<><p className="xf-confirm-subject">{user.email}</p><p>{user.banned?"Der Benutzer kann sich wieder anmelden.":"Der Benutzer kann sich nicht mehr anmelden; bestehende Sitzungen werden widerrufen."}</p></>,confirmLabel:user.banned?"Entsperren":"Sperren",danger:!user.banned,onConfirm:()=>void toggleBan(user,true)});return;}
    setError(""); setNotice(""); setBusy(true);
    try {
      const response = user.banned
        ? await authClient.admin.unbanUser({ userId: user.id })
        : await authClient.admin.banUser({ userId: user.id, banReason: "Durch Administrator gesperrt" });
      if (response.error) throw new Error(response.error.message ?? "Aktion fehlgeschlagen.");
      await load(); setNotice(user.banned ? "Benutzer entsperrt." : "Benutzer gesperrt; Sitzungen widerrufen.");
    } catch (e) { setError(e instanceof Error ? e.message : "Fehler"); }
    finally { setBusy(false); }
  }

  async function resetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!passwordTarget || newAdminPassword.length < 12) return;
    setError(""); setNotice(""); setBusy(true);
    try {
      const { error: resetError } = await authClient.admin.setUserPassword({
        userId: passwordTarget.id,
        newPassword: newAdminPassword,
      });
      if (resetError) throw new Error(resetError.message ?? "Passwortänderung fehlgeschlagen.");
      const { error: revokeError } = await authClient.admin.revokeUserSessions({ userId: passwordTarget.id });
      if (revokeError) throw new Error("Passwort gesetzt, aber Sitzungswiderruf fehlgeschlagen. Bitte sofort prüfen.");
      setNotice("Passwort geändert und Sitzungen widerrufen. Neues Passwort sicher übermitteln.");
      setPasswordTarget(null);
      setNewAdminPassword("");
    } catch (e) { setError(e instanceof Error ? e.message : "Fehler"); }
    finally { setBusy(false); }
  }

  return <>
    {confirmationDialog}
    <div className="panel stack"><h2>Benutzer hinzufügen</h2>
      <form className="form-grid" onSubmit={createUser}>
        <label>Name<input required maxLength={100} value={name} onChange={e => setName(e.target.value)} /></label>
        <label>E-Mail<input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label>Startpasswort (mind. 12 Zeichen)<input type="password" required minLength={12} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
        <label>Rolle<select value={role} onChange={e => setRole(e.target.value as PortalRole) }>
          {roleOptions.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}
        </select></label>
        <button disabled={busy} type="submit">Benutzer anlegen</button>
      </form>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="success" role="status">{notice}</p>}
    <div className="panel stack"><h2>Bestehende Benutzer</h2>
      <div className="table-wrap"><table><thead><tr><th>Name</th><th>E-Mail</th><th>Rolle</th><th>Status</th><th>Aktionen</th></tr></thead>
        <tbody>{users.map(user => <tr key={user.id}>
          <td><span className="portal-avatar-name"><UserAvatar userId={user.id} name={user.name} image={user.image}/>{user.name}</span></td><td>{user.email}</td>
          <td>{locked(user)
            ? roleLabel(user.role)
            : <select aria-label={"Rolle von " + user.email} value={roleValue(user.role)} disabled={busy}
                onChange={e => void changeRole(user, e.target.value as PortalRole)}>
                {roleOptions.map(value => <option key={value} value={value}>{roleLabel(value)}</option>)}
              </select>}</td><td>{user.banned ? "Gesperrt" : "Aktiv"}</td>
          <td className="actions">
            <button className="secondary" type="button" disabled={busy || locked(user)}
              onClick={() => void toggleBan(user)}>{user.banned ? "Entsperren" : "Sperren"}</button>
            <button className="secondary" type="button" disabled={busy || (!canManageAdmins && isSystemAdministrator(user.role))}
              onClick={() => { setAccessTarget(null); setPasswordTarget(user); setNewAdminPassword(""); }}>Passwort setzen</button>
            {!isAdministrator(user.role) && <button className="secondary" type="button" disabled={busy}
              onClick={() => { setPasswordTarget(null); setAccessTarget(user); }}>Berechtigungen</button>}
          </td>
        </tr>)}</tbody>
      </table></div>
      {accessTarget && <AgentAccessEditor key={accessTarget.id} userId={accessTarget.id} email={accessTarget.email} onClose={() => setAccessTarget(null)} />}
      {passwordTarget && <form className="stack" onSubmit={resetPassword}>
        <h2>Neues Passwort für {passwordTarget.email}</h2>
        <label>Neues Passwort (mind. 12 Zeichen)
          <input type="password" minLength={12} required autoComplete="new-password"
            value={newAdminPassword} onChange={event => setNewAdminPassword(event.target.value)} />
        </label>
        <div className="actions">
          <button type="submit" disabled={busy}>Passwort aktualisieren</button>
          <button type="button" className="secondary" onClick={() => { setPasswordTarget(null); setNewAdminPassword(""); }}>Abbrechen</button>
        </div>
      </form>}
    </div>
  </>;
}
