import type { WorkforceConfig } from "@/lib/workforce-config";
import { isPromptKey, type OperationalPrompt, type PromptKey } from "@/lib/prompt-model";

export class PromptGatewayError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function createPromptGateway(config: WorkforceConfig, key: PromptKey = "master") {
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw new PromptGatewayError(409,"Ungültige Verzeichnis-URL.");
  url.pathname = url.pathname.slice(0,-"/directory".length) + "/prompts";
  async function request(body: object): Promise<OperationalPrompt> {
    let res: Response;
    try {
      res = await fetch(url, {method:"POST",headers:{"X-Internal-Token":config.headerToken,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
    } catch { throw new PromptGatewayError(502,"Prompt-API nicht erreichbar; bei Veröffentlichung bitte neu laden."); }
    if (!res.ok) throw new PromptGatewayError(res.status === 409 ? 409 : 502,res.status === 409 ? "Prompt geändert oder Tabelle nicht eindeutig. Bitte neu laden." : "Prompt-API meldet HTTP " + res.status + ".");
    const data = await res.json() as Partial<OperationalPrompt>;
    if (data.promptKey !== key || typeof data.version !== "string" || !/^\d{1,8}\.\d{1,8}$/.test(data.version) || typeof data.content !== "string" || !data.content.trim() || data.content.length > 100000) throw new PromptGatewayError(502,"Ungültige Antwort der Prompt-API.");
    const supportedKeys = Array.isArray(data.supportedKeys) ? [...new Set(data.supportedKeys.filter(isPromptKey))] : [key];
    if (!supportedKeys.includes(key)) supportedKeys.push(key);
    return {promptKey:data.promptKey,version:data.version,content:data.content,supportedKeys};
  }
  return {
    read: () => request({action:"read",promptKey:key}),
    publish: (expected: OperationalPrompt, next: OperationalPrompt) => {
      if (expected.promptKey !== key || next.promptKey !== key) throw new PromptGatewayError(409,"Prompt-Auswahl geändert. Bitte neu laden.");
      return request({action:"publish",promptKey:key,expectedVersion:expected.version,expectedContent:expected.content,version:next.version,content:next.content});
    },
  };
}
