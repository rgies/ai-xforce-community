import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("Account settings are left of the name and no longer in primary navigation", () => {
  const layout = read("src/app/dashboard/layout.tsx");
  const account = layout.match(/<div className="account">([\s\S]*?)<\/div>/)?.[1];
  assert.ok(account);
  assert.match(account, /<SettingsMenu isAdmin=\{isAdmin\} isSystemAdmin=\{isSystemAdmin\} \/><Link href="\/dashboard\/profile"[^>]*><UserAvatar size=\{32\}\/><span className="account-name">\{session.user.name\}<\/span><\/Link><SignOutButton \/>/);
  const nav = layout.match(/<nav[\s\S]*?<\/nav>/)?.[0];
  assert.ok(nav);
  assert.match(nav, /\/dashboard\/chat/);
  assert.doesNotMatch(nav, /\/dashboard\/(users|workforce|password|profile)/);
});

test("Profile is accessible to signed-in users; administration remains guarded", () => {
  const menu = read("src/components/settings-menu.tsx");
  assert.match(menu, /href="\/dashboard\/profile"/);
  assert.match(menu, /\{isAdmin && <Link href="\/dashboard\/users"/);
  for (const page of ["prompts", "workforce"]) {
    assert.match(menu, new RegExp(`\\{isSystemAdmin && <Link href="/dashboard/${page}"`));
  }
  // Die frühere Seite „n8n Prozesse“ ist ein Reiter im System Setup; die alte Route bleibt geschützt und leitet um.
  for (const page of ["prompts", "processes", "workforce"]) {
    assert.match(read(`src/app/dashboard/${page}/page.tsx`), /includes\("admin"\)\)\s*notFound\(\)/);
  }
  assert.match(read("src/app/dashboard/users/page.tsx"), /if \(!session\) redirect\("\/login"\);\s+if \(!isAdministrator\(session.user.role\)\) notFound\(\)/);
  const profile = read("src/app/dashboard/profile/page.tsx");
  assert.match(profile, /if \(!session\) redirect\("\/login"\)/);
  assert.match(profile, /<ChangePasswordForm/);
  const form = read("src/components/profile-form.tsx");
  assert.match(form, /fetch\("\/api\/profile"/);
  const save = read("src/app/api/profile/route.ts");
  assert.match(save, /guardWorkforceRequest\(request,\{write:true\}\)/);
  assert.match(save, /savePersonalProfile\(session.user.id,profile\)/);
  assert.doesNotMatch(save, /body\.userId/);
  assert.match(form, /value=\{email\} readOnly/);
  assert.match(form, /router\.refresh\(\)/);
});

test("Settings disclosure is keyboard accessible and dismissible", () => {
  const menu = read("src/components/settings-menu.tsx");
  assert.match(menu, /aria-expanded=\{open\}/);
  assert.match(menu, /aria-controls="settings-links"/);
  assert.match(menu, /hidden=\{!open\}/);
  assert.match(menu, /event.key === "Escape"/);
  assert.match(menu, /pointerdown/);
});

test("Teams menu uses the access-controlled workspace route", () => {
  const layout = read("src/app/dashboard/layout.tsx");
  assert.ok(layout.includes('{showTeams && <Link href="/dashboard/teams">Teams</Link>}'));
  assert.ok(!layout.includes('<Link href="/dashboard/agents">Agenten &amp; Experten</Link>'));
});

test("Limits are admin-only, persisted in the portal schema and enforced on every portal create path", () => {
  const menu = read("src/components/settings-menu.tsx");
  assert.match(menu, /\{isSystemAdmin && <Link href="\/dashboard\/limits".*?>Limits<\/Link>\}/);
  assert.match(read("src/app/dashboard/limits/page.tsx"), /if \(!session\) redirect\("\/login"\);\s+if \(!isSystemAdministrator\(session.user.role\)\) notFound\(\)/);
  const api = read("src/app/api/limits/route.ts");
  assert.match(api, /guardWorkforceRequest\(request, \{ system: true \}\)/);
  assert.match(api, /guardWorkforceRequest\(request, \{ system: true, write: true \}\)/);
  assert.match(read("src/lib/portal-limits.ts"), /ai_portal\.portal_limits/);
  assert.match(read("src/app/api/workforce/teams/route.ts"), /checkPortalLimit\("teams"/);
  assert.equal(read("src/app/api/workforce/personnel/route.ts").match(/checkPortalLimit\("agents"/g)?.length, 2);
  assert.match(read("src/lib/persona-management-route.ts"), /input\.action==="create"\)\{const limit=await checkPortalLimit\(kind/);
  assert.match(read("src/lib/auth.ts"), /ctx\.path === "\/admin\/create-user"[\s\S]*?checkPortalLimit\("users"/);
});

test("Compact topbar below 700px: logo replaces Übersicht, Aktivität moves into the … menu, account shows icons only", () => {
  const layout = read("src/app/dashboard/layout.tsx");
  const css = read("src/app/globals.css");
  const more = read("src/components/nav-more-menu.tsx");
  const signout = read("src/components/signout-button.tsx");
  assert.match(layout, /<Link href="\/dashboard" className="brand"/);
  for (const [href, label] of [["", "Übersicht"], ["/activity", "Aktivität"]])
    assert.ok(layout.includes(`<Link href="/dashboard${href}" className="nav-secondary">${label}</Link>`), label);
  assert.doesNotMatch(layout, /href="\/dashboard\/(chat|tasks|teams|knowledge)" className="nav-secondary"/);
  assert.ok(layout.includes('label: "Aktivität"'));
  assert.doesNotMatch(layout, /label: "(Teams|Wissen)"/);
  assert.match(layout, /<NavMoreMenu items=\{moreItems\} \/>/);
  assert.match(more, /useMenuDisclosure\(\)/);
  assert.match(more, /aria-expanded=\{open\}/);
  assert.match(more, /if \(!items\.length\) return null/);
  assert.match(signout, /aria-label="Abmelden"/);
  assert.match(signout, /className="signout-icon"/);
  const compact = css.match(/@media\(max-width:700px\)\{\n\.topbar\{[\s\S]*?\n\}\n/)?.[0];
  assert.ok(compact, "Kompakte Kopfzeile fehlt");
  assert.match(compact, /\.topbar nav \.nav-secondary,\.account-name,\.signout-label\{display:none\}/);
  assert.match(compact, /\.nav-more,\.signout-icon\{display:block\}/);
  assert.match(css, /\.nav-more,\.signout-icon\{display:none\}/);
});
