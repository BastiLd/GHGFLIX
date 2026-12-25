# Alle Animationen in GHGFlix 3.9.0

Jede Bewegung hat eine Nummer. Damit lässt sich genau sagen, was stärker, schwächer oder weg soll („W4 schwächer").
**W** = Website, iPhone-Web-App und Windows. **H** = Handy- und TV-App.

Abschalten: Einstellungen → **Animationen**. Wer am Gerät „Bewegung reduzieren" eingeschaltet hat, bekommt von selbst die ruhige Fassung.

## W · Website, iPhone und Windows

| Nr. | Animation | Was man sieht |
| --- | --- | --- |
| W1 | Knopf gibt nach | Kippt in 3D zur Druckstelle und sinkt ein |
| W2 | Wackelpudding | Schwingt nach dem Loslassen aus, große und kleine Knöpfe gleich stark |
| W3 | Ruhiges Zurück | Kein Wackeln, wenn aus dem Tippen ein Scrollen wird |
| W4 | Wackeln mit Tastatur | Bei Eingabe- und Leertaste |
| W5 | Fokus-Satz | Neu Gewähltes hüpft kurz (Tabulator, Fernbedienung) |
| W6 | 3D-Kante | Knöpfe haben eine Kante, die beim Drücken verschwindet |
| W7 | Glanz | Zieht einmal über den roten Hauptknopf |
| W8 | Zacken-Ring | Tippen ins Leere: ein gezackter Ring wie die ZickZack-Linie |
| W9 | Funken | Beim Merken in „Meine Liste" und bei „Staffel gesehen" |
| W10 | Licht unter Finger und Maus | Wandert über Karten, Folgen und Einstellungen |
| W11 | Glanz auf Postern | Heller Fleck folgt der Maus |
| W12 | Poster kippen | In 3D zur Maus, federn zurück |
| W13 | Bild kommt näher | Poster und Folgenbilder unter der Maus |
| W14 | Abspiel-Zeichen springt auf | Auf Karten unter der Maus |
| W15 | Auftritt | Karten, Überschriften und Knöpfe kommen nacheinander |
| W16 | Nachkommen beim Scrollen | Auch waagerecht in den Reihen |
| W17 | Nachrücken | Beim Filtern und Sortieren gleiten Karten an ihren Platz |
| W18 | Abschied | Weggefiltertes schrumpft und blendet aus |
| W19 | Titelbild | Nähert sich langsam und bleibt beim Scrollen etwas zurück |
| W20 | Fortschrittsbalken | Wachsen von links |
| W21 | Zahlen | Zählen hoch (Statistik, Anzahl der Filme, Menü) |
| W22 | Gleitende Markierung | Wie ein Gummiband: Leiste unten, Menü, Staffeln, Einstellungen, Tonspur/Untertitel |
| W23 | Symbol der Leiste springt | Beim Seitenwechsel |
| W24 | Noch einmal tippen | Auf den aktiven Platz der Leiste: gleitet nach oben |
| W25 | Kopfzeile hebt sich | Schatten wächst beim Scrollen |
| W26 | Ziehen zum Auffrischen | Neu, auch in der iPhone-App vom Startbildschirm |
| W27 | Symbole springen herein | Auch bei jedem Wechsel, z. B. Plus ↔ Haken |
| W28 | Symbole antworten | Pfeile rutschen, Zahnrad dreht, Lupe kippt, Herz wächst |
| W29 | ZickZack-Linie | Zeichnet sich und zuckt beim Antippen |
| W30 | Fenster | Springt auf, Inhalt kommt nacheinander, sinkt beim Schließen weg |
| W31 | Menüs | Wachsen aus der Stelle, an der man getippt hat |
| W32 | Meldungen | Schwingen herein, lassen sich zur Seite wegwischen |
| W33 | Blatt im Player | Fährt von unten herein, am Griff wegziehbar |
| W34 | Schalter | Der Knopf rutscht und macht sich dabei lang |
| W35 | Kästchen | Das Häkchen zeichnet sich |
| W36 | Felder | Leuchten beim Schreiben, schütteln sich bei falscher Eingabe |
| W37 | Fehlertext | Rutscht herein und schüttelt sich |
| W38 | Farbwähler | Rollt auf, Griff wächst unter dem Finger, Haken springt auf |
| W39 | Theme-Wechsel | Neues Aussehen breitet sich als Kreis aus |
| W40 | Leere Liste | Symbol schwebt |
| W41 | Start und Pause | Zeichen in der Bildmitte |
| W42 | Doppeltippen im Player | Heller Bogen mit Pfeilen links oder rechts |
| W43 | Zeitleiste | Wird dicker, Griff wächst beim Ziehen |
| W44 | Bedienleisten | Gleiten herein und hinaus |
| W45 | „Nächste Folge", „Intro überspringen", Wiedergabeliste | Schwingen von der Seite herein |

## H · Handy- und TV-App

| Nr. | Animation | Was man sieht |
| --- | --- | --- |
| H1 | Knopf gibt nach und wackelt aus | Überall, auch mit OK auf der Fernbedienung |
| H2 | Auswahl macht einen Satz | Beim Wandern mit der Fernbedienung |
| H3 | Auftritt der Poster | Nacheinander, nur am Handy |
| H4 | Seitenwechsel | Hauptseiten blenden ein, Details kommen von rechts |
| H5 | Titelbild | Nähert sich langsam, nur am Handy |
| H6 | Funken | Beim Merken, das Herz springt und wird rot |
| H7 | Gleitende Markierung | In der unteren Leiste, das Symbol springt |
| H8 | Zähler hüpft | Wenn sich die Zahl ändert |
| H9 | Fortschrittsbalken | Wachsen von links |
| H10 | Gesehen-Haken | Springt auf dem Folgenbild auf (neu) |
| H11 | Folgen | Gleiten beim Staffelwechsel herein |
| H12 | Menüs | Springen auf, Hintergrund blendet ein |
| H13 | Schalter | Echte Kippschalter statt „An/Aus" |
| H14 | Farbwähler | Griffe wachsen beim Ziehen |
| H15 | Player | Leisten gleiten, Zeichen bei Start und Pause, Griff der Zeitleiste wächst |
| H16 | „Nächste Folge", „Intro überspringen", „Von vorn" | Kommen von rechts |

## Für Änderungen am Code

- Web: `src/lib/motion.ts` (Drücken, Licht, Auftritt), `src/lib/useMotion.ts` (Markierung, Nachrücken, Zählen, Wischen), `src/motion.css`.
- Handy und TV: `mobile/src/bewegung.js`. Nur `opacity` und `transform` bewegen, sonst läuft es nicht über den nativen Antrieb.
- Kein `transform` darf stehen bleiben: Darunter verlieren feste Fenster ihren Platz.
- Tests: `tests/browser/motion.spec.ts`.
