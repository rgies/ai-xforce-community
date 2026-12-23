// Update bestehender Installationen: Company Brain wandert aus der Runtime in den Katalog, `Reminders` heißt `Reminder_Manage`.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../ops/n8n-install.mjs", import.meta.url), "utf8");
const cut = src.slice(src.indexOf("async function noteFixedBrainTools"), src.indexOf("// Seed tables may name retiredColumns."));

function setup({ rows, liveNodes, state = {} }) {
  const api = async (method, path, body) => {
    if (method === "GET") { assert.equal(path, "/workflows/rt"); return { nodes: liveNodes.map((name) => ({ name })) }; }
    assert.equal(method, "PATCH");
    const f = Object.fromEntries(body.filter.filters.map((x) => [x.columnName, x.value]));
    for (const r of rows) if (r.id === f.id && r.tools === f.tools) Object.assign(r, body.data);
  };
  const ctx = { tables: { Personnel: "p" }, workflows: { "Agent Master Runtime": "rt" } };
  const fns = new Function("api", "listAll", "state", "saveState", "log", "dryRun", cut + "return { noteFixedBrainTools, migrateCatalogTools };")(api, async () => rows.map((r) => ({ ...r })), state, () => {}, () => {}, false);
  return { state, run: async (between) => { await fns.noteFixedBrainTools(ctx); between?.(); await fns.migrateCatalogTools(ctx); }, tools: () => rows.map((r) => JSON.parse(r.tools)) };
}
const row = (id, tools, workflowId = "runtime-" + id) => ({ id, memberId: id, workflowId, tools: JSON.stringify(tools) });
const BOTH = ["Company_Brain_Ask", "Company_Brain_Capture"];

test("bestehende KI-Mitarbeiter der Runtime behalten beide Company-Brain-Werkzeuge, eigene Workflows bleiben unverändert", async () => {
  const s = setup({ rows: [row(1, ["Reminders", "Web_Search"]), row(2, []), row(3, ["Web_Search"], "eigenerWorkflow")], liveNodes: ["AI Agent", "Company Brain Ask"] });
  await s.run();
  assert.deepEqual(s.tools(), [[...BOTH, "Reminder_Manage", "Web_Search"], BOTH, ["Web_Search"]]);
  assert.equal(s.state.grantBrainTools, undefined);
});

test("eine spätere Abwahl bleibt bei weiteren Updates erhalten", async () => {
  const s = setup({ rows: [row(1, ["Web_Search"])], liveNodes: ["AI Agent"] });
  await s.run();
  assert.deepEqual(s.tools(), [["Web_Search"]]);
});

test("nach einem Abbruch zwischen Schreiben und Umstellen holt das nächste Update die Umstellung nach", async () => {
  const s = setup({ rows: [row(1, [])], liveNodes: ["AI Agent"], state: { grantBrainTools: true } });
  await s.run();
  assert.deepEqual(s.tools(), [BOTH]);
});

test("Email_Reply entfällt aus den Personalakten, alles andere bleibt", async () => {
  const s = setup({ rows: [row(1, ["Email_Reply", "Web_Search"]), row(2, ["Web_Search"])], liveNodes: ["AI Agent"] });
  await s.run();
  assert.deepEqual(s.tools(), [["Web_Search"], ["Web_Search"]]);
});

test("Reihenfolge: merken vor dem Schreiben der Workflows, umstellen nach dem Veröffentlichen", () => {
  const main = src.slice(src.indexOf("async function main()"));
  const at = (s) => { const i = main.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at("noteFixedBrainTools(ctx)") < at("putWorkflows(ctx, templates)"));
  assert.ok(at("activateWorkflows(ctx, templates)") < at("migrateCatalogTools(ctx)"));
});
