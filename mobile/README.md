# GHGFlix Mobile

Aktueller Stand und geprüfte Grenzen: [RELEASE_3.8.0.md](../docs/RELEASE_3.8.0.md). Bedienung des Players: [PLAYER_TOUCH_UND_UNTERTITEL.md](../docs/PLAYER_TOUCH_UND_UNTERTITEL.md).

Seit 3.4 sind Handy und TV getrennte Android-Produkte. Mobile verwendet
`com.bastild.ghgflix`, TV verwendet `com.bastild.ghgflix.tv`. Beide lassen sich
nebeneinander installieren. Aktueller Stand, Emulatoren und Testnachweise:
[TV_HANDY_TRENNUNG.md](../docs/TV_HANDY_TRENNUNG.md).

Lokale Handy-Test-APK: in diesem Ordner `npm run build:mobile` starten.
Ausgabe: `build/GHGFlix-Mobile-<Version>-local.apk`. TV: `npm run build:tv`, Ausgabe
unter `../tv/build`. Die lokalen APKs sind mit dem lokalen Testschlüssel
signiert; für ein Update einer bestehenden Installation ist deren bisheriger
Signierschlüssel erforderlich.

Native App für den GHGFlix-Server (ZimaOS) — Bibliothek, Staffeln, nativer
Videoplayer, Fortschritts-Sync und automatischer Wechsel zwischen
Lokal/Domain/Tailscale.

## Starten (mit Expo Go)

1. **Expo Go** aus dem App Store / Play Store aufs Handy laden
2. Auf dem PC (einmalig `Node.js` installiert):
   ```
   cd mobile
   npm install
   npx expo start
   ```
3. Den QR-Code mit dem Handy scannen (Android: in Expo Go, iPhone: Kamera)
4. In der App die Server-Adresse(n) eintragen, z.B.:
   - `http://192.168.1.50:8484` (Zuhause — als erste eintragen!)
   - `http://zimaboard.tail1234.ts.net:8484` (Tailscale)
   - `https://flix.meinedomain.de` (Domain)

Bei **„Automatisch wechseln“** nimmt die App immer die erste Adresse, die
antwortet — zuhause also die schnelle lokale IP, unterwegs Tailscale/Domain,
ohne dass du etwas umstellen musst. Manuell geht über den Schalter.

> Tipp: Handy und PC müssen beim Expo-Start im gleichen WLAN sein.
> Alternative ohne Expo: einfach `http://<server-ip>:8484` im Handy-Browser
> öffnen und „Zum Startbildschirm hinzufügen“ — die Web-App ist voll
> handy-tauglich (PWA).

## Funktionen in der App

- **Player:** Qualität von Hand oder automatisch, Ton und Untertitel, Kapitel, Intro überspringen, Karte „Nächste Folge", Gesten, Vollbild und Drehknopf
- **Karte gedrückt halten:** Meine Liste, gesehen/ungesehen, aus „Weiterschauen" entfernen. **Folge gedrückt halten:** gesehen/ungesehen
- **Suche** nach Serien, Filmen, Folgen und Genres; Sortieren und Filtern über den Rastern
- **Nach unten ziehen** lädt die Mediathek neu; der Besitzer kann den Server neu einlesen lassen
- **Design:** Farben, Kacheln, Schriftgröße und Startseite unter „Mehr"
- Fortschritt geht alle 10 s an den Server, alle anderen Geräte sehen ihn beim nächsten Abruf
- Server-Adressen dürfen ohne `http://` eingetippt werden

## Tests

```
cd mobile
npm test
cd ..
npx vitest run --config mobile/vitest.config.mjs
cd preview
npx playwright test
```

Die letzte Zeile bedient Handy- und TV-Oberfläche in einem echten Chrome (`preview/`), mit Beispieldaten statt eines Servers.

## Handy-APK mit EAS bauen

Einmalig: kostenloses Konto auf https://expo.dev, dann:

```
cd mobile
npm install
npx eas-cli build --platform android --profile preview
```

Die Build-Konfiguration ist bereits vorhanden. Der Build läuft in der
Expo-Cloud; am Ende gibt es einen Download-Link zur Handy-APK. Für TV ist
ausdrücklich `--profile tv` zu verwenden; dieses Profil baut eine andere APK.

### Warum `eas.json` so aussieht — und warum dort keine Kommentare stehen

`eas.json` wird von eas-cli gegen ein **festes Schema** geprüft. Eigene
Erklärfelder (`_hinweis…`) hat die CLI eine Weile stillschweigend geduldet,
ab Fassung 21 bricht sie damit ab:

```
eas.json is not valid.
- "cli._hinweis_appVersionSource" is not allowed
```

Deshalb stehen die Begründungen hier statt in der Datei — nicht wieder
hineinschreiben:

- **`cli.appVersionSource: "local"`** — es gilt die `versionCode`-Zahl aus
  `app.json`. Vorher stand hier `"remote"`: dann führt EAS den Zähler auf
  seinem Server und ignoriert `app.json`. Stand dieser Serverzähler
  niedriger als die auf dem Fernseher bereits installierte Fassung, war
  jeder neue Bau aus Android-Sicht ein Rückschritt — die Installation brach
  ohne brauchbare Meldung ab („App nicht installiert"). Mit `"local"` steht
  die Zahl sichtbar in `app.json` und ist nachvollziehbar.
- **`build.preview.android.buildType: "apk"`** — das ist das Handy-Profil;
  `build.tv` ist das TV-Profil. APK statt App-Bundle (`aab`), weil sich ein Bundle
  weder per Downloader noch per ADB installieren lässt.
- **`build.preview.channel: "preview"`** — der Handy-OTA-Kanal.
  TV verwendet `tv-preview` und eine eigene Runtime. Bei OTA muss die passende
  Produkt-Umgebungsvariable gesetzt sein; die getrennten Runtimes verhindern
  die Auslieferung des Handy-Layouts an die neue TV-App.

## Sicherheitshinweis (MOB-033)

`usesCleartextTraffic`/`NSAllowsArbitraryLoads` sind bewusst offen: Der
Server läuft im Heimnetz unter einer **nicht vorhersagbaren LAN-IP ohne
HTTPS** (`http://192.168.x.x:8484`) — mit strikter Transport-Security wäre
keine Verbindung möglich. Schutz kommt stattdessen vom Server-Passwort
(`GHGFLIX_PASSWORD`) und davon, dass der Server nur im LAN/Tailscale
erreichbar ist. Bei Zugriff über eine öffentliche Domain immer HTTPS
(Reverse Proxy) verwenden.
