import { cache } from "react";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { readPersonnelRows } from "@/lib/personnel-metadata";
import { dashboardDirectory } from "@/lib/dashboard-data";
import { projectPortraits, projectJobTitles, projectPublicSummaries, type DashboardAgent } from "@/lib/dashboard-portrait-policy";
export type { DashboardAgent } from "@/lib/dashboard-portrait-policy";

// Server-only projection: the admin personnel API remains admin-only.
// Do not forward personnel data, credentials or other agents' profiles to the browser.
export const dashboardVisualDirectory = cache(async (userId: string, role: string | null | undefined) => {
  const directory = await dashboardDirectory(userId, role);
  if (directory.status !== "ready" || !directory.agents.length) return directory as typeof directory & {agents: DashboardAgent[]};
  try {
    const config = readWorkforceConfig();
    if (!config) return directory;
    const rows=await readPersonnelRows(config);
    return {...directory, agents: projectPublicSummaries(projectJobTitles(projectPortraits(directory.agents, rows), rows), rows)};
  } catch { return directory; }
});
