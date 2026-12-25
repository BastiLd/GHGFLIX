export interface Theme { id: string; name: string; accent: string; bg?: string; bg2?: string; surface?: string; surface2?: string; elevated?: string; line?: string; text?: string; muted?: string }
export interface Palette { bg: string; bg2: string; surface: string; surface2: string; elevated: string; line: string; text: string; muted: string }
export interface AppDesign { theme: string; accent: string | null; oled: boolean; cardSize: "klein" | "normal" | "gross"; corners: "eckig" | "normal" | "rund"; textScale: number; badges: boolean; motion: boolean; hero: boolean; startPage: "home" | "movies" | "shows" | "list"; hiddenRows: string[] }
export const BRAND: { red: string; white: string };
export const DARK: Palette;
export const THEMES: Theme[];
export const APP_THEMES: Theme[];
export const DESIGN_DEFAULTS: AppDesign;
export const HOME_ROWS: [string, string][];
export function shade(hex: string, p: number): string;
export function normalizeDesign(v: unknown): AppDesign;
export function themeColors<P extends object = Palette>(design: unknown, base?: P): P & { accent: string; accentDark: string; accentBright: string };
