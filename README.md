# AI-XForce Community

> **Development preview / Entwicklungsstand:** AI-XForce Community is under active development. Installation, provisioning and security validation are ongoing. Not yet recommended for production use.

AI-XForce macht eine AI-Workforce auf n8n-Basis für Menschen nutzbar: KI-Mitarbeiter mit Personalakten, Teams, Aufgaben, Wissen und Kostenkontrolle, bedient über ein Webportal. Das Repository ist installationsneutral. Es enthält keine festen Domains, Kundendaten, Workflow-IDs oder Secrets. Ein Docker-Image und ein Workflow-Paket gelten für alle Installationen.

## Bestandteile

| Baustein | Inhalt |
| --- | --- |
| Portal (`src/`, Image `ghcr.io/rgies/ai-xforce-community`) | Next.js, Login und Rollen (Better Auth), eigene Tabellen im Schema `ai_portal` |
| n8n-Kernpaket (`n8n/`) | 98 Workflow-Vorlagen mit Platzhaltern, Datentabellen- und Prompt-Seeds, PostgreSQL-Schema (pgvector) |
| Installer (`ops/`) | `n8n-install.mjs` installiert das Kernpaket in eine n8n-Instanz; `workforce-instance.sh` baut komplette Installationen (Portal + n8n + PostgreSQL) mit `compose.workforce.yaml`; `install.sh` ergänzt nur das Portal |

## Funktionsumfang

- **Chat** mit KI-Mitarbeitern, Teams und anderen Menschen (gemeinsame Gespräche, KI per @Name dazuholen; ein Team per @Team ansprechen, der passende KI-Mitarbeiter antwortet): Empfängerwahl und `@`-Schnellauswahl, Teamkontext, gespeicherte Gespräche mit Suche, eigenen Namen und Anheften, fest unten sichtbares Eingabefeld, Dateianhänge, Kopieren einzelner Nachrichten, Personalakte per Klick auf das Profilbild
- **KI-Mitarbeiter:** einstellen, Personalakte (Rolle, Mission, Agenten-DNA für Arbeitsweise und Ton, Modell, Fähigkeiten, E-Mail-Adresse, Telefon) pflegen, entlassen; Start-Mitarbeiter wird bei der Installation angelegt
- **Teams** mit Mission und Mitgliedern (Menschen mit Teamfreigabe und KI-Mitarbeiter, Personalakte auch für Menschen); **Experten**, **Skills** und **Stakeholder** anlegen und testen, Sprachmodell je Experte und Stakeholder
- **Mobile Startseite:** auf dem Smartphone Sprache oder Text statt Übersicht; Tagesüberblick ohne Modellkosten, alles andere beantwortet der passende KI-Mitarbeiter über den Portal-Chat, Freigaben als Karte, Antworten auf Wunsch mit der Stimme des Geräts vorgelesen
- **Aufgaben:** Arbeit für KI-Mitarbeiter, Teams und Menschen an einer Stelle, einmalig oder zeitgesteuert, als Karten, Board (je Spalte in eigener Reihenfolge) oder Kalender (Monat, Woche, Agenda); neue Aufgaben beschreibst oder sprichst du, die KI füllt die Felder aus und schlägt vor, wer passt; Klick auf das Profilbild übergibt eine Aufgabe an einen KI-Mitarbeiter, ein Team oder einen Menschen; Checklisten, bei KI-Aufgaben als Akzeptanzkriterien; Aufgaben für Menschen mit Schnellerfassung, Dateien, Kommentaren, Blockade, Backlog und Serien; Abnahme durch den Auftraggeber, einen anderen KI-Mitarbeiter oder eine andere Person, mit Rückgabe und Begründung; Zeitsteuerung per Schalter auf der Kachel pausieren; n8n-Workflows als Aufgaben (Tag `XForce Task`)
- **Team-Sprints**: Aufgaben für ein KI-Team laufen als Sprint, agil (mehrere Ergebnisse, nach jedem Schritt neu entscheiden, mit Gegenprüfung und Blindvergleich) oder nach festem Plan; reicht ein KI-Mitarbeiter, rät die Auftragsleitung vom Team ab. Mit einmaliger Freigabe, unabhängiger Prüfung und Grenzen für Läufe, Kosten und Termin; Aktionen nach außen gehen über das Autonomy Gate; steuerbar unter Aufgaben
- **Nachrichten und Freigaben**: eine Sprechblase in der Kopfzeile zeigt, was auf den angemeldeten Benutzer wartet (Freigaben von Werkzeugaufrufen, Abnahmen und Planfreigaben eigener Aufträge, Entscheidungen in Team-Sprints, fällige Erinnerungen, die ein KI-Mitarbeiter auf Bitte angelegt hat); Freigeben führt die gespeicherte Aktion genau einmal aus. Auf Wunsch je Benutzer zusätzlich per E-Mail (sofort gebündelt oder täglich, über das Systemkonto des Portals). Freigaben erscheinen, wenn die Workforce die Approvals API anbietet Auf Wunsch zusätzlich per E-Mail oder als Web-Push aufs Gerät (je Gerät unter Profil › Benachrichtigungen).
- **Selbstverbesserung (Agenten-Coach):** misst jeden Lauf ohne Modell, erkennt Muster wie Schrittlimit, Werkzeugfehler, fehlende Ausstattung und unnötige Kosten und gibt Hinweise; Schalter, Takt und Monatsobergrenze im System Setup, nach der Installation ausgeschaltet, ändert nie selbst etwas
- **Freigabe im Chat**: Freigaben, die eine eigene Chat-Nachricht ausgelöst hat, stehen zusätzlich als Karte im Gespräch und lassen sich dort freigeben oder ablehnen (gleiche Prüfung wie in der Nachrichtenzentrale)
- **Wissen:** Company Brain – firmenspezifisches Wissen, das für alle Mitarbeitenden wertvoll ist (fragen, erfassen, pflegen, Wissensgraph; lernt nachts automatisch aus den Gesprächen), Innovation Brain (Ideen versioniert pflegen und bewerten), Learning Brain (Beobachtungen aus Gesprächen mit Menschen, Hypothesen zur Freigabe in der Nachrichtenzentrale, Messpläne)
- **Gedächtnis:** Gesprächsverlauf je Sitzung und Langzeitgedächtnis je KI-Mitarbeiter, Person und Team (stündlich aus den Agentenprotokollen gebildet, ausdrückliche „Merk dir“-Bitten bleiben ein Jahr); im Reiter „Erinnerung“ der Personalakte sieht und pflegt jede Person ihre eigenen Erinnerungen
- **Verbrauch je Benutzer:** Tokens zählen als Credits auf die Person, die einen Lauf auslöst; Anzeige in Prozent für 4 Stunden und 7 Tage, Presets (Limitiert, Normal, Pro, Max, Ohne Limit), Oberlimit der Installation mit grober Preisschätzung, Modellstufen und „Limits vorschlagen“. Nach der Installation wird nur gemessen; mit „Limits aktiv“ pausieren neue Anfragen, Aufträge und Team-Sprints bei 100 % bis zum Reset
- **Aktivität:** laufende und vergangene Ausführungen, Arbeitsprotokoll, Token und Kosten
- **KI-Anbieter (Admins):** Schlüssel für OpenAI, OpenAI Admin (Rechnungskosten), Google Gemini und Anthropic (Claude) im Portal prüfen und ersetzen; Claude-Modelle für Agenten der gemeinsamen Runtime; freizugebende Modelle aus der Modellliste des Anbieters wählen; gespeichert nur in n8n, sichtbar sind Status und die letzten vier Zeichen; OpenAI-Guthaben aus eingetragenem Stand und gemeldeten Kosten geschätzt, mit Nachricht, wenn es für weniger als sieben Tage reicht
- **Systemmodelle (Admins):** unter *KI-Modelle* die Modellklassen der Kernprozesse außerhalb der Agenten (Schnell, Anspruchsvoll, Bild, Embedding, Transkription) mit Preis und Verwendung ändern; Liste der noch fest eingetragenen Modelle
- **System Setup (Admins):** ein Menüpunkt mit Reitern für Übersicht, Verbindung, E-Mail, KI-Anbieter, KI-Modelle, Prozesse, Selbstverbesserung und Update; Prozesse zeigt alle zeitgesteuerten Workflows mit Zeitplan, letztem Lauf und Kosten pro Lauf und schaltet sie ein und aus
- **Update aus dem Portal (Admins):** unter *System Setup › Update* installierte und verfügbare Version, Änderungen, *Jetzt aktualisieren* mit Fortschritt und Protokoll; ein Dienst auf dem Server sichert die Datenbank, aktualisiert und holt die vorige Version zurück, wenn das neue Portal nicht startet; während des Neustarts zeigt der Webserver Besuchern eine Wartungsseite
- **Steuerung:** System-Prompt mit Entwürfen und Historie, Benutzer mit Teamfreigaben und Aufgabenrecht (kein Zugriff, Personenaufgaben, Teamaufgaben), Rolle Systembetreuer (Betrieb ohne System Setup, System Prompt, Limits, Plugins und Administratorkonten), Plugins aus dem geprüften Katalog (Werkzeuge, Skills und eigene Hauptmenüpunkte mit Rechten je Benutzer), Limits je Installation (Teams, AI-Mitarbeiter, AI-Stakeholder, AI-Experten, Skills, Benutzer, Plugins, Arbeitsschritte pro Agentenauftrag), n8n-Verbindung, optionale Passwort-Wiederherstellung per SMTP (Systemkonto unter System Setup → E-Mail)
- **Export und Import:** einen KI-Mitarbeiter mit Personalakte als Datei sichern und in dieser oder einer anderen Installation neu anlegen; Exporte älterer Versionen bleiben lesbar
- **Office-Dateien:** KI-Mitarbeiter mit dem Werkzeug `Office_File_Create` erzeugen Word- (DOCX, aus Markdown), PDF- (aus Markdown) und Excel-Dateien (XLSX, aus JSON) ohne Zusatzdienste; die Datei hängt als Chat-Anhang an (temporär in Smart Files, kein PPTX)
- **E-Mail der KI-Mitarbeiter** (Empfänger ist der Administrator, Anhänge aus dem Chat): Betriebsmodus 1 kein Versand, 2 gemeinsames Systemkonto, 3 Systemkonto mit eigener Absenderadresse, 4 eigenes Postfach je KI-Mitarbeiter; Einstellungen in der n8n-Datentabelle *Email Settings*
- **Autonomiestufen und Freigaben** (n8n-Kern; Bedienung im Portal folgt): fünf Stufen je KI-Mitarbeiter, überschreibbar je Auftrag; jedes Werkzeug erklärt seine Wirkung (lesen, intern, außen), ein zentrales Gate führt aus, sperrt oder legt eine Freigabe an, die genau einmal ausgeführt wird
- **Sicherheit:** Header-Auth für alle Webhooks und für die MCP-Server mit Agentenfähigkeiten (offen ist nur das reine Statussignal `ai-xforce-capability-status`), serverseitige Rechteprüfung, kein Token im Browser

**Grenzen:** E-Mail-Empfang (Auslöser) nur in Modus 4 mit eigenem Postfach je KI-Mitarbeiter; weitere Auslöser-Arten (Webhook, Zeitplan) gibt es noch nicht. Artikel- und Verbesserungsentwürfe aus dem Learning Brain (Transfer) sind nicht enthalten. Die früheren Team-Pläne im Chat (`POST /team`) sind nicht im Kernpaket. OpenAI-Rechnungskosten im Activity Center brauchen einen OpenAI-Admin-Key.

## Installation

- **Komplett neu** (Server mit Docker und Caddy, je Installation Portal + n8n + PostgreSQL): [Workforce-Installation](docs/workforce-installation.md)
  ```bash
  bash ops/workforce-instance.sh create ws1 --portal-domain ws1.example.com \
    --n8n-domain n8n.ws1.example.com --admin-email admin@example.com --company "Beispiel GmbH"
  ```
  Danach: OpenAI-Key setzen (`openai-key`), optional Admin-Key für die Rechnungskosten (`openai-admin-key`), prüfen (`check`), aktualisieren (`update` oder im Portal unter *System Setup › Update*, n8n selbst mit `n8n-update`), Fehler ansehen (`errors`), SMTP einrichten (`smtp`).
- **Portal zu einer vorhandenen AI-Workforce:** [Portal als Add-on](docs/customer-installation.md) (`bash ops/install.sh`, Web-Assistent unter `/setup`)
- **Kernpaket in eine vorhandene n8n-Instanz:** [n8n/README.md](n8n/README.md)

Erste Schritte für Administratoren einer Installation: [Leitfaden](docs/workforce-first-steps.md).

## Architekturprinzipien

- n8n ist fachlich führend (Personalakten, Teams, Prompts, Wissen, Aufträge) und bleibt ohne Portal arbeitsfähig.
- Das Portal spricht nur mit der geschützten fachlichen Fassade in n8n (`X-Internal-Token`), nie mit internen n8n-Tabellen oder der technischen n8n-API.
- Portal-Daten (Benutzer, Chat-Historie) liegen im Schema `ai_portal`. Fachdaten liegen in n8n-Datentabellen und in der n8n-Datenbank.
- `update` überschreibt Kern-Workflows. Eigene Erweiterungen gehören in eigene Workflows. Im Portal gepflegte Skills, Experten und Stakeholder bleiben erhalten.

Details und Entscheidungen: [Architektur](docs/architecture.md), Schnittstellen: [Workforce-Integration](docs/workforce-integration.md).

## Entwicklung

Einstieg und Regeln: [AGENTS.md](AGENTS.md).

```bash
npm install
npm run lint
npm test
npm run build
```

CI baut und prüft jeden Pull Request. Ein Push auf `main` veröffentlicht das Portal-Image als `latest` und `sha-<commit>`.

## Lizenz

[Apache-2.0](LICENSE)
