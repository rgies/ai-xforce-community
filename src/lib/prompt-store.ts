import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { portalDataPool } from "@/lib/chat-store";
import type { OperationalPrompt, PromptKey } from "@/lib/prompt-model";
import { nextPromptVersion, versionPromptContent } from "@/lib/prompt-model";
import { createPromptGateway, PromptGatewayError } from "@/lib/prompt-gateway";
import type { WorkforceConfig } from "@/lib/workforce-config";

export type PromptHistory = OperationalPrompt & { id: string; status: "draft"|"pending"|"published"|"observed"|"uncertain"; changeNote: string; changedBy: string; createdAt: string };
const fields = 'id, prompt_key AS "promptKey", version, content, status, change_note AS "changeNote", changed_by AS "changedBy", created_at AS "createdAt"';
let ready: Promise<void> | null = null;
export async function ensurePromptSchema() {
  if (!ready) ready = portalDataPool().query(`
    CREATE TABLE IF NOT EXISTS ai_portal.prompt_versions (
      id UUID PRIMARY KEY, directory_scope TEXT NOT NULL, prompt_key TEXT NOT NULL,
      version TEXT NOT NULL, content TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft','pending','published','observed','uncertain')),
      change_note TEXT NOT NULL, changed_by TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`).then(() => undefined).catch(e => { ready=null; throw e; });
  await ready;
}
const scopeOf = (config: WorkforceConfig) => createHash("sha256").update(config.directoryUrl).digest("hex");
export function promptRevision(prompt: OperationalPrompt): string {
  return createHash("sha256").update(JSON.stringify([prompt.promptKey,prompt.version,prompt.content])).digest("hex");
}
async function insert(client: PoolClient, scope: string, prompt: OperationalPrompt, status: PromptHistory["status"], note: string, actor: string) {
  const id=randomUUID();
  await client.query("INSERT INTO ai_portal.prompt_versions (id,directory_scope,prompt_key,version,content,status,change_note,changed_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",[id,scope,prompt.promptKey,prompt.version,prompt.content,status,note,actor]);
  return id;
}
async function observe(client: PoolClient, scope: string, current: OperationalPrompt) {
  const args=[scope,current.promptKey,current.version,current.content];
  // Reconcile only a publication whose exact content is confirmed by n8n.
  await client.query("UPDATE ai_portal.prompt_versions SET status='published' WHERE directory_scope=$1 AND prompt_key=$2 AND version=$3 AND content=$4 AND status IN ('pending','uncertain')",args);
  const old=await client.query("SELECT id FROM ai_portal.prompt_versions WHERE directory_scope=$1 AND prompt_key=$2 AND version=$3 AND content=$4 AND status IN ('published','observed') LIMIT 1",args);
  if (!old.rowCount) await insert(client,scope,current,"observed","Aus n8n übernommen / direkt in n8n geändert","n8n (unbekannt)");
}
async function locked<T>(config: WorkforceConfig, key: PromptKey, fn:(client:PoolClient,scope:string)=>Promise<T>):Promise<T> {
  await ensurePromptSchema();
  const scope=scopeOf(config);
  const client=await portalDataPool().connect();
  let acquired=false;
  try {
    const lock=await client.query("SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS acquired",["ai_portal:prompt:"+scope+":"+key]);
    acquired=lock.rows[0]?.acquired===true;
    if (!acquired) throw new PromptGatewayError(409,"Eine andere Prompt-Änderung läuft. Bitte neu laden.");
    return await fn(client,scope);
  } finally {
    try { if(acquired) await client.query("SELECT pg_advisory_unlock(hashtextextended($1,0))",["ai_portal:prompt:"+scope+":"+key]); }
    catch { client.release(true); return Promise.reject(new Error("Datenbankverbindung unterbrochen.")); }
    client.release();
  }
}
async function state(client: PoolClient,scope:string,current:OperationalPrompt) {
  const result=await client.query("SELECT "+fields+" FROM ai_portal.prompt_versions WHERE directory_scope=$1 AND prompt_key=$2 ORDER BY created_at DESC,id DESC LIMIT 100",[scope,current.promptKey]);
  const versions=await client.query("SELECT DISTINCT version FROM ai_portal.prompt_versions WHERE directory_scope=$1 AND prompt_key=$2 AND status<>'draft'",[scope,current.promptKey]);
  return {current,revision:promptRevision(current),scope,nextVersion:nextPromptVersion([current.version,...versions.rows.map(r=>String(r.version))]),history:result.rows as PromptHistory[]};
}
export async function loadPrompt(config:WorkforceConfig,key:PromptKey="master") {
  return locked(config,key,async(client,scope)=>{
    const current=await createPromptGateway(config,key).read();
    await observe(client,scope,current);
    return state(client,scope,current);
  });
}
export async function editPrompt(config:WorkforceConfig,input:{action:"draft"|"publish";scope:string;revision:string;content:string;note:string;actor:string;promptKey?:PromptKey}) {
  const key=input.promptKey??"master";
  return locked(config,key,async(client,scope)=>{
    if(input.scope!==scope) throw new PromptGatewayError(409,"AI-Workforce-Verbindung geändert. Bitte neu laden.");
    const gateway=createPromptGateway(config,key);
    const current=await gateway.read();
    await observe(client,scope,current);
    if(promptRevision(current)!==input.revision) throw new PromptGatewayError(409,"Prompt in n8n geändert. Bitte neu laden und vergleichen.");
    if(input.action==="draft"){
      await insert(client,scope,{...current,content:input.content},"draft",input.note,input.actor);
      return state(client,scope,current);
    }
    const before=await state(client,scope,current);
    let content:string;
    try { content=versionPromptContent(key,input.content,before.nextVersion); }
    catch(e){throw new PromptGatewayError(400,e instanceof Error?e.message:"Ungültiger Prompt.");}
    const next={promptKey:key,version:before.nextVersion,content};
    const id=await insert(client,scope,next,"pending",input.note,input.actor);
    try {
      const ack=await gateway.publish(current,next);
      const confirmed=await gateway.read();
      if(promptRevision(ack)!==promptRevision(next)||promptRevision(confirmed)!==promptRevision(next)) throw new PromptGatewayError(409,"Veröffentlichung nicht eindeutig bestätigt. Bitte neu laden.");
      await client.query("UPDATE ai_portal.prompt_versions SET status='published' WHERE id=$1",[id]);
      return state(client,scope,confirmed);
    } catch(e) {
      await client.query("UPDATE ai_portal.prompt_versions SET status='uncertain' WHERE id=$1 AND status='pending'",[id]).catch(()=>{});
      throw e;
    }
  });
}
