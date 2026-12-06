import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { Pool } from "pg";
import { readPortalConfig, type PortalConfig } from "@/lib/setup-config";
import { readResetMailConfig, passwordResetLink, sendPasswordResetMail } from "@/lib/reset-mail";
import { getPortalBaseUrl } from "@/lib/portal-url";

export function createPortalAuth(config: PortalConfig, allowBootstrapSignup = false) {
  const pool = new Pool({
    connectionString: config.databaseUrl,
    options: "-c search_path=ai_portal",
    max: 5,
    connectionTimeoutMillis: 6000,
  });
  const mail = readResetMailConfig();
  const baseURL = getPortalBaseUrl();
  const auth = betterAuth({
    appName: "AI-XForce Portal",
    baseURL,
    secret: config.authSecret,
    database: pool,
    emailAndPassword: {
      enabled: true,
      disableSignUp: !allowBootstrapSignup,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 30 * 60,
      revokeSessionsOnPasswordReset: true,
      ...(mail ? {
        sendResetPassword: async ({ user, token }: { user: { email: string }; token: string }) => {
          // Versand nicht abwarten: Antwortzeit darf kein vorhandenes Konto verraten.
          void sendPasswordResetMail(mail, user.email, passwordResetLink(baseURL, token))
            .catch(() => console.error("AI-XForce: Passwort-Reset-Mail konnte nicht zugestellt werden."));
        },
      } : {}),
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    advanced: {
      ipAddress: {
        ipAddressHeaders: [process.env.XFORCE_CLIENT_IP_HEADER || "x-forwarded-for"],
        trustedProxies: (process.env.XFORCE_TRUSTED_PROXIES || "").split(",").map(value => value.trim()).filter(Boolean),
      },
    },
    rateLimit: {
      enabled: true,
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 300, max: 3 },
        "/reset-password": { window: 60, max: 5 },
      },
    },
    plugins: [admin({ defaultRole: "user", adminRoles: ["admin"] })],
  });
  return { auth, pool };
}

type AuthInstance = ReturnType<typeof createPortalAuth>["auth"];
let instance: AuthInstance | null = null;

export function getAuth(): AuthInstance {
  const config = readPortalConfig();
  if (!config || config.stage !== "complete") throw new Error("AI-XForce ist noch nicht eingerichtet.");
  if (!instance) instance = createPortalAuth(config).auth;
  return instance;
}
