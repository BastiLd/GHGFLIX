/**
 * ══════════════════════════════════════════════════════════════════════════
 *  APP-AKTUALISIERUNG
 * ══════════════════════════════════════════════════════════════════════════
 *
 * DAS PROBLEM
 * „Können wir das Updaten auch leichter machen? Ohne dass ich schon wieder
 *  die URL eingeben muss im Downloader?"
 *
 * Bisher lief es so: neue Fassung bauen, auf den Server legen, am Fernseher
 * einen Browser öffnen und „http://192.168.68.157:8484/apk" von Hand über
 * die Bildschirmtastatur eintippen. Bei jedem Update aufs Neue.
 *
 * WIE ES JETZT GEHT
 * Die App sieht an zwei Stellen nach einer neueren Fassung: auf dem eigenen
 * Server (dort liegt eine, wenn jemand sie hochgeladen hat) und bei den
 * Veröffentlichungen auf GitHub. Vorher fragte sie nur den Server. Dort liegt
 * meist nichts, und Handys blieben still auf alten Fassungen stehen, während
 * Website und Windows-App sich längst meldeten.
 *
 * ZUM VERGLEICH DER VERSIONEN
 * Verglichen wird zahlenweise ("3.10.0" ist neuer als "3.9.0" — ein
 * Textvergleich käme hier zum falschen Ergebnis).
 *
 * WARUM NICHT VOLLAUTOMATISCH INSTALLIEREN
 * Android erlaubt einer App nur dann, eine andere zu installieren, wenn sie
 * REQUEST_INSTALL_PACKAGES anmeldet (app.config.js) UND der Nutzer zustimmt.
 * Ohne die Anmeldung brach Android die Installation stumm ab: Die ganze Datei
 * wurde geladen, danach passierte nichts. Fehlt der native Zusatz, übernimmt
 * der Browser den Download.
 */
/* react-native wird bewusst erst beim Aufruf geladen, nicht oben als Import.
   Dadurch bleibt diese Datei auch in einer reinen Node-Umgebung ladbar — und
   genau das erlaubt es, den Versionsvergleich ohne Gerät zu testen
   (test/update.test.mjs). Der Vergleich ist die Stelle, an der solche
   Selbst-Updates typischerweise scheitern. */

/**
 * Versionsnummern vergleichen.
 * @returns {number} >0 wenn a neuer ist, <0 wenn b neuer, 0 bei gleich
 */
export function vergleicheVersion(a, b) {
  const zahlen = (v) => String(v || "0").split(".").map((x) => parseInt(x, 10) || 0);
  const x = zahlen(a), y = zahlen(b);
  const laenge = Math.max(x.length, y.length);
  for (let i = 0; i < laenge; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

const REPO = "https://github.com/BastiLd/GHGFLIX/releases";
const NEUESTE = "https://api.github.com/repos/BastiLd/GHGFLIX/releases/latest";
export const DOWNLOADSEITE = `${REPO}/latest`;

/** Neueste veröffentlichte Fassung für dieses Gerät, oder null. */
async function githubFassung(holen, isTV) {
  try {
    const r = await holen(NEUESTE, { headers: { Accept: "application/vnd.github+json" } });
    if (!r?.ok) return null;
    const muster = isTV ? /^GHGFlix-TV-(\d+\.\d+\.\d+)\.apk$/ : /^GHGFlix-Mobile-(\d+\.\d+\.\d+)\.apk$/;
    for (const a of (await r.json())?.assets || []) {
      const m = muster.exec(String(a?.name || ""));
      // Nur Dateien aus dem eigenen Projekt anbieten, nie eine fremde Adresse.
      if (m && String(a.browser_download_url || "").startsWith(`${REPO}/download/`)) {
        return { version: m[1], url: a.browser_download_url, bytes: Number(a.size) || 0, quelle: "github" };
      }
    }
  } catch { /* ohne Internet gibt es eben keinen Hinweis */ }
  return null;
}

/** Fassung auf dem eigenen Server, oder null. */
async function serverFassung(api, isTV) {
  try {
    const s = await api(`/api/apk/status${isTV ? "?tv=1" : ""}`);
    if (!s?.available) return null;
    // Server vor 3.8.0 kennen nur das Handy-Paket und beantworten auch diese Frage damit.
    // Am Fernseher installiert, erschiene es in keinem Menü.
    if (isTV && s.geraet !== "tv") return null;
    return { version: s.version || null, url: s.url || "/apk", bytes: Number(s.bytes) || 0, groesse: s.sizeMb ? `${s.sizeMb} MB` : null, datum: s.modified || null, quelle: "server" };
  } catch {
    return null;
  }
}

/**
 * Nachsehen, ob eine neuere Fassung bereitliegt.
 *
 * @param {Function} api      der Serverzugriff der App
 * @param {string}   eigene   die eigene Versionsnummer
 * @param {{isTV?:boolean, holen?:Function}} [wahl] `holen` (fetch) schaltet die
 *   Abfrage bei GitHub ein
 * @returns {Promise<{neuer:boolean, version:string|null, groesse:string|null, url:string, quelle:string}|null>}
 *   `url` beginnt mit "/", wenn die Datei auf dem eigenen Server liegt
 */
export async function pruefeUpdate(api, eigene, { isTV = false, holen = null } = {}) {
  const funde = (await Promise.all([
    serverFassung(api, isTV),
    holen ? githubFassung(holen, isTV) : null,
  ])).filter(Boolean);
  // Die neueste gewinnt; bei Gleichstand der eigene Server, er ist meist schneller.
  // Ohne Versionsangabe (von Hand hineinkopiert) lässt sich nichts vergleichen: Die
  // Datei wird in den Einstellungen angeboten, aber nicht als „neuer" gemeldet.
  const beste = funde.reduce((a, b) => (!a || vergleicheVersion(b.version, a.version) > 0 ? b : a), null);
  if (!beste) return null;
  return {
    ...beste,
    groesse: beste.groesse ?? (beste.bytes ? `${(beste.bytes / 1048576).toFixed(0)} MB` : null),
    neuer: beste.version ? vergleicheVersion(beste.version, eigene) > 0 : false,
  };
}

/**
 * Zugriff auf die Datei-Funktionen von Expo.
 *
 * ACHTUNG, STOLPERSTELLE: Ab SDK 54 (expo-file-system 19) steckt hinter
 * "expo-file-system" eine komplett neue Schnittstelle (File/Directory). Die
 * hier gebrauchten Funktionen downloadAsync / getContentUriAsync /
 * cacheDirectory gibt es dort nur noch unter "expo-file-system/legacy".
 *
 * Ohne diese Weiche wäre downloadAsync nach dem SDK-Wechsel einfach
 * `undefined` gewesen. Auffallen würde das kaum: die Prüfung unten hätte
 * still auf Weg 2 umgeschaltet und nur noch den Browser geöffnet — das
 * bequeme „App installiert sich selbst" wäre lautlos verschwunden.
 */
function dateiSystem() {
  try {
    // eslint-disable-next-line global-require
    const alt = require("expo-file-system/legacy");
    if (alt?.downloadAsync) return alt;
  } catch {
    /* SDK 53: diesen Unterpfad gibt es dort noch nicht — unten weiter */
  }
  try {
    // eslint-disable-next-line global-require
    return require("expo-file-system");
  } catch {
    return null;
  }
}

/**
 * Die neue Fassung holen und dem Android-Installationsprogramm übergeben.
 *
 * @param {{url:string, version?:string|null, bytes?:number}} fassung vollständige Adresse
 * @param {(anteil:number|null)=>void} [aufAnteil] 0…1, null solange die Größe unbekannt ist
 * @returns {Promise<{weg:"installation"|"browser"}>} "installation" heißt: Android hat
 *   übernommen. Läuft die App danach weiter, wurde NICHT installiert (abgelehnt oder
 *   abgebrochen) — nach einem echten Update startet sie neu.
 */
export async function starteUpdate(fassung, aufAnteil) {
  let intent = null;
  // eslint-disable-next-line global-require
  try { intent = require("expo-intent-launcher"); } catch { /* Zusatz fehlt */ }
  const fs = dateiSystem();
  if (!intent?.startActivityAsync || !fs?.createDownloadResumable) {
    await imBrowserLaden(fassung.url);
    return { weg: "browser" };
  }

  const ziel = `${fs.cacheDirectory}GHGFlix-${fassung.version || "update"}.apk`;
  const vorhanden = await fs.getInfoAsync(ziel).catch(() => null);
  // Schon vollständig geladen (Installation abgebrochen)? Nicht noch einmal laden.
  if (!(fassung.bytes > 0 && vorhanden?.exists && vorhanden.size === fassung.bytes)) {
    aufAnteil?.(null);
    const lauf = fs.createDownloadResumable(fassung.url, ziel, {}, ({ totalBytesWritten: da, totalBytesExpectedToWrite: alles }) => {
      const gesamt = alles > 0 ? alles : fassung.bytes;
      aufAnteil?.(gesamt > 0 ? Math.min(1, da / gesamt) : null);
    });
    const r = await lauf.downloadAsync();
    if (r?.status !== 200) {
      await fs.deleteAsync(ziel, { idempotent: true }).catch(() => {});
      throw new Error(r?.status ? `Der Download wurde abgelehnt (${r.status}).` : "Der Download wurde unterbrochen.");
    }
  }
  aufAnteil?.(1);
  await intent.startActivityAsync("android.intent.action.INSTALL_PACKAGE", {
    data: await fs.getContentUriAsync(ziel),
    flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
    type: "application/vnd.android.package-archive",
  });
  return { weg: "installation" };
}

/** Android den Download überlassen — klappt auch ohne nativen Zusatz. */
export async function imBrowserLaden(url) {
  // eslint-disable-next-line global-require
  const { Linking } = require("react-native");
  await Linking.openURL(url);
}
