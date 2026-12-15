# Pame

Echtzeit-Partyspiel mit React, Vite, Tailwind, Express und Socket.IO. Auf der Startseite treten Mitspieler direkt mit Raumcode und Namen bei. „Raum erstellen“ führt zur Spielleitung auf `/admin`; Einladungen über `/player?room=CODE` füllen den Raumcode vor.

Das gesamte Projekt liegt direkt in `party-game`: Backend, Frontend, Bilder, Fragen und Tests. Alle folgenden Befehle werden aus diesem Projektordner ausgeführt. Persönliche Fragensätze und Personenbilder sind entfernt. Lokale Zugangsdaten, Hosting-Zuordnungen und installierte Pakete bleiben auf deinem Rechner und werden durch `.gitignore` von Git ausgeschlossen.

## Spielmodi

- Schätzfragen
- Pixelraten mit fließender Entpixelung aus einem Originalbild
- Who Is? mit Emojis sowie Guess the Beer, jeweils mit Hinweisen und Buzzer
- What Is? mit erfundenen Antworten und Abstimmung
- Stadt–Land–Fluss mit eigenen Kategorien
- Imposter mit individuellen Rollen und Abstimmungen
- DrinkGame mit Aufgaben, Abstimmungen und Schätzfragen
- Testchat für lokale Funktionsprüfungen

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


