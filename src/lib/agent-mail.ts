/** Vertrag mit der n8n-Fassade `email-settings-api`: Betriebsmodus, Absender und Empfänger der
 *  KI-Mitarbeiter-Mails sowie Stand des SMTP-Zugangs. Antworten tragen nie ein Passwort. */
export type AgentMailMode = 1 | 2 | 3 | 4;
export type AgentMailStatus = {
  mode: AgentMailMode; senderEmail: string; approvalRecipient: string;
  smtp: { host: string; port: number | null; user: string; checkedAt: string | null } | null;
};
export type AgentMailSet = { action: "set"; mode?: 1 | 2; approvalRecipient?: string; senderEmail?: string;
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

/** Nur Modus 1/2 und der Freigabeempfänger sind aus der Oberfläche änderbar; das SMTP-Konto kommt über das Systemkonto. */
export function parseAgentMailRequest(v: unknown): { action: "list" } | { action: "test" } | AgentMailSet | null {
  if (!isRecord(v)) return null;
  if (v.action === "list" || v.action === "test") return Object.keys(v).length === 1 ? { action: v.action } : null;
  if (v.action !== "set" || Object.keys(v).some(k => !["action", "mode", "approvalRecipient"].includes(k))) return null;
  const out: AgentMailSet = { action: "set" };
  if (v.mode !== undefined) { if (v.mode !== 1 && v.mode !== 2) return null; out.mode = v.mode; }
  if (v.approvalRecipient !== undefined) {
    const r = typeof v.approvalRecipient === "string" ? v.approvalRecipient.trim() : "";
    if (!validAddress(r)) return null;
    out.approvalRecipient = r;
  }
  return out.mode === undefined && out.approvalRecipient === undefined ? null : out;
}
