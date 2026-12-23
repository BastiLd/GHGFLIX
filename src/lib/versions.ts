/** Welche Datei wird gespielt, wenn es zu einem Titel mehrere gibt? */
import { partOf } from "../../shared/movies.js";
import { episodeVersions, movieVersions } from "./api";
import { usesServer } from "./platform";
import type { MediaVersion } from "./types";

/** Choose which file to play from the auto-quality setting:
 *  "highest" | "lowest" | a target height ("2160"/"1080"/"720"). */
export function pickVersion(list: MediaVersion[], mode: string): MediaVersion | undefined {
  if (list.length === 0) return undefined;
  const sorted = [...list].sort((a, b) => (b.height ?? 0) - (a.height ?? 0)); // high → low
  if (mode === "lowest") return sorted[sorted.length - 1];
  const target = parseInt(mode, 10);
  if (!Number.isNaN(target)) return sorted.find((v) => (v.height ?? 0) <= target) ?? sorted[sorted.length - 1];
  return sorted[0]; // highest
}

/**
 * Auf mehrere Dateien verteilt („S01E12 Part 1" + „Part 2", „cd1" + „cd2")? Dann alle Teile
 * in ihrer Reihenfolge, je Teil die passende Fassung — sonst null.
 *
 * Die Windows-Bibliothek kennt je Folge nur einen Eintrag und hielt die Teile für zwei
 * Fassungen: Es lief nur der erste, dann kam die nächste Folge. Der Server legt dafür
 * eigene Einträge an, dort ist hier nichts zu tun.
 */
export function splitParts(files: MediaVersion[], mode: string): MediaVersion[] | null {
  const numbers = [...new Set(files.map((f) => partOf(f.path)).filter(Boolean))].sort((a, b) => a - b);
  if (numbers.length < 2) return null;
  return numbers.map((n) => pickVersion(files.filter((f) => partOf(f.path) === n), mode)!);
}

/** Pfade aller Teile eines Titels aus der lokalen Bibliothek, sonst null. */
export async function localParts(mediaType: "movie" | "episode", id: number, mode = "highest"): Promise<string[] | null> {
  if (usesServer()) return null;
  const files = await (mediaType === "episode" ? episodeVersions(id) : movieVersions(id)).catch(() => []);
  return splitParts(files, mode)?.map((f) => f.path) ?? null;
}
