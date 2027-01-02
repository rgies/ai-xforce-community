# Portal als Add-on zu einer vorhandenen AI-Workforce

Diese Anleitung gilt, wenn bereits eine AI-Workforce in n8n läuft und nur das Portal ergänzt wird. Für eine vollständige neue Installation (Portal, n8n, PostgreSQL und Kern-Workflows) gilt [Workforce-Installation](workforce-installation.md).

Das Portal ist ein eigenständig deploybarer Zusatzcontainer zu einer vorhandenen PostgreSQL-Instanz. Für Login, Benutzerverwaltung und Portal-Setup ist n8n nicht erforderlich. Für Agentenverzeichnis und Chat wird optional die geschützte fachliche n8n-Fassade nach [Workforce-Integration](workforce-integration.md) bereitgestellt und konfiguriert. Der Installer verändert bestehende n8n-Workflows nicht.

## Kundenablauf

1. Docker Engine + Docker Compose V2 und einen HTTPS-Reverse-Proxy bereitstellen.
   Vorhandene PostgreSQL-Daten und die Docker-Netzwerke dokumentieren.
2. Ein freigegebenes **Installationspaket** auf den Zielserver übertragen.
   Der GitHub-Actions-Build erstellt dafür das Artefakt `ai-xforce-installer`
   (Installationsskripte, Compose-Dateien und Anleitung, ohne Quellcode/Secrets).
   Als Herausgeber dieses Pakets lädst du das Artefakt aus einem erfolgreichen
   Build herunter und gibst es gezielt an den Kunden weiter. Vor dem Entpacken
   die SHA256-Prüfsumme verifizieren:

   ```bash
   sha256sum -c ai-xforce-installer.tar.gz.sha256
   tar -xzf ai-xforce-installer.tar.gz
   ```

   Das Docker-Image selbst benötigt je nach Registry Sichtbarkeit einen
   freigegebenen GHCR-Zugang (`read:packages`) oder eine Kunden-Registry.
   Der Quellcode muss dafür nicht öffentlich sein.
3. Interaktiven Installer starten:

   ```bash
   bash ops/install.sh
   ```

   Oder ohne Änderung testweise durchspielen:

   ```bash
   bash ops/install.sh --dry-run
   ```

4. Der Installer fragt HTTPS-Domain, Compose-Projektname, Image-Registry,
   PostgreSQL-Netzwerk (oder externe PostgreSQL-Verbindung)
   und Proxy-Anbindung (Docker-Netz oder lokaler Loopback-Port) ab.
5. Vor dem Schreiben zeigt er eine vollständige Zusammenfassung und verlangt
   eine **ausdrückliche Bestätigung**. Er schreibt nur eine lokale
   `.env` mit restriktiven Rechten und startet optional den eigenen
   Compose-Service. Kein `docker compose down`, keine Veränderungen an
   n8n, PostgreSQL oder vorhandenen Reverse-Proxys.
6. Der Systemadministrator stellt eine separate **eingeschränkte PostgreSQL-
   Rolle** und das Schema `ai_portal` bereit. Ein Backup der bestehenden
   Datenbank ist vor dem Browser-Setup erforderlich.
7. DNS, TLS und Proxyroute werden vom Kundenadministrator eingerichtet. Das
   Skript gibt das erwartete Proxy-Ziel aus, bearbeitet aber keine Caddyfiles
   oder fremde Proxy-Konfiguration.
   Der Proxy darf `/api/live` (Server-Sent Events) nicht puffern und lange
   Verbindungen (bis 10 Minuten) zulassen; Caddy tut das ohne Einstellung, nginx
   beachtet den gesendeten Header `X-Accel-Buffering: no`. Ohne Stream
   funktioniert das Portal weiter, Änderungen erscheinen dann bis zu einer Minute später.
8. `https://<kunden-domain>/setup` öffnen, Token ausschließlich aus lokalen
   Portal-Logs auslesen, DB testen und ersten Administrator anlegen.
   Die Einrichtung wird nach erfolgreichem Abschluss deaktiviert.

## Installationsvarianten

| Infrastruktur | Installer-Auswahl |
| --- | --- |
| n8n, PostgreSQL, Caddy im gemeinsamen Docker-Netz | DB-Netz angeben, Proxy-Netz identisch |
| PostgreSQL-/Proxy-Container in getrennten Netzen | DB-Netz und separates Proxy-Netz angeben |
| Externe PostgreSQL und Proxy in Docker | Kein DB-Netz, nur Proxy-Netz angeben |
| Proxy als Hostdienst | Proxy-Modus Host; Port auf 127.0.0.1 |
| Nur Vorschau | `--dry-run` |

## Sicherheit, Betrieb und Weitergabe

- **Kein direktes Curl|Bash mit unbekannten Installationsskripten:** Ein
  versioniertes, geprüftes Installationspaket verwenden.
- Das GitHub-Repository ist privat; Kunden benötigen nicht automatisch
  Zugriff darauf. Ein eigenes Distributionspaket/Registry-Berechtigung
  wird pro Kundeninstallation bereitgestellt. Das konkrete
  Distribution-/Lizenzmodell wird separat entschieden.
- Registry-Tokens nicht in die `.env` oder in GitHub-Commits schreiben.
  Docker-Login speichert Authentifizierungsdaten typischerweise in der lokalen
  Docker-Konfiguration; Zugriff auf den Server entsprechend beschränken.
- Die Konfiguration im Docker-Volume enthält DB-Zugangsdaten und
  Authentifizierungs-Secret. Das Volume und das `ai_portal`-Schema müssen
  geschützt und gesichert werden.
- Ohne `--tag` verwendet die Installation `latest`: das zuletzt erfolgreich
  gebaute und veröffentlichte Image aus dem `main`-Branch. Ein laufender
  Container aktualisiert sich nicht selbst; hierfür `bash ops/deploy.sh`
  erneut ausführen. Für einen Rollback lässt sich `--tag sha-<commit>` nutzen.
- Ein vorhandenes `.env` oder Portal-Volume wird durch den Installer
  **nicht überschrieben**. Updates mit `bash ops/deploy.sh` oder einem expliziten Tag durchführen.
- Der Installer kann keine PostgreSQL-Rechte ohne entsprechende
  Serveradministrationsrechte erzeugen. Er fordert bewusst keine
  Superuser-Datenbankpasswörter an.

## Updates und Funktionsprüfung

Vor Updates die lokale Konfiguration und das Schema `ai_portal` einschließlich Chat-Historie sichern; ein reines n8n-Workflow-Backup reicht nicht. Aus dem eigenen Installationsverzeichnis `bash ops/deploy.sh` ausführen; bei Bedarf mit `--tag sha-<commit>` auf ein unveränderliches Image zurückrollen. Nach erfolgreichem Start räumt `ops/deploy.sh` alte Portal-Images auf (behält das laufende und die zwei neuesten weiteren für einen Rollback, `PORTAL_KEEP_IMAGES` ändert die Anzahl; andere Images, Container und Volumes bleiben unberührt) und warnt ab 85 % belegtem Speicher, denn eine volle Platte legt Datenbank, n8n und Portal still. Datenbankmigrationen gesondert auf Kompatibilität prüfen: ein Image-Rollback ist kein automatischer Datenbank-Rollback. Nach dem Update Login, Admin-Zugriff, Verzeichnis und – bei konfigurierter Fassade – Chat inklusive Wiederöffnen eines eigenen Gesprächs prüfen. Keine fremden Compose-Stacks stoppen. Siehe [README](../README.md) für die aktuellen Installationsvarianten.

### Update aus dem Portal

Einmalig auf dem Server im Installationsverzeichnis `python3 ops/update-service.py install` ausführen (root, systemd, `docker-buildx-plugin`). Der Dienst läuft als root, weil nur root das Datenverzeichnis des Portals lesen kann; bei einem privaten Image braucht deshalb auch root die Registry-Anmeldung (`docker login`), selbst wenn `ops/deploy.sh` sonst unter einem anderen Benutzer läuft. Danach starten Administratoren Updates unter *System Setup › Update*. Der Dienst aktualisiert nur das Portal auf `latest` des eingestellten `PORTAL_IMAGE`, wie `ops/deploy.sh`; n8n und seine Workflows bleiben unberührt. Vorher sichert er das Schema `ai_portal` nach `backups/update-*.dump` (pg_dump in einem Wegwerf-Container `postgres:18-alpine` im Netzwerk des Portals, die letzten drei bleiben). Wird das neue Portal nicht gesund, startet das vorige Image wieder. `status` zeigt Versionen und letzten Fehler, `uninstall` entfernt den Dienst.

### Optional: Wartungsseite beim Neustart

Startet das Portal neu, antwortet es einige Sekunden nicht, und Besucher sehen die Fehlerseite ihres Browsers. Mit Caddy als Hostdienst lässt sich stattdessen `ops/maintenance.html` zeigen; sie lädt die Seite von selbst neu, sobald das Portal wieder antwortet. Der Installer ändert den Reverse Proxy nicht, deshalb einmal von Hand: `install -D -m 644 ops/maintenance.html /etc/caddy/xforce/maintenance.html`, den Block in die Portal-Site der Caddyfile hinter `reverse_proxy` einfügen, dann `caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy`.

```
handle_errors {
	@down {
		expression {err.status_code} == 502
		method GET HEAD
		header Accept *text/html*
	}
	handle @down {
		root * /etc/caddy/xforce
		rewrite * /maintenance.html
		header Cache-Control no-store
		header Retry-After 5
		file_server {
			status 503
		}
	}
}
```

Läuft Caddy im Container, muss die Datei dort eingebunden sein und `root` auf ihren Ordner im Container zeigen.

## Optional: KI-Stimme zum Vorlesen

Auf dem Smartphone liest das Portal Antworten auf Wunsch vor. Für eine natürliche Stimme von OpenAI auf dem Zielserver in der geschützten `.env` eintragen und danach normal deployen:

```
OPENAI_SPEECH_KEY=<eigener OpenAI-Schlüssel>
# optional: marin (Standard), cedar, alloy, ash, ballad, coral, echo, sage, shimmer, verse
OPENAI_SPEECH_VOICE=marin
```

Am besten ein eigener Schlüssel in einem eigenen OpenAI-Projekt mit Budgetgrenze: Diese Kosten erscheinen nicht im Verbrauch des Portals. Der vorgelesene Text geht an OpenAI; Portal und Browser speichern keinen Ton. Der Container braucht ausgehend Zugriff auf `api.openai.com` (Port 443, WebSocket). Ohne Schlüssel spricht die Stimme des Geräts. Fehler stehen im Containerlog unter „Vorlesen fehlgeschlagen“.

## Optional: Passwort vergessen per E-Mail

Im Portal unter *System Setup → E-Mail → Systemkonto einrichten* (Administratoren): Server, Port, Anmeldename, Passwort, Absenderadresse und -name. Das Portal meldet sich vor dem Speichern beim SMTP-Server an und speichert nur bei Erfolg in `mail-config.json` im Portal-Datenverzeichnis (Rechte 600, gehört zur Sicherung des Konfigurationsvolumes); das Passwort wird nie wieder angezeigt. *Testmail an mich senden* schickt eine Mail an die eigene Portal-Adresse. Ein gespeicherter Portal-Zugang hat Vorrang und gilt ohne Neustart.

Rückfall ohne Portal-Zugang: Auf dem Zielserver in der geschützten lokalen `.env` (`chmod 600 .env`) die Variablen `SMTP_HOST`, `SMTP_PORT` (Standard 587, 465 für implizites TLS), `SMTP_USER`, `SMTP_PASSWORD` und `SMTP_FROM` (reine Absenderadresse) des eigenen Mailservers eintragen. TLS/STARTTLS mit gültigem Zertifikat ist erforderlich. Absender und SMTP-Zugang müssen beim Anbieter freigegeben sein. Keine Zugangsdaten in GitHub oder Chat übermitteln. Ausgehende SMTP-Verbindungen des Containers müssen zulässig sein. Danach den Portal-Service mit dem normalen Deployment aktualisieren. Ohne vollständige Konfiguration bleibt der Login verfügbar, Passwort-Reset verweist an den Administrator. Ein generischer SMTP-Fehler erscheint nur im Serverlog; ein akzeptierter Reset-Auftrag garantiert keine E-Mail-Zustellung. Reverse-Proxy-Logs für Reset-URLs so konfigurieren, dass Token/Querystrings nicht protokolliert werden; clientseitige IP-Header am Proxy absichern.

Dasselbe Systemkonto verschickt die E-Mail-Benachrichtigungen der Nachrichtenzentrale, die jeder Benutzer unter *Profil → Benachrichtigungen* einschaltet. Der Versandlauf läuft im Portal-Prozess alle 5 Minuten (erster Lauf eine Minute nach dem Start, nur nach abgeschlossener Einrichtung, bei mehreren Portal-Prozessen nur einer gleichzeitig per PostgreSQL-Advisory-Lock). Links in den E-Mails nutzen `BETTER_AUTH_URL`; ohne gültige Adresse wird nichts verschickt. Die Tabellen `ai_portal.notification_settings` und `ai_portal.notifications_sent` legt das Portal selbst an; sie gehören zur Sicherung von `ai_portal`. Abnahme: *Testmail an mich senden*, dann *Sofort (gebündelt)* speichern und eine Freigabe oder Abnahme auslösen; nach höchstens etwa 5 Minuten kommt genau eine E-Mail, bei weiteren Läufen keine zweite.

Web Push (Mitteilungen aufs Gerät) braucht kein Systemkonto: Das Portal erzeugt beim ersten Gebrauch ein VAPID-Schlüsselpaar in `push-vapid.json` im Portal-Datenverzeichnis (Rechte 600) – mit sichern, sonst müssen alle Benutzer Push auf ihren Geräten neu einschalten. Der Portal-Container braucht ausgehendes HTTPS zu den Push-Diensten der Browser (u. a. `fcm.googleapis.com`, `*.push.apple.com`, `updates.push.services.mozilla.com`). Die Tabellen `ai_portal.push_subscriptions` und `ai_portal.push_sent` legt das Portal selbst an. Abnahme: unter *Profil → Benachrichtigungen* *Push auf diesem Gerät* einschalten, *Testnachricht senden*, dann von einem zweiten Konto eine Chat-Nachricht schicken.

Abnahme mit einem eigenen Testkonto: Link empfangen, falsches Bestätigungspasswort ablehnen, Passwort ändern, alte Sessions und altes Passwort ablehnen, neues Passwort akzeptieren, denselben Link erneut ablehnen. Unbekannte Adresse muss dieselbe Bestätigung erhalten. Kein Schema-Update für diese Funktion erforderlich; normale Auth-Tabellen müssen bereits eingerichtet sein.

## Manuelle Installation ohne Assistent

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

### Installationsparameter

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

## Chat-Historie und Backup

Bei der ersten authentifizierten Chat-Anfrage werden **zwei Tabellen** im
bereits vorhandenen Portal-Schema `ai_portal` angelegt:
`ai_portal.conversations` und `ai_portal.messages`.
Der Portal-Datenbankbenutzer braucht dafür CREATE **im eigenen Schema**.
An n8n-Tabellen oder n8n-Workflows wird nichts geändert.

- Nur der angemeldete Besitzer kann Gespräche lesen, fortsetzen, umbenennen, anheften und löschen. Angeheftete Gespräche werden in der zusätzlichen Spalte `pinned_at` gespeichert, die beim Start automatisch ergänzt wird.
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
