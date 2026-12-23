import React, { useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { draw as zeichnen, flush, geraet, info, players } from "./player-geruest.jsx";
import { AppState, appState, remoteKey } from "react-native";
import { STANDARD, laden, sichern } from "../src/einstellungen.js";

const AUDIO = [
  { nr: 0, id: "a0", name: "Deutsch · 5.1 · AC3", sprache: "ger", codec: "ac3", standard: true },
  { nr: 1, id: "a1", name: "Englisch · Stereo · AAC", sprache: "eng", codec: "aac" },
];
const SUB = [
  { nr: 0, id: "s0", name: "Deutsch", sprache: "ger", text: true },
  { nr: 1, id: "s1", name: "Englisch", sprache: "eng", text: true },
];
const HLS = { hlsUrl: "/hls/1.m3u8?x=1", untertitelUrl: "/api/untertitel/episode/1?x=1", vcodec: "h264", height: 1080 };

let api, plan, speicher, antworten;
beforeEach(async () => {
  players.length = 0; vi.useFakeTimers();
  Object.assign(geraet, { wach: false, tonAusser: [] }); geraet.ausgesteckt.clear();
  AppState.currentState = "active";
  speicher = new Map();
  AsyncStorage.getItem.mockImplementation(async (k) => speicher.get(k) ?? null);
  AsyncStorage.setItem.mockImplementation(async (k, v) => { speicher.set(k, v); });
  await laden(); await sichern({ ...STANDARD });
  plan = {};
  api = vi.fn(async (url, o) => o?.method === "POST" ? {} : url === "/api/progress" ? [] : plan[url] ?? info(Number(url.split("/").at(-1))));
  antworten = [];
  vi.stubGlobal("fetch", vi.fn(async (url) => { const a = antworten.shift() ?? { status: 404, text: "{}" }; return { ok: a.status < 300, status: a.status, headers: new Map(Object.entries(a.kopf ?? {})), text: async () => a.text, json: async () => JSON.parse(a.text), url }; }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const draw = (extra = {}) => zeichnen({ api, ...extra });
const posts = (pfad) => api.mock.calls.filter(([u, o]) => o?.method === "POST" && u.startsWith(pfad));
const knopf = (name) => screen.getByRole("button", { name });

it("Umstellungen bei Ton, Untertitel und Tempo gelten für die nächste Folge derselben Serie", async () => {
  plan["/api/play/episode/1"] = info(1, true, { spuren: { audio: AUDIO, sub: SUB }, ...HLS });
  // In Folge 2 liegen die Spuren andersherum.
  plan["/api/play/episode/2"] = info(2, false, { vcodec: "wmv3", spuren: { audio: [{ ...AUDIO[1], nr: 0, id: "a0" }, { ...AUDIO[0], nr: 1, id: "a1" }], sub: [{ ...SUB[1], nr: 0, id: "s0" }, { ...SUB[0], nr: 1, id: "s1" }] }, hlsUrl: "/hls/2.m3u8?x=1", untertitelUrl: HLS.untertitelUrl });
  function Serie() { const [r, setR] = useState({ id: 1, showId: 5, prevEp: null, nextEp: { id: 2, next: null } }); return draw({ ...r, push: setR }); }
  await flush(() => render(<Serie />));
  players[0].availableAudioTracks = AUDIO; act(() => players[0].ready());
  fireEvent.click(knopf("Sprache & Untertitel"));
  await flush(() => fireEvent.click(screen.getByRole("button", { name: /^Audio: Englisch/ })));

  await flush(() => fireEvent.click(screen.getByRole("button", { name: /^Untertitel: Deutsch/ })));
  expect(screen.getByText("Gilt auch für die nächsten Folgen dieser Serie")).toBeTruthy();
  fireEvent.click(knopf("Fertig"));
  fireEvent.click(knopf("Optionen")); fireEvent.click(screen.getByText(/^Geschwindigkeit ·/)); fireEvent.click(screen.getByText("1.25×"));
  await flush(() => fireEvent.click(knopf("Nächste Folge")));
  expect(players[1].source).toContain("a=0&");                                 // Englisch liegt dort an erster Stelle
  expect(fetch.mock.calls.at(-1)[0]).toContain("track=s1");                    // deutsche Untertitel an zweiter
  act(() => players[1].ready());
  expect(players[1].playbackRate).toBe(1.25);
});

it("eine andere Serie behält ihre Vorgaben, ausgeschaltete Untertitel bleiben ausgeschaltet", async () => {
  await sichern({ ...STANDARD, utAn: true, utSprache: "ger" });
  plan["/api/play/episode/1"] = info(1, true, { spuren: { audio: AUDIO, sub: SUB }, ...HLS });
  const ui = await act(async () => render(draw({ showId: 8, nextEp: null, prevEp: null })));
  expect(fetch.mock.calls.at(-1)[0]).toContain("track=s0");
  fireEvent.click(knopf("Sprache & Untertitel"));
  await flush(() => fireEvent.click(screen.getByRole("button", { name: /^Untertitel: Aus/ })));
  ui.unmount(); fetch.mockClear();
  await flush(() => render(draw({ showId: 8, nextEp: null, prevEp: null })));
  expect(fetch).not.toHaveBeenCalled();
  cleanup();
  await flush(() => render(draw({ showId: 9, nextEp: null, prevEp: null })));
  expect(fetch.mock.calls.at(-1)[0]).toContain("track=s0");
});

it("wer die App beim Laden verlässt, hört nichts aus der Hosentasche", async () => {
  await flush(() => render(draw()));
  const p = players[0]; p.play.mockClear();
  act(() => appState("background"));
  act(() => p.ready());
  expect(p.play).not.toHaveBeenCalled(); expect(p.playing).toBe(false);
  act(() => appState("active"));
  fireEvent.click(knopf("Abspielen"));
  expect(p.playing).toBe(true);
});

it("„Pause“ zählt auch, wenn die Datei noch gar nicht geladen ist", async () => {
  let fertig;
  api.mockImplementation(async (url, o) => o ? {} : url === "/api/progress" ? [] : new Promise((r) => { fertig = () => r(info(1)); }));
  await flush(() => render(draw()));
  fireEvent.click(knopf("Pausieren"));
  await flush(() => fertig());
  act(() => players[0].ready());
  expect(players[0].playing).toBe(false);
  expect(knopf("Abspielen")).toBeTruthy();
});

it("abgezogene Kopfhörer halten an, und in der Pause darf der Bildschirm ausgehen", async () => {
  await flush(() => render(draw()));
  const p = players[0]; await flush(() => { p.ready(); p.time(20); });
  expect(geraet.wach).toBe(true);
  await flush(() => geraet.ausgesteckt.forEach((fn) => fn()));
  expect(p.playing).toBe(false); expect(geraet.wach).toBe(false);
  expect(posts("/api/progress").at(-1)[1].body.position).toBe(20);
});

it("schwarzes Bild: Kommt nach dem Start kein Bild, wandelt der Server um", async () => {
  plan["/api/play/episode/1"] = info(1, false, { ...HLS, vcodec: "av1" });
  await flush(() => render(draw()));
  const p = players[0];
  expect(p.source).toContain("/video/1.mp4");
  await flush(() => { p.ready({ availableVideoTracks: [{ id: "1", isSupported: false }] }); p.time(0); p.time(1); });
  expect(p.source).toContain("/video/1.mp4");
  await flush(() => p.time(1.8));
  expect(p.source).toContain("/hls/1.m3u8"); expect(p.source).toContain("q=high"); expect(p.source).toContain("t=1&");
});

it("„über den Herstellerangaben“ läuft weiter direkt, solange ein Bild kommt", async () => {
  await flush(() => render(draw()));
  const p = players[0]; p.videoTrack = { id: "1" };
  await flush(() => { p.ready({ availableVideoTracks: [{ id: "1", isSupported: false }] }); p.time(0); p.time(3); });
  expect(p.source).toContain("/video/1.mp4");
});

it("Tunnel: Der Player versucht es eine Minute lang weiter, mit Hinweis und ohne umzuwandeln", async () => {
  await flush(() => render(draw()));
  const p = players[0]; act(() => { p.ready(); p.time(33); });
  const weg = () => flush(() => p.fail("A playback exception has occurred: Source error java.net.SocketTimeoutException: timeout"));
  await weg();
  expect(screen.queryByText(/Verbindung unterbrochen/)).toBeNull();          // der erste Versuch kommt sofort und still
  for (const ms of [1500, 3000, 6000, 12000, 15000]) { await weg(); expect(screen.getByText(/Verbindung unterbrochen/)).toBeTruthy(); await flush(() => vi.advanceTimersByTime(ms)); }
  expect(p.replace.mock.calls.every(([s]) => s.includes("/video/1.mp4"))).toBe(true);
  await flush(() => p.ready());
  expect(p.currentTime).toBe(33);
  await flush(() => p.time(34));
  expect(screen.queryByText(/Verbindung unterbrochen/)).toBeNull();
  expect(p.playing).toBe(true);
});

it("Router-Neustart: Nach dem Aufgeben geht es von selbst weiter, an derselben Stelle", async () => {
  await flush(() => render(draw()));
  const alt = players[0]; act(() => { alt.ready(); alt.time(33); });
  const weg = () => flush(() => alt.fail("Source error java.net.ConnectException: Failed to connect to /192.168.1.5:8484"));
  for (const ms of [0, 1500, 3000, 6000, 12000, 15000, 15000, 15000]) { await weg(); await flush(() => vi.advanceTimersByTime(ms)); }
  await weg();
  expect(screen.getByRole("alert").textContent).toContain("Sobald er wieder antwortet");
  await flush(() => vi.advanceTimersByTime(60000)); expect(players).toHaveLength(1);
  antworten = [{ status: 200, text: "{}" }]; fetch.mockClear();
  await flush(() => vi.advanceTimersByTime(10000)); expect(fetch.mock.calls[0][0]).toBe("http://fixture/api/ping"); expect(players).toHaveLength(1);   // irgendein anderes Gerät
  antworten = [{ status: 200, text: JSON.stringify({ app: "ghgflix-server" }) }];
  await flush(() => vi.advanceTimersByTime(10000)); await flush();
  const neu = players.at(-1); expect(neu).not.toBe(alt);
  await flush(() => neu.ready()); expect(neu.currentTime).toBe(33); expect(neu.playing).toBe(true);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("gibt der Server die Datei nicht heraus, steht sein Grund da, statt sinnlos umzuwandeln", async () => {
  await flush(() => render(draw()));
  antworten = [{ status: 404, text: JSON.stringify({ error: "Die Videodatei ist gerade nicht erreichbar." }) }];
  await flush(() => players[0].fail("A playback exception has occurred: Source error Response code: 404"));
  expect(screen.getByRole("alert").textContent).toContain("Die Videodatei ist gerade nicht erreichbar.");
  expect(players[0].replace).toHaveBeenCalledTimes(1);
});

it("stummer Film: Kann das Gerät AC3 nicht, wandelt der Server nur den Ton um", async () => {
  geraet.tonAusser = ["audio/ac3"];
  plan["/api/play/episode/1"] = info(1, false, { spuren: { audio: AUDIO, sub: [] }, ...HLS });
  await flush(() => render(draw()));
  const p = players[0];
  expect(p.source).toContain("/hls/1.m3u8"); expect(p.source).toContain("q=original"); expect(p.source).toContain("a=0");
  act(() => { p.ready(); p.time(30); });
  // Die englische Spur ist AAC: Dafür braucht es keine Umwandlung mehr.
  fireEvent.click(knopf("Sprache & Untertitel"));
  await flush(() => fireEvent.click(screen.getByRole("button", { name: /^Audio: Englisch/ })));
  expect(p.source).toContain("/video/1.mp4");
  p.availableAudioTracks = AUDIO; act(() => p.ready());
  expect(p.currentTime).toBe(30); expect(p.audioTrack).toEqual(AUDIO[1]);
  await flush(() => fireEvent.click(screen.getByRole("button", { name: /^Audio: Deutsch/ })));
  expect(p.source).toContain("/hls/1.m3u8"); expect(p.source).toContain("t=30");
});

it("ein Gerät mit AC3-Decoder spielt dieselbe Datei weiter direkt", async () => {
  plan["/api/play/episode/1"] = info(1, false, { spuren: { audio: AUDIO, sub: [] }, ...HLS });
  await flush(() => render(draw()));
  expect(players[0].source).toContain("/video/1.mp4");
});

it("nach dem Ende spielt „Abspielen“ noch einmal von vorn", async () => {
  await flush(() => render(draw({ nextEp: null, prevEp: null })));
  const p = players[0]; act(() => { p.ready(); p.time(89.9); });
  act(() => { p.playing = false; p.emit("playToEnd", {}); });
  fireEvent.click(knopf("Abspielen"));
  expect(p.currentTime).toBe(0); expect(p.playing).toBe(true);
});

it("sagt, wo fortgesetzt wird, und kann von vorn beginnen", async () => {
  api.mockImplementation(async (url, o) => o ? {} : url === "/api/progress" ? [{ mediaType: "episode", refId: 1, position: 50, duration: 90 }] : info());
  await flush(() => render(draw()));
  const p = players[0]; act(() => { p.ready(); p.time(50.5); });
  expect(screen.getByText("Fortgesetzt bei 0:50")).toBeTruthy();
  fireEvent.click(knopf("Von vorn beginnen"));
  expect(p.currentTime).toBe(0); expect(p.playing).toBe(true);
  expect(screen.queryByText(/Fortgesetzt bei/)).toBeNull();
});

it("nennt den Grund des Servers und macht nach „Erneut versuchen“ an derselben Stelle weiter", async () => {
  plan["/api/play/episode/1"] = info(1, false, { ...HLS, vcodec: "wmv3" });
  await flush(() => render(draw()));
  const p = players[0]; act(() => { p.ready(); p.time(42); });
  antworten = [{ status: 503, text: JSON.stringify({ error: "Zu viele gleichzeitige Video-Umwandlungen (max. 3)." }) }];
  for (const warten of [0, 1500, 4000, 0]) await flush(() => { p.fail("Response code: 503"); vi.advanceTimersByTime(warten); });
  expect(screen.getByRole("alert").textContent).toContain("Zu viele gleichzeitige Video-Umwandlungen");
  expect(posts("/api/hls/stop")).toHaveLength(0);
  await flush(() => fireEvent.click(knopf("Erneut versuchen")));
  expect(players[1].source).toContain("t=42");
});

it("gibt die Umwandlung auf dem Server beim Verlassen und beim Folgenwechsel frei", async () => {
  plan["/api/play/episode/1"] = info(1, false, { ...HLS, vcodec: "wmv3" });
  function Serie() { const [r, setR] = useState({ id: 1, prevEp: null, nextEp: { id: 2, next: null } }); return draw({ ...r, push: setR }); }
  const ui = await act(async () => render(<Serie />));
  act(() => players[0].ready());
  await flush(() => fireEvent.click(knopf("Nächste Folge")));
  expect(posts("/api/hls/stop").map(([u]) => u)).toEqual(["/api/hls/stop?titel=episode:1"]);
  await flush(() => ui.unmount());
  expect(posts("/api/hls/stop")).toHaveLength(1);   // Folge 2 lief direkt, da gibt es nichts freizugeben
});

it("wartet auf Untertitel, die der Server erst aus der Datei holen muss", async () => {
  await sichern({ ...STANDARD, utAn: true });
  plan["/api/play/episode/1"] = info(1, true, { spuren: { audio: AUDIO, sub: SUB }, ...HLS });
  antworten = [{ status: 202, text: "{}", kopf: { "Retry-After": "4" } }, { status: 200, text: "WEBVTT\n\n00:00:10.000 --> 00:00:14.000\nHallo\n\n00:00:12.000 --> 00:00:13.000\nSCHILD: Hafen\n" }];
  await flush(() => render(draw()));
  expect(screen.getByText("Untertitel werden vorbereitet …")).toBeTruthy();
  await flush(() => vi.advanceTimersByTime(4000));
  await flush();
  const p = players[0]; act(() => { p.ready(); p.time(12.5); });
  expect(document.body.textContent).toContain("Hallo\nSCHILD: Hafen");
});

it("Fernbedienung: → bei ausgeblendeter Leiste spult, und der nächste Druck spult weiter", async () => {
  await flush(() => render(draw({ nextEp: null, prevEp: null })));
  const p = players[0]; act(() => { p.ready(); p.time(5); });
  act(() => vi.advanceTimersByTime(6000));
  expect(screen.queryByRole("button", { name: "Pausieren" })).toBeNull();
  await flush(() => remoteKey("right"));
  expect(p.currentTime).toBe(35);
  await flush(() => remoteKey("right"));
  expect(p.currentTime).toBe(65);
});
