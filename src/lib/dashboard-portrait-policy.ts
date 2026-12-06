import type { WorkforceAgent } from "@/lib/workforce-gateway";
export type DashboardAgent = WorkforceAgent & { image?: string; jobTitle?: string; summary?: string };

// Only display raster images, and never fetch arbitrary profile URLs on the server.
export function safePortrait(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (value.length <= 2048) {
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && !url.username && !url.password) return url.href;
    } catch { /* try a raster data URL below */ }
  }
  if (value.length <= 350_000 && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value)) return value;
  return undefined;
}

function projectProfileField(agents: WorkforceAgent[], rows: unknown[], field: "image" | "jobTitle" | "summary", validate: (value: unknown) => string | undefined) {
  const permitted = new Set(agents.map(a => a.id));
  const values = new Map<string, string>();
  const seen = new Set<string>();
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    let row: { workflowId?: unknown; profile?: { image?: unknown; jobTitle?: unknown; summary?: unknown } };
    try {
      const outer = raw as { profile?: unknown };
      const decoded = typeof outer.profile === "string" ? JSON.parse(outer.profile) : raw;
      if (!decoded || typeof decoded !== "object") continue;
      row = decoded;
    } catch { continue; }
    if (typeof row.workflowId !== "string" || !permitted.has(row.workflowId)) continue;
    if (seen.has(row.workflowId)) { values.delete(row.workflowId); continue; }
    seen.add(row.workflowId);
    const value = validate(row.profile?.[field]);
    if (value) values.set(row.workflowId, value);
  }
  return values;
}


export function projectPortraits(agents: WorkforceAgent[], rows: unknown[]): DashboardAgent[] {
  const values = projectProfileField(agents, rows, "image", safePortrait);
  return agents.map(a => ({ ...a, image: values.get(a.id) }));
}

export function projectJobTitles<T extends WorkforceAgent>(agents: T[], rows: unknown[]): (T & { jobTitle?: string })[] {
  const values = projectProfileField(agents, rows, "jobTitle", value => {
    if (typeof value !== "string") return undefined;
    const title = value.trim();
    return title.length && title.length <= 200 ? title : undefined;
  });
  return agents.map(a => ({ ...a, jobTitle: values.get(a.id) }));
}

/** Only the existing profile summary is public to granted portal users; never project instructions or tool configuration. */
export function projectPublicSummaries<T extends WorkforceAgent>(agents:T[], rows:unknown[]): (T & {summary?:string})[] {
  const values=projectProfileField(agents,rows,"summary",value=>{
    if(typeof value!=="string")return undefined;
    const trimmed=value.trim();
    return trimmed.length&&trimmed.length<=4000?trimmed:undefined;
  });
  return agents.map(a=>({...a,summary:values.get(a.id)}));
}
