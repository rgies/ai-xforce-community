import { portalDataPool } from "@/lib/chat-store";
import { DIRECT_PAGE, threadPair } from "@/lib/direct-policy";
import { portalPersonRole, type PortalPersonRole } from "@/lib/team-people-policy";

export type DirectThread = { otherId: string; otherName: string; otherImage: string | null; otherRole: PortalPersonRole; last: string; lastFromMe: boolean; lastAt: string; unread: number; firstUnreadAt: string | null };
export type DirectMessage = { id: string; fromMe: boolean; content: string; createdAt: string };

let ready: Promise<void> | null = null;
/** Eigene Tabellen nur für Direktnachrichten; getrennt von Agenten-Chats, damit keine Agenten-Funktion sie liest. */
export async function ensureDirectSchema() {
  if (!ready) ready = portalDataPool().query(`
    CREATE TABLE IF NOT EXISTS ai_portal.direct_threads (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_a TEXT NOT NULL REFERENCES ai_portal."user"(id) ON DELETE CASCADE,
      user_b TEXT NOT NULL REFERENCES ai_portal."user"(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      read_a TIMESTAMPTZ, read_b TIMESTAMPTZ, hidden_a TIMESTAMPTZ, hidden_b TIMESTAMPTZ,
      CHECK (user_a < user_b), UNIQUE (user_a, user_b)
    );
    CREATE TABLE IF NOT EXISTS ai_portal.direct_messages (
      id UUID PRIMARY KEY,
      thread_id UUID NOT NULL REFERENCES ai_portal.direct_threads(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES ai_portal."user"(id) ON DELETE CASCADE,
      content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 4000),
      created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
    );
    CREATE INDEX IF NOT EXISTS direct_messages_thread_idx ON ai_portal.direct_messages (thread_id, created_at);
    CREATE INDEX IF NOT EXISTS direct_threads_b_idx ON ai_portal.direct_threads (user_b);
  `).then(() => undefined).catch(error => { ready = null; throw error; });
  await ready;
}

/** Gespräche des Benutzers, neueste zuerst; ausgeblendete erscheinen erst mit einer neuen Nachricht wieder. */
export async function listDirectThreads(userId: string): Promise<DirectThread[]> {
  await ensureDirectSchema();
  const result = await portalDataPool().query(`
    WITH mine AS (
      SELECT t.id, t.updated_at,
        CASE WHEN t.user_a = $1 THEN t.user_b ELSE t.user_a END AS other_id,
        CASE WHEN t.user_a = $1 THEN t.read_a ELSE t.read_b END AS my_read,
        CASE WHEN t.user_a = $1 THEN t.hidden_a ELSE t.hidden_b END AS my_hidden
      FROM ai_portal.direct_threads t WHERE t.user_a = $1 OR t.user_b = $1)
    SELECT m.other_id, u.name, u.image, u.role, m.updated_at,
      l.content AS last, l.sender_id = $1 AS last_from_me,
      u2.unread, u2.first_unread
    FROM mine m
    JOIN ai_portal."user" u ON u.id = m.other_id
    JOIN LATERAL (SELECT content, sender_id FROM ai_portal.direct_messages d WHERE d.thread_id = m.id ORDER BY d.created_at DESC LIMIT 1) l ON TRUE
    CROSS JOIN LATERAL (SELECT count(*)::INT AS unread, min(d.created_at) AS first_unread FROM ai_portal.direct_messages d
      WHERE d.thread_id = m.id AND d.sender_id <> $1 AND d.created_at > COALESCE(m.my_read, '-infinity')) u2
    WHERE m.my_hidden IS NULL OR m.updated_at > m.my_hidden
    ORDER BY m.updated_at DESC LIMIT 200`, [userId]);
  return result.rows.map(r => ({ otherId: String(r.other_id), otherName: String(r.name ?? ""), otherImage: typeof r.image === "string" ? r.image : null, otherRole: portalPersonRole(r.role),
    last: String(r.last ?? "").slice(0, 160), lastFromMe: r.last_from_me === true, lastAt: new Date(r.updated_at).toISOString(), unread: Number(r.unread) || 0, firstUnreadAt: r.first_unread ? new Date(r.first_unread).toISOString() : null }));
}

/** Nachrichten eines Gesprächs (die letzten 200, optional nur neuere als `after`) und bis wann der andere gelesen hat. */
export async function readDirectThread(userId: string, otherId: string, after?: string): Promise<{ exists: boolean; messages: DirectMessage[]; otherReadAt: string | null }> {
  await ensureDirectSchema();
  const pair = threadPair(userId, otherId), other = pair.side(otherId);
  const thread = await portalDataPool().query(`SELECT id, read_${other} AS other_read FROM ai_portal.direct_threads WHERE user_a = $1 AND user_b = $2`, [pair.userA, pair.userB]);
  const t = thread.rows[0];
  if (!t) return { exists: false, messages: [], otherReadAt: null };
  const rows = await portalDataPool().query(`
    SELECT id, sender_id, content, created_at FROM (
      SELECT id, sender_id, content, created_at FROM ai_portal.direct_messages
      WHERE thread_id = $1 AND ($2::TIMESTAMPTZ IS NULL OR created_at > $2::TIMESTAMPTZ)
      ORDER BY created_at DESC LIMIT ${DIRECT_PAGE}) recent ORDER BY created_at`, [t.id, after ?? null]);
  return { exists: true, otherReadAt: t.other_read ? new Date(t.other_read).toISOString() : null,
    messages: rows.rows.map(r => ({ id: String(r.id), fromMe: r.sender_id === userId, content: String(r.content), createdAt: new Date(r.created_at).toISOString() })) };
}

/**
 * Nachricht speichern. Die Nachrichten-ID kommt vom Browser: eine Wiederholung derselben Anfrage legt nichts doppelt an.
 * Gibt false zurück, wenn die ID schon für ein anderes Gespräch oder einen anderen Absender vergeben ist.
 */
export async function sendDirect(senderId: string, otherId: string, messageId: string, content: string): Promise<DirectMessage | null> {
  await ensureDirectSchema();
  const pair = threadPair(senderId, otherId), me = pair.side(senderId);
  const client = await portalDataPool().connect();
  try {
    await client.query("BEGIN");
    const thread = await client.query(`
      INSERT INTO ai_portal.direct_threads (user_a, user_b) VALUES ($1, $2)
      ON CONFLICT (user_a, user_b) DO UPDATE SET user_a = EXCLUDED.user_a RETURNING id`, [pair.userA, pair.userB]);
    const threadId = thread.rows[0].id;
    await client.query(`INSERT INTO ai_portal.direct_messages (id, thread_id, sender_id, content) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING`, [messageId, threadId, senderId, content]);
    const saved = await client.query(`SELECT thread_id, sender_id, content, created_at FROM ai_portal.direct_messages WHERE id = $1`, [messageId]);
    const m = saved.rows[0];
    if (!m || m.thread_id !== threadId || m.sender_id !== senderId) { await client.query("ROLLBACK"); return null; }
    await client.query(`UPDATE ai_portal.direct_threads SET updated_at = GREATEST(updated_at, $2::TIMESTAMPTZ), read_${me} = GREATEST(COALESCE(read_${me}, '-infinity'), $2::TIMESTAMPTZ) WHERE id = $1`, [threadId, m.created_at]);
    await client.query("COMMIT");
    return { id: messageId, fromMe: true, content: String(m.content), createdAt: new Date(m.created_at).toISOString() };
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; } finally { client.release(); }
}

/** Gelesen bis jetzt bzw. für sich ausblenden; betrifft nur die eigene Seite des Gesprächs. */
export async function markDirect(userId: string, otherId: string, field: "read" | "hidden"): Promise<void> {
  await ensureDirectSchema();
  const pair = threadPair(userId, otherId), me = pair.side(userId);
  await portalDataPool().query(`UPDATE ai_portal.direct_threads SET ${field}_${me} = clock_timestamp() WHERE user_a = $1 AND user_b = $2`, [pair.userA, pair.userB]);
}
