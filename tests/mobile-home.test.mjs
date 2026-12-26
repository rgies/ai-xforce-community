// Mobile Startseite: Auswahl des Geräts, feste Befehle ohne Modell, Tagesüberblick, Vorlesen und Klärung offener Anfragen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
const root = new URL("../", import.meta.url).pathname;
const read = p => readFileSync(root + p, "utf8");
const out = await build({ entryPoints: [root + "src/lib/mobile-home-policy.ts"], bundle: true, format: "esm", platform: "neutral", write: false, absWorkingDir: root, tsconfig: root + "tsconfig.json" });
const p = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

test("Nur Smartphones bekommen die mobile Startseite", () => {
  const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";
  assert.equal(p.isPhone(safari), true);
  assert.equal(p.isPhone("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/140 Mobile Safari/537.36"), true);
  assert.equal(p.isPhone("Mozilla/5.0 (Linux; Android 15; Tab) AppleWebKit/537.36 Chrome/140 Safari/537.36"), false);
  assert.equal(p.isPhone("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) Mobile/15E148"), false);
  assert.equal(p.isPhone("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15"), false);
  assert.equal(p.isPhone("Mozilla/5.0 (X11; Linux x86_64) Chrome/140", "?0"), false);
  assert.equal(p.isPhone(null), false);
});

test("Feste Befehle: nur ganze, eindeutige Sätze, und nur erlaubte Ziele", () => {
  const all = p.HOME_DESTINATIONS, run = t => p.homeCommand(t, all);
  for (const t of ["Was steht heute an?", "Was steht an", "was liegt heute an", "Was habe ich heute zu tun?", "Mein Tag", "Gib mir einen Tagesüberblick.", "Welche Aufträge sind noch offen?"])
    assert.deepEqual(run(t), { kind: "overview" }, t);
  for (const t of ["Öffne die Aufgaben", "Öffne die Aufträge"]) assert.equal(run(t).href, "/dashboard/tasks");
  assert.equal(run("Zeig mir bitte das Team.").href, "/dashboard/teams");
  assert.equal(run("Gehe zur Übersicht").href, "/dashboard?view=overview");
  assert.equal(run("Zeig mir meine Nachrichten an").href, "/dashboard/inbox");
  for (const t of ["Zeig mir die Aufträge von Paula aus dem Mai", "Was steht heute an Terminen bei Kunde Meier an?", "Lass Sam den Systemstatus prüfen", "Wissen", "Was ist unsere Produktvision?", ""])
    assert.equal(run(t), null, t);
  assert.equal(p.homeCommand("Öffne das Wissen", all.filter(d => d.href !== "/dashboard/knowledge")), null, "ohne Recht kein Ziel");
});

test("Ein genannter KI-Mitarbeiter wird direkt gefragt, sonst entscheidet die Auswahl", () => {
  const agents = [{ name: "Sam" }, { name: "Paula" }, { name: "Paula-alt" }];
  assert.equal(p.namedAgent("Lass Sam den Systemstatus prüfen", agents)?.name, "Sam");
  assert.equal(p.namedAgent("Paula, schreib mir einen Entwurf", agents)?.name, "Paula");
  assert.equal(p.namedAgent("Bitte frag Paula-alt nach dem Stand", agents)?.name, "Paula-alt");
  assert.equal(p.namedAgent("Samstag passt mir gut", agents), null);
  assert.equal(p.namedAgent("Was sagt Paula dazu?", agents), null);
});

const now = new Date(2026, 11, 24, 9, 0), at = (d, h = 12) => new Date(2026, 11, d, h).toISOString();
const task = o => ({ id: 1, title: "Auftrag", status: "open", assigneeType: "agent", assigneeId: "a", mine: true, canManage: true, assigned: false, triggerType: "manual", schedule: null, priority: "normal", dueAt: null, nextRunAt: null, work: null, reviewing: false, canReview: o.status === "review", completionMode: "review", ...o });
test("Tagesüberblick zählt nur, was dieser Mensch entscheiden oder tun muss", () => {
  const tasks = [
    task({ id: 1, title: "Webinar-Konzept", status: "review" }), task({ id: 2, title: "Fremd", status: "review", mine: false }),
    task({ id: 3, title: "Rechnung prüfen", assigneeType: "human", assigned: true, dueAt: at(23), work: { due: true } }),
    task({ id: 4, title: "Folien", assigneeType: "human", assigned: true, dueAt: at(28), status: "inProgress", work: { due: true } }),
    task({ id: 5, title: "Für Eva", assigneeType: "human", assigned: false, dueAt: at(24), work: { due: true } }),
    task({ id: 6, status: "running" }), task({ id: 7, triggerType: "recurring", schedule: { paused: false }, nextRunAt: at(24, 18) }),
    task({ id: 8, triggerType: "recurring", schedule: { paused: true }, nextRunAt: at(24, 18) }),
  ];
  const o = p.dayOverview({ tasks, messages: 1, partial: false }, now);
  assert.equal(o.headline, "3 offene Aufgaben.");
  assert.deepEqual(o.lines, ["Eine wartet auf deine Entscheidung.", "Eine Aufgabe ist heute fällig oder überfällig.", "Ein KI-Auftrag läuft gerade.", "Ein KI-Auftrag startet heute noch.", "Dazu wartet eine Nachricht auf dich."]);
  assert.deepEqual(o.items.map(i => i.id), [1, 3, 4]);
  assert.equal(o.items[0].href, "/dashboard/tasks?task=1"); assert.equal(o.items[1].urgent, true);
  assert.match(o.spoken, /Als Erstes: Webinar-Konzept; Rechnung prüfen; Folien\.$/);
  // Benannter Prüfer: zählt für ihn, nicht für den Auftraggeber. Blockade zählt für den Löser, nicht doppelt für den Zuständigen.
  const named = { status: "review", completionMode: "human" };
  assert.deepEqual(p.dayOverview({ tasks: [task({ id: 1, ...named, canReview: false }), task({ id: 2, ...named, mine: false, canManage: false, reviewing: true })], messages: 0, partial: false }, now).items.map(i => i.id), [2]);
  const blocked = p.dayOverview({ tasks: [task({ id: 3, mine: false, status: "blocked", work: { block: { mine: true } } }), task({ id: 4, status: "blocked", assigneeType: "human", assigned: true, work: { block: { mine: true } } })], messages: 0, partial: false }, now);
  assert.equal(blocked.headline, "2 offene Aufgaben."); assert.deepEqual(blocked.lines, ["2 Blockaden warten auf dich."]);
  const empty = p.dayOverview({ tasks: [], messages: 0, partial: false }, now);
  assert.equal(empty.headline, "Bei den Aufgaben ist nichts offen."); assert.deepEqual(empty.lines, []);
  const broken = p.dayOverview({ tasks: null, messages: 2, partial: true }, now);
  assert.equal(broken.headline, "Aufgaben sind gerade nicht verfügbar."); assert.match(broken.lines.join(" "), /unvollständig/);
});

test("Vorlesen: ohne Markdown, begrenzt, in kurzen Abschnitten und nur mit Gerätestimme", () => {
  assert.equal(p.speakable("## Stand\n\n- **Alles** läuft ✅\n- [Bericht](https://x.test/a)\n\n```js\ncode()\n```\n| a | b |\n|---|---|\nhttps://x.test"), "Stand. Alles läuft. Bericht.");
  const long = p.speakable("Das ist ein Satz mit Inhalt. ".repeat(60));
  assert.ok(long.length < 760); assert.match(long, /Inhalt\. Den Rest findest du im Text\.$/);
  const parts = p.speechParts("Kurz. " + "wort ".repeat(120) + "Ende. Noch ein Satz.");
  assert.ok(parts.length > 2); assert.ok(parts.every(x => x.length <= 200)); assert.match(parts.join(" "), /Noch ein Satz\.$/);
  assert.deepEqual(p.speechSegments("Kurz."), ["Kurz."]); assert.deepEqual(p.speechSegments(""), []);
  const [head, tail] = p.speechSegments(long); assert.ok(head.length >= 119 && head.length <= 320); assert.equal((head + " " + tail).replace(/\s+/g, " "), long.replace(/\s+/g, " "));
  const voices = [{ lang: "de-DE", localService: false, name: "online" }, { lang: "de_AT", localService: true, name: "at" }, { lang: "de-DE", localService: true, name: "Anna" }];
  assert.equal(p.localGermanVoice(voices).name, "Anna"); assert.equal(p.localGermanVoice(voices.slice(0, 1)), null);
});

test("Offene Anfrage: Stand kommt nur aus dem Verlauf", () => {
  const user = { id: "r1", role: "user", status: "completed", agentId: "", agentName: "alle", content: "?" };
  const reply = { id: "x", role: "agent", status: "completed", agentId: "a", agentName: "Eva", content: "Ja" };
  assert.deepEqual(p.settledRequest([user, reply], "r1"), { state: "answered", agentId: "a", agentName: "Eva", reply: "Ja" });
  assert.equal(p.settledRequest([{ ...user, status: "pending" }], "r1").state, "pending");
  assert.equal(p.settledRequest([{ ...user, status: "uncertain" }], "r1").state, "uncertain");
  assert.equal(p.settledRequest([reply], "r1").state, "missing");
});

test("Ergebnis einer Freigabe färbt die Startseite wie der Verlauf", async () => {
  const b = await build({ entryPoints: [root + "src/lib/approval-policy.ts"], bundle: true, format: "esm", platform: "neutral", write: false, tsconfig: root + "tsconfig.json" });
  const { approvalOutcomeText: text } = await import("data:text/javascript;base64," + Buffer.from(b.outputFiles[0].text).toString("base64"));
  const a = { id: 5, tool: "Task_Create", effect: "internal", args: { mode: "propose", title: "Prüfen" }, result: { ok: true, task: { id: 9 } }, note: null, display: null, agentName: "Eva" };
  assert.equal(p.outcomeTone(text({ ...a, status: "executed" })), "success"); assert.equal(p.outcomeTone(text({ ...a, status: "failed" })), "error");
  assert.equal(p.outcomeTone(text({ ...a, status: "rejected" })), null); assert.equal(p.outcomeTone(text({ ...a, tool: "Email_Send", args: {}, status: "executed" })), "success");
  assert.equal(p.outcomeTone("Ausgeführt: alles gut"), null);
});

test("Neural Core: Netz, Zustände und Ruhe ohne Bewegung oder Sicht", async () => {
  const load = async f => { const b = await build({ entryPoints: [root + f], bundle: true, format: "esm", platform: "neutral", write: false, tsconfig: root + "tsconfig.json" }); return import("data:text/javascript;base64," + Buffer.from(b.outputFiles[0].text).toString("base64")); };
  const { coreMesh, coreLook } = await load("src/lib/neural-core.ts"), { speechLevel } = await load("src/lib/voice-policy.ts");
  const { points, edges } = coreMesh();
  assert.equal(points.length, 218); assert.ok(points.every(q => Math.abs(q.x ** 2 + q.y ** 2 + q.z ** 2 - 1) < 1e-9)); assert.ok(edges.length > 300 && edges.length <= 436);
  assert.notDeepEqual(coreLook("confirm", null).glow, coreLook("idle", null).glow); assert.ok(coreLook("route", null).speed > coreLook("idle", null).speed);
  assert.ok(coreLook("listen", 1).amplitude > coreLook("listen", 0).amplitude); assert.equal(coreLook("idle", 1).amplitude, coreLook("idle", null).amplitude);
  const tone = a => Uint8Array.from({ length: 512 }, (_, i) => 128 + Math.round(a * Math.sin(i / 5)));
  assert.equal(speechLevel(tone(0)), 0); assert.equal(speechLevel(new Uint8Array(0)), 0); assert.ok(speechLevel(tone(12)) > .3 && speechLevel(tone(12)) < .8); assert.equal(speechLevel(tone(120)), 1);
  const core = read("src/lib/neural-core.ts"), recorder = read("src/components/use-voice-recorder.ts");
  assert.match(core, /prefers-reduced-motion/); assert.match(core, /document\.hidden/); assert.match(core, /IntersectionObserver/); assert.doesNotMatch(core, /getUserMedia|fetch\(/);
  assert.match(recorder, /audio\.close\(\)/, "offener Audiokontext stört das Vorlesen auf iOS"); assert.doesNotMatch(read("src/components/chat-voice.tsx"), /onLevel/);
});

test("Seite: Server wählt nach Gerät, Übersicht bleibt erreichbar, Menü deckt die Kopfzeile ab", () => {
  const page = read("src/app/dashboard/page.tsx"), ui = read("src/components/mobile-home.tsx"), menu = read("src/components/mobile-home-menu.tsx"), css = read("src/components/mobile-home.css"), speech = read("src/lib/speech.ts");
  assert.match(page, /view !== "overview" && isPhone\(/); assert.match(page, /<MissionControl userId/);
  const links = s => [...s.matchAll(/"(\/dashboard[a-z/]*)(?:\?view=overview)?"/g)].map(m => m[1]);
  const known = new Set(links(menu));
  for (const href of [...links(read("src/app/dashboard/layout.tsx")), ...links(read("src/components/settings-menu.tsx"))]) assert.ok(known.has(href), href + " fehlt im Menü der mobilen Startseite");
  assert.match(menu, /<SignOutButton \/>/); assert.match(menu, /openHalt\(\)/); assert.match(menu, /HELP_EVENT/); assert.match(ui, /<InboxIndicator \/>/);
  assert.match(ui, /data-working=\{working \|\| speaking === "wait"\}/); assert.match(css, /prefers-reduced-motion:reduce\)\{\.mh-status/);
  // Genau eine Stelle sendet; nach Fehlern wird nur gelesen.
  assert.equal((ui.match(/"\/api\/workforce\/chat"/g) ?? []).length, 1);
  assert.doesNotMatch(ui, /\/api\/workforce\/tasks", \{ action: "(create|start)/);
  assert.match(css, /font-size:16px/, "iOS zoomt sonst beim Tippen");
  // Vorlesen nur auf Wunsch: jeder Aufruf hängt an einem Tipp, die Stimmen sind vorher geladen.
  assert.equal((ui.match(/\bsay\(/g) ?? []).length, 2); assert.equal((ui.match(/onClick=\{\(\) => say\(/g) ?? []).length, 2);
  assert.match(speech, /speechSupported\(\) \{[^}]*getVoices\(\)/); assert.match(speech, /localGermanVoice/);
  // Stummmodus am iPhone: vor der Ausgabe umstellen, bei jedem Ende und beim Anhalten zurück (sonst bleibt das Mikrofon gesperrt).
  assert.match(speech, /const close = \(\) => \{[^\n]*mediaSession\("auto"\)/); assert.match(speech, /mediaSession\("playback"\); audio\.src = silentWav\(\)/);
  assert.match(ui, /KI-Stimme von OpenAI/, "Anbieter verlangt den Hinweis auf eine KI-Stimme");
  assert.match(ui, /silence\(\); setSoundNote\(""\); setError\(""\);[\s\S]{0,600}await voice\.start\(\)/);
});
