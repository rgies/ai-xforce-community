import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const run = code => spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", code], { encoding: "utf8", cwd: new URL("..", import.meta.url).pathname });

test("Benutzerliste: Parameter, Bedingungen und Seiten", () => {
  const policy = new URL("../src/lib/user-directory-policy.ts", import.meta.url).href;
  const result = run([
    `import { parseUserListQuery as p, userListWhere as w, clampPage, pageItems } from ${JSON.stringify(policy)};`,
    'import assert from "node:assert/strict";',
    'const q = s => p(new URLSearchParams(s));',
    'assert.deepEqual(q(""), { q: "", role: "", status: "all", sort: "asc", page: 1, size: 10 });',
    'assert.deepEqual(q("q=%20Anna%20&role=operator&status=banned&sort=desc&page=3&size=25"), { q: "Anna", role: "operator", status: "banned", sort: "desc", page: 3, size: 25 });',
    // Ungültiges fällt auf Standardwerte zurück, nichts gelangt ungeprüft ins SQL.
    'assert.deepEqual(q("role=root&status=x&sort=1;drop&page=-4&size=1000"), { q: "", role: "", status: "all", sort: "asc", page: 1, size: 10 });',
    'assert.equal(q("q=" + "x".repeat(300)).q.length, 100);',
    'const a = w({ q: "50%_a\\\\b", role: "", status: "all" });',
    'assert.deepEqual(a.values, ["%50\\\\%\\\\_a\\\\\\\\b%"]);',
    'assert.match(a.base, /name ILIKE \\$1 OR email ILIKE \\$1/);',
    'assert.equal(a.list, a.base + " AND TRUE");',
    'assert.doesNotMatch(w({ q: "x\' OR 1=1", role: "", status: "all" }).base, /OR 1=1/);',
    'assert.match(w({ q: "", role: "admin", status: "banned" }).list, /\'admin\' = ANY\\(.*\\) AND banned IS TRUE$/);',
    'assert.match(w({ q: "", role: "operator", status: "active" }).list, /NOT \'admin\' = ANY.*banned IS NOT TRUE$/);',
    'assert.match(w({ q: "", role: "user", status: "all" }).base, /NOT \\(.* && ARRAY\\[\'admin\',\'operator\'\\]\\)/);',
    'assert.equal(w({ q: "", role: "", status: "all" }).base, "TRUE");',
    'assert.equal(clampPage(5, 10, 21), 3); assert.equal(clampPage(2, 10, 0), 1); assert.equal(clampPage(0, 10, 50), 1);',
    'assert.deepEqual(pageItems(1, 13), [1, 2, 3, 4, "…", 13]);',
    'assert.deepEqual(pageItems(6, 13), [1, "…", 5, 6, 7, "…", 13]);',
    'assert.deepEqual(pageItems(13, 13), [1, "…", 10, 11, 12, 13]);',
    'assert.deepEqual(pageItems(2, 4), [1, 2, 3, 4]);',
  ].join("\n"));
  assert.equal(result.status, 0, result.stderr);
});

test("Benutzerliste nur für Administratoren und Systembetreuer, Änderungen nur über Better Auth", () => {
  const route = read("src/app/api/users/route.ts");
  assert.match(route, /guardWorkforceRequest\(request, \{ admin: true \}\)/);
  assert.doesNotMatch(route, /export async function (POST|PUT|PATCH|DELETE)/);
  const store = read("src/lib/user-directory.ts");
  assert.doesNotMatch(store, /\b(UPDATE|INSERT|DELETE)\b/);
  const ui = read("src/components/users-manager.tsx");
  assert.match(ui, /fetch\("\/api\/users\?" \+ params/);
  assert.doesNotMatch(ui, /listUsers|limit: 100|window\.(confirm|alert|prompt)/);
  for (const call of ["createUser", "setRole", "banUser", "unbanUser", "setUserPassword", "revokeUserSessions"]) assert.match(ui, new RegExp("authClient\\.admin\\." + call));
});

test("Mehrfachauswahl schützt eigenes Konto und Administratorkonten, meldet Teilerfolge", () => {
  const ui = read("src/components/users-manager.tsx");
  assert.match(ui, /const locked = \(user: UserRow\) => user\.id === currentUserId \|\| \(!canManageAdmins && isSystemAdministrator\(user\.role\)\)/);
  assert.match(ui, /const selectable = rows\.filter\(user => !locked\(user\)\)/);
  assert.match(ui, /targets\.filter\(user => !locked\(user\) && !!user\.banned !== ban\)/);
  assert.match(ui, /confirmAction\(\{/);
  assert.match(ui, /\$\{done\} von \$\{list\.length\} \$\{verb\}\. Nicht \$\{verb\}/);
  // Berechtigungen nur für normale Benutzer, als Drawer.
  assert.match(ui, /!isAdministrator\(menu\.user\.role\) && <button/);
  assert.match(read("src/components/agent-access-editor.tsx"), /<UserDialog drawer/);
});

test("Dialoge der Benutzerverwaltung: nativer Modal-Dialog, Escape geschützt, kein Durchscrollen", () => {
  const dialog = read("src/components/user-dialog.tsx");
  assert.match(dialog, /dialog\.showModal\(\)/);
  assert.match(dialog, /onCancel=\{event => \{ event\.preventDefault\(\); if \(!busy\) onClose\(\); \}\}/);
  assert.match(read("src/components/users-manager.css"), /\.um-dialog-body\{[^}]*overflow-y:auto;overscroll-behavior:contain/);
});
