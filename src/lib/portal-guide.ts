// Bedienleitfaden des Portals für den Hilfe-Bot. Liegt im Code, damit er im Image steckt und zur Portal-Version passt.
// Abschnitte beginnen mit "## " und einem zusammenfassenden Satz. Bei Änderungen an der Oberfläche im selben PR anpassen.
export const portalGuide = String.raw`## Navigation
Die Leiste oben führt zu Übersicht, Chat, Aufträge, Teams, Wissen und (für Administratoren und Systembetreuer) Aktivität; rechts liegen bei offenen Vorgängen die Nachrichten, außerdem Einstellungen, das eigene Profil und Abmelden.
- Menüpunkte erscheinen nur, wenn die Funktion in der Installation verfügbar ist und du sie nutzen darfst. Fehlt ein Menüpunkt, fehlt die Berechtigung oder die Funktion.
- Auf dem Smartphone und anderen schmalen Bildschirmen führt das Logo *AI-XForce* zur Übersicht. Chat, Aufträge, Teams und Wissen stehen direkt in der Leiste; Aktivität öffnet das Drei-Punkte-Menü (*Weitere Menüpunkte*). Rechts stehen nur Symbole: Zahnrad für Einstellungen, dein Bild für das Profil und ein Pfeil zum Abmelden.
- Der XForce AI Bot unten rechts beantwortet Fragen zum System. Er führt nichts aus.

## Nachrichten und Freigaben
Die Sprechblase mit roter Zahl oben rechts, links neben dem Zahnrad, erscheint nur, wenn etwas auf dich wartet; sie öffnet die Seite *Nachrichten*.
- Der Zähler aktualisiert sich von selbst, ohne Neuladen: neue Chat-Nachrichten sofort, Freigaben und Aufträge aus dem Hintergrund (etwa ein zeitgesteuerter Auftrag) spätestens nach einer Minute. Offene Gespräche zeigen neue Nachrichten anderer Menschen ebenfalls sofort.
- Jede Nachricht führt mit einem Klick an die Stelle, an der du handeln musst: eine Freigabe (*Prüfen*), ein eigener Auftrag, dessen Ergebnis auf deine Abnahme oder dessen Teamplan auf deine Freigabe wartet (*Prüfen*, öffnet den Auftrag), oder ein Team-Sprint, der auf deine Entscheidung wartet (*Öffnen*). Sie verschwindet, sobald du dort gehandelt hast. Per E-Mail benachrichtigt dich das Portal, wenn du das unter *Profil → Benachrichtigungen* einstellst.
- Eine Freigabe entsteht, wenn ein KI-Mitarbeiter etwas tun will, das er nach seiner Autonomiestufe nicht ohne Zustimmung tun darf. Die Seite sagt in einem Satz, was er vorhat und warum er fragt, und listet unter *Das soll passieren* die Angaben in verständlicher Form, etwa Aufgabe, Zuständig, Start und Abnahme, mit Namen statt IDs. Hast du die Anfrage selbst im Chat ausgelöst, siehst du ein angehängtes Bild direkt als Vorschau. *Technische Details* zeigt Werkzeug und Angaben unverändert.
- *Freigeben* erlaubt dem KI-Mitarbeiter die angefragte Aktion; du führst selbst nichts aus. Nach einer Rückfrage erledigt das System sie sofort und genau einmal und zeigt danach, ob sie gelungen ist, oder die Fehlermeldung. *Ablehnen* verwirft sie; ein Grund ist freiwillig und wird an der Freigabe festgehalten.
- Entscheiden darf, wer den Lauf ausgelöst hat; gibt es keinen Auslöser, die in der Personalakte hinterlegte Person, sonst Administratoren und Systembetreuer. Offene Freigaben verfallen nach einigen Tagen.
- Hast du die Anfrage im Chat ausgelöst, erscheint das Ergebnis danach auch in diesem Gespräch: erledigt (mit Datei als Download, falls eine entstanden ist), fehlgeschlagen, abgelehnt oder abgelaufen.
- Ist nach dem Freigeben unklar, ob die Aktion ausgeführt wurde, steht die Freigabe auf *Wird ausgeführt*. Sie wird nicht automatisch wiederholt; prüfe das Ergebnis am Ziel, bevor du den Auftrag neu gibst.

## Übersicht
Die Startseite zeigt dein AI-Team, letzte Gespräche (ein Klick öffnet das Gespräch direkt im Chat), Kennzahlen und den Systemzustand.
- *＋ Chat starten* öffnet einen neuen Chat, *Team entdecken* führt zu den Teams.
- Unter *System Health* siehst du, ob die AI-Workforce erreichbar ist.

## Chat
Im Chat schreibst du einem KI-Mitarbeiter oder einem ganzen Team eine Nachricht.
- Den Empfänger wählst du über das Feld mit seinem Namen links neben dem Eingabefeld oder indem du im Eingabefeld „@“ tippst und einen KI-Mitarbeiter oder ein Team aus der Liste wählst. Jede Nachricht geht an genau einen Empfänger.
- Im selben Auswahlmenü optional einen *Teamkontext* wählen: Der KI-Mitarbeiter arbeitet dann mit der Mission und den Kollegen dieses Teams.
- Das Eingabefeld bleibt unten sichtbar und wächst mit dem Text. Hast du im Verlauf nach oben gescrollt, bringt dich *Zur neuesten Nachricht* zurück ans Ende.
- Mit *+ Neuer Chat* beginnt ein neues Gespräch; frühere Gespräche stehen links unter *Deine Gespräche* (auf dem Smartphone öffnet der Knopf mit dem Namen des aktuellen Gesprächs neben *+ Neuer Chat* die Liste). Das Suchfeld darüber filtert nach Namen. Fährst du mit der Maus über ein Gespräch, erscheint rechts ein Menü mit drei Punkten: *Umbenennen* (auch per Doppelklick; Enter speichert, Esc bricht ab), *Anheften* (angeheftete Gespräche stehen oben unter *Angeheftet*, *Lösen* hebt das auf) und *Löschen*. Das Löschen entfernt nur den Portal-Verlauf, nicht das Gedächtnis des KI-Mitarbeiters.
- Dateien und Bilder lassen sich an eine Nachricht anhängen.
- Ein Klick auf das Profilbild eines KI-Mitarbeiters im Verlauf öffnet rechts seine Personalakte, genau wie unter Teams (mit Verwaltungsrecht bearbeitbar, sonst nur lesen). *Chat starten* wechselt zu einem anderen KI-Mitarbeiter, × schließt das Fenster.
- Menschen im Chat: Im Empfänger-Menü unter *Menschen* oder per @Name holst du andere Portal-Benutzer ins Gespräch (Menschen mit gemeinsamem Team; Administratoren erreichen alle). Das Gespräch erscheint dann auch in ihrer Liste, mit allen Funktionen. *Alle im Gespräch* schreibt nur den Menschen; mit @Name eines KI-Mitarbeiters antwortet er für alle sichtbar und kennt, was ihr seit seiner letzten Antwort geschrieben habt. Gemeinsame Gespräche zeigen unter dem Titel, mit wem du schreibst, und einen Zähler für Ungelesenes; neue Nachrichten erscheinen auch in den Nachrichten oben rechts. Wer ein Gespräch nicht begonnen hat, kann es über das Menü *Verlassen*.
- Fährst du mit der Maus über eine Nachricht, erscheint neben der Uhrzeit ein Kopieren-Symbol; ein Klick kopiert den Nachrichtentext (Antworten mit Formatierung als Markdown), kurz bestätigt durch *Kopiert*. Auf dem Smartphone ist das Symbol dauerhaft dezent sichtbar.
- Läuft eine Antwort lange oder bricht ab, wird nichts automatisch erneut gesendet. Prüfe zuerst den Verlauf, bevor du die Nachricht noch einmal schickst.
- Du kannst einen KI-Mitarbeiter im Chat auch bitten, einen Auftrag für dich anzulegen; er nutzt dafür seine Werkzeuge, sofern sie in seiner Personalakte freigegeben sind.

## Team-Auftrag im Chat
Ein Team-Auftrag lässt mehrere KI-Mitarbeiter nach einem gemeinsamen Plan arbeiten.
- Im Chat ein Team als Empfänger wählen (z. B. per „@“) und das Ziel beschreiben; der Senden-Knopf heißt dann *Plan erstellen*.
- Die Teamleitung legt einen Plan mit Schritten vor. *Freigeben & starten* führt ihn aus, *Plan anpassen* ändert ihn per weiterer Nachricht.
- Der Fortschritt erscheint als Plankarte im Chat.

## Aufträge
Unter *Aufträge* vergibst du Arbeit an einen KI-Mitarbeiter, ein KI-Team oder einen Workflow, einmalig oder zeitgesteuert. Aufträge sind Arbeit für die KI-Mitarbeiter, keine persönlichen To-dos der Menschen.
- *＋ Neuer Auftrag* öffnet das Auftrags-Studio. Ausfüllen: *Titel*, *Anweisung* (was zu tun ist, mit Kontext) und *Erwartetes Ergebnis*.
- *Wer übernimmt den Auftrag?*: Reiter *KI-Mitarbeiter*, *KI-Team* oder *Workflow* wählen und dann aus der Liste auswählen. Optional einen *Teamkontext*, *Custom Tags*, *Fälligkeit* und *Priorität* setzen.
- *Ausführung → Start*: *Manuell starten (einmalig)*, *Manuell starten (dauerhaft)*, *Zeitgesteuert einmalig* (Datum und Uhrzeit) oder *Wiederkehrend* (täglich, wöchentlich, monatlich).
- *Autonomie*: Standard ist *Wie in der Personalakte*. Wer das Häkchen entfernt, wählt eine der Stufen A1–A5; sie gilt nur für die Läufe dieses Auftrags, etwa A5 für einen erprobten wöchentlichen Bericht oder A3 für einen heiklen Auftrag. Unter der Auswahl steht, was der KI-Mitarbeiter dann selbstständig, nur mit Freigabe oder gar nicht darf. Auf der Auftragskarte zeigt ein farbiger Chip (z. B. „A5 · Vollautonom“) eine eigene Stufe; ohne Chip gilt die Personalakte.
- *Abnahme → Abnahme durch*: Standard für neue Aufträge ist *Keine* (erledigt, sobald der Lauf erfolgreich war); Aktionen nach außen schützt die Freigabe vor der Aktion je nach Autonomiestufe. *Mich persönlich* oder *Anderen KI-Mitarbeiter* (prüft gegen das erwartete Ergebnis) lohnt sich, wenn die Qualität des Ergebnisses zählt; wiederkehrende Aufträge laufen dann erst nach der Abnahme weiter.
- Speichern legt den Auftrag an. Manuelle Aufträge startest du auf der Kachel mit *▶ Auftrag starten*; zeitgesteuerte laufen von selbst und lassen sich mit *▶ Jetzt starten* vorziehen.
- Der Schalter oben rechts auf der Kachel eines zeitgesteuerten Auftrags pausiert die Zeitsteuerung oder aktiviert sie wieder (nur bei offenen oder wartenden Aufträgen).
- Liegt ein Ergebnis zur Abnahme vor, öffnest du den Auftrag und prüfst es; danach abnehmen oder weiterplanen. Erledigte Aufträge stehen im Reiter *Archiv*.
- Oben filtern und sortieren: Suche, Tags, Sortierung nach Priorität, Fälligkeit, Änderung oder Name.

### Team-Sprints
Nur sichtbar, wenn die Installation Team-Sprints anbietet. Ein Team-Sprint ist ein größerer Auftrag an genau ein KI-Team: Die Auftragsleitung zerlegt ihn in Arbeitspakete, die das Team nacheinander abarbeitet; ein Prüfer kontrolliert jedes Ergebnis.
- Auf der Auftragsseite zeigt das *SPRINT CONTROL CENTER* den Sprint, der dich gerade am meisten braucht (offene Entscheidung zuerst). *Alle Team-Sprints →* öffnet die Übersicht mit den Filtern *Aktiv*, *Archiv*, *Wartet auf mich*, *Laufend* und *Gestoppt*.
- *＋ Neuer Team-Sprint*: Titel, Briefing, Team und Grenzen (Agentenläufe, Budget, optional Sprintende) angeben und *Team-Sprint starten*. Das Planen kann einige Minuten dauern.
- Im Sprint stehen oben Fortschritt, Agentenläufe, Budget und Außenwirkung. Veröffentlichungen (Landingpage, LinkedIn) geschehen nur nach deiner Freigabe.
- Eine offene Entscheidung erscheint als orange Karte *DEINE ENTSCHEIDUNG*: *Freigeben*, *Ändern* oder *Ablehnen*; Rückfragen beantwortest du mit *Antworten*; bei erreichter Grenze *Erhöhen & fortsetzen*; bei verpassten Terminen *Jetzt*, *Neuer Termin* oder *Streichen*.
- *■ Stoppen* hält den Sprint an, *▶ Fortsetzen* setzt ihn fort. *Sprint abbrechen …* im Menü ⋯ ist endgültig. *Protokoll einblenden* zeigt alle Schritte.
- Ein Klick auf ein Arbeitspaket öffnet Auftrag, Prüfkriterium, Versuche und Ergebnis. Dort kannst du einen Hinweis geben, das Paket *Neu starten*, die Zuständigkeit ändern oder das Paket *Paket streichen*.
- Steuern dürfen der Verantwortliche (wer den Sprint gestartet hat), Administratoren und Systembetreuer. Andere Teammitglieder sehen den Sprint nur lesend.

## Teams und Personalakten
Unter Teams verwaltest du Teams, KI-Mitarbeiter (Personalakten), Experten, Skills und Stakeholder.
- Jede Teamkarte zeigt Menschen und KI-Mitarbeiter in einer Reihe; KI-Mitarbeiter tragen ein *KI*-Abzeichen am Profilbild. Menschen sind Portal-Benutzer mit Teamfreigabe. Ab neun Mitgliedern zeigt die Karte acht Profilbilder und *+N · Alle zeigen*; das filtert die Personalakten-Spalte auf dieses Team (× hebt den Filter auf). Auch die Grafik oben (hier und in der Übersicht) zeigt im geöffneten Team Menschen und KI-Mitarbeiter; ein Klick auf einen Menschen öffnet seine Personalakte.
- *＋ Neues Team* (nur mit Verwaltungsrecht) legt ein Team mit Name, Mission und Mitgliedern an; *Team konfigurieren* ändert es. Mitglieder stehen als Chips (Filter *Alle*, *Menschen*, *KI*; × entfernt), neue findest du über *Hinzufügen* per Name oder Rolle. Einen Menschen hinzuzufügen gibt ihm die Teamfreigabe wie in der Benutzerverwaltung. Änderungen werden erst mit *Team speichern* übernommen.
- *＋ Neues Teammitglied* in der Leiste über den Teams stellt einen KI-Mitarbeiter ein (nur mit Verwaltungsrecht): Rolle in ein paar Sätzen beschreiben, optional ein oder mehrere Teams wählen, *Entwurf erstellen*. Die KI schlägt Namen, Jobtitel, Mission, Rolle, Verhaltensregeln, Agenten-DNA, Symbol, Farbe, Fähigkeiten und Team vor; alles ist änderbar, *Überarbeiten* setzt einen Anpassungswunsch um. Erst *Jetzt einstellen* im letzten Schritt legt den Mitarbeiter an. *Ohne KI manuell anlegen* bietet das frühere Formular. In der Personalakte setzt der KI-Button (Dokument mit „KI“) oben rechts an Rolle und Verantwortung, Verhaltens-DNA, Kommunikationsstil, Beitrag im Team und Individuelle Verhaltensregeln einen KI-Vorschlag direkt ins Feld; übernommen wird er erst mit *Speichern*, *Verwerfen* stellt den alten Stand wieder her. Die dunkelblaue Spalte *Personalakten* links listet alle KI-Mitarbeiter mit Suche.
- Ein Klick auf eine Person in der Spalte oder in einer Teamkarte öffnet ihre Personalakte im Seitenfenster; die Spalte bleibt zum Wechseln nutzbar, *Chat starten* und *×* stehen oben. Ungespeicherte Änderungen werden vor dem Schließen oder Wechseln abgefragt. Rechts im Kopf der Personalakte zeigt ein Ring die Autonomiestufe (z. B. 4 von 5, mit Namen; *Standard*, wenn keine eigene Stufe gesetzt ist); ein Klick darauf öffnet *Profil → Autonomie*. In der Personalakte: *Übersicht*, *Profil* (oben Persönliche Angaben mit Telefonnummer und Teamzugehörigkeit (Administratoren ordnen Teams per Klick zu oder entfernen sie; gilt sofort), darunter links Autonomie, rechts KI-Modell und darunter Visuelle Identität mit Farbe und Emoji, Rolle und Verantwortung, E-Mail mit Adresse und Signatur; Profilbild und Mission ändern Administratoren mit Klick im Kopfbereich, erkennbar am Stift; der Stift am Profilbild öffnet *Profilbild ändern* mit eigenem Upload samt Zuschnitt oder KI-Vorschlägen, die erst auf Klick entstehen, wählbar in Team-Stil, Fotorealistisch oder Illustration mit optionaler Anweisung; nach dem Übernehmen gibt es *Profilbild rückgängig*), *DNA* (Verhaltens-DNA, Kommunikationsstil, Teamrolle, Verhaltensregeln), *Fähigkeiten* (freigegebene Tools, Skills, Experten, Stakeholder), *Erinnerungen* und *Versionen*. Der KI-Button oben rechts an Rolle und Verantwortung, Verhaltens-DNA, Kommunikationsstil, Beitrag im Team und Verhaltensregeln öffnet den KI-Ausfüllagenten: optional eine Anweisung eingeben, bei Texten *Ergänzen* oder *Ersetzen* wählen, *Ausfüllen* (Strg + Enter); der Vorschlag steht ungespeichert im Feld, *Rückgängig* am Button stellt den vorherigen Inhalt her. *Speichern* zeigt vor dem *Veröffentlichen* die Liste der Änderungen.
- Ein Klick auf einen Menschen öffnet seine Personalakte: *Profil* (Funktion, Rolle, Teams; E-Mail, „Über mich“ und Freigaben nur für ihn selbst und Administratoren), *Zusammenarbeit* (für welche KI-Mitarbeiter er Bezugsperson ist) und bei der eigenen Akte *Erinnerungen* (was ein gewählter KI-Mitarbeiter sich über dich merkt).
- *Erinnerungen* zeigt, was der KI-Mitarbeiter für dich gespeichert hat, mit deinem Namen davor (z. B. „Alex bevorzugt kurze Antworten“). Du kannst suchen, mit *+ Neu* ergänzen, ändern, anheften und löschen.
- *Profil → Bezugsperson* wählt einen Portal-Benutzer aus. Er entscheidet Freigaben, die ohne menschlichen Auslöser entstehen, etwa bei geplanten Aufträgen; ohne Bezugsperson entscheiden Administratoren und Systembetreuer.
- *Profil → Autonomie* legt fest, was ein KI-Mitarbeiter ohne Rückfrage tun darf: A1 *Beobachten* bis A5 *Vollautonom*, per Klick oder Pfeiltasten. Der dunkle Bereich zeigt die gewählte Stufe, darunter steht je Aktion (lesen, intern ändern, nach außen wirken), ob er sie selbstständig, mit Freigabe oder gar nicht ausführt. Mit *Systemstandard verwenden · A2* gilt der Standard Stufe 2 *Vorbereiten*. Ändern dürfen Administratoren; wirksam wird die Stufe erst mit *Speichern* und gilt ab dem nächsten Auftrag.
- *Entlassen* archiviert einen KI-Mitarbeiter; Chats und Ergebnisse bleiben erhalten.
- *Experten*, *Skills* und *Stakeholder* lassen sich anlegen, bearbeiten, testen und veröffentlichen. Damit ein KI-Mitarbeiter sie nutzt, müssen sie in seiner Personalakte unter Fähigkeiten freigegeben sein.

## Wissen
Unter Wissen liegen Company Brain (Was wissen wir?), Innovation Brain (Was könnten wir tun?) und Learning Brain (Was haben wir gelernt?).
- Im Company Brain stellst du im Wissenschat Fragen, erfasst neues Wissen (*Wissen hinzufügen*) und pflegst bestehende Einträge (aktualisieren, archivieren, Versionshistorie).
- Die Wissenslandkarte zeigt die Einträge als Netz; Suche, Cluster und Vollbild helfen beim Erkunden.
- Innovation Brain sammelt Ideen und Impulse, Learning Brain Erkenntnisse und Experimente; beide lassen sich befragen und pflegen. Ideen haben einen Umsetzungsstatus; abgeschlossene (umgesetzt oder verworfen) stehen im Reiter „Abgeschlossen“ und lassen sich dort mit „Löschen“ archivieren.
- Was du siehst und ändern darfst, hängt von deinen Wissensrechten ab.

## Profil
Im Profil stehen deine Angaben, die KI-Mitarbeiter für die Zusammenarbeit mit dir nutzen.
- Über deinen Namen oben rechts oder *Einstellungen → Profil* erreichbar. Oben wählst du den Bereich: *Persönliche Daten*, *Passwort ändern* oder *Benachrichtigungen*.
- *Persönliche Daten*: Name, Namensansprache, Beruf/Funktion, *Über mich* und *Meine Wünsche an die Zusammenarbeit*, dann *Profil speichern*.
- *Passwort ändern* setzt dein Portal-Passwort neu.
- *Benachrichtigungen*: Die Sprechblase im Portal ist immer an. Per E-Mail wählst du *Aus* (Standard), *Sofort (gebündelt)* (neue Nachrichten in einer E-Mail, höchstens alle 5 Minuten) oder *Tägliche Zusammenfassung* zu einer Uhrzeit in der Zeitzone deines Browsers (nur wenn etwas offen ist). Die E-Mail geht an die Adresse deines Kontos und nennt nur Art, Titel und Link. *Testmail an mich senden* prüft den Empfang. Ohne eingerichtetes Systemkonto (*n8n Setup → E-Mail*) ist E-Mail nicht wählbar.

## Einstellungen und Administration
Das Zahnrad oben rechts öffnet die Einstellungen; außer Profil sind sie nur für Administratoren sichtbar. Systembetreuer sehen nur *Benutzer*.
- *Benutzer*: Personen anlegen, Rolle ändern (Benutzer, Systembetreuer, Administrator), sperren und Passwort setzen. Systembetreuer können Administratoren weder ernennen noch ändern oder löschen.
- *Limits*: Höchstanzahl für Teams, AI-Mitarbeiter, AI-Stakeholder, AI-Experten, Skills und Benutzer festlegen (Standard 5/10/5/5/10/10). Ist ein Limit erreicht, lehnt das Portal weitere Anlagen mit einem Hinweis ab; Bestehendes bleibt erhalten. Im Block *Agentenausführung* steht „Max. Arbeitsschritte pro Auftrag“ (1–50, Standard 10): Bricht ein KI-Mitarbeiter umfangreiche Aufträge ab, hier den Wert erhöhen.
- *System Prompt*: Master Prompt für alle KI-Mitarbeiter und die Company-Brain-Prompts bearbeiten, mit Entwurf, Veröffentlichen und Versionshistorie.
- *n8n Prozesse*: zeitgesteuerte Workflows mit Zustand und letztem Lauf; *Deaktivieren*, *Aktivieren* und *Kosten ermitteln*.
- *n8n Setup* (Seite *Systemkonfiguration*): oben eine Statusleiste, welche Bereiche bereit sind und wo eine Aktion offen ist (Klick springt zur Karte); darunter vier Karten. *Workforce-Verbindung* (Webhook-Adresse und Header-Token; *Verbindung testen*, *Bearbeiten*), *KI-Anbieter* (Schlüssel für OpenAI, OpenAI Admin, Google Gemini und Anthropic Claude: Status, *Testen*, *Ersetzen*; ein neuer Schlüssel wird erst geprüft, das Portal zeigt danach nur die letzten vier Zeichen), *KI-Modelle* (Systemstandard und freigegebene Modelle; *Modellkonfiguration bearbeiten* öffnet die Bearbeitung am rechten Rand; ein Hinweis erscheint, solange der Schlüssel eines freigegebenen Modells ungeprüft ist) und *E-Mail* (Systemkonto für „Passwort vergessen“: *Systemkonto einrichten* bzw. *Systemkonto bearbeiten* prüft die SMTP-Anmeldung vor dem Speichern, *Testmail an mich senden*; das Passwort wird nie angezeigt; mit Häkchen gilt der Zugang auch für die KI-Mitarbeiter. Darunter *E-Mail der KI-Mitarbeiter*: Betriebsmodus 1 kein Versand, 2 gemeinsames Konto oder 4 eigenes Postfach je KI-Mitarbeiter und Empfänger über *Modus und Empfänger ändern*, *Testmail über n8n*; in Modus 4 zeigt *Postfächer der KI-Mitarbeiter* je KI-Mitarbeiter Adresse und Status, *Einrichten* bzw. *Bearbeiten* prüft SMTP und optional IMAP vor dem Speichern (IMAP wird erst mit dem Trigger-Management abgerufen), *Entfernen* löscht die Zugangsdaten).

## Aktivität
Die Aktivität (nur Administratoren und Systembetreuer) zeigt laufende und vergangene Ausführungen mit Status, Dauer, Tokens und Kosten.
- Zeitraum und Filter oben wählen; ein Klick auf eine Zeile öffnet die Details mit Ablauf und Kosten der Ausführung.
- In der Entwicklung (Aktivität oder Kosten, Tage oder Monate) zeigt das Überfahren eines Balkens sofort Datum, Wert, Aufschlüsselung und Anteil am Zeitraum; auf Touchgeräten genügt ein Tipp.
`;
