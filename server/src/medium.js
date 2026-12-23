// ============================================================================
// Eine abspielbare Datei nachschlagen — immer mit AKTUELLEN Technik-Daten.
//
// WARUM: "Manche Folgen sind ja so komisch abgecuttet."
// Laufzeit, Codecs und Auflösung wurden beim ersten Scan gelesen und danach nie
// wieder. Wurde eine Datei zu diesem Zeitpunkt gerade noch kopiert oder später
// durch eine andere Fassung ersetzt (gleicher Name!), blieb für immer die alte,
// zu kurze Laufzeit stehen: Die Zeitleiste endete zu früh, und die nächste Folge
// startete mitten im Bild. Deshalb wird jetzt vor jeder Wiedergabe mit einem
// einzigen stat() geprüft, ob Größe oder Änderungszeit noch stimmen — nur bei
// einer Abweichung läuft ffprobe erneut.
//
// Dazu kommen Qualitätsvarianten (Tabelle episode_files): Bisher spielte der
// Webplayer beim Wechsel der Version immer wieder die Hauptdatei ab, weil nur
// die Folgen-ID übertragen wurde. `dateiId` wählt jetzt die richtige Datei.
// ============================================================================
import { statSync } from "node:fs";
import { openDb } from "./db.js";
import { ffprobe } from "./stream.js";
import { kbpsAus } from "./qualitaet.js";

const TABELLE = { movie: "movies", episode: "episodes", extra: "extras" };
export const tabelleVon = (typ) => TABELLE[typ] ?? "episodes";

/** Roher Datenbankeintrag, ohne Dateizugriff. */
export const mediumZeile = (typ, id) =>
  openDb().prepare(`SELECT * FROM ${tabelleVon(typ)} WHERE id = ?`).get(Number(id)) ?? null;

/**
 * Zeile plus aktuelle Technik-Daten der gewählten Datei.
 *
 * @param {"movie"|"episode"|"extra"} typ
 * @param {number} id
 * @param {number|null} dateiId  episode_files.id einer Qualitätsvariante
 * @returns {Promise<object|null>} Zeile mit path/duration/…/size/kbps/datei
 */
export async function medium(typ, id, dateiId = null) {
  const db = openDb();
  const zeile = mediumZeile(typ, id);
  if (!zeile) return null;

  let row = zeile, tabelle = tabelleVon(typ), rowId = zeile.id, datei = null;
  if (typ === "episode" && dateiId) {
    const variante = db.prepare("SELECT * FROM episode_files WHERE id=? AND episode_id=?").get(Number(dateiId), zeile.id);
    if (!variante) return null;
    if (variante.path !== zeile.path) {
      // Titel, Intro usw. kommen von der Folge, die Technik von der Variante.
      row = { ...zeile, tracks: null, aspect: null };
      for (const k of ["path", "duration", "vcodec", "acodec", "container", "width", "height", "file_size", "file_mtime", "tracks"]) row[k] = variante[k] ?? null;
      tabelle = "episode_files"; rowId = variante.id; datei = variante.id;
    }
  }

  let st = null;
  try { st = statSync(row.path); } catch { /* fehlende Datei meldet der Aufrufer */ }
  const size = st?.size ?? null;
  const mtime = st ? Math.round(st.mtimeMs) : null;
  const geaendert = !!st && (row.file_size == null || Number(row.file_size) !== size || Number(row.file_mtime) !== mtime);
  if (st && (geaendert || !row.vcodec || !row.duration)) {
    const info = await ffprobe(row.path);
    if (info && (info.duration || info.vcodec)) {
      row = { ...row, ...info };
      const technik = [info.duration, info.vcodec, info.acodec, info.container, info.width, info.height, size, mtime];
      try {
        // Spuren gehören zur alten Datei und werden beim Abspielen neu gelesen.
        // Ausnahme: Der erste Besuch nach dem Update (file_size noch leer) —
        // da ist die Datei meist unverändert und der Stand weiter gültig.
        const neuFassung = zeile.file_size != null || datei != null;
        db.prepare(`UPDATE ${tabelle} SET duration=?, vcodec=?, acodec=?, container=?, width=?, height=?, file_size=?, file_mtime=?${neuFassung ? ", tracks=NULL" : ""} WHERE id=?`)
          .run(...technik, rowId);
        if (neuFassung) {
          row.tracks = null;
          // Die Vorschaubilder zeigen noch die alte Fassung.
          db.prepare("DELETE FROM trickplay WHERE path=?").run(row.path);
        }
      } catch (e) { console.warn("[medium]", e.message); }
    }
  }
  return { ...row, size, kbps: kbpsAus(size, row.duration), datei, tabelle, rowId };
}
