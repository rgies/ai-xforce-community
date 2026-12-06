export const PROMPT_KEYS = ["master","brain.extraction","brain.ingestion","brain.initialData"] as const;
export type PromptKey = typeof PROMPT_KEYS[number];
export const isPromptKey = (v: unknown): v is PromptKey => typeof v === "string" && PROMPT_KEYS.some(k => k === v);
export type OperationalPrompt = { promptKey: string; version: string; content: string; supportedKeys?: PromptKey[] };
export const MAX_PROMPT_LENGTH = 100000;
export const validVersion = (v: unknown): v is string => typeof v === "string" && /^\d{1,8}\.\d{1,8}$/.test(v);
export const validContent = (v: unknown): v is string => typeof v === "string" && !!v.trim() && v.length <= MAX_PROMPT_LENGTH;
export function nextPromptVersion(versions: string[]): string {
  const all = versions.filter(validVersion).map(v => v.split(".").map(Number));
  all.sort((a,b) => b[0]-a[0] || b[1]-a[1]);
  const [major,minor] = all[0] || [1,0];
  const next = String(major) + "." + String(minor+1);
  if (!validVersion(next)) throw new Error("Versionsgrenze erreicht.");
  return next;
}
export function versionMasterContent(content: string, version: string): string {
  if (!validContent(content) || !validVersion(version)) throw new Error("Ungültiger Prompt.");
  const pattern = /<master_prompt_version>[\s\S]*?<\/master_prompt_version>/gi;
  const tags = content.match(pattern) || [];
  if (tags.length > 1) throw new Error("Mehrere Master-Prompt-Versionstags.");
  const tag = "<master_prompt_version>" + version + "</master_prompt_version>";
  const result = tags.length ? content.replace(pattern, tag) : tag + "\n" + content;
  if (!validContent(result)) throw new Error("Prompt zu lang.");
  return result;
}

export function versionPromptContent(key: PromptKey, content: string, version: string): string {
  if (!isPromptKey(key) || !validContent(content) || !validVersion(version)) throw new Error("Ungültiger Prompt.");
  return key === "master" ? versionMasterContent(content, version) : content;
}
