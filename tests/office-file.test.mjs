// Office-Dateien: Erzeugung aus der Vorlage und Anbindung über Gate und Context Access.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => JSON.parse(readFileSync(new URL("../" + p, import.meta.url), "utf8"));
const office = read("n8n/workflows/office-file-create.json");
const access = read("n8n/workflows/agent-tools-context-access.json");
const tools = read("n8n/workflows/agent-tools.json");
const install = read("n8n/install/install.json");
const node = (wf, name) => wf.nodes.find((n) => n.name === name);
const cfg = Object.fromEntries(node(office, "Configuration").parameters.assignments.assignments.map((a) => [a.name, a.value]));

async function build(input, fileContext = { available: true, ownerId: "o1", scopeId: "s1" }) {
  let file;
  const helpers = { prepareBinaryData: async (buffer, fileName, mimeType) => { file = { buffer, fileName, mimeType }; return { fileName, mimeType }; } };
  const json = { ...input, ...cfg, fileContext: JSON.stringify(fileContext) };
  const fn = new Function("$input", "$execution", `return (async function () { ${node(office, "Build Office File").parameters.jsCode} }).call(this);`);
  const out = await fn.call({ helpers }, { first: () => ({ json }) }, { id: "4711" });
  return { out: out[0].json, file };
}
const entries = (buf) => {
  const names = [];
  for (let o = 0; buf.readUInt32LE(o) === 0x04034b50; ) {
    const size = buf.readUInt32LE(o + 18), len = buf.readUInt16LE(o + 26);
    names.push([buf.subarray(o + 30, o + 30 + len).toString(), buf.subarray(o + 30 + len, o + 30 + len + size).toString()]);
    o += 30 + len + size;
  }
  return Object.fromEntries(names);
};

test("builds a Word file from Markdown and registers it in Smart Files", async () => {
  const { out, file } = await build({ format: "docx", title: "Bericht Q4", content: "# Titel\n\nText **fett** mit [Link](https://example.com).\n\n- a\n1. eins\n\n| A | B |\n|---|---|\n| 1 | 2 |" });
  assert.deepEqual({ operation: out.operation, ownerId: out.ownerId, scopeId: out.scopeId }, { operation: "register", ownerId: "o1", scopeId: "s1" });
  assert.match(out.requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(file.fileName, "Bericht Q4.docx");
  const z = entries(file.buffer);
  assert.match(z["word/document.xml"], /<w:pStyle w:val="Heading1"\/>.*Titel/);
  assert.match(z["word/document.xml"], /<w:tbl>/);
  assert.match(z["word/_rels/document.xml.rels"], /https:\/\/example\.com/);
});

test("builds an Excel file from JSON with header row and formulas", async () => {
  const content = JSON.stringify({ sheets: [{ name: "Daten", rows: [{ Name: "x", Wert: 3 }, { Name: "y", Wert: 4 }] }, { name: "Summe", rows: [["Summe"], ["=SUM(Daten!B2:B3)"]] }] });
  const { file } = await build({ format: "xlsx", title: "Zahlen", content });
  assert.equal(file.mimeType, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const z = entries(file.buffer);
  assert.match(z["xl/workbook.xml"], /name="Daten".*name="Summe"/);
  assert.match(z["xl/worksheets/sheet1.xml"], /<v>3<\/v>/);
  assert.match(z["xl/worksheets/sheet2.xml"], /<f>SUM\(Daten!B2:B3\)<\/f>/);
});

test("refuses without verified Smart Files context or with invalid input", async () => {
  await assert.rejects(build({ format: "docx", title: "x", content: "y" }, { available: false }));
  await assert.rejects(build({ format: "pptx", title: "x", content: "y" }));
  await assert.rejects(build({ format: "docx", title: "", content: "y" }));
  await assert.rejects(build({ format: "xlsx", title: "x", content: "kein json" }));
});

test("the tool runs only through the gate and Context Access, which adds the Smart Files context", () => {
  const v = node(tools, "Office_File_Create").parameters.workflowInputs.value;
  assert.equal(v.target, "{{WORKFLOW:Agent Tools - Context Access}}");
  assert.equal(v.effect, "internal");
  assert.equal(office.settings.callerIds, "{{WORKFLOW:Agent Tools - Context Access}}");
  assert.equal(access.settings.callerIds, "{{WORKFLOW:Agent Tools}},{{WORKFLOW:Autonomy Gate}}");
  const defs = node(access, "Configuration").parameters.jsCode.match(/const defs=(\{.*?\}\}\});/)[1];
  assert.deepEqual(Object.keys(JSON.parse(defs)), ["Office_File_Create"]);
  assert.equal(JSON.parse(defs).Office_File_Create.workflowId, "{{WORKFLOW:Office File Create}}");
  assert.match(node(access, "Prepare Authorized Tool Input").parameters.jsCode, /case 'Office_File_Create':.*p\.fileContext=JSON\.stringify\(s\)/);
  assert.ok(JSON.parse(install.config["MCP Context Tools"]).includes("Office_File_Create"));
  assert.match(install.config["Smart Files Caller IDs 1"], /\{\{WORKFLOW:Office File Create\}\}/);
});
