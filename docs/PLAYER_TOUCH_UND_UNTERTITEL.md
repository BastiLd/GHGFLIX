# Player: Qualität, Touch und Untertitel

## Qualität

Der Knopf **Qualität** (Stapel-Symbol) zeigt alle Stufen, die für die laufende Datei etwas sparen, mit Datenmenge pro Stunde. Ein Wechsel spielt an derselben Stelle weiter und gilt auch für die nächsten Titel.

- **Automatisch** misst die Verbindung vor dem Start, schaltet beim Stocken herunter und nach einer ruhigen Zeit wieder hoch.
- **Original** spielt die Datei unverändert. Kann das Gerät sie nicht, wandelt der Server um.
- 1080p, 720p, 480p, 360p und 240p rechnet der Server live um. 240p braucht rund 200 MB pro Stunde.
- Windows bietet die Stufen an, wenn die App mit einem Server verbunden ist. Dateien der eigenen Bibliothek spielt sie immer im Original.
- Handy: WLAN und mobile Daten werden getrennt gemerkt (auch unter **Einstellungen → Wiedergabe**).

## Von Folge zu Folge

Jede Folge läuft bis zum echten Ende. 15 Sekunden vorher erscheint die Karte **Nächste Folge** mit **Jetzt** und **Abbrechen**. **Abspann überspringen** in den Einstellungen startet früher. **Intro überspringen** erscheint bei bekanntem Intro und springt genau an dessen Ende; auf Wunsch automatisch.

Tonspur, Untertitel, Tempo und Bildanpassung gelten auch für die nächsten Folgen derselben Serie. **Für alle Titel merken** macht Sprache und Untertitel zum Standard.

## Gesten

Die Handy-Apps sowie Browser/PWA und Windows auf Touchscreens bieten dieselben Grundgesten. Maus, Tastatur und TV-Fernbedienung behalten ihre Bedienung.

| Aktion auf dem freien Videobild | Verhalten |
| --- | --- |
| Einmal tippen | Bedienung ein- oder ausblenden |
| Links/rechts doppeltippen | Zurück/vor, standardmäßig 10 Sekunden; weitere schnelle Tipps addieren Sprünge |
| Gedrückt halten | Vorübergehend 2× bei normaler Tonhöhe; Loslassen, Abbruch oder App-Wechsel stellt das normale Tempo wieder her |
| Links senkrecht wischen | Helligkeit |
| Rechts senkrecht wischen | Lautstärke |

Unter **Optionen → Touch-Gesten** lassen sich Doppeltipp, Halten und beide Wischgesten einzeln abschalten. Sprungweite und Halte-Tempo sind veränderbar. Android/iOS bieten zusätzlich **Nur GHGFlix** (Standard) oder **System-Medienlautstärke** an, wenn das native Modul verfügbar ist. Browser und Windows regeln ihren Player. Die Hardwaretasten funktionieren weiterhin.

Die Handy-Helligkeit gilt während der Wiedergabe und wird beim Verlassen oder Wechsel in den Hintergrund wiederhergestellt. Android verwendet einen Fensterwert und fordert keine Änderung der globalen Helligkeit an. Browser und Windows dunkeln das Bild innerhalb des Players ab.

Die Zeitleiste kann gezogen werden. Zeit und vorhandene Vorschaubilder folgen dem Finger; erst Loslassen bestätigt den Sprung. Ein abgebrochener Ziehvorgang übernimmt die Vorschauposition nicht. Ohne fertige oder erreichbare Vorschaubilder bleibt die Zeitvorschau verfügbar. Im Browser bricht Escape das Ziehen ab. Ein pausiertes Video bleibt beim Spulen pausiert, auch nach dem natürlichen Videoende.

Vorherige und nächste Folge funktionieren über Staffelgrenzen. Bei Browser/Windows können auch zuvor abgespielte Filme aus der Warteschlange wieder aufgerufen werden. Der Verlauf bleibt im Arbeitsspeicher und wird nach Profil getrennt; er ist keine zusätzliche cloudweite Merkliste. Ein einzelner Film ohne Wiedergabefolge hat keinen künstlichen Vorgänger.

Unter **Sprache & Untertitel → Darstellung** und in den Einstellungen stehen dieselben eigenen GHGFlix-Werte zur Verfügung:

- Schriftgröße 50–300 %, freie Schrift-/Hintergrund-/Randfarbe über Farbfläche, Farbton-Regler, Schnellwahl oder Farbcode, getrennte Deckkräfte. Am Fernseher stellen ← und → Farbton, Sättigung und Helligkeit ein.
- Sans Serif, Serif, Monospace oder eine **Schrift von diesem Gerät**, Fettschrift, Kontur/Schatten/ohne Rand und Randstärke. Browser verraten installierte Schriften nur mit Erlaubnis (Chrome, Edge); sonst prüft die Seite eine Liste verbreiteter Schriften.
- Abstand zum unteren Rand und Zeitversatz von −30 bis +30 Sekunden.
- Live-Vorschau, unmittelbare Übernahme, dauerhafte Speicherung auf diesem Gerät und Zurücksetzen.

Die Geräteeinstellungen für Untertitel werden entsprechend der gewählten Anforderung nicht übernommen. Bestehende GHGFlix-Werte werden beim ersten Laden übernommen. Bilduntertitel lassen sich nicht umfärben; mpv wendet den eigenen Stil auf Textuntertitel einschließlich ASS an, wodurch eine vorgegebene ASS-Gestaltung verändert werden kann.

Helligkeit, Systemlautstärke, Geräteschriften, Vollbild und die Pause beim Abziehen der Kopfhörer brauchen eine passende APK (Laufzeit `mobile-5` bzw. `tv-5`, ab Versionscode 25). Ein JavaScript-OTA-Update genügt dafür nicht. Lokale Test-APKs sind mit dem lokalen Testschlüssel signiert; eine bestehende Installation darf nur mit passender Signatur aktualisiert werden. Nicht zur Umgehung eines Signaturfehlers deinstallieren.
