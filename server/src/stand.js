// ============================================================================
// Fortschritt und „Meine Liste" über das Verschwinden einer Datei hinweg retten.
//
// WARUM: Beides hängt an der Nummer des Bibliothekseintrags. Fällt der Eintrag weg und
// kommt mit neuer Nummer wieder, war alles weg — bei „Bibliothek neu aufbauen" (obwohl
// der Dialog das Gegenteil verspricht), nach dem Umbenennen einer Filmdatei und sogar,
// wenn ein Serienordner nur einen einzigen Suchlauf lang nicht erreichbar war.
//
// Vor jedem Löschen wird der Stand hier abgelegt und nach dem Suchlauf dem
// wiedergefundenen Titel zurückgegeben. Wiedererkannt wird er am Pfad, an der
// TMDb-Nummer oder an der Dateigröße (umbenannte Datei).
// ============================================================================
import { basename } from "node:path";

const TAG = 24 * 3600_000;
/** Was nach einem Jahr nicht wieder aufgetaucht ist, kommt nicht mehr. */
const AUFHEBEN_MS = 365 * TAG;

export function standSchema(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS verwaister_stand (
    profile_id INTEGER NOT NULL,
    art TEXT NOT NULL CHECK (art IN ('fortschritt','liste')),
    media_type TEXT NOT NULL,
    schluessel TEXT NOT NULL,
    tmdb_id INTEGER, serie TEXT, season INTEGER, episode INTEGER, teil INTEGER, groesse INTEGER,
    position REAL, duration REAL, watched INTEGER,
    stand INTEGER NOT NULL, gemerkt INTEGER NOT NULL,
    PRIMARY KEY (profile_id, art, media_type, schluessel))`);
}

/** Stand zu gleich gelöschten Einträgen ablegen und die dann verwaisten Zeilen entfernen. */
export function standMerken(db, { filme = [], folgen = [], serien = [] }) {
  const jetzt = Date.now();
  const ablegen = db.prepare(`INSERT INTO verwaister_stand VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(profile_id, art, media_type, schluessel) DO UPDATE SET position=excluded.position, duration=excluded.duration,
      watched=excluded.watched, stand=excluded.stand, gemerkt=excluded.gemerkt, tmdb_id=COALESCE(excluded.tmdb_id, tmdb_id), groesse=COALESCE(excluded.groesse, groesse)
    WHERE excluded.stand >= verwaister_stand.stand`);
  const fortschritt = (typ, id, w) => {
    for (const p of db.prepare("SELECT * FROM progress WHERE media_type=? AND ref_id=?").all(typ, id))
      ablegen.run(p.profile_id, "fortschritt", typ, w.schluessel, w.tmdb ?? null, w.serie ?? null, w.season ?? null, w.episode ?? null, w.teil ?? null, w.groesse ?? null, p.position, p.duration, p.watched, p.updated_at, jetzt);
    db.prepare("DELETE FROM progress WHERE media_type=? AND ref_id=?").run(typ, id);
  };
  const liste = (typ, id, w) => {
    for (const f of db.prepare("SELECT * FROM favorites WHERE media_type=? AND ref_id=?").all(typ, id))
      ablegen.run(f.profile_id, "liste", typ, w.schluessel, w.tmdb ?? null, w.serie ?? null, null, null, null, w.groesse ?? null, null, null, null, f.added_at, jetzt);
    db.prepare("DELETE FROM favorites WHERE media_type=? AND ref_id=?").run(typ, id);
  };
  for (const id of filme) {
    const m = db.prepare("SELECT path, tmdb_id, file_size FROM movies WHERE id=?").get(id);
    if (!m) continue;
    const w = { schluessel: m.path, tmdb: m.tmdb_id, groesse: m.file_size };
    fortschritt("movie", id, w); liste("movie", id, w);
  }
  for (const id of folgen) {
    const e = db.prepare("SELECT e.path, e.season, e.episode, e.teil, e.file_size, s.tmdb_id, s.title serie FROM episodes e LEFT JOIN shows s ON s.id=e.show_id WHERE e.id=?").get(id);
    if (e) fortschritt("episode", id, { schluessel: e.path, tmdb: e.tmdb_id, serie: e.serie, season: e.season, episode: e.episode, teil: e.teil, groesse: e.file_size });
  }
  for (const id of serien) {
    const s = db.prepare("SELECT title, tmdb_id FROM shows WHERE id=?").get(id);
    if (s) liste("show", id, { schluessel: s.tmdb_id ? `tmdb:${s.tmdb_id}` : s.title, tmdb: s.tmdb_id, serie: s.title });
  }
}

/** Nach dem Suchlauf: abgelegten Stand wiedergefundenen Titeln zurückgeben. */
export function standZurueck(db) {
  let n = 0;
  // Nur ein EINDEUTIGER Treffer zählt; lieber nichts zurückgeben als beim falschen Film.
  const eindeutig = (sql, ...werte) => { const r = db.prepare(sql).all(...werte); return r.length === 1 ? r[0].id : null; };
  const film = (r) =>
    db.prepare("SELECT id FROM movies WHERE path=?").get(r.schluessel)?.id
    ?? (r.tmdb_id ? db.prepare("SELECT id FROM movies WHERE tmdb_id=? ORDER BY COALESCE(height,0) DESC, id LIMIT 1").get(r.tmdb_id)?.id : null)
    ?? (r.groesse > 0 ? eindeutig("SELECT id FROM movies WHERE file_size=? LIMIT 2", r.groesse) : null)
    ?? eindeutig("SELECT id FROM movies WHERE path LIKE ? ESCAPE '\\' LIMIT 2", "%" + basename(r.schluessel).replace(/[\\%_]/g, "\\$&"));
  const serie = (r) =>
    (r.tmdb_id ? db.prepare("SELECT id FROM shows WHERE tmdb_id=? ORDER BY id LIMIT 1").get(r.tmdb_id)?.id : null)
    ?? (r.serie ? eindeutig("SELECT id FROM shows WHERE title=? LIMIT 2", r.serie) : null);
  const folge = (r) => {
    const datei = db.prepare("SELECT id FROM episodes WHERE path=?").get(r.schluessel)?.id
      ?? db.prepare("SELECT episode_id id FROM episode_files WHERE path=?").get(r.schluessel)?.id;
    if (datei) return datei;
    const s = serie(r);
    return s ? db.prepare("SELECT id FROM episodes WHERE show_id=? AND season=? AND episode=? AND COALESCE(teil,1)=COALESCE(?,1) ORDER BY id LIMIT 1").get(s, r.season, r.episode, r.teil)?.id : null;
  };
  const weg = db.prepare("DELETE FROM verwaister_stand WHERE profile_id=? AND art=? AND media_type=? AND schluessel=?");
  for (const r of db.prepare("SELECT * FROM verwaister_stand").all()) {
    const id = { movie: film, episode: folge, show: serie }[r.media_type]?.(r) ?? null;
    if (id == null) {
      if (Date.now() - r.gemerkt > AUFHEBEN_MS) weg.run(r.profile_id, r.art, r.media_type, r.schluessel);
      continue;
    }
    if (r.art === "fortschritt") {
      db.prepare(`INSERT INTO progress (profile_id, media_type, ref_id, position, duration, watched, updated_at) VALUES (?,?,?,?,?,?,?)
        ON CONFLICT(profile_id, media_type, ref_id) DO UPDATE SET position=excluded.position, duration=excluded.duration, watched=excluded.watched, updated_at=excluded.updated_at
        WHERE excluded.updated_at > progress.updated_at`).run(r.profile_id, r.media_type, id, r.position ?? 0, r.duration ?? 0, r.watched ?? 0, r.stand);
    } else {
      // In der Zwischenzeit auf einem anderen Gerät von der Liste genommen? Dann bleibt es dabei.
      const entfernt = r.tmdb_id && db.prepare("SELECT 1 FROM favorite_sync WHERE profile_id=? AND media_type=? AND tmdb_id=? AND removed=1 AND updated_at>?").get(r.profile_id, r.media_type, r.tmdb_id, r.stand);
      if (!entfernt) db.prepare("INSERT OR IGNORE INTO favorites (profile_id, media_type, ref_id, added_at) VALUES (?,?,?,?)").run(r.profile_id, r.media_type, id, r.stand);
    }
    weg.run(r.profile_id, r.art, r.media_type, r.schluessel);
    n++;
  }
  if (n) console.log(`[scan] Fortschritt und Merkliste von ${n} Einträgen wieder zugeordnet`);
  return n;
}
