import { Platform } from "react-native";
import { istTVProdukt } from "./produkt.js";
// Loading is optional in web preview / old APKs. Availability is shown honestly.
let brightness = null, volume = null, android = null;
if (Platform.OS !== "web") {
  try { brightness = require("expo-brightness"); } catch (e) { console.warn("GHGFlix brightness module unavailable:", e?.message); }
  // Fehlt in der TV-App mit Absicht, siehe react-native.config.js
  if (!istTVProdukt) try { volume = require("react-native-volume-manager").VolumeManager; } catch (e) { console.warn("GHGFlix system-volume module unavailable:", e?.message); }
  if (Platform.OS === "android") {
    try { android = require("expo-modules-core").requireOptionalNativeModule("GHGFlixPlayerDevice"); } catch {}
  }
} else android = globalThis.__GHG_PREVIEW_DEVICE__ ?? null; // nur Browser-Vorschau und Tests
/* Nur was fraglich ist: AAC, MP3, FLAC, Opus und Vorbis kann jedes Android-Gerät. */
const TON_TYPEN = {
  ac3: "audio/ac3", eac3: "audio/eac3", ac4: "audio/ac4", dts: "audio/vnd.dts", truehd: "audio/true-hd",
  mp2: "audio/mpeg-l2", alac: "audio/alac",
};
export const playerDevice = {
  brightnessAvailable: !!brightness?.setBrightnessAsync,
  systemVolumeAvailable: !!volume?.setVolume,
  async getBrightness() {
    try { return await (android?.getBrightnessAsync ? android : brightness)?.getBrightnessAsync?.(); }
    catch(e) { console.warn("GHGFlix brightness read failed:", e?.message); throw e; }
  },
  async setBrightness(value) { return brightness?.setBrightnessAsync?.(value); },
  async restoreBrightness(original) {
    if (Platform.OS === "android") await brightness?.restoreSystemBrightnessAsync?.();
    else if (original != null) await brightness?.setBrightnessAsync?.(original);
  },
  async getVolume() { return (await volume?.getVolume?.())?.volume; },
  observeVolume(callback) { try { return volume?.addVolumeListener?.(v => callback(v.volume)) || { remove() {} }; } catch { return { remove() {} }; } },
  async setVolume(value) { return volume?.setVolume?.(value, { type: "music", showUI: false }); },
  /* ── Schriften des Geräts (APK ab 3.8.0) ─────────────────────────────── */
  fontsAvailable: !!android?.getFontsAsync,
  /** @returns {Promise<{name:string, path:string, index:number}[]>} */
  async getFonts() { return (await android?.getFontsAsync?.()) ?? []; },
  async loadFont(name, path, index) { return android.loadFontAsync(name, path, index ?? 0); },
  /** Kopfhörer abgezogen oder Bluetooth weg (APK ab 3.8.0). */
  onUnplugged(callback) { try { return android?.addListener?.("onUnplugged", callback) ?? { remove() {} }; } catch { return { remove() {} }; } },
  /**
   * Tonformate (Namen wie bei ffprobe), die dieses Gerät NICHT abspielen kann. ExoPlayer
   * meldet dafür keinen Fehler, der Film läuft einfach stumm.
   * @returns {Promise<Set<string>>} leer, wenn sich nichts herausfinden lässt
   */
  async silentAudio() {
    if (!android?.getPlayableAudioAsync) return new Set();
    try {
      const geht = await android.getPlayableAudioAsync(Object.values(TON_TYPEN));
      return new Set(Object.keys(TON_TYPEN).filter((codec) => !geht.includes(TON_TYPEN[codec])));
    } catch (e) { console.warn("GHGFlix audio formats:", e?.message); return new Set(); }
  },
  /**
   * Adressen dieses Geräts im Heimnetz, auch am LAN-Kabel (APK ab 3.8.0). expo-network
   * kennt auf Android nur das WLAN.
   * @returns {Promise<string[]>}
   */
  async localAddresses() {
    if (Platform.OS === "web") return [];
    try { const liste = await android?.getLocalAddressesAsync?.(); if (liste?.length) return liste; } catch (e) { console.warn("GHGFlix local addresses:", e?.message); }
    try { const ip = await require("expo-network").getIpAddressAsync(); return ip && ip !== "0.0.0.0" ? [ip] : []; } catch { return []; }
  },
  /** Bildschirmtastatur für das Textfeld mit dem Fokus (APK ab 3.8.0). React Native öffnet
   *  sie nach focus() nur, wenn zuletzt getippt wurde, also nie mit der Fernbedienung. */
  async showKeyboard() { try { await android?.showKeyboardAsync?.(); } catch (e) { console.warn("GHGFlix keyboard:", e?.message); } },
  /* ── Vollbild und Querformat beim Abspielen (APK ab 3.8.0) ───────────── */
  windowAvailable: !!android?.setPlayerWindowAsync,
  async setPlayerWindow(active, landscape = false) { try { await android?.setPlayerWindowAsync?.(active, landscape); } catch (e) { console.warn("GHGFlix player window:", e?.message); } },
};
