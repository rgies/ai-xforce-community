import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { portalAc, portalRoles } from "@/lib/portal-roles";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { operatorUserAdminViolation } from "@/lib/agent-access-policy";
import { checkPortalLimit } from "@/lib/portal-limits";
import { Pool } from "pg";
import { readPortalConfig, type PortalConfig } from "@/lib/setup-config";
import { passwordResetLink, sendPasswordResetMail } from "@/lib/reset-mail";
import { resolvePortalMailConfig } from "@/lib/portal-mail-config";
import { getPortalBaseUrl } from "@/lib/portal-url";

export function createPortalAuth(config: PortalConfig, allowBootstrapSignup = false) {
  const pool = new Pool({
    connectionString: config.databaseUrl,
    options: "-c search_path=ai_portal",
    max: 5,
    connectionTimeoutMillis: 6000,
  });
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
      // Zugang erst beim Versand auflösen: Portal-Speicher (System Setup → E-Mail) vor SMTP_* der Umgebung,
      // damit ein neu gespeicherter Zugang ohne Neustart gilt. Ohne Zugang wird still nichts gesendet.
      sendResetPassword: async ({ user, token }: { user: { email: string }; token: string }) => {
        const { config: mail } = resolvePortalMailConfig();
        if (!mail) return;
        // Versand nicht abwarten: Antwortzeit darf kein vorhandenes Konto verraten.
        void sendPasswordResetMail(mail, user.email, passwordResetLink(baseURL, token))
          .catch(() => console.error("AI-XForce: Passwort-Reset-Mail konnte nicht zugestellt werden."));
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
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
    hooks: {
      before: createAuthMiddleware(async ctx => {
        if (!ctx.path.startsWith("/admin/")) return;
        const session = await getSessionFromCtx(ctx);
        if (!session) return;
        const body = (ctx.body ?? {}) as { userId?: unknown; role?: unknown; data?: { role?: unknown } };
        const targetId = body.userId ?? (ctx.query as { id?: unknown } | undefined)?.id;
        const target = typeof targetId === "string" && targetId
          ? await ctx.context.internalAdapter.findUserById(targetId) : null;
        const violation = operatorUserAdminViolation({
          actorRole: session.user.role as string | null | undefined, path: ctx.path,
          ...(target ? { targetRole: (target as { role?: string | null }).role ?? "user" } : {}),
          requestedRoles: [body.role, body.data?.role],
        });
        if (violation) throw new APIError("FORBIDDEN", { message: violation });
        if (ctx.path === "/admin/create-user") {
          const count = await pool.query('SELECT COUNT(*)::int AS count FROM ai_portal."user"');
          const limit = await checkPortalLimit("users", count.rows[0].count);
          if (limit) throw new APIError("FORBIDDEN", { message: limit });
        }
      }),
    },
    plugins: [admin({
      defaultRole: "user", adminRoles: ["admin"],
      ac: portalAc, roles: portalRoles,
    })],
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
