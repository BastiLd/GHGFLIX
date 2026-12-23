// Welche Staffel zeigt die Serienseite, welche Folge kommt als Nächstes?
// EINE Regel für Handy, TV, Web und Windows.
//
// Gemeldet: "wenn man auf eine Serie geht, sollte bspw. gespeichert werden, dass
// man bei Staffel 3 war, nicht bei Staffel 1". Dazu bot "Weiter mit …" immer die
// allererste ungesehene Folge an — oft ein Special oder eine vor Jahren
// übersprungene Folge statt der, bei der man gerade ist.

const flat = (seasons) => (seasons || []).flatMap((s) => s.episodes.map((e) => ({ ...e, season: e.season ?? s.season })));
const position = (p) => Number(p?.position ?? p?.positionSec ?? 0);
const touched = (p) => !!p && (!!p.watched || position(p) > 0);

/** Zuletzt geschaute Folge dieser Serie samt Zeitpunkt, sonst null. */
export function latestEpisode(seasons, progressOf) {
  let best = null;
  for (const episode of flat(seasons)) {
    const p = progressOf(episode.id);
    // ">=": Beim Markieren einer ganzen Staffel haben alle Folgen dieselbe Zeit —
    // dann zählt die letzte.
    if (touched(p) && (!best || (p.updatedAt || 0) >= best.at)) best = { episode, progress: p, at: p.updatedAt || 0 };
  }
  return best;
}

/** Die Folge für "Weiter mit …": angefangene weiter, sonst die nächste danach. */
export function nextEpisode(seasons, progressOf) {
  const all = flat(seasons), regular = all.filter((e) => e.season > 0);
  const open = (e) => !progressOf(e.id)?.watched;
  const first = regular[0] ?? all[0] ?? null;
  const last = latestEpisode(seasons, progressOf);
  if (!last) return first;
  if (!last.progress.watched) return last.episode;
  const list = last.episode.season > 0 ? regular : all.filter((e) => e.season === 0);
  const after = list.slice(list.findIndex((e) => e.id === last.episode.id) + 1).find(open);
  return after ?? regular.find(open) ?? first;
}

/**
 * Nachbarfolgen in der Reihenfolge des Servers. Specials (Staffel 0) bilden eine eigene
 * Reihe: „Vorherige Folge" führte bei S01E01 sonst ins letzte Special, und nach dem
 * letzten Special startete ungefragt Staffel 1.
 */
export function neighbours(episodes, id) {
  const all = episodes || [], current = all.find((e) => e.id === id);
  if (!current) return { before: [], after: [] };
  const list = all.filter((e) => (e.season > 0) === (current.season > 0));
  const i = list.indexOf(current);
  return { before: list.slice(0, i), after: list.slice(i + 1) };
}

/**
 * Startstaffel: ausdrücklich verlangt → zuletzt selbst gewählt ODER zuletzt
 * geschaut (was neuer ist) → erste richtige Staffel.
 * @param remembered {season, at} — auf diesem Gerät zuletzt gewählte Staffel
 */
export function initialSeason({ seasons, progressOf, remembered = null, explicit = null }) {
  const has = (n) => (seasons || []).some((s) => s.season === n);
  if (explicit != null && has(explicit)) return explicit;
  const last = latestEpisode(seasons, progressOf);
  const chosen = remembered && has(remembered.season) ? remembered : null;
  if (chosen && (!last || (chosen.at || 0) > last.at)) return chosen.season;
  if (last) { const s = nextEpisode(seasons, progressOf)?.season; if (has(s)) return s; }
  if (chosen) return chosen.season;
  return ((seasons || []).find((s) => s.season > 0) ?? seasons?.[0])?.season ?? null;
}

/** Merkliste {serie: {season, at}} ergänzen; hält nur die letzten 300 Serien. */
export function rememberSeason(store, show, season, at) {
  const next = { ...(store && typeof store === "object" && !Array.isArray(store) ? store : {}) };
  next[String(show)] = { season, at };
  const keys = Object.keys(next);
  if (keys.length > 300) for (const k of keys.sort((a, b) => (next[a].at || 0) - (next[b].at || 0)).slice(0, keys.length - 300)) delete next[k];
  return next;
}
