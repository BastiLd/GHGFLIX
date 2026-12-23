/** mpv shim — the whole player UI (Player.tsx, MiniPlayer.tsx, playback.ts)
 *  talks to THIS module instead of tauri-plugin-mpv-api directly.
 *
 *  Desktop: thin re-export of tauri-plugin-mpv-api (real mpv behind the
 *  transparent webview — hardware decoding, every codec, chapters, tracks).
 *  Connected to a server it goes through mpvRemote.ts (quality steps, reconnect).
 *
 *  Browser: a fixed-position <video> element BEHIND the UI (same visual model
 *  as mpv-behind-webview), fed by the GHGFlix server:
 *    - Direct Play (H.264/AAC MP4/WebM) → native seeking
 *    - everything else → live ffmpeg transcode; seeking restarts the stream
 *      at the target time (?t=…) and the shim keeps a time offset so the UI
 *      still sees real media timestamps.
 *  Chapters + audio/subtitle streams come from the server's ffprobe data, so
 *  the chapter menu, intro skip and track menus keep working. */
import * as native from "tauri-plugin-mpv-api";
import { invoke } from "./backend";
import { IS_TAURI, withToken, usesServer } from "./platform";
import { attachRemote, cancelRemoteLoad, detachRemote, getRemoteProperty, observeRemote, remoteCommand, remoteQualityState, setRemoteProperty } from "./mpvRemote";
import { cssFontFamily, mpvSubtitleProps, normalizeSubtitle, rgba, type SubtitleStyle } from "../../shared/player-settings.js";
import type { AutoQuality, QualityInfo } from "../../shared/quality.js";
import { NETWORK_WAITS, OFFLINE, OFFLINE_WAITING, SERVER_WAITS } from "../../shared/offline.js";
import { activeLevel as levelOf, bandwidth, chapterTarget, prepareAuto, saveStreamQuality, serverReachable, streamProblem, webStreamQuality, type WebPlayInfo } from "./streamQuality";

export { webStreamQuality, type WebPlayInfo };

let subtitleAppearance = normalizeSubtitle({}), styleRun = 0;
/** Apply the same validated style to mpv and the browser's VTT renderer. */
export async function applySubtitleStyle(value: SubtitleStyle): Promise<void> {
  const s = normalizeSubtitle(value); subtitleAppearance = s;
  if (IS_TAURI) {
    const run = ++styleRun, failed: string[] = [];
    // Nacheinander: Bei zweien der Eigenschaften zählt die Reihenfolge (siehe mpvSubtitleProps).
    for (const [name, v] of mpvSubtitleProps(s)) {
      if (run !== styleRun) return; // am Farbwähler wurde weitergezogen
      await setProperty(name, v).catch(() => failed.push(name));
    }
    // „sub-border-style" fehlt vor mpv 0.39; dort ergibt sich der Kasten aus der Hintergrundfarbe.
    if (failed.some((name) => name !== "sub-border-style")) throw Error(failed.join(", "));
    return;
  }
  let style = document.getElementById("ghg-subtitle-style");
  if (!style) { style = document.createElement("style"); style.id = "ghg-subtitle-style"; document.head.appendChild(style); }
  const shadow = s.edgeStyle === "none" ? "none" : s.edgeStyle === "shadow" ? `0 ${s.edgeWidth}px ${s.edgeWidth*2}px ${s.edgeColor}` : [[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]].map(([x,y])=>`${x*s.edgeWidth}px ${y*s.edgeWidth}px 0 ${s.edgeColor}`).join(",");
  style.textContent = `#ghgflix-video::cue { font-size:${s.sizePercent}%; font-family:${cssFontFamily(s.fontFamily)}; font-weight:${s.bold ? 700 : 400}; color:${rgba(s.textColor,s.textOpacity)}; background-color:${rgba(s.backgroundColor,s.backgroundOpacity)}; text-shadow:${shadow}; }`;
  S.subDelay = s.delaySeconds;
  if (S.subEl) alignCues(S.subEl);
}

type PropCb = (e: { name: string; data: unknown }) => void;

interface WebState {
  video: HTMLVideoElement | null;
  info: WebPlayInfo | null;
  path: string | null;
  offset: number; // transcode start offset (media seconds at video.currentTime 0)
  transcoding: boolean;
  aid: number; // 1-based mpv-style audio id
  sid: number | "no";
  loop: boolean;
  volume: number; // 0-100
  muted: boolean;
  speed: number;
  preservePitch: boolean;
  margins: { l: number; r: number; t: number; b: number };
  aspect: string;
  observers: Set<PropCb>;
  subEl: HTMLTrackElement | null;
  subDelay: number;
  posTimer: ReturnType<typeof setInterval> | null;
  /** Soll das Video laufen? Der Wunsch des Nutzers, nicht `video.paused`: Ein neues
   *  `src` und jeder Fehler halten das Element an, ohne dass jemand Pause gedrückt hat. */
  wantsPlay: boolean;
  /** Ziel eines Neuladens, solange der Browser es noch nicht erreicht hat. */
  target: number | null;
  /** Von Hand geladene Untertiteldatei; steht als letzte Spur in der Liste. */
  externalSub: { url: string; title: string } | null;
}

const S: WebState = {
  video: null,
  info: null,
  path: null,
  offset: 0,
  transcoding: false,
  aid: 1,
  sid: "no",
  loop: false,
  volume: 100,
  muted: false,
  speed: 1,
  preservePitch: true,
  margins: { l: 0, r: 0, t: 0, b: 0 },
  aspect: "-1",
  observers: new Set(),
  subEl: null,
  subDelay: 0,
  posTimer: null,
  wantsPlay: false,
  target: null,
  externalSub: null,
};

const emit = (name: string, data: unknown) => {
  for (const cb of S.observers) {
    try {
      cb({ name, data });
    } catch {
      /* observer errors must not kill playback */
    }
  }
};

/** Windows-App, Filme kommen vom Server. */
const viaServer = () => IS_TAURI && usesServer();

let loadRevision = 0;
let streamRevision = 0;
let cancelMetadataSeek: (() => void) | null = null;

const mediaPos = () => S.target ?? (S.video ? S.offset + S.video.currentTime : 0);
const mediaDuration = () => {
  if (!S.video) return 0;
  if (!S.transcoding && isFinite(S.video.duration) && S.video.duration > 0) return S.video.duration;
  return S.info?.duration ?? 0;
};

function box(): HTMLElement | null {
  return document.getElementById("ghgflix-video-box");
}

function applyMargins() {
  const el = box();
  if (!el) return;
  const { l, r, t, b } = S.margins;
  el.style.left = `${l * 100}%`;
  el.style.right = `${r * 100}%`;
  el.style.top = `${t * 100}%`;
  el.style.bottom = `${b * 100}%`;
  const mini = l + r + t + b > 0.01;
  el.style.borderRadius = mini ? "12px" : "0";
  el.style.overflow = mini ? "hidden" : "visible";
}

function applyAspect() {
  const v = S.video;
  if (!v) return;
  // mpv video-aspect-override: "-1" = source, "16:9", "4:3", "2.35:1", "0" = disable
  if (S.aspect === "-1" || S.aspect === "0" || !S.aspect) {
    v.style.objectFit = "contain";
    v.style.transform = "";
    return;
  }
  const m = S.aspect.split(":").map(Number);
  const want = m.length === 2 && m[1] ? m[0] / m[1] : parseFloat(S.aspect);
  const have = v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : want;
  if (!want || !isFinite(want) || !have) return;
  v.style.objectFit = "fill";
  // approximate: stretch horizontally/vertically relative to source aspect
  const sx = want / have;
  v.style.transform = sx >= 1 ? `scaleX(1)` : `scaleX(1)`; // object-fit:fill inside letterboxed element ≈ good enough
}

function createVideo(): HTMLVideoElement {
  // container div stretches to the (possibly margin-shrunk) rect; the video
  // fills it with object-fit:contain — same visual model as mpv margins
  const wrap = document.createElement("div");
  wrap.id = "ghgflix-video-box";
  wrap.style.cssText = "position:fixed;left:0;right:0;top:0;bottom:0;z-index:0;background:black;";
  const v = document.createElement("video");
  v.id = "ghgflix-video";
  v.playsInline = true;
  v.style.cssText = "width:100%;height:100%;object-fit:contain;background:black;";
  wrap.appendChild(v);
  document.body.appendChild(wrap);
  document.body.classList.add("ghg-web-video");

  v.addEventListener("play", () => { S.wantsPlay = true; emit("pause", false); });
  // Ein neues `src` hält ohne dieses Ereignis an. Kommt es doch, hat wirklich jemand
  // angehalten — auch die Kopfhörertaste oder ein Anruf.
  v.addEventListener("pause", () => { if (!v.ended && !v.error) S.wantsPlay = false; emit("pause", true); });
  v.addEventListener("durationchange", () => emit("duration", mediaDuration()));
  /* Sprung zu Ende? Bis dahin gilt das Ziel als aktuelle Stelle. Chrome vergisst es, wenn
     mitten im Sprung pausiert wird, und meldet dann 0:00 — beim Verlassen wurde genau das
     als Fortschritt gespeichert. Dann einmal nachsetzen. */
  const arrive = () => {
    const target = S.target;
    if (target === null || v.readyState < 1 || v.seeking) return;
    S.target = null;
    if (v.paused && Math.abs(v.currentTime - target) > 2) v.currentTime = target;
  };
  v.addEventListener("seeked", arrive);
  v.addEventListener("timeupdate", () => { arrive(); emit("time-pos", mediaPos()); });
  v.addEventListener("waiting", () => emit("paused-for-cache", true));
  v.addEventListener("playing", () => emit("paused-for-cache", false));
  v.addEventListener("canplay", () => emit("paused-for-cache", false));
  v.addEventListener("progress", () => {
    try {
      const b = v.buffered;
      if (b.length) emit("demuxer-cache-time", S.offset + b.end(b.length - 1));
    } catch {
      /* ignore */
    }
  });
  v.addEventListener("ended", () => {
    /* "Zu Ende" meldet der Browser auch, wenn der Strom mittendrin aufhört
       (Netzlaufwerk kurz weg, Umwandlung abgebrochen). Ohne diese Prüfung galt
       die Folge als gesehen und die nächste startete — "komisch abgecuttet". */
    const total = S.info?.duration ?? 0, at = mediaPos();
    if (S.transcoding && total > 0 && at < total - Math.max(5, total * 0.01) && recover(at)) return;
    if (S.loop) {
      S.wantsPlay = true;
      void webSeekAbs(0);
      void v.play().catch(() => {});
    } else { S.wantsPlay = false; emit("eof-reached", true); }
  });
  v.addEventListener("error", () => { if (S.info && v.getAttribute("src")) void streamFailed(v); });
  return v;
}

/** Strom abgerissen oder nicht abspielbar: herausfinden, woran es liegt, und passend weitermachen. */
async function streamFailed(v: HTMLVideoElement) {
  const revision = streamRevision, at = mediaPos();
  /* Bei fehlender Verbindung meldet der Browser oft „Format nicht unterstützt". Ohne diese
     Rückfrage würde nach einem kurzen Funkloch der ganze Film unnötig umgewandelt. */
  const reachable = await serverReachable();
  if (revision !== streamRevision || !S.info) return;
  if (!reachable) {
    if (recover(at, NETWORK_WAITS)) { if (recovery.tries === 2) emit("ghg-notice", "Verbindung unterbrochen – neuer Versuch …"); return; }
    emit("ghg-error", S.wantsPlay ? OFFLINE_WAITING : OFFLINE);
    return;
  }
  if (!S.transcoding) {
    // Nur die Leitung war kurz weg: die Datei weiter direkt spielen.
    if (v.error?.code === 2 && recover(at)) return;
    // direct play failed (unsupported codec despite probe) → fall back to transcode
    directFailed = true;
    void startStream(at, true);
    return;
  }
  /* Der Server räumt eine Sitzung ab, die 5 Minuten lang niemand abgerufen hat
     (langes Pausieren), und trennt bei abgebrochener Umwandlung die
     Verbindung. Dann an derselben Stelle frisch ansetzen. */
  if (recover(at)) return;
  const text = await streamProblem(v.src);
  if (revision === streamRevision) emit("ghg-error", text || "Die Wiedergabe ist unterbrochen. Bitte Verbindung prüfen und erneut versuchen.");
}

let recovery = { at: -1, tries: 0 };
let recoveryTimer: ReturnType<typeof setTimeout> | null = null;
let directFailed = false;
/** Neustart an derselben Stelle, mit wachsendem Abstand. */
function recover(at: number, waits = SERVER_WAITS): boolean {
  if (Math.abs(at - recovery.at) > 5) recovery = { at, tries: 0 };
  if (recovery.tries >= waits.length) return false;
  const wait = waits[recovery.tries++];
  const revision = streamRevision, convert = S.transcoding;
  emit("paused-for-cache", true);
  if (recoveryTimer) clearTimeout(recoveryTimer);
  recoveryTimer = setTimeout(() => { recoveryTimer = null; if (revision === streamRevision && S.info) void startStream(at, convert); }, wait);
  return true;
}

/* Braucht dieser Browser HLS statt des fragmentierten MP4?
   HLS brauchen die Player, die den endlosen MP4-Strom von /api/transcode nicht
   abspielen und dann schwarz bleiben: Safari auf dem Mac und ALLE Browser auf iPhone
   und iPad, dazu die Browser in Fernsehern mit eigenem Mediaplayer.

   Allein auf canPlayType() ist kein Verlass mehr: Chrome antwortet inzwischen auch bei
   .m3u8 mit "maybe". Dort steckt aber ein anderer Player dahinter — umgewandelte Folgen
   blieben bei "Wird geladen" stehen oder begannen erst nach etwa 24 Sekunden, und das
   Umschalten der Qualität fror das Bild ein. Der MP4-Strom läuft in Chrome und Firefox
   einwandfrei. */
let hlsNeeded: boolean | null = null;
function needsHls(): boolean {
  if (hlsNeeded !== null) return hlsNeeded;
  try {
    const ownPlayer = /Apple/i.test(navigator.vendor) || /web0s|webos|tizen|hbbtv/i.test(navigator.userAgent);
    hlsNeeded = ownPlayer && !!document.createElement("video").canPlayType("application/vnd.apple.mpegurl");
  } catch {
    hlsNeeded = false;
  }
  return hlsNeeded;
}

function streamUrl(t: number): string {
  const info = S.info!;
  if (!S.transcoding) return withToken(info.directUrl);
  const a = Math.max(0, S.aid - 1);
  const sek = Math.max(0, Math.round(t * 10) / 10);
  // Kann der Browser das Original nicht dekodieren, hilft bloßes Umpacken nicht —
  // "high" rechnet neu und behält bis 1080p die Auflösung.
  const level = activeLevel(), q = directFailed && level === "original" ? "high" : level;
  if (info.hlsUrl && needsHls()) { usesHls = true; return withToken(`${info.hlsUrl}&t=${sek}&a=${a}&q=${q}`); }
  return withToken(`${info.transcodeUrl}&t=${sek}&a=${a}&q=${q}`);
}

/* Beim MP4-Strom endet die Umwandlung mit der Verbindung. HLS schreibt auf dem Server
   Dateien und merkt nicht, dass hier niemand mehr zuschaut — deshalb Bescheid geben. */
let usesHls = false;
function releaseHls() {
  if (!usesHls || !S.info) return;
  usesHls = false;
  void fetch(withToken(`/api/hls/stop?titel=${S.info.mediaType}:${S.info.id}`), { method: "POST", keepalive: true }).catch(() => {});
}

// ─── Qualität: feste Stufe oder Automatik ────────────────────────────────────
let auto: AutoQuality | null = null;
let autoTimer: ReturnType<typeof setInterval> | null = null;

/** Die Stufe, die gerade wirklich läuft. */
const activeLevel = () => levelOf(S.info, auto);
/** Datei-Infos und laufende Stufe für das Qualitätsmenü. */
export const webQualityState = () => viaServer() ? remoteQualityState() : ({ info: (S.info ?? null) as QualityInfo | null, level: S.info ? activeLevel() : null });

async function watchQuality() {
  const v = S.video;
  if (!v || !auto || webStreamQuality() !== "auto") return;
  let ahead: number | null = null;
  try { ahead = v.buffered.length ? v.buffered.end(v.buffered.length - 1) - v.currentTime : 0; } catch { /* Quelle wechselt gerade */ }
  const wantsPlay = S.wantsPlay && !v.ended, now = performance.now(), controller = auto, revision = streamRevision;
  const action = controller.tick(now, { wantsPlay, buffering: wantsPlay && !v.seeking && v.readyState < 3, ahead });
  if (!action) return;
  const kbps = await bandwidth(0);
  if (controller !== auto || revision !== streamRevision || webStreamQuality() !== "auto") return;
  const before = controller.level.id;
  const next = action.type === "down" ? controller.down(performance.now(), kbps) : controller.up(performance.now(), kbps);
  if (!next || next.id === before) return; // z. B. schnelle Leitung, nur die Platte wacht auf
  emit("ghg-quality-change", { level: next.id, reason: action.type });
  await startStream(mediaPos());
}

async function startStream(at: number, forceTranscode = false) {
  const v = S.video;
  const info = S.info;
  if (!v || !info) return;
  const revision = ++streamRevision;
  cancelMetadataSeek?.();
  cancelMetadataSeek = null;
  const level = activeLevel();
  S.transcoding = forceTranscode || directFailed || !info.direct || level !== "original";
  auto?.settle(performance.now());
  emit("ghg-quality", level);
  // AV-03/AV-12: assumes the transcode stream starts EXACTLY at `at`. That is
  // guaranteed since the accurate-seek fix in server/src/stream.js (video is
  // re-encoded on seek instead of keyframe-snapped stream-copy).
  S.offset = S.transcoding ? at : 0;
  S.target = !S.transcoding && at > 0 ? at : null;
  v.src = streamUrl(at);
  applyRate();
  v.volume = S.volume / 100;
  v.muted = S.muted;
  if (S.target !== null) {
    // native seek once metadata is there
    const onMeta = () => {
      if (revision === streamRevision) v.currentTime = S.target ??= at;
      v.removeEventListener("loadedmetadata", onMeta);
      cancelMetadataSeek = null;
    };
    v.addEventListener("loadedmetadata", onMeta);
    cancelMetadataSeek = () => v.removeEventListener("loadedmetadata", onMeta);
  }
  applySubTrack();
  if (S.wantsPlay) {
    // Der Browser verlangt erst einen Tipp auf „Abspielen": als Pause anzeigen.
    await v.play().catch((e) => { if (e?.name === "NotAllowedError" && revision === streamRevision) S.wantsPlay = false; });
  }
  if (revision === streamRevision) {
    emit("pause", v.paused);
    emit("duration", mediaDuration());
  }
}

/** Tempo und Tonhöhe setzen. Ein neues `src` stellt beides zurück. */
function applyRate() {
  const v = S.video as (HTMLVideoElement & { webkitPreservesPitch?: boolean; mozPreservesPitch?: boolean }) | null;
  if (!v) return;
  v.preservesPitch = S.preservePitch;
  if ("webkitPreservesPitch" in v) v.webkitPreservesPitch = S.preservePitch;
  if ("mozPreservesPitch" in v) v.mozPreservesPitch = S.preservePitch;
  v.defaultPlaybackRate = S.speed;
  v.playbackRate = S.speed;
}

async function webSeekAbs(t: number) {
  const v = S.video;
  if (!v || !S.info) return;
  const target = Math.max(0, Math.min(t, mediaDuration() || t));
  if (!S.transcoding) {
    S.target = target; // lädt es noch, gilt das neue Ziel beim Start
    v.currentTime = target;
  } else {
    const pending = startStream(target, true);
    const revision = streamRevision;
    await pending;
    if (revision !== streamRevision) return;
  }
  emit("time-pos", target);
}

const externalSubId = () => (S.info?.subtitleStreams.length ?? 0) + 1;
function dropExternalSub() {
  if (S.externalSub?.url.startsWith("blob:")) URL.revokeObjectURL(S.externalSub.url);
  S.externalSub = null;
}

function applySubTrack() {
  const v = S.video;
  if (!v || !S.info) return;
  if (S.subEl) {
    // Erst abschalten: Eine gerade sichtbare Zeile blieb sonst nach dem Entfernen für
    // immer im Bild stehen, unter der jeweils aktuellen.
    S.subEl.track.mode = "disabled";
    S.subEl.remove();
    S.subEl = null;
  }
  for (const t of Array.from(v.textTracks)) t.mode = "disabled";
  if (S.sid === "no") return;
  const external = S.sid === externalSubId() ? S.externalSub : null;
  const sub = S.info.subtitleStreams[(S.sid as number) - 1];
  if (!sub && !external) return;
  const tr = document.createElement("track");
  tr.kind = "subtitles";
  tr.label = external?.title || sub?.title || sub?.lang || `Untertitel ${S.sid}`;
  tr.srclang = sub?.lang || "de";
  tr.src = external ? external.url : withToken(S.info.untertitelUrl && sub.track
    ? `${S.info.untertitelUrl}&track=${encodeURIComponent(sub.track)}`
    : `/api/subs/${S.info.mediaType}/${S.info.id}/${sub.index}.vtt`);
  tr.default = true;
  v.appendChild(tr);
  tr.addEventListener("load", () => {
    rememberCues(tr);
    alignCues(tr);
    tr.track.mode = "showing";
  });
  tr.track.mode = "showing";
  S.subEl = tr;
}

// HLS beginnt beim Spulen wieder bei 0; die VTT-Zeiten gehoeren zur ganzen
// Datei. Ohne diesen Ausgleich erscheinen Untertitel nach dem Spulen zu spaet.
const cueSources = new WeakMap<HTMLTrackElement, { cue: VTTCue; start: number; end: number }[]>();
function rememberCues(track: HTMLTrackElement) {
  cueSources.set(track, Array.from(track.track.cues || []).map(c => ({ cue: c as VTTCue, start: c.startTime, end: c.endTime })));
}
function alignCues(track: HTMLTrackElement) {
  const source = cueSources.get(track);
  if (!source) return;
  for (const c of Array.from(track.track.cues || [])) track.track.removeCue(c);
  for (const {cue,start,end} of source) {
    const delta = S.subDelay - S.offset;
    if (end + delta <= 0) continue;
    cue.startTime = Math.max(0, start + delta);
    cue.endTime = Math.max(cue.startTime + .001, end + delta);
    cue.snapToLines = false; cue.line = 100-subtitleAppearance.bottomPercent; cue.lineAlign = "end";
    track.track.addCue(cue);
  }
}

// ─── public API (mpv-compatible surface) ─────────────────────────────────────

export async function init(opts?: { path?: string; args?: string[]; observedProperties?: readonly string[] }): Promise<void> {
  if (IS_TAURI) {
    await native.init(opts as never);
    if (usesServer()) await attachRemote();
    return;
  }
  if (!S.video) S.video = createVideo();
}

/** Invalidate pending browser probes without stopping the current media. */
export function cancelPendingLoad(): void {
  if (viaServer()) cancelRemoteLoad();
  else if (!IS_TAURI) ++loadRevision;
}

export async function destroy(): Promise<void> {
  if (IS_TAURI) { detachRemote(); return native.destroy(); }
  ++loadRevision; ++streamRevision;
  cancelMetadataSeek?.(); cancelMetadataSeek = null;
  if (autoTimer) clearInterval(autoTimer);
  if (recoveryTimer) clearTimeout(recoveryTimer);
  autoTimer = null; recoveryTimer = null; auto = null;
  releaseHls(); dropExternalSub();
  if (S.video) {
    S.video.pause();
    S.video.removeAttribute("src");
    S.video.load();
  }
  box()?.remove();
  document.body.classList.remove("ghg-web-video");
  if (S.posTimer) clearInterval(S.posTimer);
  Object.assign(S, {
    video: null,
    info: null,
    path: null,
    offset: 0,
    transcoding: false,
    aid: 1,
    sid: "no",
    loop: false,
    margins: { l: 0, r: 0, t: 0, b: 0 },
    subEl: null,
    subDelay: 0,
    posTimer: null,
    wantsPlay: false,
    target: null,
  });
}

/** Name des n-ten Teils im Kapitelmenü. */
export const partTitle = (index: number) => `Teil ${index + 1}`;
/** Lokale Datei für mpv. Mehrere Teile werden zu EINEM durchgehenden Titel verbunden
 *  (mpv nennt das EDL); die Länge vor jedem Namen erlaubt darin auch Komma und Strichpunkt. */
function localFile([path, options]: unknown[]): unknown[] {
  const parts = (options as { parts?: string[] } | undefined)?.parts;
  if (!parts || parts.length < 2) return [path];
  const bytes = new TextEncoder();
  return [`edl://${parts.map((p, i) => `%${bytes.encode(p).length}%${p},title=${partTitle(i)}`).join(";")}`];
}

export async function command(name: string, args: unknown[] = []): Promise<void> {
  if (viaServer()) return remoteCommand(name, args);
  if (IS_TAURI) { await native.command(name, (name === "loadfile" ? localFile(args) : args) as never); return; }
  const v = S.video;
  switch (name) {
    case "loadfile": {
      const path = String(args[0] ?? "");
      const revision = ++loadRevision;
      const info = await invoke<WebPlayInfo>("play_info", { path });
      if (revision !== loadRevision) return;
      const nextAuto = webStreamQuality() === "auto" ? await prepareAuto(info) : null;
      if (revision !== loadRevision) return;
      auto = nextAuto; directFailed = false; recovery = { at: -1, tries: 0 };
      autoTimer ??= setInterval(() => void watchQuality(), 1000);
      S.path = path;
      S.aid = 1;
      S.sid = "no";
      S.info = info;
      dropExternalSub();
      if (!S.video) S.video = createVideo();
      S.wantsPlay = true;
      // Gleich an der gemerkten Stelle beginnen. Vorher startete jeder Film von vorn und
      // sprang nach dem ersten Bild — bei Umwandlung zweimal Arbeit für den Server.
      const start = Number((args[1] as { start?: number } | undefined)?.start) || 0;
      await startStream(Math.max(0, Math.min(start, (info.duration || start) - 1)));
      if (revision === loadRevision) emit("duration", mediaDuration());
      break;
    }
    case "seek": {
      const [amount, mode] = [Number(args[0] ?? 0), String(args[1] ?? "relative")];
      await webSeekAbs(mode === "absolute" ? amount : mediaPos() + amount);
      break;
    }
    case "frame-step":
      if (v) {
        v.pause();
        v.currentTime = Math.min(v.duration || Infinity, v.currentTime + 1 / 25);
      }
      break;
    case "frame-back-step":
      if (v) {
        v.pause();
        v.currentTime = Math.max(0, v.currentTime - 1 / 25);
      }
      break;
    case "add": {
      // chapter navigation: add ["chapter", ±1]
      const target = String(args[0]) === "chapter" ? chapterTarget(S.info?.chapters, mediaPos(), Number(args[1]) || 1) : null;
      if (target != null) await webSeekAbs(target);
      break;
    }
    case "sub-add": {
      // external subtitle picked in the browser (object URL, SRT converted by caller)
      const url = String(args[0] ?? "");
      if (S.info && url) {
        dropExternalSub();
        S.externalSub = { url, title: String(args[2] ?? "") || "Eigene Datei" };
        S.sid = externalSubId();
        applySubTrack();
      }
      break;
    }
    case "screenshot-to-file": {
      if (!v) break;
      const canvas = document.createElement("canvas");
      canvas.width = v.videoWidth;
      canvas.height = v.videoHeight;
      canvas.getContext("2d")?.drawImage(v, 0, 0);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `GHGFlix_${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      }, "image/png");
      break;
    }
    default:
      break;
  }
}

export async function getProperty<T>(name: string): Promise<T> {
  if (viaServer()) return getRemoteProperty<T>(name);
  if (IS_TAURI) return (await native.getProperty(name as never)) as T;
  const v = S.video;
  switch (name) {
    case "track-list": {
      const info = S.info;
      const out: unknown[] = [];
      (info?.audioStreams ?? []).forEach((a, i) =>
        out.push({ id: i + 1, type: "audio", selected: S.aid === i + 1, lang: a.lang ?? undefined, title: a.title ?? undefined, codec: a.codec }),
      );
      (info?.subtitleStreams ?? []).forEach((s, i) =>
        out.push({ id: i + 1, type: "sub", selected: S.sid === i + 1, lang: s.lang ?? undefined, title: s.title ?? undefined, codec: s.codec, forced: s.forced }),
      );
      if (S.externalSub) out.push({ id: externalSubId(), type: "sub", selected: S.sid === externalSubId(), title: S.externalSub.title });
      return out as T;
    }
    case "audio-device-list":
      return [] as T;
    case "chapter-list":
      return (S.info?.chapters ?? []) as T;
    case "width":
      return (S.info?.width ?? v?.videoWidth ?? 0) as T;
    case "height":
      return (S.info?.height ?? v?.videoHeight ?? 0) as T;
    case "pause":
      return (v?.paused ?? true) as T;
    case "time-pos":
      return mediaPos() as T;
    case "duration":
      return mediaDuration() as T;
    case "volume":
      return S.volume as T;
    case "mute":
      return S.muted as T;
    case "speed":
      return S.speed as T;
    default:
      return null as T;
  }
}

export async function setProperty(name: string, value: unknown): Promise<void> {
  if (viaServer()) return setRemoteProperty(name, value);
  if (IS_TAURI) return native.setProperty(name as never, value as never);
  const v = S.video;
  switch (name) {
    case "pause":
      S.wantsPlay = !value;
      if (v) {
        if (value) v.pause();
        else await v.play().catch(() => {});
      }
      break;
    case "volume":
      S.volume = Math.max(0, Math.min(100, Number(value) || 0));
      if (v) v.volume = S.volume / 100;
      break;
    case "mute":
      S.muted = Boolean(value);
      if (v) v.muted = S.muted;
      break;
    case "speed":
      S.speed = Number(value) || 1;
      applyRate();
      break;
    case "audio-pitch-correction":
      S.preservePitch = value !== false && value !== "no";
      applyRate();
      break;
    case "aid": {
      const id = value === "no" ? 1 : Number(value) || 1;
      if (id !== S.aid) {
        S.aid = id;
        // audio selection needs the transcoder (browser can't switch tracks in-stream)
        if (S.info) await startStream(mediaPos(), true);
      }
      break;
    }
    case "sid":
      S.sid = value === "no" ? "no" : Number(value) || "no";
      applySubTrack();
      break;
    case "ghg-quality":
      {
        const before = S.info ? activeLevel() : null;
        if (!saveStreamQuality(value) || !S.info) break;
        if (value === "auto") { const info = S.info, next = await prepareAuto(info); if (S.info !== info) break; auto = next; }
        else auto = null;
        // Gleiche Stufe wie bisher (z. B. "Automatisch" lief schon in 720p):
        // nicht neu laden, das wäre eine Unterbrechung ohne Nutzen.
        if (activeLevel() !== before) await startStream(mediaPos());
        else emit("ghg-quality", activeLevel());
      }
      break;
    case "loop-file":
      S.loop = value === "inf" || value === true;
      break;
    case "video-aspect-override":
      S.aspect = String(value);
      applyAspect();
      break;
    case "video-margin-ratio-left":
      S.margins.l = Number(value) || 0;
      applyMargins();
      break;
    case "video-margin-ratio-right":
      S.margins.r = Number(value) || 0;
      applyMargins();
      break;
    case "video-margin-ratio-top":
      S.margins.t = Number(value) || 0;
      applyMargins();
      break;
    case "video-margin-ratio-bottom":
      S.margins.b = Number(value) || 0;
      applyMargins();
      break;
    case "audio-delay":
    case "audio-device":
      break; // not possible in a browser — documented in Einstellungen (Web-Hinweis)
    case "sub-delay":
      S.subDelay = Number(value) || 0;
      if (S.subEl) alignCues(S.subEl);
      break;
    case "sub-scale": {
      await applySubtitleStyle({ ...subtitleAppearance, sizePercent: Number(value)*100 });
      break;
    }
    default:
      break;
  }
}

export async function observeProperties(
  props: readonly string[],
  cb: PropCb,
): Promise<() => void> {
  if (viaServer()) return observeRemote(cb);
  if (IS_TAURI) {
    // Native subscriptions only forward changes: duration may never change
    // during a handoff. Subscribe first, then hydrate unchanged properties.
    const changed = new Set<string>();
    let active = true;
    const un = await native.observeProperties(props as never, ((e: { name: string; data: unknown }) => {
      changed.add(e.name);
      if (active) cb(e);
    }) as never);
    await Promise.all(props.filter((name) => name !== "eof-reached").map(async (name) => {
      try {
        const data = await native.getProperty(name as never);
        if (active && !changed.has(name)) cb({ name, data });
      } catch { /* unavailable until the file is loaded */ }
    }));
    return () => { active = false; un(); };
  }
  S.observers.add(cb);
  // push current values immediately so late subscribers (mini player) sync up
  const v = S.video;
  if (v) {
    cb({ name: "pause", data: v.paused });
    cb({ name: "duration", data: mediaDuration() });
    cb({ name: "time-pos", data: mediaPos() });
  }
  return () => S.observers.delete(cb);
}

/** Browser picture-in-picture for the web player (mpv uses a real always-on-top
 *  window on desktop — see the Web-Hinweis in Einstellungen). */
export async function webTogglePip(): Promise<boolean> {
  const v = S.video;
  if (!v) return false;
  const doc = document as Document & { pictureInPictureElement?: Element; exitPictureInPicture?: () => Promise<void> };
  try {
    if (doc.pictureInPictureElement) {
      await doc.exitPictureInPicture?.();
      return false;
    }
    const request = (v as HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }).requestPictureInPicture;
    if (!request) return false;
    await request.call(v);
    return !!doc.pictureInPictureElement;
  } catch {
    return false;
  }
}

/** Convert SRT text to WebVTT (for external subtitle files picked in the browser). */
export function srtToVtt(srt: string): string {
  return (
    "WEBVTT\n\n" +
    srt
      .replace(/\r/g, "")
      .replace(/^\d+\s*$/gm, "")
      .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2")
      .trim()
  );
}
