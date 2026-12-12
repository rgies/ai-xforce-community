import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const root = new URL("../", import.meta.url).pathname;
const read = file => readFileSync(join(root, file), "utf8");
const guide = read("src/lib/portal-guide.ts");
function sources(dir) {
  return readdirSync(join(root, dir)).flatMap(name => {
    const path = join(dir, name);
    if (statSync(join(root, path)).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && path !== "src/lib/portal-guide.ts" ? [read(path)] : [];
  });
}
// Der Bedienleitfaden des Hilfe-Bots muss mit der Oberfläche Schritt halten.
test("portal guide covers every main and settings menu entry", () => {
  const labels = [...read("src/app/dashboard/layout.tsx").matchAll(/<Link href="\/dashboard[^"]*"[^>]*>([^<]+)<\/Link>/g),
    ...read("src/components/settings-menu.tsx").matchAll(/<Link href="\/dashboard[^"]*".*?>([^<>{}]+)<\/Link>/g)].map(m => m[1].trim());
  assert.ok(labels.length >= 8, "Menüpunkte nicht gefunden: " + labels.join(", "));
  const missing = labels.filter(label => !guide.includes(label));
  assert.deepEqual(missing, [], "Im Bedienleitfaden (src/lib/portal-guide.ts) fehlen Menüpunkte");
});
test("every UI label named in the portal guide still exists in the portal code", () => {
  const code = sources("src").join("\n").replaceAll("&amp;", "&");
  const labels = [...guide.matchAll(/\*([^*\n]+)\*/g)].flatMap(m => m[1].split(" → ")).map(s => s.trim());
  assert.ok(labels.length > 30);
  const missing = [...new Set(labels)].filter(label => !code.includes(label));
  assert.deepEqual(missing, [], "Bezeichnungen im Bedienleitfaden gibt es im Portal nicht mehr");
});

// Entscheidung 2026-12-12: Arbeit für KI-Mitarbeiter heißt „Aufträge“, nicht „Aufgaben“ (keine persönlichen To-dos).
test("Tasks heißen im Portal Aufträge", () => {
  assert.match(read("src/app/dashboard/layout.tsx"), /<Link href="\/dashboard\/tasks">Aufträge<\/Link>/);
  assert.match(guide, /## Aufträge\n/);
  assert.match(guide, /keine persönlichen To-dos/);
  assert.doesNotMatch(read("src/components/task-workspace.tsx"), /Aufgabe/);
});
