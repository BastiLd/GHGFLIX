// Farbumrechnung für die Farbwähler (Handy/TV und Web).
export const isHex = (v) => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** #rrggbb → {h:0–360, s:0–1, v:0–1} */
export function hexToHsv(hex) {
  const n = parseInt((isHex(hex) ? hex : "#000000").slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}
export function hsvToHex({ h, s, v }) {
  const hue = (((Number(h) || 0) % 360) + 360) % 360, sat = clamp(Number(s) || 0, 0, 1), val = clamp(Number(v) || 0, 0, 1);
  const f = (n) => { const k = (n + hue / 60) % 6; return val - val * sat * Math.max(0, Math.min(k, 4 - k, 1)); };
  return `#${[f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`;
}
/** Eingabe von Hand: "#fff", "ff0000", " #FF0000 " → "#ff0000"; sonst null. */
export function parseHex(text) {
  const t = String(text ?? "").trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{3}$/.test(t)) return `#${[...t].map((c) => c + c).join("")}`;
  return /^[0-9a-f]{6}$/.test(t) ? `#${t}` : null;
}
/** Lesbare Schrift (schwarz/weiß) auf dieser Farbe. */
export function textOn(hex) {
  const n = parseInt((isHex(hex) ? hex : "#000000").slice(1), 16);
  const lin = (c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return l > 0.4 ? "#000000" : "#ffffff";
}
/** Schnellwahl: bewährte Untertitelfarben, dann der Farbkreis. */
export const SWATCHES = ["#ffffff", "#f5e663", "#ffd400", "#ff9f1c", "#ff5a5f", "#e50914", "#ff7eb6", "#b388ff", "#8fc9ff", "#2f8fff", "#4dd0e1", "#7fe07f", "#1db954", "#c0c0c0", "#6b6b6b", "#000000"];
