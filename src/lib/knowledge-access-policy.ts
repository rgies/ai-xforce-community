/** Human portal access only; never used by agent execution or n8n tool permissions. */
export const knowledgeLevels = ["none", "reader", "editor", "manager"] as const;
export type KnowledgeAccess = typeof knowledgeLevels[number];
export function parseKnowledgeAccess(value: unknown): KnowledgeAccess | null {
  return typeof value === "string" && knowledgeLevels.some(level => level === value) ? value as KnowledgeAccess : null;
}
export function canAccessKnowledge(level: KnowledgeAccess, action: string): boolean {
  const minimum = ["ask", "graph", "search", "get"].includes(action) ? 1 :
    ["plan", "capture", "revise"].includes(action) ? 2 :
    ["archive", "restore", "history"].includes(action) ? 3 : 4;
  return knowledgeLevels.indexOf(level) >= minimum;
}
