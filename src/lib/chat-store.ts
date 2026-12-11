import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { readPortalConfig } from "@/lib/setup-config";
import { presentSmartAssetReferences, type ChatAttachmentMeta, type ChatAttachmentInput } from "@/lib/chat-attachment-policy";
import type { SmartFileReference, SmartImageResult } from "@/lib/smart-file-gateway";

export type ChatConversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinnedAt: string | null;
};

export type ChatMessage = {
  id: string;
  role: "user" | "agent";
  agentId: string;
  agentName: string;
  teamId: string;
  content: string;
  status: "pending" | "completed" | "uncertain";
  createdAt: string;
  attachments: ChatAttachmentMeta[];
};

let pool: Pool | null = null;
let schemaReady: Promise<void> | null = null;

export function portalDataPool(): Pool {
  if (!pool) {
    const config = readPortalConfig();
    if (!config || config.stage !== "complete") throw new Error("Portal ist noch nicht eingerichtet.");
    pool = new Pool({
      connectionString: config.databaseUrl,
      options: "-c search_path=ai_portal",
      max: 5,
      connectionTimeoutMillis: 6000,
    });
  }
  return pool;
}

/** Add only portal-owned chat tables. Nothing in n8n or its schemas changes. */
async function initializeSchema() {
  const client = await portalDataPool().connect();
  try {
    await client.query("BEGIN");
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS ai_portal.conversations (
          id UUID PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES ai_portal."user"(id) ON DELETE CASCADE,
          title TEXT NOT NULL DEFAULT 'Neuer Chat',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      await client.query(`
        CREATE TABLE IF NOT EXISTS ai_portal.messages (
          id UUID PRIMARY KEY,
          conversation_id UUID NOT NULL REFERENCES ai_portal.conversations(id) ON DELETE CASCADE,
          role TEXT NOT NULL CHECK (role IN ('user', 'agent')),
          agent_id TEXT NOT NULL,
          agent_name TEXT NOT NULL,
          content TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'completed'
            CHECK (status IN ('pending', 'completed', 'uncertain')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
      await client.query("ALTER TABLE ai_portal.messages ADD COLUMN IF NOT EXISTS team_id TEXT NOT NULL DEFAULT 'global'");
      // Additive: pinned conversations are listed first; NULL means not pinned.
      await client.query("ALTER TABLE ai_portal.conversations ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ");
      await client.query(`
        CREATE TABLE IF NOT EXISTS ai_portal.chat_attachments (
          id UUID PRIMARY KEY,
          message_id UUID NOT NULL REFERENCES ai_portal.messages(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          size INTEGER NOT NULL CHECK (size > 0 AND size <= 20971520),
          data BYTEA NOT NULL CHECK (octet_length(data) = size)
        )`);
      // Additive metadata migration. Existing originals are never removed by schema setup.
      await client.query("ALTER TABLE ai_portal.chat_attachments ADD COLUMN IF NOT EXISTS smart_asset_id UUID");
      await client.query("ALTER TABLE ai_portal.chat_attachments ADD COLUMN IF NOT EXISTS smart_sha256 TEXT");
      await client.query("ALTER TABLE ai_portal.chat_attachments ADD COLUMN IF NOT EXISTS smart_expires_at TIMESTAMPTZ");
      await client.query("ALTER TABLE ai_portal.chat_attachments ALTER COLUMN data DROP NOT NULL");
      await client.query(`DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='ai_portal.chat_attachments'::regclass AND conname='chat_attachments_storage_check') THEN
          ALTER TABLE ai_portal.chat_attachments ADD CONSTRAINT chat_attachments_storage_check CHECK (
            data IS NOT NULL OR (smart_asset_id IS NOT NULL AND smart_sha256 IS NOT NULL AND smart_sha256 ~ '^[a-f0-9]{64}$' AND smart_expires_at IS NOT NULL));
        END IF;
      END $$`);
      await client.query("CREATE INDEX IF NOT EXISTS chat_attachments_message_idx ON ai_portal.chat_attachments(message_id)");
      await client.query(`
        CREATE INDEX IF NOT EXISTS chat_conversations_user_updated_idx
        ON ai_portal.conversations (user_id, updated_at DESC)`);
      await client.query(`
        CREATE INDEX IF NOT EXISTS chat_messages_conversation_created_idx
        ON ai_portal.messages (conversation_id, created_at ASC)`);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    client.release();
  }
}

export async function ensureChatSchema() {
  if (!schemaReady) {
    schemaReady = initializeSchema().catch(error => {
      schemaReady = null; // allow a retry after a temporary database outage
      throw error;
    });
  }
  await schemaReady;
}

const conversationFields = `id, title, created_at AS "createdAt", updated_at AS "updatedAt", pinned_at AS "pinnedAt"`;
const conversationReadFields = `${conversationFields},
  CASE WHEN char_length(title) BETWEEN 40 AND 80 THEN (
    SELECT m.content FROM ai_portal.messages m
    WHERE m.conversation_id = conversations.id AND m.role = 'user'
    ORDER BY m.created_at ASC, m.id ASC LIMIT 1
  ) END AS "legacyTitleSource"`;

function normalizeConversationTitle(text: string): string {
  return text.replace(/\s+/g, " ").trim() || "Neuer Chat";
}

// Older versions saved only the first 80 UTF-16 code units. Recover the
// original text only when it matches the saved prefix; never guess.
function restoreConversationTitle(row: ChatConversation & { legacyTitleSource?: string | null }): ChatConversation {
  const { legacyTitleSource, ...conversation } = row;
  if (conversation.title.length !== 80 || !legacyTitleSource) return conversation;
  const fullTitle = normalizeConversationTitle(legacyTitleSource);
  return fullTitle.length > 80 && fullTitle.startsWith(conversation.title)
    ? { ...conversation, title: fullTitle }
    : conversation;
}
const messageFields = `m.id, m.role, m.agent_id AS "agentId",
    m.agent_name AS "agentName", m.team_id AS "teamId", m.content, m.status, m.created_at AS "createdAt",
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'mimeType',a.mime_type,'size',a.size) || CASE WHEN a.data IS NULL THEN jsonb_build_object('storage','smart','smartExpiresAt',a.smart_expires_at) ELSE '{}'::jsonb END ORDER BY a.name,a.id)
      FROM ai_portal.chat_attachments a WHERE a.message_id = m.id), '[]'::jsonb) AS attachments,
    ARRAY(SELECT a.smart_asset_id::text FROM ai_portal.chat_attachments a WHERE a.message_id=m.id AND a.smart_asset_id IS NOT NULL AND a.data IS NULL) AS "verifiedAssetIds"`;

export async function listConversations(userId: string): Promise<ChatConversation[]> {
  await ensureChatSchema();
  const result = await portalDataPool().query(`
    SELECT ${conversationReadFields} FROM ai_portal.conversations
    WHERE user_id = $1
    ORDER BY (pinned_at IS NULL), updated_at DESC, id DESC`, [userId]);
  return result.rows.map(restoreConversationTitle);
}

export async function createConversation(userId: string): Promise<ChatConversation> {
  await ensureChatSchema();
  const result = await portalDataPool().query(`
    INSERT INTO ai_portal.conversations (id, user_id)
    VALUES ($1, $2) RETURNING ${conversationFields}`, [randomUUID(), userId]);
  return result.rows[0] as ChatConversation;
}

export async function readConversation(
  userId: string, conversationId: string,
): Promise<{ conversation: ChatConversation; messages: ChatMessage[] } | null> {
  await ensureChatSchema();
  const result = await portalDataPool().query(`
    SELECT ${conversationReadFields} FROM ai_portal.conversations
    WHERE id = $1 AND user_id = $2`, [conversationId, userId]);
  if (!result.rows.length) return null;
  const messages = await portalDataPool().query(`
    SELECT ${messageFields}
    FROM ai_portal.messages m
    JOIN ai_portal.conversations c ON c.id = m.conversation_id
    WHERE c.id = $1 AND c.user_id = $2
    ORDER BY m.created_at ASC, m.id ASC`, [conversationId, userId]);
  return {
    conversation: restoreConversationTitle(result.rows[0]),
    messages: (messages.rows as (ChatMessage & {verifiedAssetIds:string[]})[]).map(({verifiedAssetIds,...message})=>({
      ...message,content:message.role==="agent"?presentSmartAssetReferences(message.content,verifiedAssetIds):message.content,
    })),
  };
}

export async function deleteConversation(userId: string, conversationId: string): Promise<boolean> {
  await ensureChatSchema();
  const result = await portalDataPool().query(`
    DELETE FROM ai_portal.conversations WHERE id = $1 AND user_id = $2
    RETURNING id`, [conversationId, userId]);
  return (result.rowCount ?? 0) > 0;
}

export const CONVERSATION_TITLE_MAX = 120;

/** Normalizes a user-chosen title; null when empty, too long or containing control characters. */
export function validConversationTitle(value: unknown): string | null {
  if (typeof value !== "string" || /[\u0000-\u001f\u007f]/.test(value.replace(/\s/g, " "))) return null;
  const title = value.replace(/\s+/g, " ").trim();
  return title && title.length <= CONVERSATION_TITLE_MAX ? title : null;
}

/** Portal-only rename: keeps the sort order (updated_at); the AI-Workforce is not involved. */
export async function renameConversation(
  userId: string, conversationId: string, title: string,
): Promise<ChatConversation | null> {
  await ensureChatSchema();
  const result = await portalDataPool().query(`
    UPDATE ai_portal.conversations SET title = $3
    WHERE id = $1 AND user_id = $2
    RETURNING ${conversationFields}`, [conversationId, userId, title]);
  return (result.rows[0] as ChatConversation | undefined) ?? null;
}

/** Portal-only pin state; like renaming it keeps updated_at, so pinning never reorders the unpinned list. */
export async function setConversationPinned(
  userId: string, conversationId: string, pinned: boolean,
): Promise<ChatConversation | null> {
  await ensureChatSchema();
  const result = await portalDataPool().query(`
    UPDATE ai_portal.conversations SET pinned_at = CASE WHEN $3::boolean THEN COALESCE(pinned_at, NOW()) END
    WHERE id = $1 AND user_id = $2
    RETURNING ${conversationFields}`, [conversationId, userId, pinned]);
  return (result.rows[0] as ChatConversation | undefined) ?? null;
}

export type BeginMessageResult = "created" | "not-found" | "duplicate";

/**
 * Persists and deduplicates the user's message before any external agent action.
 * Ownership and request-ID uniqueness are checked in one transaction.
 */
export async function beginUserMessage(input: {
  userId: string; conversationId: string; requestId: string;
  agentId: string; agentName: string; text: string; teamId?:string;
  attachments?: readonly ChatAttachmentInput[];
}): Promise<BeginMessageResult> {
  await ensureChatSchema();
  const client = await portalDataPool().connect();
  try {
    await client.query("BEGIN");
    const ownership = await client.query(`
      SELECT id FROM ai_portal.conversations
      WHERE id = $1 AND user_id = $2 FOR UPDATE`, [input.conversationId, input.userId]);
    if (!ownership.rows.length) {
      await client.query("ROLLBACK");
      return "not-found";
    }
    const inserted = await client.query(`
      INSERT INTO ai_portal.messages (
        id, conversation_id, role, agent_id, agent_name, content, status, team_id
      ) VALUES ($1, $2, 'user', $3, $4, $5, 'pending', $6)
      ON CONFLICT (id) DO NOTHING
      RETURNING id`,
      [input.requestId, input.conversationId, input.agentId, input.agentName, input.text,input.teamId??"global"]);
    if (!inserted.rows.length) {
      await client.query("ROLLBACK");
      return "duplicate";
    }
    for(const file of input.attachments??[]){
      await client.query(`INSERT INTO ai_portal.chat_attachments (id,message_id,name,mime_type,size,data)
        VALUES ($1,$2,$3,$4,$5,$6)`,[file.id,input.requestId,file.name,file.mimeType,file.size,file.data]);
    }
    const title = normalizeConversationTitle(input.text);
    await client.query(`
      UPDATE ai_portal.conversations SET
        title = CASE WHEN title = 'Neuer Chat' THEN $3 ELSE title END,
        updated_at = NOW()
      WHERE id = $1 AND user_id = $2`,
      [input.conversationId, input.userId, title]);
    await client.query("COMMIT");
    return "created";
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Atomically saves the assistant response and finishes the matching user message. */
export async function completeUserMessage(input: {
  conversationId: string; requestId: string;
  agentId: string; agentName: string; reply: string; teamId?:string;
}) {
  await ensureChatSchema();
  const client = await portalDataPool().connect();
  try {
    await client.query("BEGIN");
    const replyId = randomUUID();
    await client.query(`
      INSERT INTO ai_portal.messages
        (id, conversation_id, role, agent_id, agent_name, content, status, team_id)
      VALUES ($1, $2, 'agent', $3, $4, $5, 'completed', $6)`,
      [replyId, input.conversationId, input.agentId, input.agentName, input.reply,input.teamId??"global"]);
    await client.query(`
      UPDATE ai_portal.messages
      SET status = 'completed', agent_name = $3
      WHERE id = $1 AND conversation_id = $2 AND role = 'user'`,
      [input.requestId, input.conversationId, input.agentName]);
    await client.query(`
      UPDATE ai_portal.conversations SET updated_at = NOW() WHERE id = $1`,
      [input.conversationId]);
    await client.query("COMMIT");
    return replyId;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function markMessageUncertain(conversationId: string, requestId: string) {
  await ensureChatSchema();
  await portalDataPool().query(`
    UPDATE ai_portal.messages SET status = 'uncertain'
    WHERE id = $1 AND conversation_id = $2 AND role = 'user'
      AND status = 'pending'`, [requestId, conversationId]);
}

/** Cheap ownership check for status polling; do not load the transcript. */
export async function ownsConversation(userId:string,conversationId:string):Promise<boolean>{
  await ensureChatSchema();
  const result=await portalDataPool().query("SELECT 1 FROM ai_portal.conversations WHERE id = $1 AND user_id = $2",[conversationId,userId]);
  return (result.rowCount??0)>0;
}

/** Only the owner of the enclosing conversation can download its original file. */
export async function readChatAttachment(userId:string,id:string):Promise<(ChatAttachmentMeta & {data:Buffer|null;smartAssetId:string|null;smartSha256:string|null;conversationId:string;agentId:string;teamId:string}) | null>{
  await ensureChatSchema();
  const result=await portalDataPool().query(`
    SELECT a.id,a.name,a.mime_type AS "mimeType",a.size,a.data,
      a.smart_asset_id AS "smartAssetId",a.smart_sha256 AS "smartSha256",c.id AS "conversationId",m.agent_id AS "agentId",m.team_id AS "teamId"
    FROM ai_portal.chat_attachments a
    JOIN ai_portal.messages m ON m.id=a.message_id
    JOIN ai_portal.conversations c ON c.id=m.conversation_id
    WHERE a.id=$1 AND c.user_id=$2`,[id,userId]);
  return result.rows[0]??null;
}

/** Transition only an owned, completed, byte-identical new direct-chat original after readback. */
export async function adoptSmartChatAttachment(userId:string,conversationId:string,requestId:string,file:ChatAttachmentInput,ref:SmartFileReference):Promise<boolean>{
  await ensureChatSchema();
  const result=await portalDataPool().query(
    "UPDATE ai_portal.chat_attachments a SET smart_asset_id=$6,smart_sha256=$7,smart_expires_at=$8,data=NULL "+
    "FROM ai_portal.messages m JOIN ai_portal.conversations c ON c.id=m.conversation_id "+
    "WHERE a.id=$1 AND c.user_id=$2 AND c.id=$3 AND m.id=$4 AND a.message_id=m.id AND m.role='user' AND m.status='completed' AND a.data=$5 AND a.smart_asset_id IS NULL RETURNING a.id",
    [file.id,userId,conversationId,requestId,file.data,ref.assetId,ref.sha256,ref.expiresAt]);
  return (result.rowCount??0)===1;
}

// An agent result is a reference only; the verified original remains in Smart Files.
export async function attachSmartImageResult(userId:string,conversationId:string,replyId:string,file:SmartImageResult):Promise<boolean>{
  await ensureChatSchema();
  const result=await portalDataPool().query(
    "INSERT INTO ai_portal.chat_attachments (id,message_id,name,mime_type,size,data,smart_asset_id,smart_sha256,smart_expires_at) "+
    "SELECT $1,m.id,$5,$6,$7,NULL,$8,$9,$10 FROM ai_portal.messages m JOIN ai_portal.conversations c ON c.id=m.conversation_id "+
    "WHERE c.user_id=$2 AND c.id=$3 AND m.id=$4 AND m.role='agent' AND m.status='completed' "+
    "AND NOT EXISTS (SELECT 1 FROM ai_portal.chat_attachments a WHERE a.message_id=m.id AND a.smart_asset_id=$8) RETURNING id",
    [randomUUID(),userId,conversationId,replyId,file.name,file.mimeType,file.size,file.assetId,file.sha256,file.expiresAt]);
  return (result.rowCount??0)===1;
}

/** Conversations of a user keyed by their agent session (same hash as the chat route). */
export async function conversationsBySession(userId:string):Promise<Map<string,string>>{
  await ensureChatSchema();
  const result=await portalDataPool().query("SELECT id FROM ai_portal.conversations WHERE user_id=$1",[userId]);
  return new Map(result.rows.map((r:{id:string})=>[createHash("sha256").update(userId+"\0"+r.id).digest("hex").slice(0,40),r.id]));
}

/**
 * Posts the outcome of an approval once into the originating conversation (idempotent by message ID).
 * Returns the message ID only when it was newly written.
 */
export async function addApprovalOutcome(input:{userId:string;conversationId:string;id:string;agentId:string;agentName:string;teamId:string;content:string}):Promise<string|null>{
  await ensureChatSchema();
  const result=await portalDataPool().query(
    "INSERT INTO ai_portal.messages (id,conversation_id,role,agent_id,agent_name,content,status,team_id) "+
    "SELECT $1,c.id,'agent',$3,$4,$5,'completed',$6 FROM ai_portal.conversations c WHERE c.id=$2 AND c.user_id=$7 "+
    "ON CONFLICT (id) DO NOTHING RETURNING id",
    [input.id,input.conversationId,input.agentId,input.agentName,input.content,input.teamId,input.userId]);
  if(!result.rowCount)return null;
  await portalDataPool().query("UPDATE ai_portal.conversations SET updated_at=NOW() WHERE id=$1",[input.conversationId]);
  return input.id;
}
