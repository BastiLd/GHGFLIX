# Übergabe an eine neue Sitzung

Diesen Text im neuen Chat als ersten Prompt einfügen. Er enthält alles, was
nötig ist, um ohne Rückfragen weiterzuarbeiten.

---

## Prompt zum Kopieren

Arbeite an GHGFlix weiter. Lies zuerst `docs/RELEASE_3.8.0.md` (aktueller Stand),
`BEKANNTE_FEHLER.md` (Offenes) und bei Bedarf `PLAN_STATUS.md` — dort stehen ältere
Messergebnisse. **Wichtig: Nicht neu untersuchen, was dort schon gemessen wurde.**

**Repo:** `C:\Users\basti\Documents\GHGFlix`, Branch `main` (GitHub: BastiLd/GHGFLIX).
Dazu `C:\Users\basti\Documents\vetnow-app` — Branch `main` (VetNow Studio, Docker).

**Stand:** 3.8.0 auf allen Geräten (Windows, Web, Server, Handy, TV), Android
versionCode 25, Laufzeiten `mobile-5` / `tv-5`.

**Aufbau:** `src/` Web und Windows (React, Tauri in `src-tauri/`), `mobile/` Handy und TV
(Expo, Unterschied über `EXPO_PUBLIC_APP_VARIANT`), `server/` Node + ffmpeg.
**Regeln, die für alle Apps gleich sein müssen, liegen in `shared/`:** Qualität, Staffelwahl,
Spurwahl, Farben, Design, Untertitelwerte, Film-Fassungen. Dort ändern, nicht je App.

**Geräte im Netz:**
- GHGFlix-Server: `http://192.168.68.10:8484` (ZimaOS/Docker, Passwort gesetzt)
- Fernseher: `192.168.68.157`, Android 11, ADB über Port 5555 offen und
  autorisiert. `adb` liegt in `werkzeuge\platform-tools\adb.exe`.
- Medien: `Z:\TO-MOONDOOM\Series`, `Y:`, `X:`, `W:`, `C:\MediaStack`

**Arbeitsweise (bitte einhalten):**
- Antworten und Code-Kommentare auf Deutsch. Kommentare erklären das WARUM,
  besonders bei Fallen (so ist der Bestand geschrieben).
- `.ps1`-Dateien: **nur ASCII**, keine Umlaute (PowerShell 5.1 liest in ANSI).
- **Keine Subagenten** — der Nutzer ist auf dem Pro-Plan und will das nicht.
- Erst messen, dann behaupten. In diesem Projekt sind schon mehrere Dinge als
  „fertig" gemeldet worden, die nie funktioniert haben.
- Tests: `npm test` · `npm test --prefix server` (braucht ffmpeg) ·
  `npm test --prefix mobile` · `npx vitest run --config mobile/vitest.config.mjs` ·
  `cd preview && npx playwright test` (Handy- und TV-Oberfläche im Browser) ·
  `npx playwright test` (Web-Player) · `npm run test:integration` (Web-Player mit
  echtem Server) · `npm run test:mpv` (Windows-Wiedergabe mit echtem mpv und Server;
  mpv im Pfad oder `MPV_PATH`) · `cd src-tauri && cargo test --lib` · `npx tsc --noEmit`
- Der Nutzer will PowerShell-Befehle zum Kopieren, jeweils mit `cd` davor,
  und einen Hinweis, ob Adminrechte nötig sind (bisher nie).

**Veröffentlichen:** Merge nach `main` baut Server-Image und Website. Ein GitHub-Release
`vX.Y.Z` mit `GHGFlix-Mobile-X.Y.Z.apk` und `GHGFlix-TV-X.Y.Z.apk` löst Windows-Updater und
F-Droid aus; die Apps finden ihre neue Fassung dort selbst. APKs baut EAS mit dem
hinterlegten Schlüssel:

```
cd C:\Users\basti\Documents\GHGFlix\mobile
npx eas-cli build --platform android --profile preview
npx eas-cli build --platform android --profile tv
```

GitHub baut beide APKs bei jeder Änderung an `mobile/`, `tv/` oder `shared/` zur Probe und
bedient sie danach in Emulatoren (Workflow **APK-Probebau**): das Handy über
`tests/integration/android-app.mjs`, den Fernseher nur mit der Fernbedienung über
`android-tv.mjs`. Schlägt er fehl, braucht man EAS gar nicht erst zu starten. Die Bilder
hängen am Lauf unter „Artifacts". Mit `DIAGNOSE=1` protokolliert der TV-Ablauf nach jeder
Taste, welche Ansicht den Android-Fokus hält.

**Was NOCH ZU TUN ist:**

1. **Am echten Gerät prüfen**, was diese Umgebung nicht kann: Liste in
   `docs/TEST_CHECKLIST.md`, Abschnitt „Neu in 3.8.0".
2. Offenes aus `BEKANNTE_FEHLER.md`.

**Fallen in React Native 0.81, alle im Emulator gemessen:**
- *Fernbedienung tot:* Tasten kommen nur an, solange der Android-Fokus UNTER der
  React-Wurzel liegt. Jedes native Paket, das `android.R.id.content` fokussiert, legt den
  Fernseher lahm. `react-native-volume-manager` tut das und ist deshalb in
  `mobile/react-native.config.js` für die TV-App ausgeschlossen.
- *Streifen unten nach dem Tippen:* `keyboardDidHide` meldet die Höhe statt der Unterkante.
  Deshalb ist `KeyboardAvoidingView` nur bei offener Tastatur eingeschaltet (`App.js`).
- *Kein Netz am LAN-Kabel:* `expo-network` kennt nur die WLAN-Adresse. Die eigenen Adressen
  liefert `playerDevice.localAddresses()`.
- *Tastatur am Fernseher:* `focus()` öffnet sie nur bei Touch-Bedienung, sonst
  `playerDevice.showKeyboard()`. Umgekehrt blendet Android sie bei der Rückkehr in die App
  von selbst ein, weil der Anker ein Textfeld ist; dagegen steht `stateAlwaysHidden` in
  `plugins/withAndroidTv.js`.
- *Ein Fernseher ist 540 Punkte hoch.* Was höher werden kann, gehört am TV in `FokusRolle`
  (`fokus.js`) oder `Seite`, sonst rollt es nicht mit. QR-Codes immer mit `QrNeben` und in
  derselben `FokusReihe` wie ihr Knopf. Vorschau-Tests für den TV mit 960 × 540 schreiben,
  bei 1280 × 720 fällt so etwas nicht auf.
- *Anders als im Browser:* Die APK läuft mit der alten Architektur. Dort zeichnet React bei
  Ereignissen außerhalb einer Berührung nach JEDEM `setState` sofort neu, mitten in der
  Funktion. Wer danach noch mit Werten aus der alten Zeichnung rechnet, liegt falsch. Die
  Vorschau im Browser zeigt das nicht, nur der Emulator.

**Nicht noch einmal untersuchen (schon gemessen, steht in PLAN_STATUS.md):**
- Die APK ist technisch einwandfrei. „Problem beim Parsen des Pakets" kam vom
  abbrechenden Download am Fernseher, nicht von der Datei. Gelöst über
  `scripts\tv-installieren.ps1` (ADB) — funktioniert, zweimal `Success`.
- Miraculous Staffel 6 wird korrekt erkannt: 22 Dateien auf der Platte, 22
  Folgen in der App. Es fehlen die DATEIEN E18, E24, E25.
- Die falschen „Specials" kommen aus `Season 01\… - S01E53 - Action.mkv`.
  Staffel 1 hat keine 53. Folge, daraus wird S00E02. **Tipp:** genau dafür gibt
  es jetzt das Auswahl-Fenster — die Datei einmal ablehnen, dann ist Ruhe.
- Der Ordner `…\Websites Download\miraculous to\…\miraculous.to\en` ist als
  TV-Bibliothek eingetragen, enthält aber 0 Videos (HTTrack-Abzug einer
  Website). Sollte aus den Bibliotheken entfernt werden.
- Die Versionsangabe zu einer hochgeladenen APK stammt aus `app.json` und
  kann falsch sein — deshalb liest `tv-installieren.ps1` sie nach der
  Installation am Gerät aus.
- YouTube-Fehler 153 kam von `Referrer-Policy: no-referrer`. Ist behoben und
  durch einen Test in `server/test/routen.test.mjs` gesichert — wer den Header
  zurückdreht, macht die Trailer wieder kaputt.
