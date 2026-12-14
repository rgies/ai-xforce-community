# Verträge zwischen Portal und n8n

Das Portal spricht mit der AI-Workforce ausschließlich über geschützte fachliche Webhooks in n8n. Das n8n-Kernpaket (`n8n/`) setzt alle Verträge unten um; der Installer richtet sie ein und verbindet das Portal. Genaue Datenformate stehen im Code: in der Portal-Datei, die die Antwort prüft, und im n8n-Workflow, der sie liefert.

## Grundregeln

- **Adresse:** Im Portal wird nur die Directory-URL konfiguriert (Einstellungen → n8n Setup). Alle anderen Endpunkte leitet der Portalserver daraus ab (`…/directory` → `…/<endpunkt>`).
- **Schutz:** Header-Auth `X-Internal-Token`, nur serverseitig; der Browser sieht weder Token noch n8n. Token liegt mit `0600` im Portal-Volume. Kein Zugriff auf die technische n8n-API oder interne n8n-Tabellen.
- **Rechte:** Rolle, Benutzer und Teamfreigaben bestimmt der Portalserver aus der Sitzung und übergibt sie als `userContext`; n8n prüft sie erneut. Der Browser liefert keine Identität.
- **Capabilities:** Directory und Fachendpunkte melden, was eine Installation kann (z. B. `chatAttachmentsVersion`, `smartFilesVersion`, `taskAccessVersion`, `createEnabled`, `dismissEnabled`). Fehlt ein Signal, blendet das Portal die Funktion aus. So bleibt das Portal mit anderen Workforces nutzbar, die denselben Vertrag erfüllen.
- **Schreiben:** Versionsprüfung (erwartete Version, Compare-and-Swap, Rücklesen) und Verzeichnissperre bei Änderungen an Personalakten, Teams und Register-Workflows. Unklare Schreibvorgänge werden nie automatisch wiederholt; der Client liest den Stand neu.
- **Chat:** Request-ID gegen Doppelausführung, Timeout gilt als `uncertain`, keine automatische Wiederholung. `sessionId` je Gespräch, `userContext.personId` je Portal-Benutzer.

## Endpunkte

| Endpunkt | Zweck | Kern-Workflow | Portal |
| --- | --- | --- | --- |
| `GET /directory` | Agenten, Experten, Capabilities | `portal-api` | `src/lib/workforce-gateway.ts` |
| `POST /chat-v2` | Nachricht an einen Agenten (optional Teamkontext, Anhänge) oder an ein Team (`route`), optional getrennter Gesprächskontext (`sharedContext`), siehe unten | `portal-api` | `src/lib/workforce-gateway.ts` |
| `POST /human-log` | Nachricht nur zwischen Menschen als Protokolleintrag fürs Company Brain: `{sessionId, message, userContext}` → `{version:1, ok:true}`; Directory meldet `humanLogVersion: 1`. Eintrag ohne Agent (Kanal `PortalHumanChat`), Agent Memory überspringt ihn | `portal-api` | `src/lib/human-log-server.ts` |
| `GET /system-version` | n8n-Version und Verbindungsstatus | `portal-api` | `src/lib/workforce-gateway.ts` |
| `POST /prompts` | System-Prompt und Company-Brain-Prompts lesen/veröffentlichen | `prompt-api` | `src/lib/prompt-gateway.ts` |
| `GET`/`POST /personnel` | Personalakten lesen, Profil/Fähigkeiten/Modell/E-Mail veröffentlichen | `personnel-api` | `src/app/api/workforce/personnel/route.ts` |
| `POST /personnel-draft` | KI-Entwurf einer Personalakte, schreibt nichts: `{version:1,description,teamId[,revision,previous]}` → `{version:1,draft:{names,namingNote,jobTitle,summary,mission,responsibility,behavior,dna,dnaReasons,symbol,color,capabilities[{group,name,reason,selected}],teamId,teamNote}}`; Fehler 400/502/503 mit `error`. Fehlt der Endpunkt (404), bietet das Portal nur die manuelle Anlage an | `personnel-draft` | `src/app/api/workforce/personnel/route.ts` |
| `POST /personnel-suggest` | KI-Vorschlag für einen Abschnitt einer Personalakte, schreibt nichts: `{version:1,field,current[,instruction,mode]}` mit `field` aus `responsibility`, `traits`, `communication`, `team`, `behavior` und den aktuellen (auch ungespeicherten) Werten `name`, `jobTitle`, `summary`, `mission`, `responsibility`, `behavior`, `dna`, `teamIds`; optional `instruction` (Anweisung des Menschen, bis 1000 Zeichen, hat Vorrang vor den Standardvorgaben) und `mode` (`replace` Standard, `extend` nur für `responsibility`/`behavior`: das Modell liefert nur die Ergänzung, n8n hängt sie an den bisherigen Text an) → `{version:1,field,value}`; Fehler 502 mit `error`, fehlender Endpunkt 404. Ältere Workflows ohne die optionalen Felder lehnen sie ab, deshalb sendet das Portal sie nur bei Bedarf | `personnel-suggest` | `src/app/api/workforce/personnel/route.ts` |
| `POST /personnel-avatar` | KI-Profilbild-Vorschläge, schreibt nichts: `{version:1,style,instruction,person:{name,jobTitle,summary,color,communication}}` mit `style` aus `team` (einheitlicher Teamlook aus der Workflow-Konfiguration), `photo`, `illustration` und `instruction` bis 500 Zeichen (leer erlaubt) → `{version:1,images}` (1 bis 4 JPEG-Data-URLs, je Variante ein eigener Bildaufruf; einzelne Fehlschläge fallen weg); Fehler 502 mit `error`, fehlender Endpunkt 404. Die Personendaten setzt das Portal serverseitig aus der Personalakte; übernommen wird ein Bild über `publishAvatar` | `personnel-avatar` | `src/app/api/workforce/personnel/route.ts` |
| `POST /personnel-create` | KI-Mitarbeiter einstellen (Runtime-Agent `runtime-<memberId>`): `name`, `jobTitle`, `summary`, `responsibility`, `behavior`; optional vollständig zusätzlich `mission`, `symbol`, `color`, `dna`, `capabilities`, `teamIds` (geprüft gegen Teams und Fähigkeitenkatalog) | `runtime-personnel-create` | `src/app/api/workforce/personnel/route.ts` |
| `POST /personnel-dismiss` | KI-Mitarbeiter entlassen (Archiv, keine Löschung von Chats/Memory) | `runtime-personnel-dismiss` | `src/app/api/workforce/personnel/route.ts` |
| `GET /teams` | Teams, Mitglieder, Mission | `teams-api` | `src/lib/team-directory-gateway.ts` |
| `POST /teams` | Teams anlegen, ändern, löschen | `teams-write-api` | `src/lib/team-directory-gateway.ts` |
| `POST /tasks` | Aufträge: Liste, Anlage, Start, Zeitsteuerung, Abnahme, Workflow-Aufträge; `list` auch für die Nachrichtenzentrale (wartende Abnahmen) | `tasks-api` | `src/lib/task-gateway.ts` |
| `GET`/`POST /stakeholders`, `/experts`, `/skills` | Personas und Skills verwalten und testen | `stakeholder-api` | `src/lib/persona-management-route.ts` |
| `POST /files-v1` | Smart Files: Chat-Anhänge registrieren und abrufen | `smart-files-portal-api` | `src/lib/smart-file-gateway.ts` |
| `GET`/`POST /manual` | Systemhandbuch: Fähigkeit melden (`{version:1,manualVersion:1}`) und Fragen zum System beantworten (`{question, audience:"portal", portalGuide}` → `{version:1,answer,sources}`; Leitfaden max. 30000 Zeichen) | `xforce-manual-api` | `src/lib/manual-gateway.ts` |
| `POST /approvals` | Freigaben des Autonomy Gate: Liste, Detail, Entscheidung (Vertrag unten) | `approvals-api` | folgt (Nachrichtenzentrale) |
| `POST /reminders` | Persönliche Erinnerungen für die Nachrichtenzentrale: `{action:"list",viewer:{personId,role}}` → `{version:1,reminders:[{id,text,dueAt,agentName,createdAt,due}],dueCount}` (nur eigene offene, `due` = Zeitpunkt erreicht); `{action:"done",id,viewer}` → `{version:1,id,status:"done"}`, sonst 404 mit `error`. Fehlt der Endpunkt, zeigt die Nachrichtenzentrale keine Erinnerungen | `reminders-api` | `src/lib/reminder-gateway.ts` |
| `POST /knowledge` | Company Brain fragen | `knowledge-api` | `src/lib/knowledge-gateway.ts` |
| `POST /knowledge-manage` | Company Brain pflegen (planen, erfassen, kuratieren, Historie) | `knowledge-assistant` | `src/app/api/workforce/knowledge/manage/route.ts` |
| `GET /knowledge-graph` | Wissenslandkarte | `knowledge-graph-api` | `src/app/api/workforce/knowledge/graph/route.ts` |
| `GET /knowledge-workspace` | Innovation- und Learning-Brain-Listen | `knowledge-workspace-api` | `src/app/api/workforce/knowledge/workspace/route.ts` |
| `POST /knowledge-dialog` | Innovation/Learning Brain fragen und pflegen | `knowledge-workspace-api` | `src/app/api/workforce/knowledge/dialog/route.ts` |
| `POST /knowledge-experiments` | Learning-Messpläne und Auswertung | `knowledge-workspace-api` | `src/lib/learning-experiment-gateway.ts` |
| `POST /memory` | Langzeitgedächtnis je KI-Mitarbeiter: Kennzahlen, Liste, Suche, Anlegen, Ändern, Löschen, Anheften (nur eigene Daten) | `memory-api` | `src/app/api/workforce/memory/route.ts` |
| `POST /provider-keys` | Schlüssel der KI-Anbieter (OpenAI, OpenAI Admin, Gemini; `anthropic` optional, ältere Fassaden liefern ihn nicht): Status (`list`), gespeicherten Schlüssel testen (`test`), neuen Schlüssel prüfen und ersetzen (`set`, nur nach erfolgreichem Anbietertest). Antwort `{version:1, providers:[{provider, status (ok\|failed\|unknown), last4, checkedAt, message}]}`, nie ein Schlüssel; Fehler `{version:1,error}` mit 400/422/502 (nur Systemadministratoren) | `provider-keys-api` | `src/app/api/workforce/provider-keys/route.ts` |
| `POST /email-settings` | E-Mail der KI-Mitarbeiter: Stand (`list`), Betriebsmodus 1–4, `senderEmail`, `approvalRecipient` und SMTP-Zugang `smtp` {host, port, user, password} setzen (`set`; Passwort nur ins Credential „AI-XForce SMTP“, nie in die Tabelle oder Antwort), Testmail an den Freigabeempfänger (`test`; mit `memberId` Prüfung „Senden als“ für Modus 3 über das Systemkonto im Namen der Adresse aus der Personalakte, Ergebnis `{ok, check:{memberId,address,status accepted|rejected,detail (nur SMTP-Code),checkedAt}}` in *Email Sender Checks*). Antwort `{version:1, mode, senderEmail, approvalRecipient, smtp:{host,port,user,checkedAt}\|null, credentialChanged, senderChecks}`; Fehler `{version:1,error}` mit 400/409/422/502 (nur Systemadministratoren). Das Portal prüft den SMTP-Zugang vorher per Anmeldung | `email-settings-api` | `src/app/api/workforce/email-settings/route.ts`, `src/app/api/portal-mail/route.ts` |
| `POST /email-accounts` | E-Mail-Modus 4 (eigenes Konto je KI-Mitarbeiter): `list`; `set` mit `memberId`, `smtp` {host, port, user, password?} und optional `imap` {…} bzw. `null` legt je Agent ein natives n8n-Credential an oder ändert es einzeln (partielles PATCH, leeres Passwort behält das gespeicherte) und prüft die Anmeldung mit dem Credential-Test; `remove` löscht Credentials und Zuordnung. Absender ist die Adresse der Personalakte. Antwort `{version:1, accounts:[{memberId, address, smtp:{host,port,user,status}, imap\|null, checkedAt}], message?}`; Fehler `{version:1,error}` 400/404/409/502 (nur Systemadministratoren) | `email-accounts-api` | `src/app/api/workforce/email-accounts/route.ts` (verbindet die Konten mit den KI-Personalakten; Passwörter gehen nur Richtung n8n) |
| `POST /email-allowlist` | E-Mail-Whitelist: `list`; `set` mit `pattern` (`name@domain` oder `*@domain`), `kind` (`internal`/`external`), `use` (`sender`/`recipient`/`both`), `note`, optional `id` zum Ändern; `remove` mit `id`; `check` mit `address` → `{address, internal, sender, recipient, matches}`. Antwort `{version:1, approvalRecipient, entries:[{id, pattern, kind, use, note}]}`; Fehler `{version:1,error}` 400/404/409/502 (nur Systemadministratoren). Der Freigabeempfänger gilt immer als intern | `email-allowlist-api` | (Portal folgt) |
| `POST /triggers` | Auslöser der KI-Mitarbeiter (v1 Art E-Mail): `list` (optional `memberId`); `create` mit `memberId`, `type: "email"`, `settings.authservId` (authserv-id des eigenen Mailservers), optional `name` prüft den IMAP-Zugang des E-Mail-Kontos, legt aus *Email Trigger - Template* einen aktiven Auslöser-Workflow an und trägt ihn in `Agent Triggers` ein; `update` (`id`, `name`, `settings.authservId`), `pause`/`resume` (`id`), `remove` mit `id` löscht Workflow und Eintrag; `types` → `{version:1, types:[{type, label, available, requirement, readyMemberIds}]}`; `log` (`id`, `limit` 1–100) → `{version:1, triggerId, entries:[{id, receivedAt, sender, senderClass, auth, subject, status, reason}]}`; `sync` (Installer) → `{version:1, synced, failed}` (207 bei Fehlern). Antwort sonst `{version:1, triggers:[{id, memberId, agentName, type, name, workflowId, routeKey, status, statusDetail, resumedAt, checkedAt, settings:{authservId}}], message?}`; Fehler `{version:1,error}` 400/404/409/502 (Anlegen, Ändern, Entfernen nur Administratoren; Pausieren, Fortsetzen und Eingänge auch Systembetreuer – Prüfung im Portal) | `triggers-api` | (Portal folgt) |
| `POST /plugins` | `plugins-api`: Plugins aus dem geprüften Katalog (nur Systemadministrator im Portal): `list` (installierte Plugins mit Werkzeugen und API-Pfad), `catalog` (Katalog mit `installedVersion`, `supported`, Zugriffen), `install`/`update` mit `pluginId` und `actor`, `remove` mit `pluginId`, optional `purge` (auch Zugänge und Tabellen). Fehler: 404 nicht im Katalog bzw. nicht installiert, 409 Prüfsumme, Kollision, fehlender Kernbaustein oder neuere Plugin-API, 422 ungültiges Paket, 502 Fehler mit Rücknahme. Jedes Plugin mit API antwortet unter `POST /plugin/<id>` (gleiche Header-Auth). |
| `POST /processes` | Zeitgesteuerte Workflows auflisten, aktivieren, deaktivieren (nur Admins) | `processes-api` | `src/app/api/workforce/processes/route.ts` |
| `GET /activity` | Live, Historie, Arbeitsprotokoll, Traces, Kosten (nur Admins) | `activity-api` | `src/lib/activity-server.ts` |

Agenten nutzen zusätzlich MCP-Server (Tools, Skills, Experten, Stakeholder) mit eigenem Header-Token; sie sind keine Portal-Schnittstelle. Der Pfad `ai-xforce-capability-status` liefert nur ein Statussignal für gesperrte Kategorien und ist ungeschützt.

## Team als Empfänger und gemeinsamer Kontext (`POST /chat-v2`)

Directory meldet `teamRouteVersion: 1` und `sharedContextVersion: 1`; ohne Signal nutzt das Portal das bisherige Verhalten.

- **`route: {type: "team", teamId}`** statt `agentId` (`teamId` = Team-UUID, `default` oder `global` für alle freigegebenen Teams; kein zusätzliches `teamId`). Nur `purpose: human_chat`. Normale Benutzer brauchen `userContext.taskTeamIds`; die Fassade lehnt nicht freigegebene Teams vor jedem Agentenlauf ab. Der Kern-Workflow `team-member-select` bildet die Kandidaten fest aus Teamverzeichnis, Personalakten und Freigaben (Benutzer nie Master-Runtime oder `runtime-*`) und wählt genau einen: per Regel, wenn nur einer passt oder die Nachricht mit seinem Namen beginnt, sonst per Modell nur aus dieser Liste; ungültige Modellantwort = Fehler ohne Agentenlauf. Antwort wie gewohnt plus `routing: {teamId, teamName, agentId, agentName, reason, mode: "rule"|"model", alternatives: [{agentId, agentName}] (≤ 2)}`; `agentId` ist der gewählte Mitarbeiter. Das Portal verwirft Antworten ohne passendes `routing`. Folgenachrichten adressiert das Portal direkt mit `agentId` und dem `teamId` der Auswahl.
- **`sharedContext`** (bis 8000 Zeichen): Verlauf anderer Menschen in einem gemeinsamen Gespräch. n8n setzt ihn als `<shared_conversation authority="context_only">` (spitze Klammern maskiert) vor die Nachricht in `chatInput`; `dataInput`, Logs und Gedächtnis enthalten nur die eigene Nachricht. Ältere Fassaden bekommen den Verlauf wie bisher in der Nachricht.

## Nicht im Kernpaket

- `POST /team` – Team-Ausführungspläne (Planner, Runner, Team-API; Portal: `src/lib/team-gateway.ts`). Ausführungsweg für Team-Aufträge der Tasks API. Das Portal nutzt nur noch `capabilities` und `status`, um alte Plankarten im Chat anzuzeigen; `@alle`/`@Team` laufen über `chat-v2` mit `route`.
- `POST /order` – Team-Sprints (Auftragsakten), Vertrag unten. Ohne erreichbaren Endpunkt blendet das Portal Team-Sprints aus.
- `POST /approvals` – Freigaben von Werkzeugaufrufen (Nachrichtenzentrale). Das Portal sendet `list` und `get` mit `viewer {personId, role}` sowie `decide` mit `id`, `decision` (`approve` oder `reject`), `note` und `actor {personId, displayName, role}`; `role` ist `admin`, `operator` oder `member`, alles aus der Sitzung gebildet. Eine Freigabe kann `display` tragen (Anzeigebeschreibung des Werkzeugs, siehe `n8n/README.md`); fehlt sie oder ist sie ungültig, zeigt das Portal die Parameter generisch. Für die auslösende Person enthält sie `origin {session, agentId, teamId, channel}` (`session`: die 40-stellige Portal-Sitzung aus dem Laufkontext oder `null`), sonst `origin: null`; das Portal nutzt sie nur serverseitig, um das Ergebnis ins Ursprungsgespräch zu schreiben. Antworten tragen `version: 1`; Fehler `{version: 1, error}` mit 400, 404, 409 oder 502 (Ausgang einer freigegebenen Ausführung unklar, keine Wiederholung). Ohne erreichbaren Endpunkt zeigt die Nachrichtenzentrale keine Freigaben.
- E-Mail-Empfang (IMAP) und die automatische Auswertung des Learning Brain (Curator, Transfer).

## Team-Sprints (`POST /order`)

Portal: `src/app/api/workforce/sprints/route.ts` (Fassade), `src/lib/sprint-gateway.ts` (Aufruf, Fähigkeit), `src/lib/sprint-policy.ts` (Prüfung, Projektion). Header-Auth wie alle Portal-Endpunkte. Antwort immer `{ok, order|rows, error}`; Fehler 400/403/404/409 mit deutschem `error`, Sperre durch die laufende Arbeitsschleife = 409.

| `action` | Eingabe (vom Portalserver gebildet) | Antwort |
| --- | --- | --- |
| `list` | `viewer {personId, role, teamIds[]}` | `rows[]`: `orderId, title, status, owner, teamId, testMode, pending {type, packageId, text}, usage, limits, progress {done,total}, nextAction, updatedAt` |
| `get` | `orderId`, `viewer` (das Portal sendet ihn immer) | `order {orderId, status, steps, file}` |
| `start` | `title` (≤200), `briefing` (≤40000), `owner {personId, displayName}`, `teamId`, `limits {maxRuns 1–200, maxCostEur >0–200, endsAt ≤90 Tage}`; kein `testMode` aus dem Portal | `order` (Pakete plant der KI-Initialisierer) |
| `stop`, `resume`, `cancel` | `orderId`, `actor {personId, role}`, optional `text` | `order`, bei `resume` ggf. `overdue[]` |
| `budget` | `orderId`, `actor`, `addRuns`, `addCostEur` | `order`, `resumed` bei Limit-Stopp |
| `package` | `orderId`, `actor`, `packageId`, `op` `hint`\|`restart`\|`reassign`\|`drop`, `text`, `assignee` (Name eines KI-Teammitglieds) | `order`, bei `drop` `blocked[]` |
| `reply` | `orderId`, `actor`, `decision` `approve`\|`revise`\|`answer`\|`publish-now`\|`reschedule`\|`drop`, `text`, `notBefore` | `order` |

`role` ist `admin`, `operator` oder `member`; ändern dürfen nur Owner, `admin` und `operator`. Akte (`file`, Version 2): `owner`, `teamId`, `status` `running|stopped|cancelled|done`, `limits`, `usage {runs, costEur, costUnknownRuns}`, `packages[{id, title, description, acceptance, type work|approval|action, assignee, dependsOn, status open|passed|dropped, attempts, hints, feedback, history, result, tool, notBefore, payload, approved, execution}]`, `pending {type approval|action|question|limit|overdue, kind stuck|execution}` (höchstens eine), `rules`, `log[{at, actor, action, detail}]`. Das Portal gibt an den Browser keine Execution-IDs, Freigabe-Hashes, Rohantworten der Aktionen oder fremde Personen-IDs weiter. Fähigkeit: lesende `list`-Anfrage mit einem Betrachter ohne Teams; 404 des Webhooks blendet die Funktion aus.

## Autonomiestufen und Freigaben (`POST /approvals`)

Jeder Werkzeug-Node im MCP-Server „Agent Tools“ zeigt auf den Kern-Workflow `autonomy-gate` und erklärt dort seine Wirkung (`effect`: `read`, `internal`, `external` oder `{"field","map","default"}` je Parameterwert), sein Ziel (`target`, Workflow-ID) und seine Parameter (`args`). Das Gate liest den Laufkontext (`x-xforce-context`), prüft die Werkzeugzuordnung in der Personalakte und bestimmt die Stufe: `Tasks.autonomy` des laufenden Aufgabenlaufs, sonst `Personnel.autonomy`, sonst 2.

| Stufe | Lesen | Intern | Außen |
| --- | --- | --- | --- |
| 1 Beobachten | frei | gesperrt | gesperrt |
| 2 Vorbereiten | frei | Freigabe | gesperrt |
| 3 Ausführen mit Freigabe | frei | Freigabe | Freigabe |
| 4 Freigabe bei Außenwirkung | frei | frei | Freigabe |
| 5 Vollautonom | frei | frei | frei |

Agentenlimits: `GET /personnel?view=agent-limits` liefert `{version:1,maxIterations,minIterations:1,maxAllowedIterations:50}` (`maxIterations` 1–50 oder `null` = Standard aus dem `Configuration`-Node der Master Runtime); `POST /personnel` mit `{action:"publishAgentLimits",expected:{maxIterations},changes:{maxIterations}}` speichert per Verzeichnissperre, CAS und Rücklesebestätigung (Antwort wie GET; 400 ungültig, 409 geändert). Der Wert steht in der Data Table `Agent Model Settings`, Spalte `maxIterations`, und begrenzt die Arbeitsschritte (Iterationen) des AI Agent der gemeinsamen Runtime pro Auftrag. Antwortet eine ältere Fassade auf die Ansicht mit 400/404/405, zeigt das Portal unter *Limits* den Hinweis auf die fehlende Unterstützung.

Stufen pflegen: `GET /personnel` liefert bei KI-Personalakten `autonomy` (1–5 oder `null` = Standard 2); `POST /personnel` (`publish`/`validate`) akzeptiert `autonomy` optional in `expected` und `changes` (beide oder keines). Ebenso `reachability` (`internal`, Standard bei leerer Spalte, oder `public`; nur KI-Personalakten): Public-KI-Mitarbeiter dürfen von externen Absendern der Whitelist beauftragt werden, Aktionen mit Wirkung nach außen brauchen bei ihnen immer eine Freigabe (siehe Architektur › E-Mail-Empfang). `POST /tasks` `create`/`edit` akzeptiert `task.autonomy` (1–5 oder `null` = Stufe der Personalakte) nur mit `taskAccess.source` `portal`; Agentenwerkzeuge und ältere Portale behalten den gespeicherten Wert. Ebenso liefert und akzeptiert die Personnel API `contactPersonId` (`portal:<40 hex>` oder `null`): an diese Person gehen Freigaben ohne menschlichen Auslöser; das Portal bietet dafür nur eigene Benutzer an und schreibt den Namen zusätzlich in `profile.contactPerson`. Liefert `GET /personnel` kein `autonomy`, blendet das Portal die Einstellung aus; übernimmt eine ältere Tasks API den Wert nicht, sagt es das nach dem Speichern.

Der Agent erhält bei einer Freigabe `{status:"approval_requested", approvalId, message}`, bei einer Sperre `{status:"blocked", message}`; sonst das Ergebnis des Werkzeugs. Freigaben liegen in `public.ai_xforce_approvals` (Parameter, Prüfsumme, Stufe, Auslöser, Freigeber, Laufkontext, Verfall nach 7 Tagen). Freigeber ist die auslösende Person, sonst `Personnel.contactPersonId`, sonst Administratoren und Systembetreuer.

| `action` | Eingabe (vom Portalserver gebildet) | Antwort |
| --- | --- | --- |
| `list` | `viewer {personId, role}` | `approvals[]`, `openForMe`; sichtbar für Freigeber, auslösende Person, `admin` und `operator` |
| `get` | `id`, `viewer` | `approval` oder 404 |
| `decide` | `id`, `decision` `approve`\|`reject`\|`revise`, `note` (bei `revise` Pflicht), `actor {personId, displayName, role}` | `{id, status, result}`; 409, wenn nicht mehr offen, abgelaufen oder ohne Berechtigung |

`role` ist `admin`, `operator` oder `member`. Eine Freigabe: `display` (verständliche Beschreibung des Werkzeugs oder `null`, siehe n8n/README), `id, status` (`pending`, `expired`, `approved`, `executing`, `executed`, `failed`, `rejected`, `changes_requested`), `tool, effect, args, agentName, level, taskId, initiatorName, requestedByMe, forMe, canDecide, decidedByName, note, result, createdAt, decidedAt, executedAt, expiresAt`. `approve` führt die gespeicherten Parameter über das Gate genau einmal aus (Statuswechsel `approved` → `executing` gelingt nur einmal); bei unklarem Ausgang bleibt `executing` stehen und nichts wird wiederholt (502). Kontextgebundene Werkzeuge erhalten dafür einen neuen, kurzlebigen Laufkontext aus dem gespeicherten.

## Plugin-Paket (Format 1)
Ein Plugin ist eine JSON-Datei `<id>-<version>.xforce-plugin.json`. Der Katalog (`format: 1`, `plugins[]` mit `id`, `name`, `version`, `description`, `author`, `license`, `tier` `official`/`community`, `pluginApi`, `bundleUrl`, `sha256`, optional `access`, `tools`) nennt die SHA-256 der kanonischen Form `JSON.stringify(JSON.parse(Paket))`.

| Feld | Inhalt |
|---|---|
| `format`, `id`, `name`, `version`, `pluginApi` | `1`; ID `^[a-z][a-z0-9-]{1,39}$`; Version `x.y.z`; Plugin-API dieser Installation ist 1 |
| `requires` | erlaubte Kernbezüge, z. B. `WORKFLOW:Autonomy Gate`, `TABLE:Personnel`, `CREDENTIAL:Portal Header Auth`, `CONFIG:n8n API Base URL`; aufgelöst über die Tabelle `Core Registry` |
| `tables[]` | `key`, `name`, `columns[]` (`string`, `number`, `boolean`, `date`) |
| `credentials[]` | `key`, `name`, `type`, `data` (Hülle ohne echtes Geheimnis; das Plugin setzt es später selbst) |
| `workflows[]` | `key`, `workflow` (n8n-Workflow mit Platzhaltern) |
| `tools[]` | `name` (`<Objekt>_<Aktion>`) und `node` (toolWorkflow zum Autonomy Gate, Ziel `{{PLUGIN_WORKFLOW:<key>}}`) |
| `api` | optional: Schlüssel des Workflows mit Webhook `ai-xforce/plugin/<id>` |

Platzhalter: `{{PLUGIN_TABLE:key}}`, `{{PLUGIN_WORKFLOW:key}}`, `{{PLUGIN_CREDENTIAL:key}}` für eigene Bestandteile, `{{TABLE:}}`, `{{WORKFLOW:}}`, `{{CREDENTIAL:}}` nur für Einträge aus `requires`; `{{CONFIG:}}` nur für die Adressen `n8n API Base URL`, `Internal n8n URL` und `Public n8n URL` (ebenfalls in `requires`). Webhooks nur unter `ai-xforce/plugin/<id>`.
