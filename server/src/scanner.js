// ============================================================================
// GHGFlix Server — Bibliotheks-Scanner
//
// Nachbau der Desktop-Logik aus `src-tauri/src/scanner.rs`, damit Server und
// Windows-App EXAKT dieselbe Bibliothek sehen:
//
//   1. INDIZIEREN   rekursiv laufen, Dateien erkennen, Serien über einen
//                   stabilen Schlüssel gruppieren (alle Staffeln = eine Serie),
//                   Sample-/Trailer-Schnipsel überspringen, manuelle
//                   Platzierungen ("diese Datei ist S02E05") immer anwenden.
//   2. ZUORDNEN     gemerkte manuelle Zuordnungen zuerst, dann TMDb-Suche mit
//                   Rückfallebenen und Treffer-Bewertung (nicht mehr blind das
//                   erste Suchergebnis).
//   3. BILDER       lokale poster.jpg/fanart.jpg (Plex/Jellyfin) vor TMDb,
//                   fehlende Folgenbilder per ffmpeg aus dem Video schneiden.
//   4. TECHNIK      Auflösung/Codecs lesen (Direct-Play-Entscheidung).
//   5. AUFRÄUMEN    verschwundene Dateien entfernen — aber NIEMALS von einer
//                   gerade nicht erreichbaren Platte.
// ============================================================================
import { readdirSync, statSync } from "node:fs";
import { join, basename, dirname, relative, sep } from "node:path";
import {
  openDb, listLibraries, showIdForKey, setShowKeyIfAbsent, keysForShow, moveShowKeys, identityOverride,
  rememberIdentityKey, placementFor, getSetting, setSetting,
} from "./db.js";
import {
  isVideo, isJunkClip, isExtrasDir, fileStem, parseEpisode, parseSeasonFromDir, isPureSeasonDir,
  parseTitleYear, cleanShowTitle, showKey, movieKey, episodeTitleFromFile, partNumber, providerId,
  isJunkTitle, isSiteDir, isGenericDir, stripDomainSuffix,
} from "./parser.js";
import { ffprobe } from "./stream.js";
import * as tmdb from "./tmdb.js";
import { findLocalArtwork, findSeasonArtwork, readNfo, asLocalRef, isLocalRef } from "./artwork.js";
import { makeStill } from "./thumbs.js";
import * as extras from "./extras.js";
import * as zuordnung from "./zuordnung.js";
import { standMerken, standZurueck } from "./stand.js";

export const scanState = {
  running: false, lastRun: 0, lastResult: "", shows: 0, movies: 0, episodes: 0,
  // Live-Fortschritt für die Oberfläche (Scan-Banner + Maskottchen)
  stage: "", message: "", current: 0, total: 0,
};

const setStage = (stage, message, current = 0, total = 0) => {
  scanState.stage = stage;
  scanState.message = message;
  scanState.current = current;
  scanState.total = total;
};

function listDir(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

// Die Wurzeln, von denen aus der Ordner-Browser und die automatische Erkennung
// starten. Ist das gesamte Host-Dateisystem read-only unter /host eingebunden
// (empfohlen, siehe docker-compose), findet der Nutzer ALLES.
export const BROWSE_ROOTS = (process.env.BROWSE_ROOTS || "/host,/media,/DATA,/mnt")
  .split(/[;,]/)
  .map((s) => s.trim())
  .filter(Boolean);

// System-/Rauschordner, die weder angezeigt noch gescannt werden.
const SKIP_DIRS = new Set([
  "proc", "sys", "dev", "run", "boot", "tmp", "var", "etc", "usr", "bin", "sbin",
  "lib", "lib64", "opt", "root", "srv", "snap", "lost+found", "node_modules",
  "@eaDir", "$RECYCLE.BIN", "System Volume Information", "AppData", "appdata",
  ".git", ".cache", ".Trash", "#recycle", "BDMV", "CERTIFICATE", "VIDEO_TS", "AUDIO_TS",
]);
const skip = (name) => SKIP_DIRS.has(name) || name.startsWith(".");
export const isSystemDir = skip;

export function primaryRoot() {
  for (const r of BROWSE_ROOTS) {
    try {
      if (statSync(r).isDirectory()) return r;
    } catch {
      /* nicht eingebunden */
    }
  }
  return "/";
}

// ── Bibliotheks-Erkennung ───────────────────────────────────────────────────

const MOVIE_WORDS = /\b(movies?|filme?|film|cinema|kino|spielfilme?)\b/i;
const SHOW_WORDS = /\b(series|serien?|tv[- ]?shows?|shows?|tv|staffeln?|episodes?|folgen)\b/i;

/** Sieht dieser Ordner (eine Ebene tiefer) nach Folgen aus? */
function looksLikeShowRoot(dir) {
  for (const e of listDir(dir).slice(0, 40)) {
    if (!e.isDirectory()) continue;
    const sub = join(dir, e.name);
    for (const f of listDir(sub).slice(0, 30)) {
      if (f.isFile() && isVideo(f.name) && parseEpisode(fileStem(f.name), e.name)) return true;
      if (f.isDirectory() && isPureSeasonDir(f.name)) return true;
    }
  }
  return false;
}

/** Liegen hier direkt Filme (oder "Film (Jahr)"-Ordner)? */
function looksLikeMovieRoot(dir, minHits = 2) {
  let hits = 0;
  for (const e of listDir(dir).slice(0, 60)) {
    if (e.isFile() && isVideo(e.name) && !isJunkClip(fileStem(e.name))) hits++;
    else if (e.isDirectory() && /\((19|20)\d{2}\)/.test(e.name)) hits++;
    if (hits >= minHits) return true;
  }
  return false;
}

/** Medienordner über alle eingehängten Platten erraten. */
export function detectLibraries() {
  const existing = new Set(listLibraries().map((l) => l.path.replace(/\\/g, "/").replace(/\/+$/, "")));
  const found = [];
  const seen = new Set();
  const add = (path, kind) => {
    const norm = path.replace(/\\/g, "/").replace(/\/+$/, "");
    if (seen.has(norm) || existing.has(norm)) return;
    if ([...seen].some((p) => norm.startsWith(p + "/"))) return;
    seen.add(norm);
    found.push({ path: norm, kind, name: norm.split("/").pop() || norm });
  };

  let visited = 0;
  const walk = (dir, depth) => {
    if (depth > 5 || visited > 4000) return;
    for (const e of listDir(dir)) {
      if (!e.isDirectory() || skip(e.name)) continue;
      visited++;
      const p = join(dir, e.name);
      if (MOVIE_WORDS.test(e.name) && looksLikeMovieRoot(p, 1)) add(p, "movie");
      else if (SHOW_WORDS.test(e.name) && looksLikeShowRoot(p)) add(p, "show");
      else if (looksLikeShowRoot(p)) add(p, "show");
      else if (looksLikeMovieRoot(p, 2)) add(p, "movie");
      else walk(p, depth + 1);
    }
  };
  const roots = BROWSE_ROOTS.filter((r, i, a) => a.indexOf(r) === i);
  for (const root of roots) {
    try {
      if (!statSync(root).isDirectory()) continue;
    } catch {
      continue;
    }
    walk(root, 0);
  }
  return found;
}

// ── rekursiver Datei-Walk (Ersatz für WalkDir) ──────────────────────────────

const MIN_VIDEO_BYTES = Math.max(0, parseInt(process.env.MIN_VIDEO_MB || "1", 10) || 1) * 1024 * 1024;

/* Im Auswahl-Fenster abgelehnte Dateien (Punkt 1 der Übergabe).
   Bewusst hier direkt aus den Einstellungen gelesen statt aus ordnerwahl.js
   importiert — sonst würden sich die beiden Module gegenseitig importieren.
   Ohne diese Prüfung wäre jede Ablehnung beim nächsten Scan wieder aufgehoben. */
function ignorierteDateien() {
  try {
    const arr = JSON.parse(getSetting("ignored_files") || "[]");
    return new Set(
      (Array.isArray(arr) ? arr : []).map((p) => String(p).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()),
    );
  } catch {
    return new Set();
  }
}

/* Dateien, die der Nutzer per "Ist ein Film" aus einer Serie herausgelöst hat
   (Punkt 3, Nachbesserung). Sie stehen bereits in der movies-Tabelle — ohne
   diese Liste würde der nächste Scan sie als Serienfolge wieder aufnehmen. */
function filmUeberschreibungen() {
  try {
    const arr = JSON.parse(getSetting("movie_override_files") || "[]");
    return new Set(
      (Array.isArray(arr) ? arr : []).map((p) => String(p).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()),
    );
  } catch {
    return new Set();
  }
}

const kleinPfad = (p) => String(p).replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/* Bonusordner („Extras", „Featurettes", „Special Extras Season 1") werden
   jetzt MIT durchlaufen: ihr Inhalt wird zu Zusatzmaterial der Serie statt
   wie bisher stillschweigend zu fehlen (Desktop-Parität, 23.09.2026). Dass
   daraus kein Film und keine Folge wird, entscheiden indexMovies/indexShows. */
function* walkVideos(root, maxDepth = 8) {
  const ignoriert = ignorierteDateien();
  const stack = [{ dir: root, depth: 0 }];
  while (stack.length) {
    const { dir, depth } = stack.pop();
    for (const e of listDir(dir)) {
      const p = join(dir, e.name);
      if (e.isDirectory()) {
        if (depth >= maxDepth || skip(e.name)) continue;
        stack.push({ dir: p, depth: depth + 1 });
      } else if (e.isFile() && isVideo(e.name)) {
        const stem = fileStem(e.name);
        const norm = kleinPfad(p);
        if (ignoriert.size && ignoriert.has(norm)) continue;
        // Winzige Dateien sind fast immer Reste/Werbeschnipsel. Bewusst NIEDRIG
        // (1 MB), damit kurze Zeichentrickfolgen oder 240p-Rips nicht verschwinden.
        try {
          const { size } = statSync(p);
          if (size < MIN_VIDEO_BYTES || isJunkClip(stem, size)) continue;
        } catch {
          continue;
        }
        yield { path: p, name: e.name, stem, dir };
      }
    }
  }
}

/**
 * Der Ordnername, unter dem eine Serie gruppiert wird — Port von
 * show_source_name(): normalerweise die erste Ebene unter der Bibliothek
 * ("root/Serie/Staffel 1/datei"). Ist diese erste Ebene aber SELBST nur ein
 * Staffelordner (der Nutzer hat den Serienordner direkt als Bibliothek
 * hinzugefügt), zählt der Name der Bibliothek selbst.
 */
function showSourceName(root, filePath) {
  const rel = relative(root, filePath);
  const comps = rel.split(sep).filter(Boolean);
  if (comps.length >= 2) {
    let first = comps[0];

    /* Nichtssagender Ordnername („Downloads", „Videos", „Neuer Ordner")?
       Dann steht der echte Titel eine Ebene HÖHER — also im Namen der
       Bibliothek selbst bzw. deren Elternordner.

       Gemessen am 01.08.2026:
         Websites Download\miraculous to\Downloads\Staffel 1\101 - ….mp4
       Als Bibliothek war „…\miraculous to" eingetragen, damit hieß die Serie
       „Downloads" — 90 Folgen, von TMDb nie zu finden. Mit dieser Prüfung
       heißt sie „miraculous to" → nach stripDomainSuffix „miraculous". */
    if (isGenericDir(first)) {
      let kandidat = basename(root);
      let hoch = root;
      // Auch der Bibliotheksname selbst kann nichtssagend sein — dann weiter
      // hoch, aber höchstens drei Ebenen (sonst landet man bei „Users").
      for (let i = 0; i < 3 && (isGenericDir(kandidat) || !kandidat); i++) {
        const eltern = dirname(hoch);
        if (!eltern || eltern === hoch) break;
        hoch = eltern;
        kandidat = basename(hoch);
      }
      if (kandidat && !isGenericDir(kandidat)) return stripDomainSuffix(kandidat);
      // Nichts Brauchbares gefunden: lieber der Dateiname als „Downloads".
      return fileStem(basename(filePath));
    }

    if (isPureSeasonDir(first)) {
      const rn = basename(root);
      if (rn) return isGenericDir(rn) ? fileStem(basename(filePath)) : stripDomainSuffix(rn);
    }
    // Sammelordner einer Release-Seite ("www.UIndex.org") ist KEINE Serie —
    // die echte Serie steht eine Ebene tiefer. Ohne das wurde aus so einem
    // Ordner der Titel "org" und damit die falsche TMDb-Serie "OrG!".
    if (isSiteDir(first) && comps.length >= 3 && !isPureSeasonDir(comps[1])) {
      return comps[1];
    }
    if (isSiteDir(first)) {
      // nur noch die Datei übrig — deren Name trägt den echten Titel
      return fileStem(basename(filePath));
    }
    /* Sitzt ZWISCHEN dem ersten Ordner und der Datei ein echter Staffelordner,
       gehört die Serie zu DESSEN Elternordner — sonst wirft eine Sammelablage
       wie „Avengers" (Avengers\Suits\Season 1, Avengers\Daredevil\Season 1 …)
       alles in EINE Serie namens „Avengers" (Desktop, gemessen 18.08.2026). */
    if (comps.length >= 3) {
      const idx = comps.findIndex((c, i) => i >= 1 && i < comps.length - 1 && isPureSeasonDir(c));
      if (idx >= 1) return stripDomainSuffix(comps[idx - 1]);
      return stripDomainSuffix(serieAusZweiOrdnern(comps[0], comps[1], fileStem(basename(filePath))));
    }
    return stripDomainSuffix(first);
  }
  const rn = basename(root);
  if (rn && !isSiteDir(rn) && !isGenericDir(rn)) return stripDomainSuffix(rn);
  return fileStem(basename(filePath));
}

const titelWoerter = (s) =>
  cleanShowTitle(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Beginnt der Ordnername mit einer Staffel-/Band-Angabe? („Staffel 1 (2019)",
 *  „Book One - Air", „Volume 2", „S01 German DL") — dann benennt er einen Teil
 *  der Serie, nicht die Serie selbst. */
export function wirktWieStaffelOrdner(name) {
  return /^\s*(?:season|staffel|saison|book|buch|band|volume|vol\.?|teil|part|disc|disk|s)\s*(?:\d|(?:one|two|three|four|five|six|seven|eight|nine|ten|eins|zwei|drei|vier|fünf|fuenf|sechs|sieben|acht|neun|zehn)\b)/i.test(
    String(name),
  );
}

/**
 * Liegt eine Datei ZWEI Ordner tief ohne erkannten Staffelordner, ist einer
 * der beiden die Serie: entweder „Sammelordner/Serie/Datei" oder
 * „Serie/Band-oder-Staffel/Datei". Bisher galt pauschal der zweite — damit hieß
 * die Serie bei „Korra/Book One - Air/…" plötzlich „Book One - Air".
 *
 * Entscheidung: Der Dateiname trägt bei fast allen Releases den Serientitel —
 * welcher Ordner teilt mehr Wörter mit ihm? Bei Gleichstand gewinnt der erste
 * Ordner nur, wenn der zweite wie eine Staffel/ein Band aussieht; sonst bleibt
 * es beim zweiten (Sammelordner-Fall). MUSS mit serie_aus_zwei_ordnern() in
 * src-tauri/src/scanner.rs übereinstimmen.
 */
export function serieAusZweiOrdnern(erster, zweiter, stem) {
  const datei = titelWoerter(stem);
  if (datei.length) {
    const anteil = (ordner) => {
      const w = new Set(titelWoerter(ordner));
      return datei.filter((t) => w.has(t)).length / datei.length;
    };
    const a = anteil(erster);
    const b = anteil(zweiter);
    if (a > b) return erster;
    if (b > a) return zweiter;
  }
  return wirktWieStaffelOrdner(zweiter) ? erster : zweiter;
}

/** Liegt die Datei unter einem Staffel- oder Bonusordner? Dann ist sie Teil
 *  einer Serie und NIE ein eigenständiger Film (sonst: Geisterfilme wie „Gag"
 *  von 2006 für ein „Gag Reel.mkv"). */
function istSerienBeiwerk(root, filePath) {
  const comps = relative(root, filePath).split(sep).filter(Boolean);
  return comps.slice(0, -1).some((c) => isPureSeasonDir(c) || isExtrasDir(c));
}

/**
 * Bonusmaterial der Serie zuordnen, zu der der Ordner gehört. Die Serie wird
 * von der DATEI aus nach oben gesucht, Staffel- und Bonusordner übersprungen
 * (…\The Newsroom\Featurettes\Season 1\Inside the Episode\Amen.mkv → „The
 * Newsroom"). Gibt es die Serie (noch) nicht, bleibt die Datei draußen — beim
 * nächsten Scan mit Folgen wird sie nachgeholt.
 */
function merkeExtra(db, root, filePath, stem) {
  const ordner = relative(root, filePath).split(sep).filter(Boolean).slice(0, -1);
  const serienOrdner = [...ordner].reverse().find((c) => !isPureSeasonDir(c) && !isExtrasDir(c) && !isGenericDir(c));
  const quelle = serienOrdner != null ? stripDomainSuffix(serienOrdner) : basename(root);
  const showId = showIdForKey(showKey(quelle));
  if (!showId || !db.prepare("SELECT 1 FROM shows WHERE id = ?").get(showId)) return false;
  const { art, staffel } = extras.artUndStaffel(ordner, stem);
  extras.merken(showId, filePath, stem, art, staffel);
  return true;
}

/** Titel + Jahr eines Films aus Datei- bzw. (bei EINEM Video im Ordner) Ordnernamen. */
function filmTitel(root, f, videosImOrdner) {
  // "Film (2019)/film.mkv": der ORDNERNAME ist meist sauberer als der
  // Dateiname — genau wie bei Plex/Jellyfin, sobald er eine Jahreszahl trägt.
  // Nur ein EINZELNER Film darf seinen Titel vom Ordner nehmen: „The Matrix
  // 1-4 Pack (1999)" enthält vier Filme (gemessen 23.09.2026).
  const fromFolder = f.dir !== root && videosImOrdner === 1 ? parseTitleYear(basename(f.dir)) : null;
  const fromFile = parseTitleYear(f.stem);
  return fromFolder?.year ? fromFolder : fromFile.title.length >= 2 ? fromFile : (fromFolder ?? fromFile);
}

// ── Indizieren: Filme ───────────────────────────────────────────────────────

function indexMovies(db, root, now) {
  const insert = db.prepare(
    "INSERT INTO movies (title, year, path, added_at) VALUES (?,?,?,?) ON CONFLICT(path) DO NOTHING",
  );
  const known = db.prepare("SELECT id FROM movies WHERE path = ?");
  const loescheFilm = db.prepare("DELETE FROM movies WHERE path = ?");
  const istFolge = db.prepare("SELECT 1 FROM episode_files WHERE path = ? UNION SELECT 1 FROM episodes WHERE path = ?");
  const hand = zuordnung.alle();
  let n = 0;
  const dateien = [...walkVideos(root)];
  const jeOrdner = new Map();
  for (const f of dateien) jeOrdner.set(f.dir, (jeOrdner.get(f.dir) ?? 0) + 1);
  for (const f of dateien) {
    // Handentscheidung schlägt alles: Was der Nutzer als Folge, Bonus oder
    // ausgeblendet festgelegt hat, wird hier NICHT zum Film.
    const z = hand.get(f.path);
    if (z && handentscheidung(db, root, f, z, jeOrdner.get(f.dir), now)) {
      n++;
      continue;
    }
    {
      // „Serien & Filme": indexShows hat die Datei schon als Folge beansprucht.
      if (istFolge.get(f.path, f.path)) continue;
      // Bonusmaterial/Staffelinhalt einer Serie ist kein Film — ein früher
      // fälschlich angelegter Film-Eintrag muss jetzt verschwinden.
      if (istSerienBeiwerk(root, f.path)) {
        loescheFilm.run(f.path);
        merkeExtra(db, root, f.path, f.stem);
        continue;
      }
    }
    if (known.get(f.path)) {
      n++;
      continue;
    }
    const pick = filmTitel(root, f, jeOrdner.get(f.dir));
    insert.run(pick.title || f.stem, pick.year ?? null, f.path, now);
    n++;
    scanState.current = n;
    if (n % 25 === 0) scanState.message = `Filme indiziert: ${n}`;
  }
  return n;
}

// ── Indizieren: Serien ──────────────────────────────────────────────────────

/** Serie zu einem Key finden oder anlegen. */
function findOrCreateShow(db, key, title, year, folder, now) {
  if (key) {
    const id = showIdForKey(key);
    if (id) {
      const row = db.prepare("SELECT id FROM shows WHERE id = ?").get(id);
      if (row) {
        if (folder) db.prepare("UPDATE shows SET folder = COALESCE(folder, ?) WHERE id = ?").run(folder, id);
        return id;
      }
      db.prepare("DELETE FROM show_keys WHERE key = ?").run(key); // verwaist
    }
  }
  // Zweitchance: gleiche Bezeichnung bereits vorhanden (Altbestand ohne Key)
  const byTitle = db.prepare("SELECT id FROM shows WHERE title = ?").get(title);
  if (byTitle) {
    setShowKeyIfAbsent(key, byTitle.id);
    if (folder) db.prepare("UPDATE shows SET folder = COALESCE(folder, ?) WHERE id = ?").run(folder, byTitle.id);
    return byTitle.id;
  }
  const info = db
    .prepare("INSERT INTO shows (title, year, added_at, folder, show_key) VALUES (?,?,?,?,?)")
    .run(title, year ?? null, now, folder ?? null, key || null);
  const id = Number(info.lastInsertRowid);
  setShowKeyIfAbsent(key, id);
  return id;
}

/** Serie zu einer TMDb-ID finden oder anlegen (für Platzierungen). */
function findOrCreateShowForTmdb(db, tmdbId, fallbackTitle, now) {
  const hit = db.prepare("SELECT id FROM shows WHERE tmdb_id = ?").get(tmdbId);
  if (hit) return hit.id;
  const info = db
    .prepare("INSERT INTO shows (title, tmdb_id, added_at, identified) VALUES (?,?,?,1)")
    .run(fallbackTitle || "…", tmdbId, now);
  return Number(info.lastInsertRowid);
}

/**
 * Folge anlegen/finden. Mehrere Dateien derselben Folge (verschiedene
 * Qualitäten) landen in `episode_files`; `episodes.path` zeigt auf die beste.
 */
function upsertEpisode(db, showId, season, episode, path, epTitle, episodeEnd, now) {
  const existing = db
    .prepare("SELECT id, path FROM episodes WHERE show_id=? AND season=? AND episode=? ORDER BY COALESCE(teil,0), id LIMIT 1")
    .get(showId, season, episode);
  if (existing) {
    db.prepare("INSERT OR IGNORE INTO episode_files (episode_id, path, added_at) VALUES (?,?,?)").run(existing.id, path, now);
    return existing.id;
  }
  // Datei war vorher einer anderen Folge zugeordnet? Dann umhängen statt doppeln.
  const byPath = db.prepare("SELECT id FROM episodes WHERE path = ?").get(path);
  if (byPath) {
    db.prepare("UPDATE episodes SET show_id=?, season=?, episode=? WHERE id=?").run(showId, season, episode, byPath.id);
    return byPath.id;
  }
  const info = db
    .prepare("INSERT INTO episodes (show_id, season, episode, title, path, added_at, episode_end) VALUES (?,?,?,?,?,?,?)")
    .run(showId, season, episode, epTitle ?? null, path, now, episodeEnd ?? null);
  const id = Number(info.lastInsertRowid);
  db.prepare("INSERT OR IGNORE INTO episode_files (episode_id, path, added_at) VALUES (?,?,?)").run(id, path, now);
  return id;
}

/**
 * Eine Datei aus ihrer bisherigen Folge lösen. Hat die Folge noch andere
 * Dateien, wird die beste davon zur Hauptdatei; war es die einzige, fällt die
 * Folge weg.
 */
function loeseFolgeDatei(db, path) {
  const ef = db.prepare("SELECT id, episode_id FROM episode_files WHERE path = ?").get(path);
  if (ef) db.prepare("DELETE FROM episode_files WHERE id = ?").run(ef.id);
  const ep = ef
    ? db.prepare("SELECT id, path FROM episodes WHERE id = ?").get(ef.episode_id)
    : db.prepare("SELECT id, path FROM episodes WHERE path = ?").get(path);
  if (!ep || ep.path !== path) return;
  const rest = db
    .prepare("SELECT path FROM episode_files WHERE episode_id = ? ORDER BY COALESCE(height,0) DESC, id LIMIT 1")
    .get(ep.id);
  if (rest) hauptdateiSetzen(db, ep.id, rest.path);
  else db.prepare("DELETE FROM episodes WHERE id = ?").run(ep.id);
}

/**
 * Hauptdatei einer Folge wechseln — samt ihren Technik-Daten.
 *
 * Vorher änderte sich nur der Pfad: Laufzeit, Codec und Sprachen blieben die der alten
 * Datei. Kam eine längere Fassung dazu, endete die Zeitleiste zu früh, und die nächste
 * Folge startete mitten im Bild.
 */
function hauptdateiSetzen(db, episodeId, path) {
  const f = db.prepare("SELECT duration, vcodec, acodec, container, width, height, file_size, file_mtime, tracks FROM episode_files WHERE path=?").get(path) ?? {};
  const wert = (k) => f[k] ?? null;
  db.prepare("UPDATE episodes SET path=?, duration=?, vcodec=?, acodec=?, container=?, width=?, height=?, aspect=?, file_size=?, file_mtime=?, tracks=? WHERE id=?").run(
    path, wert("duration"), wert("vcodec"), wert("acodec"), wert("container"), wert("width"), wert("height"),
    f.width && f.height ? f.width / f.height : null, wert("file_size"), wert("file_mtime"), wert("tracks"), episodeId,
  );
}

/**
 * Aufgeteilte Folgen ("S01E12 Part1" + "Part2", "cd1/cd2", "S01E01a/b") trennen.
 *
 * Beide Dateien tragen dieselbe Folgennummer und galten deshalb als zwei QUALITÄTEN
 * derselben Folge: Abgespielt wurde nur die eine, danach kam die nächste Folge — die
 * zweite Hälfte war auf keinem Gerät erreichbar. Jetzt bekommt jeder Teil einen eigenen
 * Eintrag; „Nächste Folge" führt damit von Teil 1 zu Teil 2. Mehrere Auflösungen
 * desselben Teils bleiben Fassungen.
 */
export function teileTrennen(db) {
  const gruppen = db.prepare(
    `SELECT e.show_id, e.season, e.episode FROM episodes e JOIN episode_files f ON f.episode_id = e.id
     GROUP BY e.show_id, e.season, e.episode HAVING COUNT(*) > 1`,
  ).all();
  let n = 0;
  for (const g of gruppen) {
    const zeilen = db.prepare("SELECT * FROM episodes WHERE show_id=? AND season=? AND episode=? ORDER BY COALESCE(teil,0), id").all(g.show_id, g.season, g.episode);
    const dateien = zeilen.flatMap((z) => db.prepare("SELECT id, episode_id, path, height, added_at FROM episode_files WHERE episode_id=?").all(z.id))
      .map((f) => ({ ...f, teil: partNumber(fileStem(basename(f.path))) }));
    const teile = [...new Set(dateien.map((f) => f.teil).filter(Boolean))].sort((a, b) => a - b);
    if (teile.length < 2) continue;
    // Der bestehende Eintrag bleibt der erste Teil — daran hängt der Fortschritt.
    const basis = zeilen[0];
    for (const teil of teile) {
      const eigene = dateien.filter((f) => (f.teil ?? teile[0]) === teil).sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || a.id - b.id);
      let zeile = teil === teile[0] ? basis : zeilen.find((z) => z !== basis && z.teil === teil);
      if (!zeile) {
        const info = db.prepare(
          `INSERT INTO episodes (show_id, season, episode, teil, title, overview, still, air_date, runtime, path, added_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        ).run(g.show_id, g.season, g.episode, teil, basis.title, basis.overview, basis.still, basis.air_date, basis.runtime, `teil:${basis.id}:${teil}`, eigene[0].added_at);
        zeile = { id: Number(info.lastInsertRowid), path: null, teil };
        n++;
      }
      for (const f of eigene) if (f.episode_id !== zeile.id) db.prepare("UPDATE episode_files SET episode_id=? WHERE id=?").run(zeile.id, f.id);
      if (zeile.teil !== teil) db.prepare("UPDATE episodes SET teil=? WHERE id=?").run(teil, zeile.id);
    }
    // Erst jetzt die Pfade: Sie sind eindeutig, und ein Teil kann den des anderen übernehmen.
    const wechsel = db.prepare("SELECT id, path FROM episodes WHERE show_id=? AND season=? AND episode=?").all(g.show_id, g.season, g.episode)
      .map((z) => ({ id: z.id, ziel: db.prepare("SELECT path FROM episode_files WHERE episode_id=? AND path=?").get(z.id, z.path) ? null
        : db.prepare("SELECT path FROM episode_files WHERE episode_id=? ORDER BY COALESCE(height,0) DESC, id LIMIT 1").get(z.id)?.path }))
      .filter((z) => z.ziel);
    for (const z of wechsel) db.prepare("UPDATE episodes SET path=? WHERE id=?").run(`teil:${z.id}`, z.id);
    for (const z of wechsel) hauptdateiSetzen(db, z.id, z.ziel);
  }
  if (n) console.log(`[scan] ${n} weitere Teile aufgeteilter Folgen eingetragen`);
  return n;
}

/**
 * Datei fest an Serie/Staffel/Folge setzen (Handentscheidung, Platzierung).
 * Steht sie schon richtig, passiert NICHTS — sonst würde jeder Scan die Folge
 * neu anlegen und dabei den Gesehen-Stand (hängt an der Folgen-ID) verlieren.
 * Ist die Datei die einzige ihrer Folge und das Ziel noch frei, wandert die
 * ganze Folge mit — ihre ID und damit der Fortschritt bleiben erhalten.
 */
function dateiPlatzieren(db, showId, season, episode, path, stem, now) {
  const jetzt =
    db
      .prepare(
        "SELECT e.id, e.show_id, e.season, e.episode FROM episode_files ef JOIN episodes e ON e.id = ef.episode_id WHERE ef.path = ?",
      )
      .get(path) ?? db.prepare("SELECT id, show_id, season, episode FROM episodes WHERE path = ?").get(path);
  if (jetzt && jetzt.show_id === showId && jetzt.season === season && jetzt.episode === episode) return;
  if (jetzt) {
    const ziel = db.prepare("SELECT id FROM episodes WHERE show_id=? AND season=? AND episode=?").get(showId, season, episode);
    const dateien = db.prepare("SELECT COUNT(*) c FROM episode_files WHERE episode_id = ?").get(jetzt.id).c;
    if (!ziel && dateien <= 1) {
      // Titel/Bild der ALTEN Position passen nicht mehr — beim Zuordnen neu laden.
      db.prepare(
        "UPDATE episodes SET show_id=?, season=?, episode=?, title=NULL, overview=NULL, still=NULL, air_date=NULL WHERE id=?",
      ).run(showId, season, episode, jetzt.id);
      db.prepare("INSERT OR IGNORE INTO episode_files (episode_id, path, added_at) VALUES (?,?,?)").run(jetzt.id, path, now);
      return;
    }
    loeseFolgeDatei(db, path);
  }
  upsertEpisode(db, showId, season, episode, path, episodeTitleFromFile(stem), null, now);
}

/**
 * Eine Handentscheidung aus dem Zuordnungs-Fenster umsetzen. Gilt in JEDER
 * Bibliotheksart — auch eine Datei aus einer reinen Film-Bibliothek kann so
 * zur Folge oder zum Bonus werden. Liefert false, wenn die Entscheidung
 * unvollständig ist; dann entscheidet die Automatik.
 */
function handentscheidung(db, root, f, z, videosImOrdner, now) {
  const weg = (tab) => db.prepare(`DELETE FROM ${tab} WHERE path = ?`).run(f.path);
  switch (z.ziel) {
    case "ignorieren":
      loeseFolgeDatei(db, f.path);
      weg("movies");
      weg("extras");
      return true;
    case "film": {
      /* Auch in einer REINEN Serien-Bibliothek muss der Film ankommen —
         sonst verschwand die Datei nach „Eigenständiger Film" einfach
         (indexMovies läuft dort gar nicht; gefunden 23.09.2026, am Desktop
         genauso behoben). */
      loeseFolgeDatei(db, f.path);
      weg("extras");
      const pick = filmTitel(root, f, videosImOrdner);
      db.prepare("INSERT INTO movies (title, year, path, added_at) VALUES (?,?,?,?) ON CONFLICT(path) DO NOTHING").run(
        pick.title || f.stem, pick.year ?? null, f.path, now,
      );
      return true;
    }
    case "extra": {
      const sid = z.showTmdb ? db.prepare("SELECT id FROM shows WHERE tmdb_id = ? ORDER BY id LIMIT 1").get(z.showTmdb)?.id : null;
      if (!sid || !z.extraArt) return false;
      loeseFolgeDatei(db, f.path);
      weg("movies");
      extras.merken(sid, f.path, f.stem, z.extraArt, z.staffel);
      db.prepare("UPDATE extras SET von_hand = 1 WHERE path = ?").run(f.path);
      return true;
    }
    case "folge": {
      if (!z.showTmdb || z.staffel == null || z.episode == null) return false;
      weg("movies");
      weg("extras");
      const ziel = findOrCreateShowForTmdb(db, z.showTmdb, cleanShowTitle(showSourceName(root, f.path)), now);
      dateiPlatzieren(db, ziel, z.staffel, z.episode, f.path, f.stem, now);
      return true;
    }
    default:
      return false;
  }
}

/**
 * Handentscheidung für EINE Datei sofort umsetzen (Zuordnungs-Fenster →
 * „Übernehmen"), statt bis zum nächsten Scan zu warten. Derselbe Code wie im
 * Scan — es gibt nur eine Wahrheit.
 */
export function zuordnungSofort(path) {
  const db = openDb();
  const z = zuordnung.fuer(path);
  if (!z) return false;
  const lib = listLibraries()
    .filter((l) => liegtUnter(path, l.path))
    .sort((a, b) => b.path.length - a.path.length)[0];
  const name = basename(path);
  const f = { path, name, stem: fileStem(name), dir: dirname(path) };
  return handentscheidung(db, lib?.path ?? dirname(path), f, z, 1, Date.now());
}

function indexShows(db, root, now) {
  let n = 0;
  /* Bonusmaterial ohne Folgennummer — erst NACH der Schleife zuordnen, wenn
     alle Serien dieses Ordners sicher angelegt sind (die Reihenfolge, in der
     Ordner durchlaufen werden, ist nicht garantiert). */
  const bonus = [];
  const filmUeb = filmUeberschreibungen();
  const hand = zuordnung.alle();
  const jeOrdner = new Map();
  const dateien = [...walkVideos(root)];
  for (const f of dateien) jeOrdner.set(f.dir, (jeOrdner.get(f.dir) ?? 0) + 1);
  for (const f of dateien) {
    // per „Ist ein Film" aus einer Serie herausgelöst → steht schon in movies
    if (filmUeb.size && filmUeb.has(kleinPfad(f.path))) continue;

    /* Handentscheidung zuerst — sie kann eine Datei zur Folge einer ganz
       anderen Serie machen, zum Bonusmaterial oder Film erklären oder
       ausblenden. Ohne diesen Block ließ sich eine falsch zugeordnete
       Sprach-/Qualitätsfassung nicht wieder loswerden. */
    const z = hand.get(f.path);
    if (z && handentscheidung(db, root, f, z, jeOrdner.get(f.dir), now)) {
      n++;
      continue;
    }

    let sourceName = showSourceName(root, f.path);
    // LETZTE SICHERUNG gegen Müll-Titel: Ergibt der Ordner keinen brauchbaren
    // Namen (Release-Seite, nur Ziffern, nur eine Domain-Endung), zählt der
    // Dateiname — dort steht bei Szene-Releases immer der echte Serientitel.
    if (isJunkTitle(cleanShowTitle(sourceName))) {
      const fromFile = cleanShowTitle(f.stem);
      if (!isJunkTitle(fromFile)) sourceName = f.stem;
    }
    const key = showKey(sourceName);

    // 1) Pro-Datei-Platzierung schlägt ALLES und wird bei jedem Scan erneuert.
    const pl = placementFor(f.path);
    if (pl) {
      const target = findOrCreateShowForTmdb(db, pl.show_tmdb, cleanShowTitle(sourceName), now);
      db.prepare("DELETE FROM movies WHERE path = ?").run(f.path);
      dateiPlatzieren(db, target, pl.season, pl.episode, f.path, f.stem, now);
      n++;
      continue;
    }

    // 2) Schon indiziert? Dann Zuordnung/Nummerierung NICHT anfassen — manuelle
    //    Korrekturen sollen den Rescan überleben. Nur den Gruppen-Key festigen.
    const knownFile = db.prepare("SELECT episode_id FROM episode_files WHERE path = ?").get(f.path);
    const knownEp = knownFile
      ? db.prepare("SELECT show_id FROM episodes WHERE id = ?").get(knownFile.episode_id)
      : db.prepare("SELECT show_id FROM episodes WHERE path = ?").get(f.path);
    if (knownEp) {
      if (key) setShowKeyIfAbsent(key, knownEp.show_id);
      n++;
      continue;
    }

    // 3) Neue Datei → Position bestimmen
    const parentDir = basename(f.dir);
    const parsed = parseEpisode(f.stem, parentDir);
    let season = parsed?.season ?? null;
    let episode = parsed?.episode ?? null;
    if (season == null || episode == null) {
      // Zweite Chance über den Staffelordner (…/Staffel 2/irgendwas.mkv)
      const hint = parseSeasonFromDir(parentDir);
      if (hint != null && parsed?.episode != null) season = hint;
      else {
        /* Keine Folgennummer. Liegt die Datei in einem Staffel- oder
           Bonusordner, ist es Zusatzmaterial der Serie — sonst wird sie
           übersprungen (wie am Desktop). */
        if (istSerienBeiwerk(root, f.path)) bonus.push(f);
        continue;
      }
    }

    const title = cleanShowTitle(sourceName);
    const { year } = parseTitleYear(sourceName);
    const showId = findOrCreateShow(db, key, title || sourceName, year, showFolderOf(root, f.path), now);
    // „Serien & Filme": war die Datei vorher ein Film, darf sie nicht doppelt auftauchen.
    db.prepare("DELETE FROM movies WHERE path = ?").run(f.path);
    upsertEpisode(db, showId, season, episode, f.path, episodeTitleFromFile(f.stem), parsed?.episodeEnd ?? null, now);
    n++;
    scanState.current = n;
    if (n % 25 === 0) scanState.message = `Folgen indiziert: ${n}`;
  }
  for (const f of bonus) if (merkeExtra(db, root, f.path, f.stem)) n++;
  return n;
}

/** Absoluter Ordner der Serie (root/Serie), für lokale Bilder + .nfo. */
function showFolderOf(root, filePath) {
  const rel = relative(root, filePath);
  const comps = rel.split(sep).filter(Boolean);
  if (comps.length >= 2 && !isPureSeasonDir(comps[0])) return join(root, comps[0]);
  return root;
}

// ── Aufräumen ───────────────────────────────────────────────────────────────

/**
 * Pfad vereinheitlichen: Backslashes zu Schrägstrichen, Schrägstrich am Ende
 * weg. Unter Windows zusätzlich klein geschrieben, weil dort "C:\Filme" und
 * "c:\filme" derselbe Ordner sind.
 *
 * WICHTIG: Jeder Pfadvergleich in dieser Datei MUSS hierüber laufen. Genau
 * hier lag ein stiller Datenverlust-Fehler: Die Sicherung in pruneMissing()
 * verglich einen VEREINHEITLICHTEN Bibliothekspfad per SQL-LIKE gegen die ROH
 * gespeicherten Dateipfade. Unter Linux fällt das nicht auf (dort ändert das
 * Vereinheitlichen nichts), unter Windows fand der Vergleich nie etwas — die
 * Sicherung griff dort also gar nicht und ein leerer Mount hätte die
 * Bibliothek gelöscht. Eine Sicherung gegen Datenverlust darf nicht vom
 * Betriebssystem abhängen.
 */
const pfadNorm = (s) => {
  const n = String(s || "").replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? n.toLowerCase() : n;
};

/** Liegt `pfad` innerhalb von `wurzel`? (Mit Trennzeichen, damit "/media/tv"
 *  nicht auch "/media/tv-alt" einschließt.) */
const liegtUnter = (pfad, wurzel) => {
  const p = pfadNorm(pfad);
  const w = pfadNorm(wurzel);
  return p === w || p.startsWith(w + "/");
};

/**
 * Zeilen entfernen, deren Datei verschwunden ist — offline Platten ausgenommen.
 *
 * ZWEITE SICHERUNG (wichtig in Docker): Ein Bind-Mount auf einen Host-Pfad, den
 * es nicht (mehr) gibt, erzeugt im Container ein EXISTIERENDES, aber LEERES
 * Verzeichnis. Ohne diesen Schutz würde ein einziger solcher Scan die komplette
 * Bibliothek aus der Datenbank löschen. Deshalb: eine Bibliothek, die vorher
 * Einträge hatte und jetzt kein einziges Video mehr liefert, gilt als
 * „nicht erreichbar“ statt als „leer“.
 */
function pruneMissing(db, foundPerLibrary = new Map()) {
  const libs = listLibraries();
  // Einmal laden statt pro Bibliothek — und in JS vergleichen, damit für beide
  // Seiten dieselbe Vereinheitlichung gilt (siehe pfadNorm).
  const alleFilmPfade = db.prepare("SELECT path FROM movies").all().map((r) => r.path);
  const alleFolgenPfade = db.prepare("SELECT path FROM episodes").all().map((r) => r.path);
  const offlineRoots = libs
    .filter((l) => {
      try {
        if (!statSync(l.path).isDirectory()) return true;
      } catch {
        return true;
      }
      // existiert, lieferte aber nichts — hatten wir vorher etwas davon?
      if ((foundPerLibrary.get(l.path) ?? 0) > 0) return false;
      const quelle =
        l.kind === "movie" ? alleFilmPfade : l.kind === "mixed" ? [...alleFilmPfade, ...alleFolgenPfade] : alleFolgenPfade;
      const had = quelle.filter((p) => liegtUnter(p, l.path)).length;
      if (had > 0) {
        console.warn(
          `[scan] ACHTUNG: "${l.path}" ist eingebunden, enthält aber keine Videos mehr (vorher ${had}). ` +
            `Sieht nach einem ins Leere zeigenden Docker-Mount aus — die Einträge bleiben zur Sicherheit erhalten.`,
        );
        return true;
      }
      return false;
    })
    .map((l) => l.path);

  // Vergleich MIT Trennzeichen, sonst würde "/media/tv" auch "/media/tv-alt"
  // schützen — steckt in liegtUnter(), damit hier und bei der Sicherung oben
  // garantiert dieselbe Regel gilt.
  const isOffline = (p) => offlineRoots.some((r) => liegtUnter(p, r));
  const gone = (p) => {
    try {
      statSync(p);
      return false;
    } catch {
      return true;
    }
  };

  if (offlineRoots.length) {
    console.warn(`[scan] ${offlineRoots.length} Bibliothek(en) nicht erreichbar — deren Einträge bleiben erhalten`);
  }

  for (const r of db.prepare("SELECT id, path FROM movies").all()) {
    if (isOffline(r.path) || !gone(r.path)) continue;
    standMerken(db, { filme: [r.id] });
    db.prepare("DELETE FROM movies WHERE id = ?").run(r.id);
  }
  for (const r of db.prepare("SELECT id, episode_id, path FROM episode_files").all()) {
    if (!isOffline(r.path) && gone(r.path)) db.prepare("DELETE FROM episode_files WHERE id = ?").run(r.id);
  }
  for (const r of db.prepare("SELECT id, path FROM episodes").all()) {
    if (isOffline(r.path)) continue;
    const alt = db.prepare("SELECT path FROM episode_files WHERE episode_id = ? ORDER BY COALESCE(height,0) DESC LIMIT 1").get(r.id);
    if (gone(r.path)) {
      if (alt && !gone(alt.path)) hauptdateiSetzen(db, r.id, alt.path);
      else {
        standMerken(db, { folgen: [r.id] });
        db.prepare("DELETE FROM episodes WHERE id = ?").run(r.id);
      }
    }
  }
  standMerken(db, { serien: db.prepare("SELECT id FROM shows WHERE id NOT IN (SELECT DISTINCT show_id FROM episodes)").all().map((r) => r.id) });
  db.exec("DELETE FROM shows WHERE id NOT IN (SELECT DISTINCT show_id FROM episodes)");
  db.exec("DELETE FROM show_keys WHERE show_id NOT IN (SELECT id FROM shows)");
  // Bonusmaterial, dessen Datei (oder Serie) weg ist
  extras.aufraeumen(isOffline);
}

/** Serien, die auf derselben TMDb-ID gelandet sind, zusammenführen. */
function mergeShowsByTmdb(db) {
  const dupes = db
    .prepare("SELECT tmdb_id FROM shows WHERE tmdb_id IS NOT NULL GROUP BY tmdb_id HAVING COUNT(*) > 1")
    .all();
  for (const { tmdb_id } of dupes) {
    const rows = db.prepare("SELECT id FROM shows WHERE tmdb_id = ? ORDER BY id").all(tmdb_id);
    const survivor = rows[0].id;
    for (const r of rows.slice(1)) {
      db.prepare("UPDATE episodes SET show_id=? WHERE show_id=?").run(survivor, r.id);
      // Bonusmaterial wandert mit — sonst verschwänden die Reiter beim Zusammenlegen
      db.prepare("UPDATE extras SET show_id=? WHERE show_id=?").run(survivor, r.id);
      db.prepare("UPDATE OR IGNORE favorites SET ref_id=? WHERE media_type='show' AND ref_id=?").run(survivor, r.id);
      // Reste, die wegen des UNIQUE-Schlüssels nicht umgehängt werden konnten
      // (beide Serien standen im selben Profil auf „Meine Liste“), aufräumen.
      db.prepare("DELETE FROM favorites WHERE media_type='show' AND ref_id=?").run(r.id);
      moveShowKeys(r.id, survivor);
      db.prepare("DELETE FROM shows WHERE id=?").run(r.id);
    }
    // doppelte Folgen derselben Staffel/Nummer zu Dateivarianten zusammenlegen
    const eps = db
      .prepare("SELECT id, season, episode, teil, path FROM episodes WHERE show_id=? ORDER BY season, episode, id")
      .all(survivor);
    const seen = new Map();
    for (const e of eps) {
      const k = `${e.season}:${e.episode}:${e.teil ?? 0}`;
      const first = seen.get(k);
      if (first == null) {
        seen.set(k, e.id);
        continue;
      }
      db.prepare("UPDATE OR IGNORE episode_files SET episode_id=? WHERE episode_id=?").run(first, e.id);
      db.prepare("DELETE FROM episodes WHERE id=?").run(e.id);
    }
  }
}

// ── Zuordnen (TMDb) ─────────────────────────────────────────────────────────

/** Gemerkte Zuordnung für eine Filmdatei (über den stabilen Namens-Key). */
function movieOverride(path) {
  // Eine Handentscheidung „das ist Film X" gilt vor allem anderen.
  const z = zuordnung.fuer(path);
  if (z?.ziel === "film" && z.tmdbId) return z.tmdbId;
  const key = movieKey(fileStem(basename(path)));
  return identityOverride("movie", key);
}

/** Gemerkte Zuordnung für eine Serie (über einen ihrer Gruppen-Keys). */
function showOverride(showId) {
  for (const key of keysForShow(showId)) {
    const t = identityOverride("tv", key);
    if (t) return t;
  }
  return null;
}

async function applyMovieMatch(db, movieId, tmdbId, identified) {
  const meta = await tmdb.movieMeta(tmdbId);
  if (!meta) return false;
  db.prepare(
    `UPDATE movies SET tmdb_id=?, title=COALESCE(?, title), overview=?, tagline=?, poster=?, backdrop=?,
       genres=?, rating=?, year=COALESCE(?, year), runtime_min=?, cert=?, identified=? WHERE id=?`,
  ).run(
    tmdbId, meta.title, meta.overview, meta.tagline, meta.posterPath, meta.backdropPath,
    JSON.stringify(meta.genres), meta.rating, meta.year, meta.runtime, meta.cert, identified ? 1 : 0, movieId,
  );
  return true;
}

async function applyShowMatch(db, showId, tmdbId, identified) {
  const meta = await tmdb.showMeta(tmdbId);
  if (!meta) return false;
  db.prepare(
    `UPDATE shows SET tmdb_id=?, title=COALESCE(?, title), overview=?, tagline=?, poster=?, backdrop=?,
       genres=?, rating=?, year=COALESCE(?, year), last_year=?, status=?, runtime=?, cert=?, identified=? WHERE id=?`,
  ).run(
    tmdbId, meta.title, meta.overview, meta.tagline, meta.posterPath, meta.backdropPath,
    JSON.stringify(meta.genres), meta.rating, meta.year, meta.lastYear, meta.status, meta.runtime,
    meta.cert, identified ? 1 : 0, showId,
  );
  // Staffelposter von TMDb übernehmen (sofern nicht lokal überschrieben)
  for (const s of meta.seasons) {
    if (!s.posterPath) continue;
    const cur = db.prepare("SELECT path FROM season_art WHERE show_id=? AND season=?").get(showId, s.season);
    if (cur && isLocalRef(cur.path)) continue;
    db.prepare(
      "INSERT INTO season_art (show_id, season, path) VALUES (?,?,?) ON CONFLICT(show_id,season) DO UPDATE SET path=excluded.path",
    ).run(showId, s.season, s.posterPath);
  }
  await refreshEpisodeMeta(db, showId, tmdbId);
  return true;
}

/** Folgentitel/-bilder je Staffel nachladen (nur fehlende). */
async function refreshEpisodeMeta(db, showId, tmdbId, force = false) {
  const seasons = db.prepare("SELECT DISTINCT season FROM episodes WHERE show_id=? ORDER BY season").all(showId);
  for (const { season } of seasons) {
    const missing = db
      .prepare("SELECT COUNT(*) c FROM episodes WHERE show_id=? AND season=? AND (still IS NULL OR overview IS NULL OR title IS NULL)")
      .get(showId, season).c;
    if (!force && !missing) continue;
    const eps = await tmdb.seasonEpisodeList(tmdbId, season);
    if (!eps.length) continue;
    const up = db.prepare(
      `UPDATE episodes SET title=COALESCE(?, title), overview=COALESCE(?, overview),
         still=CASE WHEN still IS NULL OR still NOT LIKE 'local:%' THEN COALESCE(?, still) ELSE still END,
         air_date=COALESCE(?, air_date), runtime=COALESCE(?, runtime)
       WHERE show_id=? AND season=? AND episode=?`,
    );
    for (const e of eps) {
      up.run(e.title, e.overview, e.stillPath, e.airDate, e.runtime, showId, season, e.episode);
    }
  }
}

/**
 * Einmalige Migration: früher gemerkte Zuordnungen hingen am ORDNERPFAD
 * (identity_map). Die werden jetzt zusätzlich als stabiler Namens-Key
 * abgelegt, damit sie ein Umbenennen und „Bibliothek neu aufbauen“ überleben.
 */
/**
 * Müll-Schlüssel wegwerfen. Beim alten Fehlverhalten konnte „org" (aus einem
 * Sammelordner wie „www.UIndex.org") als Serien- oder Merk-Schlüssel landen.
 * Bliebe der stehen, käme die falsche Zuordnung nach jedem Scan zurück.
 */
function cleanJunkKeys(db) {
  let n = 0;
  for (const r of db.prepare("SELECT key FROM show_keys").all()) {
    if (isJunkTitle(r.key)) {
      db.prepare("DELETE FROM show_keys WHERE key = ?").run(r.key);
      n++;
    }
  }
  for (const r of db.prepare("SELECT key, kind FROM identity_keys").all()) {
    if (isJunkTitle(r.key)) {
      db.prepare("DELETE FROM identity_keys WHERE key = ? AND kind = ?").run(r.key, r.kind);
      n++;
    }
  }
  // Serien, deren Titel selbst Müll ist und die (noch) keine Folgen haben
  db.exec("DELETE FROM shows WHERE id NOT IN (SELECT DISTINCT show_id FROM episodes)");
  if (n > 0) console.log(`[scan] ${n} unbrauchbare Schlüssel entfernt (z. B. aus Release-Seiten-Ordnern)`);
}

function migrateIdentityMap(db) {
  cleanJunkKeys(db);
  if (getSetting("identity_map_migrated") === "1") return;
  let n = 0;
  for (const r of db.prepare("SELECT folder, kind, tmdb_id FROM identity_map").all()) {
    if (!r.folder || !r.tmdb_id) continue;
    if (r.kind === "show") {
      const k = showKey(basename(r.folder));
      // Müll-Schlüssel (Release-Seiten-Ordner) NICHT übernehmen — genau daraus
      // entstand die falsche Zuordnung „OrG! (Come & Play)".
      if (!isJunkTitle(k)) {
        rememberIdentityKey("tv", k, r.tmdb_id);
        n++;
      }
    } else {
      // Film: der Key hängt am DATEInamen — über die bekannten Dateien im Ordner
      const prefix = r.folder.replace(/\\/g, "/").replace(/\/+$/, "") + "/";
      for (const m of db.prepare("SELECT path FROM movies WHERE path LIKE ?").all(prefix + "%")) {
        rememberIdentityKey("movie", movieKey(fileStem(basename(m.path))), r.tmdb_id);
        n++;
      }
    }
  }
  if (n > 0) console.log(`[scan] ${n} gemerkte Zuordnungen auf stabile Schlüssel übernommen`);
  setSetting("identity_map_migrated", "1");
}

async function matchAll(db) {
  migrateIdentityMap(db);
  if (!tmdb.tmdbEnabled()) {
    setStage("warn", "Kein TMDb-Schlüssel — Metadaten übersprungen");
    console.warn("[scan] kein TMDb-Key gesetzt: keine Poster/Beschreibungen");
    return;
  }
  const autoMatch = getSetting("auto_match") !== "off";

  // ── Filme ──
  const movies = db.prepare("SELECT id, path, title, year FROM movies WHERE tmdb_id IS NULL").all();
  for (let i = 0; i < movies.length; i++) {
    const m = movies[i];
    setStage("match", `Film: ${m.title}`, i + 1, movies.length);
    // .nfo neben der Datei gewinnt (Jellyfin/Kodi-Konvention)
    const nfo = readNfo(m.path);
    const fromTag = providerId(basename(m.path)) ?? providerId(basename(dirname(m.path)));
    const forced = movieOverride(m.path) ?? nfo?.tmdbId ?? (fromTag?.kind === "tmdb" ? fromTag.id : null);
    if (forced) {
      await applyMovieMatch(db, m.id, forced, true).catch(() => {});
      continue;
    }
    if (!autoMatch) continue;
    // Rohtitel übergeben: die Fortsetzungsnummer steckt nur dort (searchQuery wirft Ziffern weg)
    const id = await tmdb.bestMovieMatch(m.title, m.year ?? null);
    if (id) await applyMovieMatch(db, m.id, id, false).catch(() => {});
  }

  // ── Serien ──
  const shows = db.prepare("SELECT id, title, year, folder FROM shows WHERE tmdb_id IS NULL").all();
  for (let i = 0; i < shows.length; i++) {
    const s = shows[i];
    setStage("match", `Serie: ${s.title}`, i + 1, shows.length);
    const nfo = s.folder ? readNfo(join(s.folder, "tvshow.nfo")) : null;
    const fromTag = s.folder ? providerId(basename(s.folder)) : null;
    const forced = showOverride(s.id) ?? nfo?.tmdbId ?? (fromTag?.kind === "tmdb" ? fromTag.id : null);
    if (forced) {
      await applyShowMatch(db, s.id, forced, true).catch(() => {});
      continue;
    }
    if (!autoMatch) continue;
    const localEps = db.prepare("SELECT COUNT(*) c FROM episodes WHERE show_id=?").get(s.id).c;
    const id = await tmdb.bestTvMatch(s.title, s.year ?? null, localEps);
    if (id) await applyShowMatch(db, s.id, id, false).catch(() => {});
  }

  // ── Nachzügler: zugeordnet, aber ohne Poster (z. B. früherer Offline-Scan).
  //    Der Merker verhindert, dass Titel OHNE Poster bei TMDb (die gibt es)
  //    bei JEDEM Scan aufs Neue abgefragt werden.
  const tried = new Set(JSON.parse(getSetting("art_retry_done") || "[]"));
  let triedChanged = false;
  for (const s of db.prepare("SELECT id, tmdb_id, identified FROM shows WHERE tmdb_id IS NOT NULL AND poster IS NULL").all()) {
    if (tried.has(`s${s.id}`)) continue;
    setStage("match", "Bilder werden nachgeladen …");
    await applyShowMatch(db, s.id, s.tmdb_id, !!s.identified).catch(() => {});
    tried.add(`s${s.id}`);
    triedChanged = true;
  }
  for (const m of db.prepare("SELECT id, tmdb_id, identified FROM movies WHERE tmdb_id IS NOT NULL AND poster IS NULL").all()) {
    if (tried.has(`m${m.id}`)) continue;
    setStage("match", "Bilder werden nachgeladen …");
    await applyMovieMatch(db, m.id, m.tmdb_id, !!m.identified).catch(() => {});
    tried.add(`m${m.id}`);
    triedChanged = true;
  }

  // ── Neue Staffeln/Folgen bereits zugeordneter Serien ──
  for (const s of db.prepare("SELECT id, tmdb_id, title FROM shows WHERE tmdb_id IS NOT NULL").all()) {
    // NUR anhand des Titels entscheiden: ein fehlendes Standbild ist bei TMDb
    // normal und würde sonst jede halbe Stunde die komplette Staffelliste
    // erneut ziehen (Rate-Limit-Risiko bei großen Bibliotheken).
    const missing = db.prepare("SELECT COUNT(*) c FROM episodes WHERE show_id=? AND title IS NULL").get(s.id).c;
    if (!missing) continue;
    setStage("match", `Neue Folgen: ${s.title}`);
    await refreshEpisodeMeta(db, s.id, s.tmdb_id).catch(() => {});
  }

  if (triedChanged) setSetting("art_retry_done", JSON.stringify([...tried].slice(-5000)));
  mergeShowsByTmdb(db);
}

// ── Bilder: lokale Dateien + erzeugte Standbilder ───────────────────────────

/**
 * Lokale Bilddateien einlesen (Plex/Jellyfin). Sie gewinnen gegen TMDb, weil
 * der Nutzer sie bewusst hingelegt hat.
 */
function applyLocalArtwork(db) {
  setStage("art", "Lokale Bilder werden gesucht …");
  // Immer BEIDE Richtungen schreiben: gefunden → setzen, nicht mehr da → auf
  // NULL zurück. Sonst zeigt die Datenbank nach dem Löschen einer poster.jpg
  // weiter auf eine verschwundene Datei und die Kachel bleibt leer, obwohl es
  // ein TMDb-Poster gäbe.
  const stillOk = (p) => {
    if (!p) return false;
    try {
      return statSync(p).isFile();
    } catch {
      return false;
    }
  };

  for (const m of db.prepare("SELECT id, path, local_poster, local_backdrop FROM movies").all()) {
    const art = findLocalArtwork(dirname(m.path), fileStem(basename(m.path)));
    const poster = art.poster ?? (stillOk(m.local_poster) ? m.local_poster : null);
    const backdrop = art.backdrop ?? (stillOk(m.local_backdrop) ? m.local_backdrop : null);
    db.prepare("UPDATE movies SET local_poster=?, local_backdrop=?, logo=COALESCE(?, logo) WHERE id=?").run(
      poster, backdrop, art.logo ? asLocalRef(art.logo) : null, m.id,
    );
  }
  for (const s of db.prepare("SELECT id, folder, local_poster, local_backdrop FROM shows WHERE folder IS NOT NULL").all()) {
    const art = findLocalArtwork(s.folder, null);
    const poster = art.poster ?? (stillOk(s.local_poster) ? s.local_poster : null);
    const backdrop = art.backdrop ?? (stillOk(s.local_backdrop) ? s.local_backdrop : null);
    db.prepare("UPDATE shows SET local_poster=?, local_backdrop=?, logo=COALESCE(?, logo) WHERE id=?").run(
      poster, backdrop, art.logo ? asLocalRef(art.logo) : null, s.id,
    );
    for (const [season, file] of findSeasonArtwork(s.folder)) {
      db.prepare(
        "INSERT INTO season_art (show_id, season, path) VALUES (?,?,?) ON CONFLICT(show_id,season) DO UPDATE SET path=excluded.path",
      ).run(s.id, season, asLocalRef(file));
    }
  }
  // Folgenbilder, die als Datei danebenliegen ("… S01E01-thumb.jpg"). Selbst
  // erzeugte Standbilder (still_generated=1) werden dabei nicht überschrieben.
  for (const e of db.prepare("SELECT id, path FROM episodes WHERE still_generated = 0").all()) {
    const art = findLocalArtwork(dirname(e.path), fileStem(basename(e.path)));
    if (art.thumb) db.prepare("UPDATE episodes SET local_still=? WHERE id=?").run(art.thumb, e.id);
  }
}

/**
 * Fehlende Folgenbilder aus dem Video schneiden (wie Jellyfin). Bewusst
 * begrenzt, damit ein Erst-Scan nicht stundenlang die CPU blockiert.
 *
 * Läuft NACH dem Auslesen der Videodaten — sonst ist die Laufzeit noch
 * unbekannt und es würde stur bei Sekunde 300 geschnitten (bei kürzeren
 * Folgen kommt dabei gar nichts heraus).
 */
async function generateMissingStills(db, limit = 60) {
  if (getSetting("generate_stills") === "off") return;
  const rows = db
    .prepare(
      `SELECT id, path, duration FROM episodes
       WHERE still IS NULL AND local_still IS NULL AND still_generated = 0 LIMIT ?`,
    )
    .all(limit);
  if (!rows.length) return;
  setStage("art", "Folgenbilder werden erzeugt …", 0, rows.length);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    scanState.current = i + 1;
    // 25 % der Laufzeit (max. 7 min) trifft fast immer eine aussagekräftige Szene
    const at = r.duration ? Math.min(r.duration * 0.25, 420) : 60;
    const file = await makeStill(r.path, at, 480);
    if (file) {
      db.prepare("UPDATE episodes SET local_still=?, still_generated=1 WHERE id=?").run(file, r.id);
    } else {
      // Fehlschlag NICHT als "erledigt" merken — sonst bliebe die Folge für
      // immer ohne Bild. Beim nächsten Scan wird es erneut versucht.
      db.prepare("UPDATE episodes SET still_generated=0 WHERE id=?").run(r.id);
    }
  }
}

// ── Technik: Auflösung/Codecs ───────────────────────────────────────────────

/** Wurde eine bekannte Datei ersetzt oder war sie beim letzten Lesen noch nicht fertig
 *  kopiert? Dann ihre Technik-Daten leeren, damit sie neu gelesen werden. */
function geaenderteDateien(db) {
  let n = 0;
  for (const tab of ["movies", "episodes", "extras", "episode_files"]) {
    for (const r of db.prepare(`SELECT id, path, file_size, file_mtime FROM ${tab} WHERE file_size IS NOT NULL`).all()) {
      let st;
      try { st = statSync(r.path); } catch { continue; }
      if (st.size === Number(r.file_size) && Math.round(st.mtimeMs) === Number(r.file_mtime)) continue;
      db.prepare(`UPDATE ${tab} SET duration=NULL, width=NULL, height=NULL, tracks=NULL, file_size=NULL, file_mtime=NULL WHERE id=?`).run(r.id);
      db.prepare("DELETE FROM trickplay WHERE path=?").run(r.path);
      n++;
    }
  }
  if (n) console.log(`[scan] ${n} geänderte Dateien werden neu gelesen`);
}
const dateiStand = (path) => { try { const st = statSync(path); return [st.size, Math.round(st.mtimeMs)]; } catch { return [null, null]; } };

async function probeMissing(db, limit = 400) {
  geaenderteDateien(db);
  const rows = [
    /* file_size leer: vor 3.8.0 gelesen, die Angaben können zu einer früheren Datei
       gehören. Nach und nach auffrischen, offene Einträge zuerst; zufällige Reihenfolge,
       damit nicht erreichbare Dateien die übrigen nicht aufhalten. */
    ...["movie", "episode"].flatMap((t) => db.prepare(
      `SELECT '${t}' t, id, path FROM ${t}s WHERE duration IS NULL OR width IS NULL OR file_size IS NULL
       ORDER BY duration IS NOT NULL AND width IS NOT NULL, RANDOM() LIMIT ?`).all(limit)),
    // Bonusmaterial: für die Qualitätsanzeige und die Direktwiedergabe im Browser
    ...db.prepare("SELECT 'extra' t, id, path FROM extras WHERE duration IS NULL LIMIT ?").all(limit),
  ];
  // Zweitdateien (Qualitätsvarianten) IMMER mitprüfen — auch wenn oben nichts
  // offen ist. Vorher stand hier ein vorzeitiges return, wodurch nachträglich
  // hinzugefügte 4K-Fassungen nie vermessen und nie zur Hauptdatei wurden.
  const variants = db.prepare("SELECT id, path FROM episode_files WHERE width IS NULL LIMIT ?").all(limit);
  if (rows.length || variants.length) {
    setStage("probe", "Video-Infos werden gelesen …", 0, rows.length + variants.length);
  }
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    scanState.current = i + 1;
    const info = await ffprobe(r.path);
    if (!info) continue;
    const table = r.t === "movie" ? "movies" : r.t === "extra" ? "extras" : "episodes";
    const aspect = info.width && info.height ? info.width / info.height : null;
    db.prepare(
      `UPDATE ${table} SET duration=?, vcodec=?, acodec=?, container=?, width=?, height=?, aspect=?, file_size=?, file_mtime=? WHERE id=?`,
    ).run(info.duration, info.vcodec, info.acodec, info.container, info.width, info.height, aspect, ...dateiStand(r.path), r.id);
  }
  for (let i = 0; i < variants.length; i++) {
    const f = variants[i];
    scanState.current = rows.length + i + 1;
    const info = await ffprobe(f.path);
    if (!info) continue;
    db.prepare(
      "UPDATE episode_files SET width=?, height=?, duration=?, vcodec=?, acodec=?, container=?, file_size=?, file_mtime=? WHERE id=?",
    ).run(info.width, info.height, info.duration, info.vcodec, info.acodec, info.container, ...dateiStand(f.path), f.id);
  }
  // Beste Datei als Hauptdatei der Folge setzen — nur für Folgen, die wirklich
  // mehrere Dateien haben (spart bei großen Bibliotheken tausende Abfragen).
  const multi = db
    .prepare("SELECT episode_id FROM episode_files GROUP BY episode_id HAVING COUNT(*) > 1")
    .all();
  for (const { episode_id } of multi) {
    const e = db.prepare("SELECT id, path FROM episodes WHERE id=?").get(episode_id);
    if (!e) continue;
    const dateien = db
      .prepare("SELECT path, duration FROM episode_files WHERE episode_id=? ORDER BY COALESCE(height,0) DESC, id ASC")
      .all(e.id);
    /* Die höchste Auflösung gewinnt — aber nur, wenn die Datei auch vollständig ist. Ein
       „Sample" oder ein abgebrochener Download in 4K verdrängte sonst die ganze Folge. */
    const laengste = Math.max(0, ...dateien.map((f) => f.duration ?? 0));
    const best = dateien.find((f) => (f.duration ?? 0) >= laengste * 0.8) ?? dateien[0];
    if (best && best.path !== e.path) hauptdateiSetzen(db, e.id, best.path);
  }
}

// ── Fortschritt, der für noch unbekannte Medien ankam ───────────────────────

export function applyPendingProgress(db) {
  const rows = db.prepare("SELECT * FROM pending_progress").all();
  for (const p of rows) {
    let refId = null;
    if (p.media_type === "movie") {
      refId = db.prepare("SELECT id FROM movies WHERE tmdb_id = ?").get(p.tmdb_id)?.id ?? null;
    } else {
      refId =
        db
          .prepare(
            "SELECT e.id FROM episodes e JOIN shows s ON s.id=e.show_id WHERE s.tmdb_id=? AND e.season=? AND e.episode=? ORDER BY COALESCE(e.teil,0), e.id LIMIT 1",
          )
          .get(p.tmdb_id, p.season, p.episode)?.id ?? null;
    }
    if (refId == null) continue;
    db.prepare(
      `INSERT INTO progress (profile_id, media_type, ref_id, position, duration, watched, updated_at)
       VALUES (?,?,?,?,?,?,?)
       ON CONFLICT(profile_id, media_type, ref_id) DO UPDATE SET
         position=excluded.position, duration=excluded.duration, watched=excluded.watched, updated_at=excluded.updated_at
       WHERE excluded.updated_at > progress.updated_at`,
    ).run(p.profile_id, p.media_type, refId, p.position, p.duration, p.watched, p.updated_at);
    db.prepare(
      "DELETE FROM pending_progress WHERE profile_id=? AND media_type=? AND tmdb_id=? AND season=? AND episode=?",
    ).run(p.profile_id, p.media_type, p.tmdb_id, p.season, p.episode);
  }
}

/** Eine Bibliothek wurde entfernt — die daraus gescannten Einträge löschen. */
export function removeLibraryContent(libPath, kind) {
  const db = openDb();
  const norm = (p) => p.replace(/\\/g, "/").replace(/\/+$/, "");
  const prefix = norm(libPath) + "/";
  if (kind === "movie" || kind === "mixed") {
    const del = db.prepare("DELETE FROM movies WHERE id = ?");
    for (const r of db.prepare("SELECT id, path FROM movies").all()) {
      if (!norm(r.path).startsWith(prefix)) continue;
      standMerken(db, { filme: [r.id] });
      del.run(r.id);
    }
  }
  if (kind !== "movie") {
    for (const r of db.prepare("SELECT id, path FROM extras").all()) {
      if (norm(r.path).startsWith(prefix)) db.prepare("DELETE FROM extras WHERE id = ?").run(r.id);
    }
    for (const r of db.prepare("SELECT id, path FROM episode_files").all()) {
      if (norm(r.path).startsWith(prefix)) db.prepare("DELETE FROM episode_files WHERE id = ?").run(r.id);
    }
    const del = db.prepare("DELETE FROM episodes WHERE id = ?");
    for (const r of db.prepare("SELECT id, path FROM episodes").all()) {
      if (!norm(r.path).startsWith(prefix)) continue;
      standMerken(db, { folgen: [r.id] });
      del.run(r.id);
    }
    standMerken(db, { serien: db.prepare("SELECT id FROM shows WHERE id NOT IN (SELECT DISTINCT show_id FROM episodes)").all().map((r) => r.id) });
    db.exec("DELETE FROM shows WHERE id NOT IN (SELECT DISTINCT show_id FROM episodes)");
    db.exec("DELETE FROM show_keys WHERE show_id NOT IN (SELECT id FROM shows)");
    db.exec("DELETE FROM extras WHERE show_id NOT IN (SELECT id FROM shows)");
  }
}

/** Manuelle Zuordnung merken (wird bei jedem Scan wieder angewandt). */
export function rememberShowIdentity(db, showId, tmdbId) {
  for (const key of keysForShow(showId)) rememberIdentityKey("tv", key, tmdbId);
  const row = db.prepare("SELECT title FROM shows WHERE id=?").get(showId);
  if (row?.title) rememberIdentityKey("tv", showKey(row.title), tmdbId);
}

export function rememberMovieIdentity(db, moviePath, tmdbId) {
  rememberIdentityKey("movie", movieKey(fileStem(basename(moviePath))), tmdbId);
}

// ── Scan-Lauf ───────────────────────────────────────────────────────────────

let rerunRequested = false;

export async function scanLibrary() {
  if (scanState.running) {
    rerunRequested = true;
    return;
  }
  scanState.running = true;
  setStage("start", "Scan gestartet …");
  const db = openDb();
  const now = Date.now();
  const t0 = Date.now();
  try {
    // 1) Indizieren
    const foundPerLibrary = new Map();
    for (const lib of listLibraries()) {
      try {
        if (!statSync(lib.path).isDirectory()) {
          console.warn(`[scan] Bibliothek nicht erreichbar: ${lib.path}`);
          continue;
        }
      } catch {
        console.warn(`[scan] Bibliothek nicht erreichbar: ${lib.path}`);
        continue;
      }
      setStage("index", `Durchsuche ${lib.path}`);
      /* „Serien & Filme": erst die Folgen einsammeln (klare SxxEyy-Muster),
         danach alles, was dabei nicht Folge oder Bonus wurde, als Film. */
      const n =
        lib.kind === "movie"
          ? indexMovies(db, lib.path, now)
          : lib.kind === "mixed"
            ? indexShows(db, lib.path, now) + indexMovies(db, lib.path, now)
            : indexShows(db, lib.path, now);
      foundPerLibrary.set(lib.path, n);
    }

    // 2) Aufräumen (vor dem Zuordnen, damit keine Karteileichen abgefragt werden)
    setStage("index", "Dateien indiziert");
    pruneMissing(db, foundPerLibrary);
    teileTrennen(db);

    // 3) TMDb
    await matchAll(db);

    // 4) Technik (Laufzeit/Auflösung) — MUSS vor dem Bildschnitt laufen,
    //    weil die Schnittposition aus der Laufzeit berechnet wird
    await probeMissing(db);

    // 5) Bilder
    applyLocalArtwork(db);
    await generateMissingStills(db);

    // 6) Fortschritt neu verknüpfen
    applyPendingProgress(db);
    standZurueck(db);

    scanState.shows = db.prepare("SELECT COUNT(*) c FROM shows").get().c;
    scanState.episodes = db.prepare("SELECT COUNT(*) c FROM episodes").get().c;
    scanState.movies = db.prepare("SELECT COUNT(*) c FROM movies").get().c;
    scanState.lastResult = "ok";
    console.log(
      `[scan] fertig in ${((Date.now() - t0) / 1000).toFixed(1)} s — ${scanState.shows} Serien / ${scanState.episodes} Folgen / ${scanState.movies} Filme`,
    );
  } catch (e) {
    scanState.lastResult = String(e);
    console.error("[scan] fehlgeschlagen:", e);
  } finally {
    scanState.lastRun = Date.now();
    scanState.running = false;
    setStage("", "");
    if (rerunRequested) {
      rerunRequested = false;
      void scanLibrary();
    }
  }
}

/** Vollständige Metadaten-Auffrischung (Einstellungen → "Metadaten neu laden"). */
export async function refreshAllMetadata() {
  const db = openDb();
  scanState.running = true;
  try {
    const shows = db.prepare("SELECT id, tmdb_id, identified, title FROM shows WHERE tmdb_id IS NOT NULL").all();
    for (let i = 0; i < shows.length; i++) {
      setStage("match", `Serie: ${shows[i].title}`, i + 1, shows.length);
      await applyShowMatch(db, shows[i].id, shows[i].tmdb_id, !!shows[i].identified).catch(() => {});
      await refreshEpisodeMeta(db, shows[i].id, shows[i].tmdb_id, true).catch(() => {});
    }
    const movies = db.prepare("SELECT id, tmdb_id, identified, title FROM movies WHERE tmdb_id IS NOT NULL").all();
    for (let i = 0; i < movies.length; i++) {
      setStage("match", `Film: ${movies[i].title}`, i + 1, movies.length);
      await applyMovieMatch(db, movies[i].id, movies[i].tmdb_id, !!movies[i].identified).catch(() => {});
    }
    applyLocalArtwork(db);
  } finally {
    scanState.running = false;
    setStage("", "");
  }
}

export { applyShowMatch, applyMovieMatch, refreshEpisodeMeta };
