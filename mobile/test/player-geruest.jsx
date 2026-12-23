/** Gemeinsames Gerüst der Player-Tests: der echte Player mit einem nachgebauten expo-video,
 *  dessen Ereignisse jeder Test selbst auslöst. */
import React, { useRef } from "react";
import Module from "node:module";
import { vi } from "vitest";
import { act } from "@testing-library/react";
import { FokusProvider } from "../src/fokus.js";

export const players = [];
/** Was „wach halten" gerade verlangt, und was das Gerät an Ton abspielen kann. */
export const geraet = { wach: false, tonAusser: [], ausgesteckt: new Set() };

function makePlayer() {
  const listeners = new Map();
  let position = 0;
  const p = {
    playing: false, status: "idle", duration: 90, source: null, loaded: false,
    addListener(name, fn) { const set = listeners.get(name) ?? new Set(); set.add(fn); listeners.set(name, set); return { remove: () => set.delete(fn) }; },
    emit(name, data) { for (const fn of [...(listeners.get(name) ?? [])]) fn(data); },
    replace: vi.fn((source) => { p.source = source; p.loaded = false; p.status = "loading"; p.emit("statusChange", { status: "loading" }); }),
    play: vi.fn(() => { p.playing = true; p.emit("playingChange", { isPlaying: true }); }),
    pause: vi.fn(() => { p.playing = false; p.emit("playingChange", { isPlaying: false }); }),
    ready(mehr) { p.loaded = true; p.status = "readyToPlay"; p.emit("sourceLoad", { videoSource: p.source, duration: 90, ...mehr }); p.emit("statusChange", { status: "readyToPlay" }); },
    fail(message) { p.status = "error"; p.emit("statusChange", { status: "error", error: { message } }); },
    time(t) { position = t; p.emit("timeUpdate", { currentTime: t }); },
    get currentTime() { return position; },
    set currentTime(t) { if (p.loaded) position = t; },
  };
  players.push(p); return p;
}

const originalLoad = Module._load;
Module._load = function (name, ...args) {
  if (name === "expo-video") return {
    VideoView: () => <div>Video</div>,
    useVideoPlayer: () => { const ref = useRef(null); if (!ref.current) ref.current = makePlayer(); return ref.current; },
  };
  if (name === "expo-keep-awake") return { async activateKeepAwakeAsync() { geraet.wach = true; }, async deactivateKeepAwake() { geraet.wach = false; } };
  if (name === "expo-modules-core") return { requireOptionalNativeModule: () => ({
    getPlayableAudioAsync: async (typen) => typen.filter((t) => !geraet.tonAusser.includes(t)),
    addListener: (_, fn) => { geraet.ausgesteckt.add(fn); return { remove: () => geraet.ausgesteckt.delete(fn) }; },
  }) };
  return originalLoad.call(this, name, ...args);
};
const { PlayerScreen } = await import("../src/player.js");
Module._load = originalLoad;

export const info = (id = 1, direct = true, mehr = {}) => ({ duration: 90, direct, directUrl: `/video/${id}.mp4`, transcodeUrl: `/transcode/${id}`, spuren: {}, ...mehr });
const props = { base: "http://fixture", conn: { profile: 7 }, type: "episode", id: 1, title: "Serie", pop() {}, push() {} };
export const draw = (extra = {}) => <FokusProvider><PlayerScreen {...props} {...extra} /></FokusProvider>;
export const flush = (fn) => act(async () => { fn?.(); });
