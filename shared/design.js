// Themes und Gestaltung — EINE Liste für Web, Windows, Handy und TV.
//
// Corporate Design: Wortmarke, ZickZack-Linie und App-Symbol bleiben immer im
// GHG-Rot (BRAND). Anpassbar ist nur, was drumherum liegt: Akzentfarbe von
// Knöpfen und Markierungen, Hintergrund, Kachelgröße, Ecken und Startseite.
import { isHex } from "./colors.js";

export const BRAND = Object.freeze({ red: "#e50914", white: "#ffffff" });

/** Grundpalette der dunklen Themes ohne eigene Flächenfarben. */
export const DARK = Object.freeze({
  bg: "#08080a", bg2: "#101014", surface: "#16161c", surface2: "#20202a",
  elevated: "#2a2a36", line: "#26262f", text: "#f5f5f7", muted: "#9a9aa8",
});

export const THEMES = [
  { id: "ghg", name: "GHG Rot", accent: "#e50914" },
  { id: "inferno", name: "Inferno", accent: "#ff5722" },
  { id: "sunset", name: "Sunset", accent: "#ff7a18" },
  { id: "gold", name: "Gold", accent: "#f5b50a" },
  { id: "amber", name: "Amber", accent: "#ffc107" },
  { id: "lime", name: "Lime", accent: "#9ccc00" },
  { id: "emerald", name: "Emerald", accent: "#00c853" },
  { id: "mint", name: "Mint", accent: "#1de9b6" },
  { id: "teal", name: "Teal", accent: "#00bfa5" },
  { id: "cyan", name: "Cyan", accent: "#00b8d4" },
  { id: "sky", name: "Sky", accent: "#29b6f6" },
  { id: "ocean", name: "Ocean", accent: "#2196f3" },
  { id: "royal", name: "Royal", accent: "#3d5afe" },
  { id: "indigo", name: "Indigo", accent: "#5c6bc0" },
  { id: "violet", name: "Violet", accent: "#7c4dff" },
  { id: "purple", name: "Purple", accent: "#9c27b0" },
  { id: "magenta", name: "Magenta", accent: "#e040fb" },
  { id: "pink", name: "Pink", accent: "#ff4081" },
  { id: "rose", name: "Rose", accent: "#f50057" },
  { id: "crimson", name: "Crimson", accent: "#d50000" },
  {
    id: "hacker",
    name: "Hacker",
    accent: "#00e676",
    bg: "#02100a",
    bg2: "#04190f",
    surface: "#06251a",
    surface2: "#0a3324",
    elevated: "#0e4030",
    line: "#0c3b2a",
    text: "#d7ffe9",
    muted: "#6fae90",
  },
  {
    id: "synthwave",
    name: "Synthwave",
    accent: "#ff2e97",
    bg: "#160427",
    bg2: "#1d0833",
    surface: "#250d40",
    surface2: "#321253",
    elevated: "#3f1768",
    line: "#3a1560",
    text: "#f7e9ff",
    muted: "#b79fd0",
  },
  {
    id: "dracula",
    name: "Dracula",
    accent: "#bd93f9",
    bg: "#1d1f29",
    bg2: "#21232f",
    surface: "#282a36",
    surface2: "#343746",
    elevated: "#414458",
    line: "#33354a",
    text: "#f8f8f2",
    muted: "#a9adc4",
  },
  {
    id: "nord",
    name: "Nord",
    accent: "#88c0d0",
    bg: "#242933",
    bg2: "#2a303c",
    surface: "#2e3440",
    surface2: "#3b4252",
    elevated: "#434c5e",
    line: "#3b4252",
    text: "#eceff4",
    muted: "#a6aec0",
  },
  {
    id: "light",
    name: "Hell",
    accent: "#e50914",
    bg: "#ececed",
    bg2: "#f7f7f9",
    surface: "#ffffff",
    surface2: "#ececef",
    elevated: "#e0e0e6",
    line: "#d7d7dd",
    text: "#16161c",
    muted: "#62626c",
  },
];

const byte = (n) => Math.max(0, Math.min(255, Math.round(n)));
/** Farbe aufhellen (p > 0) oder abdunkeln (p < 0), p von −1 bis 1. */
export function shade(hex, p) {
  const h = isHex(hex) ? hex.slice(1) : "000000", target = p < 0 ? 0 : 255, a = Math.min(1, Math.abs(p));
  return `#${[0, 2, 4].map((i) => { const c = parseInt(h.slice(i, i + 2), 16); return byte(c + (target - c) * a).toString(16).padStart(2, "0"); }).join("")}`;
}

/* ── Gestaltung der Handy-/TV-App ───────────────────────────────────────── */

export const DESIGN_DEFAULTS = Object.freeze({
  theme: "ghg", accent: null, oled: false,
  cardSize: "normal", corners: "normal", textScale: 1,
  badges: true, motion: true, hero: true, startPage: "home", hiddenRows: [],
});
/** Reihen der Startseite, die sich ausblenden lassen (id → Name). */
export const HOME_ROWS = [
  ["continue", "Weiterschauen"], ["recent", "Neu hinzugefügt"], ["list", "Meine Liste"], ["shows", "Serien"],
  ["movies", "Filme"], ["top", "Top bewertet"], ["history", "Zuletzt gesehen"], ["genres", "Genre-Reihen"],
];
/** Helle Themes gibt es nur im Browser und unter Windows. */
export const APP_THEMES = THEMES.filter((t) => t.id !== "light");

const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
export function normalizeDesign(v) {
  const d = v && typeof v === "object" ? v : {};
  return {
    theme: oneOf(d.theme, APP_THEMES.map((t) => t.id), DESIGN_DEFAULTS.theme),
    accent: isHex(d.accent) ? d.accent.toLowerCase() : null,
    oled: d.oled === true,
    cardSize: oneOf(d.cardSize, ["klein", "normal", "gross"], "normal"),
    corners: oneOf(d.corners, ["eckig", "normal", "rund"], "normal"),
    textScale: oneOf(d.textScale, [0.9, 1, 1.1, 1.2], 1),
    badges: d.badges !== false,
    motion: d.motion !== false,
    hero: d.hero !== false,
    startPage: oneOf(d.startPage, ["home", "movies", "shows", "list"], "home"),
    hiddenRows: Array.isArray(d.hiddenRows) ? HOME_ROWS.map(([id]) => id).filter((id) => d.hiddenRows.includes(id)) : [],
  };
}

/** Farben für ein Theme inklusive eigener Akzentfarbe und OLED-Schwarz. */
export function themeColors(design, base = DARK) {
  const d = normalizeDesign(design), t = APP_THEMES.find((x) => x.id === d.theme) ?? APP_THEMES[0];
  const p = { ...base }, own = t.bg ? t : {};
  for (const k of Object.keys(p)) if (own[k]) p[k] = own[k];
  if (d.oled) Object.assign(p, { bg: "#000000", bg2: shade(p.bg2, -0.45) });
  const accent = d.accent ?? t.accent;
  return { ...p, accent, accentDark: shade(accent, -0.35), accentBright: shade(accent, 0.2) };
}
