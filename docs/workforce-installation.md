# Komplette Installation mit n8n (Workforce-Paket)

Diese Variante installiert PostgreSQL (mit pgvector), n8n und das Portal als eigenes Compose-Projekt und spielt die AI-XForce-Kernworkflows aus `n8n/workflows` ein. Sie ist für neue Server und Schulungs- oder Testinstanzen gedacht. Bestehende n8n-Installationen werden damit nicht verändert; dort nur `ops/n8n-install.mjs` gezielt verwenden (siehe `n8n/README.md`).

## Server vorbereiten (einmalig)

Ubuntu/Debian, root, DNS-Einträge für Portal- und n8n-Domain zeigen auf den Server, Ports 80/443 offen.

```bash
git clone https://github.com/rgies/ai-xforce-community.git /opt/ai-xforce-community
bash /opt/ai-xforce-community/ops/server-setup.sh
```

Das Skript installiert Docker (offizielles apt-Repository) und Caddy (automatisches HTTPS). Jede Installation bekommt eine eigene Datei in `/etc/caddy/xforce`; sie leitet alles außer den n8n-Metriken (`/metrics`, bleiben intern) weiter und wird bei `update` neu geschrieben. Antwortet das Portal nicht, etwa beim Neustart während eines Updates, zeigt Caddy Besuchern eine Wartungsseite (`ops/maintenance.html`), die sich von selbst wieder schließt; bestehende Installationen bekommen sie mit dem nächsten `update`, sie greift ab dem Neustart danach. HTTP/3 (QUIC über UDP) ist abgeschaltet (`ops/caddy-http2-only.sh`, globale Caddy-Option `protocols h1 h2`): Über manche Mobilfunkzugänge kommt UDP nicht zuverlässig zum Server durch, und Chrome bleibt dann an der gestörten Verbindung hängen, statt auf TCP zurückzufallen. Seiten laden in diesem Fall nicht, obwohl Server und Portal gesund sind. Für bereits eingerichtete Server einmal `bash /opt/ai-xforce-community/ops/caddy-http2-only.sh` ausführen; das Skript prüft die Konfiguration, legt eine Sicherung an und startet Caddy neu (ein Neuladen ließe den UDP-Port offen; alle Seiten des Servers sind wenige Sekunden nicht erreichbar). Danach den Browser einmal komplett neu starten, damit er die alte HTTP/3-Verbindung verwirft.

## Installation anlegen

```bash
bash /opt/ai-xforce-community/ops/workforce-instance.sh create ws1 \
  --portal-domain ws1.example.com --n8n-domain n8n-ws1.example.com \
  --admin-email admin@example.com --company "Beispiel GmbH"
```

Ablauf: Secrets und Ports erzeugen, Container starten, n8n-Owner aus der Konfiguration übernehmen, n8n-API-Key anlegen, Kernworkflows installieren, Portal einrichten (Datenbank, Administrator) und mit n8n verbinden, Caddy-Route schreiben. Zugangsdaten stehen danach in `/opt/xforce-instances/ws1/zugang.txt` (nur root lesbar). Portal und n8n nutzen dieselbe E-Mail und dasselbe Passwort.

`--company` ist der Firmenname für die KI-Mitarbeiter in n8n und zugleich die Kennung über der Wortmarke auf der Login-Seite (`PORTAL_BRAND_LABEL` in der `.env`, max. 60 Zeichen, sonst `AI WORKFORCE`). Ein vorhandener Wert bleibt erhalten; zum Ändern die Zeile in `/opt/xforce-instances/ws1/.env` anpassen und `update` ausführen. Ältere Installationen bekommen den Wert beim nächsten `update`.

## OpenAI-Key

Ohne Key laufen alle Workflows, die KI-Antworten schlagen aber fehl. Key setzen (Eingabe verdeckt, nicht in der Shell-Historie):

```bash
bash /opt/ai-xforce-community/ops/workforce-instance.sh openai-key ws1
```

Alternativ in n8n das Credential „AI-XForce OpenAI“ bearbeiten.

Optional: Für die OpenAI-Rechnungskosten im Activity Center braucht die Installation zusätzlich einen OpenAI-Admin-Key (`sk-admin-…`, anzulegen unter *Organization settings → Admin keys* mit der Berechtigung **Read only**). Read only genügt und wird empfohlen, weil das Portal die Kosten nur liest; ein Key mit Schreibrechten könnte z. B. weitere Keys anlegen. Ein normaler API-Key reicht dafür nicht. Das Skript prüft den Key gegen die OpenAI-Kosten-API und setzt ihn erst dann (Eingabe verdeckt):

```bash
bash /opt/ai-xforce-community/ops/workforce-instance.sh openai-admin-key ws1
```

Der Admin-Key zeigt die Kosten der ganzen OpenAI-Organisation. Auf Demo- oder Workshop-Installationen sehen das alle Administratoren; dort besser eine eigene OpenAI-Organisation verwenden oder die Anzeige über `openAiCostProjectIds` (Configuration-Node der Activity API) auf Projekte begrenzen.

## Aktualisieren

```bash
git -C /opt/ai-xforce-community pull
bash /opt/ai-xforce-community/ops/workforce-instance.sh update ws1
```

`update` holt das aktuelle Portal-Image, startet fehlende Container und spielt die Workflows erneut ein (gleiche IDs, neue Version). Daten in Tabellen und Datenbank bleiben erhalten (außer Spalten, die der Kern ausmustert: `retiredColumns` in `n8n/seed/data-tables.json`, derzeit u. a. `Personnel.belbin` und `Email Settings.approvalRecipient`; sie werden nach dem Veröffentlichen der Workflows entfernt), ebenso die im Portal angelegten Skills, Experten und Stakeholder. Andere Änderungen, die in dieser Instanz direkt an Kernworkflows gemacht wurden, werden überschrieben.

### Aus dem Portal

Administratoren können dasselbe Update unter *System Setup › Update* starten. Ausgeführt wird es vom Update-Dienst auf dem Server (`ops/update-service.py`, systemd). `create` und `update` richten ihn mit ein; bestehende Installationen bekommen ihn also mit dem nächsten `update` im Terminal, oder einzeln:

```bash
python3 /opt/ai-xforce-community/ops/update-service.py install ws1     # ohne Name: alle Installationen
python3 /opt/ai-xforce-community/ops/update-service.py status          # Versionen und letzter Fehler
python3 /opt/ai-xforce-community/ops/update-service.py uninstall ws1   # entfernen; `update` richtet ihn dann nicht wieder ein
```

Ablauf: Sicherung von Portal- und n8n-Datenbank nach `/opt/xforce-instances/ws1/backups/update-*.dump` (die letzten drei bleiben), Image laden und Programmordner auf genau dessen Commit bringen (`git merge --ff-only`; eigene Änderungen darin verhindern das Update), Portal starten, `update`, `check`. Wird das neue Portal nicht gesund, startet das vorige Image wieder, bevor ein Workflow verändert wurde. Schlagen erst die Workflows oder Prüfungen fehl, bleibt das neue Portal stehen und das Update lässt sich wiederholen. Die Sicherungen werden nie automatisch zurückgespielt (`pg_restore`). Einmal täglich sucht der Dienst nach einer neuen Version; installiert wird nur auf Knopfdruck. Benötigt `docker-buildx-plugin` (kommt mit `ops/server-setup.sh`). Protokoll: `journalctl -u ai-xforce-update-instance-ws1.service`.

`update` ändert die n8n-Version nicht; sie steht fest in der `.env` der Installation (`N8N_IMAGE`). Dafür gibt es einen eigenen Befehl.

## n8n aktualisieren

```bash
bash /opt/ai-xforce-community/ops/workforce-instance.sh n8n-update ws1          # letzte Version 2.x
bash /opt/ai-xforce-community/ops/workforce-instance.sh n8n-update ws1 2.50.23  # bestimmte Version 2.x.y
```

**Bleibt immer auf Version 2.** Ohne Angabe nimmt der Befehl die letzte Version der 2er-Linie (`release-v2` im npm-Verzeichnis von n8n), nie `latest` oder `stable`, die auf Docker Hub auf Version 3 zeigen. Eine andere Hauptversion, ein beweglicher Tag, eine ältere Version oder ein Image mit abweichendem Inhalt bricht ab, bevor etwas geändert wird.

Ablauf: Image holen und prüfen, n8n anhalten, n8n-Datenbank nach `/opt/xforce-instances/ws1/backups/` sichern, neue Version starten, Installation prüfen (wie `check`). n8n ist dabei kurz nicht erreichbar, laufende Ausführungen werden abgebrochen; am besten zu einer ruhigen Zeit starten. Startet die neue Version nicht (bis zu zehn Minuten Wartezeit), stellt der Befehl Datenbank und alte Version selbst wieder her. Portal, Portal-Datenbank und Kernworkflows bleiben unverändert.

Die Sicherungen enthalten alle Inhalte aus n8n (Zugangsdaten verschlüsselt), sind nur für root lesbar und werden nicht automatisch gelöscht. Dateien im n8n-Volume (z. B. Binärdaten) sind nicht enthalten; das Update ändert sie nicht.

## Zurücksetzen

```bash
bash /opt/ai-xforce-community/ops/workforce-instance.sh reset ws1
```

Setzt eine Installation auf den Zustand direkt nach `create` zurück, etwa nach einem Workshop. Zur Sicherheit muss der Name der Installation eingetippt werden. Gelöscht werden alle Container und Volumes dieser Installation (n8n mit Workflows, Credentials und Ausführungen, Datenbank mit Company Brain und Wissen, Portal mit Benutzern, Chats und Einstellungen) sowie der SMTP-Zugang. Erhalten bleiben Domains, Ports, Firma, Admin-E-Mail und Passwort (`zugang.txt`, gilt wieder für Portal und n8n) und die per Skript gesetzten OpenAI-Keys (API-Key und Admin-Key): Das Skript liest sie vorher aus n8n aus, hält sie nur im Arbeitsspeicher und setzt sie nach der Neuinstallation wieder. Ist ein Key nicht lesbar (n8n läuft nicht), fragt das Skript, ob ohne ihn fortgefahren werden soll. Andere Installationen auf demselben Server sind nicht betroffen; das Portal-Image wird nicht aktualisiert (dafür `update`).

## E-Mail

KI-Mitarbeiter können E-Mails über einen SMTP-Zugang pro Installation senden. Empfänger ist immer die Person, die den Auftrag gibt, mit ihrer Anmeldeadresse im Portal; der Agent kann ihn nicht wählen. Ohne bekannte Adresse wird nichts gesendet. Geplante Aufgaben nutzen die Adresse, die beim Speichern der Aufgabe galt. Absender ist die angegebene Adresse mit dem Namen des KI-Mitarbeiters.

```bash
bash /opt/ai-xforce-community/ops/workforce-instance.sh smtp ws1
```

Fragt Server, Port, Benutzer, Passwort (verdeckt) und Absenderadresse ab. Das Passwort geht nur ins n8n-Credential „AI-XForce SMTP“, die Absenderadresse in die Datentabelle **Email Settings**. Fehlt die Tabelle noch (Installation vor diesem Update), legt der Befehl sie über den Installer an.

**Email Settings** (genau eine Zeile, fachlich führend, auch ohne Portal in n8n pflegbar): `mode` (1 = kein Versand, 2 = Versand über das Systemkonto, 3 = Systemkonto mit Absender aus der Personalakte, 4 = eigenes Postfach je KI-Mitarbeiter, Tabelle *Email Accounts*), `senderEmail` (Absenderadresse). Der Installer befüllt die Tabelle nur, solange sie leer ist, mit `emailSender` aus `instance.json`; `update` überschreibt sie nicht mehr. `smtp` ändert nur die Absenderadresse, nie den Modus. *Email - Send* liest Modus und Absender bei jedem Versand. Die frühere Spalte `approvalRecipient` (Freigabeempfänger) entfernt `update`; ein gefüllter Wert steht danach als interner Eintrag in *Email Allowlist*, `emailApprovalRecipient` in `instance.json` hat keine Wirkung mehr. Das Werkzeug *Email_Send* gibt es im Portal-Chat, in Aufträgen und in E-Mail-Läufen: in Modus 2 für jeden KI-Mitarbeiter (Absender ist die Systemadresse), in Modus 3 und 4 nur mit eigener Adresse in der Personalakte, in Modus 1 für niemanden. Es schreibt an die auftraggebende Person ohne Freigabe, sonst nur an Empfänger der *Email Allowlist* und nach Autonomiestufe. Modus-3-Prüfungen „Senden als“ stehen in *Email Sender Checks* (nur Status und SMTP-Code). Eine E-Mail-Adresse in der Personalakte sperrt das Entlassen nur in Modus 4. Anhänge (höchstens drei Dateien aus dem aktuellen Chat, zusammen 20 MiB) holt *Email - Send* über Smart Files. Ohne SMTP meldet das Werkzeug „nicht eingerichtet“.

## Prüfen

```bash
bash /opt/ai-xforce-community/ops/workforce-instance.sh check ws1
```

`bash /opt/ai-xforce-community/ops/workforce-instance.sh status ws1` zeigt nur den Zustand der Container. `check` prüft ohne KI-Aufrufe: Container, HTTPS für Portal und n8n, Workforce-Verzeichnis, Activity API, MCP-Schutz (ohne Token abgewiesen), dass `/metrics` öffentlich nicht erreichbar ist, und ob alle Kernworkflows aktiv sind. Der Exit-Code ist die Zahl der Fehler.

## Fehlersuche

```bash
bash /opt/ai-xforce-community/ops/workforce-instance.sh errors ws1      # letzte 5 fehlgeschlagene Ausführungen
bash /opt/ai-xforce-community/ops/workforce-instance.sh errors ws1 20
```

Zeigt je Ausführung Zeit (UTC), Workflow, Node und Fehlermeldung, ohne Nutzdaten oder Secrets. Ein Portal-Fehler (HTTP 500) erscheint meist als Paar: Portal API plus der eigentliche Fehler im aufgerufenen Workflow.

Leitfaden für die Administratoren einer Installation: [Erste Schritte](workforce-first-steps.md).

## Funktionsumfang und Grenzen

- Chat mit KI-Mitarbeitern, Personalakten, Teams, Aufgaben (auch zeitgesteuert) und Aufgaben, die n8n-Workflows mit dem Tag `XForce Task` ausführen.
- Stakeholder, Experten und Skills lassen sich im Portal anlegen, testen und bearbeiten.
- Company Brain (lesen und schreiben) und Smart Files nutzen PostgreSQL mit pgvector.
- Innovation Brain (Ideen erfassen, durchsuchen, befragen, versioniert pflegen) und Learning Brain (Erkenntnisse erfassen und befragen, Messpläne) unter *Wissen*. Lernmuster, Artikelentwürfe und Verbesserungsvorschläge bleiben leer, weil die automatische Auswertung (Curator/Transfer) nicht im Kernpaket ist.
- Activity Center: laufende und vergangene Ausführungen, Arbeitsprotokoll, Token und Einzelkosten. Die OpenAI-Rechnungskosten (Monatsbudget) brauchen einen OpenAI-Admin-Key im Credential „AI-XForce OpenAI Admin (Kosten, Read only)“ (Befehl `openai-admin-key` oder Header `Authorization`, Wert `Bearer <Admin-Key>`); ohne ihn zeigt das Portal „Providerkosten nicht verfügbar“.
- E-Mail der Agenten: siehe [E-Mail](#e-mail).
- Team-Pläne (Team-Chat mit mehreren Agenten) benötigen weitere, noch nicht im Kernpaket enthaltene Workflows.
