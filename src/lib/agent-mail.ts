/** Vertrag mit der n8n-Fassade `email-settings-api`: Betriebsmodus und Absender der
 *  KI-Mitarbeiter-Mails sowie Stand des SMTP-Zugangs. Antworten tragen nie ein Passwort. */
export type AgentMailMode = 1 | 2 | 3 | 4;
export type AgentMailStatus = {
  mode: AgentMailMode; senderEmail: string;
  smtp: { host: string; port: number | null; user: string; checkedAt: string | null } | null;
  /** Modus 3: letzte „Senden als“-Prüfung je Adresse (nur Status und SMTP-Code). */
  senderChecks: SenderCheck[];
};
export type SenderCheck = { memberId: number; address: string; status: "accepted" | "rejected"; detail: string; checkedAt: string | null };
export type SenderRow = { memberId: number; name: string; email: string; check: SenderCheck | null };
export type AgentMailSet = { action: "set"; mode?: AgentMailMode; senderEmail?: string;
  smtp?: { host: string; port: number; user: string; password: string } };

const MAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max = 254) => typeof v === "string" && v.length <= max ? v : null;

export const validAddress = (v: string) => v.length <= 254 && MAIL.test(v);
/** Anmeldeadresse für den geprüften Personenkontext an n8n: Ziel von „schick mir das per E-Mail“. */
export const contextEmail = (v: unknown): { email?: string } => typeof v === "string" && validAddress(v.trim()) ? { email: v.trim() } : {};

export function parseAgentMailStatus(v: unknown): AgentMailStatus | null {
  if (!isRecord(v) || v.version !== 1 || ![1, 2, 3, 4].includes(v.mode as number)) return null;
  const senderEmail = str(v.senderEmail);
  if (senderEmail === null) return null;
  let smtp: AgentMailStatus["smtp"] = null;
  if (v.smtp !== null && v.smtp !== undefined) {
    const s = v.smtp;
    if (!isRecord(s) || str(s.host, 253) === null || str(s.user) === null ||
        !(s.port === null || (Number.isInteger(s.port) && (s.port as number) > 0 && (s.port as number) < 65536)) ||
        !(s.checkedAt === null || s.checkedAt === undefined || str(s.checkedAt, 40) !== null)) return null;
    smtp = { host: s.host as string, port: s.port as number | null, user: s.user as string, checkedAt: (s.checkedAt as string | null) ?? null };
  }
  const senderChecks: SenderCheck[] = [];
  if (v.senderChecks !== undefined) {
    if (!Array.isArray(v.senderChecks) || v.senderChecks.length > 500) return null;
    for (const c of v.senderChecks) {
      if (!isRecord(c) || !Number.isSafeInteger(c.memberId) || str(c.address) === null || !["accepted", "rejected"].includes(c.status as string) ||
          str(c.detail, 40) === null || !(c.checkedAt === null || str(c.checkedAt, 40) !== null)) return null;
      senderChecks.push({ memberId: c.memberId as number, address: c.address as string, status: c.status as SenderCheck["status"], detail: c.detail as string, checkedAt: c.checkedAt as string | null });
    }
  }
  return { mode: v.mode as AgentMailMode, senderEmail, smtp, senderChecks };
}

export type AgentMailTest = { action: "test"; memberId?: number };

/** Der Modus ist aus der Oberfläche änderbar; das SMTP-Konto kommt über das Systemkonto.
 *  `test` ohne `memberId` prüft das Systemkonto, mit `memberId` „Senden als“ (Modus 3). */
export function parseAgentMailRequest(v: unknown): { action: "list" } | AgentMailTest | AgentMailSet | null {
  if (!isRecord(v)) return null;
  if (v.action === "list") return Object.keys(v).length === 1 ? { action: "list" } : null;
  if (v.action === "test") {
    if (Object.keys(v).length === 1) return { action: "test" };
    return Object.keys(v).length === 2 && Number.isSafeInteger(v.memberId) && (v.memberId as number) > 0 ? { action: "test", memberId: v.memberId as number } : null;
  }
  if (v.action !== "set" || Object.keys(v).some(k => !["action", "mode"].includes(k))) return null;
  const out: AgentMailSet = { action: "set" };
  if (v.mode !== undefined) { if (![1, 2, 3, 4].includes(v.mode as number)) return null; out.mode = v.mode as AgentMailMode; }
  return out.mode === undefined ? null : out;
}

/** Modus 4: Postfach je KI-Mitarbeiter (Fassade `email-accounts-api`). Antworten tragen nie ein Passwort. */
export type MailServer = { host: string; port: number | null; user: string; status: string };
/** Empfang: `authservId` ist die Kennung des Mailservers im Kopf „Authentication-Results“ (Echtheitsprüfung eingehender Mails). */
export type ImapServer = MailServer & { authservId: string };
export type MailAccount = { memberId: number; address: string; smtp: MailServer; imap: ImapServer | null; checkedAt: string | null };
export type MailboxRow = { memberId: number; name: string; email: string; account: MailAccount | null };
export type AccountServerInput = { host: string; port: number; user: string; password?: string };
export type AccountRequest = { action: "set"; memberId: number; smtp: AccountServerInput; imap: (AccountServerInput & { authservId: string }) | null } | { action: "remove"; memberId: number };

const HOST = /^[A-Za-z0-9.-]{1,253}$/;
/** authserv-id: leer (noch nicht eingetragen) oder Servername. */
const authserv = (v: unknown) => { const s = typeof v === "string" ? v.trim().toLowerCase() : ""; return v === undefined || (typeof v === "string" && (!s || HOST.test(s))) ? s : null; };
/** Vorschlag aus einem anderen Postfach beim selben IMAP-Server; der Wert gehört zum Server, nicht zur Person. */
export function suggestAuthservId(rows: MailboxRow[], imapHost: string): string {
  const host = imapHost.trim().toLowerCase();
  return (host && rows.map(r => r.account?.imap).find(i => i?.authservId && i.host.toLowerCase() === host)?.authservId) || "";
}
function server(v: unknown): MailServer | null {
  if (!isRecord(v) || str(v.host, 253) === null || str(v.user) === null || str(v.status, 20) === null ||
      !(v.port === null || (Number.isInteger(v.port) && (v.port as number) > 0 && (v.port as number) < 65536))) return null;
  return { host: v.host as string, port: v.port as number | null, user: v.user as string, status: v.status as string };
}
export function parseMailAccounts(v: unknown): MailAccount[] | null {
  if (!isRecord(v) || v.version !== 1 || !Array.isArray(v.accounts) || v.accounts.length > 500) return null;
  const out: MailAccount[] = [];
  for (const a of v.accounts) {
    if (!isRecord(a) || !Number.isSafeInteger(a.memberId) || str(a.address) === null) return null;
    const smtp = server(a.smtp), login = a.imap === null || a.imap === undefined ? null : server(a.imap);
    if (!smtp || (a.imap && !login)) return null;
    const imap = login && { ...login, authservId: isRecord(a.imap) ? authserv(a.imap.authservId) ?? "" : "" };
    out.push({ memberId: a.memberId as number, address: a.address as string, smtp, imap, checkedAt: typeof a.checkedAt === "string" ? a.checkedAt : null });
  }
  return out;
}
function serverInput(v: unknown): AccountServerInput | null {
  if (!isRecord(v) || Object.keys(v).some(k => !["host", "port", "user", "password"].includes(k))) return null;
  const host = typeof v.host === "string" ? v.host.trim() : "", user = typeof v.user === "string" ? v.user.trim() : "", port = Number(v.port);
  if (!HOST.test(host) || !user || user.length > 254 || /[\r\n]/.test(user) || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  if (v.password !== undefined && v.password !== "" && (typeof v.password !== "string" || v.password.length > 1024)) return null;
  return { host, port, user, ...(typeof v.password === "string" && v.password ? { password: v.password } : {}) };
}
export function parseAccountRequest(v: unknown): AccountRequest | null {
  if (!isRecord(v) || !Number.isSafeInteger(v.memberId) || (v.memberId as number) < 1) return null;
  if (v.action === "remove") return Object.keys(v).length === 2 ? { action: "remove", memberId: v.memberId as number } : null;
  if (v.action !== "set" || Object.keys(v).some(k => !["action", "memberId", "smtp", "imap"].includes(k))) return null;
  const smtp = serverInput(v.smtp);
  if (!smtp) return null;
  let imap: Extract<AccountRequest, { action: "set" }>["imap"] = null;
  if (v.imap !== null && v.imap !== undefined) {
    if (!isRecord(v.imap)) return null;
    const { authservId, ...login } = v.imap, input = serverInput(login), id = authserv(authservId);
    if (!input || id === null) return null;
    imap = { ...input, authservId: id };
  }
  return { action: "set", memberId: v.memberId as number, smtp, imap };
}
/** Personalakten-Zeilen (Fassade `personnel`) auf KI-Mitarbeiter mit Name und Adresse reduzieren. */
export function aiPeople(personnelRows: unknown[]): { memberId: number; name: string; email: string }[] {
  const rows: { memberId: number; name: string; email: string }[] = [];
  for (const row of personnelRows) {
    try {
      const r: unknown = !isRecord(row) ? null : typeof row.profile === "string" ? JSON.parse(row.profile) : row;
      if (!isRecord(r) || !Number.isSafeInteger(r.memberId) || !isRecord(r.profile) || r.profile.employeeType !== "AI") continue;
      const name = String(r.profile.name ?? "").trim(); if (!name) continue;
      rows.push({ memberId: r.memberId as number, name, email: String(r.profile.email ?? "") });
    } catch { /* ungültige Zeile auslassen */ }
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, "de"));
}
export const mailboxRows = (personnelRows: unknown[], accounts: MailAccount[]): MailboxRow[] =>
  aiPeople(personnelRows).map(p => ({ ...p, account: accounts.find(a => a.memberId === p.memberId) ?? null }));
/** Modus 3: eine Prüfung gilt nur für die Adresse, mit der sie gemacht wurde. */
export const senderRows = (personnelRows: unknown[], checks: SenderCheck[]): SenderRow[] =>
  aiPeople(personnelRows).map(p => ({ ...p, check: checks.find(c => c.memberId === p.memberId && c.address === p.email) ?? null }));
export function parseSenderRows(v: unknown): SenderRow[] | null {
  if (!Array.isArray(v)) return null;
  const ok = v.every(r => isRecord(r) && Number.isSafeInteger(r.memberId) && typeof r.name === "string" && typeof r.email === "string" &&
    (r.check === null || (isRecord(r.check) && ["accepted", "rejected"].includes(r.check.status as string))));
  return ok ? v as SenderRow[] : null;
}
