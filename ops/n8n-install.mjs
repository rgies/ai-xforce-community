#!/usr/bin/env node
// Installs or updates the AI-XForce core workflows in an n8n instance through the
// n8n public API. Idempotent: IDs and generated secrets are kept in a state file,
// so a second run updates the same tables, credentials and workflows.
//
// usage: node ops/n8n-install.mjs <instance.json> [--state <state.json>] [--dry-run]
//
// instance.json (see n8n/install/instance.example.json):
//   n8nApiUrl, n8nApiKey, publicN8nUrl, internalN8nUrl, companyName,
//   companyDescription, teamMission, ownerEmail, openAiApiKey, geminiApiKey?, anthropicApiKey?,
//   postgres {host, port, database, user, password}, starterAgent? {...}
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, chmodSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { keepPluginTools, pluginToolNames, registryRows, PLUGIN_CONFIG_KEYS } from "./n8n/plugin-tools.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const instancePath = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--state");
if (!instancePath) {
  console.error("usage: node ops/n8n-install.mjs <instance.json> [--state <state.json>] [--dry-run]");
  process.exit(2);
}
const dryRun = flag("--dry-run");
const inst = JSON.parse(readFileSync(instancePath, "utf8"));
const statePath = opt("--state") || instancePath.replace(/\.json$/, "") + ".state.json";
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : {};
for (const k of ["tables", "credentials", "workflows", "secrets", "config"]) state[k] ??= {};
const knownTables = { ...state.tables }; // dry-run: real table IDs from the previous run

const manifest = JSON.parse(readFileSync(join(root, "n8n/install/install.json"), "utf8"));
const seed = JSON.parse(readFileSync(join(root, "n8n/seed/data-tables.json"), "utf8"));

const need = ["n8nApiUrl", "n8nApiKey", "publicN8nUrl", "internalN8nUrl", "companyName", "ownerEmail", "openAiApiKey", "postgres"];
for (const k of need) if (!inst[k]) fail(`instance.json: ${k} fehlt`);

function fail(msg) { console.error("FEHLER: " + msg); process.exit(1); }
function log(msg) { console.log(msg); }
function saveState() {
  if (dryRun) return;
  writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n");
  chmodSync(statePath, 0o600);
}
const secret = (key, make) => (state.secrets[key] ??= make());
const token = () => randomBytes(32).toString("base64url");

// ---------- n8n public API ----------
const apiBase = inst.n8nApiUrl.replace(/\/$/, "") + "/api/v1";
async function api(method, path, body, { allow404 = false } = {}) {
  if (dryRun && method !== "GET") { log(`  [dry-run] ${method} ${path}`); return { id: "dry-" + randomUUID().slice(0, 8) }; }
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(apiBase + path, {
      method,
      headers: { "X-N8N-API-KEY": inst.n8nApiKey, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 404 && allow404) return null;
    const text = await res.text();
    if (res.ok) return text ? JSON.parse(text) : {};
    if (attempt < 3 && (res.status >= 500 || res.status === 429)) { await sleep(1500 * attempt); continue; }
    throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 600)}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function listAll(path) {
  const out = [];
  let cursor;
  do {
    const sep = path.includes("?") ? "&" : "?";
    const page = await api("GET", path + (cursor ? `${sep}cursor=${encodeURIComponent(cursor)}` : ""));
    out.push(...(page.data ?? []));
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

// ---------- configuration values ----------
function buildConfig() {
  const c = {
    "Public n8n URL": inst.publicN8nUrl.replace(/\/$/, ""),
    "Internal n8n URL": inst.internalN8nUrl.replace(/\/$/, ""),
    "Company Name": inst.companyName,
    "Company Description": inst.companyDescription ?? "",
    "Team Mission": inst.teamMission ?? `Wir unterstützen ${inst.companyName} mit einer zuverlässigen hybriden Zusammenarbeit von Menschen und KI-Mitarbeitern.`,
    "Owner Email Aliases": inst.ownerEmail.toLowerCase(),
    "Owner Phone Aliases": "",
    "Owner Person ID": "owner",
    "Default Model": inst.defaultModel ?? manifest.models.default,
    "Allowed Models": JSON.stringify(inst.allowedModels ?? manifest.models.allowed),
    "Model Descriptions": JSON.stringify(inst.modelDescriptions ?? manifest.models.descriptions),
    "MCP Path Tools": state.config["MCP Path Tools"] ?? randomUUID(),
    "MCP Path Skills": state.config["MCP Path Skills"] ?? randomUUID(),
    "MCP Path Stakeholder": state.config["MCP Path Stakeholder"] ?? randomUUID(),
    "MCP Path Experts": state.config["MCP Path Experts"] ?? randomUUID(),
    "Email Sender": inst.emailSender ?? "",
    "Owner Email": String(inst.ownerEmail ?? "").trim().toLowerCase(),
  };
  Object.assign(c, manifest.config);           // fixed neutral values (may contain placeholders)
  Object.assign(c, inst.config ?? {});          // explicit per-instance overrides
  state.config = c;
  return c;
}

const PH = /\{\{(TABLE|WORKFLOW|CREDENTIAL|CONFIG|FILE):([^{}]+)\}\}/g;
function renderString(s, ctx, depth = 0) {
  return s.replace(PH, (_, kind, name) => {
    let v;
    if (kind === "TABLE") v = ctx.tables[name];
    else if (kind === "WORKFLOW") v = ctx.workflows[name];
    else if (kind === "CREDENTIAL") v = ctx.credentials[name];
    else if (kind === "CONFIG") v = ctx.config[name];
    else if (kind === "FILE") v = readFileSync(join(root, "n8n/seed", name), "utf8");
    if (v === undefined) throw new Error(`Platzhalter ohne Wert: ${kind}:${name}`);
    v = String(v);
    return depth < 3 && PH.test(v) ? (PH.lastIndex = 0, renderString(v, ctx, depth + 1)) : v;
  });
}
function render(v, ctx) {
  if (typeof v === "string") return renderString(v, ctx);
  if (Array.isArray(v)) return v.map((x) => render(x, ctx));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, render(x, ctx)]));
  return v;
}

// ---------- steps ----------
// Display names differing from "AI-XForce <key>". The key stays (placeholders, state, core export).
// `previous` is renamed once on update; a name the user chose stays untouched.
const credentialLabels = {
  "OpenAI Admin": { name: "AI-XForce OpenAI Admin (Kosten, Read only)", previous: "AI-XForce OpenAI Admin" },
};
async function renameCredential(id, { name, previous }) {
  if (dryRun) return;
  try {
    const current = await api("GET", `/credentials/${id}`, undefined, { allow404: true });
    if (current?.name !== previous) return;
    await api("PATCH", `/credentials/${id}`, { name }); // without data: n8n keeps the stored secret
    log(`  ~ ${previous} -> ${name}`);
  } catch (e) { log(`  Hinweis: ${previous} nicht umbenannt (${e.message.slice(0, 160)})`); }
}
async function ensureCredentials(ctx) {
  log("Credentials");
  const pg = inst.postgres;
  const mcpHeader = manifest.mcpHeaderName;
  const values = {
    portalToken: secret("portalToken", token),
    agentToken: secret("agentToken", token),
    mcpToken: secret("mcpToken", token),
  };
  const defs = {
    "Portal PostgreSQL": { type: "postgres", data: { host: pg.host, port: Number(pg.port ?? 5432), database: pg.database, user: pg.user, password: pg.password, ssl: pg.ssl ?? "disable", allowUnauthorizedCerts: false, sshTunnel: false } },
    "OpenAI": { type: "openAiApi", data: { apiKey: inst.openAiApiKey, ...(inst.openAiBaseUrl ? { url: inst.openAiBaseUrl } : {}) } },
    "SMTP": { type: "smtp", data: { user: "", password: "", host: "smtp.not-configured.invalid", port: 587, secure: false } },
    "OpenAI Admin": { type: "httpHeaderAuth", data: { name: "Authorization", value: "Bearer " + (inst.openAiAdminKey || "not-configured") } },
    "Google Gemini": { type: "googlePalmApi", data: { host: "https://generativelanguage.googleapis.com", apiKey: inst.geminiApiKey || "not-configured" } },
    "Anthropic": { type: "anthropicApi", data: { apiKey: inst.anthropicApiKey || "not-configured", url: "https://api.anthropic.com" } },
    "Portal Header Auth": { type: "httpHeaderAuth", data: { name: "X-Internal-Token", value: values.portalToken } },
    "Internal Agent Webhook Auth": { type: "httpHeaderAuth", data: { name: "X-Internal-Token", value: values.agentToken } },
    "MCP Server Auth": { type: "httpHeaderAuth", data: { name: mcpHeader, value: values.mcpToken } },
    "Internal MCP Auth": { type: "httpMultipleHeadersAuth", data: { headers: { values: [{ name: mcpHeader, value: values.mcpToken }, ...manifest.mcpContextHeaders] } } },
    "n8n API": { type: "n8nApi", data: { apiKey: inst.n8nApiKey, baseUrl: ctx.config["Internal n8n URL"] + "/api/v1" } },
    "n8n API - XForce Management": { type: "n8nApi", data: { apiKey: inst.n8nApiKey, baseUrl: ctx.config["Internal n8n URL"] + "/api/v1" } },
  };
  for (const [key, def] of Object.entries(defs)) {
    const label = credentialLabels[key];
    if (state.credentials[key]) { ctx.credentials[key] = state.credentials[key]; if (label) await renameCredential(state.credentials[key], label); continue; }
    const name = label?.name ?? `AI-XForce ${key}`;
    const res = await api("POST", "/credentials", { name, type: def.type, data: def.data });
    state.credentials[key] = ctx.credentials[key] = res.id;
    log(`  + ${name} (${res.id})`);
    saveState();
  }
}

async function ensureTables(ctx) {
  log("Datentabellen");
  const existing = dryRun ? [] : await listAll("/data-tables?limit=250");
  const added = [];
  for (const t of seed.tables) {
    let id = state.tables[t.key];
    const found = existing.find((x) => x.id === id) ?? existing.find((x) => x.name === t.name);
    if (found) {
      id = found.id;
      // Updates add new seed columns to existing tables; existing columns and rows stay untouched.
      const have = dryRun ? [] : (await api("GET", `/data-tables/${id}/columns`)).map((c) => c.name);
      for (const c of t.columns.filter((c) => !dryRun && !have.includes(c.name))) {
        await api("POST", `/data-tables/${id}/columns`, { name: c.name, type: c.type });
        log(`  + ${t.name}.${c.name}`);
        added.push(`${t.key}.${c.name}`);
      }
    } else {
      id = (await api("POST", "/data-tables", { name: t.name, columns: t.columns })).id;
      log(`  + ${t.name} (${id})`);
    }
    state.tables[t.key] = ctx.tables[t.key] = id;
    saveState();
  }
  await migratePersonnelProfiles(ctx);
  if (added.includes("Personnel.autonomy")) await keepExistingAutonomy(ctx);
  await keepInternalSender(ctx);
  await moveAuthservIds(ctx);
  // Seed rows: tables with a seedKey get every missing key; others only when empty.
  for (const t of seed.tables) {
    if (!t.rows.length) continue;
    const id = ctx.tables[t.key];
    const existing = dryRun ? [] : await listAll(`/data-tables/${id}/rows?limit=250`);
    const rows = t.seedKey
      ? t.rows.filter((r) => !existing.some((e) => e[t.seedKey] === r[t.seedKey]))
      : existing.length ? [] : t.rows;
    if (!rows.length) continue;
    await api("POST", `/data-tables/${id}/rows`, { data: render(rows, ctx), returnType: "count" });
    log(`  ~ ${t.name}: ${rows.length} Startzeile(n)`);
  }
}

// Personalakte: profile.whatsapp heißt phone, neues Feld mission. Idempotent; nur betroffene Zeilen.
async function migratePersonnelProfiles(ctx) {
  if (dryRun) return;
  const id = ctx.tables.Personnel;
  for (const r of await listAll(`/data-tables/${id}/rows?limit=250`)) {
    let p;
    try { p = JSON.parse(r.profile); } catch { continue; }
    if (!p || typeof p !== "object" || Array.isArray(p) || (!Object.hasOwn(p, "whatsapp") && Object.hasOwn(p, "phone") && Object.hasOwn(p, "mission"))) continue;
    const { whatsapp, ...rest } = p;
    const next = { ...rest, phone: rest.phone ?? whatsapp ?? "", mission: rest.mission ?? "" };
    await api("PATCH", `/data-tables/${id}/rows/update`, { filter: { type: "and", filters: [{ columnName: "id", condition: "eq", value: r.id }, { columnName: "profile", condition: "eq", value: r.profile }] }, data: { profile: JSON.stringify(next) } });
    log(`  ~ Personnel ${r.memberId}: Profil auf phone/mission umgestellt`);
  }
}

// Autonomiestufen: KI-Mitarbeiter, die es vor der Einführung schon gab, behalten ihr bisheriges
// Verhalten (Stufe 4: intern frei, Außenwirkung mit Freigabe). Läuft nur in dem Update, das die
// Spalte anlegt; neue Mitarbeiter starten ohne Eintrag auf der Standardstufe des Gates (2).
async function keepExistingAutonomy(ctx) {
  const id = ctx.tables.Personnel;
  const rows = (await listAll(`/data-tables/${id}/rows?limit=250`)).filter((r) => r.autonomy === null || r.autonomy === undefined);
  for (const r of rows) await api("PATCH", `/data-tables/${id}/rows/update`, { filter: { type: "and", filters: [{ columnName: "id", condition: "eq", value: r.id }] }, data: { autonomy: 4 } });
  if (rows.length) log(`  ~ Personnel: ${rows.length} bestehende(r) KI-Mitarbeiter auf Autonomiestufe 4`);
}

// Der frühere Freigabeempfänger (Email Settings.approvalRecipient, ausgemustert) galt ohne Eintrag als interner
// Absender. Damit er KI-Mitarbeiter weiter per E-Mail beauftragen darf, steht er jetzt in der Whitelist.
// Läuft nur, solange die alte Spalte noch gefüllt ist; vorhandene Einträge bleiben unverändert.
async function keepInternalSender(ctx) {
  if (dryRun) return;
  const old = await listAll(`/data-tables/${ctx.tables["Email Settings"]}/rows?limit=250`);
  const pattern = old.length === 1 ? String(old[0].approvalRecipient ?? "").trim().toLowerCase() : "";
  if (!/^[^@\s]+@[^@\s]+$/.test(pattern)) return;
  const id = ctx.tables["Email Allowlist"];
  if ((await listAll(`/data-tables/${id}/rows?limit=250`)).some((r) => String(r.pattern).toLowerCase() === pattern)) return;
  await api("POST", `/data-tables/${id}/rows`, { data: [{ pattern, kind: "internal", use: "both", note: "Früherer Freigabeempfänger" }], returnType: "count" });
  log("  ~ Email Allowlist: früherer Freigabeempfänger als intern übernommen");
}

// Die authserv-id des Mailservers stand beim E-Mail-Auslöser (Agent Triggers.settings) und gehört jetzt zum
// E-Mail-Konto. Füllt nur leere Konten und läuft vor den neuen Workflows, damit keine Mail ungeprüft bleibt.
async function moveAuthservIds(ctx) {
  if (dryRun) return;
  const id = ctx.tables["Email Accounts"];
  const accounts = await listAll(`/data-tables/${id}/rows?limit=250`);
  for (const t of await listAll(`/data-tables/${ctx.tables["Agent Triggers"]}/rows?limit=250`)) {
    let value = "";
    try { value = String(JSON.parse(t.settings || "{}")?.authservId ?? "").trim().toLowerCase(); } catch { continue; }
    const a = accounts.find((r) => r.memberId === t.memberId);
    if (t.type !== "email" || !/^[a-z0-9.-]{1,253}$/.test(value) || !a || a.imapAuthservId) continue;
    await api("PATCH", `/data-tables/${id}/rows/update`, { filter: { type: "and", filters: [{ columnName: "id", condition: "eq", value: a.id }] }, data: { imapAuthservId: value } });
    log(`  ~ Email Accounts ${a.memberId}: authserv-id vom Auslöser übernommen`);
  }
}

// Katalog-Werkzeuge (2026-12-23): Company Brain ist kein festes Runtime-Werkzeug mehr, `Reminders` heißt
// `Reminder_Manage`. Bestehende KI-Mitarbeiter der Runtime behalten ihren Umfang. Erkannt wird der alte Stand
// an der noch installierten Runtime (vor dem Schreiben), gemerkt bis zur Umstellung; danach bleibt eine Abwahl
// im Portal bei späteren Updates erhalten. `Email_Reply` entfällt: E-Mails laufen über die Grundfähigkeit `Email_Send`.
async function noteFixedBrainTools(ctx) {
  if (dryRun || state.grantBrainTools) return;
  const live = await api("GET", `/workflows/${ctx.workflows["Agent Master Runtime"]}`);
  if ((live.nodes ?? []).some((n) => n.name === "Company Brain Ask")) { state.grantBrainTools = true; saveState(); }
}
async function migrateCatalogTools(ctx) {
  if (dryRun) return;
  const id = ctx.tables.Personnel;
  for (const r of await listAll(`/data-tables/${id}/rows?limit=250`)) {
    let tools;
    try { tools = JSON.parse(r.tools); } catch { continue; }
    if (!Array.isArray(tools)) continue;
    const runtime = r.workflowId === `runtime-${r.memberId}` || r.workflowId === ctx.workflows["Agent Master Runtime"];
    const next = [...new Set([...tools.filter((t) => t !== "Email_Reply").map((t) => (t === "Reminders" ? "Reminder_Manage" : t)), ...(state.grantBrainTools && runtime ? ["Company_Brain_Ask", "Company_Brain_Capture"] : [])])].sort();
    if (next.length === tools.length && next.every((t) => tools.includes(t))) continue;
    await api("PATCH", `/data-tables/${id}/rows/update`, { filter: { type: "and", filters: [{ columnName: "id", condition: "eq", value: r.id }, { columnName: "tools", condition: "eq", value: r.tools }] }, data: { tools: JSON.stringify(next) } });
    log(`  ~ Personnel ${r.memberId}: Werkzeuge auf den Katalog umgestellt`);
  }
  if (state.grantBrainTools) { delete state.grantBrainTools; saveState(); }
}

// Seed tables may name retiredColumns. They are dropped only after the new workflows are
// published, so no old workflow runs against a missing column. Idempotent.
async function dropRetiredColumns(ctx) {
  const tables = seed.tables.filter((t) => t.retiredColumns?.length);
  if (tables.length) log("Ausgemusterte Spalten");
  for (const t of tables) {
    const id = dryRun ? knownTables[t.key] : ctx.tables[t.key];
    if (!id) { log(`  [dry-run] ${t.name}: ${t.retiredColumns.join(", ")} entfernen, falls vorhanden`); continue; }
    for (const c of (await api("GET", `/data-tables/${id}/columns`)).filter((c) => t.retiredColumns.includes(c.name))) {
      await api("DELETE", `/data-tables/${id}/columns/${c.id}`);
      log(`  - ${t.name}.${c.name}`);
    }
  }
}

function loadTemplates() {
  return manifest.workflows.map((w) => ({ ...w, tpl: JSON.parse(readFileSync(join(root, "n8n/workflows", w.slug + ".json"), "utf8")) }));
}

async function ensureWorkflowIds(ctx, templates) {
  log("Workflows anlegen");
  const existing = dryRun ? [] : await listAll("/workflows?limit=250");
  for (const w of templates) {
    let id = state.workflows[w.key];
    if (!existing.some((x) => x.id === id)) {
      const byName = existing.filter((x) => x.name === w.tpl.name && !x.isArchived);
      if (byName.length === 1 && !id) id = byName[0].id;
      else {
        id = (await api("POST", "/workflows", { name: w.tpl.name, nodes: [], connections: {}, settings: { executionOrder: "v1" } })).id;
        log(`  + ${w.tpl.name} (${id})`);
      }
    }
    state.workflows[w.key] = ctx.workflows[w.key] = id;
    saveState();
  }
}

const written = new Set();
async function workflowBody(ctx, w) {
  let wf = render(w.tpl, ctx);
  if (w.keepTools === "plugins") {
    // Agent Tools: Werkzeuge kommen aus der Vorlage; erhalten bleiben nur Werkzeuge installierter Plugins.
    if (!dryRun) wf = keepPluginTools(wf, await api("GET", `/workflows/${ctx.workflows[w.key]}`), pluginToolNames(await listAll(`/data-tables/${ctx.tables.Plugins}/rows?limit=250`)));
  } else if (w.keepTools && !dryRun) wf = keepLiveTools(wf, await api("GET", `/workflows/${ctx.workflows[w.key]}`));
  const nodes = wf.nodes.map((n) => ({ id: randomUUID(), ...n, ...(needsWebhookId(n) ? { webhookId: randomUUID() } : {}) }));
  // Templates name the nodes of a canvas group; n8n stores their ids. A group without id (n8n requires one) gets a new id.
  const ids = new Map(nodes.map((n) => [n.name, n.id]));
  const nodeGroups = (wf.nodeGroups ?? []).map(({ nodeNames = [], id, ...g }) => ({ id: id || randomUUID(), ...g, nodeIds: nodeNames.map((n) => ids.get(n)).filter(Boolean) }))
    .filter((g) => g.nodeIds.length);
  return { name: wf.name, ...(wf.description ? { description: wf.description } : {}), nodes, connections: wf.connections, nodeGroups, settings: cleanSettings(wf.settings) };
}
async function putWorkflows(ctx, templates) {
  log("Workflows schreiben");
  for (const w of templates) {
    if (!written.has(w.key)) await putWorkflow(ctx, templates, w);
    log(`  = ${w.tpl.name}`);
  }
}
// n8n republishes an active workflow on PUT and refuses while a referenced sub-workflow or the
// error workflow in its settings is not published yet (e.g. a core workflow that is new in this
// update). Then write and publish that workflow first and retry; at most a few levels deep.
async function putWorkflow(ctx, templates, w, depth = 0) {
  const body = await workflowBody(ctx, w);
  for (;;) {
    try { await api("PUT", `/workflows/${ctx.workflows[w.key]}`, body); break; }
    catch (e) {
      // Node groups are only canvas layout; n8n rejects groups it considers not connected. Keep the workflow, drop the groups.
      if (/Node group .* must form/.test(e.message) && body.nodeGroups?.length) {
        log(`  ! ${w.tpl.name}: Knotengruppen von n8n abgelehnt, ohne Gruppen geschrieben`);
        body.nodeGroups = [];
        continue;
      }
      const id = /references workflow ([A-Za-z0-9]+)\b[\s\S]*?is not published/.exec(e.message)?.[1]
        ?? (/error workflow has no published version/.test(e.message) ? body.settings?.errorWorkflow : undefined);
      const dep = id && templates.find((t) => ctx.workflows[t.key] === id && t !== w);
      if (!dep || dep.activate === false || depth >= 5) throw e;
      if (!written.has(dep.key)) await putWorkflow(ctx, templates, dep, depth + 1);
      await api("POST", `/workflows/${id}/activate`);
      log(`  ✓ ${dep.tpl.name} vorab veröffentlicht (verwendet von ${w.tpl.name})`);
      depth++;
    }
  }
  written.add(w.key);
}
// Register workflows (skills, experts, stakeholders) are maintained through the portal:
// their tools are data. On update keep the live tools of the MCP trigger (with their
// sub-nodes) and take everything else from the template.
function toolSet(wf) {
  const trigger = wf.nodes.find((n) => /mcpTrigger/.test(n.type));
  if (!trigger) return null;
  const into = (target, types) => Object.entries(wf.connections ?? {}).filter(([, outs]) =>
    Object.entries(outs).some(([t, br]) => types(t) && br.some((b) => (b ?? []).some((c) => c.node === target)))).map(([src]) => src);
  const set = new Set(into(trigger.name, (t) => t === "ai_tool"));
  for (let grew = true; grew;) {
    grew = false;
    for (const name of [...set]) for (const s of into(name, (t) => t !== "main")) if (!set.has(s)) { set.add(s); grew = true; }
  }
  return set;
}
function keepLiveTools(wf, live) {
  const liveTools = toolSet(live), tplTools = toolSet(wf);
  if (!liveTools || !tplTools) return wf; // not written yet: install the template as is
  const keep = (n) => !tplTools.has(n.name);
  const nodes = [...wf.nodes.filter(keep), ...live.nodes.filter((n) => liveTools.has(n.name)).map(({ id, webhookId, ...n }) => n)];
  const names = new Set(nodes.map((n) => n.name));
  if (names.size !== nodes.length) fail(`${wf.name}: Werkzeugname kollidiert mit einem Kern-Node.`);
  const connections = {};
  for (const [src, outs] of Object.entries(wf.connections ?? {})) if (!tplTools.has(src)) connections[src] = outs;
  for (const [src, outs] of Object.entries(live.connections ?? {})) if (liveTools.has(src)) connections[src] = outs;
  for (const outs of Object.values(connections)) for (const t of Object.keys(outs)) outs[t] = outs[t].map((b) => (b ?? []).filter((c) => names.has(c.node)));
  return { ...wf, nodes, connections };
}
const needsWebhookId = (n) => /webhook|mcpTrigger|formTrigger|chatTrigger/i.test(n.type);
const SETTINGS = ["saveExecutionProgress", "saveManualExecutions", "saveDataErrorExecution", "saveDataSuccessExecution", "executionTimeout", "errorWorkflow", "timezone", "executionOrder", "callerPolicy", "callerIds", "timeSavedPerExecution", "availableInMCP"];
const cleanSettings = (s = {}) => Object.fromEntries(Object.entries(s).filter(([k]) => SETTINGS.includes(k)));

// Every core workflow carries CORE_TAG (index of the system manual); manifest tags come on top.
const CORE_TAG = "xforce-core";
const tagsOf = (w) => [...new Set([CORE_TAG, ...(w.tags ?? [])])];
async function ensureTags(ctx, templates) {
  const wanted = [...new Set(templates.flatMap(tagsOf))];
  log("Tags");
  const existing = dryRun ? [] : await listAll("/tags?limit=250");
  const ids = {};
  for (const name of wanted) ids[name] = existing.find((t) => t.name === name)?.id ?? (await api("POST", "/tags", { name })).id;
  for (const w of templates) {
    // keep tags an installation added itself
    const current = dryRun ? [] : (await api("GET", `/workflows/${ctx.workflows[w.key]}/tags`)) ?? [];
    const keep = (Array.isArray(current) ? current : []).map((t) => t.id).filter(Boolean);
    const tagIds = [...new Set([...keep, ...tagsOf(w).map((name) => ids[name])])];
    await api("PUT", `/workflows/${ctx.workflows[w.key]}/tags`, tagIds.map((id) => ({ id })));
    log(`  # ${w.tpl.name}: ${tagsOf(w).join(", ")}`);
  }
}

async function activateWorkflows(ctx, templates) {
  log("Workflows veröffentlichen");
  let pending = templates.filter((w) => w.activate !== false);
  for (let round = 1; pending.length && round <= 4; round++) {
    const failed = [];
    for (const w of pending) {
      try { await api("POST", `/workflows/${ctx.workflows[w.key]}/activate`); log(`  ✓ ${w.tpl.name}`); }
      catch (e) { failed.push(w); if (round === 4) log(`  ✗ ${w.tpl.name}: ${e.message}`); }
    }
    pending = failed;
    if (pending.length) await sleep(1500);
  }
  if (pending.length) fail(`${pending.length} Workflow(s) konnten nicht veröffentlicht werden.`);
}

async function runSchema(ctx) {
  log("PostgreSQL-Schema");
  // A temporary webhook workflow runs each schema file with the PostgreSQL credential,
  // so the installer needs no direct database access.
  if (!dryRun) {
    // Remove leftovers of earlier runs whose cleanup did not finish.
    const stale = (await listAll("/workflows?limit=250")).filter((w) => !w.active && /^AI-XForce Setup - .+ \(temporär\)$/.test(w.name));
    for (const w of stale) await api("DELETE", `/workflows/${w.id}`).catch(() => {});
    if (stale.length) log(`  - ${stale.length} alte temporäre Setup-Workflows entfernt`);
  }
  for (const file of manifest.schemaFiles ?? ["postgres.sql"]) await runSqlFile(ctx, file);
}

async function runSqlFile(ctx, file) {
  const path = "xforce-setup-" + randomUUID();
  const sql = readFileSync(join(root, "n8n/seed", file), "utf8");
  const wf = {
    name: `AI-XForce Setup - ${file} (temporär)`,
    nodes: [
      { id: randomUUID(), name: "Setup", type: "n8n-nodes-base.webhook", typeVersion: 2.1, position: [0, 0], webhookId: randomUUID(), parameters: { httpMethod: "POST", path, responseMode: "lastNode", options: {} } },
      { id: randomUUID(), name: "Schema", type: "n8n-nodes-base.postgres", typeVersion: 2.6, position: [240, 0], parameters: { operation: "executeQuery", query: sql, options: {} }, credentials: { postgres: { id: ctx.credentials["Portal PostgreSQL"], name: "AI-XForce Portal PostgreSQL" } } },
    ],
    connections: { Setup: { main: [[{ node: "Schema", type: "main", index: 0 }]] } },
    settings: { executionOrder: "v1" },
  };
  if (dryRun) { log(`  [dry-run] ${file}`); return; }
  const id = (await api("POST", "/workflows", wf)).id;
  try {
    await api("POST", `/workflows/${id}/activate`);
    await sleep(1000);
    const res = await fetch(`${inst.n8nApiUrl.replace(/\/$/, "")}/webhook/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    if (!res.ok) {
      // The webhook only answers "Error in workflow"; the database message is in the execution.
      const body = (await res.text()).slice(0, 400);
      await sleep(500);
      const ex = (await api("GET", `/executions?workflowId=${id}&limit=1&includeData=true`).catch(() => null))?.data?.[0];
      const err = ex?.data?.resultData?.error;
      throw new Error(`Schema ${file}: ${res.status} ${err?.message ? err.message + (err.description ? " – " + err.description : "") : body}`.slice(0, 800));
    }
    log(`  ✓ ${file}`);
  } finally {
    await api("POST", `/workflows/${id}/deactivate`).catch(() => {});
    // n8n answers 409 while the deactivation is still settling; retry briefly.
    for (let i = 1; ; i++) {
      try { await api("DELETE", `/workflows/${id}`); break; }
      catch (e) {
        if (i < 10 && / 409: /.test(e.message)) { await sleep(1000); continue; }
        log(`  ! Temporären Setup-Workflow ${id} bitte manuell löschen: ${e.message}`); break;
      }
    }
  }
}

async function ensureStarterAgent(ctx) {
  const a = inst.starterAgent === false ? null : (inst.starterAgent ?? manifest.starterAgent);
  if (!a || state.starterAgent || dryRun) return;
  const res = await fetch(`${inst.n8nApiUrl.replace(/\/$/, "")}/webhook/ai-xforce/personnel-create`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Internal-Token": state.secrets.portalToken },
    body: JSON.stringify(a),
  });
  const text = await res.text();
  if (res.ok || /bereits vorhanden/.test(text)) {
    state.starterAgent = a.name; saveState(); log(`Startagent: ${a.name}`);
    let memberId; try { memberId = JSON.parse(text)?.record?.memberId; } catch { /* already existed */ }
    if (res.ok && memberId) await grantStarterTools(memberId, inst.starterAgentTools ?? manifest.starterAgentTools ?? []);
  }
  else log(`Hinweis: Startagent nicht angelegt (${res.status}): ${text.slice(0, 300)}`);
}

// Assign tools from the MCP catalog to the new starter agent (same contract as the portal).
async function grantStarterTools(memberId, tools) {
  if (!tools.length) return;
  const url = `${inst.n8nApiUrl.replace(/\/$/, "")}/webhook/ai-xforce/personnel`;
  const headers = { "Content-Type": "application/json", Accept: "application/json", "X-Internal-Token": state.secrets.portalToken };
  try {
    const live = await (await fetch(`${url}?view=capabilities&memberId=${memberId}`, { headers })).json();
    if (live?.policyEditable !== true || !Array.isArray(live.capabilities)) throw new Error("Fähigkeiten nicht bearbeitbar");
    const groups = Object.fromEntries(live.capabilities.map((c) => [c.name, c.selected]));
    const add = tools.filter((t) => live.catalog?.Tools?.includes(t) && !groups.Tools?.includes(t));
    if (!add.length) return;
    const changes = { version: 1, groups: { ...groups, Tools: [...groups.Tools, ...add].sort() } };
    const res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ action: "publishCapabilities", memberId, expectedVersion: live.personnelVersion, expectedWorkflowVersion: live.workflowVersion, expected: { version: 1, groups }, changes }) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || out.ok !== true) throw new Error(`HTTP ${res.status}`);
    log(`  Startagent-Tools: ${add.join(", ")}`);
  } catch (e) { log(`Hinweis: Startagent-Tools nicht zugewiesen (${e.message}); im Portal unter Personal nachholen.`); }
}

// Trigger workflows are copies of a template made by the Triggers API; after writing the templates
// they get the current template under the same id (the installer does not touch them otherwise).
async function syncTriggers() {
  if (dryRun) return;
  const url = `${inst.n8nApiUrl.replace(/\/$/, "")}/webhook/ai-xforce/triggers`;
  const headers = { "Content-Type": "application/json", Accept: "application/json", "X-Internal-Token": state.secrets.portalToken };
  try {
    let res;
    for (let i = 1; ; i++) {   // the webhook may need a moment after publishing
      res = await fetch(url, { method: "POST", headers, body: JSON.stringify({ action: "sync" }) });
      if (res.status !== 404 || i === 5) break;
      await sleep(1500);
    }
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`HTTP ${res.status}${out?.error ? ": " + out.error : ""}`);
    if (out.synced) log(`Auslöser abgeglichen: ${out.synced}`);
    for (const f of out.failed ?? []) log(`  ! Auslöser ${f.id ?? ""}: ${f.error}`);
  } catch (e) { log(`Hinweis: Auslöser nicht abgeglichen (${e.message}); in n8n prüfen.`); }
}

// Core Registry: Schlüssel der Kernplatzhalter → n8n-ID (und drei Adressen), damit Plugins in n8n (ohne
// Installer-Zustand) ihre erlaubten Kernbezüge auflösen können. Nur IDs und Adressen, keine Geheimnisse.
async function writeRegistry(ctx) {
  const id = ctx.tables["Core Registry"];
  if (dryRun || !id) return;
  const existing = new Map((await listAll(`/data-tables/${id}/rows?limit=250`)).map((r) => [r.key, r]));
  let changed = 0;
  const config = Object.fromEntries(PLUGIN_CONFIG_KEYS.map((k) => [k, ctx.config[k] === undefined ? undefined : renderString(String(ctx.config[k]), ctx)]));
  for (const r of registryRows(ctx, config)) {
    const have = existing.get(r.key);
    if (have?.refId === r.refId && have?.kind === r.kind) continue;
    if (have) await api("PATCH", `/data-tables/${id}/rows/update`, { filter: { type: "and", filters: [{ columnName: "key", condition: "eq", value: r.key }] }, data: { kind: r.kind, refId: r.refId } });
    else await api("POST", `/data-tables/${id}/rows`, { data: [r], returnType: "count" });
    changed++;
  }
  log(`Core Registry: ${changed ? changed + " Eintrag/Einträge aktualisiert" : "aktuell"}`);
}

async function main() {
  const ctx = { tables: {}, workflows: {}, credentials: {}, config: buildConfig() };
  saveState();
  const templates = loadTemplates();
  if (!dryRun) await api("GET", "/workflows?limit=1");   // API key check
  await ensureCredentials(ctx);
  await ensureTables(ctx);
  await runSchema(ctx);
  await ensureWorkflowIds(ctx, templates);
  await noteFixedBrainTools(ctx);
  await putWorkflows(ctx, templates);
  await ensureTags(ctx, templates);
  await activateWorkflows(ctx, templates);
  await migrateCatalogTools(ctx);
  await writeRegistry(ctx);
  await dropRetiredColumns(ctx);
  await syncTriggers();
  await ensureStarterAgent(ctx);
  log("\nFertig. Portal-Verbindung (Einstellungen > Workforce):");
  log(`  Webhook-Adresse: ${ctx.config["Internal n8n URL"]}/webhook/ai-xforce/directory`);
  log(`  Header-Token:    in ${statePath} unter secrets.portalToken`);
}

main().catch((e) => fail(e.message));
