import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readResetMailConfig, passwordResetLink } from "../src/lib/reset-mail.ts";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
test("SMTP is optional and rejects incomplete or invalid settings", () => {
  assert.equal(readResetMailConfig({}), null);
  const env = { SMTP_HOST: "smtp.example.com", SMTP_USER: "portal", SMTP_PASSWORD: "test-only", SMTP_FROM: "portal@example.com" };
  assert.equal(readResetMailConfig(env)?.port, 587);
  assert.equal(readResetMailConfig({ ...env, SMTP_PORT: "465" })?.port, 465);
  assert.equal(readResetMailConfig({ ...env, SMTP_PORT: "99999" }), null);
  assert.equal(readResetMailConfig({ ...env, SMTP_PASSWORD: "" }), null);
  assert.equal(readResetMailConfig({ ...env, SMTP_FROM: "bad\naddress@example.com" }), null);
});
test("Reset link is tied to the configured portal origin and encodes the token", () => {
  const link = new URL(passwordResetLink("https://portal.example.com", "a&redirectTo=https://evil.example"));
  assert.equal(link.origin, "https://portal.example.com");
  assert.equal(link.pathname, "/reset-password");
  assert.equal(link.searchParams.get("token"), "a&redirectTo=https://evil.example");
  assert.equal(link.searchParams.has("redirectTo"), false);
});
test("Native Better Auth reset has expiration, session revocation, rate limits and generic response", () => {
  const auth = read("src/lib/auth.ts");
  assert.match(auth, /resetPasswordTokenExpiresIn: 30 \* 60/);
  assert.match(auth, /revokeSessionsOnPasswordReset: true/);
  assert.match(auth, /"\/request-password-reset": \{ window: 300, max: 3 \}/);
  assert.match(auth, /disableSignUp: !allowBootstrapSignup/);
  assert.match(auth, /void sendPasswordResetMail/);
  const ui = read("src/components/password-reset-forms.tsx");
  assert.match(ui, /Wenn zu dieser Adresse ein Konto existiert/);
  assert.match(ui, /password !== confirm/);
  assert.match(ui, /authClient\.resetPassword/);
  assert.match(read("next.config.ts"), /no-referrer/);
  assert.match(read("src/lib/reset-mail.ts"), /rejectUnauthorized: true/);
});
test("All authentication pages reuse the local brand and recovery handles missing SMTP", () => {
  assert.match(read("src/components/auth-brand.tsx"), /@\/components\/portal-brand\.png/);
  for (const route of ["login", "forgot-password", "reset-password"]) {
    assert.match(read("src/app/" + route + "/page.tsx"), /<AuthBrand \/>/);
  }
  assert.match(read("src/components/login-form.tsx"), /href="\/forgot-password"/);
  assert.match(read("src/app/forgot-password/page.tsx"), /resolvePortalMailConfig\(\)\.config/);
});

test("portal mail account: validation, password reuse and readable SMTP errors", async () => {
  const { validMailConfig, mergePassword, smtpErrorMessage } = await import("../src/lib/reset-mail.ts");
  const ok = { host: "smtp.example.com", port: 587, user: "system@example.com", pass: "x", from: "system@example.com" };
  assert.equal(validMailConfig(ok)?.fromName, "AI-XForce");
  assert.equal(validMailConfig({ ...ok, fromName: 'Evil" <x@y.z>' }), null);
  assert.equal(validMailConfig({ ...ok, host: "smtp.example.com\r\nX" }), null);
  assert.equal(validMailConfig({ ...ok, pass: "" }), null);
  const current = validMailConfig({ ...ok, pass: "stored" });
  assert.equal(mergePassword({ ...ok, pass: "" }, current).pass, "stored");
  assert.equal(mergePassword({ ...ok, pass: "", host: "other.example.com" }, current).pass, "");
  assert.equal(mergePassword({ ...ok, pass: "", user: "other@example.com" }, current).pass, "");
  assert.equal(mergePassword({ ...ok, pass: "new" }, current).pass, "new");
  assert.match(smtpErrorMessage({ code: "EAUTH", responseCode: 535 }), /Anmeldung abgelehnt/);
  assert.match(smtpErrorMessage({ code: "ETIMEDOUT" }), /nicht erreichbar/);
  assert.equal(smtpErrorMessage(new Error("530 secret server text")), "SMTP-Prüfung fehlgeschlagen.");
});

test("portal mail account is stored in the data directory, never returned and resolved at send time", () => {
  const store = read("src/lib/portal-mail-config.ts");
  assert.match(store, /mail-config\.json/);
  assert.match(store, /chmodSync\(path\(\), 0o600\)/);
  assert.match(store, /source: "portal"[\s\S]*readResetMailConfig\(\)/);
  assert.doesNotMatch(store.slice(store.indexOf("export function portalMailStatus")), /pass[,:]/);
  const route = read("src/app/api/portal-mail/route.ts");
  assert.match(route, /guardWorkforceRequest\(request, \{ admin: true, system: true, write: true \}\)/);
  assert.match(route, /await verifyMailConfig\(config\)[\s\S]*savePortalMailConfig/);
  for (const line of route.split("\n").filter((l) => l.includes("reply("))) assert.doesNotMatch(line, /pass/, line);
  const auth = read("src/lib/auth.ts");
  assert.match(auth, /sendResetPassword: async[\s\S]*resolvePortalMailConfig\(\)/);
  assert.match(read("src/components/workforce-settings.tsx"), /<MailSettingsPanel key=\{"mail-" \+ connectionRevision\} connected=\{hasToken\}[ /]/);
});
