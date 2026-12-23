// @vitest-environment jsdom
/** Regeln der Windows-Wiedergabe am Server, die sich ohne mpv prüfen lassen. Der ganze Ablauf
 *  mit echtem mpv steht in tests/integration/windows-mpv.test.ts. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ event: (_: unknown) => {}, command: vi.fn(), set: vi.fn(), get: vi.fn(), info: {} as Record<string, unknown> }));
vi.mock("./platform", () => ({ withToken: (s: string) => s }));
vi.mock("./backend", () => ({ invoke: async () => m.info }));
vi.mock("tauri-plugin-mpv-api", () => ({ command: m.command, setProperty: m.set, getProperty: m.get, listenEvents: async (cb: (e: unknown) => void) => { m.event = cb; return () => {}; } }));
import { attachRemote, detachRemote, getRemoteProperty, observeRemote, remoteCommand, setRemoteProperty } from "./mpvRemote";

const seen: { name: string; data: unknown }[] = [];
const of = (name: string) => seen.filter((e) => e.name === name).map((e) => e.data);
const prop = (name: string, data: unknown) => m.event({ event: "property-change", name, data });
let entry = 0, stop = () => {};
/** mpv hat die zuletzt verlangte Datei geladen. */
const loaded = () => { m.event({ event: "start-file", playlist_entry_id: entry }); m.event({ event: "file-loaded" }); };
beforeEach(async () => {
  vi.useFakeTimers(); seen.length = 0; vi.clearAllMocks();
  m.info = { mediaType: "episode", id: 7, duration: 2700, height: 1080, width: 1920, kbps: 9000, stufen: [{ id: "low", height: 480, kbps: 2128 }], direct: true, directUrl: "/stream?x=1", transcodeUrl: "/transcode?x=1", audioStreams: [], subtitleStreams: [], chapters: [] };
  m.command.mockImplementation(async (name: string) => (name === "loadfile" ? { playlist_entry_id: ++entry } : null));
  m.set.mockResolvedValue(undefined); m.get.mockResolvedValue(null);
  await attachRemote(); stop = await observeRemote((e) => seen.push(e));
  await setRemoteProperty("ghg-quality", "original");
});
afterEach(() => { stop(); detachRemote(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("eine abgerissene Verbindung ist kein Ende — sonst galt die Folge als gesehen", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw TypeError("offline"); }));
  await remoteCommand("loadfile", ["D:/f.mkv", { start: 600 }]); loaded();
  prop("duration", 2700); prop("time-pos", 640); prop("eof-reached", true);
  await vi.advanceTimersByTimeAsync(20);
  expect(of("eof-reached")).toEqual([]);
  expect(m.set).toHaveBeenLastCalledWith("pause", false);
  expect(m.command.mock.calls.filter(([n]) => n === "loadfile").length).toBe(2);
  expect(m.set).toHaveBeenCalledWith("start", "640");
  loaded(); prop("time-pos", 2690); prop("eof-reached", true);
  expect(of("eof-reached")).toEqual([true]);
});

it("zeigt nach drei Versuchen den Grund, den der Server nennt", async () => {
  vi.stubGlobal("fetch", vi.fn(async (u: string) => u.includes("/api/ping") ? { ok: true } : { ok: false, json: async () => ({ error: "Zu viele gleichzeitige Video-Umwandlungen (max. 3)." }) }));
  await setRemoteProperty("ghg-quality", "low");
  await remoteCommand("loadfile", ["D:/f.mkv"]);
  for (const ms of [0, 1500, 4000, 0]) { m.event({ event: "start-file", playlist_entry_id: entry }); m.event({ event: "end-file", reason: "error", playlist_entry_id: entry }); await vi.advanceTimersByTimeAsync(ms + 20); }
  expect(of("ghg-error")).toEqual(["Zu viele gleichzeitige Video-Umwandlungen (max. 3)."]);
  expect(m.command.mock.calls.filter(([n]) => n === "loadfile").length).toBe(4);
});

it("späte Meldungen der alten Datei verschieben die Stelle nicht", async () => {
  await remoteCommand("loadfile", ["D:/f.mkv", { start: 100 }]); loaded(); prop("time-pos", 100.5);
  await setRemoteProperty("ghg-quality", "low");
  prop("time-pos", 101); prop("demuxer-cache-time", 300);          // noch vom Original
  expect(await getRemoteProperty("time-pos")).toBe(100.5);
  loaded(); prop("time-pos", 1);
  expect(await getRemoteProperty("time-pos")).toBe(101.5);
});
