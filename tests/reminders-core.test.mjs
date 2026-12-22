import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const json = file => JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"));

test("reminders core: tool only via the gate, person from context, table seeded", () => {
  const manage = json("n8n/workflows/reminders-manage.json");
  assert.equal(manage.settings.callerPolicy, "workflowsFromAList");
  assert.equal(manage.settings.callerIds, "{{WORKFLOW:Autonomy Gate}}");
  const validate = manage.nodes.find(n => n.name === "Validate Request").parameters.jsCode;
  assert.match(validate, /ctx\.userContext/);
  assert.match(validate, /\^portal:\[a-f0-9\]\{40\}\$/);
  assert.ok(!manage.nodes.some(n => /lmChat|openAi|agent$/i.test(n.type)), "keine LLM-Aufrufe");
  const tools = json("n8n/workflows/agent-tools.json");
  const node = tools.nodes.find(n => n.name === "Reminder_Manage");
  assert.equal(node.parameters.workflowInputs.value.effect, "read");
  assert.equal(node.parameters.workflowInputs.value.target, "{{WORKFLOW:Reminders Manage}}");
  const api = json("n8n/workflows/reminders-api.json");
  assert.equal(api.nodes.find(n => n.type === "n8n-nodes-base.webhook").parameters.path, "ai-xforce/reminders");
  const seed = json("n8n/seed/data-tables.json").tables.find(t => t.key === "Reminders");
  assert.deepEqual(seed.columns.map(c => c.name), ["personId", "personName", "text", "dueAt", "status", "agentName", "agentWorkflowId", "sourceRef", "doneAt"]);
  // Der Installer liest `rows` jeder Seed-Tabelle; fehlt es, bricht `update` ab (2026-12-14 auf steffi).
  for (const t of json("n8n/seed/data-tables.json").tables) assert.ok(Array.isArray(t.rows), t.name + ": rows fehlt");
  const slugs = json("n8n/install/install.json").workflows.map(w => w.slug);
  assert.ok(slugs.includes("reminders-manage") && slugs.includes("reminders-api"));
});
