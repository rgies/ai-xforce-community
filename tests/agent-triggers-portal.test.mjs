import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const text = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const lib = await import("../src/lib/agent-triggers.ts");

test("trigger requests: create needs memberId and type email, settings live in the mail account", () => {
  const { parseTriggerRequest } = lib;
  assert.deepEqual(parseTriggerRequest({ action: "create", memberId: 7, type: "email" }), { action: "create", memberId: 7, type: "email" });
  assert.equal(parseTriggerRequest({ action: "create", type: "email" }), null);
  assert.equal(parseTriggerRequest({ action: "create", memberId: 7, type: "webhook" }), null);
  assert.equal(parseTriggerRequest({ action: "create", memberId: 7, type: "email", settings: { authservId: "mx.example.com" } }), null);
  assert.equal(parseTriggerRequest({ action: "update", id: 3, name: "x", settings: { authservId: "mx.example.com" } }), null);
  assert.deepEqual(parseTriggerRequest({ action: "update", id: 3, name: " Termine " }), { action: "update", id: 3, name: "Termine" });
  assert.equal(parseTriggerRequest({ action: "update", id: 3 }), null);
  assert.deepEqual(parseTriggerRequest({ action: "pause", id: 3 }), { action: "pause", id: 3 });
  assert.deepEqual(parseTriggerRequest({ action: "log", id: 3 }), { action: "log", id: 3, limit: 20 });
  assert.equal(parseTriggerRequest({ action: "log", id: 3, limit: 101 }), null);
  assert.equal(parseTriggerRequest({ action: "sync" }), null, "sync bleibt n8n-intern");
});

test("trigger views: non-admins only get type, name and status", () => {
  const triggers = lib.parseTriggers({ version: 1, triggers: [{ id: 1, memberId: 7, type: "email", name: "E-Mail-Eingang", routeKey: "eva@example.com", status: "active", statusDetail: "", resumedAt: null, checkedAt: null, settings: { authservId: "mx.example.com" } }] });
  assert.equal(triggers[0].authservId, "mx.example.com");
  assert.deepEqual(lib.summarizeTriggers(triggers), [{ id: 1, type: "email", name: "E-Mail-Eingang", status: "active" }]);
  assert.equal(lib.parseTriggers({ version: 2, triggers: [] }), null);
  assert.equal(lib.ingressResult({ status: "ignored", reason: "not_public" }).label, "Absender der Whitelist · KI-Mitarbeiter ist nicht Public");
  assert.equal(lib.ingressResult({ status: "ignored", reason: "auth_failed" }).tone, "warn");
  assert.equal(lib.senderRule("internal"), "Nur intern");
  assert.match(lib.senderRule("public"), /Whitelist/);
});

test("allowlist requests follow the n8n pattern rules", () => {
  const { parseAllowlistRequest } = lib;
  assert.deepEqual(parseAllowlistRequest({ action: "set", pattern: "*@Firma.de", kind: "external", use: "both", note: "" }), { action: "set", pattern: "*@firma.de", kind: "external", use: "both", note: "" });
  assert.equal(parseAllowlistRequest({ action: "set", pattern: "anna@", kind: "external", use: "both" }), null);
  assert.equal(parseAllowlistRequest({ action: "set", pattern: "a@b.de", kind: "vip", use: "both" }), null);
  assert.deepEqual(parseAllowlistRequest({ action: "check", address: "Anna@Firma.de" }), { action: "check", address: "anna@firma.de" });
  assert.deepEqual(parseAllowlistRequest({ action: "remove", id: 4 }), { action: "remove", id: 4 });
});

test("routes enforce roles: manage only Administratoren, operate also Systembetreuer, allowlist only Administratoren", () => {
  const triggers = text("src/app/api/workforce/triggers/route.ts");
  assert.match(triggers, /MANAGE_ACTIONS[\s\S]*isSystemAdministrator/);
  assert.match(triggers, /guardWorkforceRequest\(request, \{ admin: true, write: true \}\)/);
  assert.match(triggers, /canSeeMember\(request\.headers, memberId\)/);
  assert.match(triggers, /summarizeTriggers/);
  const allow = text("src/app/api/workforce/email-allowlist/route.ts");
  assert.equal((allow.match(/system: true/g) ?? []).length, 2);
  assert.match(allow, /import-users/);
  const server = text("src/lib/agent-triggers-server.ts");
  assert.match(server, /X-Internal-Token/);
});

test("portal UI: Auslöser in Fähigkeiten, Erreichbarkeit im Profil, Whitelist unter E-Mail", () => {
  const preview = text("src/components/personnel-preview.tsx");
  assert.match(preview, /<AgentTriggers memberId=\{p\.memberId\}/);
  assert.match(preview, /id="profile-reachability"/);
  const ui = text("src/components/agent-triggers.tsx");
  assert.match(ui, /ConfirmDialog/);
  assert.doesNotMatch(ui, /window\.confirm|alert\(/);
  assert.match(ui, /visibilitychange/);
  assert.doesNotMatch(ui, /<dt>authserv-id<\/dt>/, "the value belongs to the mail account");
  assert.match(ui, /t\.type === "email" && !t\.authservId && <p className="error">/, "a missing authserv-id is still reported");
  assert.match(text("src/components/mail-settings-panel.tsx"), /<EmailAllowlist\/>/);
});

test("reachability is editable like the contact person", async () => {
  const out = await build({ entryPoints: ["src/lib/personnel-management.ts"], bundle: true, write: false, platform: "node", format: "esm" });
  const { normalizeEditable, sameEditable } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
  const base = { profile: { jobTitle: "", summary: "", image: "", color: "", symbol: "", phone: "", contactPerson: "", language: "", timezone: "", mission: "" }, dna: null, responsibility: "", behavior: "" };
  assert.equal(normalizeEditable({ ...base, reachability: "public" }).reachability, "public");
  assert.throws(() => normalizeEditable({ ...base, reachability: "world" }));
  assert.equal(sameEditable({ ...base, reachability: "internal" }, { ...base, reachability: "public" }), false);
  const changes = await build({ entryPoints: ["src/lib/personnel-changes.ts"], bundle: true, write: false, platform: "node", format: "esm" });
  const { personnelChanges } = await import("data:text/javascript;base64," + Buffer.from(changes.outputFiles[0].text).toString("base64"));
  assert.deepEqual(personnelChanges({ ...base, reachability: "internal" }, { ...base, reachability: "public" }).map(c => [c.label, c.from, c.to]), [["Erreichbarkeit", "Intern", "Public"]]);
});

test("n8n Setup › E-Mail: IMAP status follows the trigger, narrow cards do not clip tables", () => {
  const mailbox = text("src/components/mailbox-accounts.tsx");
  assert.doesNotMatch(mailbox, /Trigger-Management|noch nicht aktiv/);
  assert.match(mailbox, /fetch\("\/api\/workforce\/triggers"/);
  const route = text("src/app/api/workforce/triggers/route.ts");
  assert.match(route, /if \(param === null\) \{\n\s+if \(!operate\) return reply\(\{ error: "Keine Berechtigung\." \}, 403\);/);
  const css = text("src/components/agent-triggers.css");
  assert.match(css, /\.allowlist,\.mailbox-wrap\{container-type:inline-size\}/);
  assert.match(css, /\.allowlist \.actions\{min-width:0\}/);
});

test("Fähigkeiten: Auslöser is the first category tile, before Tools", () => {
  const preview = text("src/components/personnel-preview.tsx");
  const tiles = preview.slice(preview.indexOf('aria-label="Fähigkeitskategorien"'));
  assert.ok(tiles.indexOf("<strong>Auslöser</strong>") < tiles.indexOf("capabilityOrder.map"), "Auslöser steht vor den Katalog-Kategorien");
  assert.match(preview, /\{showTriggers\?<AgentTriggers /);
  assert.match(preview, /setShowTriggers\(triggerMember!==null\)/, "Auslöser ist beim Öffnen der Fähigkeiten vorausgewählt");
  assert.match(preview, /r\.status===404\)\{setTriggersMissing\(true\);setShowTriggers\(false\);\}/, "ohne Auslöser-Fassade: Kachel aus, Tools vorausgewählt");
  assert.match(preview, /employeeType==="AI"&&!triggersMissing&&<button/);
  assert.match(text("src/components/agent-triggers.css"), /\.dna-card \.reach-choice input\[type=radio\]\{width:18px/);
});

test("Profil: Visuelle Identität steht als eigene Rasterzelle rechts neben KI-Modell", () => {
  const preview = text("src/components/personnel-preview.tsx");
  assert.doesNotMatch(preview, /profile-side/);
  const runtime = preview.indexOf('id="profile-runtime"');
  const identity = preview.indexOf("<IdentityEditor ", runtime);
  const role = preview.indexOf('id="profile-role"');
  assert.ok(runtime > 0 && identity > runtime && identity < role, "IdentityEditor folgt direkt auf KI-Modell im profile-top-grid");
});

test("Fähigkeiten: tiles are visible while loading and the read-only fallback waits for the result", () => {
  const preview = text("src/components/personnel-preview.tsx");
  assert.match(preview, /capsPending=!!p\?\.workflowId&&!caps&&!detailError;/);
  assert.match(preview, /capTiles=[^;]*capsPending&&admin&&p\?\.capabilityCounts/, "Kachelzeile nutzt die Anzahlen der Personalakte");
  assert.match(preview, /!capsPending&&!capTiles&&<AgentTriggers /, "Auslöser unter der Nur-lesen-Ansicht erst nach dem Laden");
});
