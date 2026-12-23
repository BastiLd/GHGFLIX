# GHGFlix 🎬⚡

Deine **lokale Netflix-Alternative** für Windows — im roten ZickZack-Look. GHGFlix scannt deine Film-
und Serienordner, holt Poster, Beschreibungen, Altersfreigaben und Episodendaten von TMDb und spielt
alles butterweich über den eingebauten mpv-Player ab.

![Tauri 2](https://img.shields.io/badge/Tauri-2-blue) ![React 19](https://img.shields.io/badge/React-19-61dafb) ![Rust](https://img.shields.io/badge/Rust-stable-orange)

## ✨ Highlights

- **Bibliothek wie bei Netflix**: Reihen, großes Titelbild, Weiterschauen, Meine Liste, Genre-Reihen, „Neu hinzugefügt", „Top bewertet", „Zuletzt gesehen"
- **Mini-Player wie YouTube**: Zurück-Knopf im Player → Video läuft klein unten rechts weiter, während du stöberst
- **Warteschlange**: Filme, einzelne Folgen oder ganze (Rest-)Staffeln als *ein* Eintrag vormerken
- **mpv-Wiedergabe**: Hardware-Dekodierung, Kapitel, Untertitel, Audiospuren, Geschwindigkeit, Screenshots, Bild-im-Bild
- **Intro überspringen**: per Kapitel, Audio-Erkennung, oder einfach selbst markieren (Rechtsklick im Player)
- **Schlau beim Erkennen**: TMDb-Auto-Zuordnung (nur Buchstaben, Release-Müll stört nicht), dauerhafte manuelle Zuordnungen, fortlaufende Folgen-Zuordnung („diese Datei ist S01E01, der Rest folgt automatisch")
- **Nichts geht verloren**: Gesehen-Stand & Favoriten überleben sogar „Bibliothek neu aufbauen" (Verknüpfung über Dateipfad *und* TMDb), wöchentliches Auto-Backup, Export/Import als JSON
- **Qualität nach Verbindung** (alle Apps, sobald der Film vom Server kommt): von Original bis 240p, von Hand oder automatisch — [Player-Anleitung](docs/PLAYER_TOUCH_UND_UNTERTITEL.md)
- **Alles einstellbar**: ~60 Einstellungen — Kartengröße, Animationen, Startseiten-Reihen, Scroll-Verhalten, Kindersicherung (FSK), Akzentfarbe, Maskottchen u.v.m.
- **Vorschau auf der Zeitleiste**: Bilderstreifen wie bei Plex — beim Überfahren erscheint das Bild sofort, in einstellbarer Größe und im echten Seitenverhältnis des Videos
- **Erkennung wie Plex/Jellyfin**: eigene `poster.jpg`/`fanart.jpg`/`.nfo` werden erkannt, fehlende Folgenbilder schneidet ffmpeg selbst aus dem Video
- **Cloud-Sync, der wirklich läuft**: Fortschritt und „Meine Liste“ gleichen sich automatisch ab (alle 60 s + beim Fensterwechsel) — siehe [`docs/SUPABASE.md`](docs/SUPABASE.md)
- **GHGFlix Server (ZimaOS/Docker)**: dieselbe Oberfläche 1:1 im Browser & am Handy — der Server streamt (Direct Play oder Live-Transcode), PC-App/Handy/Browser teilen sich automatisch den Stand. Siehe [`server/README-ZimaOS.md`](server/README-ZimaOS.md)

## Accounts ab 3.6.0

**Bedienung ab 3.6.1:** Profilbild → **Account & Profile** für Passwort, Abmeldung, Profilbilder, Kinderfreigaben und PIN. [Konkrete WebHafen-Einstellungen und Update-Anleitung](docs/WEBHAFEN_UND_UPDATES.md).

Im Serverbetrieb folgt auf das gemeinsame Server-Passwort die persönliche Anmeldung per E-Mail/Passwort oder optional Google. Jeder Account hat eigene Profile, Fortschritte, Merklisten und Kanäle. Profile unterstützen eigene Bilder, sechsstellige PINs und serverseitig gefilterte Kinderfreigaben.

**Server und Clients zusammen aktualisieren.** Den bisherigen Datenordner behalten und vorher sichern. Der Besitzer übernimmt die vorhandenen Profile einmalig mit dem Schlüssel aus `DATA_DIR/account-setup-key`; gewöhnliche neue Accounts erhalten diese Daten nicht. [Einrichtung, Google, Datenübernahme und Passwort-Wiederherstellung](docs/ACCOUNTS.md).

## 🚀 Installation (Nutzer)

1. **GHGFlix installieren**: den neuesten Installer aus den [Releases](https://github.com/BastiLd/GHGFLIX/releases) laden
   (`GHGFlix_x.y.z_x64-setup.exe`) und ausführen — oder die portable `ghgflix.exe` direkt starten.
2. **mpv installieren** (Wiedergabe): `winget install mpv` — GHGFlix findet es automatisch.
3. **ffmpeg installieren** (Vorschau, Qualitäts-Erkennung, Intro-Erkennung): `winget install ffmpeg`.
4. GHGFlix starten → **Einstellungen → Bibliothek** → Ordner/Laufwerk automatisch erkennen lassen.
5. **Einstellungen → TMDb** → kostenlosen API-Key von [themoviedb.org](https://www.themoviedb.org/settings/api) eintragen (für Poster & Infos).
6. Scan abwarten — fertig. 🎉

> Werkzeug-Probleme? **Einstellungen → Werkzeuge** zeigt den Live-Status von mpv/ffmpeg/ffprobe und
> repariert verschobene Pfade mit einem Klick.

## 📱 Handy & 📺 Fernseher

Voraussetzung ist der **GHGFlix-Server** (Docker/ZimaOS, siehe
[`server/README-ZimaOS.md`](server/README-ZimaOS.md)) — er ist die zentrale
Quelle für Fortschritt, Profile und „Meine Liste“ auf allen Geräten
(Architektur: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)).

- **Android-Handy:** `http://<server-ip>:8484/app` öffnen → **App herunterladen**
  (Quellcode: [`mobile/`](mobile/README.md)).
- **iPhone oder ohne Installation:** `http://<server-ip>:8484` im Browser öffnen und
  „Zum Startbildschirm hinzufügen“ (PWA).
- **Fernseher (Google TV, Android TV, Fire TV):** in der App „Downloader“
  `http://<server-ip>:8484/apk/tv` öffnen — [`tv/README.md`](tv/README.md). Ohne
  Installation: `http://<server-ip>:8484/?tv=1` im TV-Browser.
- Alternativ beide Apps über [F-Droid](docs/FDROID.md). Neues in dieser Fassung:
  [`docs/RELEASE_3.8.0.md`](docs/RELEASE_3.8.0.md).

Umsetzungsstand des großen Ausbau-Plans: [`PLAN_STATUS.md`](PLAN_STATUS.md).

## 🩺 Fehlerbehebung

**Sync funktioniert nicht?** Ausführliche Anleitung mit allen Fällen:
[`docs/SUPABASE.md`](docs/SUPABASE.md). Die Kurzfassung:

1. Desktop: *Einstellungen → Konto & Sync* → **Anmelden**. Die Statuszeile dort
   sagt im Klartext, was los ist („Verbunden — letzter Abgleich …“ oder der
   konkrete Fehler). Knopf **Jetzt synchronisieren** erzwingt einen Abgleich.
2. Gegenprobe in Supabase: *Table Editor → `watch_progress`* — dort müssen
   Zeilen stehen.
3. Docker-Server erreichbar? `http://<server-ip>:8484/api/ping` im Browser →
   muss JSON zeigen (dort steht auch die Server-Version).
4. Server-Weboberfläche → *Konto & Sync → „Server-Sync mit Supabase“*: dort
   gehört der **Service-Role-Key** hinein, der Anon-Key reicht NICHT — das ist
   der häufigste Fehler.
5. Ein Titel kommt nicht mit? Nur Titel **mit TMDb-Zuordnung** werden
   abgeglichen. Im Kontextmenü **Identifizieren** wählen.

**Ton und Bild nicht synchron?**

1. Tritt es nur nach dem **Spulen/Fortsetzen** bei Browser-/Handy-Wiedergabe auf?
   → Das war der Keyframe-Bug, seit Server v2.1 behoben. Server aktualisieren;
   `TRANSCODE_ACCURATE_SEEK` muss „on“ sein (Standard).
2. Desktop (mpv): *Einstellungen → Leistung* — Laufruhe-Modus testweise aus,
   Hardware-Dekodierung auf „Automatisch (kompatibel)“ stellen.
3. Driftet es langsam über Minuten? Quelldatei prüfen (variable Framerate) —
   Server-Logs zeigen jetzt ffmpeg-Timestamp-Warnungen zur betroffenen Datei.

## 🛠️ Selbst bauen (Entwickler)

Voraussetzungen: [Node.js LTS](https://nodejs.org), [Rust (MSVC)](https://rustup.rs), VS 2022 C++ Build Tools, mpv, ffmpeg.

```bash
git clone https://github.com/BastiLd/GHGFLIX.git
cd GHGFLIX
npm install

# Entwicklung (Hot-Reload)
npm run tauri dev

# Release-Build → src-tauri/target/release/ghgflix.exe + Installer unter …/bundle/
npm run tauri build
```

Tests: `cd src-tauri && cargo test` · Typprüfung: `npx tsc --noEmit`

## 🧱 Technik

| Schicht | Stack |
|---|---|
| Desktop-Shell | Tauri 2 (Rust) |
| UI | React 19 + TypeScript + Tailwind v4 + zustand + TanStack Query |
| Wiedergabe | mpv via `tauri-plugin-mpv` (rendert hinter dem transparenten WebView) |
| Daten | SQLite (rusqlite, gebündelt) im App-Data-Ordner |
| Metadaten | TMDb (API-Key des Nutzers, Sprache wählbar) |
| Sync | GHGFlix-Server (LAN) + Supabase-Cloud, beides parallel |
| Vorschaubilder | ffmpeg-Sprite-Streifen („Trickplay“), auf Platte zwischengespeichert |

## ⌨️ Wichtige Tastenkürzel (Player)

Leertaste Pause · ←/→ bzw. J/L spulen · 0–9 Prozentsprung · M stumm · C Untertitel · F Vollbild ·
P Bild-im-Bild · S Screenshot · N nächste Folge · [ ] Geschwindigkeit · . , Einzelbild · A Bildformat ·
Bild↑/↓ Kapitel — vollständige Liste unter **Einstellungen → Tastenkürzel**.

## 📄 Lizenz

MIT — siehe [LICENSE](LICENSE).
