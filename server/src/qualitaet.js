// ============================================================================
// Qualitätsstufen — EINE Wahrheit für MP4-Umwandlung (stream.js), HLS (hls.js)
// und die Auswahl, die die Apps anzeigen.
//
// WARUM ES DIESE DATEI GIBT
// Gemeldet: "Man kann die Qualität des Videos nicht ändern (wichtig, wenn
// schlechtes Internet), aber sie ändert sich auch nicht von selbst."
// Die Stufen standen vorher doppelt in stream.js und hls.js, die kleinste war
// 480p mit 2 Mbit/s. Unterwegs mit 1 Mbit/s ruckelte also selbst "niedrig".
// Deshalb gibt es jetzt zwei kleinere Stufen, und der Server sagt den Apps zu
// jeder Datei, welche Stufen überhaupt etwas bringen und was sie kosten.
//
// Die Namen low/medium/high/original bleiben: Ältere Apps schicken genau die.
// ============================================================================

/** @type {Record<string, null | {height:number, video:number, audio:number}>} kbit/s */
export const STUFEN = {
  original: null,                                  // Auflösung behalten, nur Codec wandeln
  high: { height: 1080, video: 8000, audio: 160 },
  medium: { height: 720, video: 4000, audio: 160 },
  low: { height: 480, video: 2000, audio: 128 },
  mini: { height: 360, video: 900, audio: 96 },
  minimal: { height: 240, video: 400, audio: 64 },
};

/**
 * Um wie viel kleiner wird das Bild? „1080p" heißt höchstens 1920×1080: Ein Kinofilm in
 * 3840×1600 wird 1920×800. Nur nach der Höhe gerechnet kämen 2592×1080 heraus — mehr, als
 * H.264 Level 4.1 erlaubt, und deutlich langsamer umzuwandeln.
 */
export const verkleinerung = (s, width, height) =>
  Math.min(1, height > 0 ? s.height / height : 1, width > 0 ? (s.height * 16) / 9 / width : 1);

/**
 * Eine Stufe, angepasst an die Datei: { height, video, audio } oder null (Original).
 *
 * Kleineres Bild soll auch WENIGER Daten heißen. Mit den festen Werten hätte „720p"
 * bei einer sparsamen 1080p-Datei (2 Mbit/s) das Doppelte des Originals verbraucht —
 * wer wegen schlechtem Internet herunterschaltet, bekäme also das Gegenteil.
 */
export function stufe(name, { width, height, kbps } = {}) {
  const s = Object.hasOwn(STUFEN, String(name)) ? STUFEN[name] : null;
  if (!s || !(kbps > 0)) return s;
  const kleiner = verkleinerung(s, width, height);
  const anteil = kleiner < 1 ? kleiner ** 1.2 : 0.85;
  return { ...s, video: Math.min(s.video, Math.max(250, Math.round(kbps * anteil) - s.audio)) };
}

/** Mittlere Datenrate der ganzen Datei in kbit/s (Bild + Ton), sonst null. */
export function kbpsAus(size, duration) {
  if (!(size > 0) || !(duration > 0)) return null;
  return Math.max(1, Math.round((size * 8) / duration / 1000));
}

/**
 * Welche Stufen lohnen sich für diese Datei?
 *
 * Eine Stufe wird nur angeboten, wenn sie wirklich etwas spart: kleinere
 * Auflösung ODER deutlich weniger Daten als das Original. "1080p" bei einer
 * 480p-Datei anzubieten wäre gelogen — es würde nur unnötig umgewandelt.
 * Unbekannte Höhe/Datenrate: lieber alle anbieten als keine.
 */
export function stufenFuer({ width, height, kbps } = {}) {
  return Object.entries(STUFEN)
    .filter(([, s]) => s)
    .filter(([, s]) => {
      const gesamt = s.video + s.audio;
      if (!height && !kbps) return true;
      return (height ? verkleinerung(s, width, height) < 0.98 : false) || (kbps ? gesamt < kbps * 0.85 : !height);
    })
    .map(([id, s]) => { const q = stufe(id, { width, height, kbps }); return { id, height: height ? Math.min(s.height, height) : s.height, kbps: q.video + q.audio }; });
}

/** ffmpeg-Argumente für das Bild (libx264). `original` begrenzt nicht. */
export function bildArgs(q) {
  const args = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p"];
  if (q) {
    args.push(
      "-vf", `scale=w=min(iw\\,${Math.round((q.height * 16) / 9 / 2) * 2}):h=min(ih\\,${q.height}):force_original_aspect_ratio=decrease:force_divisible_by=2`,
      "-maxrate", `${q.video}k`,
      // Zwei Sekunden Puffer: bei einer Sekunde pumpt die Bildqualität sichtbar.
      "-bufsize", `${q.video * 2}k`,
    );
  }
  return args;
}

/** ffmpeg-Argumente für den Ton. Kleine Stufen brauchen keinen 160k-Ton. */
export const tonArgs = (q) => ["-c:a", "aac", "-ac", "2", "-b:a", `${q?.audio ?? 160}k`];
