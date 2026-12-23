/** Theme-Verwaltung für Web und Windows. Die Liste selbst liegt in
 *  shared/design.js, damit Handy und TV dieselben Themes anbieten. */
import { BRAND, DARK, THEMES, shade, type Theme } from "../../shared/design.js";
export { THEMES, type Theme };

const LS_THEME = "ghgflix.theme";
const LS_ACCENT = "ghgflix.accent";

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
  return localStorage.getItem(LS_ACCENT);
}

export function setTheme(id: string) {
  localStorage.setItem(LS_THEME, id);
  localStorage.removeItem(LS_ACCENT);
  applyTheme(id, null);
}

export function setCustomAccent(accent: string) {
  localStorage.setItem(LS_ACCENT, accent);
  applyTheme(currentThemeId(), accent);
}

export function initTheme() {
  applyTheme(currentThemeId(), currentAccent());
}
