# Bilddateien

## Guess the Color

Die lokalen Vorlagen liegen in `frontend/public/guesscolor/`. Die Datei
`backend/src/questions/guessColor.json` enthält pro Motiv die ID, den Namen,
die Kategorie, die sRGB-Originalfarbe und die Quelle. Sie bestimmt, welche
Motive in die Auslosung kommen. Aktuell sind 25 SVGs und 12 PNG-Paare aktiv.
Die SVGs verwenden für sämtliche gesuchten Flächen `currentColor`.
Pame lädt im Spiel nur die lokale neutrale Version.

- Die 35 Marken und 10 Apps stammen aus [Simple Icons 13.21.0](https://github.com/simple-icons/simple-icons/tree/13.21.0).
  Pame nutzt die einfarbigen Pfade und den jeweiligen Referenzfarbwert aus dem Paket.
  Für die Sammlung gilt [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
  Die einzelnen Zeichen unterliegen gegebenenfalls eigenen Urheberrechten,
  Markenrechten und Gestaltungsrichtlinien. Die Paketlizenz erteilt keine
  pauschale Freigabe zur Umfärbung und Veröffentlichung der Logos.
  [Hinweise von Simple Icons](https://github.com/simple-icons/simple-icons/blob/13.21.0/DISCLAIMER.md)
- Die 15 Lebensmittel, 5 Flaggen und 5 Alltagsmotive sind bearbeitete
  [Twemoji-Grafiken](https://github.com/jdecked/twemoji) von Twitter und
  Mitwirkenden, bezogen über [Iconify, @iconify-json/twemoji 1.2.5](https://www.npmjs.com/package/@iconify-json/twemoji/v/1.2.5).
  Die Grafiken stehen unter [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  Pame ersetzt den ausgewählten Füllwert durch eine variable Farbe und ergänzt
  eine SVG-ID.
- Die elf Figuren und das Ureich-Motiv stammen aus dem bereitgestellten
  Archiv `Guess-the-Color.zip`. Die PNG-Paare aus `spiel/ebenen` wurden
  unverändert übernommen. Zu diesen Vorlagen lagen keine separaten
  Lizenzangaben bei. Bei Licht und Schatten ist die Zielfarbe der im Archiv
  angegebene Grundton. Die Originaldateinamen und Zielfarben bleiben im Backend.

### Weitere Motive hinzufügen

1. Ein geeignetes SVG mit `viewBox` und `id="art"` am Wurzelelement als
   `frontend/public/guesscolor/<id>.svg` speichern. Für die ID Kleinbuchstaben,
   Ziffern und Bindestriche verwenden.
2. Alle Vorkommen der Zielfarbe durch `fill="currentColor"` ersetzen. Die Farbe
   auch aus Metadaten, Styles und Kommentaren entfernen. Nur lokale Pfade und
   Formen verwenden. Die Vorlage darf keine externen Ressourcen nachladen.
3. In der JSON-Datei einen Eintrag mit `id`, `name`, `category`, `original`
   (sechsstellige sRGB-Hexfarbe mit #) und `source` ergänzen. Neue Lizenzen
   hier und in der Vorbereitung nachtragen. Die Kategorie dient der Organisation.
4. Mit `node --test tests/guesscolor.test.cjs` prüfen und beide Anwendungen
   neu bereitstellen. Die maximale Rundenzahl folgt der Länge der Liste.

Für gerasterte Vorlagen alternativ zwei gleich große, quadratische RGBA-Dateien
ablegen. `<id>.png` enthält die festen Bildteile und Schattierungen,
`<id>-mask.png` markiert die Ratefläche über den Alphakanal. Im JSON zusätzlich
`"format":"layers"` und die neutrale Bezeichnung der Fläche eintragen,
etwa `"area":"Hut"`. Die farbige Auflösung wird aus diesen Ebenen erzeugt.

## Pixelraten

Die Pixelbilder liegen unter `frontend/public/pixel` und werden von `backend/src/questions/pixelPictures.json` referenziert. Die sieben Motive sind Eiffelturm, Igel, Dom, TVL, Ureich, Burger King und Helicopter. Die Bilder zu den entfernten Personenrunden sind nicht enthalten.

Im Ausgangsprojekt sind keine Quellen oder Lizenznachweise für diese Bilddateien hinterlegt. Die Dateien wurden für den bestehenden Spielablauf übernommen; damit wird keine zusätzliche Lizenz für Fotos, Produktbilder, Logos oder Marken erteilt. Vor einer eigenen Veröffentlichung die vorhandenen Nutzungsrechte und gegebenenfalls erforderlichen Quellenangaben prüfen und ergänzen.

Neue Motive benötigen dieselben Angaben im JSON: eine eindeutige fortlaufende ID, einen Titel und vier Bildpfade für die Pixelstufen. Die tatsächlichen Dateien müssen unter `frontend/public` vorhanden sein.
