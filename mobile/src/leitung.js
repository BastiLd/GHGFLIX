/**
 * Verbindung einschätzen: WLAN oder mobile Daten, und wie schnell.
 * Grundlage für „Qualität: Automatisch" (Regeln in shared/quality.js).
 */
import { measureBandwidth } from "../../shared/quality.js";

/** @returns {Promise<boolean>} true, wenn das Handy gerade mobile Daten benutzt */
export async function mobileDaten() {
  try {
    // eslint-disable-next-line global-require
    const Network = require("expo-network");
    return String((await Network.getNetworkStateAsync())?.type).toUpperCase() === "CELLULAR";
  } catch { return false; } // unbekannt = wie WLAN behandeln, gemessen wird ohnehin
}

let zuletzt = null; // { schluessel, kbps, um }

/**
 * Leitung zum Server messen. Ein Ergebnis gilt zehn Minuten, damit nicht jede
 * Folge erst messen muss.
 * @returns {Promise<number|null>} kbit/s; null, wenn der Server es nicht anbietet
 */
export async function leitungMessen({ base, token = "", profil = 0, mobil = false, hoechstalter = 600000 }) {
  const schluessel = `${base}|${mobil}`;
  if (zuletzt?.schluessel === schluessel && Date.now() - zuletzt.um < hoechstalter) return zuletzt.kbps;
  const abbruch = new AbortController();
  const zeit = setTimeout(() => abbruch.abort(), 2500);
  let unbekannt = false;
  const kbps = await measureBandwidth(async (kb) => {
    const r = await fetch(`${base}/api/messung?kb=${kb}&profile=${profil}${token ? `&token=${encodeURIComponent(token)}` : ""}`, { signal: abbruch.signal });
    if (!r.ok) { unbekannt = true; throw new Error(String(r.status)); }
    // blob() bleibt im nativen Speicher; arrayBuffer() ginge als Base64 durch die Brücke.
    const daten = await r.blob();
    daten?.close?.();
  });
  clearTimeout(zeit);
  // Abgebrochen heißt: selbst die kleine Probe kam nicht durch → sehr langsam. Gemerkt wird
  // das nicht, sonst begänne nach einem Funkloch alles zehn Minuten lang in der kleinsten Stufe.
  if (kbps === null && !unbekannt && abbruch.signal.aborted) { zuletzt = null; return 200; }
  zuletzt = { schluessel, kbps, um: Date.now() };
  return kbps;
}
