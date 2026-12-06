import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { getMigrations } from "better-auth/db/migration";
import { createPortalAuth } from "@/lib/auth";
import {
  type DatabaseInput, databaseUrl, readPortalConfig, savePortalConfig,
  revokeSetupToken, withSetupLock,
} from "@/lib/setup-config";

const checkedPool = (url: string) => new Pool({
  connectionString: url,
  connectionTimeoutMillis: 6000,
  max: 1,
});

export async function testDatabase(input: DatabaseInput) {
  const pool = checkedPool(databaseUrl(input));
  try {
    const connection = await pool.connect();
    try {
      const { rows } = await connection.query(`
        SELECT current_database() AS database_name,
               current_user AS role_name,
               EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'ai_portal') AS schema_exists,
               has_database_privilege(current_user, current_database(), 'CREATE') AS can_create_schema,
               CASE WHEN EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'ai_portal')
                 THEN has_schema_privilege(current_user, 'ai_portal', 'USAGE')
                   AND has_schema_privilege(current_user, 'ai_portal', 'CREATE')
                 ELSE true END AS can_use_schema
      `);
      const row = rows[0];
      if ((!row.schema_exists && !row.can_create_schema) || !row.can_use_schema) {
        throw new Error("Datenbankverbindung erfolgreich, aber Berechtigung für Schema ai_portal fehlt.");
      }
      return {
        databaseName: row.database_name as string,
        roleName: row.role_name as string,
        schemaExists: row.schema_exists as boolean,
      };
    } finally { connection.release(); }
  } finally { await pool.end(); }
}

export async function installPortal(
  input: DatabaseInput,
  administrator: { name: string; email: string; password: string },
) {
  return withSetupLock(async () => {
    const url = databaseUrl(input);
    const previous = readPortalConfig();
    if (previous?.stage === "complete") throw new Error("Bereits eingerichtet.");
    if (previous && (previous.databaseUrl !== url || previous.adminEmail !== administrator.email)) {
      throw new Error("Einrichtung bereits begonnen. Für eine Fortsetzung dieselben Datenbankparameter und dieselbe Administrator-E-Mail verwenden.");
    }

    // Check connection and permissions before ever persisting database credentials.
    const connection = await testDatabase(input);
    const config = previous ?? {
      version: 1 as const,
      stage: "pending" as const,
      databaseUrl: url,
      authSecret: randomBytes(48).toString("base64url"),
      adminEmail: administrator.email,
      startedAt: new Date().toISOString(),
    };
    if (!previous) savePortalConfig(config);

    // A customer-managed schema does not require CREATE on the whole database.
    // PostgreSQL checks database CREATE even for CREATE SCHEMA IF NOT EXISTS.
    // Create the schema only on new databases where the app role may do so.
    if (!connection.schemaExists) {
      const migrationPool = checkedPool(url);
      try {
        await migrationPool.query("CREATE SCHEMA ai_portal");
      } finally { await migrationPool.end(); }
    }

    const { auth, pool } = createPortalAuth(config, true);
    try {
      const { runMigrations } = await getMigrations(auth.options);
      await runMigrations();
      const result = await pool.query('SELECT id, email FROM ai_portal."user" LIMIT 2');
      if (result.rows.length === 0) {
        // Only the guarded server-side installer may enable signup temporarily.
        await auth.api.signUpEmail({ body: {
          name: administrator.name,
          email: administrator.email,
          password: administrator.password,
        } });
      } else if (previous && result.rows.length === 1 && result.rows[0].email === administrator.email) {
        // Idempotent recovery if setup was interrupted after account creation.
        await auth.api.signInEmail({ body: {
          email: administrator.email, password: administrator.password,
        } });
      } else {
        throw new Error("Schema ai_portal enthält bereits Benutzer. Einrichtung wird sicherheitshalber gestoppt.");
      }

      const resultAfter = await pool.query('SELECT id, email FROM ai_portal."user" LIMIT 2');
      if (resultAfter.rows.length !== 1 || resultAfter.rows[0].email !== administrator.email) {
        throw new Error("Administrator konnte nicht eindeutig bestätigt werden.");
      }
      await pool.query('UPDATE ai_portal."user" SET role = $1 WHERE id = $2', ["admin", resultAfter.rows[0].id]);
      savePortalConfig({ ...config, stage: "complete", completedAt: new Date().toISOString() });
      revokeSetupToken();
      return { ok: true };
    } finally {
      await pool.end();
    }
  });
}
