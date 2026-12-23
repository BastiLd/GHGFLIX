# GHGFlix — Manuelle Test-Checkliste (vor jedem Release)

Masterplan QA-005. Kurz durchklicken, Häkchen setzen. Dauer: ca. 20 Minuten.

## Neu in 3.8.0 — nur am echten Gerät prüfbar

Handy:

- [ ] Neue APK über die vorhandene installieren: Anmeldung und Einstellungen bleiben
- [ ] Folge starten: kein Statusleisten-Rand, Drehknopf dreht auch bei gesperrter Drehung, beim Verlassen ist alles wie vorher
- [ ] Film mit AC3- oder DTS-Ton: Ton ist zu hören
- [ ] Halten für 2×: Stimmen klingen normal
- [ ] Flugmodus für 20 Sekunden an und aus: Die Folge läuft von selbst weiter
- [ ] Bildschirm sperren und Kopfhörer abziehen: Beides hält an
- [ ] Einstellungen → Untertitel → **Schrift von diesem Gerät**: Schriften erscheinen und wirken im Player
- [ ] Profil bearbeiten mit offener Tastatur: Felder und **Speichern** bleiben sichtbar
- [ ] Suche → Film → Zurück: Suchtext und Position sind noch da

Fernseher:

- [ ] `http://<ip>:8484/apk/tv` in „Downloader“: Installation, Eintrag im Startmenü
- [ ] → fünfmal bei ausgeblendeter Leiste: spult fünfmal
- [ ] **Qualität** mit der Fernbedienung ändern

Windows:

- [ ] Untertitelschrift, -farbe und halb durchsichtigen Hintergrund ändern: Der Player zeigt genau diese Farben
- [ ] Mit Server verbunden: **Qualität** auf 480p und zurück auf Original, jeweils an derselben Stelle, Untertitel passen
- [ ] Mit Server verbunden: WLAN für 20 Sekunden trennen. Die Folge läuft weiter und gilt nicht als gesehen
- [ ] Lokale Bibliothek: Folge aus zwei Dateien („Part 1/2") läuft durch
- [ ] Einstellungen exportieren und importieren

## Sync (QA-001, S-013/S-014/S-033)

- [ ] Desktop: Film bis ~50 % schauen → Server-Weboberfläche im Browser: taucht er unter „Weiterschauen“ auf? (≤ 60 s)
- [ ] Umgekehrt: im Browser/Handy 2 Min. schauen → Desktop-App neu starten → Fortschritt übernommen?
- [ ] Supabase aktiv? Status in *Web-Einstellungen → Server-Sync mit Supabase* = „Verbunden“, kein Fehler
- [ ] Beide Sync-Pfade gleichzeitig an (Server-Sync + Supabase): kein Hin- und Herspringen des Fortschritts
- [ ] „Meine Liste“: Herz am Handy setzen → erscheint auf Desktop/Web

## Ton/Bild (QA-002, AV-04/AV-24/AV-30)

- [ ] Browser/Handy, MKV-Datei (Transcode): 5× an verschiedene Stellen springen → Lippen synchron? Position stimmt?
- [ ] Gleiches nach „Fortsetzen“ aus der Weiterschauen-Reihe
- [ ] Audiospur während der Wiedergabe wechseln → weiterhin synchron?
- [ ] Desktop mpv: 90 Min. durchlaufen lassen (stichprobenartig) → kein Drift
- [ ] 3 Geräte gleichzeitig streamen (Desktop + Handy + TV) → 4. Transcode bringt klare „bitte warten“-Meldung, nichts stürzt ab

## TV-Modus (TV-044…048)

- [ ] TV-Browser: `http://<ip>:8484/?tv=1` → roter Fokus-Rahmen sichtbar
- [ ] Pfeiltasten: durch Reihen (links/rechts) und zwischen Reihen (hoch/runter) navigierbar
- [ ] OK/Enter startet Wiedergabe, Zurück-Taste führt zur Übersicht
- [ ] Nichts am Bildschirmrand abgeschnitten (Overscan)

## Sicherheit (QA-017)

- [ ] `GHGFLIX_PASSWORD` gesetzt → API ohne Token liefert 401
- [ ] 8× falsches Passwort → 5-Minuten-Sperre greift (429)
- [ ] „Alle Geräte abmelden“ → Handy/Browser müssen sich neu anmelden
- [ ] `GET /api/settings` enthält NIE den Service-Role-Key im Klartext

## Bestand (QA-016)

- [ ] Desktop: Bibliothek scannen, Wiedergabe, Intro-Skip, PiP — wie vorher
- [ ] Docker-Update von vorheriger Version: Daten (Verlauf, Profile, Listen) vollständig da
- [ ] Export/Import (JSON-Backup) funktioniert
