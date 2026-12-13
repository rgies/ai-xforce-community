/** Vertrag mit der n8n-Fassade `email-settings-api`: Betriebsmodus, Absender und Empfänger der
 *  KI-Mitarbeiter-Mails sowie Stand des SMTP-Zugangs. Antworten tragen nie ein Passwort. */
export type AgentMailMode = 1 | 2 | 3 | 4;
export type AgentMailStatus = {
  mode: AgentMailMode; senderEmail: string; approvalRecipient: string;
  smtp: { host: string; port: number | null; user: string; checkedAt: string | null } | null;
};
export type AgentMailSet = { action: "set"; mode?: 1 | 2 | 4; approvalRecipient?: string; senderEmail?: string;
  smtp?: { host: string; port: number; user: string; password: string } };

const MAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max = 254) => typeof v === "string" && v.length <= max ? v : null;

export const validAddress = (v: string) => v.length <= 254 && MAIL.test(v);

export function parseAgentMailStatus(v: unknown): AgentMailStatus | null {
  if (!isRecord(v) || v.version !== 1 || ![1, 2, 3, 4].includes(v.mode as number)) return null;
  const senderEmail = str(v.senderEmail), approvalRecipient = str(v.approvalRecipient);
  if (senderEmail === null || approvalRecipient === null) return null;
  let smtp: AgentMailStatus["smtp"] = null;
  if (v.smtp !== null && v.smtp !== undefined) {
    const s = v.smtp;
    if (!isRecord(s) || str(s.host, 253) === null || str(s.user) === null ||
        !(s.port === null || (Number.isInteger(s.port) && (s.port as number) > 0 && (s.port as number) < 65536)) ||
        !(s.checkedAt === null || s.checkedAt === undefined || str(s.checkedAt, 40) !== null)) return null;
    smtp = { host: s.host as string, port: s.port as number | null, user: s.user as string, checkedAt: (s.checkedAt as string | null) ?? null };
  }
  return { mode: v.mode as AgentMailMode, senderEmail, approvalRecipient, smtp };
}

/** Nur Modus 1/2/4 und der Freigabeempfänger sind aus der Oberfläche änderbar; das SMTP-Konto kommt über das Systemkonto. */
export function parseAgentMailRequest(v: unknown): { action: "list" } | { action: "test" } | AgentMailSet | null {
  if (!isRecord(v)) return null;
  if (v.action === "list" || v.action === "test") return Object.keys(v).length === 1 ? { action: v.action } : null;
  if (v.action !== "set" || Object.keys(v).some(k => !["action", "mode", "approvalRecipient"].includes(k))) return null;
  const out: AgentMailSet = { action: "set" };
  if (v.mode !== undefined) { if (v.mode !== 1 && v.mode !== 2 && v.mode !== 4) return null; out.mode = v.mode; }
  if (v.approvalRecipient !== undefined) {
    const r = typeof v.approvalRecipient === "string" ? v.approvalRecipient.trim() : "";
    if (!validAddress(r)) return null;
    out.approvalRecipient = r;
  }
  return out.mode === undefined && out.approvalRecipient === undefined ? null : out;
}

/** Modus 4: Postfach je KI-Mitarbeiter (Fassade `email-accounts-api`). Antworten tragen nie ein Passwort. */
export type MailServer = { host: string; port: number | null; user: string; status: string };
export type MailAccount = { memberId: number; address: string; smtp: MailServer; imap: MailServer | null; checkedAt: string | null };
export type MailboxRow = { memberId: number; name: string; email: string; account: MailAccount | null };
export type AccountServerInput = { host: string; port: number; user: string; password?: string };
export type AccountRequest = { action: "set"; memberId: number; smtp: AccountServerInput; imap: AccountServerInput | null } | { action: "remove"; memberId: number };

const HOST = /^[A-Za-z0-9.-]{1,253}$/;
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
    const smtp = server(a.smtp), imap = a.imap === null || a.imap === undefined ? null : server(a.imap);
    if (!smtp || (a.imap && !imap)) return null;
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
  const smtp = serverInput(v.smtp), imap = v.imap === null || v.imap === undefined ? null : serverInput(v.imap);
  if (!smtp || (v.imap && !imap)) return null;
  return { action: "set", memberId: v.memberId as number, smtp, imap };
}
/** Personalakten-Zeilen (Fassade `personnel`) auf KI-Mitarbeiter mit Name und Adresse reduzieren. */
export function mailboxRows(personnelRows: unknown[], accounts: MailAccount[]): MailboxRow[] {
  const rows: MailboxRow[] = [];
  for (const row of personnelRows) {
    try {
      const r: unknown = !isRecord(row) ? null : typeof row.profile === "string" ? JSON.parse(row.profile) : row;
      if (!isRecord(r) || !Number.isSafeInteger(r.memberId) || !isRecord(r.profile) || r.profile.employeeType !== "AI") continue;
      const name = String(r.profile.name ?? "").trim(); if (!name) continue;
      rows.push({ memberId: r.memberId as number, name, email: String(r.profile.email ?? ""), account: accounts.find(a => a.memberId === r.memberId) ?? null });
    } catch { /* ungültige Zeile auslassen */ }
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, "de"));
}
