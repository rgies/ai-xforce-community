import nodemailer from "nodemailer";

export function readResetMailConfig(env: NodeJS.ProcessEnv = process.env) {
  const host = env.SMTP_HOST?.trim();
  const from = env.SMTP_FROM?.trim();
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASSWORD;
  const port = Number(env.SMTP_PORT || "587");
  if (!host || !from || !user || !pass ||
      !/^[a-zA-Z0-9.-]+$/.test(host) ||
      !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(from) ||
      !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { host, from, user, pass, port };
}

export function passwordResetLink(baseURL: string, token: string) {
  const link = new URL("/reset-password", baseURL);
  link.searchParams.set("token", token);
  return link.toString();
}

export async function sendPasswordResetMail(
  config: NonNullable<ReturnType<typeof readResetMailConfig>>,
  email: string, link: string,
) {
  const transport = nodemailer.createTransport({
    host: config.host, port: config.port, secure: config.port === 465,
    requireTLS: config.port !== 465,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
    tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
  });
  try {
    await transport.sendMail({
      from: { name: "AI-XForce", address: config.from },
      to: [{ address: email, name: "" }],
      subject: "AI-XForce – Passwort zurücksetzen",
      text: "Für dein AI-XForce-Konto wurde ein neues Passwort angefordert.\n\n" +
        "Öffne diesen Link innerhalb von 30 Minuten:\n" + link +
        "\n\nWenn du dies nicht angefordert hast, kannst du diese E-Mail ignorieren.",
    });
  } finally {
    transport.close();
  }
}
