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
  assert.match(read("src/components/auth-brand.tsx"), /@\/app\/icon.png/);
  for (const route of ["login", "forgot-password", "reset-password"]) {
    assert.match(read("src/app/" + route + "/page.tsx"), /<AuthBrand \/>/);
  }
  assert.match(read("src/components/login-form.tsx"), /href="\/forgot-password"/);
  assert.match(read("src/app/forgot-password/page.tsx"), /readResetMailConfig\(\)/);
});
