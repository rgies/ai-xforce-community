# Architekturentscheidungen

Dieses Dokument hält dauerhafte Entscheidungen mit Grund und verworfenen Alternativen fest. Schnittstellen stehen in [Workforce-Integration](workforce-integration.md), Bedien- und UX-Standards in [AGENTS.md](../AGENTS.md), Details im Code. Frühere Fassungen mit UI-Einzelheiten stehen in der git-Historie.

## Lieferumfang
Drei installationsneutrale Bausteine: das **Portal** (Docker-Image über GHCR), das **n8n-Kernpaket** (`n8n/`: Workflow-Vorlagen mit Platzhaltern, Seeds, Schema) und die **Installer** (`ops/n8n-install.mjs` für das Kernpaket, `ops/workforce-instance.sh` mit `compose.workforce.yaml` für Komplettinstallationen, `ops/install.sh` für das Portal als Add-on). Die Kern-Workflows stammen aus einer Referenzinstallation und werden dort exportiert; installationsspezifische Werte setzt der Installer ein. Keine Kundendaten, Domains, Workflow-IDs oder Secrets im Repository.

## Verantwortung und Datenhoheit
- **n8n ist fachlich führend** und ohne Portal arbeitsfähig: Personalakten (`Personnel`), Teams (`Teams`), Aufgaben (`Tasks`), Prompts (`Prompts`), Modelle, Wissen (PostgreSQL mit pgvector), Agent-Logs, Memory. Jede Fachfunktion ist auch über n8n bedienbar.
- **Das Portal** besitzt nur Portal-Daten im Schema `ai_portal`: Benutzer und Rollen (Better Auth), Teamfreigaben, Chat-Historie, persönliche Profile und Avatare, Prompt- und Personalakten-Versionsverlauf, Kostencaches. Eigene DB-Rolle mit minimalen Rechten.
- **Kopplung nur über die fachliche Fassade** (Webhooks mit `X-Internal-Token`, serverseitig). Verworfen: technische n8n-REST-API oder direkter Zugriff auf n8n-Tabellen aus dem Portal (koppelt an interne Modelle, keine Rechteprüfung in n8n).
- Ein Portal-Ausfall betrifft nur Portal-Funktionen. Eine andere Workforce kann angebunden werden, wenn sie dieselben Verträge erfüllt.

## Installation und Updates
- Kern-Workflows sind Vorlagen mit Platzhaltern (`{{TABLE:}}`, `{{WORKFLOW:}}`, `{{CREDENTIAL:}}`, `{{CONFIG:}}`); der Installer legt Credentials, Tabellen, Schema und Workflows idempotent an und veröffentlicht sie. Verworfen: Export mit festen IDs (nicht portabel).
- `update` überschreibt Kern-Workflows mit der Vorlage. Ausnahme `keepTools`: In Agent Skills, Experts und Stakeholder bleiben die im Portal gepflegten MCP-Werkzeuge erhalten. Credentials und Tabelleninhalte werden nicht überschrieben; Seed-Zeilen mit `seedKey` werden nur ergänzt. Eigene Erweiterungen gehören in eigene Workflows.
- Neutrale Startprompts liegen in `n8n/seed/prompts/`; der Installer legt nur fehlende Schlüssel an.
- Komplettinstallationen laufen je Instanz als eigenes Compose-Projekt mit eigener PostgreSQL; Ports nur auf 127.0.0.1, HTTPS über Caddy. `update` lädt das aktuelle Portal-Image.

## Sicherheit
- Alle Webhooks und MCP-Trigger mit Fachfunktion sind per Header-Auth geschützt. Interne MCP-Aufrufe übertragen zusätzlich den verifizierten Laufzeitkontext (Agent, Person, Team, Sitzung); Identität stammt nie aus Modellparametern. Offen ist nur `ai-xforce-capability-status` (Statussignal ohne Daten oder Werkzeuge).
- Rechte prüft der Portalserver aus der Sitzung, n8n prüft sie erneut. Administratoren haben Vollzugriff; normale Benutzer brauchen explizite Teamfreigaben (Agenten, Aufgaben, Team-Chat) und eigene Wissensrechte (Leser, Redakteur, Wissensmanager). Menschliche Rechte sind keine Vertraulichkeitsgrenze gegenüber KI-Mitarbeitern.
- Keine öffentliche Registrierung; Erstadmin über geschütztes `/setup` mit Setup-Token. Passwort-Reset optional per SMTP, Links nur zur konfigurierten Origin.
- Schreibvorgänge mit Versionsprüfung und Verzeichnissperre; unklare Ergebnisse werden nie automatisch wiederholt.

## Agenten
- **Runtime-Agenten** sind der Standard: eine gemeinsame Agent Runtime ohne Workflow je Person, logische ID `runtime-<memberId>`. **Custom Agents** mit eigenem Workflow bleiben gleichwertig und werden nicht zwangsmigriert. Beide teilen Personalakte, Werkzeuge, Wissen, Memory, Aufgaben und Rechte.
- **Personalakte (Agent DNA)** ist die einzige Quelle für Rolle, Persönlichkeit, Belbin, Modell, Teams, E-Mail und Fähigkeiten. Allgemeine Regeln stehen nur im Master-Prompt. Einstellen und Entlassen über die Fassade; Entlassen archiviert und löscht keine Chats, Logs oder Memory.
- **Fähigkeiten** (Tools, Skills, Stakeholder, Experten) sind Allowlisten in der Personalakte, standardmäßig leer. Eine leere Kategorie wird auf den Statusendpunkt geroutet, weil eine leere MCP-Auswahl alle Werkzeuge freigäbe. Systemweite Kernwerkzeuge stehen direkt in der Runtime; individuelle nur über Agent Tools. Tool-Regeln gehören in die Tool-Beschreibung, nicht in Prompts.
- **Stakeholder, Experten, Skills** liegen je in einem MCP-Workflow (ein Werkzeug je Persona); das Portal verwaltet sie über eine Fassade mit Sperre und Versionsprüfung, ohne Workflow-IDs oder Credentials.
- **Delegation:** Planer bestimmen Ziel, Zuständigkeit und Reihenfolge; der ausführende Agent entscheidet das Wie; das System die Rechte.
- **Internal Talk ohne Portal-Kontext** (z. B. E-Mail- oder API-Aufrufe) prüft den Empfänger zuerst in der Personalakte: Agenten mit eigenem Workflow erhalten den Auftrag über ihren Webhook, Runtime-Agenten und unbekannte Namen enden mit klarer Fehlermeldung. Runtime-Agenten verlangen einen verifizierten Admin-Kontext; eine Dienst-Identität für Aufrufe ohne Portal ist bewusst noch nicht umgesetzt (offene Entscheidung, nicht die Admin-Identität eines Menschen übernehmen).

## Chat
- Eigener Human-Chat (`PortalChat`) statt Internal Talk (Agent-zu-Agent). Identitäten getrennt: Agent (Personalakte), Mensch (`personId` je Portal-Benutzer), Gespräch (`sessionId`). Persönlicher Kontext stammt aus der Sitzung.
- Historie im Portal; Anfrage wird vor der Ausführung gespeichert, Request-ID verhindert Doppelausführung, Timeout bleibt `uncertain`. Löschen im Portal löscht kein n8n-Memory.
- Teamkontext nur im verifizierten Admin-Kontext mit Mitgliedschaftsprüfung; Team-Ausführungspläne (`@alle`, `@Team`) sind ein optionaler, nicht im Kernpaket enthaltener Vertrag.
- Dateianhänge über Smart Files mit eigentümergebundenem Zugriff.

## Aufgaben
- `Tasks` in n8n ist führend; ein gemeinsamer Scheduler statt Cron je Aufgabe. Start beansprucht die Aufgabe atomar (ID, Revision, Status). Wiederholungen werden erst nach Abnahme weitergeplant, keine parallelen Läufe, kein Nachholen.
- Zeitgesteuerte Aufgaben speichern eine Delegation (Rolle, Person, Teamfreigaben); der Scheduler braucht kein laufendes Portal. Mitgliedschaften werden vor jedem Start erneut geprüft.
- Workflow-Aufgaben: n8n-Workflows mit Tag `XForce Task`, Subworkflow-Einstieg „Accept all data“ und Ergebnis `taskResult`; Freigabe wird vor jedem Start geprüft.

## Wissen
- **Grundsatz (Entscheidung 2026-12-09):** Das Company Brain enthält firmenspezifisches Wissen, das für alle Mitarbeitenden – Menschen und KI-Mitarbeiter – in der täglichen Arbeit wertvoll ist: Fakten, Entscheidungen, Abläufe, Zuständigkeiten und Zugangswege des Unternehmens, unabhängig davon, in welchem Team oder Kanal sie entstanden sind. Nicht hinein gehören Allgemeinwissen, personenbezogene oder vertrauliche Einzelheiten, Zugangsdaten, Aufgaben, Entwürfe und kurzlebige Zwischenstände. Er steht gleichlautend in den Prompts `brain.extraction`, `brain.ingestion`, `master` und in der Beschreibung von Company Brain Knowledge Push.
- **Keine Team-Sperre (Entscheidung 2026-12-09):** Auch aus Teamkontexten darf ins Company Brain geschrieben werden, und Nightly Learn wertet Teamgespräche aus. Grund: Die frühere Sperre war keine Sicherheitsgrenze (globaler Kontext, Wissensrechte gelten nicht für Agenten, gemeinsame Ablagen sind nicht teamisoliert), verhinderte aber ausdrücklich gewünschte Einträge und das Lernen aus Teamarbeit. Verworfen: Sperre beibehalten; Schreiben nur auf ausdrückliche Bitte (nur weich durchsetzbar). Option für später: Schalter „vertraulich“ pro Team (nur lesbar, nachts ausgelassen), sobald ein wirklich vertrauliches Team entsteht.
- **Sofort speichern auf Bitte (Entscheidung 2026-12-09):** Knowledge Push übergibt die verifizierte Person aus dem Portal-Kontext (`requestedBy`, nie vom LLM). Die Prüfung `brain.ingestion` wertet die ausdrückliche Bitte jeder verifizierten Person als belastbare Quelle; Quelle im Eintrag: „Update von <Agent> im Auftrag von <Person>“. Ohne Auftraggeber bleibt ein Agenten-Update allein keine Quelle.
- **Company Brain:** Fragen, Erfassen, versionierte Pflege, Wissenslandkarte. Änderungen im Portal nur nach ausdrücklicher Bestätigung; das Modell schlägt vor, schreibt aber nicht selbst. Kein physisches Löschen.
- **Nachts lernen (Entscheidung 2026-12-08):** „Company Brain - Nightly Learn“ wertet um 03:30 die Gespräche der letzten 48 Stunden aus, auch Portal-Chats und Delegationen (nicht den eingeschränkten Dialog), und speichert höchstens 5 Fakten pro Nacht **automatisch** über die versionierte Erfassung. Filter ist der Prompt `brain.extraction` (fünf Bedingungen, keine personenbezogenen Daten, Aufgaben oder Entwürfe); fast gleiches aktives Wissen wird übersprungen. Quelle beginnt mit „Nachts gelernt · gültig bis … | dauerhaft“; abgelaufene Einträge werden archiviert. Kontrolle nachträglich in der Wissenslandkarte (Suche „Nachts gelernt“, Archivieren). Verworfen: Freigabe vor dem Speichern (wie in der Referenzinstallation per E-Mail) – Robert wollte automatisches Lernen; Grund für die Einbeziehung der Portal-Chats: dort fallen die Entscheidungen.
- **Innovation Brain:** Ideen mit Originalfassung, Versionen und Umsetzungsstatus. **Learning Brain:** explizite Erkenntnisse mit Quelle und Evidenzstatus, Messpläne mit manueller Auswertung. Curator, Transfer und Scout sind nicht im Kernpaket.
- Initialdaten werden bei Prompt-Veröffentlichung nicht automatisch importiert.
- **Systemhandbuch (Entscheidung 2026-12-09):** `📘 XForce Manual - Ask` beantwortet Fragen zum System aus der Live-Konfiguration: Index aus aktiven Workflows mit Tag `xforce-core` (Name, Description, Tags; `📘 XForce Manual - Index Get`), KI-Mitarbeitern (Rolle, Kurzprofil) und MCP-Katalog (nur Namen, Gruppen je Kategorie). Ablauf fest statt Agentenschleife: ein Luna-Aufruf wählt bis zu drei Einträge oder ganze Kategorien, Details werden deterministisch nachgeladen (nur Sticky-Note-Texte, keine Node-Parameter; keine Kontaktdaten oder Verhaltensprompts), ein zweiter Luna-Aufruf antwortet. Namentlich genannte KI-Mitarbeiter werden immer geladen. Kosten ca. 0,1 Cent je Frage. Voraussetzung: jede Kern-Workflow hat eine Kurzbeschreibung (Description) und eine Dokumentations-Sticky-Note; der Installer setzt den Tag. Der Index-Sub-Workflow speichert erfolgreiche Läufe nicht (vollständige Workflows aus der n8n-API, mehrere MB). Verworfen: Doku aus dem GitHub-Repository (Stand der Installation kann abweichen), Übernahme ins Company Brain (vermischt Firmen- und Systemwissen), Agent mit Tool-Schleife (weniger vorhersagbar).

## Gedächtnis (Agent Memory)
- **Kurzzeit:** Gesprächsverlauf der Sitzung aus den Agent-Logs (Smart Chat Memory). **Langzeit:** `agent_memory_entries` je Agent, Person (`portal:<id>:admin|user`) und Team; stündlich aus den Agent-Logs gebildet (Agent Memory - Consolidate), abgerufen in Set Global Context. Memory ist beschreibender Kontext und überschreibt nie Regeln, Rollen oder Freigaben. Gespeichert werden nur geltende Sachverhalte über die Person (Präferenzen, Entscheidungen, Beziehungen, dauerhafter Kontext), je Thema ein Eintrag mit höchstens zwei Sätzen; keine Aufgaben (gehören in Aufgaben), Verläufe oder Tool-Zusammenfassungen. Offene Punkte nur, wenn sie nirgends sonst stehen, und immer 90 Tage. Grund: Auswertung der ersten Live-Einträge (überwiegend veraltende Zwischenstände und Mehrfachfassungen desselben Vorgangs).
- **Sichtbarkeit (Entscheidung 2026-12-08):** Jeder Benutzer sieht und verwaltet nur seine eigenen Erinnerungen, Admins eingeschlossen; „eigene“ umfasst beide Rollenschlüssel derselben Person. Admins sehen zusätzlich globale Kennzahlen ohne Inhalte. Verworfen: Admin sieht alle Inhalte (Erinnerungen stammen aus privaten Gesprächen). Löschwünsche für fremde Daten nur direkt in n8n.
- **Reiter „Erinnerung“ in der Personalakte (für alle Benutzer mit Freigabe für den KI-Mitarbeiter):** Kennzahlen (aktiv je Typ, neu in 7 Tagen, Ablauf in 30 Tagen, letzter Lauf, offene Logs), Befragen als semantische Trefferliste ohne Modellaufruf (verworfen für den Start: formulierte KI-Antwort), Anlegen, Ändern (neu eingebettet, Änderer und Zeitpunkt), endgültiges Löschen, Anheften. Fassade `ai-xforce/memory` in n8n (Memory API, umgesetzt); das Portal speichert keine Erinnerungen.
- **Behalten und Vergessen (Stufe 1):** Laden in den Kontext zählt als Nutzung und verlängert den Ablauf auf mindestens 90 Tage; eine fast gleiche neue Erinnerung frischt die vorhandene auf (Bestätigungszähler) statt einen Doppeleintrag anzulegen; angeheftete Erinnerungen laufen nicht ab. Stufe 2 (KI löst Widersprüche beim Speichern auf) erst nach Auswertung echter Daten.

## E-Mail
Ein SMTP-Zugang je Installation; Empfänger ist fest der Freigabeempfänger (Standard: Administrator), Absendername der KI-Mitarbeiter, Signatur aus der Personalakte. Nur im verifizierten Admin-Chat, nur für Agenten mit E-Mail-Adresse, keine Anhänge, kein IMAP, keine Passwörter außerhalb von n8n-Credentials. Verworfen für den Kern: Postfach je Agent (Credential-Pflege je Agent zu aufwendig).

## Aktivität und Kosten
- Activity Center nur für Administratoren, nur Metadaten (keine Inhalte). Agentenarbeit wird über Directory-ID, Spezialworkflow-Zuordnung oder eindeutiges Agent-Log erkannt; Logs von Runtime-Agenten (`runtime-N`) ordnen die Execution der gemeinsamen Runtime dem Agenten zu.
- Kosten: Einzelkosten aus Traces auf Anforderung; Monatskosten direkt vom Provider (OpenAI-Admin-Key). Unbekannt ist nie null; Teilbeträge werden gekennzeichnet. Caches im Portal-Volume, keine neue Datenbank.

## n8n Prozesse
- Admin-Übersicht aller zeitgesteuerten Workflows über die Fassade `processes-api` (interne n8n-API), nicht direkt aus dem Portal. Alle sind schaltbar (Entscheidung 2026-12-08); die Fassade selbst und Workflows ohne Zeitplan-Trigger nie. Dient ein Workflow zugleich als Unterprozess oder hat weitere Auslöser, warnt die Bestätigung.
- Deaktivieren merkt die aktive Version in `ai_xforce_process_versions` und zieht die Veröffentlichung zurück; Aktivieren veröffentlicht genau diese Version, nie einen unveröffentlichten Entwurf. Direkt in n8n deaktivierte Workflows werden in n8n wieder veröffentlicht.
- Kosten Stufe 1: Durchschnitt aus bis zu drei gespeicherten erfolgreichen Läufen (vorhandene Einzelkostenberechnung) und Hochrechnung über den Zeitplan. Ohne gespeicherte Läufe „nicht erfasst“, nie 0. Verworfen für jetzt: Tokenprotokoll je Lauf in allen Prozessen (Stufe 2, erst bei Bedarf).

## Gestaltung
- Design-Tokens als CSS-Variablen am Anfang von `src/app/globals.css` sind die einzige Quelle für Farben, Typografie, Radien, Abstände und Schatten (Entscheidung 2026-12-09). Die Werte sind aus dem bestehenden Portal-Design abgeleitet; die Einführung ändert die Optik nicht. Grund: Bis dahin legte jede Komponente eigene Literalwerte fest (über 1.000 Farbwerte), was Konsistenz bei agentischer Entwicklung und Kunden-Theming verhinderte.
- Umstellung schrittweise: bestehende Komponenten werden beim nächsten fachlichen Anfassen auf Tokens umgestellt. `tests/design-tokens.test.mjs` zählt Farbliterale und lässt die Zahl nur sinken. Verworfen: separates Design-Guide-Dokument (veraltet neben dem Code), UI-Framework oder Tailwind (neue Abhängigkeit ohne Zusatznutzen) und Komplett-Refactoring in einem Schritt (Regressionsrisiko).
- Kunden-Theming, wenn konkret benötigt: Überschreiben der Tokens zur Laufzeit analog zu `PORTAL_BRAND_LABEL`, nicht über Komponenten-CSS. Noch nicht umgesetzt (KISS).

## Bewusst nicht enthalten (KISS)
- Keine technische n8n-API im Portal, keine generischen CRUD-Endpunkte, keine duplizierten Kataloge.
- Keine Push-Infrastruktur (WebSockets); ereignisbasiertes Nachladen nach AGENTS.md.
- Keine Infrastruktur, APIs oder Rechte auf Vorrat; neue Funktionen nur für eine konkrete Benutzerfunktion.
