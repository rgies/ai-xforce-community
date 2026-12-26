import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Next.js behält geladenes CSS bei Seitenwechseln: Gleiche Klassen in Aufgabenfenster und Teams-Seite
// überschreiben sich gegenseitig (Teams-Reiter standen so untereinander). Beide nutzen das Präfix „tw-“.
const classes = file => new Set(readFileSync(`src/components/${file}.css`, "utf8").match(/\.tw-[\w-]+/g));

test("task window and teams workspace do not share tw- classes", () => {
  const teams = new Set([...classes("teams-workspace"), ...classes("personnel-preview")]);
  const shared = [...classes("task-window"), ...classes("task-ai")].filter(name => teams.has(name));
  assert.deepEqual([...new Set(shared)], [], "Klasse in einer der beiden Dateien umbenennen");
});
