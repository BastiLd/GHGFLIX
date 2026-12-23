/** Zuletzt gewählte Staffel je Serie — pro Profil und dauerhaft auf diesem Gerät.
 *  Vorher lag das nur in sessionStorage: Nach dem Schließen der App stand jede
 *  Serie wieder auf Staffel 1. */
import { rememberSeason, type RememberedSeason } from "../../shared/seasons.js";
import { serverBase } from "./platform";

const key = (profile: string) => `ghgflix.seasons:${serverBase() || "local"}:${profile || "0"}`;
function read(profile: string): Record<string, RememberedSeason> {
  try { return JSON.parse(localStorage.getItem(key(profile)) || "{}") || {}; } catch { return {}; }
}
export const rememberedShowSeason = (profile: string, show: number) => read(profile)[String(show)] ?? null;
export function rememberShowSeason(profile: string, show: number, season: number) {
  try { localStorage.setItem(key(profile), JSON.stringify(rememberSeason(read(profile), show, season, Date.now()))); } catch { /* gesperrter Speicher */ }
}
