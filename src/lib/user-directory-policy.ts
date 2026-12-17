/** Reine Regeln der Benutzerliste (Benutzerverwaltung): Eingaben prüfen, SQL-Bedingungen bilden, Seiten berechnen. */
export const USER_PAGE_SIZES = [10, 25, 50] as const;
export type UserRoleFilter = "" | "user" | "operator" | "admin";
export type UserStatusFilter = "all" | "active" | "banned";
export type UserListQuery = { q: string; role: UserRoleFilter; status: UserStatusFilter; sort: "asc" | "desc"; page: number; size: number };

const roles: UserRoleFilter[] = ["", "user", "operator", "admin"];
const statuses: UserStatusFilter[] = ["all", "active", "banned"];

/** Ungültige Werte fallen auf den Standard zurück, damit eine alte oder manipulierte URL nie einen Fehler wirft. */
export function parseUserListQuery(params: URLSearchParams): UserListQuery {
  const role = params.get("role") ?? "", status = params.get("status") ?? "all", size = Number(params.get("size"));
  const page = Math.floor(Number(params.get("page")));
  return {
    q: (params.get("q") ?? "").trim().slice(0, 100),
    role: roles.includes(role as UserRoleFilter) ? role as UserRoleFilter : "",
    status: statuses.includes(status as UserStatusFilter) ? status as UserStatusFilter : "all",
    sort: params.get("sort") === "desc" ? "desc" : "asc",
    page: Number.isFinite(page) && page >= 1 ? Math.min(page, 100000) : 1,
    size: (USER_PAGE_SIZES as readonly number[]).includes(size) ? size : USER_PAGE_SIZES[0],
  };
}

/** Rollen stehen bei Better Auth als kommagetrennte Liste in `role`; leer zählt als Benutzer (wie roleLabel). */
const ROLE_LIST = `string_to_array(replace(coalesce(nullif(role, ''), 'user'), ' ', ''), ',')`;

/** Bedingungen ohne Statusfilter (für die Zähler der Reiter) und mit Statusfilter (für die Liste). */
export function userListWhere(query: Pick<UserListQuery, "q" | "role" | "status">): { base: string; list: string; values: string[] } {
  const parts: string[] = [], values: string[] = [];
  if (query.q) {
    values.push("%" + query.q.replace(/[\\%_]/g, char => "\\" + char) + "%");
    parts.push(`(name ILIKE $${values.length} OR email ILIKE $${values.length})`);
  }
  if (query.role === "admin") parts.push(`'admin' = ANY(${ROLE_LIST})`);
  if (query.role === "operator") parts.push(`('operator' = ANY(${ROLE_LIST}) AND NOT 'admin' = ANY(${ROLE_LIST}))`);
  if (query.role === "user") parts.push(`NOT (${ROLE_LIST} && ARRAY['admin','operator'])`);
  const base = parts.length ? parts.join(" AND ") : "TRUE";
  const status = query.status === "banned" ? "banned IS TRUE" : query.status === "active" ? "banned IS NOT TRUE" : "TRUE";
  return { base, list: `${base} AND ${status}`, values };
}

/** Seite auf den vorhandenen Bereich begrenzen (z. B. nach Sperren auf der letzten Seite). */
export function clampPage(page: number, size: number, total: number): number {
  return Math.min(Math.max(1, page), Math.max(1, Math.ceil(total / size)));
}

/** Seitenknöpfe wie im Mockup: erste, Umgebung der aktuellen, letzte Seite; Lücken als „…“. */
export function pageItems(page: number, pages: number): (number | "…")[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index + 1);
  const start = Math.max(2, Math.min(page - 1, pages - 3)), end = Math.min(pages - 1, start + 2);
  const middle = Array.from({ length: end - start + 1 }, (_, index) => start + index);
  return [1, ...(start > 2 ? ["…" as const] : []), ...middle, ...(end < pages - 1 ? ["…" as const] : []), pages];
}
