/**
 * Farben und Stile für Handy und Fernseher.
 *
 * Die Werte stammen aus der Desktop-App (tailwind.config: ghg-bg, ghg-bg2,
 * ghg-surface, ghg-line, ghg-red, ghg-text, ghg-muted), damit alle drei
 * Oberflächen wirklich gleich aussehen und nicht nur ungefähr.
 *
 * MASSE UND FERNSEHER
 * Ein Fernseher steht drei Meter weg, ein Handy 30 cm. Deshalb skaliert die
 * Datei die wichtigsten Größen über `gross`: im eigenen TV-Produkt werden
 * Kacheln, Schriften und Abstände größer. Die Fensterbreite entscheidet
 * nicht mehr darüber, welches Produkt angezeigt wird.
 */
import { Dimensions, StyleSheet } from "react-native";
import { istTVProdukt } from "./produkt.js";
import { BRAND, normalizeDesign, themeColors } from "../../shared/design.js";

const fenster = Dimensions.get("window");
/** Ausschließlich der separate TV-Build verwendet die Fernseh-Maße. */
export const gross = istTVProdukt;

/**
 * Läuft die App auf einem Fernseher?
 *
 * Seit der Trennung entscheidet die Build-Variante. Ein breites Tablet oder
 * ein gedrehtes Handy darf nicht versehentlich in die TV-Bedienung wechseln.
 */
export const istTV = istTVProdukt;

/**
 * Schmales Gerät (Handy im Hochformat).
 *
 * WICHTIG FÜR DIE NAVIGATION: Die Seitenleiste war früher auch hier fest
 * 190 Punkte breit. Auf einem Handy mit rund 390 Punkten Breite ist das die
 * HALBE Anzeige — der Inhalt daneben wurde so schmal, dass Überschriften
 * mitten im Wort umbrachen („Weitersch auen", „Serv er wech seln"). Deshalb
 * bekommt ein schmales Gerät die Navigation unten, wie bei Netflix.
 */
export const istHandy = !istTV;

/* ══ Gestaltung ══════════════════════════════════════════════════════════
 * Theme, Akzentfarbe, Kachelgröße, Ecken und Schriftgröße sind einstellbar
 * (Einstellungen → Design). C, M und st bleiben dafür DIESELBEN Objekte und
 * werden bei einer Änderung neu befüllt: Alle Ansichten lesen sie beim Zeichnen,
 * die App zeichnet nach einem Wechsel einmal komplett neu.
 *
 * REGEL: C/M/st nie beim Laden eines Moduls in eigene Konstanten kopieren.
 *
 * C.marke ist das feste GHG-Rot der Wortmarke. C.red ist die Akzentfarbe — beim
 * Standard-Theme identisch, sonst die gewählte. */
const GRUND = {
  bg: "#0b0b0f", bg2: "#14141a", surface: "#1c1c24", surface2: "#24242e",
  elevated: "#2a2a36", line: "#2e2e38", text: "#f2f2f5", muted: "#9a9aa8",
};
export const C = {};
/** Maße, die zwischen Handy und Fernseher wechseln. */
export const M = {};
export let D = normalizeDesign(null);
/** Schriftgröße mit dem Faktor aus den Einstellungen. */
export const F = (n) => Math.round(n * D.textScale * 10) / 10;
/** Eckenradius: eckig ≈ ein Viertel, rund ≈ das Anderthalbfache. */
export const R = (n) => Math.round(n * ({ eckig: 0.25, rund: 1.6 }[D.corners] ?? 1));
/** Akzentfarbe durchscheinend, z. B. für ausgewählte Einträge. */
export const akzent = (deckkraft) => C.red + Math.round(deckkraft * 255).toString(16).padStart(2, "0");

function befuelleFarbenUndMasse() {
  const t = themeColors(D, GRUND);
  Object.assign(C, {
    bg: t.bg, bg2: t.bg2, surface: t.surface, surface2: t.surface2, line: t.line,
    red: t.accent, redDunkel: t.accentDark, redHell: t.accentBright,
    text: t.text, muted: t.muted, weiss: "#ffffff", marke: BRAND.red,
  });
  const k = { klein: 0.78, gross: 1.35 }[D.cardSize] ?? 1, z = (n) => Math.round(n * k);
  Object.assign(M, {
    posterB: z(gross ? 124 : 108),
    posterH: z(gross ? 186 : 162),
    breitB: z(gross ? 220 : 192),
    breitH: z(gross ? 124 : 108),
    rand: gross ? 22 : 16,
    luecke: gross ? 12 : 10,
    heroH: gross ? Math.min(260, Math.max(200, fenster.height * .36)) : 274,
    navBreit: gross ? 230 : 190,
    navSchmal: gross ? 76 : 64,
    titel: F(gross ? 28 : 23),
    reiheTitel: F(gross ? 19 : 16),
    kachelTitel: F(gross ? 14 : 12),
    klein: F(gross ? 12 : 11),
  });
}

const baueStile = () => StyleSheet.create({
  /* ── Grundgerüst ───────────────────────────────────────────────────── */
  wurzel: { flex: 1, backgroundColor: C.bg, flexDirection: "row" },
  /* Am Handy liegt die Navigation unten, der Inhalt also DARÜBER statt
     daneben — deshalb die Spaltenrichtung. */
  wurzelHandy: { flex: 1, backgroundColor: C.bg, flexDirection: "column" },
  inhalt: { flex: 1 },

  /* ── Untere Navigationsleiste (Handy, wie bei Netflix) ─────────────── */
  unten: {
    flexDirection: "row",
    backgroundColor: C.bg2,
    borderTopWidth: 1,
    borderTopColor: C.line,
    paddingTop: 7,
    // Der äußere SafeAreaView berücksichtigt den tatsächlichen Gestenbereich.
    paddingBottom: 8,
  },
  untenEintrag: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: 4, minHeight: 44 },
  untenSymbol: { fontSize: F(21), lineHeight: 25, marginBottom: 3 },
  untenText: { fontSize: F(10), fontWeight: "600", letterSpacing: 0.2 },
  /* Der Zähler sitzt als kleine Blase am Symbol — für „Filme 65" ist unten
     kein Platz, und als eigene Zeile würde er die Leiste zu hoch machen. */
  untenBlase: {
    position: "absolute", top: -3, right: -12, minWidth: 16, height: 16, borderRadius: 8,
    backgroundColor: C.red, alignItems: "center", justifyContent: "center", paddingHorizontal: 3,
  },
  untenBlaseText: { color: C.weiss, fontSize: F(9), fontWeight: "900" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: C.bg },
  reihe: { flexDirection: "row", alignItems: "center" },
  reiheZwischen: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },

  /* ── Seitenleiste (wie in der Desktop-App) ─────────────────────────── */
  nav: {
    backgroundColor: C.bg2,
    borderRightWidth: 1,
    borderRightColor: C.line,
    paddingTop: gross ? 28 : 18,
    paddingBottom: 12,
  },
  navMarke: {
    color: C.marke,
    fontWeight: "900",
    fontSize: F(gross ? 24 : 19),
    letterSpacing: 0.3,
    paddingHorizontal: gross ? 20 : 14,
    marginBottom: gross ? 26 : 18,
  },
  navMarkeKurz: {
    color: C.marke, fontWeight: "900", fontSize: F(gross ? 24 : 19),
    textAlign: "center", marginBottom: gross ? 26 : 18,
  },
  navEintrag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: gross ? 12 : 8,
    marginBottom: 4,
    paddingHorizontal: gross ? 14 : 10,
    paddingVertical: gross ? 13 : 10,
    borderRadius: R(10),
    borderWidth: 2,
    borderColor: "transparent",
  },
  navEintragAktiv: {
    backgroundColor: akzent(0.15),
    borderColor: akzent(0.35),
  },
  navEintragFokus: {
    backgroundColor: C.surface2,
    borderColor: C.weiss,
  },
  navSymbol: { fontSize: F(gross ? 21 : 17), width: gross ? 26 : 22, textAlign: "center" },
  navText: { color: C.muted, fontSize: F(istTV ? 14 : gross ? 16 : 13.5), fontWeight: "600", flex: 1 },
  navTextAktiv: { color: C.red },
  navTextFokus: { color: C.text },
  navZahl: {
    color: C.muted, fontSize: F(gross ? 12 : 10), backgroundColor: C.surface2,
    borderRadius: 20, paddingHorizontal: 7, paddingVertical: 2, overflow: "hidden",
  },
  navFuss: { paddingHorizontal: gross ? 20 : 14, paddingTop: 8 },
  navVersion: { color: "#6e6e7e", fontSize: F(gross ? 11 : 9.5), letterSpacing: 0.4 },

  /* ── Kopfbild ──────────────────────────────────────────────────────── */
  hero: { height: M.heroH, position: "relative" },
  heroBild: { width: "100%", height: M.heroH, backgroundColor: C.bg2 },
  heroText: { position: "absolute", left: M.rand, right: M.rand, bottom: gross ? 25 : 22 },
  heroTitel: {
    color: C.text, fontSize: F(gross ? 32 : 26), fontWeight: "800",
    textShadowColor: "#000", textShadowRadius: 10, marginBottom: 4,
  },
  heroMeta: { color: "#e0c9cb", fontSize: F(gross ? 12 : 11), fontWeight: "600", marginBottom: 6 },
  heroBeschreibung: {
    color: "#d8d8e2", fontSize: F(gross ? 14 : 12), lineHeight: F(gross ? 19 : 17),
    maxWidth: gross ? 560 : undefined,
  },
  heroKnopfReihe: { flexDirection: "row", gap: 8, marginTop: 10 },

  /* ── Knöpfe ────────────────────────────────────────────────────────── */
  knopf: {
    backgroundColor: C.surface2,
    borderRadius: R(7),
    paddingHorizontal: gross ? 14 : 12,
    paddingVertical: 6,
    borderWidth: 2,
    borderColor: "transparent",
    minHeight: gross ? 36 : 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  knopfHaupt: { backgroundColor: C.red },
  knopfText: { color: C.text, fontWeight: "700", fontSize: F(gross ? 14 : 13) },
  knopfTextHaupt: { color: C.weiss },

  /* ── DIE MARKIERUNG ────────────────────────────────────────────────────
     Ein Rahmen allein ist auf drei Meter zu wenig. Deshalb: kräftiger
     weißer Rahmen und leichte Aufhellung. Androids Elevation erzeugt bei
     transparenten Knöpfen störende Schatten innerhalb des Textes; deshalb
     bleibt die Markierung flach. Die Rahmenbreite ist IMMER vorhanden (nur
     transparent), sonst würde beim Auswählen die ganze Reihe verrutschen. */
  fokus: {
    borderColor: C.weiss,
    backgroundColor: "#ffffff1f",
  },

  /* ── Kacheln ───────────────────────────────────────────────────────── */
  kachel: {
    borderWidth: 2,
    borderColor: "transparent",
    borderRadius: R(14),
    padding: 2,
  },
  kachelFokus: {
    borderColor: C.weiss,
    backgroundColor: "#ffffff1a",
    transform: [{ scale: 1.015 }],
  },
  poster: { width: M.posterB, height: M.posterH, borderRadius: R(10), backgroundColor: C.surface },
  breitBild: { width: M.breitB, height: M.breitH, borderRadius: R(10), backgroundColor: C.surface },
  kachelTitel: {
    color: C.text, fontSize: M.kachelTitel, fontWeight: "600",
    marginTop: 6, lineHeight: M.kachelTitel + 3,
  },
  kachelUnter: { color: C.muted, fontSize: M.klein, marginTop: 1 },

  /* ── Abzeichen auf Kacheln ─────────────────────────────────────────── */
  abzeichenNeu: {
    position: "absolute", left: 6, top: 6, backgroundColor: C.red,
    borderRadius: R(5), paddingHorizontal: 6, paddingVertical: 2,
  },
  abzeichenNote: {
    position: "absolute", right: 6, top: 6, backgroundColor: "#000000cc",
    borderRadius: R(5), paddingHorizontal: 6, paddingVertical: 2,
  },
  abzeichenGesehen: {
    position: "absolute", right: 6, bottom: 6, width: gross ? 24 : 21, height: gross ? 24 : 21, borderRadius: 12,
    backgroundColor: "#000000cc", alignItems: "center", justifyContent: "center",
  },
  abzeichenText: { color: C.weiss, fontSize: F(gross ? 11 : 9), fontWeight: "800" },
  fortschrittBg: {
    position: "absolute", left: 0, right: 0, bottom: 0, height: 4,
    backgroundColor: "#00000099", borderBottomLeftRadius: 10, borderBottomRightRadius: 10,
  },
  fortschrittFg: { height: 4, backgroundColor: C.red },
  spielPunkt: {
    position: "absolute", right: 8, top: 8, width: gross ? 36 : 30,
    height: gross ? 36 : 30, borderRadius: 18, backgroundColor: "#000000bb",
    alignItems: "center", justifyContent: "center",
  },

  /* ── Reihen ────────────────────────────────────────────────────────── */
  reihenTitel: {
    color: C.text, fontSize: M.reiheTitel, fontWeight: "800",
    paddingHorizontal: M.rand, marginTop: gross ? 20 : 16, marginBottom: 7,
  },

  /* ── Text ──────────────────────────────────────────────────────────── */
  h1: { color: C.text, fontSize: M.titel, fontWeight: "900" },
  h2: { color: C.text, fontSize: F(gross ? 18 : 15), fontWeight: "700" },
  fliess: { color: "#cfcfda", fontSize: F(gross ? 14 : 13), lineHeight: F(gross ? 20 : 19) },
  gedaempft: { color: "#a9abba", fontSize: F(gross ? 13 : 12) },

  /* ── Eingabefelder ─────────────────────────────────────────────────── */
  feld: {
    backgroundColor: C.surface,
    borderWidth: 2,
    borderColor: C.line,
    borderRadius: R(10),
    color: C.text,
    paddingHorizontal: 14,
    paddingVertical: gross ? 14 : 11,
    fontSize: F(gross ? 16 : 14),
  },
  feldFokus: { borderColor: C.weiss, backgroundColor: C.surface2 },

  /* ── Karten / Flächen ──────────────────────────────────────────────── */
  karte: {
    backgroundColor: C.bg2,
    borderWidth: 1,
    borderColor: C.line,
    borderRadius: R(14),
    padding: gross ? 22 : 16,
  },

  /* ── Player ────────────────────────────────────────────────────────── */
  playerWurzel: { flex: 1, backgroundColor: "#000" },
  playerKopf: {
    position: "absolute", top: 0, left: 0, right: 0,
    paddingHorizontal: M.rand, paddingTop: gross ? 20 : 16, paddingBottom: 12,
    backgroundColor: "#00000099",
    flexDirection: "row", alignItems: "flex-start", gap: 14,
  },
  playerFuss: {
    position: "absolute", left: 0, right: 0, bottom: 0,
    paddingHorizontal: M.rand, paddingBottom: gross ? 22 : 16, paddingTop: 10,
    backgroundColor: "#000000aa",
  },
  balkenSpur: {
    height: 6, borderRadius: 3, backgroundColor: "#ffffff33", width: "100%",
    overflow: "visible", justifyContent: "center",
  },
  balkenVoll: { height: 6, borderRadius: 3, backgroundColor: C.red, position: "absolute", left: 0 },
  balkenPuffer: { height: 6, borderRadius: 3, backgroundColor: "#ffffff44", position: "absolute", left: 0 },
  balkenGriff: {
    position: "absolute", width: gross ? 20 : 16, height: gross ? 20 : 16,
    borderRadius: 10, backgroundColor: C.weiss, marginLeft: gross ? -10 : -8,
  },
  balkenRahmen: {
    flexDirection: "row", alignItems: "center", gap: 14,
    borderWidth: 2, borderColor: "transparent", borderRadius: R(12),
    paddingHorizontal: 8, paddingVertical: 8,
  },
  playerZeit: { color: C.weiss, fontSize: F(gross ? 15 : 12), fontVariant: ["tabular-nums"], minWidth: gross ? 74 : 54 },
  playerKnopfReihe: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 6 },
  rundKnopf: {
    minWidth: 40, height: 40, borderRadius: R(7),
    backgroundColor: "#ffffff0c", alignItems: "center", justifyContent: "center",
    paddingHorizontal: 9, borderWidth: 2, borderColor: "transparent",
    flexDirection: "row", gap: 6,
  },
  rundKnopfHaupt: { backgroundColor: C.red },
  rundKnopfText: { color: C.weiss, fontWeight: "600", fontSize: F(12) },
  playerTitel: { color: C.weiss, fontSize: F(gross ? 19 : 15), fontWeight: "700" },
  playerUnter: { color: "#c9c9d6", fontSize: F(gross ? 12 : 11), marginTop: 2 },

  /* ── Dialog ────────────────────────────────────────────────────────── */
  dialogHinter: {
    position: "absolute", left: 0, right: 0, top: 0, bottom: 0,
    backgroundColor: "#000000d9", alignItems: "center", justifyContent: "center",
    padding: M.rand,
  },
  dialogKasten: {
    backgroundColor: C.bg2, borderRadius: R(16), borderWidth: 1, borderColor: C.line,
    padding: gross ? 20 : 16, width: "100%", maxWidth: gross ? 500 : 440, maxHeight: "86%",
  },

  /* ── Sonstiges ─────────────────────────────────────────────────────── */
  marke: { color: C.marke, fontWeight: "900", fontSize: F(gross ? 30 : 22), letterSpacing: 0.5 },
  trenner: { height: 1, backgroundColor: C.line, marginVertical: gross ? 18 : 12 },
  hinweis: {
    backgroundColor: akzent(0.13), borderWidth: 1, borderColor: akzent(0.33),
    borderRadius: R(10), padding: 12,
  },
});

export const st = {};
const hoerer = new Set();
/** Neues Design anwenden. Rückgabe: ob sich sichtbar etwas geändert hat. */
export function setzeDesign(design) {
  const neu = normalizeDesign(design);
  if (Object.keys(st).length && JSON.stringify(neu) === JSON.stringify(D)) return false;
  D = neu;
  befuelleFarbenUndMasse();
  Object.assign(st, baueStile());
  for (const fn of hoerer) fn();
  return true;
}
/** Beim Designwechsel neu zeichnen. */
export function beiDesignWechsel(fn) { hoerer.add(fn); return () => { hoerer.delete(fn); }; }
setzeDesign(null);
