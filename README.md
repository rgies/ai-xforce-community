# AI-XForce Web – installationsneutrales Add-on

> **Development preview / Entwicklungsstand:** AI-XForce Community is under active development. Installation, provisioning and security validation are ongoing. Not yet recommended for production use.


AI-XForce Web ist ein eigenständig deploybares Webportal mit Login und Benutzerverwaltung.
**Ein Docker-Image für verschiedene Installationen**: keine festen Domains, Kundendaten,
Docker-Container-Namen, Postgres-Hostnamen oder Workflow-IDs im Produkt.

## Bereits enthalten

- Admin-System-Prompt-Management (separate n8n-Prompt-API erforderlich): Entwürfe, Historie, Vergleich, Veröffentlichung; operative Nutzung über den zentralen n8n-Prompt-Workflow nach dessen Anbindung.

- Login mit AI-XForce-Logo und optionaler Passwort-Wiederherstellung per SMTP ([Konfiguration](docs/customer-installation.md#optional-passwort-vergessen-per-e-mail))
- Login/Logout, dynamisches Mission-Control-Dashboard mit Agentennetzwerk, persönlichen Chat-Kennzahlen und Admin-Status, Admin-Benutzerverwaltung und Rollen
- Zahnrad-Menü neben dem Benutzernamen: Profil (Name, Passwort), für Administratoren zusätzlich Benutzer und n8n Setup
- Geschützter First-Run-Assistent unter `/setup` (Datenbankverbindung + erster Admin)
- PostgreSQL-Zugang über eigene DB-Rolle; Tabellen ausschließlich im Schema `ai_portal`
- Persistentes Konfigurationsvolume, Setup-Token und deaktivierte öffentliche Registrierung
- Container-Build und GitHub Actions; versioniertes Docker-Image über GHCR
- Optionale fachliche AI-Workforce-REST-Fassade: Agenten und Experten lesen und über den geschützten Nachrichten-Webhook beauftragen
- Ausschließliche Teamfreigaben unter Einstellungen → Benutzer; normale Benutzer benötigen explizite Teamzuordnungen, Administratoren haben Vollzugriff
- Eigener Menüpunkt `Chat`: Empfänger-Dropdown, `@`-Schnellauswahl und gespeicherte Chats (Neu/Öffnen/Löschen)

**Noch nicht enthalten:** Datei-Upload, Sprachnachrichten, Gruppenchat, Personalakten und Agenten-Provisionierung.
Die n8n-Verbindung ist optional; die Portal-Anmeldung funktioniert ohne n8n.
Die Verbindung wird nur vom Administrator über Einstellungen → n8n Setup (`/dashboard/workforce`) eingerichtet.
Weitere Details: [Workforce-Integration](docs/workforce-integration.md).

## Komfortable Kundeninstallation

Der interaktive Installationsassistent führt Schritt für Schritt durch
Domain, Docker-Netzwerke und Reverse-Proxy-Anbindung.
Er erzeugt die lokale `.env`, prüft Docker-Compose und startet auf Wunsch
nur den eigenen Portal-Container:

```bash
bash ops/install.sh
```

Eine sichere Vorschau ohne Schreiben oder Docker-Aufrufe ist verfügbar:

```bash
bash ops/install.sh --dry-run
```

Die Datenbankverbindung und den ersten Administrator richtet der
**Web-Assistent** unter `/setup` ein. Details zur Weitergabe an Kunden,
zu Berechtigungen und Installationsvarianten: [Kundeninstaller](docs/customer-installation.md).

Ohne `--tag` wird das Image `latest` aus dem letzten erfolgreich geprüften
GitHub-Build des `main`-Branches genutzt. Eine bestimmte Version kann optional
mit `--tag sha-<commit>` oder `--tag vX.Y.Z` festgelegt werden; zum Rollback
empfehlen wir ein unveränderliches Versions- oder Commit-Tag. `latest` bedeutet
**nicht**, dass ein laufender Container automatisch aktualisiert wird.

## Manueller Schnellstart für vorhandenes PostgreSQL + Docker

1. Vorhandene Docker-Netzwerke, PostgreSQL-Endpunkt, Reverse Proxy und DNS ermitteln.
   PostgreSQL kann aus dem Portal-Container erreichbar sein, ohne n8n umzubauen.
2. Bestehende DB sichern; eine separate PostgreSQL-Rolle mit minimalen Rechten auf
   `ai_portal` vorbereiten. Kein Superuser oder n8n-Produktionsnutzer.
3. Dieses Repository in ein **eigenes Installationsverzeichnis** auf dem Zielhost
   auschecken. Eine lokale `.env` aus `.env.example` erstellen und URL,
   Image-Tag und eindeutigen Compose-Projektnamen angeben. Die `.env` bleibt
   auf dem Zielhost und wird nicht committet.
4. Das Basis-Compose erstellt nur ein **eigenes internes Docker-Netzwerk**.
   Bei PostgreSQL auf einem extern erreichbaren Host reicht dessen DNS-/TCP-Adresse.
   Bei vorhandenen PostgreSQL-Docker-Containern das optionale
   `compose.shared-network.yaml` für deren Docker-Netzwerk ergänzen.
   Den vorhandenen Reverse Proxy auf `PORTAL_NETWORK_ALIAS:3000` im gemeinsam
   erreichbaren Docker-Netz richten oder `compose.host-port.yaml` verwenden.
   HTTPS ist erforderlich (HTTP nur localhost).
5. Falls GHCR privat ist, auf dem Zielhost mit `read:packages` anmelden.
   Danach `bash ops/deploy.sh` ausführen. Das Skript lädt das aktuellste Image
   und startet nur den **eigenen** Compose-Service.
6. `https://<deine-domain>/setup` aufrufen; einmaliges Setup-Token lokal aus
   den Containerlogs lesen: `docker compose --env-file .env logs portal`.
   Token und DB-Passwort niemals in Tickets, Screenshots oder Chats versenden.
7. DB-Verbindung prüfen, Erstadmin erstellen und `/login` testen.
   Backup des `portal_config`-Volumes und des `ai_portal`-Schemas einrichten.

Das Setup übernimmt **keine** DNS-, Reverse-Proxy-, Docker-Netzwerk- oder
PostgreSQL-Rollen-Administration. Bei Datenbankausfall wird es nicht erneut aktiviert.

## Installationsparameter

| Variable | Zweck |
| --- | --- |
| `IMAGE_TAG` | Docker-Image-Version; Standard `latest` (zuletzt erfolgreich gebautes `main`-Image) |
| `PORTAL_IMAGE` | OCI-Image, optional auch eine Registry-Spiegelung |
| `PORTAL_PROJECT_NAME` | Eindeutiger Compose-Projektname pro Installation (Standard: `ai-xforce-web`) |
| `PORTAL_DOCKER_NETWORK` | Optional: vorhandenes Netzwerk mit PostgreSQL-Zugriff |
| `PORTAL_PROXY_NETWORK` | Optional: separates Netzwerk des Reverse Proxys |
| `PORTAL_NETWORK_ALIAS` | Eindeutiger Alias für externe Docker-Netzwerke |
| `BETTER_AUTH_URL` | Exakte öffentliche HTTPS-Origin dieser Installation |
| `PORTAL_BRAND_LABEL` | Optional: Kennung über der Wortmarke auf Login-Seiten (Standard `AI WORKFORCE`, max. 60 Zeichen); wird zur Laufzeit gelesen |

PostgreSQL-Host, Port, Datenbank, Benutzer und Kennwort werden im Setup-Assistenten
abgefragt. Keine Datenbankpasswörter in `.env` oder GitHub Actions.

**Docker-Varianten:**
- PostgreSQL über erreichbare DNS-/TCP-Adresse, kein Docker-Proxynetz nötig:
  nur `compose.yaml` (es erstellt ein eigenes internes Bridge-Netzwerk).
- PostgreSQL und Reverse Proxy im selben vorhandenen Docker-Netzwerk:
  `PORTAL_DOCKER_NETWORK` eintragen und
  `PORTAL_COMPOSE_OVERRIDE=compose.shared-network.yaml bash ops/deploy.sh`.
- PostgreSQL- und Proxy-Netzwerk unterschiedlich:
  zusätzlich `PORTAL_PROXY_NETWORK` eintragen und
  `PORTAL_COMPOSE_OVERRIDE=compose.shared-network.yaml:compose.proxy-network.yaml bash ops/deploy.sh`.
- Reverse Proxy direkt auf dem Host:
  `PORTAL_COMPOSE_OVERRIDE=compose.host-port.yaml`; nur Loopback-Port 3180.
  Ein externer DB-Container benötigt ggf. gleichzeitig den Shared-Network-Override.

Alle Override-Dateien sind **generische Beispiele**. Kundenspezifische
Serverkonfigurationen, Domains und Caddyfiles bleiben außerhalb dieses Repositories.

## Entwicklung und Integrationsprinzip

Für neue Entwicklungsaufträge gilt der [Entwicklungsleitfaden AGENTS.md](AGENTS.md). Die [Architekturentscheidungen](docs/architecture.md), [Workforce-Integration](docs/workforce-integration.md) und [Installationsanleitung](docs/customer-installation.md) sind die versionierten Projektquellen; der aktuelle Roadmap-/PR-Stand wird live geprüft.

```bash
npm install
npm run lint
npm test
npm run build
```

Das Portal greift auf **keine internen n8n-Tabellen oder die technische n8n-REST-API** zu.
Es fragt ausschließlich den kundenseitig eingerichteten, geschützten REST-Webhook
der **fachlichen AI-Workforce-Fassade** ab. Das Frontend kommuniziert nur mit der
eigenen Portal-API; Agenten- und Expertenlogik bleiben in n8n.
Die bisherige direkte n8n-REST-Konfiguration (Format v1) wird absichtlich nicht
weiterverwendet. Beim Speichern der neuen Verbindung ersetzt Format v2 die
bisherige Konfigurationsdatei einschließlich ihres früheren API-Schlüssels.
Siehe `docs/architecture.md`.

Weitere Hinweise: Nach jeder produktiven Migration DB/Schema und Konfigurationsvolume
sichern; Setup-Token in den Docker-Logs schützen; bestehende Dienste niemals ungeprüft
mit `docker compose down` im fremden Stack stoppen.

## Chat-Historie

Bei der ersten authentifizierten Chat-Anfrage werden **zwei Tabellen** im
bereits vorhandenen Portal-Schema `ai_portal` angelegt:
`ai_portal.conversations` und `ai_portal.messages`.
Der Portal-Datenbankbenutzer braucht dafür CREATE **im eigenen Schema**.
An n8n-Tabellen oder n8n-Workflows wird nichts geändert.

- Nur der angemeldete Besitzer kann Gespräche lesen, fortsetzen und löschen.
- Benutzer-Nachrichten werden vor dem Agentenaufruf gespeichert; eine eindeutige
  `requestId` verhindert die erneute Ausführung derselben Anfrage.
- Agentenantworten werden gespeichert. Bei Timeout bleibt der Status
  `uncertain`; es gibt **keine** automatische Wiederholung.
- Beim Fortsetzen bleibt die `conversationId` und damit die bestehende
  n8n-Memory-Identität stabil.
- Löschen entfernt die Portal-Historie, **nicht** die n8n-Logs oder das
  Agenten-Gedächtnis.
- Frühere Nachrichten, die vor diesem Update nur im geöffneten Browser
  existierten, können nicht nachträglich rekonstruiert werden.

**Backup:** Das Schema `ai_portal` mit der Chat-Historie muss in der
PostgreSQL-Sicherung enthalten sein. Ein n8n-Workflow-Backup genügt nicht.

### Wissen

Administratoren können unter **Wissen** das Company Brain befragen. Voraussetzung ist die optionale geschützte Knowledge-Fassade gemäß [API-Vertrag](docs/workforce-integration.md#wissen--company-brain-erste-ausbaustufe). Der Verlauf ist flüchtig; Fragen werden unabhängig beantwortet. Mit der optionalen Knowledge-Management-Fassade kann im Chat zwischen „Wissen abfragen“ und „Wissen pflegen“ gewechselt werden. Die Pflegeaktionen Hinzufügen, Aktualisieren, Archivieren, Wiederherstellen und Versionshistorie sind explizit auswählbar; die Eingabe wird nicht als Befehl interpretiert. Bestehende Einträge werden nach Auswahl und Bestätigung geändert, Wiederherstellung erfolgt über die Eintrags-ID.

### Aktivität
Administratoren sehen auf der Übersicht die letzten zwölf Systemaktivitäten und über den Menüpunkt **Aktivität** die Live-Präsenz, Zeitraumkennzahlen, Kostenabdeckung und paginierte Execution-Historie. Die persönliche Portal-Statistik heißt **Meine Anfragen**. Die erweiterte fachliche Activity API ist optional; Details siehe [Workforce-Integration](docs/workforce-integration.md). Keine zusätzlichen Dienste oder LLM-Aufrufe durch den Monitor.
