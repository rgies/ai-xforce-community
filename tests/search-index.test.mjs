// Search Index: öffentliche Kernschnittstelle für Plugins (Plugin-Vertrag 9). Prüfcode direkt aus der Vorlage, SQL aus dem Seed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const text = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8"), read = (p) => JSON.parse(text(p));
const wf = read("n8n/workflows/search-index.json"), install = read("n8n/install/install.json"), manifest = read("n8n/core-manifest.json"), seed = text("n8n/seed/search-index.sql");
const node = (name) => wf.nodes.find((n) => n.name === name);
const cfg = Object.fromEntries(node("Configuration").parameters.assignments.assignments.map((a) => [a.name, a.value]));
const items = (rows) => rows.map((json) => ({ json }));
const run = (name, input, nodes) => new Function("$input", "$", node(name).parameters.jsCode)({ first: () => items(input)[0], all: () => items(input) },
  (n) => ({ isExecuted: n in nodes, first: () => items(nodes[n])[0], all: () => items(nodes[n]) })).map((i) => i.json);
const plugins = [{ pluginId: "mail-brain", status: "ready", state: JSON.stringify({ workflows: { Ask: "W1", Import: "W2" } }) }, { pluginId: "other", status: "ready", state: JSON.stringify({ workflows: { Main: "W3" } }) }, { pluginId: "gone", status: "removed", state: JSON.stringify({ workflows: { Main: "W4" } }) }, { pluginId: "broken", status: "ready", state: "{" }];
const validate = (request, calls = [request]) => run("Validate Request", [], { "When Executed by Another Workflow": calls, Configuration: [cfg], "Read Plugins": plugins, "Resolve Model Classes": [{ classKey: "embedding", modelId: "emb-x" }] })[0];
const doc = (over = {}) => ({ id: "m1", scopes: ["box:1"], date: "2026-12-01T10:00:00+01:00", title: "Angebot Schulung", text: "Guten Tag, anbei das Angebot.", ...over });
const put = (documents) => validate({ operation: "put", workflowId: "W2", documents });
const plan = (v, known = []) => run("Plan Embeddings", [{ known }], { "Validate Request": [v], Configuration: [cfg] });
const vector = (seedValue) => Array.from({ length: 1536 }, (_, i) => Math.sin(seedValue * (i + 1)));
const build = (v, plans, answers, price = {}) => run("Build Call", [], { "Validate Request": [v], "Plan Embeddings": plans, ...(answers ? { "Create Embeddings": answers, "Read Price": [price] } : {}) })[0];

test("Search Index ist Kern-Workflow: registriert, gleicher Besitzer, keine gespeicherten Läufe, Schema im Installer", () => {
  assert.ok(install.workflows.some((w) => w.slug === "search-index" && w.key === "Search Index"));
  assert.ok(manifest.workflows.includes("search-index") && manifest.placeholders.includes("WORKFLOW:Search Index"));
  assert.ok(install.schemaFiles.includes("search-index.sql"));
  assert.deepEqual([wf.settings.callerPolicy, wf.settings.saveDataSuccessExecution, wf.settings.saveDataErrorExecution, wf.settings.saveManualExecutions], ["workflowsFromSameOwner", "none", "none", false]);
  for (const n of wf.nodes.filter((x) => x.type.endsWith(".postgres"))) for (const [, fn] of n.parameters.query.matchAll(/public\.(ai_xforce_index_[a-z]+)\(/g)) assert.match(seed, new RegExp("FUNCTION public\\." + fn + "\\("));
});

test("Search Index: Das Plugin ergibt sich nur aus der Workflow-ID eines installierten Plugins", () => {
  assert.equal(put([doc()]).pluginId, "mail-brain"); assert.equal(validate({ operation: "search", workflowId: "W3", scopes: ["a"] }).pluginId, "other");
  for (const workflowId of ["W4", "W9", "", undefined]) assert.throws(() => validate({ operation: "search", workflowId, scopes: ["a"] }), /keinem installierten Plugin/);
  assert.throws(() => validate({ operation: "search", workflowId: "W1", pluginId: "other", scopes: ["a"] }), /unbekannte Felder/, "Plugin-ID lässt sich nicht vorgeben");
});

test("Search Index: ohne Bereich kein Suchen und Lesen, Tippfehler und leere Löschaufträge scheitern", () => {
  const v = (r) => () => validate({ workflowId: "W1", ...r });
  for (const scopes of [undefined, [], [" "], "box:1"]) { assert.throws(v({ operation: "search", scopes }), /scopes/); assert.throws(v({ operation: "read", scopes, ids: ["m1"] }), /scopes/); }
  assert.throws(v({ operation: "delete" }), /ids, scopes oder before/); assert.throws(v({ operation: "delete", ids: ["m1"], scope: "box:1" }), /unbekannte Felder/); assert.throws(v({ operation: "delete", ids: [] }), /ids/); assert.throws(v({ operation: "delete", scopes: [] }), /scopes/);
  assert.throws(v({ operation: "read", scopes: ["a"] }), /entweder ids oder group/); assert.throws(v({ operation: "constructor" }), /operation/);
  assert.throws(() => validate(null, [{}, {}]), /genau ein Auftrag/);
  for (const [bad, re] of [[{ limit: 51 }, /limit/], [{ recency: 0.5 }, /recency/], [{ from: "gestern" }, /ISO-Datum/], [{ queries: ["a", "b", "c", "d"] }, /queries/]]) assert.throws(v({ operation: "search", scopes: ["a"], ...bad }), re);
  assert.deepEqual(validate({ operation: "search", workflowId: "W1", scopes: ["a", "a"], queries: ["Angebot"], ref: "r1" }), { pluginId: "mail-brain", operation: "search", ref: "r1", model: "emb-x", args: { scopes: ["a"], queries: ["Angebot"], labels: [], limit: 20, recency: 0 } });
});

test("Search Index: Dokumente werden bereinigt und begrenzt", () => {
  const d = put([doc({ title: "A\u0000  B", text: "x\ud83d", labels: ["b", "a", "a"], meta: { t: "\u0000y" } })]).args.documents[0];
  assert.deepEqual(d, { id: "m1", scopes: ["box:1"], group: "m1", title: "A B", text: "x", date: "2026-12-01T09:00:00.000Z", labels: ["a", "b"], meta: { t: "y" } });
  for (const [bad, re] of [[[], /documents/], [Array.from({ length: 51 }, (_, i) => doc({ id: "m" + i })), /documents/], [[doc(), doc()], /doppelte id/], [[doc({ scopes: [] })], /scopes/], [[doc({ title: "", text: " " })], /leer/], [[doc({ date: undefined })], /ISO-Datum/], [[doc({ scope: "x" })], /unbekannte Felder/], [[doc({ text: "x".repeat(cfg.maxTextChars + 1) })], /text höchstens/], [[doc({ meta: { x: "y".repeat(9000) } })], /meta/]]) assert.throws(() => put(bad), re);
  assert.throws(() => put(Array.from({ length: 11 }, (_, i) => doc({ id: "m" + i, text: "x".repeat(cfg.maxTextChars) }))), /zusammen höchstens/);
});

test("Search Index: Abschnitte überlappen, decken den Text ab, und nur neue Texte kosten Embeddings", () => {
  const long = Array.from({ length: 1500 }, (_, i) => "Zeile " + i + " 😀").join("\n"), v = put([doc({ text: long, labels: ["von:Anna"] }), doc({ id: "m2" }), doc({ id: "m3", text: "" })]);
  const [p] = plan(v, ["m2"]);
  assert.deepEqual(Object.keys(p.chunks), ["m1", "m3"], "m2 ist bekannt");
  const parts = p.chunks.m1.map((c) => c.body); assert.ok(parts.length > 2 && parts.every((x) => x.length <= cfg.chunkChars && x.isWellFormed()));
  for (let i = 0; i < 1500; i++) assert.ok(parts.some((x) => x.includes("Zeile " + i + " ")), "Zeile " + i);
  assert.match(p.input[0], /^Angebot Schulung\nvon:Anna\n\nZeile 0/); assert.equal(p.chunks.m3.length, 1, "nur Titel ergibt einen Abschnitt");
  assert.ok(plan(put([doc({ text: "漢".repeat(7000) })]))[0].chunks.m1.every((c) => c.body.length <= cfg.denseChunkChars));
  assert.deepEqual(plan(put([doc()]), ["m1"]).map((x) => x.hasTexts), [false]); assert.equal(plan(validate({ operation: "delete", workflowId: "W1", ids: ["m1"] }))[0].hasTexts, false);
  const many = plan(put(Array.from({ length: 50 }, (_, i) => doc({ id: "m" + i })))); assert.deepEqual(many.map((x) => x.input.length), [30, 20]);
});

test("Search Index: Embeddings landen beim richtigen Abschnitt; Lücken brechen ab, Kosten ohne Preis null", () => {
  const v = put([doc(), doc({ id: "m2", text: "Zweites" })]), plans = plan(v, ["m1"]);
  const answer = { data: [{ index: 0, embedding: vector(1) }], usage: { total_tokens: 100 } };
  const out = build(v, plans, [answer], { unit_tokens: 1000000, input_usd: 0.02 }), args = JSON.parse(out.params[2]);
  assert.deepEqual([out.params[0], out.params[1], out.costUsd, out.usage], ["mail-brain", "put", 0.000002, { inputTokens: 100 }]);
  assert.equal(args.documents[0].chunks, undefined); assert.equal(args.documents[1].chunks[0].embedding.length, 1536);
  assert.equal(build(v, plans, [answer]).costUsd, null); assert.equal(build(v, plan(v, ["m1", "m2"])).costUsd, 0);
  for (const bad of [{ data: [] }, { data: [{ index: 0, embedding: [1] }] }, { error: {} }]) assert.throws(() => build(v, plans, [bad]), /Embeddings/);
  const many = put(Array.from({ length: 40 }, (_, i) => doc({ id: "m" + i }))), mp = plan(many), reply = (from, n) => ({ data: Array.from({ length: n }, (_, i) => ({ index: i, embedding: vector(from + i + 1) })).reverse(), usage: {} });
  const docs = JSON.parse(build(many, mp, [reply(0, 30), reply(30, 10)]).params[2]).documents; docs.forEach((d, i) => assert.equal(d.chunks[0].embedding[0], Number(Math.sin(i + 1).toPrecision(8)), "m" + i));
});

// Braucht pgvector. Die CI nutzt ein PostgreSQL ohne pgvector und überspringt diesen Teil; lokal mit TEST_DATABASE_URL ausführen.
const url = process.env.TEST_DATABASE_URL;
test("Search Index in PostgreSQL: Trennung nach Plugin und Bereich, Suche, Löschen", { skip: !url && "TEST_DATABASE_URL fehlt" }, async (t) => {
  const { default: pg } = await import("pg"); const db = new pg.Client({ connectionString: url }); await db.connect();
  try {
    if (!(await db.query("SELECT 1 FROM pg_available_extensions WHERE name = 'vector'")).rowCount) return t.skip("pgvector fehlt");
    await db.query("BEGIN"); await db.query(seed); await db.query(seed);
    const call = async (plugin, op, p) => (await db.query("SELECT public.ai_xforce_index_run($1, $2, $3::jsonb) AS r", [plugin, op, JSON.stringify(p)])).rows[0].r;
    const fails = async (plugin, op, p, re) => { await db.query("SAVEPOINT s"); await assert.rejects(call(plugin, op, p), re); await db.query("ROLLBACK TO s"); };
    const unit = (k) => Array.from({ length: 1536 }, (_, i) => (i === k ? 1 : 0));
    const d = (id, over = {}, k = 0) => ({ id, scopes: ["box:1"], group: id, title: "", text: "", date: "2026-12-01T10:00:00Z", labels: [], meta: {}, chunks: [{ head: over.title ?? "", body: over.text ?? "", embedding: unit(k) }], ...over });
    const store = (plugin, documents, max = 100) => call(plugin, "put", { model: "m", maxDocuments: max, documents });
    const find = (over = {}, plugin = "a") => call(plugin, "search", { scopes: ["box:1"], queries: [], labels: [], limit: 20, recency: 0, vectors: [], ...over });
    const ids = (r) => r.hits.map((h) => h.id);
    const docs = [d("m1", { title: "Angebot Führungskräfte", text: "Wir bieten zwei Workshops für 4.800 Euro an.", group: "g1", labels: ["von:Anna Berg <anna@acme.de>", "richtung:ein"] }, 1),
      d("m2", { text: "Danke, das Angebot passt. {{ $json }} $1 'x'", group: "g1", date: "2026-12-03T10:00:00Z", labels: ["von:Team", "richtung:aus"] }, 2),
      d("m3", { title: "Parkplatz", text: "Die Tiefgarage ist gesperrt.", scopes: ["box:2"], date: "2026-12-05T10:00:00Z" }, 3)];
    assert.deepEqual(await store("a", docs), { created: 3, updated: 0, unchanged: 0, documents: 3 });
    await store("b", [d("m1", { text: "Geheim von Plugin b" }, 1)]);

    // Bereich und Plugin gelten für Treffer, Anzahl und Volltext.
    assert.deepEqual([(await find()).total, ids(await find())], [2, ["m2", "m1"]], "neueste zuerst, box:2 fehlt auch in der Anzahl");
    assert.deepEqual(ids(await find({ queries: ["Tiefgarage"], vectors: [unit(3)] })).includes("m3"), false);
    assert.equal((await find({ limit: 0, scopes: ["box:1", "box:2"] })).total, 3); assert.equal((await find({ scopes: ["box:9"] })).total, 0);
    assert.deepEqual((await call("a", "read", { scopes: ["box:1"], ids: ["m1", "m3"], group: null, limit: 50, maxChars: 10 })).documents.map((x) => [x.id, x.text, x.truncated]), [["m1", "Wir bieten", true]]);
    assert.deepEqual((await call("a", "read", { scopes: ["box:1"], ids: [], group: "g1", limit: 50, maxChars: 100 })).documents.map((x) => x.id), ["m1", "m2"], "Gruppe in zeitlicher Folge");
    for (const op of ["search", "read"]) await fails("a", op, { limit: 1, labels: [], queries: [] }, /scopes fehlt/);

    // Bedeutung und Wortlaut, je Gruppe ein Treffer, Filter nach Label und Zeit.
    const hit = await find({ queries: ["Was kosten die Workshops?"], vectors: [unit(1)] });
    assert.deepEqual([ids(hit), hit.total, hit.hits[0].similarity], [["m1"], 2, 1]); assert.match(hit.hits[0].excerpt, /Workshops für 4\.800 Euro/);
    assert.deepEqual(ids(await find({ queries: ["der die das"], vectors: [unit(2)] })), ["m2"], "nur Füllwörter: Bedeutung genügt");
    assert.deepEqual(ids(await find({ labels: ["von:acme"] })), ["m1"]); assert.deepEqual(ids(await find({ labels: ["an:acme"] })), []); assert.deepEqual(ids(await find({ labels: ["ANNA", "richtung:ein"] })), ["m1"]); assert.deepEqual(ids(await find({ labels: ["%"] })), [], "keine Platzhalter");
    assert.deepEqual(ids(await find({ from: "2026-12-02T00:00:00Z" })), ["m2"]); assert.deepEqual(ids(await find({ to: "2026-12-03T10:00:00Z" })), ["m1"], "Ende ist ausschließend");

    // Erneut speichern: keine Dublette, Bereich kommt hinzu; geänderter Inhalt ersetzt den alten.
    const { chunks, ...same } = docs[0]; void chunks;
    assert.deepEqual((await db.query("SELECT public.ai_xforce_index_known('a', 'm', $1::jsonb) AS k", [JSON.stringify([same, { ...same, id: "m2" }])])).rows[0].k, ["m1"]);
    assert.deepEqual((await db.query("SELECT public.ai_xforce_index_known('a', 'neu', $1::jsonb) AS k", [JSON.stringify([same])])).rows[0].k, [], "anderes Modell: neu berechnen");
    assert.deepEqual(await store("a", [{ ...same, scopes: ["box:2"] }]), { created: 0, updated: 0, unchanged: 1, documents: 3 });
    assert.deepEqual(ids(await find({ scopes: ["box:2"] })), ["m3", "m1"]);
    await fails("a", "put", { model: "m", maxDocuments: 100, documents: [d("m9"), { ...same, text: "anders" }] }, /gleichzeitig geändert/); assert.equal((await find()).total, 2, "alles oder nichts");
    await store("a", [d("m2", { text: "Neuer Inhalt", group: "g1" }, 5)]); assert.equal((await db.query("SELECT count(*)::int AS n FROM public.ai_xforce_index_chunks c JOIN public.ai_xforce_index_documents x ON x.id = c.document_id WHERE x.plugin_id = 'a'")).rows[0].n, 3);
    await fails("a", "put", { model: "m", maxDocuments: 3, documents: [d("m10")] }, /Obergrenze/);

    // Bereich entfernen: geteiltes Dokument bleibt, das letzte verschwindet samt Abschnitten.
    assert.deepEqual(await call("a", "delete", { scopes: ["box:2"] }), { deleted: 1, released: 1 }); assert.deepEqual(ids(await find({ scopes: ["box:1", "box:2"] })).sort(), ["m1", "m2"]);
    await fails("a", "delete", {}, /braucht ids/); await fails("a", "delete", { scopes: [] }, /scopes fehlt/); await fails("", "delete", { ids: ["m1"] }, /Plugin fehlt/);
    assert.deepEqual(await call("a", "delete", { before: "2026-12-01T12:00:00Z", ids: ["m1"] }), { deleted: 1, released: 0 });
    assert.equal((await db.query("SELECT public.ai_xforce_index_clear('a') AS n")).rows[0].n, 1); assert.equal((await find({}, "b")).total, 1, "Plugin b bleibt unberührt");
  } finally { await db.query("ROLLBACK").catch(() => {}); await db.end(); }
});
