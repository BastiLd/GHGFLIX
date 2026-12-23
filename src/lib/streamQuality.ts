/** Qualität und Verbindung, wenn der Film vom Server kommt — gemeinsam für den Player im
 *  Browser (mpv.ts) und mpv in der Windows-App (mpvRemote.ts). */
import { withToken } from "./platform";
import { availableQuality, createAutoQuality, measureBandwidth, normalizeQuality, qualityLevels, type AutoQuality, type QualityInfo } from "../../shared/quality.js";

export interface WebPlayInfo {
  mediaType: "movie" | "episode" | "extra";
  id: number;
  duration: number;
  /** Datenrate der Datei und Stufen, die etwas sparen (Server ab 3.8.0). */
  kbps?: number | null;
  stufen?: QualityInfo["stufen"];
  direct: boolean;
  directUrl: string;
  transcodeUrl: string;
  /** Umwandlung als HLS — der einzige Weg, der auf Safari/iOS funktioniert. */
  hlsUrl?: string | null;
  width?: number | null;
  height?: number | null;
  audioStreams: { index: number; lang?: string | null; title?: string | null; codec?: string | null }[];
  /** `track` = Kennung für untertitelUrl; auch Untertiteldateien neben dem Video. */
  subtitleStreams: { index: number | null; track?: string; lang?: string | null; title?: string | null; name?: string; codec?: string | null; forced?: boolean }[];
  untertitelUrl?: string;
  chapters: { title?: string | null; time: number }[];
}

const KEY = "ghgflix.web.quality";
let session: string | null = null;
/** Gewählte Einstellung: "auto" oder eine feste Stufe. */
export function webStreamQuality(): string {
  if (session) return session;
  let saved: string | null = null;
  try { saved = localStorage.getItem(KEY); } catch { /* Storage can be disabled by browser policy. */ }
  return normalizeQuality(saved);
}
/** Wahl merken; false, wenn es diese Stufe nicht gibt. */
export function saveStreamQuality(value: unknown): boolean {
  if (normalizeQuality(value) !== value) return false;
  session = String(value);
  try { localStorage.setItem(KEY, session); } catch { /* Playback remains available without persistent settings. */ }
  return true;
}
/** Die Stufe, die gerade gilt. */
export function activeLevel(info: WebPlayInfo | null, auto: AutoQuality | null): string {
  const choice = webStreamQuality();
  return choice === "auto" ? auto?.level.id ?? "original" : availableQuality(info, choice);
}

let measured: { kbps: number | null; at: number } | null = null;
/** Leitung messen; ein Ergebnis gilt zehn Minuten, damit Folgen sofort starten. */
export async function bandwidth(maxAge = 600_000): Promise<number | null> {
  if (measured && Date.now() - measured.at < maxAge) return measured.kbps;
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 2500);
  const kbps = await measureBandwidth(async (kb) => {
    const r = await fetch(withToken(`/api/messung?kb=${kb}`), { signal: abort.signal, cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    await r.arrayBuffer();
  }, () => performance.now());
  clearTimeout(timer);
  // Abgebrochen heißt: selbst die kleine Probe kam nicht durch → sehr langsam.
  const value = kbps ?? (abort.signal.aborted ? 200 : null);
  measured = { kbps: value, at: Date.now() };
  return value;
}

/** Automatik für diese Datei. `playable`: Kann der Player das Original selbst abspielen? */
export async function prepareAuto(info: WebPlayInfo, playable = info.direct): Promise<AutoQuality> {
  let levels = qualityLevels(info);
  // 4K, das der Browser nicht direkt spielt, würde der Server in voller Größe
  // umrechnen. Das schafft kaum ein NAS in Echtzeit — die Automatik bleibt bei 1080p.
  if (!playable && (info.height ?? 0) > 1088 && levels.length > 1) levels = levels.slice(1);
  const next = createAutoQuality(levels);
  const conn = (navigator as Navigator & { connection?: { type?: string } }).connection;
  next.start(levels.length > 1 ? await bandwidth() : null, { cellular: conn?.type === "cellular" });
  return next;
}

/* Neustart an derselben Stelle. Nach drei Versuchen ohne Fortschritt ist Schluss:
   Dann ist die Datei wirklich zu Ende oder kaputt. Ist nur das Netz weg (Tunnel,
   Aufzug), lohnt Geduld — gut eine Minute lang. */
export const SERVER_WAITS = [0, 1500, 4000];
export const NETWORK_WAITS = [0, 1500, 3000, 6000, 12000, 15000, 15000, 15000];

export async function serverReachable(): Promise<boolean> {
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 4000);
  try { return (await fetch(withToken("/api/ping"), { signal: abort.signal, cache: "no-store" })).ok; } catch { return false; }
  finally { clearTimeout(timer); }
}

/** Warum kommt kein Bild? Der Player meldet nur „Fehler", der Grund (etwa „Zu viele
 *  gleichzeitige Umwandlungen") steht in der Antwort des Servers. */
export async function streamProblem(url: string): Promise<string | null> {
  const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 5000);
  try {
    const r = await fetch(url, { signal: abort.signal, cache: "no-store" });
    return r.ok ? null : String((await r.json().catch(() => null))?.error ?? "") || null;
  } catch { return null; }
  finally { clearTimeout(timer); abort.abort(); }
}

/** Kapitelsprung: das nächste, oder zurück an den Anfang des vorigen. */
export function chapterTarget(chapters: { time: number }[] | undefined, at: number, dir: number): number | null {
  if (!chapters?.length) return null;
  return dir > 0 ? chapters.find((c) => c.time > at + 1)?.time ?? null : [...chapters].reverse().find((c) => c.time < at - 2)?.time ?? 0;
}
