import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { PORTAL_SESSION } from "../src/lib/session-policy.ts";

const DAY = 86_400_000, origin = "https://portal.example.com";
const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");

async function signedIn(remainingDays) {
  const db = { user: [], session: [], account: [], verification: [] };
  const auth = betterAuth({
    baseURL: origin, secret: "test-only-0123456789-abcdefghijklmnop", database: memoryAdapter(db),
    emailAndPassword: { enabled: true }, session: PORTAL_SESSION, logger: { disabled: true },
  });
  const response = await auth.api.signUpEmail({ body: { name: "A", email: "a@example.com", password: "test-password-123" }, asResponse: true });
  const cookie = response.headers.get("set-cookie").split(";")[0];
  db.session[0].expiresAt = new Date(Date.now() + remainingDays * DAY);
  const remaining = () => Math.round((new Date(db.session[0].expiresAt) - Date.now()) / DAY);
  const renew = (from = origin) => auth.handler(new Request(origin + "/api/auth/get-session", { method: "POST", headers: { cookie, origin: from } }));
  return { auth, db, cookie, remaining, renew };
}

test("server checks never extend the database alone; the browser renews database and cookie together", async () => {
  const s = await signedIn(5);
  assert.ok(await s.auth.api.getSession({ headers: new Headers({ cookie: s.cookie }) }));
  assert.equal(s.remaining(), 5, "reine Prüfung darf nicht verlängern");
  const response = await s.renew();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie") ?? "", /session_token=[^;]+; Max-Age=604800;.*HttpOnly/);
  assert.equal(s.remaining(), 7);
});

test("no renewal within a day, after expiry, after revocation or from a foreign origin", async () => {
  const fresh = await signedIn(6.5);
  assert.equal((await fresh.renew()).headers.get("set-cookie"), null);
  const expired = await signedIn(-1);
  assert.equal(await (await expired.renew()).json(), null);
  const revoked = await signedIn(5);
  revoked.db.session.length = 0;
  assert.equal(await (await revoked.renew()).json(), null);
  assert.equal(revoked.db.session.length, 0);
  const foreign = await signedIn(5);
  assert.equal((await foreign.renew("https://evil.example")).status, 403);
  assert.equal(foreign.remaining(), 5);
});

test("portal uses the session policy and renews from every dashboard page", () => {
  assert.match(read("src/lib/auth.ts"), /session: PORTAL_SESSION/);
  assert.match(read("src/app/dashboard/layout.tsx"), /<SessionKeepAlive \/>/);
  assert.match(read("src/components/session-keep-alive.tsx"), /fetch\("\/api\/auth\/get-session", \{ method: "POST"/);
});
