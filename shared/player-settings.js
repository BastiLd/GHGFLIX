// Platform-neutral values. UI adapters and renderers share validation and defaults.
export const SUBTITLE_DEFAULTS = Object.freeze({
  sizePercent: 100, textColor: "#ffffff", textOpacity: 100,
  backgroundColor: "#000000", backgroundOpacity: 55,
  fontFamily: "sans", bold: true, edgeStyle: "shadow", edgeColor: "#000000",
  edgeWidth: 2, bottomPercent: 8, delaySeconds: 0,
});
export const GESTURE_DEFAULTS = Object.freeze({
  doubleTap: true, skipSeconds: 10, hold: true, holdRate: 2, preservePitch: true,
  swipeBrightness: true, swipeVolume: true, volumeTarget: "player",
});
export const SUBTITLE_FIELDS = [
  { key: "sizePercent", label: "Schriftgröße (%)", type: "number", min: 50, max: 300, step: 1 },
  { key: "textColor", label: "Schriftfarbe", type: "color" },
  { key: "textOpacity", label: "Schriftdeckkraft (%)", type: "number", min: 0, max: 100, step: 1 },
  { key: "backgroundColor", label: "Hintergrundfarbe", type: "color" },
  { key: "backgroundOpacity", label: "Hintergrunddeckkraft (%)", type: "number", min: 0, max: 100, step: 1 },
  // "font": eine der drei Standardarten ODER "font:<Name>" einer Schrift, die auf
  // diesem Gerät installiert ist (siehe deviceFontName).
  { key: "fontFamily", label: "Schriftart", type: "font", choices: [["sans", "Sans Serif"], ["serif", "Serif"], ["mono", "Monospace"]] },
  { key: "bold", label: "Fettschrift", type: "boolean" },
  { key: "edgeStyle", label: "Schriftrand", type: "choice", choices: [["none", "Ohne"], ["outline", "Kontur"], ["shadow", "Schatten"]] },
  { key: "edgeColor", label: "Randfarbe", type: "color" },
  { key: "edgeWidth", label: "Randstärke", type: "number", min: 0, max: 5, step: 0.5 },
  { key: "bottomPercent", label: "Abstand unten (%)", type: "number", min: 0, max: 40, step: 1 },
  { key: "delaySeconds", label: "Zeitversatz (Sekunden)", type: "number", min: -30, max: 30, step: 0.1 },
];
export const GESTURE_FIELDS = [
  { key: "doubleTap", label: "Doppeltippen zum Spulen", type: "boolean" },
  { key: "skipSeconds", label: "Doppeltipp-Sprung (Sekunden)", type: "number", min: 1, max: 120, step: 1 },
  { key: "hold", label: "Halten für schnelleres Abspielen", type: "boolean" },
  { key: "holdRate", label: "Tempo beim Halten (×)", type: "number", min: 1.25, max: 3, step: 0.25 },
  { key: "preservePitch", label: "Tonhöhe bei schnellerem Tempo beibehalten", type: "boolean" },
  { key: "swipeBrightness", label: "Links wischen: Helligkeit", type: "boolean" },
  { key: "swipeVolume", label: "Rechts wischen: Lautstärke", type: "boolean" },
  { key: "volumeTarget", label: "Lautstärke steuern", type: "choice", choices: [["player", "Nur GHGFlix"], ["system", "System-Medienlautstärke"]], nativeOnly: true },
];
/* Schriftnamen landen in CSS, mpv und nativen Aufrufen. Nur Buchstaben, Ziffern
   und übliche Trennzeichen — damit kann ein Name nichts anderes sein als ein Name. */
const DEVICE_FONT = /^font:[\p{L}\p{N}][\p{L}\p{N} ._&+'()-]{0,79}$/u;
export const isDeviceFont = (v) => typeof v === "string" && DEVICE_FONT.test(v);
/** "font:Comic Neue" → "Comic Neue"; bei Standardarten null. */
export const deviceFontName = (v) => (isDeviceFont(v) ? v.slice(5) : null);
export const GENERIC_FONTS = Object.freeze({ sans: "sans-serif", serif: "serif", mono: "monospace" });
/** Wert für CSS font-family, mit passender Ersatzschrift. */
export const cssFontFamily = (v) => (isDeviceFont(v) ? `"${deviceFontName(v)}", sans-serif` : GENERIC_FONTS[v] ?? "sans-serif");
/**
 * Der Untertitelstil als mpv-Einstellungen (Windows-App), in der Reihenfolge, in der
 * sie gesetzt werden müssen.
 *
 * Deckkraft steht bei mpv VORN (#AARRGGBB), nicht hinten wie in CSS: Umgekehrt wurde
 * aus Gelb Lila, und ein halb durchsichtiger Hintergrund war gar nicht zu sehen.
 */
export function mpvSubtitleProps(style) {
  const s = normalizeSubtitle(style), box = s.backgroundOpacity > 0;
  const color = (hex, percent = 100) => `#${Math.round((percent / 100) * 255).toString(16).padStart(2, "0")}${hex.slice(1)}`;
  return [
    ["sub-scale", s.sizePercent / 100],
    ["sub-font", deviceFontName(s.fontFamily) ?? GENERIC_FONTS[s.fontFamily]],
    ["sub-bold", s.bold],
    ["sub-color", color(s.textColor, s.textOpacity)],
    ["sub-border-color", color(s.edgeColor)],
    ["sub-border-size", s.edgeStyle === "outline" ? s.edgeWidth : 0],
    ["sub-back-color", color(s.backgroundColor, s.backgroundOpacity)],
    /* Seit mpv 0.39 ist die Schattenfarbe nur ein anderer Name für die Hintergrundfarbe,
       davor war sie eine eigene Einstellung. Deshalb danach und nie zusammen mit einem
       Hintergrund setzen — sonst übermalt sie ihn. */
    ...(box ? [] : [["sub-shadow-color", color(s.edgeColor)]]),
    // Bei einem Hintergrundkasten ist der Schattenabstand sein Innenrand.
    ["sub-shadow-offset", box ? 4 : s.edgeStyle === "shadow" ? s.edgeWidth : 0],
    ["sub-border-style", box ? "background-box" : "outline-and-shadow"],
    ["sub-pos", 100 - s.bottomPercent],
    ["sub-delay", s.delaySeconds],
    ["sub-ass-override", "force"],
  ];
}

export const fontLabel = (v) => deviceFontName(v) ?? { sans: "Sans Serif", serif: "Serif", mono: "Monospace" }[v] ?? "Sans Serif";

export function normalizeFields(values, fields, defaults) {
  const result = { ...defaults };
  for (const field of fields) {
    const v = values?.[field.key];
    if (field.type === "number" && typeof v === "number" && Number.isFinite(v)) {
      result[field.key] = Math.min(field.max, Math.max(field.min, Number((Math.round(v / field.step) * field.step).toFixed(6))));
    } else if (field.type === "color" && typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v)) result[field.key] = v.toLowerCase();
    else if (field.type === "boolean" && typeof v === "boolean") result[field.key] = v;
    else if ((field.type === "choice" || field.type === "font") && field.choices.some(([key]) => key === v)) result[field.key] = v;
    else if (field.type === "font" && isDeviceFont(v)) result[field.key] = v;
  }
  return result;
}
export const normalizeSubtitle = (v) => normalizeFields(v, SUBTITLE_FIELDS, SUBTITLE_DEFAULTS);
export const normalizeGestures = (v) => normalizeFields(v, GESTURE_FIELDS, GESTURE_DEFAULTS);
export function legacySubtitle(v = {}) {
  return normalizeSubtitle({ sizePercent: (v.utGroesse ?? v.subScale ?? 1) * 100,
    textColor: v.utFarbe, backgroundOpacity: (v.utHintergrund ?? .55) * 100,
    bottomPercent: (v.utPosition ?? .08) * 100, delaySeconds: v.utVersatz ?? 0,
    edgeStyle: v.utRand === false ? "none" : "shadow", ...v.subtitleStyle });
}
export function rgba(hex, percent = 100) {
  const valid = /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#000000";
  return `rgba(${parseInt(valid.slice(1, 3), 16)},${parseInt(valid.slice(3, 5), 16)},${parseInt(valid.slice(5, 7), 16)},${Math.min(100, Math.max(0, percent)) / 100})`;
}
