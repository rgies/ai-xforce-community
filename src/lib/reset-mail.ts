import nodemailer from "nodemailer";

/** SMTP-Zugang für Portal-Mails (Passwort vergessen, Testmail). Passwort verlässt den Server nie. */
export type PortalMailConfig = { host: string; port: number; user: string; pass: string; from: string; fromName: string };

const HOST = /^[a-zA-Z0-9.-]{1,253}$/;
const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const NAME = /^[^\r\n"<>\\]{1,80}$/;

/** Prüft einen Zugang aus Formular oder Speicher; null bei unvollständigen oder ungültigen Angaben. */
export function validMailConfig(v: Partial<PortalMailConfig>): PortalMailConfig | null {
  const host = typeof v.host === "string" ? v.host.trim() : "";
  const user = typeof v.user === "string" ? v.user.trim() : "";
  const from = typeof v.from === "string" ? v.from.trim() : "";
  const fromName = typeof v.fromName === "string" && v.fromName.trim() ? v.fromName.trim() : "AI-XForce";
  const pass = typeof v.pass === "string" ? v.pass : "";
  const port = Number(v.port);
  if (!HOST.test(host) || !user || user.length > 254 || /[\r\n]/.test(user) || !pass || pass.length > 1024 ||
      from.length > 254 || !ADDRESS.test(from) || !NAME.test(fromName) ||
      !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, port, user, pass, from, fromName };
}

/** Ein leeres Passwort übernimmt das gespeicherte, solange Server und Benutzer gleich bleiben. */
export function mergePassword(input: Partial<PortalMailConfig>, current: PortalMailConfig | null): Partial<PortalMailConfig> {
  if (typeof input.pass === "string" && input.pass) return input;
  if (current && current.host === String(input.host ?? "").trim() && current.user === String(input.user ?? "").trim()) return { ...input, pass: current.pass };
  return input;
}

/** Rückfall für Installationen ohne Portal-Speicher: SMTP_* aus der Server-Umgebung. */
export function readResetMailConfig(env: NodeJS.ProcessEnv = process.env) {
  return validMailConfig({
    host: env.SMTP_HOST, user: env.SMTP_USER, pass: env.SMTP_PASSWORD, from: env.SMTP_FROM,
    port: Number(env.SMTP_PORT || "587"), fromName: "AI-XForce",
  });
}

export function passwordResetLink(baseURL: string, token: string) {
  const link = new URL("/reset-password", baseURL);
  link.searchParams.set("token", token);
  return link.toString();
}

function transportFor(config: PortalMailConfig) {
  return nodemailer.createTransport({
    host: config.host, port: config.port, secure: config.port === 465,
    requireTLS: config.port !== 465,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
  });
}

async function send(config: PortalMailConfig, to: string, subject: string, text: string, html?: string) {
  const transport = transportFor(config);
  try {
    await transport.sendMail({ from: { name: config.fromName, address: config.from }, to: [{ address: to, name: "" }], subject, text, ...(html ? { html } : {}) });
  } finally {
    transport.close();
  }
}

/** Verbindung, TLS und Anmeldung prüfen, ohne eine Mail zu senden. */
export async function verifyMailConfig(config: PortalMailConfig) {
  const transport = transportFor(config);
  try { await transport.verify(); } finally { transport.close(); }
}

export function sendPasswordResetMail(config: PortalMailConfig, email: string, link: string) {
  return send(config, email, "AI-XForce – Passwort zurücksetzen",
    "Für dein AI-XForce-Konto wurde ein neues Passwort angefordert.\n\n" +
    "Öffne diesen Link innerhalb von 30 Minuten:\n" + link +
    "\n\nWenn du dies nicht angefordert hast, kannst du diese E-Mail ignorieren.");
}

export function sendPortalTestMail(config: PortalMailConfig, email: string) {
  return send(config, email, "AI-XForce – Testmail",
    "Diese Testmail bestätigt, dass das Portal über den eingerichteten SMTP-Zugang E-Mails versenden kann " +
    "(z. B. für „Passwort vergessen“).");
}

/** Klassifiziert SMTP-Fehler für eine verständliche Meldung, ohne Serverantworten durchzureichen. */
export function smtpErrorMessage(error: unknown) {
  const e = (error ?? {}) as { code?: unknown; responseCode?: unknown };
  const code = typeof e.code === "string" ? e.code : "";
  const response = typeof e.responseCode === "number" ? e.responseCode : 0;
  if (code === "EAUTH" || response === 535 || response === 534) return "Anmeldung abgelehnt. Benutzer und Passwort prüfen (manche Anbieter verlangen ein App-Passwort).";
  if (["ETIMEDOUT", "ECONNECTION", "ESOCKET", "ECONNREFUSED", "EDNS", "ENOTFOUND"].includes(code)) return "Server nicht erreichbar. Adresse, Port und ausgehende Verbindungen des Servers prüfen.";
  if (code === "ETLS" || /CERT|SSL|TLS/i.test(code)) return "Sichere Verbindung fehlgeschlagen. Port (587 STARTTLS oder 465 TLS) und Zertifikat prüfen.";
  if (response === 553 || response === 550 || response === 554) return "Der Server hat die Absenderadresse oder den Empfänger abgelehnt.";
  return "SMTP-Prüfung fehlgeschlagen.";
}

/** Benachrichtigung der Nachrichtenzentrale (Inhalt: notification-policy, nur Titel und Links). */
export function sendNotificationMail(config: PortalMailConfig, email: string, mail: { subject: string; text: string; html: string }) {
  return send(config, email, mail.subject, mail.text, mail.html);
}
