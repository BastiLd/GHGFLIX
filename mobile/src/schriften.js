/**
 * Schriften, die auf diesem Gerät installiert sind — für die Untertitel.
 *
 *   Android, APK ab 3.8.0   liest die Schriftdateien des Geräts (InstalledFonts.kt)
 *   Android, ältere APK     die Schriftfamilien, die jedes Android kennt
 *   iPhone/iPad             die fest eingebauten iOS-Schriften
 *
 * Gespeichert wird "font:<Name>". Gibt es die Schrift auf einem Gerät nicht (mehr),
 * gilt dort die Standardschrift — die Einstellung bleibt trotzdem erhalten.
 */
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import { deviceFontName, isDeviceFont } from "../../shared/player-settings.js";
import { playerDevice } from "./player-device.js";

const ANDROID = { "Schmal": "sans-serif-condensed", "Leicht": "sans-serif-light", "Halbfett": "sans-serif-medium", "Kapitälchen": "sans-serif-smallcaps", "Handschrift": "cursive", "Locker": "casual", "Schreibmaschine": "serif-monospace" };
const IOS = ["American Typewriter", "Arial", "Avenir", "Avenir Next", "Baskerville", "Bradley Hand", "Chalkboard SE", "Charter", "Cochin", "Copperplate", "Courier New", "Didot", "DIN Alternate", "Futura", "Georgia", "Gill Sans", "Helvetica Neue", "Hoefler Text", "Marker Felt", "Menlo", "Noteworthy", "Optima", "Palatino", "Papyrus", "Party LET", "Snell Roundhand", "Times New Roman", "Trebuchet MS", "Verdana"];

let liste = null, laeuft = null;
const geladen = new Map();   // Name -> Familienname für React Native

/** @returns {Promise<string[]>} alphabetisch */
export function geraeteSchriften() {
  laeuft ??= (async () => {
    if (Platform.OS === "ios") liste = IOS.map((name) => ({ name, familie: name }));
    else {
      const gelesen = playerDevice.fontsAvailable ? await playerDevice.getFonts().catch(() => []) : [];
      liste = gelesen.length ? gelesen.filter((s) => isDeviceFont(`font:${s.name}`)) : Object.entries(ANDROID).map(([name, familie]) => ({ name, familie }));
    }
    return liste.map((s) => s.name).sort((a, b) => a.localeCompare(b, "de"));
  })();
  return laeuft;
}

/** Schrift bereitstellen. @returns Familienname oder null, wenn sie fehlt. */
export async function ladeSchrift(wert) {
  const name = deviceFontName(wert);
  if (!name) return null;
  if (geladen.has(name)) return geladen.get(name);
  await geraeteSchriften();
  const s = liste.find((x) => x.name === name);
  let familie = s?.familie ?? null;
  if (s?.path) {
    familie = `GHG ${name}`;
    try { await playerDevice.loadFont(familie, s.path, s.index); } catch (e) { console.warn("GHGFlix Schrift:", e?.message); familie = null; }
  }
  geladen.set(name, familie);
  return familie;
}

/** fontFamily für React Native; lädt Geräteschriften bei Bedarf nach. */
export function useSchrift(wert) {
  const name = deviceFontName(wert);
  const [, neu] = useState(0);
  useEffect(() => {
    if (!name || geladen.has(name)) return;
    let aktiv = true;
    ladeSchrift(wert).then(() => { if (aktiv) neu((n) => n + 1); });
    return () => { aktiv = false; };
  }, [wert, name]);
  if (name) return geladen.get(name) ?? undefined;
  const ios = Platform.OS === "ios";
  return wert === "mono" ? (ios ? "Menlo" : "monospace") : wert === "serif" ? (ios ? "Georgia" : "serif") : undefined;
}
