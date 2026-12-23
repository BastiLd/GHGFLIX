// Gewählte Ton- und Untertitelspur in der nächsten Folge wiederfinden.
// EINE Regel für Handy, TV, Web und Windows.
//
// Wer bei Folge 1 auf Englisch mit deutschen Untertiteln umstellt, will das nicht bei
// jeder weiteren Folge wiederholen. Die Nummer der Spur hilft dabei nicht: In der
// nächsten Datei kann dieselbe Sprache an anderer Stelle liegen. Gemerkt werden
// deshalb Sprache und Name.

const CODES = {
  de: "ger", deu: "ger", ger: "ger", german: "ger", deutsch: "ger",
  en: "eng", eng: "eng", english: "eng", englisch: "eng",
  fr: "fre", fra: "fre", fre: "fre", es: "spa", spa: "spa", it: "ita", ita: "ita",
  nl: "nld", dut: "nld", ned: "nld", nld: "nld", pt: "por", por: "por", ru: "rus", rus: "rus",
  ja: "jpn", jpn: "jpn", ko: "kor", kor: "kor", zh: "chi", zho: "chi", chi: "chi",
  pl: "pol", pol: "pol", tr: "tur", tur: "tur", ar: "ara", ara: "ara",
};
const code = (v) => { const s = String(v).toLowerCase().trim(), kurz = s.split(/[-_]/)[0]; return CODES[s] ?? CODES[kurz] ?? kurz; };
/** "ger", "deu", "de" und "de-AT" meinen dasselbe. */
export const sameLanguage = (a, b) => !!a && !!b && code(a) === code(b);

const lang = (t) => t.lang ?? t.sprache ?? null;
const name = (t) => t.name ?? t.title ?? null;
const forced = (t) => !!(t.forced ?? t.erzwungen);

/** Was gemerkt wird; null heißt „bewusst ausgeschaltet". */
export const trackChoice = (t) => (t ? { lang: lang(t), name: name(t), forced: forced(t) } : null);

/**
 * Dieselbe Spur in einer anderen Datei.
 * @returns die Spur · null = ausgeschaltet lassen · undefined = nichts Passendes, Standard nehmen
 */
export function findTrack(tracks, choice) {
  if (!choice) return choice;
  const list = tracks || [], same = (t) => sameLanguage(lang(t), choice.lang);
  return list.find((t) => choice.name && name(t) === choice.name && (same(t) || (!lang(t) && !choice.lang)))
    ?? list.find((t) => same(t) && forced(t) === !!choice.forced)
    ?? list.find(same);
}

/** Merkliste {serie: {audio, sub, at}} ergänzen; hält nur die letzten 300 Titel. */
export function rememberTracks(store, key, patch, at) {
  const next = { ...(store && typeof store === "object" && !Array.isArray(store) ? store : {}) };
  next[key] = { ...next[key], ...patch, at };
  const keys = Object.keys(next);
  if (keys.length > 300) for (const k of keys.sort((a, b) => (next[a].at || 0) - (next[b].at || 0)).slice(0, keys.length - 300)) delete next[k];
  return next;
}
