/** Theme-Verwaltung für Web und Windows. Die Liste selbst liegt in
 *  shared/design.js, damit Handy und TV dieselben Themes anbieten. */
import { BRAND, DARK, THEMES, shade, type Theme } from "../../shared/design.js";
import { isHex } from "../../shared/colors.js";
export { THEMES, type Theme };

const LS_THEME = "ghgflix.theme";
const LS_ACCENT = "ghgflix.accent";
/** Bis 3.8.0 merkte sich die Einstellungsseite die Farbe hier, der Theme-Store oben. Wer
 *  danach ein Theme wählte, sah nach dem nächsten Start wieder die alte Farbe. */
const LS_ACCENT_ALT = "ghgflix.customAccent";

export function applyTheme(id: string, customAccent?: string | null) {
  const t = THEMES.find((x) => x.id === id) || THEMES[0];
  const accent = customAccent || t.accent;
  const root = document.documentElement.style;
  // Wortmarke und ZickZack-Linie bleiben in jedem Theme im GHG-Rot.
  root.setProperty("--color-ghg-brand", BRAND.red);
  root.setProperty("--color-ghg-red", accent);
  root.setProperty("--color-ghg-red-bright", shade(accent, 0.2));
  root.setProperty("--color-ghg-red-dark", shade(accent, -0.35));
  const pal = { ...DARK, ...t } as typeof DARK;
  root.setProperty("--color-ghg-bg", pal.bg);
  root.setProperty("--color-ghg-bg2", pal.bg2);
  root.setProperty("--color-ghg-surface", pal.surface);
  root.setProperty("--color-ghg-surface2", pal.surface2);
  root.setProperty("--color-ghg-elevated", pal.elevated);
  root.setProperty("--color-ghg-line", pal.line);
  root.setProperty("--color-ghg-text", pal.text);
  root.setProperty("--color-ghg-muted", pal.muted);
}

export function currentThemeId(): string {
  return localStorage.getItem(LS_THEME) || "ghg";
}

export function currentAccent(): string | null {
  const hex = localStorage.getItem(LS_ACCENT) ?? localStorage.getItem(LS_ACCENT_ALT);
  return isHex(hex) ? hex : null;
}
/** Die Farbe, die gerade zu sehen ist: die eigene oder die des Themes. */
export const shownAccent = () => currentAccent() ?? (THEMES.find((t) => t.id === currentThemeId()) ?? THEMES[0]).accent;

export function setTheme(id: string) {
  localStorage.setItem(LS_THEME, id);
  localStorage.removeItem(LS_ACCENT); localStorage.removeItem(LS_ACCENT_ALT);
  applyTheme(id, null);
}

/** Eigene Akzentfarbe; null nimmt sie zurück, dann gilt wieder die des Themes. */
export function setCustomAccent(accent: string | null) {
  localStorage.removeItem(LS_ACCENT_ALT);
  if (accent) localStorage.setItem(LS_ACCENT, accent); else localStorage.removeItem(LS_ACCENT);
  applyTheme(currentThemeId(), accent);
}

export function initTheme() {
  applyTheme(currentThemeId(), currentAccent());
}
