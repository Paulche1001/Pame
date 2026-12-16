# Pame

Echtzeit-Partyspiel mit React, Vite, Tailwind, Express und Socket.IO. Auf der Startseite treten Mitspieler direkt mit Raumcode und Namen bei. „Raum erstellen“ führt zur Spielleitung auf `/admin`; Einladungen über `/player?room=CODE` füllen den Raumcode vor.

Das gesamte Projekt liegt direkt in `party-game`: Backend, Frontend, Bilder, Fragen und Tests. Alle folgenden Befehle werden aus diesem Projektordner ausgeführt. Persönliche Fragensätze und Personenbilder sind entfernt. Lokale Zugangsdaten, Hosting-Zuordnungen und installierte Pakete bleiben auf deinem Rechner und werden durch `.gitignore` von Git ausgeschlossen.

## Spielmodi

- Schätzfragen
- Pixelraten mit fließender Entpixelung aus einem Originalbild
- Who Is? mit Emojis sowie Guess the Beer, jeweils mit Hinweisen und Buzzer
- What Is? mit erfundenen Antworten und Abstimmung
- Montagsmaler mit Live-Zeichnung, Chat und automatischen Buchstabenhinweisen
- Stadt–Land–Fluss mit eigenen Kategorien
- Imposter mit individuellen Rollen und Abstimmungen
- DrinkGame mit Aufgaben, Abstimmungen und Schätzfragen
- Testchat für lokale Funktionsprüfungen

## Montagsmaler

Die Spielleitung spielt mit ihrem beim Erstellen des Raums angegebenen Namen mit. Auf der Vorbereitungsseite stellt sie ausschließlich Runden (1–5, Standard 2) und Zeichenzeit (20–300 Sekunden in Zehnerschritten, Standard 90 Sekunden) ein. Alle sehen die Einstellungen, die Anzahl der Zeichnungen und die maximale reine Zeichenzeit. Mindestens zwei aktive Personen einschließlich Spielleitung werden benötigt.

Beim Start mischt der Server die Zeichenreihenfolge einmal. Pro Runde zeichnet jede Person genau einmal in dieser Reihenfolge. Der Zeichner bekommt drei private Begriffe, immer in der Reihenfolge Leicht / Mittel / Schwer. Die großen Auswahlbuttons zeigen den Begriff, ein dezentes farbiges Schwierigkeitsbadge und die maximalen Zeichnerpunkte (3 / 4 / 5). Nach 15 Sekunden ohne Auswahl wählt der Server zufällig eines der drei Angebote. Die 320 unveränderten Begriffe stehen mit `id`, `word` und `difficulty` in `backend/src/questions/montagsmalerWords.json`: 110 leichte, 104 mittlere und 106 schwere. Die Einteilung berücksichtigt charakteristische Formen, notwendige Details und Kontext, nicht allein die Wortlänge. Innerhalb jedes Schwierigkeitsgrades werden bereits gezeichnete Begriffe erst nach Ausschöpfen seines unbenutzten Vorrats erneut angeboten. Nicht gewählte Angebote gelten weiterhin als unbenutzt.

Die quadratische weiße Zeichenfläche unterstützt Maus und Touch, zehn Farben, drei Pinselstärken, weißes Radieren, Rückgängig und bestätigtes Löschen. Striche bestehen aus normalisierten Punkten und Pinselstärken. Punkte werden in kleinen Paketen über die bestehende Socket.IO-Verbindung übertragen; Canvas-Bilder werden nicht hochgeladen. Die Darstellung verwendet Refs und zeichnet neue Segmente direkt, ohne für jeden Zeichenpunkt React-Spielstände zu ersetzen. Der Server speichert nur die aktuelle Zeichnung im Raum. Größenänderungen, Bildschirmrotation und Reconnects rekonstruieren sie aus den Strichen.

Rateversuche werden auf dem Server geprüft: Großschreibung, überflüssige Leerzeichen, Umlaute/ae/oe/ue und ß/ss werden normalisiert. Bis vier Zeichen gilt exakte Übereinstimmung, bei fünf bis acht Zeichen ist ein Tippfehler erlaubt, danach zwei. Es gibt keine zusätzlichen Antwort-Aliasse. Richtige Antworten erscheinen ausschließlich als Erfolgsmeldung mit dem Namen; eingebettete Lösungen in längeren Nachrichten werden nicht veröffentlicht. Der Chat ist auf 80 Nachrichten mit je höchstens 120 Zeichen begrenzt. Kurze Rate-Bursts sind erlaubt, dauerhaftes Spam-Raten wird gebremst.

Während des Zeichnens erscheinen unter der Zeichenfläche maximal drei einzeilige Rateversuche, bei geöffneter Smartphone-Tastatur einer und beim Zeichner zwei unter den Werkzeugen. Lange Texte werden gekürzt; der reservierte Platz verhindert Sprünge bei neuen Nachrichten. Die Visual Viewport API passt die quadratische Zeichnung und Eingabe an den sichtbaren Platz oberhalb der Tastatur an. Senden per Touch, Klick oder Enter nutzt dieselbe Funktion und leert den Tipp, ohne den Fokus zu verschieben. Ein bereits abgeschickter Tipp wird bei wiederholten Submit-Ereignissen nicht erneut gesendet. Nach einer serverseitig bestätigten richtigen Antwort ersetzt eine grüne Meldung mit den tatsächlich gewonnenen Punkten die Eingabe. Dabei und beim Ende der Zeichenphase wird der Eingabefokus aufgehoben, damit sich die Tastatur schließt.

Bei fokussierter Eingabe verarbeitet der Senden-Button einen gültigen Pointer-Tap bereits beim Loslassen, auch wenn der Browser nach dem verhinderten Fokuswechsel keinen Klick auslöst. Abgebrochene Gesten oder das Loslassen außerhalb des Buttons senden nichts. Ein nachträglicher Klick desselben Taps kann keinen neuen Entwurf abschicken. Der Button kann auch den aktuellen Text einer noch laufenden mobilen Eingabekomposition senden; Enter während einer Komposition bestätigt dagegen weiterhin die Texteingabe. Der Browserdurchlauf deckt diese Fälle gesondert ab.

Die Buchstabenhilfe richtet sich nach der Anzahl tatsächlicher Buchstaben und der aktiven Zeichenzeit. Umlaute und ß zählen einzeln; Leerzeichen und Bindestriche bleiben von Beginn an sichtbar. Die Positionen wählt der Server einmal zufällig aus. Wiederholte Buchstaben werden nur an jeweils einer Position aufgedeckt. Alle Ratenden sehen dieselben Hinweise, auch nach einem Reconnect; Pausen zählen nicht mit.

| Buchstaben | Hinweise | Zeitpunkte in Prozent der Zeichenzeit |
| --- | --- | --- |
| 1–3 | 0 | keine |
| 4–5 | 1 | 75 % |
| 6–8 | 2 | 50 %, 80 % |
| 9–12 | 3 | 40 %, 65 %, 85 % |
| ab 13 | 4 | 35 %, 55 %, 75 %, 90 % |

Ein gemeinsamer Endzeitpunkt bestimmt den Countdown. Die Zeichenphase endet bei Zeitablauf oder wenn alle aktiven Ratenden richtig liegen. Der erste richtige Tipp erhält unabhängig von der Schwierigkeit 3 Punkte, der zweite 2, weitere jeweils 1. Die Zeichnerpunkte berechnet ausschließlich der Server, ohne den Zeichner im Anteil der Ratenden mitzuzählen:

| Schwierigkeit | Niemand richtig | Mindestens einer, unter 50 % | Mindestens 50 %, nicht alle | Alle richtig |
| --- | --- | --- | --- | --- |
| Leicht | 0 | 1 | 2 | 3 |
| Mittel | 0 | 2 | 3 | 4 |
| Schwer | 0 | 3 | 4 | 5 |

Während des Zeichnens erhält ausschließlich der Zeichner die gewählte Schwierigkeit und sieht sie neben seinem Begriff. Auch eine ratende Spielleitung oder bereits erfolgreiche Ratende erhalten sie nicht. Erst die Auflösung zeigt allen das Schwierigkeitsbadge, die Anzahl richtiger Tipps und die gewonnenen Zeichnerpunkte. Die dabei angezeigte Anzahl Ratender bleibt auf dem für die Wertung verwendeten Stand, wenn später jemand die Verbindung trennt.

Die Auflösung bleibt stehen, bis der nächste Zeichner „Weiter“ drückt. Nach der letzten Zeichnung öffnet die Spielleitung die bestehende Rangliste; „Weitere Partie“ kehrt zu den Einstellungen zurück. Wie bei den übrigen Pame-Spielen bleibt der gemeinsame Punktestand beim Wechsel und bei einer weiteren Partie erhalten. Die Spielleitung ist mit einem reservierten, serverseitig bestimmten Teilnehmer vertreten. Sie erhält ausschließlich die Geheimnisse ihrer eigenen Zeichenzüge; ihre Adminrechte verraten keine Begriffe anderer Zeichner.

Kurze Ausfälle des Zeichners pausieren die Phase innerhalb der bestehenden Reconnect-Frist von fünf Sekunden. Danach wird sein Zug aufgelöst beziehungsweise übersprungen; bereits gewonnene Ratepunkte bleiben erhalten. Ein dauerhaft fehlender nächster Zeichner wird in der Reihenfolge übersprungen. Bei weniger als zwei aktiven Personen pausiert die Auswahl oder Zeichenphase; zwischen Zeichnungen wartet das Spiel auf weitere Personen. Später neu beitretende Personen schauen bis zur nächsten Partie zu. Die ursprüngliche Reihenfolge wird dadurch nicht verändert. Raumwechsel, Verlassen und leere Räume verwenden weiterhin die bestehenden Pame-Mechanismen.

Die Phasen heißen intern `intro`, `selection`, `drawing`, `results` und `end`. Aktionen laufen über `admin_action` und `player_action`; die Spielleitung kann zusätzlich konfigurieren, starten, die Siegerehrung öffnen und neu starten. Jede Partie und Zeichnung besitzt eine eigene Kennung, damit verspätete Nachrichten verworfen werden. `drawing_update` überträgt ausschließlich bestätigte Strichsegmente, Rückgängig- und Löschoperationen an denselben Raum. Vollständige Spielstände mit Zeichnung werden beim Wiederverbinden rollenbezogen synchronisiert. Die Geheimwörter werden nicht in Broadcast-Zeichenereignisse geschrieben. Timer und Listener werden beim Wechsel und Verlassen entfernt.

`tests/montagsmaler.test.cjs` prüft Ablauf, Zeiten, Hinweise, Antwortschutz, Punkte, Zeichenaktionen und Verbindungszustände. Die Socket-Tests prüfen zusätzlich zwei Räume, Identitätsbindung, Spielleiter-Beteiligung und Wiederbeitritt. Der Browserdurchlauf prüft Maus- und Touch-Zeichnen, Punkte auf verschiedenen Canvas-Größen, Radieren, Rückgängig/Löschen, Rotation, Reconnects, alle Zeichner, Siegerehrung und Neustart. Zusätzliche Prüfungen decken einmaliges Touch-Senden, Enter, wiederholte Submit-Ereignisse, stabile Eingaben bei neuen langen Nachrichten, Nachrichtenlimits und Tastaturende bei richtiger Antwort oder Zeitablauf ab. Viewports von 320 bis 430 Pixel Breite, eine reduzierte Höhe und ein verschobener Visual Viewport simulieren mobile Tastaturlayouts. Die Frontend-Tests prüfen die persönliche Anzeige für 3, 2 und 1 Punkt anhand echter Serverzustände. Echte iOS-/Android-Tastaturen, Stiftbedienung und instabile Mobilfunkverbindungen sollten ergänzend auf Geräten getestet werden.

Die Schwierigkeitstests decken zusätzlich je ein Angebot pro Stufe, getrenntes Auffüllen erschöpfter Wortvorräte, alle drei zufälligen Zeitablauf-Auswahlen, alle Punktefälle bei geraden und ungeraden Gruppengrößen sowie die Geheimhaltung ab. Die Hinweistests prüfen sämtliche Wortlängen-Grenzen millisekundengenau bei 20, 90 und 300 Sekunden, kurze Wörter, Umlaute, ß, Trennzeichen, wiederholte Buchstaben und Pausen. Echte Socket-Reconnects stellen dieselben Hinweise und die rollenabhängige Schwierigkeit wieder her. Im Browser werden alle drei Stufen gewählt und die Badges sowie 3 / 4 / 5 Zeichnerpunkte überprüft.

Die Implementierung verteilt sich auf folgende Dateien:

| Dateien | Aufgabe |
| --- | --- |
| Neu: `backend/src/modes/montagsmalerMode.js`, `backend/src/montagsmalerUtils.js` | Phasen, Timer, Aktionen, Geheimhaltung, Antwortprüfung und Punkte |
| Neu: `backend/src/questions/montagsmalerWords.json` | 320 deutsche Begriffe mit fortlaufenden IDs und drei Schwierigkeitsgraden |
| Neu: `frontend/src/components/DrawingCanvas.jsx`, `frontend/src/components/MontagsmalerRound.jsx`, `frontend/src/components/MontagsmalerPlay.jsx` | Canvas, Vorbereitung, kompakte Spielansicht, Werkzeuge und Rateversuche |
| Neu: `frontend/src/lib/useMontagsViewport.js` | Mobile Tastaturerkennung und Größenanpassung der Zeichenfläche |
| Neu: `frontend/src/components/MontagsDifficulty.jsx` | Gemeinsames Schwierigkeitsbadge für Auswahl, Zeichner und Auflösung |
| Neu: `frontend/src/lib/montagsmaler.js`, `frontend/src/pages/MontagsmalerAdmin.jsx`, `frontend/src/pages/MontagsmalerPlayer.jsx` | Werkzeugwerte, Zeitformat und Einbindung beider Rollen |
| Neu: `tests/montagsmaler.test.cjs` | Eigenständige Tests für den Modus |
| Angepasst: `backend/src/gameEngine.js`, `backend/src/gameRoom.js`, `backend/src/server.js` | Registrierung, Spielleiter-Teilnahme, Raum-Streaming und Anwesenheit |
| Angepasst: `frontend/src/pages/Admin.jsx`, `frontend/src/pages/Player.jsx`, `frontend/src/pages/EndAdmin.jsx` | Modusauswahl, Ansichten und weitere Partie |
| Angepasst: `frontend/src/lib/games.js`, `frontend/src/components/GameSymbol.jsx`, `frontend/src/components/RoundFrame.jsx`, `frontend/src/index.css` | Spielkarte, Pinsel-Icon, Status und Styles |
| Angepasst: `tests/engine.test.cjs`, `tests/frontend.test.cjs`, `tests/server.test.cjs`, `tests/browser-smoke.cjs`, `README.md` | Integrationstests, Browserprüfung und Dokumentation |

## Vorbereitung für Schätzfragen

Nach der Auswahl von Fragenset und Fragenanzahl führt „Zur Vorbereitung“ zu einem gemeinsamen Erklärbildschirm mit einem statischen Beispiel und der Punktevergabe. Die angezeigte Anzahl entspricht den tatsächlich ausgewählten Fragen des Fragensatzes. Mitspielende sehen die Erklärung und warten auf die Spielleitung. Erst deren „Start“ gibt die erste Frage frei; es gibt kein automatisches Zeitlimit. „Zur Spielauswahl“ führt während der Vorbereitung zurück in die Lobby. Neuladen und spätes Beitreten übernehmen die Vorbereitung. Die bisherige Wertung nach Abstand zur richtigen Antwort und die Behandlung von Gleichständen bleiben erhalten.

## Vorbereitung für What Is?

„Zur Vorbereitung“ zeigt bei What Is? ein separates Beispiel, die Schritte zum Bluffen und Abstimmen sowie die Punktevergabe: 2 Punkte für die gewählte richtige Antwort und 1 Punkt für jede fremde Stimme auf den eigenen Bluff. Die Anzahl entspricht den bis zu fünf zufällig ausgewählten Fragen der Partie. Mitspielende warten auf „Start“ durch die Spielleitung; vorher sind Antworten, Abstimmen und Aufdecken gesperrt. „Zur Spielauswahl“ führt zurück in die Lobby. Neuladen und spätes Beitreten übernehmen die Vorbereitung. Der anschließende Spielablauf und die Wertung bleiben erhalten.

## Bilder für Pixelraten

Beim Auswählen von Pixelraten legt die Spielleitung die Anzahl der Bilder fest (mindestens eins, höchstens die Anzahl im Fragensatz). „Zur Vorbereitung“ zeigt allen ein separates Apfel-Beispiel, die Regeln und die Punktevergabe. Erst „Start“ durch die Spielleitung beginnt das erste Rätsel und die 30-Sekunden-Uhr. Während der Vorbereitung sind Buzzer und Auflösen gesperrt; auch Neuladen oder späteres Beitreten startet nichts. Die gewählten Motive kommen zufällig und ohne Wiederholungen innerhalb dieser Partie dran. Der Kopfbereich zeigt „Bild X von Y“; nach dem letzten Bild folgt der Punktestand.

Pro Motiv wird nur ein normales Originalbild benötigt. Lege es unter `frontend/public/pixel/` ab und ergänze in `backend/src/questions/pixelPictures.json` einen Eintrag:

```json
{ "id": 8, "title": "Neues Motiv", "image": "/pixel/neues-motiv.jpg" }
```

Das Bild wird mit Canvas innerhalb von 30 Sekunden fließend von sehr pixelig zu scharf. Beim Buzzern pausiert die gemeinsame Uhr für alle. Nach „Falsch“ läuft sie mit der verbleibenden Zeit weiter; nach „Richtig“ wird das Bild sofort aufgelöst und es gibt je nach aktiver Zeit beim Buzzern 3 Punkte in den ersten 10 Sekunden, 2 Punkte ab Sekunde 10 und 1 Punkt ab Sekunde 20. Bewertungs-Pausen zählen nicht mit; eine falsche Antwort sperrt nur für dieses Bild und zieht keine Punkte ab. Nach Ablauf der Zeit bleibt das scharfe Bild stehen, bis die Spielleitung „Nächstes Bild“ wählt. „Auflösen“ erlaubt ein vorzeitiges Aufdecken. Neue Spieler und Neuladen übernehmen den aktuellen Stand. Änderungen am Fragensatz werden nach einem Backend-Neustart übernommen.

Das Projekt enthält zusätzlich 100 ausgewählte Fotos aus Wikimedia Commons: je 20 Sehenswürdigkeiten, Tiere, Lebensmittel, Fahrzeuge und Alltagsgegenstände. Die sieben bisherigen Motive bleiben erhalten. Die neuen Dateien liegen unter `frontend/public/pixel/commons/`. `sources.json` dokumentiert Originalquellen, Urheber, Lizenzen, Änderungen und SHA-256-Prüfsummen. `sources.html` ist als Bildnachweisseite auf der Website erreichbar; ein dezenter Bildnachweis-Link beim Spielen verweist direkt auf die Angaben zum aktuellen Bild. Für diese Fotos gelten die jeweiligen Bildlizenzen unabhängig vom Programm-Code.

Die Motivliste und die visuell ausgewählten Dateien stehen in `scripts/pixel-motifs.json`. Der Import lässt sich mit Internetzugang erneut ausführen:

```sh
npm run images:import
```

Der Import lädt Wikimedia-Vorschaubilder, prüft die Lizenzangaben und aktualisiert den Fragensatz erst nach 100 vollständigen Downloads. Vorhandene eigene Motive bleiben erhalten, importierte Einträge werden ersetzt und IDs fortlaufend vergeben. Wiederholungen verwenden einen lokalen Cache in `.test-artifacts/pixel-import/`. Diese Cache-Dateien gehören nicht ins Repository.

## Lokal starten

Voraussetzung: Node.js ab 22.12 und npm.

```sh
npm ci --prefix backend
npm ci --prefix frontend
```

Backend und Frontend in zwei Terminals starten:

```sh
npm start
```

```sh
npm run dev
```

Danach `http://localhost:5173` öffnen. Spieler geben direkt auf der Startseite Raumcode und Namen ein und klicken auf **Beitreten**. Zum Erstellen auf **Raum erstellen** klicken und den eigenen Namen als Spielleiter eingeben. Die Spielleitung erhält einen sechsstelligen Raumcode und einen Beitrittslink. Einladungen füllen den Raumcode im Beitrittsformular vor.

`/admin` und `/player` sind weiterhin direkt erreichbar. Das Pame-Logo lässt die Spielleitung in ihrer aktuellen Adminansicht. Oben rechts öffnen **Einstellungen** die Raumaktionen. Spieler finden dort Raumcode und **Raum verlassen**. Bei der Spielleitung bleiben Raumcode und **Einladen** in der Lobby sichtbar und stehen während einer Runde in den Einstellungen.

Im selben WLAN `localhost` durch die LAN-IP des Rechners ersetzen. Die Ports 5173 und 3001 müssen im privaten Netzwerk erreichbar sein.

## Mehrere Gruppen gleichzeitig

Jede Spielleitung erstellt einen eigenen Raum. Spieler, Spielmodus, Punkte, Abstimmungen, Ausschlüsse, Rangliste und Timer sind pro Raum getrennt. Namen müssen nur innerhalb desselben Raums eindeutig sein. Der Name der Spielleitung wird beim Erstellen im Raum gespeichert und ist für sie reserviert. Imposter und DrinkGame übernehmen ihn automatisch, auch nach einem Neuladen oder Wiederöffnen des Adminraums. Derselbe Browser kann in verschiedenen Räumen teilnehmen; die Verbindung zu einer Spieleridentität innerhalb desselben Raums kann immer nur ein Tab gleichzeitig verwenden.

Der Raumcode und der Beitrittslink sind für Spieler bestimmt. Zum Verwalten benötigt die Spielleitung zusätzlich den automatisch erzeugten **Spielleiter-Schlüssel**. Er steht in den Einstellungen unter „Spielleiter-Schlüssel sichern“ und wird in der Browsersitzung gespeichert. Die Adminseite kann nach einem Neuladen automatisch zurückkehren. Auf einem anderen Gerät über „Bestehenden Raum verwalten“ Raumcode und Spielleiter-Schlüssel eingeben. Ein fremder Raumcode allein erlaubt keine Admin-Aktionen.

„Raum verlassen“ führt zur Raumwahl zurück; andere Gruppen bleiben unberührt. Das Verlassen eines Spielmodus führt weiterhin in die Lobby desselben Raums.

Die Räume laufen gemeinsam in einer Node.js-Serverinstanz und liegen im Arbeitsspeicher. Ein Serverneustart setzt alle Räume und Punkte zurück. Reconnects innerhalb von fünf Sekunden erhalten den Spieler. Räume ohne verbundene Spieler oder Spielleitung werden nach 30 Minuten mit ihren Timern entfernt. Gleichzeitig können bis zu 100 Räume bestehen.

## Server und Spielleiter-Schlüssel

Jeder kann auf `/admin` mit seinem Namen einen neuen Raum erstellen, auch auf einem öffentlichen Server mit `NODE_ENV=production`. Dafür ist kein Login und kein Server-Schlüssel nötig. Ein früher gesetzter `ADMIN_TOKEN` wird nicht mehr verwendet und kann aus Coolify beziehungsweise der lokalen Konfiguration entfernt werden.

Jeder Raum erhält automatisch einen eigenen Spielleiter-Schlüssel. Er wird in der Browsersitzung gespeichert und schützt das Verwalten dieses Raums. Zum Wiederöffnen auf einem anderen Gerät werden Raumcode und dieser Schlüssel benötigt. Spieler treten nur mit Raumcode und Namen bei. Das Limit von 100 Räumen und das automatische Entfernen leerer Räume bleiben bestehen.

Für lokale Einstellungen kann `backend/.env.example` als `backend/.env` kopiert werden. Diese lokale Datei wird beim normalen Start eingelesen und ist durch `.gitignore` ausgeschlossen. Bei Coolify die Backend-Werte direkt als Umgebungsvariablen hinterlegen:

```dotenv
PORT=3001
NODE_ENV=production
```

`GET /health` liefert den Serverstatus. Öffentliches Hosting sollte HTTPS verwenden. Für getrenntes Frontend-/Backend-Hosting `VITE_SERVER_URL` beim Frontend-Build auf die eigene HTTPS-Backend-Adresse setzen; `frontend/.env.production.example` zeigt das Format. Lokal ist die Variable optional; ohne sie wird der aktuelle Host auf Port 3001 verwendet. Ohne explizite URL verwendet der Produktions-Build dieselbe Domain wie das Frontend; dann muss der Proxy `/socket.io/` an das Backend weiterleiten.

## Build und Tests

```sh
npm run check
```

Das prüft Spielabläufe, Rollen, Reconnects, Rundenenden, die Trennung gleichzeitiger Räume, JSON und Bildpfade, rendert die Spielansichten, führt ESLint aus und baut das Frontend. Das Ergebnis liegt in `frontend/dist`.

Zusätzlicher Durchlauf in Chrome oder Edge mit zwei gleichzeitig spielenden Gruppen, getrennten Browserprofilen, Raumwechsel und Wiederbeitritt:

```sh
npm run test:browser
```

Der Browserdurchlauf prüft außerdem den Einladungslink, Formularfehler, Layouts von 320 bis 1440 Pixeln, Tablet-Hoch- und Querformat, lange Fragen und Namen sowie die Lobby mit 20 Spielern. Er kontrolliert horizontales Scrollen, wichtige Touch-Ziele und sichtbaren Tastaturfokus. Eine kleinere Fensterhöhe simuliert den verfügbaren Platz bei geöffneter Bildschirmtastatur; eine echte Mobilgerät-Tastatur wird damit nicht getestet.

Optional den Browserpfad über `BROWSER_BIN` festlegen. Der Browserdurchlauf erstellt Räume ohne Server-Schlüssel und prüft das Wiederöffnen über den jeweiligen Spielleiter-Schlüssel. Browserprofile und Screenshots landen ausschließlich in `.test-artifacts` und gehören nicht ins öffentliche Repository.

Firebase-Hosting ist optional. `frontend/firebase.json` enthält die SPA-Weiterleitung. Wer Firebase nutzt, kopiert `frontend/.firebaserc.example` nach `frontend/.firebaserc` und trägt die eigene Projekt-ID ein. Eine bestehende Hosting-Zuordnung wird nicht mitgeliefert.


