import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Führt deliverApprovalOutcomes wirklich aus: Freigabelogik und Dateikandidaten echt, Datenbank und Dateiabruf als Attrappe.
const lib = new URL("../src/lib/", import.meta.url).href;
const source = readFileSync(new URL("../src/lib/inbox-server.ts", import.meta.url), "utf8");
const names = {};
for (const [, list, path] of source.matchAll(/^import \{([^}]*)\} from "@\/lib\/([^"]+)";$/gm))
  names[path] = [...new Set([...(names[path] ?? []), ...list.split(",").map(n => n.trim()).filter(n => n && !n.startsWith("type "))])];

const stubs = {
  "chat-store": `
    export const conversationsBySession = async () => new Map([["a".repeat(40), "chat-1"]]);
    export const addApprovalOutcome = async i => { if (globalThis.log.known.has(i.id)) return null; globalThis.log.known.add(i.id); globalThis.log.messages.push(i); return i.id; };
    export const attachSmartImageResult = async (user, chat, message, file) => { globalThis.log.files.push([user, chat, message, file.assetId]); return true; };
    export const unreadSharedConversations = async () => [];`,
  "smart-file-gateway": `
    export { smartImageCandidates, smartFileScope } from "${lib}smart-file-gateway.ts";
    export const verifySmartImageResult = async (config, scope, assetId) => { globalThis.log.scopes.push(scope); if (assetId.startsWith("c")) throw new Error("fremd"); return { assetId, size: 10 }; };`,
};
const hooks = `
  const lib = ${JSON.stringify(lib)}, stubs = ${JSON.stringify(stubs)}, names = ${JSON.stringify(names)};
  const real = new Set(["approval-policy"]);
  export async function resolve(specifier, context, next) {
    if (!specifier.startsWith("@/lib/")) return next(specifier, context);
    const name = specifier.slice(6);
    if (real.has(name) || !context.parentURL?.endsWith("/inbox-server.ts")) return next(lib + name + ".ts", context);
    return { url: "stub:" + name, shortCircuit: true };
  }
  export async function load(url, context, next) {
    if (!url.startsWith("stub:")) return next(url, context);
    const name = url.slice(5), code = stubs[name] ?? names[name].map(n => /^[A-Z]/.test(n) ? "export class " + n + " extends Error {}" : "export const " + n + " = () => { throw new Error('" + n + "'); };").join("\\n");
    return { format: "module", source: code, shortCircuit: true };
  }`;
const run = body => {
  const script = `
    import { register } from "node:module"; import assert from "node:assert/strict";
    register("data:text/javascript," + encodeURIComponent(${JSON.stringify(hooks)}));
    globalThis.log = { messages: [], files: [], scopes: [], known: new Set() };
    const { deliverApprovalOutcomes, outcomeMessageId } = await import(${JSON.stringify(lib + "inbox-server.ts")});
    const { parseApproval } = await import(${JSON.stringify(lib + "approval-policy.ts")});
    const A = "a0000000-0000-4000-8000-000000000001", B = "b0000000-0000-4000-8000-000000000002", C = "c0000000-0000-4000-8000-000000000003";
    const approval = extra => parseApproval({ id: 29, status: "rejected", tool: "Blog_Publish", effect: "external", agentName: "Mia", requestedByMe: true,
      createdAt: "2026-12-17T10:00:00Z", decidedAt: "2026-12-17T10:05:00Z", origin: { session: "a".repeat(40), agentId: "runtime-3", teamId: "global" }, ...extra });
    const deliver = a => deliverApprovalOutcomes({ id: "user-1", name: "Test" }, {}, [a]);
    ${body}`;
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", script], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
};

test("files named in the reply after a rejected approval are attached to that reply, once and in the conversation scope", () => run(`
  const a = approval({ followup: { status: "done", reply: "Neues Bild: asset:" + A + ", fremd: asset:" + C } }), reply = outcomeMessageId("29:followup");
  assert.equal(await deliver(a), 2);
  assert.deepEqual(log.files, [["user-1", "chat-1", reply, A]]);
  assert.deepEqual(log.messages.map(m => m.id), [outcomeMessageId(29), reply]);
  assert.ok(log.scopes.length === 2 && log.scopes.every(s => JSON.stringify(s) === JSON.stringify(log.scopes[0])));
  assert.equal(await deliver(a), 0);
  assert.equal(log.files.length, 1);
`));

test("result files stay on the outcome message, reply files on a reply that arrives later", () => run(`
  const done = { status: "executed", executedAt: "2026-12-17T10:06:00Z", result: { file: "asset:" + A } };
  assert.equal(await deliver(approval({ ...done, followup: { status: "running" } })), 1);
  assert.deepEqual(log.files, [["user-1", "chat-1", outcomeMessageId(29), A]]);
  assert.equal(await deliver(approval({ ...done, followup: { status: "done", reply: "Fertig: asset:" + B } })), 1);
  assert.deepEqual(log.files[1], ["user-1", "chat-1", outcomeMessageId("29:followup"), B]);
  assert.equal(log.files.length, 2);
`));
