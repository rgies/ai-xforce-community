import { ensureSetupToken, isPortalConfigured } from "../src/lib/setup-config";
import { getPortalBaseUrl } from "../src/lib/portal-url";

try {
  getPortalBaseUrl(); // Bei jeder Installation öffentliche URL ausdrücklich konfigurieren.
  if (isPortalConfigured()) {
    console.info("AI-XForce: Portal ist eingerichtet. Login verfügbar.");
  } else {
    ensureSetupToken();
    console.info("AI-XForce: Erstinstallation unter /setup verfügbar.");
  }
} catch (error) {
  console.error("AI-XForce: Konfiguration konnte nicht gelesen oder Setup nicht vorbereitet werden.");
  process.exitCode = 1;
}
