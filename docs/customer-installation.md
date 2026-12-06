# Interaktiver Kundeninstaller

AI-XForce ist ein eigenständig deploybarer Zusatzcontainer zu einer vorhandenen PostgreSQL-Instanz. Für Login, Benutzerverwaltung und Portal-Setup ist n8n nicht erforderlich. Für Agentenverzeichnis und Chat wird optional die geschützte fachliche n8n-Fassade nach [Workforce-Integration](workforce-integration.md) bereitgestellt und konfiguriert. Der Installer verändert bestehende n8n-Workflows nicht.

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

Vor Updates die lokale Konfiguration und das Schema `ai_portal` einschließlich Chat-Historie sichern; ein reines n8n-Workflow-Backup reicht nicht. Aus dem eigenen Installationsverzeichnis `bash ops/deploy.sh` ausführen; bei Bedarf mit `--tag sha-<commit>` auf ein unveränderliches Image zurückrollen. Datenbankmigrationen gesondert auf Kompatibilität prüfen: ein Image-Rollback ist kein automatischer Datenbank-Rollback. Nach dem Update Login, Admin-Zugriff, Verzeichnis und – bei konfigurierter Fassade – Chat inklusive Wiederöffnen eines eigenen Gesprächs prüfen. Keine fremden Compose-Stacks stoppen. Siehe [README](../README.md) für die aktuellen Installationsvarianten.

## Optional: Passwort vergessen per E-Mail

Auf dem Zielserver in der geschützten lokalen `.env` (`chmod 600 .env`) die Variablen `SMTP_HOST`, `SMTP_PORT` (Standard 587, 465 für implizites TLS), `SMTP_USER`, `SMTP_PASSWORD` und `SMTP_FROM` (reine Absenderadresse) des eigenen Mailservers eintragen. TLS/STARTTLS mit gültigem Zertifikat ist erforderlich. Absender und SMTP-Zugang müssen beim Anbieter freigegeben sein. Keine Zugangsdaten in GitHub oder Chat übermitteln. Ausgehende SMTP-Verbindungen des Containers müssen zulässig sein. Danach den Portal-Service mit dem normalen Deployment aktualisieren. Ohne vollständige Konfiguration bleibt der Login verfügbar, Passwort-Reset verweist an den Administrator. Ein generischer SMTP-Fehler erscheint nur im Serverlog; ein akzeptierter Reset-Auftrag garantiert keine E-Mail-Zustellung. Reverse-Proxy-Logs für Reset-URLs so konfigurieren, dass Token/Querystrings nicht protokolliert werden; clientseitige IP-Header am Proxy absichern.

Abnahme mit einem eigenen Testkonto: Link empfangen, falsches Bestätigungspasswort ablehnen, Passwort ändern, alte Sessions und altes Passwort ablehnen, neues Passwort akzeptieren, denselben Link erneut ablehnen. Unbekannte Adresse muss dieselbe Bestätigung erhalten. Kein Schema-Update für diese Funktion erforderlich; normale Auth-Tabellen müssen bereits eingerichtet sein.

## Neue isolierte Community-Infrastruktur (Entwicklung)

`bash ops/install-community.sh xforce-example https://portal.example.org 5679 3181 --dry-run` zeigt eine neue Instanz an; ohne `--dry-run` fragt das Skript ausdrücklich nach Bestätigung. Es erstellt ausschließlich einen neuen Compose-Stack mit eigenen DB-, n8n- und Portal-Volumes, separaten Datenbankrollen, pgvector und Agent-Log-Schema. n8n und Portal sind nur auf Loopback veröffentlicht; n8n-Administration über SSH-Tunnel, Portal über HTTPS-Proxy. Existierende Installationskonfigurationen, Projekte und Volumes werden nicht übernommen. Zugangsdaten werden lokal zufällig erzeugt. Offline können die benötigten OCI-Images vorab geladen werden; externe LLM-/SMTP-Dienste erfordern weiterhin Netzwerkzugriff oder lokal konfigurierte Alternativen. Der Stack ist noch nicht als Gesamtinstallation freigegeben: Die Provisionierung ist implementiert, aber noch nicht gegen die Zielversion von n8n integriert getestet. Credentials, Aktivierung und Ende-zu-Ende-Abnahme stehen aus. Die bestehende Portal-Installation bleibt unverändert.

### n8n-Provisionierung (noch nicht freigegeben)

Keine native Node.js-Installation erforderlich: `bash ops/provision-community.sh` verwendet das bereits lokal vorhandene Image des dedizierten Portal-Containers per Image-ID. Der Host prüft Projekt, Loopback-Port und Datenbankrolle; der kurzlebige Container nutzt das Host-Netz ausschließlich für den lokalen API-Aufruf, ohne Docker-Socket, ohne zusätzliche Linux-Capabilities und mit schreibgeschütztem Root-Dateisystem. Das eigene Installationsverzeichnis wird für lokale Quittungen und Bindings eingebunden. Im neuen n8n einen Owner und API-Key anlegen; die benötigten Credentials lokal erstellen. Eine private JSON-Datei mit `credentials` (je Schlüssel aus n8n/manifest.json ein Objekt mit `id` und `name`) erstellen; optional `smtp` plus `approvalRecipient` und/oder `googlePalmApi`. Die beiden internen HTTP-Credentials benötigen denselben internen Header; das Portal-Credential verwendet den separaten X-Internal-Token. Keine Secrets in der JSON-Datei speichern.

```bash
read -rs -p "n8n API key: " N8N_API_KEY; echo
export N8N_API_KEY
bash ops/provision-community.sh xforce-example bindings.json --check
bash ops/provision-community.sh xforce-example bindings.json --apply
unset N8N_API_KEY
```

Nur auf einer nachweislich leeren, isolierten Instanz ausführen. Das Skript erzeugt acht Tabellen, neutrale Seed-Daten und 20 beziehungsweise 21 inaktive Workflows; reale IDs werden dynamisch gebunden. Die lokale Provisionierungsquittung verhindert Wiederholungen nach Teilfehlern. Bei Fehlern nicht blind erneut starten: Zustand prüfen. Keine Aktivierung oder Löschung durch das Skript. API-Vertrag von n8n 2.49.9 muss vor produktiver Freigabe praktisch geprüft werden.

### Automated credentials (first installation only)

For a fresh dedicated instance, use `--auto-check` before `--auto-apply` with the same project and a new bindings output filename. Set `N8N_API_KEY` and `XFORCE_OPENAI_API_KEY` via private shell input; optionally `XFORCE_GEMINI_API_KEY`, or `XFORCE_APPROVAL_RECIPIENT`, `XFORCE_SMTP_HOST`, `XFORCE_SMTP_USER`, `XFORCE_SMTP_PASSWORD`, `XFORCE_SMTP_PORT`. No secrets in bindings. The installer generates isolated internal and portal tokens, uses the local database password, checks live credential schemas and creates credentials through the local n8n API. The portal token is saved in a local mode-0600 file `community-PROJECT.portal-token` for the portal administrator to configure with the directory endpoint. The receipt blocks retries after any partial write; inspect before recovery. Workflows remain inactive. Do not use on a preconfigured instance. Integration validation is still required.
