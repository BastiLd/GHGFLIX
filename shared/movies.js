/**
 * Filme, die in mehreren Fassungen vorliegen (4K, 1080p …) — für alle Apps gleich.
 *
 * Eine Datei je Fassung heißt auch ein Datensatz je Fassung. In der Liste soll der
 * Film trotzdem nur einmal stehen; vorher zeigte ihn die Handy-App bis zu dreimal
 * hintereinander, während Web und Windows ihn längst zusammenfassten.
 */

/** Web/Windows liefern tmdbId, die REST-Schnittstelle der Handy-App tmdb_id. */
const tmdbOf = (m) => m.tmdbId ?? m.tmdb_id ?? null;

/**
 * Fassungen zusammenfassen; die höchste Auflösung vertritt den Film.
 * Nicht erkannte Filme (ohne TMDb-Nummer) bleiben immer einzeln.
 * Bei mehreren Fassungen trägt der Eintrag zusätzlich `versionIds`, damit
 * Fortschritt und Merkliste auch für die anderen Dateien gelten.
 */
export function dedupeMovies(list) {
  const groups = new Map(), order = [];
  for (const m of list || []) {
    const id = tmdbOf(m), known = id == null ? null : groups.get(id);
    if (known) { known.push(m); continue; }
    const group = [m];
    if (id != null) groups.set(id, group);
    order.push(group);
  }
  return order.map((group) => {
    if (group.length === 1) return group[0];
    const best = group.reduce((a, b) => ((b.height ?? 0) > (a.height ?? 0) ? b : a));
    return { ...best, versionIds: group.map((m) => m.id) };
  });
}

/** Gehört diese Datensatz-Nummer zu diesem Film (egal welche Fassung)? */
export const isMovieVersion = (movie, id) => movie.id === id || !!movie.versionIds?.includes(id);

/** Zeitpunkt des Einlesens in Millisekunden: Die Windows-App speichert Sekunden, der
 *  Server Millisekunden. Ohne Umrechnung trug beim Server jeder Titel für immer „NEU". */
export const addedMs = (added) => { const n = Number(added) || 0; return n > 1e11 ? n : n * 1000; };
export const isRecentlyAdded = (added, now = Date.now(), days = 7) => addedMs(added) > now - days * 86400000;

const TIERS = [[4320, "8K"], [2160, "4K"], [1440, "1440p"], [1080, "1080p"], [720, "720p"], [480, "480p"]];
/** „4K", „1080p" … aus den echten Bildmaßen. Breitbildfilme haben weniger Zeilen
 *  (1920×800 ist 1080p), deshalb zählt die Breite mit; 12 % Spielraum. */
export function resolutionName(width, height) {
  const w = Number(width) || 0, h = Number(height) || 0;
  if (w <= 0 || h <= 0) return null;
  const effective = Math.max(h, Math.round((w * 9) / 16));
  return TIERS.find(([min]) => effective >= min * 0.88)?.[1] ?? "SD";
}

const PART = /(?:^|[ ._\-([])(?:part|pt|teil|cd|dis[ck])[ ._-]*([1-9]|i{1,3}|iv)(?![a-z0-9])/i;
const PART_LETTER = /s\s*\d{1,2}[ ._-]*ep?[ ._-]*\d{1,3}([a-d])(?![a-z0-9])/i;
/** „Film cd2.avi", „S01E12 Teil II.mkv", „S01E12b.mkv" → 2, sonst 0. Auf mehrere Dateien
 *  verteilte Titel sind keine Fassungen desselben Titels. Wie partNumber() am Server.
 *  „DVD5"/„DVD9" sind übliche Kürzel für die Quelle und keine Teile. */
export function partOf(path) {
  const stem = String(path ?? "").split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
  const letter = PART_LETTER.exec(stem);
  if (letter) return letter[1].toLowerCase().charCodeAt(0) - 96;
  const m = PART.exec(stem);
  return m ? Number(m[1]) || { i: 1, ii: 2, iii: 3, iv: 4 }[m[1].toLowerCase()] : 0;
}

/** Fassungen für die Auswahl beschriften: gleiche Auflösungen bekommen eine Nummer. */
export function versionLabels(versions) {
  const parts = versions.map((v) => partOf(v.path));
  if (new Set(parts.filter(Boolean)).size > 1) return versions.map((v, i) => ({ id: v.id, part: parts[i], label: parts[i] ? `Teil ${parts[i]}` : resolutionName(v.width, v.height) ?? "Fassung" })).sort((a, b) => a.part - b.part);
  const names = versions.map((v) => resolutionName(v.width, v.height) ?? "Fassung"), used = new Map();
  return versions.map((v, i) => {
    const nr = (used.get(names[i]) || 0) + 1; used.set(names[i], nr);
    return { id: v.id, label: names.filter((n) => n === names[i]).length > 1 ? `${names[i]} (${nr})` : names[i] };
  });
}

/**
 * Titel aus der eigenen Mediathek mit gemeinsamen Genres: erst viele
 * Übereinstimmungen, dann gute Bewertung — dieselbe Regel wie im Web.
 * @param {{id:number, genres:string[]}} me
 * @param {(item:any)=>string[]} genresOf
 */
export function similarTitles(me, items, genresOf, limit = 12) {
  const mine = new Set(me.genres);
  if (!mine.size) return [];
  return items
    .filter((x) => !isMovieVersion(x, me.id))
    .map((x) => ({ x, overlap: genresOf(x).filter((g) => mine.has(g)).length }))
    .filter((x) => x.overlap > 0)
    .sort((a, b) => b.overlap - a.overlap || (Number(b.x.rating) || 0) - (Number(a.x.rating) || 0))
    .slice(0, limit)
    .map((x) => x.x);
}
