import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

// n8n lehnt beim Schreiben Knotengruppen ab, die nicht genau einen Ein- und einen Ausgang haben
// (n8n-workflow, NODE_GROUPING_RULES.invalidSubgraph); der Installer schreibt sie dann ohne Gruppen („!“).
const dir = new URL("../n8n/workflows/", import.meta.url);
function problems(wf) {
  const out = [];
  const sticky = new Set(wf.nodes.filter((n) => n.type === "n8n-nodes-base.stickyNote").map((n) => n.name));
  const edges = Object.entries(wf.connections ?? {}).flatMap(([from, c]) => (c.main ?? []).flatMap((targets) => (targets ?? []).map((t) => [from, t.node])));
  // Zusammenhang über alle Verbindungsarten (KI-Modell, Werkzeuge, Parser hängen über eigene Verbindungen am Agenten).
  const links = Object.entries(wf.connections ?? {}).flatMap(([from, c]) => Object.values(c).flatMap((outs) => (outs ?? []).flatMap((targets) => (targets ?? []).map((t) => [from, t.node]))));
  for (const g of wf.nodeGroups ?? []) {
    const members = new Set(g.nodeNames.filter((n) => !sticky.has(n)));
    if (!members.size) continue;
    const inside = (n) => members.has(n);
    const entries = new Set(edges.filter(([a, b]) => !inside(a) && inside(b)).map(([, b]) => b));
    const exits = new Set(edges.filter(([a, b]) => inside(a) && !inside(b)).map(([a]) => a));
    const hasInsidePred = (n) => edges.some(([a, b]) => b === n && inside(a));
    const hasInsideSucc = (n) => edges.some(([a, b]) => a === n && inside(b));
    if (entries.size > 1 || [...entries].some(hasInsidePred)) out.push(g.name + ": mehr als ein Eingang");
    if (exits.size > 1 || [...exits].some(hasInsideSucc)) out.push(g.name + ": mehr als ein Ausgang");
    const seen = new Set([[...members][0]]), queue = [...seen];
    while (queue.length) { const n = queue.pop(); for (const [a, b] of links) for (const [x, y] of [[a, b], [b, a]]) if (x === n && inside(y) && !seen.has(y)) { seen.add(y); queue.push(y); } }
    if (seen.size !== members.size) out.push(g.name + ": nicht zusammenhängend");
  }
  return out;
}

test("node groups: every group has one entry and one exit (n8n accepts it unchanged)", () => {
  const found = readdirSync(dir).filter((f) => f.endsWith(".json")).flatMap((f) => problems(JSON.parse(readFileSync(new URL(f, dir), "utf8"))).map((p) => f + " – " + p));
  assert.deepEqual(found, []);
});

test("node groups: the check flags a branch leaving the group", () => {
  const wf = { nodes: [{ name: "A" }, { name: "B" }, { name: "C" }, { name: "R" }], connections: { A: { main: [[{ node: "B" }], [{ node: "R" }]] }, B: { main: [[{ node: "C" }]] } }, nodeGroups: [{ name: "G", nodeNames: ["A", "B"] }] };
  assert.deepEqual(problems(wf), ["G: mehr als ein Ausgang"]);
});
