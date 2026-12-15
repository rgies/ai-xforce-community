// Plugin-Werkzeuge im Kern-Workflow Agent Tools: Ein Kern-Update übernimmt alle Werkzeuge aus der
// Vorlage und behält zusätzlich nur die Werkzeugknoten installierter Plugins (Tabelle Plugins,
// state.tools). Frühere Kernwerkzeuge verschwinden weiterhin; fremde Knoten werden nicht erhalten. Ein Namenskonflikt bricht ab.

/** Werkzeugnamen aller installierten Plugins aus den Zeilen der Tabelle Plugins. */
export function pluginToolNames(rows) {
  const names = new Set();
  for (const r of rows ?? []) {
    let s; try { s = typeof r.state === "string" ? JSON.parse(r.state) : r.state; } catch { continue; }
    for (const t of Array.isArray(s?.tools) ? s.tools : []) if (typeof t === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(t)) names.add(t);
  }
  return names;
}

/** Vorlage plus Live-Knoten der Plugin-Werkzeuge (mit ihren ai_tool-Verbindungen zum MCP-Trigger). */
export function keepPluginTools(wf, live, names) {
  const trigger = wf.nodes.find((n) => /mcpTrigger/.test(n.type));
  if (!trigger || !live?.nodes || !names?.size) return wf;
  const tplNames = new Set(wf.nodes.map((n) => n.name));
  // Ein Kernwerkzeug darf keinen Namen eines installierten Plugin-Werkzeugs übernehmen: Freigaben in den Personalakten gälten sonst still für das Kernwerkzeug.
  const clash = [...names].filter((n) => tplNames.has(n));
  if (clash.length) throw new Error(`Kern-Update abgebrochen: ${clash.join(", ")} ist zugleich Kern- und Plugin-Werkzeug. Plugin entfernen oder das Kernwerkzeug umbenennen.`);
  const kept = live.nodes.filter((n) => names.has(n.name) && !tplNames.has(n.name) && /toolWorkflow$/.test(n.type)).map(({ id, webhookId, ...n }) => n);
  if (!kept.length) return wf;
  const connections = structuredClone(wf.connections ?? {});
  for (const n of kept) connections[n.name] = { ai_tool: [[{ node: trigger.name, type: "ai_tool", index: 0 }]] };
  return { ...wf, nodes: [...wf.nodes, ...kept], connections };
}

/** Konfigurationswerte, die Plugins über `requires` nutzen dürfen: nur Adressen, keine Geheimnisse. */
export const PLUGIN_CONFIG_KEYS = ["n8n API Base URL", "Internal n8n URL", "Public n8n URL"];

/** Zeilen der Tabelle Core Registry: Schlüssel der Kernplatzhalter → n8n-ID bzw. freigegebener Konfigurationswert. */
export function registryRows(ctx, config = {}) {
  const rows = [];
  for (const key of PLUGIN_CONFIG_KEYS) if (typeof config[key] === "string" && config[key]) rows.push({ key: `CONFIG:${key}`, kind: "CONFIG", refId: config[key] });
  for (const [kind, map] of [["TABLE", ctx.tables], ["WORKFLOW", ctx.workflows], ["CREDENTIAL", ctx.credentials]])
    for (const [key, refId] of Object.entries(map ?? {})) if (refId) rows.push({ key: `${kind}:${key}`, kind, refId: String(refId) });
  return rows.sort((a, b) => a.key.localeCompare(b.key));
}
