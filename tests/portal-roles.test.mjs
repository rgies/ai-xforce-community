import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const run = code => spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code], { encoding: "utf8", cwd: new URL("..", import.meta.url).pathname });

test("Systembetreuer administriert den Betrieb, ist aber kein Systemadministrator", () => {
  const policy = new URL("../src/lib/agent-access-policy.ts", import.meta.url).href;
  const result = run([
    `import { isAdministrator, isSystemAdministrator, roleLabel, operatorUserAdminViolation as v } from ${JSON.stringify(policy)};`,
    'import assert from "node:assert/strict";',
    'assert.equal(isAdministrator("operator"), true);',
    'assert.equal(isSystemAdministrator("operator"), false);',
    'assert.equal(isSystemAdministrator("admin"), true);',
    'assert.equal(isAdministrator("user"), false);',
    'assert.equal(roleLabel("operator"), "Systembetreuer");',
    'assert.equal(roleLabel("admin"), "Administrator");',
    'assert.equal(roleLabel(null), "Benutzer");',
    // Administratoren und normale Benutzer werden vom Hook nicht eingeschränkt.
    'assert.equal(v({ actorRole: "admin", path: "/admin/remove-user", targetRole: "admin", requestedRoles: ["admin"] }), null);',
    'assert.equal(v({ actorRole: "user", path: "/admin/remove-user", targetRole: "admin" }), null);',
    // Systembetreuer: Benutzer und Systembetreuer ja, Administratoren nie.
    'assert.equal(v({ actorRole: "operator", path: "/admin/create-user", requestedRoles: ["operator", undefined] }), null);',
    'assert.equal(v({ actorRole: "operator", path: "/admin/set-role", targetRole: "user", requestedRoles: ["operator"] }), null);',
    'assert.equal(v({ actorRole: "operator", path: "/admin/remove-user", targetRole: "operator" }), null);',
    'assert.ok(v({ actorRole: "operator", path: "/admin/create-user", requestedRoles: ["admin"] }));',
    'assert.ok(v({ actorRole: "operator", path: "/admin/set-role", targetRole: "user", requestedRoles: [["user", "admin"]] }));',
    'assert.ok(v({ actorRole: "operator", path: "/admin/update-user", targetRole: "user", requestedRoles: [undefined, "user,admin"] }));',
    'for (const path of ["/admin/remove-user", "/admin/ban-user", "/admin/set-user-password", "/admin/revoke-user-sessions", "/admin/update-user", "/admin/get-user"])',
    '  assert.ok(v({ actorRole: "operator", path, targetRole: "admin" }), path);',
    'assert.ok(v({ actorRole: "operator", path: "/admin/impersonate-user", targetRole: "user" }));',
    'assert.ok(v({ actorRole: "operator", path: "/admin/revoke-user-session" }));',
  ].join("\n"));
  assert.equal(result.status, 0, result.stderr);
});

test("Better-Auth-Rollen: Systembetreuer ohne Impersonation, Administrator unverändert", () => {
  const roles = new URL("../src/lib/portal-roles.ts", import.meta.url).href;
  const result = run([
    `import { portalRoles } from ${JSON.stringify(roles)};`,
    'import assert from "node:assert/strict";',
    'const ok = (role, permissions) => portalRoles[role].authorize(permissions).success;',
    'for (const p of ["create", "list", "set-role", "ban", "delete", "set-password", "update"]) assert.equal(ok("operator", { user: [p] }), true, p);',
    'assert.equal(ok("operator", { user: ["impersonate"] }), false);',
    'assert.equal(ok("operator", { user: ["impersonate-admins"] }), false);',
    'assert.equal(ok("admin", { user: ["impersonate", "delete"] }), true);',
    'assert.equal(ok("user", { user: ["list"] }), false);',
  ].join("\n"));
  assert.equal(result.status, 0, result.stderr);
});

test("Schutz wird serverseitig erzwungen und Systembereiche bleiben Administratoren vorbehalten", () => {
  const auth = read("src/lib/auth.ts");
  assert.match(auth, /hooks: \{\s*before: createAuthMiddleware/);
  assert.match(auth, /operatorUserAdminViolation\(/);
  assert.match(auth, /throw new APIError\("FORBIDDEN"/);
  assert.match(auth, /adminRoles: \["admin"\]/);
  assert.match(auth, /roles: portalRoles/);
  assert.match(read("src/lib/auth-client.ts"), /adminClient\(\{ ac: portalAc, roles: portalRoles \}\)/);
  for (const route of ["config", "test", "prompts", "processes", "model-settings"]) {
    assert.match(read(`src/app/api/workforce/${route}/route.ts`), /admin: ?true, ?system: ?true/, route);
  }
  assert.match(read("src/lib/workforce-auth.ts"), /options\.system && !isSystemAdministrator/);
  const users = read("src/components/users-manager.tsx");
  assert.match(users, /canManageAdmins \|\| value !== "admin"/);
  assert.match(users, /!canManageAdmins && isSystemAdministrator\(user\.role\)/);
  assert.match(read("src/app/dashboard/users/page.tsx"), /canManageAdmins=\{isSystemAdministrator\(session.user.role\)\}/);
});
