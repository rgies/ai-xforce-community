import { getMigrations } from "better-auth/db/migration";
import { getAuth } from "../src/lib/auth";

async function main() {
  const { runMigrations } = await getMigrations(getAuth().options);
  await runMigrations();
  console.log("Migration im Schema ai_portal erfolgreich abgeschlossen.");
}
main().catch(() => {
  console.error("Migration fehlgeschlagen. Verbindung und Schema-Berechtigungen prüfen.");
  process.exitCode = 1;
});
