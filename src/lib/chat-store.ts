import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { readPortalConfig } from "@/lib/setup-config";
import { presentSmartAssetReferences, type ChatAttachmentMeta, type ChatAttachmentInput } from "@/lib/chat-attachment-policy";
import type { SmartFileReference, SmartImageResult } from "@/lib/smart-file-gateway";
import { LIVE_CHANNEL } from "@/lib/live-policy";

export type ChatConversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinnedAt: string | null;
  /** Gemeinsames Gespräch: Besitzer und weitere Menschen. Fehlt bei Einzelgesprächen. */
  ownerId?: string;
  members?: { id: string; name: string; image: string | null }[];
  unread?: number;
  /** Enthält Persönliches (z. B. aus dem eigenen Postfach): Niemand kann dazugeholt werden. */
  private?: boolean;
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
  /** Absender einer Nachricht von Menschen (null bei älteren Nachrichten des Besitzers); leere agentId = an Menschen. */
  senderId?: string | null;
  senderName?: string | null;
  /** Nur an KI-Antworten auf eine Nachricht an ein Team. */
  routing?: import("./team-route-policy").TeamRouting | null;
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
      // Gemeinsame Gespräche (Menschen im Chat): Absender je Nachricht, weitere Mitglieder je Gespräch.
      await client.query("ALTER TABLE ai_portal.messages ADD COLUMN IF NOT EXISTS sender_id TEXT");
      await client.query("ALTER TABLE ai_portal.messages ADD COLUMN IF NOT EXISTS sender_name TEXT");
      // Team als Empfänger: Auswahl (Team, Mitarbeiter, Grund, Alternativen) an der KI-Antwort.
      await client.query("ALTER TABLE ai_portal.messages ADD COLUMN IF NOT EXISTS routing JSONB");
      await client.query("ALTER TABLE ai_portal.conversations ADD COLUMN IF NOT EXISTS owner_read_at TIMESTAMPTZ");
      // Private Gespräche: n8n meldet, dass Persönliches eingeflossen ist. Bleibt für immer gesetzt.
      await client.query("ALTER TABLE ai_portal.conversations ADD COLUMN IF NOT EXISTS private BOOLEAN NOT NULL DEFAULT FALSE");
      await client.query(`
        CREATE TABLE IF NOT EXISTS ai_portal.conversation_members (
          conversation_id UUID NOT NULL REFERENCES ai_portal.conversations(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES ai_portal."user"(id) ON DELETE CASCADE,
          added_by TEXT, added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          read_at TIMESTAMPTZ, pinned_at TIMESTAMPTZ,
          PRIMARY KEY (conversation_id, user_id))`);
      await client.query("CREATE INDEX IF NOT EXISTS chat_members_user_idx ON ai_portal.conversation_members (user_id)");
      // Einmalig und wiederholbar: Direktnachrichten (Community #145) werden normale gemeinsame Gespräche (gleiche IDs).
      await client.query(`DO $$ BEGIN
        IF to_regclass('ai_portal.direct_threads') IS NOT NULL AND to_regclass('ai_portal.direct_messages') IS NOT NULL THEN
          INSERT INTO ai_portal.conversations (id, user_id, title, created_at, updated_at, owner_read_at)
            SELECT t.id, f.sender_id, left(regexp_replace(f.content, '\\s+', ' ', 'g'), 120), t.created_at, t.updated_at,
              CASE WHEN f.sender_id = t.user_a THEN t.read_a ELSE t.read_b END
            FROM ai_portal.direct_threads t
            JOIN LATERAL (SELECT sender_id, content FROM ai_portal.direct_messages d WHERE d.thread_id = t.id ORDER BY d.created_at LIMIT 1) f ON TRUE
          ON CONFLICT (id) DO NOTHING;
          INSERT INTO ai_portal.conversation_members (conversation_id, user_id, added_by, added_at, read_at)
            SELECT t.id, CASE WHEN c.user_id = t.user_a THEN t.user_b ELSE t.user_a END, c.user_id, t.created_at,
              CASE WHEN c.user_id = t.user_a THEN t.read_b ELSE t.read_a END
            FROM ai_portal.direct_threads t JOIN ai_portal.conversations c ON c.id = t.id
          ON CONFLICT DO NOTHING;
          INSERT INTO ai_portal.messages (id, conversation_id, role, agent_id, agent_name, content, status, team_id, sender_id, sender_name, created_at)
            SELECT d.id, d.thread_id, 'user', '', '', d.content, 'completed', 'global', d.sender_id, u.name, d.created_at
            FROM ai_portal.direct_messages d JOIN ai_portal."user" u ON u.id = d.sender_id
          ON CONFLICT (id) DO NOTHING;
          -- Nur einmal übernehmen: sonst kämen Verlassene und gelöschte Gespräche bei jedem Start zurück.
          -- Umbenennen statt Löschen, damit die alten Daten erhalten bleiben.
          ALTER TABLE ai_portal.direct_messages RENAME TO direct_messages_migrated;
          ALTER TABLE ai_portal.direct_threads RENAME TO direct_threads_migrated;
        END IF;
      END $$`);
      // Live-Signale (live-server.ts): Trigger melden geänderte Gespräche per NOTIFY an alle Beteiligten.
      // Nur Kennungen, keine Inhalte. Lesezeitpunkte und Anheften lösen bewusst nichts aus (sonst Schleife beim Lesen).
      await client.query(`
        CREATE OR REPLACE FUNCTION ai_portal.notify_live() RETURNS trigger LANGUAGE plpgsql AS $fn$
        DECLARE cid UUID; users TEXT[];
        BEGIN
          IF TG_TABLE_NAME = 'messages' THEN
            cid := NEW.conversation_id;
            SELECT array_agg(u) INTO users FROM (
              SELECT user_id AS u FROM ai_portal.conversations WHERE id = cid
              UNION SELECT user_id FROM ai_portal.conversation_members WHERE conversation_id = cid) p;
          ELSIF TG_TABLE_NAME = 'conversation_members' THEN
            cid := COALESCE(NEW.conversation_id, OLD.conversation_id);
            users := ARRAY[COALESCE(NEW.user_id, OLD.user_id)];
          ELSE
            cid := OLD.id;
            users := ARRAY[OLD.user_id];
          END IF;
          IF users IS NOT NULL AND cardinality(users) <= 100 THEN
            PERFORM pg_notify('${LIVE_CHANNEL}', json_build_object('c', cid, 'u', users)::text);
          END IF;
          RETURN NULL;
        END $fn$`);
      await client.query(`DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'messages_live' AND tgrelid = 'ai_portal.messages'::regclass) THEN
          CREATE TRIGGER messages_live AFTER INSERT OR UPDATE OF status, content ON ai_portal.messages
            FOR EACH ROW EXECUTE FUNCTION ai_portal.notify_live();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'members_live' AND tgrelid = 'ai_portal.conversation_members'::regclass) THEN
          CREATE TRIGGER members_live AFTER INSERT OR DELETE ON ai_portal.conversation_members
            FOR EACH ROW EXECUTE FUNCTION ai_portal.notify_live();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'conversations_live' AND tgrelid = 'ai_portal.conversations'::regclass) THEN
          CREATE TRIGGER conversations_live AFTER DELETE ON ai_portal.conversations
            FOR EACH ROW EXECUTE FUNCTION ai_portal.notify_live();
        END IF;
      END $$`);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
  } finally {
    client.release();
  }
}

/** Zugriff auf ein Gespräch: Besitzer oder Mitglied (Platzhalter $2 = Benutzer, Alias c). */
const ACCESS = `(c.user_id = $2 OR EXISTS (SELECT 1 FROM ai_portal.conversation_members cm WHERE cm.conversation_id = c.id AND cm.user_id = $2))`;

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
    m.sender_id AS "senderId", m.sender_name AS "senderName", m.routing,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'mimeType',a.mime_type,'size',a.size) || CASE WHEN a.data IS NULL THEN jsonb_build_object('storage','smart','smartExpiresAt',a.smart_expires_at) ELSE '{}'::jsonb END ORDER BY a.name,a.id)
      FROM ai_portal.chat_attachments a WHERE a.message_id = m.id), '[]'::jsonb) AS attachments,
    ARRAY(SELECT a.smart_asset_id::text FROM ai_portal.chat_attachments a WHERE a.message_id=m.id AND a.smart_asset_id IS NOT NULL AND a.data IS NULL) AS "verifiedAssetIds"`;

export async function listConversations(userId: string): Promise<ChatConversation[]> {
  await ensureChatSchema();
  const result = await portalDataPool().query(`
    SELECT conversations.id, conversations.title, conversations.created_at AS "createdAt", conversations.updated_at AS "updatedAt",
      CASE WHEN conversations.user_id = $1 THEN conversations.pinned_at ELSE me.pinned_at END AS "pinnedAt",
      CASE WHEN char_length(conversations.title) BETWEEN 40 AND 80 THEN (
        SELECT m.content FROM ai_portal.messages m WHERE m.conversation_id = conversations.id AND m.role = 'user'
        ORDER BY m.created_at ASC, m.id ASC LIMIT 1) END AS "legacyTitleSource",
      conversations.private, conversations.user_id AS "ownerId",
      (SELECT jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'image', u.image) ORDER BY u.name)
         FROM ai_portal."user" u WHERE u.id <> $1 AND (u.id = conversations.user_id OR u.id IN (
           SELECT x.user_id FROM ai_portal.conversation_members x WHERE x.conversation_id = conversations.id))) AS members,
      (SELECT count(*)::INT FROM ai_portal.messages m WHERE m.conversation_id = conversations.id
         AND m.created_at > COALESCE(CASE WHEN conversations.user_id = $1 THEN conversations.owner_read_at ELSE me.read_at END, '-infinity')
         AND COALESCE(m.sender_id, CASE WHEN m.role = 'user' THEN conversations.user_id END, '') <> $1) AS unread,
      EXISTS (SELECT 1 FROM ai_portal.conversation_members x WHERE x.conversation_id = conversations.id) AS shared
    FROM ai_portal.conversations
    LEFT JOIN ai_portal.conversation_members me ON me.conversation_id = conversations.id AND me.user_id = $1
    WHERE conversations.user_id = $1 OR me.user_id IS NOT NULL
    ORDER BY (CASE WHEN conversations.user_id = $1 THEN conversations.pinned_at ELSE me.pinned_at END IS NULL), conversations.updated_at DESC, conversations.id DESC`, [userId]);
  return result.rows.map(({ shared, ownerId, members, unread, private: secret, ...row }) => shared
    ? { ...restoreConversationTitle(row), ownerId, members: members ?? [], unread }
    : { ...restoreConversationTitle(row), ...(secret ? { private: true } : {}) });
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
    SELECT ${conversationReadFields} FROM ai_portal.conversations c
    WHERE c.id = $1 AND ${ACCESS}`.replace(/\bconversations\.id\b/g, "c.id"), [conversationId, userId]);
  if (!result.rows.length) return null;
  const messages = await portalDataPool().query(`
    SELECT ${messageFields}
    FROM ai_portal.messages m
    JOIN ai_portal.conversations c ON c.id = m.conversation_id
    WHERE c.id = $1 AND ${ACCESS}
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

/** Mitglieder-Anheften: wie beim Besitzer ohne Umsortieren nach Aktivität. */
export async function setMemberPinned(userId: string, conversationId: string, pinned: boolean): Promise<ChatConversation | null> {
  await ensureChatSchema();
  const result = await portalDataPool().query(`
    UPDATE ai_portal.conversation_members SET pinned_at = CASE WHEN $3::boolean THEN COALESCE(pinned_at, NOW()) END
    WHERE conversation_id = $1 AND user_id = $2 RETURNING pinned_at AS "pinnedAt"`, [conversationId, userId, pinned]);
  if (!result.rows.length) return null;
  const c = await portalDataPool().query(`SELECT ${conversationFields} FROM ai_portal.conversations WHERE id = $1`, [conversationId]);
  return c.rows[0] ? { ...(c.rows[0] as ChatConversation), pinnedAt: result.rows[0].pinnedAt } : null;
}

/** Besitzer und Mitglieder eines Gesprächs; null ohne Zugriff. */
export async function conversationAccess(userId: string, conversationId: string): Promise<{ ownerId: string; memberIds: string[] } | null> {
  await ensureChatSchema();
  const result = await portalDataPool().query(`
    SELECT c.user_id AS "ownerId", ARRAY(SELECT x.user_id FROM ai_portal.conversation_members x WHERE x.conversation_id = c.id) AS "memberIds"
    FROM ai_portal.conversations c WHERE c.id = $1 AND ${ACCESS}`, [conversationId, userId]);
  return result.rows[0] ?? null;
}

/**
 * Menschen ins Gespräch holen (Besitzer bleibt Besitzer); bereits enthaltene werden übersprungen.
 * False bei einem privaten Gespräch. Die Zeilensperre verhindert, dass eine gleichzeitig eintreffende private Antwort durchrutscht.
 */
export async function addConversationMembers(conversationId: string, actorId: string, userIds: readonly string[]): Promise<boolean> {
  if (!userIds.length) return true;
  await ensureChatSchema();
  const result = await portalDataPool().query(`
    WITH chat AS (SELECT id, user_id, private FROM ai_portal.conversations WHERE id = $1 FOR UPDATE), added AS (
    INSERT INTO ai_portal.conversation_members (conversation_id, user_id, added_by)
    SELECT $1, u.id, $2 FROM ai_portal."user" u CROSS JOIN chat c
    WHERE u.id = ANY($3::TEXT[]) AND u.id <> c.user_id AND u.banned IS NOT TRUE AND NOT c.private
    ON CONFLICT DO NOTHING)
    SELECT private FROM chat`, [conversationId, actorId, userIds]);
  return result.rows[0]?.private === false;
}

/** Mitglied verlässt ein gemeinsames Gespräch (der Besitzer löscht stattdessen). */
export async function leaveConversation(userId: string, conversationId: string): Promise<boolean> {
  await ensureChatSchema();
  const result = await portalDataPool().query("DELETE FROM ai_portal.conversation_members WHERE conversation_id = $1 AND user_id = $2", [conversationId, userId]);
  return (result.rowCount ?? 0) > 0;
}

/** Gelesen bis jetzt, für Besitzer oder Mitglied. */
export async function markConversationRead(userId: string, conversationId: string): Promise<void> {
  await ensureChatSchema();
  await portalDataPool().query("UPDATE ai_portal.conversations SET owner_read_at = NOW() WHERE id = $1 AND user_id = $2", [conversationId, userId]);
  await portalDataPool().query("UPDATE ai_portal.conversation_members SET read_at = NOW() WHERE conversation_id = $1 AND user_id = $2", [conversationId, userId]);
}

/**
 * Kontext für einen KI-Mitarbeiter in einem gemeinsamen Gespräch: Nachrichten der Menschen seit der letzten KI-Antwort
 * (höchstens 30, ohne die aktuelle Anfrage). Leer bei Einzelgesprächen.
 */
export async function humanContextSinceAgent(conversationId: string, excludeId: string): Promise<{ name: string; text: string }[]> {
  await ensureChatSchema();
  const result = await portalDataPool().query(`
    SELECT COALESCE(m.sender_name, u.name, 'Benutzer') AS name, m.content AS text FROM ai_portal.messages m
    JOIN ai_portal.conversations c ON c.id = m.conversation_id
    LEFT JOIN ai_portal."user" u ON u.id = COALESCE(m.sender_id, c.user_id)
    WHERE m.conversation_id = $1 AND m.id <> $2 AND m.role = 'user'
      AND EXISTS (SELECT 1 FROM ai_portal.conversation_members x WHERE x.conversation_id = c.id)
      AND m.created_at > COALESCE((SELECT max(a.created_at) FROM ai_portal.messages a WHERE a.conversation_id = $1 AND a.role = 'agent'), '-infinity')
    ORDER BY m.created_at DESC LIMIT 30`, [conversationId, excludeId]);
  return result.rows.reverse();
}

/**
 * Verlauf seit der letzten Antwort dieses KI-Mitarbeiters (ohne ihn: die letzten Nachrichten), mit Fragen und
 * Antworten anderer KI-Mitarbeiter. Jeder Agent hat ein eigenes Kurzzeitgedächtnis; beim Wechsel fehlt ihm sonst,
 * was vorher besprochen wurde. Leer, solange derselbe KI-Mitarbeiter weiterredet.
 */
export async function conversationContextSince(conversationId: string, excludeId: string, agentId: string | null): Promise<{ name: string; text: string }[]> {
  await ensureChatSchema();
  const result = await portalDataPool().query(`
    SELECT CASE WHEN m.role = 'agent' THEN COALESCE(NULLIF(m.agent_name, ''), 'KI-Mitarbeiter')
             ELSE COALESCE(m.sender_name, u.name, 'Benutzer') || CASE WHEN COALESCE(m.agent_name, '') <> '' THEN ' → ' || m.agent_name ELSE '' END END AS name,
           m.content AS text
    FROM ai_portal.messages m
    JOIN ai_portal.conversations c ON c.id = m.conversation_id
    LEFT JOIN ai_portal."user" u ON u.id = COALESCE(m.sender_id, c.user_id)
    WHERE m.conversation_id = $1 AND m.id <> $2 AND m.role IN ('user', 'agent') AND COALESCE(m.content, '') <> ''
      AND m.created_at > COALESCE((SELECT max(a.created_at) FROM ai_portal.messages a WHERE a.conversation_id = $1 AND a.role = 'agent' AND $3::text IS NOT NULL AND a.agent_id = $3), '-infinity')
    ORDER BY m.created_at DESC LIMIT 30`, [conversationId, excludeId, agentId]);
  return result.rows.reverse();
}

/** Nachrichtenzentrale: gemeinsame Gespräche mit ungelesenen Nachrichten anderer (Absender, Anzahl, nie Text). */
export async function unreadSharedConversations(userId: string): Promise<{ conversationId: string; title: string; fromName: string; unread: number; firstUnreadAt: string; lastAt: string }[]> {
  await ensureChatSchema();
  const result = await portalDataPool().query(`
    WITH mine AS (
      SELECT c.id, c.title, c.user_id, CASE WHEN c.user_id = $1 THEN c.owner_read_at ELSE x.read_at END AS read_at
      FROM ai_portal.conversations c LEFT JOIN ai_portal.conversation_members x ON x.conversation_id = c.id AND x.user_id = $1
      WHERE (c.user_id = $1 OR x.user_id IS NOT NULL) AND EXISTS (SELECT 1 FROM ai_portal.conversation_members y WHERE y.conversation_id = c.id))
    SELECT mine.id, mine.title, count(*)::INT AS unread, min(m.created_at) AS first_at, max(m.created_at) AS last_at,
      (array_agg(CASE WHEN m.role = 'agent' THEN m.agent_name ELSE COALESCE(m.sender_name, u.name) END ORDER BY m.created_at DESC))[1] AS from_name
    FROM mine JOIN ai_portal.messages m ON m.conversation_id = mine.id
    LEFT JOIN ai_portal."user" u ON u.id = COALESCE(m.sender_id, mine.user_id)
    WHERE m.created_at > COALESCE(mine.read_at, '-infinity') AND COALESCE(m.sender_id, CASE WHEN m.role = 'user' THEN mine.user_id END, '') <> $1
    GROUP BY mine.id, mine.title`, [userId]);
  return result.rows.map(r => ({ conversationId: String(r.id), title: String(r.title), fromName: String(r.from_name ?? ""), unread: Number(r.unread), firstUnreadAt: new Date(r.first_at).toISOString(), lastAt: new Date(r.last_at).toISOString() }));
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
  /** Anzeigename des Absenders (gemeinsame Gespräche). Leere agentId = Nachricht nur an Menschen, sofort abgeschlossen. */
  senderName?: string;
}): Promise<BeginMessageResult> {
  await ensureChatSchema();
  const client = await portalDataPool().connect();
  try {
    await client.query("BEGIN");
    const ownership = await client.query(`
      SELECT c.id FROM ai_portal.conversations c
      WHERE c.id = $1 AND ${ACCESS} FOR UPDATE OF c`, [input.conversationId, input.userId]);
    if (!ownership.rows.length) {
      await client.query("ROLLBACK");
      return "not-found";
    }
    const inserted = await client.query(`
      INSERT INTO ai_portal.messages (
        id, conversation_id, role, agent_id, agent_name, content, status, team_id, sender_id, sender_name
      ) VALUES ($1, $2, 'user', $3, $4, $5, $8, $6, $7, $9)
      ON CONFLICT (id) DO NOTHING
      RETURNING id`,
      [input.requestId, input.conversationId, input.agentId, input.agentName, input.text,input.teamId??"global",input.userId,input.agentId?"pending":"completed",input.senderName??null]);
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
        updated_at = NOW(),
        owner_read_at = CASE WHEN user_id = $2 THEN NOW() ELSE owner_read_at END
      WHERE id = $1`,
      [input.conversationId, input.userId, title]);
    await client.query("UPDATE ai_portal.conversation_members SET read_at = NOW() WHERE conversation_id = $1 AND user_id = $2", [input.conversationId, input.userId]);
    await client.query("COMMIT");
    return "created";
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export const PRIVATE_REPLY_WITHHELD = "Diese Antwort enthielt persönliche Inhalte und wird hier nicht angezeigt, weil inzwischen jemand anderes im Gespräch ist. Bitte frage in einem neuen Chat noch einmal.";

/** Atomically saves the assistant response and finishes the matching user message. */
export async function completeUserMessage(input: {
  conversationId: string; requestId: string;
  agentId: string; agentName: string; reply: string; teamId?:string;
  /** Team als Empfänger: Nachricht bleibt an das Team adressiert, die Antwort trägt die Auswahl. */
  routing?: import("./team-route-policy").TeamRouting;
  /** n8n: Das Gespräch enthält Persönliches. Ist inzwischen jemand dazugekommen, wird die Antwort nicht gespeichert, sondern ein Hinweis. */
  private?: boolean;
}) {
  await ensureChatSchema();
  const client = await portalDataPool().connect();
  try {
    await client.query("BEGIN");
    const replyId = randomUUID();
    let reply = input.reply;
    if (input.private) {
      await client.query("SELECT id FROM ai_portal.conversations WHERE id = $1 FOR UPDATE", [input.conversationId]);
      const alone = await client.query("UPDATE ai_portal.conversations c SET private = TRUE WHERE c.id = $1 AND NOT EXISTS (SELECT 1 FROM ai_portal.conversation_members x WHERE x.conversation_id = c.id) RETURNING c.id", [input.conversationId]);
      if (!alone.rowCount) reply = PRIVATE_REPLY_WITHHELD;
    }
    await client.query(`
      INSERT INTO ai_portal.messages
        (id, conversation_id, role, agent_id, agent_name, content, status, team_id, routing)
      VALUES ($1, $2, 'agent', $3, $4, $5, 'completed', $6, $7)`,
      [replyId, input.conversationId, input.agentId, input.agentName, reply,input.teamId??"global",input.routing?JSON.stringify(input.routing):null]);
    await client.query(`
      UPDATE ai_portal.messages
      SET status = 'completed', agent_name = CASE WHEN $4 THEN agent_name ELSE $3 END
      WHERE id = $1 AND conversation_id = $2 AND role = 'user'`,
      [input.requestId, input.conversationId, input.agentName, !!input.routing]);
    await client.query(`
      UPDATE ai_portal.conversations SET updated_at = NOW() WHERE id = $1`,
      [input.conversationId]);
    await client.query("COMMIT");
    return { replyId, withheld: reply !== input.reply };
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

/** Besitzer und Mitglieder des Gesprächs können die Originaldatei laden. */
export async function readChatAttachment(userId:string,id:string):Promise<(ChatAttachmentMeta & {data:Buffer|null;smartAssetId:string|null;smartSha256:string|null;conversationId:string;agentId:string;teamId:string}) | null>{
  await ensureChatSchema();
  const result=await portalDataPool().query(`
    SELECT a.id,a.name,a.mime_type AS "mimeType",a.size,a.data,
      a.smart_asset_id AS "smartAssetId",a.smart_sha256 AS "smartSha256",c.id AS "conversationId",m.agent_id AS "agentId",m.team_id AS "teamId"
    FROM ai_portal.chat_attachments a
    JOIN ai_portal.messages m ON m.id=a.message_id
    JOIN ai_portal.conversations c ON c.id=m.conversation_id
    WHERE a.id=$1 AND ${ACCESS}`,[id,userId]);
  return result.rows[0]??null;
}

/** Transition only an owned, completed, byte-identical new direct-chat original after readback. */
export async function adoptSmartChatAttachment(userId:string,conversationId:string,requestId:string,file:ChatAttachmentInput,ref:SmartFileReference):Promise<boolean>{
  await ensureChatSchema();
  const result=await portalDataPool().query(
    "UPDATE ai_portal.chat_attachments a SET smart_asset_id=$6,smart_sha256=$7,smart_expires_at=$8,data=NULL "+
    "FROM ai_portal.messages m JOIN ai_portal.conversations c ON c.id=m.conversation_id "+
    "WHERE a.id=$1 AND "+ACCESS+" AND c.id=$3 AND m.id=$4 AND a.message_id=m.id AND m.role='user' AND m.status='completed' AND a.data=$5 AND a.smart_asset_id IS NULL RETURNING a.id",
    [file.id,userId,conversationId,requestId,file.data,ref.assetId,ref.sha256,ref.expiresAt]);
  return (result.rowCount??0)===1;
}

// An agent result is a reference only; the verified original remains in Smart Files.
export async function attachSmartImageResult(userId:string,conversationId:string,replyId:string,file:SmartImageResult):Promise<boolean>{
  await ensureChatSchema();
  const result=await portalDataPool().query(
    "INSERT INTO ai_portal.chat_attachments (id,message_id,name,mime_type,size,data,smart_asset_id,smart_sha256,smart_expires_at) "+
    "SELECT $1,m.id,$5,$6,$7,NULL,$8,$9,$10 FROM ai_portal.messages m JOIN ai_portal.conversations c ON c.id=m.conversation_id "+
    "WHERE "+ACCESS+" AND c.id=$3 AND m.id=$4 AND m.role='agent' AND m.status='completed' "+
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
