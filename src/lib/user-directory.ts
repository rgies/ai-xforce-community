import { portalDataPool } from "@/lib/chat-store";
import { clampPage, userListWhere, type UserListQuery } from "@/lib/user-directory-policy";

export type UserListRow = { id: string; name: string; email: string; image: string | null; role: string | null; banned: boolean };
export type UserListResult = { users: UserListRow[]; total: number; page: number; size: number; counts: { all: number; active: number; banned: number } };

/**
 * Nur lesend: Suche, Filter, Sortierung und Seiten direkt in ai_portal."user" (die Tabelle von Better Auth).
 * Alle Änderungen laufen weiter über die Admin-API von Better Auth mit dem Rollen-Hook in auth.ts.
 */
export async function listPortalUsers(query: UserListQuery): Promise<UserListResult> {
  const pool = portalDataPool(), where = userListWhere(query);
  const counted = await pool.query(`SELECT
      COUNT(*)::int AS all_count,
      COUNT(*) FILTER (WHERE banned IS NOT TRUE)::int AS active_count,
      COUNT(*) FILTER (WHERE banned IS TRUE)::int AS banned_count
    FROM ai_portal."user" WHERE ${where.base}`, where.values);
  const c = counted.rows[0] ?? {};
  const counts = { all: Number(c.all_count ?? 0), active: Number(c.active_count ?? 0), banned: Number(c.banned_count ?? 0) };
  const total = query.status === "banned" ? counts.banned : query.status === "active" ? counts.active : counts.all;
  const page = clampPage(query.page, query.size, total), direction = query.sort === "desc" ? "DESC" : "ASC";
  const rows = await pool.query(`SELECT id, name, email, image, role, banned FROM ai_portal."user"
    WHERE ${where.list} ORDER BY lower(name) ${direction}, lower(email) ${direction}, id
    LIMIT $${where.values.length + 1} OFFSET $${where.values.length + 2}`, [...where.values, query.size, (page - 1) * query.size]);
  return {
    users: rows.rows.map(r => ({ id: String(r.id), name: String(r.name ?? ""), email: String(r.email ?? ""),
      image: typeof r.image === "string" ? r.image : null, role: typeof r.role === "string" ? r.role : null, banned: r.banned === true })),
    total, page, size: query.size, counts,
  };
}
