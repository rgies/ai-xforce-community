import { randomUUID } from "node:crypto";
import { portalDataPool } from "@/lib/chat-store";
import { avatarReference } from "@/lib/avatar-policy";

let ready: Promise<void> | null = null;
async function ensureAvatarSchema() {
  if (!ready) ready = portalDataPool().query(`CREATE TABLE IF NOT EXISTS ai_portal.user_avatars (
    user_id TEXT PRIMARY KEY REFERENCES ai_portal."user"(id) ON DELETE CASCADE,
    version UUID NOT NULL,
    jpeg BYTEA NOT NULL CHECK (octet_length(jpeg) <= 131072)
  )`).then(() => {}).catch(error => { ready = null; throw error; });
  await ready;
}
export async function readAvatar(userId: string, version: string): Promise<Buffer | null> {
  await ensureAvatarSchema();
  const result = await portalDataPool().query("SELECT jpeg FROM ai_portal.user_avatars WHERE user_id=$1 AND version=$2::uuid", [userId,version]);
  return result.rows[0]?.jpeg ?? null;
}
export async function saveAvatar(userId: string, jpeg: Buffer | null): Promise<string | null> {
  await ensureAvatarSchema();
  const version = randomUUID(), image = jpeg ? avatarReference(version) : null;
  const client = await portalDataPool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query('UPDATE ai_portal."user" SET image=$2,"updatedAt"=NOW() WHERE id=$1', [userId,image]);
    if (result.rowCount !== 1) throw Error("Benutzer nicht gefunden.");
    if (jpeg) await client.query("INSERT INTO ai_portal.user_avatars(user_id,version,jpeg) VALUES ($1,$2::uuid,$3) ON CONFLICT(user_id) DO UPDATE SET version=EXCLUDED.version,jpeg=EXCLUDED.jpeg", [userId,version,jpeg]);
    else await client.query("DELETE FROM ai_portal.user_avatars WHERE user_id=$1", [userId]);
    await client.query("COMMIT");
    return image;
  } catch (error) {
    await client.query("ROLLBACK"); throw error;
  } finally { client.release(); }
}
