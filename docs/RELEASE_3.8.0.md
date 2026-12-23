# GHGFlix 3.8.0 – Qualität nach Verbindung, ganze Folgen, gleicher Stand auf allen Geräten

Alle Pakete tragen Version **3.8.0**, Android **Versionscode 25**, iOS-Buildnummer 25. Die nativen Laufzeiten heißen jetzt `mobile-5` und `tv-5`.

## Gemeldet und behoben

| Gemeldet | Was jetzt anders ist |
| --- | --- |
| Videoqualität lässt sich nicht ändern und passt sich nicht an | Knopf **Qualität** direkt im Player: Handy, TV, Browser und Windows (dort mit verbundenem Server). Neu sind 360p und 240p für schlechtes Internet, mit Angabe der Datenmenge pro Stunde. **Automatisch** misst die Leitung vor dem Start, schaltet beim Stocken herunter und bei Reserven wieder hoch. WLAN und mobile Daten haben getrennte Einstellungen. |
| Hoher Ton beim Halten für doppelte Geschwindigkeit | Die Tonhöhe bleibt normal. Abschaltbar unter **Optionen → Geschwindigkeit → Tonhöhe beibehalten**. |
| „Manche Folgen sind komisch abgecuttet" | Sieben Ursachen, siehe unten. |
| Serie öffnet immer bei Staffel 1 | Sie öffnet dort, wo man zuletzt geschaut oder zuletzt selbst umgeschaltet hat. **Weiter mit …** zeigt die Folge danach und keine Specials mehr. |
| Farbauswahl ist nur ein HEX-Feld; Geräteschriften für Untertitel | Farbfläche, Farbton-Regler und Schnellwahl; das Codefeld bleibt. Dazu alle auf dem Gerät installierten Schriften. |
| Nach Neustart oder längerer Pause abgemeldet | Anmeldungen verlängern sich bei jeder Nutzung (180 Tage). Ein Netzfehler beim Start führt nicht mehr zur Anmeldeseite. |
| Mehr Gestaltungsmöglichkeiten | 24 Farben und eigene Akzentfarbe, tiefschwarzer Hintergrund, Kachelgröße, Ecken, Schriftgröße, Startseite nach Wunsch. **Logo und Marke bleiben immer GHGFlix-Rot.** |

### Warum Folgen abgeschnitten waren

1. Die nächste Folge startete bei 95 % der Laufzeit. Bei 45 Minuten fehlten über zwei Minuten. Jetzt läuft jede Folge ganz zu Ende; eine Karte kündigt die nächste an und lässt sich abbrechen. Wer den Abspann nicht mag, stellt **Abspann überspringen** ein.
2. „Intro überspringen" schnitt ohne bekanntes Intro pauschal die ersten 85 Sekunden weg. Automatisch übersprungen wird nur noch ein wirklich erkanntes Intro.
3. Laufzeit und Codec wurden beim ersten Einlesen gemerkt und nie erneuert. Bei ersetzten oder noch kopierenden Dateien endete die Zeitleiste zu früh.
4. Chrome begann umgewandelte Titel mitten im Bild oder blieb hängen.
5. Riss der Strom ab, galt das als Ende der Folge.
6. Aufgeteilte Folgen („Part 1", „Part 2") galten als zwei Fassungen derselben Folge; der zweite Teil war unerreichbar. Am Server sind es jetzt zwei Einträge, in der lokalen Windows-Bibliothek laufen beide Teile als eine durchgehende Folge. Das gilt auch für Filme auf „cd1" und „cd2".
7. Nach einer Pause sprang die Wiedergabe umgewandelter Titel weiter.

## Handy und TV

- Vollbild ohne Statusleiste, Drehknopf auch bei gesperrter Bildschirmdrehung, Bild bis in die Ecken, Knöpfe außerhalb der Kamera-Aussparung.
- Tonspur, Untertitel, Tempo und Bildanpassung bleiben für die nächsten Folgen derselben Serie.
- Verbindungsabriss: Der Player versucht es über eine Minute lang weiter und macht an derselben Stelle weiter. Dauert es länger (Tunnel, Router-Neustart), geht es bis zu einer Viertelstunde lang von selbst weiter, sobald der Server wieder antwortet. Ebenso in Browser und Windows.
- Beim Wechsel WLAN ↔ unterwegs wechselt die App selbst die Serveradresse. Ein Funkloch zählt nicht mehr als langsame Leitung, die Automatik beginnt danach wieder in guter Qualität.
- Pausiert beim Verlassen der App, bei gesperrtem Bildschirm und beim Abziehen der Kopfhörer.
- Kann das Handy den Ton (AC3, DTS, MP2) oder das Bild einer Datei nicht abspielen, wandelt der Server um. Bisher lief der Film stumm oder schwarz.
- Suche auch nach Folgen und Genres, Sortieren und Filtern, Besetzung, ähnliche Titel, Trailer, Bonusmaterial, Fassungen (1080p/720p), „Staffel gesehen", Langdruck-Menü auf Karten, Nach-unten-Ziehen zum Auffrischen.
- **Fortgesetzt bei …** mit **Von vorn**, wenn eine Folge nicht am Anfang beginnt.
- **Ansehen** im Kopfbild startet bei Serien gleich die Folge, die dran ist.
- Beim Verbinden genügt die IP-Adresse ohne `:8484`.
- Zurück behält Suchtext und Scrollposition. Neue Filme erscheinen ohne Neustart der App.
- Die App meldet neue Fassungen selbst und bietet sie zum Installieren an, auch am Fernseher.
- Die Navigationsleiste von Android ist dunkel wie die App, auch bei hellem System-Design.

### Fernseher

- **Die Fernbedienung bleibt ansprechbar.** In 3.7.0 kam auf Android TV 14 nach dem ersten Druck auf ↓ keine Taste mehr an, bis man zufällig ↑ drückte. Schuld war ein Zusatzpaket für die Wischgeste „Systemlautstärke", das nur das Handy braucht.
- Nach der Home-Taste und zurück in die App blendete Android die Bildschirmtastatur ein, und die schluckte jeden Tastendruck. Sie bleibt jetzt weg, bis man ein Textfeld öffnet.
- Am LAN-Kabel findet der Fernseher den Server sofort. Bisher kannte die App dort ihr eigenes Netz nicht, suchte über zwei Minuten und fand ihn in ungewöhnlichen Netzen gar nicht.
- OK auf einem Textfeld öffnet gleich die Bildschirmtastatur. Bisher erschien nur ein Cursor.
- **Der QR-Code zum Anmelden passt auf den Schirm.** Er war unten abgeschnitten und ließ sich nicht scannen. Code, Erklärung und Knöpfe stehen jetzt nebeneinander, auch bei Google-Anmeldung, Profilbild und Kanälen. QR-Codes für lange Links (ab 107 Zeichen, etwa Blogbeiträge) konnte kein Handy lesen; auch das ist behoben.
- Anmeldung, Registrierung, Profile und die Untertitel-Einstellungen im Player rollen mit der Auswahl mit. Bisher verschwand sie unten aus dem Bild.
- In der Pause bleibt die Bedienleiste stehen. Bisher verschwand sie nach fünf Sekunden, und nichts zeigte mehr an, dass der Film angehalten ist.
- ← und → spulen auch mehrfach hintereinander, Menüs beginnen beim aktuellen Eintrag.

## Browser und Windows

- Qualität, Farbwähler, Schriften, Staffelgedächtnis, Sprachwahl je Serie und Design wie in der App.
- **Windows: Untertitelfarben stimmen.** Bisher wurde aus Gelb Pink, halb durchsichtige Hintergründe waren schwarz, und Text mit Schatten konnte ganz fehlen.
- Windows am Server: Reißt die Verbindung ab, geht es danach an derselben Stelle weiter. Vorher galt die Folge als gesehen und die nächste begann. Untertiteldateien neben dem Film sind jetzt wählbar.
- Eigene Untertiteldateien lassen sich auch am Handy laden. Poster werden zwischengespeichert statt bei jedem Seitenwechsel neu geladen.
- Persönliche Accounts haben alle Darstellungs- und Startseiten-Einstellungen. Knöpfe zum Verwalten der Mediathek sieht nur noch der Besitzer; bei allen anderen lehnte der Server sie ohnehin ab.
- Am Android-Handy führt **Mehr** im Browser direkt zur App.

## Server

- Fortschritt und „Meine Liste" überstehen Umbenennen, Verschieben, „Bibliothek neu aufbauen" und kurz fehlende Laufwerke.
- Umwandlungen enden, sobald niemand mehr zuschaut. Vorher konnte der vierte Titel minutenlang mit „zu viele Umwandlungen" scheitern.
- Jede kleinere Qualitätsstufe braucht jetzt wirklich weniger Daten als das Original.
- Untertitel mit Umlauten in älteren Zeichensätzen, UTF-16 und gleichzeitige Untertitelzeilen werden richtig angezeigt.
- Der Cloud-Abgleich überträgt nur noch Änderungen. Bisher gingen alle 30 Sekunden sämtliche Einträge hin und zurück, bei 1000 Titeln über 30 GB im Monat.
- Serien und Filme mit „Trailer", „Sample" oder „Proof" im Titel („Trailer Park Boys") fehlen nicht mehr.
- Eine fehlerhafte Anfrage aus dem Netz konnte den Server beenden. Behoben.
- `/apk` liefert die Handy-App, `/apk/tv` die TV-App. Liegt keine eigene Datei auf dem Server, führen beide zur neuesten Veröffentlichung auf GitHub. `scripts\tv-installieren.ps1` installiert jetzt die TV-App und erkennt, wenn versehentlich die Handy-Datei gewählt ist.

## Aktualisieren

1. **Zuerst den Server** (Image `ghcr.io/bastild/ghgflix-server:latest` neu laden, Datenordner behalten). Die Datenbank wird beim ersten Start von selbst ergänzt.
2. Danach die Apps. Neue APKs sind nötig, ein JavaScript-Update genügt nicht. **Nicht vorher deinstallieren.**
3. Wer gerade abgemeldet ist, meldet sich noch einmal an. Danach bleibt die Anmeldung bestehen.

Ältere Apps funktionieren mit dem neuen Server weiter. Neue Apps mit einem alten Server auch, dann ohne die kleinen Qualitätsstufen, Kapitel und Intro-Erkennung.

## Geprüft

Automatische Tests für Server, Handy, TV, Web und Windows-Kern, dazu Bedienungstests im echten Browser für Handy (hoch und quer), TV und Desktop sowie Wiedergabe mit echtem Server und echten Dateien. Die Windows-Wiedergabe lief mit echtem mpv (0.37 und 0.41) gegen einen echten Server, auch mit mitten im Film abgeschaltetem Server.

**Die fertigen APKs laufen in Emulatoren gegen einen echten Server** (Android 14 als Handy, Android TV 14 nur mit der Fernbedienung):

- Verbinden, anmelden, abspielen, Qualität wechseln; Untertitel bleiben dabei synchron.
- Angemeldet nach dem Beenden, nach einem Neustart des Handys, nach einem Update und während der Server weg ist.
- Folgen laufen bis zum letzten Bild, die Serie öffnet bei der gemerkten Staffel.
- Über eine Minute ohne Netz und so lange, dass der Player aufgibt: Beide Male geht es von selbst weiter.
- Beim Halten für 2× bleibt ein 440-Hz-Ton bei 440 Hz, gemessen am Ton des Emulators. Mit ausgeschaltetem Schalter sind es 880 Hz, so klang es früher.
- Geräteschriften, Farbwähler, Bildschirmtastatur, Querformat mit Kamera-Aussparung, große Systemschrift.
- Fernseher: Serversuche am LAN-Kabel, Anmeldung per Fernbedienung und per QR-Code, Rückkehr vom Startbildschirm, Pause, Spulen und Qualität.

Alle Prüfungen laufen auf GitHub bei jedem Push.

**Nicht geprüft:** ein echtes Android-Handy, ein echter Fernseher, iPhone/iPad und eine laufende Windows-Installation. Was davon am ehesten lohnt, steht in [TEST_CHECKLIST.md](TEST_CHECKLIST.md).

## Bekannte Grenzen

- Am Server werden die Teile eines Films auf „cd1/cd2" von Hand gewählt; bei Folgen geht es von selbst weiter.
- Bild-im-Bild gibt es in Browser und Windows, nicht in der Handy-App.
- Die Play/Pause-Taste am Kopfhörer steuert die Handy-App noch nicht.
