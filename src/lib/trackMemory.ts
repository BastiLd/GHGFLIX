/** Ton- und Untertitelwahl je Serie — was man in einer Folge umstellt, gilt auch für die
 *  nächsten. Pro Profil und dauerhaft auf diesem Gerät, wie in den Apps. */
import { rememberTracks, type RememberedTracks } from "../../shared/tracks.js";
import { serverBase } from "./platform";

const key = (profile: string) => `ghgflix.tracks:${serverBase() || "local"}:${profile || "0"}`;
function read(profile: string): Record<string, RememberedTracks> {
  try { return JSON.parse(localStorage.getItem(key(profile)) || "{}") || {}; } catch { return {}; }
}
export const rememberedTracks = (profile: string, title: string): Partial<RememberedTracks> => read(profile)[title] ?? {};
export function rememberTrackChoice(profile: string, title: string, patch: Partial<Omit<RememberedTracks, "at">>) {
  try { localStorage.setItem(key(profile), JSON.stringify(rememberTracks(read(profile), title, patch, Date.now()))); } catch { /* gesperrter Speicher */ }
}
