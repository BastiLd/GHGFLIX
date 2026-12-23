/**
 * ══════════════════════════════════════════════════════════════════════════
 *  EINSTELLUNGEN
 * ══════════════════════════════════════════════════════════════════════════
 *
 * Alles, was sich einstellen lässt, an einem Ort — samt Standardwerten und
 * dauerhafter Speicherung. Die Werte überleben das Schließen der App und
 * gelten geräteweit (ein Fernseher braucht andere Untertitelgrößen als ein
 * Handy, deshalb bewusst NICHT über die Cloud abgeglichen).
 *
 * Die Beschreibungen hier werden direkt in der Oberfläche angezeigt. Sie
 * stehen absichtlich neben den Werten und nicht in der Ansicht: So bleibt
 * beim Hinzufügen einer Einstellung nichts vergessen.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { istTVProdukt } from "./produkt.js";
import { legacySubtitle, normalizeGestures, normalizeSubtitle } from "../../shared/player-settings.js";
import { normalizeQuality } from "../../shared/quality.js";
import { normalizeDesign } from "../../shared/design.js";
import { rememberSeason } from "../../shared/seasons.js";
import { findTrack, rememberTracks, sameLanguage } from "../../shared/tracks.js";
import { setzeDesign } from "./stile.js";

const SCHLUESSEL = "ghgflix.einstellungen";

/** Standardwerte — bewusst so gewählt, dass sie am Fernseher gut aussehen. */
export const STANDARD = {
  /* ── Wiedergabe ──────────────────────────────────────────────────── */
  sprungVor: 30,               // Sekunden
  sprungZurueck: 10,
  tempo: 1,
  autoNaechste: true,          // nächste Folge von selbst starten
  /* Sekunden VOR dem Ende. Früher stand hier „ab 95 %“: Bei 45 Minuten fehlten
     damit gut zwei Minuten — jede Folge wirkte abgeschnitten. Standard ist jetzt
     das echte Ende; wer den Abspann nicht mag, stellt es bewusst ein. */
  naechsteVorher: 0,
  introAutomatisch: false,     // bekanntes Intro ohne Nachfrage überspringen
  /* Videoqualität, getrennt nach Verbindung: "auto" oder eine feste Stufe */
  qualitaet: "auto",
  qualitaetMobil: "auto",
  querformat: false,           // Handy: Video im Querformat öffnen (merkt sich der Player)
  fortsetzenAb: 30,            // erst ab dieser Position wieder aufnehmen
  bildmodus: "contain",        // contain | cover | fill
  tonSprache: "",              // bevorzugte Tonspur-Sprache, "" = automatisch

  /* ── Untertitel ──────────────────────────────────────────────────── */
  utSprache: "",               // bevorzugte Sprache, "" = aus
  utAn: false,                 // beim Start einschalten
  utGroesse: 1,                // Faktor 0.7 – 2.0
  utFarbe: "#ffffff",
  utHintergrund: 0.55,         // Deckkraft des Kastens hinter dem Text
  utPosition: 0.08,            // Abstand vom unteren Rand, Anteil der Höhe
  utVersatz: 0,                // Sekunden, falls sie zu früh oder spät kommen
  utRand: true,                // schwarze Kontur um die Schrift

  /* ── Oberfläche ──────────────────────────────────────────────────── */
  leisteAus: 5,                // Sekunden bis die Bedienleiste verschwindet
  updatePruefen: true,         // nach neuer App-Fassung sehen (app-update.js)
  design: null,                // siehe shared/design.js
};

const QUALITAET = {
  werte: ["auto", "original", "high", "medium", "low", "mini", "minimal"],
  anzeige: (v) => ({ auto: "Automatisch", original: "Original", high: "1080p", medium: "720p", low: "480p", mini: "360p", minimal: "240p" }[v]),
};

/** Auswahlmöglichkeiten und Beschreibungen für die Einstellungsseite. */
export const FELDER = [
  {
    gruppe: "Wiedergabe",
    eintraege: [
      { name: "qualitaet", titel: istTVProdukt ? "Videoqualität" : "Videoqualität im WLAN", ...QUALITAET,
        hinweis: "„Automatisch“ misst die Verbindung und passt sich beim Schauen an. Umschalten geht auch direkt im Player." },
      { name: "qualitaetMobil", titel: "Videoqualität mit mobilen Daten", ...QUALITAET,
        hinweis: "480p braucht etwa 1 GB pro Stunde, 240p rund 200 MB." },
      { name: "sprungZurueck", titel: "Sprung zurück", einheit: "Sek",
        werte: [5, 10, 15, 30], hinweis: "Wie weit die Taste ⏪ zurückspringt." },
      { name: "sprungVor", titel: "Sprung vor", einheit: "Sek",
        werte: [10, 15, 30, 60, 90], hinweis: "Wie weit die Taste ⏩ vorspringt." },
      { name: "tempo", titel: "Geschwindigkeit",
        werte: [0.75, 1, 1.25, 1.5, 2], anzeige: (v) => (v === 1 ? "Normal" : v + "×"),
        hinweis: "Gilt ab der nächsten Wiedergabe." },
      { name: "autoNaechste", titel: "Nächste Folge automatisch",
        werte: [true, false], anzeige: (v) => (v ? "An" : "Aus"),
        hinweis: "Startet die nächste Folge, sobald eine ganz zu Ende ist. Vorher erscheint eine Karte zum Abbrechen." },
      { name: "naechsteVorher", titel: "Abspann überspringen",
        werte: [0, 15, 30, 60, 90], anzeige: (v) => (v === 0 ? "Nein" : `Letzte ${v} Sek`),
        hinweis: "Startet die nächste Folge schon so viel früher. Bei „Nein“ läuft jede Folge ganz zu Ende." },
      { name: "introAutomatisch", titel: "Intro automatisch überspringen",
        werte: [true, false], anzeige: (v) => (v ? "An" : "Aus"),
        hinweis: "Nur bei Folgen mit bekanntem Intro. Sonst erscheint ein Knopf „Intro überspringen“." },
      { name: "bildmodus", titel: "Bildanpassung",
        werte: ["contain", "cover", "fill"],
        anzeige: (v) => ({ contain: "Einpassen", cover: "Füllen", fill: "Verzerren" }[v]),
        hinweis: "„Einpassen“ zeigt das ganze Bild. „Füllen“ beseitigt schwarze Balken, schneidet dafür etwas ab." },
      { name: "fortsetzenAb", titel: "Fortsetzen ab", einheit: "Sek",
        werte: [10, 30, 60, 120],
        hinweis: "Erst ab dieser Position wird beim nächsten Mal fortgesetzt." },
    ],
  },
  {
    gruppe: "Untertitel",
    eintraege: [
      { name: "utAn", titel: "Beim Start einschalten",
        werte: [true, false], anzeige: (v) => (v ? "An" : "Aus"),
        hinweis: "Wählt beim Abspielen gleich die bevorzugte Sprache." },
      { name: "utSprache", titel: "Bevorzugte Sprache",
        werte: ["", "ger", "eng", "fre", "spa", "ita"],
        anzeige: (v) => ({ "": "Automatisch", ger: "Deutsch", eng: "Englisch", fre: "Französisch", spa: "Spanisch", ita: "Italienisch" }[v]),
        hinweis: "Wird bevorzugt gewählt, wenn die Datei sie anbietet." },
      { name: "utGroesse", titel: "Schriftgröße",
        werte: [0.7, 0.85, 1, 1.25, 1.5, 2],
        anzeige: (v) => ({ 0.7: "Sehr klein", 0.85: "Klein", 1: "Normal", 1.25: "Groß", 1.5: "Sehr groß", 2: "Riesig" }[v] || v + "×"),
        hinweis: "Am Fernseher aus drei Metern ist „Groß“ meist angenehmer." },
      { name: "utFarbe", titel: "Schriftfarbe",
        werte: ["#ffffff", "#f5e663", "#7fe07f", "#8fc9ff", "#ffffff"],
        anzeige: (v) => ({ "#ffffff": "Weiß", "#f5e663": "Gelb", "#7fe07f": "Grün", "#8fc9ff": "Blau" }[v] || v),
        hinweis: "Gelb hebt sich auf hellen Bildern oft besser ab." },
      { name: "utHintergrund", titel: "Hintergrundkasten",
        werte: [0, 0.35, 0.55, 0.8, 1],
        anzeige: (v) => (v === 0 ? "Aus" : Math.round(v * 100) + " %"),
        hinweis: "Dunkler Kasten hinter dem Text — hilft bei unruhigen Bildern." },
      { name: "utRand", titel: "Schwarze Kontur",
        werte: [true, false], anzeige: (v) => (v ? "An" : "Aus"),
        hinweis: "Umrandet die Schrift, damit sie überall lesbar bleibt." },
      { name: "utPosition", titel: "Höhe über dem Rand",
        werte: [0.03, 0.08, 0.14, 0.22],
        anzeige: (v) => Math.round(v * 100) + " %",
        hinweis: "Höher setzen, falls der Fernseher unten etwas abschneidet." },
      { name: "utVersatz", titel: "Zeitversatz", einheit: "Sek",
        werte: [-3, -2, -1, -0.5, 0, 0.5, 1, 2, 3],
        anzeige: (v) => (v === 0 ? "Passt" : (v > 0 ? "+" : "") + v + " Sek"),
        hinweis: "Nur nötig, wenn die Untertitel zu früh oder zu spät kommen." },
    ],
  },
  {
    gruppe: "Bedienung",
    eintraege: [
      { name: "leisteAus", titel: "Bedienleiste ausblenden nach", einheit: "Sek",
        werte: [3, 5, 8, 15, 0],
        anzeige: (v) => (v === 0 ? "Nie" : v + " Sek"),
        hinweis: "Wie lange die Knöpfe sichtbar bleiben, wenn nichts gedrückt wird." },
      { name: "updatePruefen", titel: "Nach Updates sehen",
        werte: [true, false], anzeige: (v) => (v ? "An" : "Aus"),
        hinweis: "Fragt deinen Server und GitHub höchstens alle sechs Stunden nach einer neueren Fassung." },
    ],
  },
].map((gruppe) => ({ ...gruppe, eintraege: gruppe.eintraege.filter((e) => !istTVProdukt || e.name !== "qualitaetMobil") }));

/* ── Laden und Speichern ────────────────────────────────────────────────── */

let zwischenspeicher = null;

/** Alles Gespeicherte prüfen: Eine kaputte Einstellung darf nie die App lahmlegen. */
function pruefen(roh) {
  const e = { ...STANDARD, ...(roh && typeof roh === "object" ? roh : {}) };
  delete e.autoNaechsteAb; // alte 95-%-Regel, siehe naechsteVorher
  e.subtitleStyle = roh?.subtitleStyle ? normalizeSubtitle(roh.subtitleStyle) : legacySubtitle(e);
  e.gestures = normalizeGestures(e.gestures);
  e.design = normalizeDesign(e.design);
  e.qualitaet = normalizeQuality(e.qualitaet);
  e.qualitaetMobil = normalizeQuality(e.qualitaetMobil);
  return e;
}

export async function laden() {
  if (zwischenspeicher) return zwischenspeicher;
  let roh = null;
  try { roh = JSON.parse((await AsyncStorage.getItem(SCHLUESSEL)) || "null"); } catch { /* leer oder unlesbar */ }
  zwischenspeicher = pruefen(roh);
  setzeDesign(zwischenspeicher.design);
  return zwischenspeicher;
}

export async function sichern(neu) {
  zwischenspeicher = pruefen(neu);
  setzeDesign(zwischenspeicher.design);
  try {
    await AsyncStorage.setItem(SCHLUESSEL, JSON.stringify(zwischenspeicher));
  } catch { /* voller Speicher — dann gilt es wenigstens für diese Sitzung */ }
  return zwischenspeicher;
}

/* ── Zuletzt gewählte Staffel je Serie ──────────────────────────────────────
   Pro Server und Profil, damit sich Familienmitglieder nicht in die Quere kommen. */
const staffelSchluessel = (server, profil) => `ghgflix.staffeln.${server || "server"}.${profil || 0}`;
export async function staffelLaden(server, profil, serie) {
  try { return JSON.parse((await AsyncStorage.getItem(staffelSchluessel(server, profil))) || "{}")[String(serie)] ?? null; } catch { return null; }
}
export async function staffelMerken(server, profil, serie, staffel) {
  const k = staffelSchluessel(server, profil);
  try { await AsyncStorage.setItem(k, JSON.stringify(rememberSeason(JSON.parse((await AsyncStorage.getItem(k)) || "{}"), serie, staffel, Date.now()))); } catch { /* nicht schlimm */ }
}

/* ── Ton, Untertitel, Tempo und Bild je Serie ───────────────────────────────
   Was man in einer Folge umstellt, gilt auch für die nächsten. Tempo und Bild nur, bis
   die App beendet wird: Dafür gibt es dauerhafte Vorgaben in den Einstellungen. */
const spurenSchluessel = (server, profil) => `ghgflix.spuren.${server || "server"}.${profil || 0}`;
export async function spurwahlLaden(server, profil, titel) {
  try { return JSON.parse((await AsyncStorage.getItem(spurenSchluessel(server, profil))) || "{}")[titel] ?? {}; } catch { return {}; }
}
export async function spurwahlMerken(server, profil, titel, teil) {
  const k = spurenSchluessel(server, profil);
  try { await AsyncStorage.setItem(k, JSON.stringify(rememberTracks(JSON.parse((await AsyncStorage.getItem(k)) || "{}"), titel, teil, Date.now()))); } catch { /* nicht schlimm */ }
}
const bisZumBeenden = new Map();
export const sitzungswahl = (titel) => bisZumBeenden.get(titel) ?? {};
export const sitzungswahlMerken = (titel, teil) => { bisZumBeenden.set(titel, { ...bisZumBeenden.get(titel), ...teil }); };

/** Der zuletzt geladene Stand, ohne Warten (für den Player). */
export const jetzt = () => zwischenspeicher || STANDARD;

/* ── Spurauswahl nach Vorlieben ─────────────────────────────────────────── */

/**
 * Passende Tonspur wählen.
 *
 * Reihenfolge: gewünschte Sprache → als Standard markierte → erste.
 * Das entspricht dem, was Plex und Jellyfin tun, und trifft in der Praxis
 * fast immer das Richtige.
 */
export function waehleTon(spuren, wunschSprache, gemerkt) {
  if (!spuren?.length) return null;
  const wieZuletzt = findTrack(spuren, gemerkt); // in dieser Serie schon einmal gewählt
  if (wieZuletzt) return wieZuletzt;
  if (wunschSprache) {
    const t = spuren.find((s) => passtSprache(s.sprache, wunschSprache));
    if (t) return t;
  }
  return spuren.find((s) => s.standard) || spuren[0];
}

/**
 * Passenden Untertitel wählen.
 *
 * Bild-Untertitel (PGS/VOBSUB) werden übersprungen — sie enthalten keinen
 * Text und ließen sich nur durch Einbrennen anzeigen.
 */
export function waehleUntertitel(spuren, wunschSprache, an, gemerkt) {
  if (!spuren?.length) return null;
  const brauchbar = spuren.filter((s) => s.text && !s.bild);
  const wieZuletzt = findTrack(brauchbar, gemerkt); // null = in dieser Serie ausgeschaltet
  if (wieZuletzt !== undefined) return wieZuletzt;
  if (!an || !brauchbar.length) return null;
  if (wunschSprache) {
    const genau = brauchbar.find((s) => passtSprache(s.sprache, wunschSprache) && !s.erzwungen);
    if (genau) return genau;
    const auchErzwungen = brauchbar.find((s) => passtSprache(s.sprache, wunschSprache));
    if (auchErzwungen) return auchErzwungen;
    return null;   // Wunschsprache gewünscht, aber nicht vorhanden -> lieber aus
  }
  return brauchbar.find((s) => s.standard && !s.erzwungen) || brauchbar[0];
}

/** "ger" und "de" und "deu" meinen dasselbe. */
export const passtSprache = sameLanguage;
