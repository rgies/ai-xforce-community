// Werkzeugbeschreibungen: erster Absatz ist ein kurzer Satz für die Fähigkeitenansicht (siehe docs/architecture.md, Agenten).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const tools = JSON.parse(readFileSync(new URL("../n8n/workflows/agent-tools.json", import.meta.url), "utf8"));

test("Katalog-Werkzeuge beginnen mit einem kurzen Satz als eigenem Absatz", () => {
  const nodes = tools.nodes.filter((n) => n.type.endsWith(".toolWorkflow"));
  assert.ok(nodes.length > 0);
  for (const n of nodes) {
    const text = n.parameters.description.trim();
    const first = text.split(/\n\s*\n/)[0].trim();
    assert.ok(first.length <= 120, `${n.name}: Kurzsatz höchstens 120 Zeichen`);
    assert.match(first, /[.!?]$/, `${n.name}: Kurzsatz endet mit Satzzeichen`);
    assert.ok(!/[.!?]\s/.test(first), `${n.name}: genau ein Satz im ersten Absatz`);
    assert.ok(first === text || first.length < text.length, `${n.name}: Leerzeile nach dem Kurzsatz`);
  }
});
