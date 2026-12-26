# Erste Schritte mit deiner AI-XForce-Installation

Du bist Administrator deiner eigenen Installation: einem Portal für die Zusammenarbeit mit KI-Mitarbeitern und einer n8n-Instanz, in der die KI-Mitarbeiter laufen. Die Adressen und Zugangsdaten bekommst du von der Person, die die Installation eingerichtet hat.

## 1. Anmelden

- **Portal:** Adresse öffnen, mit E-Mail und Passwort anmelden. Passwort unter *Profil → Passwort ändern* neu setzen.
- **n8n:** Gleiche E-Mail und gleiches Startpasswort. Die beiden Passwörter sind danach unabhängig voneinander.

## 2. OpenAI-Key eintragen

Ohne Key antworten die KI-Mitarbeiter nicht. Der Key gehört dir, und die Kosten fallen in deinem OpenAI-Konto an. Ein Ausgabenlimit im OpenAI-Konto ist sinnvoll.

Im Portal: *Einstellungen → System Setup → KI-Anbieter*, bei **OpenAI** *Ersetzen*, Key einfügen und *Prüfen und speichern*. Der Key wird zuerst bei OpenAI geprüft und nur bei Erfolg gespeichert. Genauso trägst du den optionalen OpenAI-Admin-Key (Rechnungskosten), einen Gemini-Key und einen Anthropic-Key (Claude) ein; Claude-Modelle (`claude-…`) gibst du danach im Reiter *KI-Modelle* über *Konfiguration bearbeiten* frei: Anbieter wählen, Modell in der Liste suchen und anklicken, speichern (die Liste zeigt die Textmodelle deines Schlüssels; eine nicht gelistete Modell-ID trägst du von Hand ein); *Testen* prüft einen gespeicherten Schlüssel; *Entfernen* löscht einen optionalen Schlüssel wieder, auch als Notbremse, wenn ein freigegebenes Modell ihn nutzt (die Bestätigung nennt die betroffenen Modelle).

Alternativ direkt in n8n:

1. In n8n *Overview → Credentials* öffnen.
2. **AI-XForce OpenAI** auswählen, den Key bei *API Key* eintragen und speichern. Die anderen Felder bleiben unverändert.

## 3. Erster Chat

Im Portal *Chat* öffnen und den Start-Mitarbeiter **Alex** auswählen. Stelle eine Frage, z. B. „Was kannst du für mich tun?“.

Fragen zum System selbst, etwa welche Workflows, Tools oder KI-Mitarbeiter es gibt, beantwortet das Systemhandbuch **📘 XForce Manual - Ask**. Alex hat es als Tool `Manual_Ask` bereits freigeschaltet; anderen KI-Mitarbeitern gibst du es in der Personalakte unter Fähigkeiten. Es liest Workflows mit dem Tag `xforce-core` (eigene Workflows mit diesem Tag erscheinen ebenfalls), die Personalakten und den Tool-Katalog. Gute Antworten setzen eine kurze Workflow-Beschreibung und eine Dokumentations-Sticky-Note voraus. Im Portal erreichst du das Handbuch jederzeit über den XForce AI Bot unten rechts; er erscheint, sobald der Workflow **🔌 AI-XForce - Manual API** aktiv ist.

Firmenwissen schlägt ein KI-Mitarbeiter mit `Company_Brain_Ask` nach (bei neuen vorausgewählt); mit `Company_Brain_Capture` speichert er es auf deine Bitte sofort, je nach Autonomiestufe mit Freigabe. Ideen sucht und erfasst er mit `Innovation_Brain_Ask`, `Innovation_Brain_Get` und `Innovation_Brain_Capture`. Alles gibst du in der Personalakte unter Fähigkeiten frei.

Word- und Excel-Dateien erstellt ein KI-Mitarbeiter mit dem Tool `Office_File_Create` (in der Personalakte unter Fähigkeiten freischalten), z. B. „Erstelle mir eine Word-Datei mit …“. Die Datei erscheint als Anhang der Antwort im Chat und bleibt nur vorübergehend gespeichert.

Menschen schreiben sich im normalen Chat: im Empfänger-Menü unter *Menschen*, per @Name oder per Klick auf einen Menschen in der Team-Grafik der Übersicht. Mit @Name eines KI-Mitarbeiters arbeitet die KI im selben Gespräch mit.

Auf dem Smartphone startet das Portal mit einer eigenen Startseite für Sprache und Text; die Übersicht liegt dort im Menü. Das Mikrofon braucht HTTPS und deine Erlaubnis im Browser, vorgelesen wird nur, wenn du an der Antwort auf „Vorlesen“ tippst. Eine natürliche KI-Stimme richtet die Administration ein (siehe [Installation](customer-installation.md#optional-ki-stimme-zum-vorlesen)); ohne sie spricht die Stimme des Geräts, die im Stummmodus des iPhones schweigt.

## 4. KI-Mitarbeiter und Teams

- *Teams → ＋ Neues Teammitglied* stellt einen KI-Mitarbeiter ein: Du beschreibst in ein paar Sätzen die Rolle und wählst optional ein oder mehrere Teams, die KI entwirft Namen, Jobtitel, Mission, Rolle, Verhaltensregeln, Agenten-DNA, Symbol, Farbe, Fähigkeiten und Team. Du prüfst und änderst alles (oder lässt den Entwurf mit einem Anpassungswunsch überarbeiten) und stellst erst dann ein. *Ohne KI manuell anlegen* bleibt möglich. Danach pflegst du alles in der Personalakte; der KI-Button (Dokument mit „KI“) oben rechts an Rolle, Verhaltens-DNA, Kommunikationsstil, Beitrag im Team und Verhaltensregeln öffnet den KI-Ausfüllagenten: optional eine Anweisung (z. B. „höchstens drei Sätze“), bei Texten *Ergänzen* (Standard, der bisherige Text bleibt) oder *Ersetzen*, dann *Ausfüllen*. Der Vorschlag steht im Feld, du prüfst und speicherst oder verwirfst ihn. Der Stift am Profilbild öffnet *Profilbild ändern*: eigenes Bild hochladen und zuschneiden oder vier KI-Vorschläge erzeugen (erst auf Klick, kostet Modellguthaben), einen wählen und übernehmen.
- *Teams → ＋ Neues Team* legt ein Team mit Mission und Mitgliedern an. Mitglieder sind KI-Mitarbeiter und Menschen; einen Benutzer hinzuzufügen gibt ihm die Teamfreigabe (dieselbe wie unter *Benutzer*). Im Chat kannst du anschließend das Team als Kontext wählen.
- Unter *Teams* stehen außerdem **Experten**, **Skills** (Arbeitsmethoden) und **Stakeholder** (simulierte Ansprechpartner). Alle drei lassen sich anlegen und direkt testen. Bei Experten und Stakeholdern wählst du dabei auch das **Sprachmodell** aus den freigegebenen Modellen (*System Setup → KI-Modelle*); Experten mit Websuche brauchen ein OpenAI-Modell.
- *Entlassen* in der Personalakte archiviert einen KI-Mitarbeiter und trennt sein Postfach (Zugangsdaten und Auslöser in n8n). Seine Chats und Arbeitsergebnisse bleiben erhalten. Mit *Auch alle Daten endgültig löschen* werden zusätzlich Personalakte, Versionen, Chats aller Benutzer mit ihm, Erinnerungen, seine Aufgaben, Freigaben und Protokolle gelöscht (nicht umkehrbar). Verbrauchsdaten bleiben für Kosten und Limits; Ausführungsdaten in n8n laufen nach dessen Aufbewahrungsfrist ab.
- *Exportieren* in der Personalakte speichert einen KI-Mitarbeiter als Datei (`<name>.xforce-agent.json`), etwa als Sicherung oder für ein anderes System. Die Datei enthält Rolle und Verhaltensregeln im Klartext. Import: *Teams → ＋ Neues Teammitglied → Aus Datei importieren*. Dateien aus älteren Versionen lassen sich einlesen. Installiere benötigte Plugins und Skills am besten vorher; was fehlt, zeigt der Dialog vor dem Import. E-Mail-Adresse, Telefonnummer, Bezugsperson, Erreichbarkeit und Auslöser richtest du danach neu ein.

## 5. Aufgaben

Unter *Aufgaben* verteilst du Arbeit an KI-Mitarbeiter, Teams und Menschen, einmalig oder zeitgesteuert. In der Ansicht *Board* notierst du unter *To-do* eigene Aufgaben mit einem Titel und Enter; ein Klick auf das Profilbild übergibt sie an einen KI-Mitarbeiter oder ein Team, Start nach 5 Sekunden, bis dahin mit *Rückgängig*; solange ein Ring um das Bild kreist, arbeitet die KI; der *Kalender* zeigt Starts und Fälligkeiten und legt mit *+* eine Aufgabe für den Tag an; ein KI-Mitarbeiter mit den Aufgabenwerkzeugen legt sie auf Bitte ebenfalls an. Eine Aufgabe kann auch einen n8n-Workflow ausführen. Das Beispiel **Example - Weather Report** zeigt, wie das funktioniert. Für einen eigenen Workflow braucht es:

- das Tag `XForce Task`,
- den Trigger *When Executed by Another Workflow* mit *Input data mode: Accept all data*,
- ein Ergebnis im Feld `taskResult`.

## 6. Wissen

Unter *Wissen* liegt das **Company Brain**: firmenspezifisches Wissen, das für alle Mitarbeitenden – Menschen und KI-Mitarbeiter – in der täglichen Arbeit wertvoll ist, egal in welchem Team oder Kanal es entstanden ist. Dort erfasst du Inhalte, durchsuchst sie und stellst Fragen. KI-Mitarbeiter nutzen es auch selbst. Jede Nacht um 03:30 übernimmt der Workflow **🧠 Company Brain - Nightly Learn** bis zu fünf belastbare Fakten aus den Gesprächen der letzten 48 Stunden automatisch (auch aus Portal-Chats). Solche Einträge findest du in der Wissenslandkarte über die Suche „Nachts gelernt“ und kannst sie dort archivieren.

## 7. Steuerung

- *Einstellungen → System Prompt*: Grundregeln für alle KI-Mitarbeiter.
- *Aktivität*: laufende und vergangene Ausführungen, Arbeitsprotokoll, Token und Kosten pro Ausführung.
- *Einstellungen → Benutzer*: weitere Personen anlegen (*Benutzer hinzufügen*), suchen, nach Rolle und Status filtern, Rollen, Berechtigungen und Passwörter über das Menü *…* je Zeile ändern und mehrere Konten gemeinsam sperren oder entsperren. Rollen: *Benutzer*, *Systembetreuer* (betreut das System wie ein Administrator, sieht aber *System Setup*, *System Prompt*, *Limits* und *Plugins* nicht und kann Administratoren weder anlegen noch ändern oder löschen) und *Administrator*.
- *Einstellungen → Limits* (nur Administratoren), Reiter *Verbrauch*: Presets je Benutzer für 4 Stunden und 7 Tage, Oberlimit der Installation und Preisschätzung. *Limits vorschlagen* macht aus einer kurzen Beschreibung einen Vorschlag für das Formular. Zuerst einige Tage *Nur messen*, dann auf *Limits aktiv* stellen: Bei 100 % pausieren neue Anfragen, Aufträge und Team-Sprints bis zum Reset. Zuweisen unter *Einstellungen → Benutzer*, Menü *…* → *Verbrauchslimit*; die Modellstufe (Klein, Mittel, Groß) steht unter *System Setup → KI-Modelle*.
- *Einstellungen → Limits*, Reiter *Mengen* und *Agentenausführung* (nur Administratoren): Höchstanzahl für Teams, AI-Mitarbeiter, AI-Stakeholder, AI-Experten, Skills, Benutzer und Plugins. Standard: 5, 10, 5, 5, 10, 10, 10. Skills aus Plugins zählen nicht bei Skills, sondern das Plugin als Ganzes bei Plugins. Ist ein Limit erreicht, lehnt das Portal weitere Anlagen ab; Bestehendes bleibt erhalten. Darunter *Agentenausführung*: höchstens so viele Arbeitsschritte (1–50, Standard 10) darf ein KI-Mitarbeiter pro Auftrag ausführen; bricht ein umfangreicher Auftrag ab, den Wert erhöhen.
- *Einstellungen → Plugins* (nur Administratoren): Zusatzfunktionen aus dem geprüften AI-XForce-Katalog installieren, aktualisieren, reparieren, auf die vorige Version zurücksetzen und entfernen. Vor dem Installieren zeigt ein Dialog, worauf das Plugin zugreift. Werkzeuge eines Plugins erscheinen danach im Katalog der Personalakte und müssen dort freigegeben werden; die Einrichtung (z. B. Schlüssel, Zuordnungen) liegt auf der Seite des Plugins (*Öffnen*).
- *Einstellungen → System Setup → Prozesse*: alle zeitgesteuerten Workflows mit Zeitplan, Zustand und letztem gespeicherten Lauf, mit Suche und Statusfilter. *Deaktivieren* stoppt den Zeitplan (Warnung, wenn der Workflow auch als Unterprozess dient); *Aktivieren* veröffentlicht wieder genau die zuvor laufende Version. *Kosten* berechnet die Kosten aus bis zu drei gespeicherten Läufen und rechnet sie auf einen Monat hoch; speichert n8n erfolgreiche Läufe eines Prozesses nicht, steht dort „nicht erfasst“.

## 8. Nachrichten und Freigaben
- Wartet etwas auf dich, erscheint oben rechts neben dem Zahnrad eine Sprechblase mit roter Zahl. Sie öffnet die Seite „Nachrichten“; jede Nachricht führt an die Stelle, an der du handeln musst.
- Auch eigene Aufgaben erscheinen dort, sobald ihr Ergebnis auf deine Abnahme wartet; die Nachricht öffnet die Aufgabe. Aufgaben für ein Team laufen als Team-Sprint: Die Auftragsleitung schlägt Ziel, Erfolgskriterien und Vorgehensweise vor (agil, fester Plan oder ein KI-Mitarbeiter allein, umschaltbar). Dieser Vorschlag und Rückfragen des Teams erscheinen dort als eigene Nachricht und öffnen den Sprint. Wiederkehrende Aufgaben mit persönlicher Abnahme laufen erst danach weiter.
- Unter Profil › Benachrichtigungen kommt auf Wunsch zusätzlich eine E-Mail: sofort (gebündelt, höchstens alle 5 Minuten) oder als tägliche Zusammenfassung. Voraussetzung ist das Systemkonto unter System Setup › E-Mail. Ebenfalls dort schaltet jeder *Push auf diesem Gerät* ein (Mitteilung vom Betriebssystem; auf iPhone/iPad nur, wenn das Portal als Web-App auf dem Home-Bildschirm liegt).
- Eine Freigabe zeigt, welcher KI-Mitarbeiter welches Werkzeug mit welchen Angaben ausführen möchte. „Freigeben“ führt die Aktion sofort und genau einmal aus, „Ablehnen“ verwirft sie.
- Hast du die Anfrage selbst im Chat gestellt, steht die offene Freigabe zusätzlich als Karte unten im Gespräch und lässt sich dort freigeben oder ablehnen. Die Nachrichtenzentrale bleibt unverändert.
- Freigaben gibt es nur, wenn die Installation das Autonomy Gate und die Approvals API enthält.
- Wann gefragt wird, bestimmt die Autonomiestufe: in der Personalakte unter *Profil → Autonomie* (ohne Auswahl Stufe 2 *Vorbereiten*), für einzelne Aufgaben in der Aufgabe unter *Autonomie*.

## Grenzen

- Webrecherche: Gib einem KI-Mitarbeiter in seiner Personalakte `Web_Search` frei. Anschließend kann er aktuelle öffentliche Quellen mit Links recherchieren, sofern ein OpenAI-Key eingerichtet ist. Keine vertraulichen Angaben an die Websuche übergeben; API-Nutzung wird abgerechnet.
- Erinnerungen: Gib einem KI-Mitarbeiter in seiner Personalakte `Reminder_Manage` frei. Dann legt er auf Bitte („erinnere mich morgen um 9 an …“) eine Erinnerung an, die zum Zeitpunkt in den *Nachrichten* erscheint; *Erledigt* nimmt sie aus der Liste.
- E-Mails: Ist ein SMTP-Zugang eingerichtet (Modus 2 in der Tabelle *Email Settings*, Standard), kann dir jeder KI-Mitarbeiter im Chat Ergebnisse per E-Mail schicken (Dateien aus dem aktuellen Chat können angehängt werden). An dich geht die Mail ohne Freigabe; an andere nur, wenn ihre Adresse als Empfänger in der Whitelist steht, und nach Autonomiestufe. Was für einen KI-Mitarbeiter gilt, zeigt seine Personalakte unter *Profil › Erreichbarkeit*. Ohne SMTP meldet das Werkzeug, dass E-Mail nicht eingerichtet ist. Den Modus (M1 kein Versand bis M4 eigenes Postfach) siehst und wechselst du ganz oben unter *Einstellungen → System Setup → E-Mail*.
- E-Mail-Eingang (Modus 4): Unter *System Setup › E-Mail › Whitelist* trägst du ein, wer schreiben darf (*Portal-Benutzer als intern übernehmen* hilft beim Start). In der Personalakte unter *Profil › Erreichbarkeit* wählst du *Intern* oder *Public*, also wer beauftragen darf. Antworten an interne Absender gehen ohne Freigabe raus, an externe nur mit Freigabe und ab Autonomiestufe 3; unter *Fähigkeiten › Auslöser* richtest du mit *Auslöser hinzufügen* den E-Mail-Eingang ein. Dafür brauchst du die authserv-id deines Mailservers: Sie steht in jeder empfangenen Mail im Kopf `Authentication-Results:` vor dem ersten Semikolon. Eingänge, Pause und Fortsetzen findest du an derselben Stelle. Auslöser aus Plugins (z. B. WhatsApp) richtest du dort ebenso ein: Art wählen, Kennung beim Anbieter von der Plugin-Seite eintragen; schreiben dürfen nur interne Absender, die du mit ihrer Telefonnummer (`+4917012345678`, Art *Intern*) in der Whitelist einträgst.
- Die Monatskosten laut OpenAI-Rechnung erscheinen nur mit einem OpenAI-Admin-Key (Berechtigung Read only genügt und wird empfohlen; per `workforce-instance.sh openai-admin-key` oder im Credential **AI-XForce OpenAI Admin (Kosten, Read only)**, Wert `Bearer <Admin-Key>`). Kosten pro Ausführung siehst du auch ohne ihn.
- Systemmodelle: Unter *System Setup › KI-Modelle › Systemmodelle* wählst du, welches Modell die Kernprozesse außerhalb der Agenten nutzen (Klassen *Schnell*, *Anspruchsvoll*, *Bild*; *Embedding* ist gesperrt). Ein Wechsel gilt ab dem nächsten Lauf für alle Workflows der Klasse; die Bestätigung nennt die Zahl der Workflows und den Preisunterschied. Ohne Portal pflegst du dieselben Werte in n8n in der Tabelle *System Model Classes*.
- Langzeitgedächtnis: Der Workflow **🧠 Agent Memory - Consolidate** wertet stündlich die Gespräche aus (ein Modellaufruf je 10 neue Protokolle). Neue Erinnerungen stehen also erst nach dem nächsten Lauf zur Verfügung. Erinnerungen gelten je KI-Mitarbeiter und Portal-Benutzer. Fast gleiche neue Erinnerungen frischen vorhandene auf; was ein Agent im Gespräch verwendet, bleibt mindestens 90 Tage erhalten. Im Reiter *Erinnerung* der Personalakte siehst du, was der KI-Mitarbeiter über dich weiß, kannst es befragen, ergänzen, ändern, anheften (kein Ablauf) und löschen. Andere Benutzer sehen deine Erinnerungen nicht, auch Administratoren nur als Gesamtzahlen.
- Mitgelieferte Workflows (Name beginnt meist mit 🔌, ⚡ oder ⚙️) werden bei einem Update überschrieben. Eigene Änderungen deshalb in einer Kopie oder in eigenen Workflows vornehmen.
