/** Die Wiedergabe der Windows-App an einem Server — mit echtem mpv, echtem Server und echten
 *  Umwandlungen. Nur Tauri selbst ist ersetzt: Die Befehle gehen statt durch das Plugin
 *  direkt an die Steckdose von mpv, mit denselben Startoptionen wie in Player.tsx. */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

type Reply = { data?: unknown; error: string; request_id?: number; event?: string };
const mpv = vi.hoisted(() => ({ call: null as unknown as (...c: unknown[]) => Promise<unknown>, listeners: new Set<(e: unknown) => void>() }));
vi.mock("tauri-plugin-mpv-api", () => ({
  init: async () => {}, destroy: async () => {},
  command: (name: string, args: unknown[] = []) => mpv.call(name, ...args),
  getProperty: (name: string) => mpv.call("get_property", name),
  setProperty: (name: string, value: unknown) => mpv.call("set_property", name, value),
  listenEvents: async (cb: (e: unknown) => void) => { mpv.listeners.add(cb); return () => { mpv.listeners.delete(cb); }; },
}));

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: () => T | Promise<T>, text: string, ms = 15000): Promise<T> {
  for (const end = Date.now() + ms; ;) { const v = await what(); if (v) return v; if (Date.now() > end) throw new Error(`Nicht eingetreten: ${text}`); await wait(60); }
}
const dir = mkdtempSync(join(tmpdir(), "ghgflix-mpv-"));
let server: ChildProcess, player: ChildProcess, sockets: Socket[] = [], base = "", port = 0;
const startServer = async () => {
  server = spawn(process.execPath, ["tests/integration/windows-server.mjs"], { env: { ...process.env, DATA_DIR: dir, PORT: String(port) }, stdio: "ignore" });
  await until(() => fetch(`${base}/api/ping`).then((r) => r.ok, () => false), "Server antwortet", 50000);
};
const stopServer = async () => { const gone = new Promise((r) => server.once("exit", r)); server.kill("SIGKILL"); await gone; };

function talk(socket: Socket, onEvent?: (e: Reply) => void) {
  let buffer = "", id = 0; const open = new Map<number, (r: Reply) => void>();
  socket.on("data", (d) => {
    buffer += d;
    for (let i; (i = buffer.indexOf("\n")) >= 0; buffer = buffer.slice(i + 1)) {
      const m = JSON.parse(buffer.slice(0, i)) as Reply;
      if (m.event) onEvent?.(m); else if (m.request_id) { open.get(m.request_id)?.(m); open.delete(m.request_id); }
    }
  });
  return async (...command: unknown[]) => {
    const request_id = ++id, reply = await new Promise<Reply>((r) => { open.set(request_id, r); socket.write(JSON.stringify({ command, request_id }) + "\n"); });
    if (reply.error !== "success") throw new Error(`mpv command failed: ${reply.error} (${command.slice(0, 2)})`);
    return reply.data ?? null;
  };
}

let shim: typeof import("../../src/lib/mpv");
const events: { name: string; data: unknown }[] = [];
const last = (name: string) => { for (let i = events.length - 1; i >= 0; i--) if (events[i].name === name) return events[i].data; };
const at = () => Number(last("time-pos") ?? -1);
const url = () => mpv.call("get_property", "path").then(String, () => "");
const FILM = () => join(dir, "medien", "Film.mkv");

beforeAll(async () => {
  port = await new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });
  base = `http://127.0.0.1:${port}`;
  await startServer();
  const post = async (path: string, token: string, body: unknown) => (await fetch(`${base}${path}?token=${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
  const entry = (await post("/api/login", "", { password: "test" })).token;
  const { token } = await post("/api/accounts/setup", entry, { email: "a@example.test", password: "ein-passwort", setupKey: readFileSync(join(dir, "account-setup-key"), "utf8") });
  await post("/api/accounts/select-profile", token, { id: 1 });

  const pipe = join(dir, "mpv.sock");
  player = spawn(process.env.MPV_PATH || "mpv", [`--input-ipc-server=${pipe}`, "--profile=libmpv", "--no-config", "--video-sync=audio", "--keep-open=yes", "--force-window=yes", "--audio-fallback-to-null=yes", "--hr-seek=yes", "--cache=yes", "--demuxer-max-bytes=192MiB", "--demuxer-readahead-secs=20", "--sub-auto=fuzzy", "--audio-file-auto=fuzzy", "--vo=null", "--ao=null"], { stdio: "ignore" });
  const plug = () => until(() => new Promise<Socket | null>((ok) => { const s = connect(pipe); s.once("connect", () => ok(s)); s.once("error", () => ok(null)); }), "mpv läuft");
  sockets = [await plug(), await plug()] as Socket[];
  mpv.call = talk(sockets[0]);
  const listen = talk(sockets[1], (e) => mpv.listeners.forEach((cb) => cb(e)));
  for (const [i, name] of ["pause", "time-pos", "duration", "eof-reached", "paused-for-cache", "demuxer-cache-time"].entries()) await listen("observe_property", i + 1, name);

  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) });
  Object.assign(window, { __TAURI_INTERNALS__: {} });
  const platform = await import("../../src/lib/platform");
  platform.configureAccountServer(base, "fixture"); platform.setAccountToken(token);
  shim = await import("../../src/lib/mpv");
  await shim.init({});
  await shim.observeProperties([], (e) => events.push(e));
});
afterAll(async () => { sockets.forEach((s) => s.destroy()); player?.kill(); server?.kill("SIGKILL"); await wait(200); rmSync(dir, { recursive: true, force: true }); });

it("Originaldatei: startet an der gemerkten Stelle, mit Untertiteldatei neben dem Film", async () => {
  await shim.setProperty("ghg-quality", "original");
  await shim.command("loadfile", [FILM(), { start: 100 }]);
  await until(() => at() > 100.3, "läuft ab 1:40"); expect(at()).toBeLessThan(104);
  expect(await url()).toContain("/api/stream/movie/1");
  expect(Math.round(Number(last("duration")))).toBe(600);
  const tracks = await shim.getProperty<{ id: number; type: string; lang?: string }[]>("track-list");
  expect(tracks.filter((t) => t.type === "audio").map((t) => t.lang)).toEqual(["ger", "eng"]);
  expect(tracks.filter((t) => t.type === "sub").map((t) => t.id)).toEqual([1, 501]);
  await shim.setProperty("sid", 501);
  await until(async () => String(await mpv.call("get_property", "sub-text")).startsWith("Datei 10"), "Untertiteldatei ist zu sehen");
});

it("kleinere Stufe: läuft an derselben Stelle weiter, Länge, Ton und Untertitel stimmen", async () => {
  await shim.setProperty("sid", 1); await shim.setProperty("aid", 2);
  const before = at();
  await shim.setProperty("ghg-quality", "mini");
  await until(async () => (await url()).includes("q=mini") && last("paused-for-cache") === false, "Strom in 360p");
  await until(() => at() > before + 0.5, "läuft weiter"); expect(at()).toBeLessThan(before + 8);
  expect(await url()).toMatch(/&a=1&/);                                        // die gewählte zweite Tonspur
  expect(await mpv.call("get_property", "height")).toBe(360);
  expect([await shim.getProperty("height"), Math.round(await shim.getProperty<number>("duration"))]).toEqual([720, 600]);
  expect(shim.webQualityState().level).toBe("mini");
  // Der Strom beginnt bei null; der Untertitel muss trotzdem zur Stelle im FILM passen.
  const matches = async () => { const text = String(await mpv.call("get_property", "sub-text")), t = at(); return /^Stelle \d+$/.test(text) && Math.abs(Number(text.slice(7)) - Math.floor(t)) <= 1; };
  await until(matches, "Untertitel passt zur Stelle");
});

it("Spulen: im Vorrat ohne Neustart, darüber hinaus genau einer — auch bei mehreren schnellen Sprüngen", async () => {
  await until(() => Number(last("demuxer-cache-time")) > at() + 20, "etwas Vorrat");
  // Aber nicht der ganze Film: Sonst rechnet der Server alles um, auch wenn niemand weiterschaut.
  await wait(2500); expect(Number(last("demuxer-cache-time")) - at()).toBeLessThan(150);
  const first = await url();
  await shim.command("seek", [10, "relative"]);
  await wait(400); expect(await url()).toBe(first);
  await shim.command("seek", [400, "absolute"]);
  for (let i = 0; i < 4; i++) { await wait(60); await shim.command("seek", [10, "relative"]); }
  await until(async () => /&t=440&/.test(await url()) && at() > 440.3, "landet bei 7:20"); expect(at()).toBeLessThan(446);
  await until(async () => /^Stelle 44\d$/.test(String(await mpv.call("get_property", "sub-text"))), "Untertitel nach dem Spulen");
});

it("Verbindung reißt ab: kein falsches Ende, danach geht es an derselben Stelle weiter", async () => {
  events.length = 0;
  await stopServer();
  await shim.setProperty("speed", 40);                                         // Vorrat schnell aufbrauchen
  await until(() => events.some((e) => e.name === "ghg-notice"), "Hinweis auf die Unterbrechung", 40000);
  const stopped = at();
  expect(events.some((e) => e.name === "eof-reached")).toBe(false); expect(stopped).toBeLessThan(590);
  await shim.setProperty("speed", 1);
  await startServer();
  await until(() => at() > stopped + 0.5 && last("paused-for-cache") === false, "läuft weiter", 30000);
  expect(at()).toBeLessThan(stopped + 12);
  expect(events.some((e) => e.name === "eof-reached" || e.name === "ghg-error")).toBe(false);
}, 90000);

it("zurück zum Original und echtes Ende: genau einmal gemeldet, „Abspielen“ beginnt von vorn", async () => {
  const before = at();
  await shim.setProperty("ghg-quality", "original");
  await until(async () => (await url()).includes("/api/stream/") && at() > before + 0.3, "wieder das Original"); expect(at()).toBeLessThan(before + 8);
  expect([await mpv.call("get_property", "aid"), await mpv.call("get_property", "sid")]).toEqual([2, 1]);
  events.length = 0;
  await shim.command("seek", [598, "absolute"]);
  await until(() => events.some((e) => e.name === "eof-reached"), "Ende"); await wait(700);
  expect(events.filter((e) => e.name === "eof-reached").length).toBe(1);
  await shim.setProperty("pause", false);
  await until(() => at() > 0.3 && at() < 10, "von vorn");
});
