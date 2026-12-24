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

// n8n meldet einen fehlerhaften Ausdruck erst beim Aufruf des Werkzeugs, nicht beim Speichern oder Import.
test("Ausdrücke der Katalog-Werkzeuge sind gültiges JavaScript", () => {
  let checked = 0;
  for (const n of tools.nodes.filter((n) => n.type.endsWith(".toolWorkflow"))) {
    for (const [field, value] of Object.entries(n.parameters.workflowInputs?.value ?? {})) {
      const code = typeof value === "string" ? value.match(/^=\{\{([\s\S]*)\}\}$/)?.[1] : undefined;
      if (!code || code.includes("}}")) continue;
      assert.doesNotThrow(() => new Function(`return (${code}\n)`), `${n.name}: ${field}`);
      checked++;
    }
  }
  assert.ok(checked > 0);
});

test("Task_Update übergibt Werkzeugname und nur die benötigten Felder", () => {
  const args = tools.nodes.find((n) => n.name === "Task_Update").parameters.workflowInputs.value.args;
  const run = new Function("$fromAI", `return (${args.trim().replace(/^=\{\{/, "").replace(/\}\}$/, "")}\n)`);
  const call = (given) => {
    const { tool, payload } = run((name, _text, _type, fallback) => given[name] ?? fallback);
    assert.equal(tool, "Task_Update");
    return JSON.parse(payload);
  };
  assert.deepEqual(call({ id: 7, revision: 3, operation: "edit", task: '{"title":"Neu"}' }), { id: 7, revision: 3, operation: "edit", task: { title: "Neu" } });
  assert.deepEqual(call({ id: 7, revision: 3, operation: "block", note: "Wartet", task: "{}" }), { id: 7, revision: 3, operation: "block", note: "Wartet" });
});
