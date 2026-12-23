import { expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ observe: vi.fn(), get: vi.fn(), un: vi.fn(), command: vi.fn() }));
vi.mock("./platform", () => ({ IS_TAURI: true, usesServer: () => false, withToken: (s: string) => s }));
vi.mock("./backend", () => ({ invoke: vi.fn() }));
vi.mock("tauri-plugin-mpv-api", () => ({ observeProperties: mocks.observe, getProperty: mocks.get, command: mocks.command }));
import { command, observeProperties } from "./mpv";
import { splitParts } from "./versions";
it("hydrates unchanged duration when reattaching to a running native player", async () => {
  mocks.observe.mockResolvedValue(mocks.un);
  mocks.get.mockImplementation(async (name) => name === "duration" ? 7200 : 345);
  const cb = vi.fn();
  const un = await observeProperties(["duration", "time-pos", "eof-reached"], cb);
  expect(cb).toHaveBeenCalledWith({ name: "duration", data: 7200 });
  expect(cb).toHaveBeenCalledWith({ name: "time-pos", data: 345 });
  expect(mocks.get).not.toHaveBeenCalledWith("eof-reached");
  un(); expect(mocks.un).toHaveBeenCalled();
});
it("does not overwrite a fresh event with an older pending snapshot", async () => {
  let event: (e: any) => void;
  mocks.observe.mockImplementation(async (_p, cb) => { event = cb; return mocks.un; });
  mocks.get.mockImplementation(async () => { event({ name: "duration", data: 800 }); return 100; });
  const cb = vi.fn();
  await observeProperties(["duration"], cb);
  expect(cb).toHaveBeenCalledExactlyOnceWith({ name: "duration", data: 800 });
});
it("plays a title split over several files as one, whatever the names contain", async () => {
  await command("loadfile", ["D:/f 1.mkv", { start: 0, parts: ["D:/Grün, Teil 1; x.mkv", "D:/f 2.mkv"] }]);
  // Länge in Bytes, nicht in Zeichen: „ü" zählt doppelt.
  expect(mocks.command).toHaveBeenCalledWith("loadfile", ["edl://%23%D:/Grün, Teil 1; x.mkv,title=Teil 1;%10%D:/f 2.mkv,title=Teil 2"]);
  await command("loadfile", ["D:/f 1.mkv", { start: 0, parts: [] }]);
  expect(mocks.command).toHaveBeenLastCalledWith("loadfile", ["D:/f 1.mkv"]);
});
it("tells parts from quality versions and picks the right quality for each part", () => {
  const v = (id: number, path: string, height: number) => ({ id, path, height });
  const files = [v(1, "D:/S/S01E12 Part 2 1080p.mkv", 1080), v(2, "D:/S/S01E12 Part 1 720p.mkv", 720), v(3, "D:/S/S01E12 Part 1 1080p.mkv", 1080)];
  expect(splitParts(files, "highest")?.map((f) => f.id)).toEqual([3, 1]);
  expect(splitParts(files, "720")?.map((f) => f.id)).toEqual([2, 1]);
  for (const names of [["Finale Part 1 720p.mkv", "Finale Part 1 1080p.mkv"], ["Film.DVD5.mkv", "Film.DVD9.mkv"], ["Film 4K.mkv", "Film 1080p.mkv"], ["Dune Part 2 4K.mkv", "Dune 1080p.mkv"]]) expect(splitParts(names.map((n, i) => v(i, n, 720)), "highest")).toBeNull();
  expect(splitParts([v(1, "S01E01b.mkv", 1), v(2, "S01E01a.mkv", 1)], "highest")?.map((f) => f.id)).toEqual([2, 1]);
});
