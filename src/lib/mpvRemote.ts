/** Windows-App an einem Server: mpv spielt die Originaldatei — oder, bei langsamem
 *  Internet, den kleineren Strom, den der Server unterwegs ausrechnet.
 *
 *  WARUM EINE EIGENE SCHICHT
 *  Der umgerechnete Strom beginnt immer bei null, trägt nur eine Tonspur und keine
 *  Untertitel. Der Player soll davon nichts merken: Hier werden die Zeiten umgerechnet, beim
 *  Spulen wird neu angesetzt, und Untertitel kommen vom Server dazu.
 *
 *  Außerdem meldet mpv „Datei zu Ende", wenn in Wahrheit nur die Verbindung abgerissen ist.
 *  Die Folge galt dann als gesehen, und die nächste begann mittendrin. Beides wird hier
 *  auseinandergehalten, auch bei der Originaldatei. */
import * as native from "tauri-plugin-mpv-api";
import { invoke } from "./backend";
import { withToken } from "./platform";
import type { AutoQuality, QualityInfo } from "../../shared/quality.js";
import { NETWORK_WAITS, OFFLINE, OFFLINE_WAITING, SERVER_WAITS } from "../../shared/offline.js";
import { activeLevel, bandwidth, chapterTarget, prepareAuto, saveStreamQuality, serverReachable, streamProblem, webStreamQuality, type WebPlayInfo } from "./streamQuality";

type Observer = (e: { name: string; data: unknown }) => void;
interface MpvTrack { id: number; type: string; selected?: boolean; lang?: string; title?: string; codec?: string; forced?: boolean }
interface MpvEvent { event: string; name?: string; data?: unknown; playlist_entry_id?: number; reason?: string }

/** Kennungen für Spuren, die mpv nicht selbst aus der Datei kennt. */
const SERVER_FILE = 500, OWN_FILE = 900;
/* Beim umgerechneten Strom nur zwei Minuten vorausladen: mpv zöge sonst alles, was es
   bekommt, und der Server rechnete den ganzen Film auf einmal um — auch wenn nach fünf
   Minuten niemand mehr zuschaut. Bei der Originaldatei kostet Vorrat dagegen nichts. */
const AHEAD_SECS = 120, AHEAD_MAX = 3600000;
/** Mehrere Sprünge kurz hintereinander meinen einen einzigen. */
const SEEK_BURST_MS = 700, SEEK_WAIT_MS = 350;

const fresh = () => ({
  info: null as WebPlayInfo | null,
  url: "",
  level: "original",
  converted: false,
  /** Stelle im Film, an der der umgerechnete Strom beginnt. */
  offset: 0,
  /** Aktuelle Stelle im Film. */
  at: 0,
  /** Bis hierhin (im Film) ist schon geladen. */
  cached: null as number | null,
  /** Länge der Originaldatei laut mpv; genauer als die Angabe des Servers. */
  length: 0,
  aid: 1,
  sid: "no" as number | "no",
  subDelay: 0,
  /** Von Hand geladene Untertiteldateien. */
  ownSubs: [] as string[],
  /** Unsere Kennung → Nummer in mpv, für nachträglich geladene Untertitel. */
  added: new Map<number, number>(),
  wantsPlay: true,
  buffering: true,
  /** mpv selbst sagt, dass der Vorrat leer ist. */
  stalled: false,
  loop: false,
  ended: false,
  /* Alte Datei oder schon die neue? mpv nummeriert jedes Laden. Ereignisse und Antwort
     kommen auf getrennten Wegen an, deshalb zählt erst die Übereinstimmung. */
  wanted: null as number | null,
  started: null as number | null,
  loaded: null as number | null,
  failed: null as number | null,
  ready: false,
});
let R = fresh();
let auto: AutoQuality | null = null;
let recovery = { at: -1, tries: 0 };
let loads = 0, revision = 0, lastSeek = 0;
let watcher: ReturnType<typeof setInterval> | null = null, retry: ReturnType<typeof setTimeout> | null = null, seekTimer: ReturnType<typeof setTimeout> | null = null;
let listening: Promise<() => void> | null = null;
const observers = new Set<Observer>();
const emit = (name: string, data: unknown) => { for (const cb of observers) { try { cb({ name, data }); } catch { /* observer errors must not kill playback */ } } };

const total = () => (!R.converted && R.length > 0 ? R.length : R.info?.duration ?? 0);
export const remoteQualityState = () => ({ info: (R.info ?? null) as QualityInfo | null, level: R.info ? R.level : null });

// ─── Laden ───────────────────────────────────────────────────────────────────

async function load(path: string, start = 0) {
  const run = ++loads;
  const info = await invoke<WebPlayInfo>("play_info", { path });
  if (run !== loads) return;
  // mpv spielt jedes Format; umgerechnet wird nur, um Daten zu sparen.
  const next = webStreamQuality() === "auto" ? await prepareAuto(info, true) : null;
  if (run !== loads) return;
  const { subDelay, wanted, started, loaded, loop } = R;
  R = { ...fresh(), info, subDelay, wanted, started, loaded, loop };
  auto = next; recovery = { at: -1, tries: 0 };
  watcher ??= setInterval(() => void watchQuality(), 1000);
  await open(Math.max(0, Math.min(start, (info.duration || start) - 1)));
}

/** Ab dieser Stelle spielen, in der gerade gültigen Stufe. */
async function open(at: number) {
  const info = R.info;
  if (!info) return;
  const run = ++revision;
  if (retry) clearTimeout(retry);
  if (seekTimer) clearTimeout(seekTimer);
  retry = seekTimer = null;
  await rememberTracks();
  if (run !== revision) return;
  R.level = activeLevel(info, auto);
  R.converted = R.level !== "original";
  R.offset = R.converted ? Math.round(at * 10) / 10 : 0;
  R.at = at; R.cached = null; R.length = 0; R.ended = false; R.buffering = true;
  R.ready = false; R.wanted = null; R.failed = null; R.added.clear();
  R.url = withToken(R.converted ? `${info.transcodeUrl}&t=${R.offset}&a=${Math.max(0, R.aid - 1)}&q=${R.level}` : info.directUrl);
  auto?.settle(performance.now());
  emit("ghg-quality", R.level);
  emit("paused-for-cache", true);
  emit("demuxer-cache-time", at);
  if (info.duration > 0) emit("duration", info.duration);
  // Die Schleife übernimmt finish(): Ein umgerechneter Strom lässt sich nicht zurückspulen.
  await native.setProperty("loop-file" as never, "no" as never).catch(() => {});
  await native.setProperty("cache-secs" as never, (R.converted ? AHEAD_SECS : AHEAD_MAX) as never).catch(() => {});
  await native.setProperty("start" as never, (R.converted || at <= 0 ? "none" : String(at)) as never);
  if (run !== revision) return;
  const reply = (await native.command("loadfile", [R.url] as never)) as { playlist_entry_id?: number } | null;
  if (run !== revision) return;
  R.wanted = reply?.playlist_entry_id ?? R.started;
  await native.setProperty("pause" as never, !R.wantsPlay as never).catch(() => {});
  if (R.failed !== null && R.failed === R.wanted) void interrupted(false); else arrived();
}

/** Die gewünschte Datei ist geladen: Spuren und Zeitversatz einrichten. */
function arrived() {
  if (R.ready || R.wanted === null || R.loaded !== R.wanted) return;
  R.ready = true;
  if (!R.converted && R.aid > 1) void native.setProperty("aid" as never, R.aid as never).catch(() => {});
  void applySubDelay();
  if (R.sid !== "no") void showSubtitle();
}

/** Vor einem Wechsel merken, was mpv an der Originaldatei gerade abspielt. */
async function rememberTracks() {
  if (R.converted || !R.ready) return;
  const [aid, sid] = await Promise.all(["aid", "sid"].map((name) => native.getProperty(name as never).catch(() => null) as Promise<unknown>));
  if (typeof aid === "number") R.aid = aid;
  // Von mpv selbst gewählt, etwa erzwungene Untertitel für fremdsprachige Stellen.
  if (typeof sid === "number" && R.sid === "no") R.sid = sid;
}

// ─── Ereignisse von mpv ──────────────────────────────────────────────────────

function onEvent(e: MpvEvent) {
  if (e.event === "start-file") R.started = e.playlist_entry_id ?? null;
  else if (e.event === "file-loaded") { R.loaded = R.started; arrived(); }
  else if (e.event === "end-file" && e.reason === "error") {
    R.failed = e.playlist_entry_id ?? R.started;
    if (R.wanted !== null && R.failed === R.wanted) void interrupted(false);
  } else if (e.event === "property-change" && e.name) onProperty(e.name, e.data);
}

function onProperty(name: string, data: unknown) {
  switch (name) {
    case "time-pos":
      if (!R.ready || seekTimer || typeof data !== "number") return;
      R.at = R.offset + data;
      if (R.ended && R.at < total() - 1) R.ended = false; // zurückgespult
      if (R.buffering && !R.stalled) { R.buffering = false; emit("paused-for-cache", false); }
      return emit(name, R.at);
    case "demuxer-cache-time":
      if (!R.ready || typeof data !== "number") return;
      R.cached = R.offset + data;
      return emit(name, R.cached);
    case "duration":
      // Der umgerechnete Strom wächst noch; seine Länge sagt nichts über den Film.
      if (R.converted || typeof data !== "number" || data <= 0) return;
      R.length = data;
      return emit(name, data);
    case "paused-for-cache":
      R.stalled = !!data;
      if (!R.ready) return;
      R.buffering = R.stalled;
      return emit(name, data);
    case "eof-reached":
      if (data === true && R.ready && !R.ended) void interrupted(true);
      return;
    default:
      emit(name, data);
  }
}

/** Zu Ende, abgerissen oder gar nicht erst angelaufen? */
async function interrupted(eof: boolean) {
  const at = R.at, length = total(), run = revision;
  if (eof && (length <= 0 || at >= length - Math.max(5, length * 0.01))) return finish();
  const reachable = await serverReachable();
  if (run !== revision || !R.info) return;
  if (recover(at, reachable ? SERVER_WAITS : NETWORK_WAITS)) {
    if (!reachable && recovery.tries === 2) emit("ghg-notice", "Verbindung unterbrochen – neuer Versuch …");
    return;
  }
  // Auch der Neustart liefert ab hier nichts mehr: Die Datei ist kürzer als angegeben.
  if (eof && reachable) return finish();
  const text = reachable ? await streamProblem(R.url) : R.wantsPlay ? OFFLINE_WAITING : OFFLINE;
  if (run === revision) emit("ghg-error", text || "Die Wiedergabe ist unterbrochen. Bitte erneut versuchen.");
}

function recover(at: number, waits: number[]): boolean {
  if (Math.abs(at - recovery.at) > 5) recovery = { at, tries: 0 };
  if (recovery.tries >= waits.length) return false;
  const wait = waits[recovery.tries++], run = revision;
  R.buffering = true;
  emit("paused-for-cache", true);
  if (retry) clearTimeout(retry);
  retry = setTimeout(() => { retry = null; if (run === revision) void open(at).catch(() => {}); }, wait);
  return true;
}

function finish() {
  if (R.loop) return void seek(0).then(() => native.setProperty("pause" as never, false as never)).catch(() => {});
  R.ended = true;
  emit("eof-reached", true);
}

// ─── Spulen, Spuren, Qualität ────────────────────────────────────────────────

async function seek(t: number) {
  if (!R.info) return;
  const target = Math.max(0, Math.min(t, total() || t));
  R.at = target;
  emit("time-pos", target);
  if (!R.converted && R.ready) {
    await native.command("seek", [target, "absolute"] as never);
    return;
  }
  if (R.converted && R.ready && await isCached(target - R.offset)) {
    await native.command("seek", [target - R.offset, "absolute"] as never);
    return;
  }
  /* Jeder Sprung startet auf dem Server eine neue Berechnung. Wer fünfmal hintereinander
     „vor" drückt, meint aber einen einzigen Sprung. */
  const now = performance.now(), burst = now - lastSeek < SEEK_BURST_MS;
  lastSeek = now;
  if (!burst) return open(target);
  if (seekTimer) clearTimeout(seekTimer);
  emit("paused-for-cache", true);
  seekTimer = setTimeout(() => { seekTimer = null; void open(R.at).catch(() => {}); }, SEEK_WAIT_MS);
}

/** Hat mpv diese Stelle des Stroms noch im Speicher? Dann geht es ohne Neustart. */
async function isCached(t: number): Promise<boolean> {
  const state = (await native.getProperty("demuxer-cache-state" as never).catch(() => null)) as { "seekable-ranges"?: { start: number; end: number }[] } | null;
  return !!state?.["seekable-ranges"]?.some((r) => t >= r.start && t <= r.end - 1);
}

const applySubDelay = () => native.setProperty("sub-delay" as never, (R.subDelay - R.offset) as never).catch(() => {});

/* Eingebettete Spuren tragen dieselbe Nummer wie in mpv, damit eine Wahl den Wechsel
   zwischen Original und kleinerer Stufe übersteht. */
const serverSubs = () => (R.info?.subtitleStreams ?? []).map((s, i) => ({ ...s, id: s.index != null ? s.index + 1 : SERVER_FILE + i }));
const fileName = (path: string) => path.split(/[\\/]/).pop() || "Eigene Datei";

async function showSubtitle(): Promise<void> {
  const wanted = R.sid, run = revision;
  const set = (v: number | "no") => native.setProperty("sid" as never, v as never);
  if (wanted === "no") return set("no");
  if (!R.converted && wanted < SERVER_FILE) return set(wanted);
  const known = R.added.get(wanted);
  if (known) return set(known);
  const own = R.ownSubs[wanted - OWN_FILE], sub = serverSubs().find((s) => s.id === wanted);
  if (!own && !(sub && R.info?.untertitelUrl && sub.track)) return;
  const url = own ?? withToken(`${R.info!.untertitelUrl}&track=${encodeURIComponent(sub!.track!)}`);
  // Bei großen Dateien sucht der Server lange. mpv lädt dann weiter, auch ohne Antwort hier.
  await native.command("sub-add", [url, "select", own ? fileName(own) : sub!.title || sub!.name || sub!.lang || "Untertitel", sub?.lang || ""] as never).catch(() => {});
  if (run !== revision) return;
  const now = await native.getProperty("sid" as never).catch(() => null);
  if (typeof now === "number") R.added.set(wanted, now);
  if (R.sid !== wanted) await showSubtitle(); // inzwischen umgestellt
}

async function trackList(): Promise<MpvTrack[]> {
  const extra = serverSubs().filter((s) => R.converted || s.id >= SERVER_FILE)
    .map((s) => ({ id: s.id, type: "sub", lang: s.lang ?? undefined, title: s.title ?? (s.id >= SERVER_FILE ? s.name : undefined), codec: s.codec ?? undefined, forced: s.forced, selected: R.sid === s.id }));
  const own = R.ownSubs.map((path, i) => ({ id: OWN_FILE + i, type: "sub", title: fileName(path), selected: R.sid === OWN_FILE + i }));
  if (R.converted) return [...(R.info?.audioStreams ?? []).map((a, i) => ({ id: i + 1, type: "audio", lang: a.lang ?? undefined, title: a.title ?? undefined, codec: a.codec ?? undefined, selected: R.aid === i + 1 })), ...extra, ...own];
  const ours = new Set(R.added.values());
  const list = ((await native.getProperty("track-list" as never)) as MpvTrack[] | null) ?? [];
  return [...list.filter((t) => t.type !== "sub" || !ours.has(t.id)), ...extra, ...own];
}

async function setQuality(value: unknown) {
  if (!saveStreamQuality(value) || !R.info) return;
  const info = R.info, before = R.level;
  if (value === "auto") {
    const next = await prepareAuto(info, true);
    if (R.info !== info) return;
    auto = next;
  } else auto = null;
  if (activeLevel(info, auto) !== before) await open(R.at);
  else emit("ghg-quality", R.level);
}

async function watchQuality() {
  const controller = auto, run = revision;
  if (!controller || !R.info || webStreamQuality() !== "auto") return;
  const action = controller.tick(performance.now(), { wantsPlay: R.wantsPlay && !R.ended, buffering: R.buffering || !R.ready, ahead: R.cached === null ? null : R.cached - R.at });
  if (!action) return;
  const kbps = await bandwidth(0);
  if (controller !== auto || run !== revision || webStreamQuality() !== "auto") return;
  const before = controller.level.id;
  const next = action.type === "down" ? controller.down(performance.now(), kbps) : controller.up(performance.now(), kbps);
  if (!next || next.id === before) return;
  emit("ghg-quality-change", { level: next.id, reason: action.type });
  await open(R.at);
}

// ─── dieselbe Oberfläche wie mpv.ts ──────────────────────────────────────────

export async function attachRemote() {
  await (listening ??= native.listenEvents(onEvent as never));
}

export function detachRemote() {
  ++loads; ++revision;
  if (watcher) clearInterval(watcher);
  if (retry) clearTimeout(retry);
  if (seekTimer) clearTimeout(seekTimer);
  watcher = retry = seekTimer = null;
  auto = null; R = fresh();
  void listening?.then((stop) => stop()).catch(() => {}); listening = null;
}

export const cancelRemoteLoad = () => { ++loads; };

export async function remoteCommand(name: string, args: unknown[]): Promise<void> {
  if (name === "loadfile") return load(String(args[0] ?? ""), Number((args[1] as { start?: number } | undefined)?.start) || 0);
  if (name === "seek") return seek(String(args[1] ?? "relative") === "absolute" ? Number(args[0]) || 0 : R.at + (Number(args[0]) || 0));
  if (name === "add" && args[0] === "chapter" && R.converted) {
    const target = chapterTarget(R.info?.chapters, R.at, Number(args[1]) || 1);
    return target == null ? undefined : seek(target);
  }
  if (name === "sub-add") {
    R.ownSubs.push(String(args[0] ?? ""));
    R.sid = OWN_FILE + R.ownSubs.length - 1;
    return showSubtitle();
  }
  await native.command(name, args as never);
}

export async function getRemoteProperty<T>(name: string): Promise<T> {
  if (R.info) switch (name) {
    case "track-list": return (await trackList()) as T;
    case "time-pos": return R.at as T;
    case "duration": return total() as T;
    // Bild und Kapitel der Originaldatei, nicht die der gerade laufenden kleineren Stufe.
    case "chapter-list": if (R.converted) return R.info.chapters as T; break;
    case "width": if (R.converted) return (R.info.width ?? 0) as T; break;
    case "height": if (R.converted) return (R.info.height ?? 0) as T; break;
  }
  return (await native.getProperty(name as never)) as T;
}

export async function setRemoteProperty(name: string, value: unknown): Promise<void> {
  switch (name) {
    case "pause":
      R.wantsPlay = !value;
      // Nach dem Ende heißt „Abspielen": noch einmal von vorn.
      if (R.wantsPlay && R.ended) await seek(0);
      break;
    case "aid": {
      const id = Number(value) || 1;
      if (R.converted && id !== R.aid) { R.aid = id; return open(R.at); }
      R.aid = id;
      if (R.converted) return;
      break;
    }
    case "sid":
      R.sid = value === "no" ? "no" : Number(value) || "no";
      return R.ready ? showSubtitle() : undefined;
    case "sub-delay":
      R.subDelay = Number(value) || 0;
      await applySubDelay();
      return;
    case "loop-file":
      R.loop = value === "inf" || value === true;
      return;
    case "ghg-quality":
      return setQuality(value);
  }
  await native.setProperty(name as never, value as never);
}

export async function observeRemote(cb: Observer): Promise<() => void> {
  await attachRemote();
  observers.add(cb);
  const paused = await native.getProperty("pause" as never).catch(() => null);
  if (typeof paused === "boolean") cb({ name: "pause", data: paused });
  if (R.info) { cb({ name: "duration", data: total() }); cb({ name: "time-pos", data: R.at }); cb({ name: "ghg-quality", data: R.level }); }
  return () => { observers.delete(cb); };
}
