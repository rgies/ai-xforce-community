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
- Freigegebene Community-Versionen werden über GitHub Releases verteilt. Solange Repository oder Registry privat sind, ist ein autorisierter Download beziehungsweise Registry-Zugang nötig.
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

## Download einer freigegebenen Community-Version

Voraussetzungen: Bash, curl, unzip, tar, sha256sum, Docker Engine und Compose V2. Ein neues Zielverzeichnis wählen (vorhandene Installationen werden nicht überschrieben).

```bash
curl -fL https://github.com/rgies/ai-xforce-community/releases/latest/download/download-community.sh -o download-community.sh
# Skript vor Ausführung prüfen.
bash download-community.sh latest /opt/ai-xforce-example
cd /opt/ai-xforce-example
bash ops/install-community.sh xforce-example https://portal.example.org 5679 3181 --dry-run
bash ops/install-community.sh xforce-example https://portal.example.org 5679 3181
```

Statt latest kann eine konkrete veröffentlichte Version (z.B. v0.1.0) angegeben werden. ZIP und enthaltenes TAR werden jeweils per SHA256 verifiziert; das Portal-Image nutzt standardmäßig die passende Release-Version. Die Prüfsummen dienen der Integritätsprüfung, nicht als unabhängige Signatur. Nur vertrauenswürdige Release-Assets verwenden.

Offline: download-community.sh, ai-xforce-installer.zip und ai-xforce-installer.zip.sha256 auf den Server übertragen, benötigte OCI-Images vorher exportieren und dort mit docker load laden. Dann:

```bash
bash download-community.sh v0.1.0 /opt/ai-xforce-example ai-xforce-installer.zip ai-xforce-installer.zip.sha256
```

Die Versionsnummer durch die tatsächlich gelieferte Version ersetzen. Externe Modell- und Maildienste benötigen weiterhin entsprechende Erreichbarkeit.

### Reverse-Proxy-Sicherheit

Portal nur über den vertrauenswürdigen HTTPS-Proxy zugänglich machen. Der Proxy muss den für die Login-Ratenbegrenzung verwendeten IP-Header überschreiben, nicht ungeprüft vom Client übernehmen. Für direkt erreichbares Caddy beispielsweise im reverse_proxy-Block: `header_up X-XForce-Client-IP {remote_host}`. In der lokalen Community-Env-Datei `XFORCE_CLIENT_IP_HEADER=x-xforce-client-ip` setzen. Bei mehreren Proxy-Stufen stattdessen die tatsächliche vertrauenswürdige IP-Kette anhand der Infrastruktur konfigurieren; `XFORCE_TRUSTED_PROXIES` akzeptiert kommagetrennte vertrauenswürdige Proxy-Adressen bzw. CIDRs, niemals das gesamte Internet. Direkten Zugriff auf den Portal-Port verhindern. Nach Änderungen nur den eigenen Portal-Dienst neu erstellen. Ratenbegrenzung mit zwei Clients und gefälschten Forwarding-Headern testen.

Globale Header verhindern Framing, MIME-Sniffing und unsichere Einbettung; HSTS gilt über HTTPS ohne Subdomain-Preload. Die CSP ist bewusst eine kompatible Basispolicy und keine umfassende Script-/XSS-Policy; eine strengere Nonce-Policy erfordert gesonderte Rendering- und Funktionstests.

## Neue isolierte Community-Infrastruktur

`bash ops/install-community.sh xforce-example https://portal.example.org 5679 3181 --dry-run` zeigt eine neue Instanz an; ohne `--dry-run` fragt das Skript ausdrücklich nach Bestätigung. Es erstellt ausschließlich einen neuen Compose-Stack mit eigenen DB-, n8n- und Portal-Volumes, separaten Datenbankrollen, pgvector und Agent-Log-Schema. n8n und Portal sind nur auf Loopback veröffentlicht; n8n-Administration über SSH-Tunnel, Portal über HTTPS-Proxy. Existierende Installationskonfigurationen, Projekte und Volumes werden nicht übernommen. Zugangsdaten werden lokal zufällig erzeugt. Offline können die benötigten OCI-Images vorab geladen werden; externe LLM-/SMTP-Dienste erfordern weiterhin Netzwerkzugriff oder lokal konfigurierte Alternativen. Der Stack ist noch nicht als Gesamtinstallation freigegeben: Die Provisionierung ist implementiert, aber noch nicht gegen die Zielversion von n8n integriert getestet. Credentials, Aktivierung und Ende-zu-Ende-Abnahme stehen aus. Die bestehende Portal-Installation bleibt unverändert.

### n8n-Provisionierung (noch nicht freigegeben)

Keine native Node.js-Installation erforderlich: `bash ops/provision-community.sh` verwendet das bereits lokal vorhandene Image des dedizierten Portal-Containers per Image-ID. Der Host prüft Projekt, Loopback-Port und Datenbankrolle; der kurzlebige Container nutzt das Host-Netz ausschließlich für den lokalen API-Aufruf, ohne Docker-Socket, ohne zusätzliche Linux-Capabilities und mit schreibgeschütztem Root-Dateisystem. Das eigene Installationsverzeichnis wird für lokale Quittungen und Bindings eingebunden. Im neuen n8n einen Owner und den **AI-XForce Provisioning Key** anlegen (siehe unten); die benötigten Credentials lokal erstellen. Eine private JSON-Datei mit `credentials` (je Schlüssel aus n8n/manifest.json ein Objekt mit `id` und `name`) erstellen; optional `smtp` plus `approvalRecipient` und/oder `googlePalmApi`. Die beiden internen HTTP-Credentials benötigen denselben internen Header; das Portal-Credential verwendet den separaten X-Internal-Token. Keine Secrets in der JSON-Datei speichern.

```bash
read -rs -p "AI-XForce Provisioning Key: " N8N_API_KEY; echo
export N8N_API_KEY
bash ops/provision-community.sh xforce-example bindings.json --check
bash ops/provision-community.sh xforce-example bindings.json --apply
unset N8N_API_KEY
```

Nur auf einer nachweislich leeren, isolierten Instanz ausführen. Das Skript erzeugt acht Tabellen, neutrale Seed-Daten und 20 beziehungsweise 21 inaktive Workflows; reale IDs werden dynamisch gebunden. Die lokale Provisionierungsquittung verhindert Wiederholungen nach Teilfehlern. Bei Fehlern nicht blind erneut starten: Zustand prüfen. Das aktuelle Skript publiziert die importierten Workflows nach Abhängigkeitsprüfung; es löscht keine Ressourcen. API-Vertrag von n8n 2.49.9 muss vor produktiver Freigabe praktisch geprüft werden.

### Automatische Credentials (Erstinstallation)

1. Auf dem Arbeitsplatz einen SSH-Tunnel öffnen: `ssh -N -L 127.0.0.1:5679:127.0.0.1:5679 BENUTZER@SERVER` (Port an die Installation anpassen). Im Browser `http://127.0.0.1:5679` öffnen, einen Owner anlegen oder anmelden. Unter Settings > n8n API > Create an API key einen Key namens **AI-XForce Provisioning Key** erzeugen. Volle API-Rechte (alle Scopes, sofern auswählbar) und eine begrenzte Laufzeit von 30 Tagen wählen. Nur die neue Instanz verwenden. Der Key dient ausschließlich der Einrichtung und administrativen Abnahme; nach erfolgreicher Aktivierung und Funktionsprüfung widerrufen. Für spätere administrative Wartung ggf. einen neuen Key erzeugen.
2. OpenAI API-Key: auf https://platform.openai.com/api-keys im eigenen Projekt einen Secret Key erstellen; Abrechnung und Modellzugriff sicherstellen. Dieser Key bleibt für Agenten im n8n-Credential erforderlich.
3. Optional Gemini: in Google AI Studio unter https://aistudio.google.com/apikey einen API-Key erzeugen. Optional E-Mail: SMTP-Host, Port (465 oder 587), Benutzer, Passwort beim Mailanbieter ermitteln und eine Freigabe-E-Mail-Adresse wählen. Das Skript fragt optionale Werte interaktiv ab, sofern sie nicht bereits gesetzt sind. Alternativ diese Werte vor dem Aufruf lokal setzen (`XFORCE_GEMINI_API_KEY`, `XFORCE_APPROVAL_RECIPIENT`, `XFORCE_SMTP_HOST`, `XFORCE_SMTP_USER`, `XFORCE_SMTP_PASSWORD`, `XFORCE_SMTP_PORT`); Secrets mit `read -rs` eingeben und exportieren, nie in die Shell-Historie schreiben. Ohne SMTP bleibt die E-Mail-Funktion deaktiviert.
4. `bash ops/provision-community.sh xforce-example bindings.json --auto-check` ausführen. Fehlende Pflicht-Keys werden verdeckt abgefragt; keine Secrets im Chat oder GitHub teilen. Erst nach erfolgreicher Prüfung `bash ops/provision-community.sh xforce-example bindings.json --auto-apply` ausführen.
5. Das Skript erzeugt interne Tokens und Credentials, nutzt das lokale DB-Passwort und prüft die Live-Schemas. Der Portal-Token liegt in `community-PROJECT.portal-token` (0600); zur Verbindung des Portals mit dem Directory-Endpunkt verwenden. Die Quittung verhindert erneute Ausführung nach Teilfehlern. Das Skript publiziert die Workflows in mehreren Durchläufen und verbindet das Portal mit dem geschützten Verzeichnis; die fachliche Abnahme erfolgt anschließend. Keine bestehenden Instanzen provisionieren. Live-Integration noch nicht freigegeben.

### Bestehende Community-Workflows aktualisieren

Neue geprüfte Release-Dateien separat entpacken; das bisherige Installationsverzeichnis und seine Vorlagen nicht überschreiben. Der Updater verwendet die lokale vollständige Provisionierungsquittung, vorhandene Bindings und den dedizierten n8n-Container. Keine neuen Tabellen, Credentials oder Workflows; keine Portal- oder Datenbankmigration. Erweiterungen mit neuen Ressourcen benötigen einen eigenen Migrationsschritt.

```bash
export XFORCE_INSTALL_DIR=/opt/ai-xforce-example
bash /pfad/zum/neuen-release/ops/update-community.sh xforce-example bindings.json --check
# Wartungsfenster: keine parallele n8n-Bearbeitung oder laufende Agentenaufträge.
bash /pfad/zum/neuen-release/ops/update-community.sh xforce-example bindings.json --apply
unset XFORCE_INSTALL_DIR
```

Die Vorschau vergleicht geänderte Vorlagen mit dem Live-Stand und bricht bei Abweichungen ab. Vor Apply vollständiges Datenbank- und Volume-Backup erstellen. Der Updater sichert zusätzlich die betroffenen Workflow-JSONs privat, behält bestehende IDs bei, publiziert die Änderungen und versucht bei einem Fehler die vorherige Konfiguration wiederherzustellen. Bei nicht bestätigtem Rollback oder unterbrochener Ausführung nicht automatisch erneut starten. Nach Erfolg wird die lokale Workflow-Baseline fortgeschrieben. Der Update-Pfad ist bis zur realen Abnahme als Entwicklungsversion zu behandeln.

### Funktionsumfang der aktuellen Entwicklungsversion

Aufgaben: Administratoren können ihre eigenen manuellen Einzelagenten-Aufgaben erstellen, bearbeiten, starten und Ergebnisse prüfen. Zeitsteuerung, Workflow-Aufgaben, Teamaufgaben und endgültiges Löschen sind noch nicht implementiert bzw. freigegeben und sind verbindliche Abnahmekriterien für die vollständige Community-Installation. Bei unbestätigten Ausführungen den n8n-Verlauf prüfen; kein automatischer Neustart. Prompt-Pflege unterstützt Master und Brain-Ingestion mit Versions- und Konfliktprüfung. Die E-Mail-Funktion benötigt konfigurierte SMTP-Zugangsdaten und einen Freigabeempfänger; Aufgaben dürfen noch keine E-Mails auslösen.

**Verbindlicher Release-Umfang Aufgaben (Entscheidung 07.12.2026):** Vollständiger bestehender Aufgabenvertrag einschließlich einmaliger und wiederkehrender Zeitsteuerung (auch erweiterte Kalenderregeln), Workflow-Zuordnung per Tag XForce Task, Teamaufträgen, Freigabe/Abnahme, dauerhaft aktiven Aufgaben, Archivierung und revisionsgesichertem Löschen. Normale Nutzer und Administratoren entsprechend dem bestehenden Aufgaben-Berechtigungsvertrag. Der n8n-Scheduler muss ohne Portal laufen. Keine dauerhafte Vollrechte-Provisioning-Credential für den Scheduler; Workflow-Freigabe und Ausführung separat und minimal berechtigen. Keine FFW-Workflows, Identitäten oder Daten übernehmen. Erst die real validierte vollständige Implementierung darf als vollwertige Workshop-Version freigegeben werden.
