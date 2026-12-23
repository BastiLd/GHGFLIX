// Videoqualität wählen und an die Verbindung anpassen — für Handy, TV und Web.
// Reine Logik ohne Player und ohne Netz: Die Apps melden, was sie sehen
// (stockt / läuft / gemessen), und bekommen zurück, was zu tun ist.

/** Stufen für Server vor 3.8.0, die noch keine eigene Liste schicken. */
const LEGACY = [
  { id: "high", height: 1080, kbps: 8160 },
  { id: "medium", height: 720, kbps: 4160 },
  { id: "low", height: 480, kbps: 2128 },
];
export const QUALITY_IDS = ["auto", "original", "high", "medium", "low", "mini", "minimal"];
export const normalizeQuality = (v) => (QUALITY_IDS.includes(v) ? v : "auto");

/** "1080p" nach Bildgröße; Breitbildfilme (1920×800) zählen über die Breite. */
export function resolutionLabel(height, width) {
  const h = Math.max(Number(height) || 0, ((Number(width) || 0) * 9) / 16);
  if (!h) return "";
  if (h >= 2000) return "4K";
  for (const step of [1440, 1080, 720, 480, 360, 240]) if (h >= step * 0.93) return `${step}p`;
  return `${Math.round(h)}p`;
}

const number = (v, digits) => v.toFixed(digits).replace(".", ",").replace(/,0$/, "");
/** "ca. 4,2 Mbit/s · 1,9 GB pro Stunde" */
export function dataRateLabel(kbps) {
  if (!(kbps > 0)) return "";
  const gb = (kbps * 3600) / 8 / 1e6;
  return `ca. ${number(kbps / 1000, 1)} Mbit/s · ${gb >= 1 ? `${number(gb, 1)} GB` : `${Math.round((gb * 1000) / 10) * 10} MB`} pro Stunde`;
}

/** Alle Stufen dieser Datei, beste zuerst. "original" ist immer dabei. */
export function qualityLevels(info) {
  const h = Number(info?.height) || 0;
  const known = Array.isArray(info?.stufen);
  const steps = known ? info.stufen : LEGACY.filter((s) => !h || s.height < h * 0.98);
  return [{ id: "original", height: h || null, width: Number(info?.width) || null, kbps: Number(info?.kbps) || null }, ...steps.map((s) => ({ ...s, width: null }))];
}

/** Einträge für das Auswahlmenü. */
export function qualityChoices(info, { current = null } = {}) {
  const levels = qualityLevels(info);
  const active = levels.find((l) => l.id === current);
  const name = (l) => (l.id === "original" ? ["Original", resolutionLabel(l.height, l.width)].filter(Boolean).join(" · ") : resolutionLabel(l.height));
  return [
    { id: "auto", label: "Automatisch", detail: active ? `Passt sich deiner Verbindung an · jetzt ${name(active)}` : "Passt sich deiner Verbindung an" },
    ...levels.map((l) => ({ id: l.id, label: name(l), detail: dataRateLabel(l.kbps) })),
  ];
}
export function qualityName(info, id) {
  const l = qualityLevels(info).find((x) => x.id === id);
  if (!l) return id === "auto" ? "Automatisch" : "";
  return l.id === "original" ? resolutionLabel(l.height, l.width) || "Original" : resolutionLabel(l.height);
}

/**
 * Gibt es die gewählte Stufe für diese Datei nicht (720p bei einer 480p-Datei),
 * gilt die nächstbessere vorhandene — nie eine, die mehr Daten braucht als gewünscht.
 */
export function availableQuality(info, wanted) {
  const levels = qualityLevels(info);
  if (levels.some((l) => l.id === wanted)) return wanted;
  const rank = QUALITY_IDS.indexOf(wanted);
  // Fehlt die Stufe, ist das Original schon kleiner als sie — oder erst eine kleinere hilft.
  const original = levels[0], smaller = levels.find((l) => QUALITY_IDS.indexOf(l.id) > rank);
  const target = LEGACY.find((l) => l.id === wanted) ?? { mini: { kbps: 996, height: 360 }, minimal: { kbps: 464, height: 240 } }[wanted];
  const small = original.kbps ? original.kbps <= (target?.kbps ?? 0) * 1.2 : original.height && original.height <= (target?.height ?? 0) * 1.02;
  if (small) return "original";
  return smaller?.id ?? "original";
}

const HEADROOM = 1.35;      // so viel schneller als die Stufe muss die Leitung sein
const UP_HEADROOM = 1.7;    // zum Hochschalten vorsichtiger, sonst pendelt es
const STALL_LONG = 4000;    // so lange darf es stehen, bevor reagiert wird
const STALL_WINDOW = 90000; // zweimal kurz stocken in dieser Zeit zählt wie einmal lang
const PLENTY = 2.5;         // so viel Reserve: dann liegt es nicht an der Leitung

/**
 * Automatik. `tick` etwa jede Sekunde aufrufen.
 * Rückgabe: null | {type:"down"} | {type:"probe"} — danach entscheiden
 * `down(gemessen)` bzw. `up(gemessen)`, welche Stufe gilt; null = alles lassen.
 */
export function createAutoQuality(levels) {
  let index = 0, grace = 0, stallSince = null, stalls = [], good = null, wait = 60000, upgradedAt = null, asked = false, hold = 0;
  // Unbekannte Datenrate (älterer Server): fürs Original vorsichtig hoch ansetzen.
  const need = (l) => l.kbps || (l.id === "original" ? 18000 : 8000);
  const fits = (kbps, factor) => {
    const i = levels.findIndex((l) => need(l) * factor <= kbps);
    return i < 0 ? levels.length - 1 : i;
  };
  return {
    get level() { return levels[index]; },
    /** Startstufe. Ohne Messung: beste Stufe (Heimnetz) bzw. mittlere (mobil). */
    start(kbps, { cellular = false } = {}) {
      if (kbps > 0) index = fits(kbps, HEADROOM);
      else index = cellular ? Math.max(0, levels.findIndex((l) => l.id === "medium")) : 0;
      index = Math.min(index, levels.length - 1);
      return levels[index];
    },
    /** Nach Quellenwechsel oder Spulen: Laden ist dann normal und kein Stocken. */
    settle(now, ms = 8000) { grace = now + ms; stallSince = null; asked = false; good = null; },
    tick(now, { wantsPlay, buffering, ahead = null }) {
      if (!wantsPlay) { stallSince = null; asked = false; return null; }
      if (buffering) {
        good = null;
        if (now < grace) return null;
        if (stallSince == null) { stallSince = now; stalls = [...stalls.filter((t) => now - t < STALL_WINDOW), now]; }
        const long = now - stallSince >= STALL_LONG || (stalls.length >= 2 && now - stallSince >= 1200);
        if (!long || asked || now < hold || index >= levels.length - 1) return null;
        asked = true;
        return { type: "down" };
      }
      stallSince = null; asked = false;
      good ??= now;
      if (index > 0 && now - good >= wait && (ahead == null || ahead >= 8)) { good = now; return { type: "probe" }; }
      return null;
    },
    /** Es stockt: mindestens eine Stufe tiefer, bei bekannter Messung gleich passend. */
    down(now, kbps = null) {
      /* Die Leitung ist weit schneller als nötig: Dann wacht wohl gerade die
         Festplatte im NAS auf. Eine kleinere Stufe würde nichts nützen, sondern
         erst recht unterbrechen — also abwarten, außer es hört nicht auf. */
      if (kbps > 0 && kbps >= need(levels[index]) * PLENTY && stalls.length < 3 && stallSince != null && now - stallSince < 20000) {
        asked = false; hold = now + 6000;
        return null;
      }
      if (upgradedAt != null && now - upgradedAt < 120000) wait = Math.min(600000, wait * 2);
      upgradedAt = null; stalls = [];
      index = Math.min(levels.length - 1, Math.max(index + 1, kbps > 0 ? fits(kbps, HEADROOM) : 0));
      this.settle(now, 10000);
      return levels[index];
    },
    /** Läuft länger rund: nur hochschalten, wenn die Messung es klar hergibt. */
    up(now, kbps) {
      if (!(kbps > 0)) return null;
      const target = Math.min(index, fits(kbps, UP_HEADROOM));
      if (target >= index) return null;
      index = target; upgradedAt = now; stalls = [];
      this.settle(now, 10000);
      return levels[index];
    },
  };
}

/**
 * Leitung messen. `request(kb)` lädt so viele Kilobyte vollständig und wirft bei
 * Fehlern. Erst eine kleine Probe, dann nur so viel, wie die Leitung hergibt.
 * @returns {Promise<number|null>} kbit/s
 */
export async function measureBandwidth(request, now = () => Date.now()) {
  const timed = async (kb) => { const t = now(); await request(kb); return Math.max(1, now() - t); };
  try {
    const small = await timed(64);
    const kb = small < 40 ? 2048 : small < 150 ? 768 : small < 600 ? 256 : 0;
    const rate = (size, ms) => Math.round((size * 1024 * 8) / ms);
    if (!kb) return rate(64, small);
    const big = await timed(kb);
    // Ein Teil der Zeit ist Reaktionszeit, nicht Übertragung — nur wenn sich
    // beide Proben klar unterscheiden, lässt sie sich herausrechnen.
    return big > small * 1.5 ? rate(kb - 64, big - small) : rate(kb, big);
  } catch { return null; }
}
