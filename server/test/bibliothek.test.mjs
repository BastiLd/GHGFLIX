/**
 * Bibliothek und Stabilität (3.8.0):
 *   - aufgeteilte Folgen (Part1/Part2) sind beide erreichbar, Fassungen bleiben Fassungen
 *   - ersetzte und bessere Dateien bekommen ihre eigenen Technik-Daten
 *   - Fortschritt und „Meine Liste" überleben Umbenennen, Neuaufbau und eine Störung
 *   - keine Anfrage von außen kann den Server beenden, Abbrüche lassen keine Datei offen
 *   - Tonspuren, Vorschaubilder und Aufnahmen (.ts)
 * Echter Server, echter Scanner, echte ffmpeg-Dateien.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DATEN = mkdtempSync(join(tmpdir(), "ghgflix-bibliothek-")), SERIEN = join(DATEN, "serien"), FILME = join(DATEN, "filme");
for (const d of [join(SERIEN, "Teile"), join(SERIEN, "Fassung"), FILME]) mkdirSync(d, { recursive: true });
const port = await new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
Object.assign(process.env, { DATA_DIR: DATEN, PORT: String(port), HOST: "127.0.0.1", GHGFLIX_PASSWORD: "", AUTO_SCAN: "off", TMDB_KEY: "", SUPABASE_URL: "", SUPABASE_SERVICE_KEY: "", FEED_INTERVAL_SEC: "99999", TRANSCODE_MAX: "8", TRICKPLAY_INTERVAL: "2" });

const ff = (...args) => { const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); };
const dauer = (pfad) => Number(JSON.parse(spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", pfad], { encoding: "utf8" }).stdout || "{}").format?.duration) || 0;
// Aufgefüllt auf feste Datenrate: Der Scanner übergeht Dateien unter 1 MB als Schnipsel.
const FUELLEN = ["-b:v", "6M", "-minrate", "6M", "-maxrate", "6M", "-bufsize", "2M", "-x264-params", "nal-hrd=cbr:force-cfr=1:filler=1"];
const video = (ziel, sek, groesse = "320x180", ...extra) => ff("-f", "lavfi", "-i", `testsrc2=size=${groesse}:rate=12:duration=${sek}`, "-f", "lavfi", "-i", `sine=frequency=440:duration=${sek}`, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-g", "24", ...(sek < 60 ? FUELLEN : []), "-c:a", "aac", ...extra, ziel);

const T = (n) => join(SERIEN, "Teile", n), F = (n) => join(SERIEN, "Fassung", n);
video(T("Teile S01E01 Part1.mp4"), 4); video(T("Teile S01E01 Part2.mp4"), 6); video(T("Teile S01E02.mp4"), 3);
video(T("Teile S01E03 Finale Part 1 480p.mp4"), 3); video(T("Teile S01E03 Finale Part 1 1080p.mp4"), 3, "640x360");
video(F("Fassung S01E01 kurz.mp4"), 3);
video(join(FILME, "Nordwind (2020).mp4"), 3); video(join(FILME, "Sturm (2021).mp4"), 3, "640x360");
video(join(FILME, "Alt (1990).mp4"), 70, "320x240");
ff("-f", "lavfi", "-i", "testsrc2=size=320x180:rate=12:duration=6", "-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-f", "lavfi", "-i", "sine=frequency=880:duration=6", "-map", "0:v", "-map", "1:a", "-map", "2:a",
  "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", ...FUELLEN, "-c:a:0", "aac", "-c:a:1", "ac3", join(FILME, "Zweiton (2022).mkv"));
video(join(FILME, "Aufnahme (2023).ts"), 6);

const { addLibrary, openDb } = await import("../src/db.js");
const db = openDb();
addLibrary(SERIEN, "show", "Serien"); addLibrary(FILME, "movie", "Filme");
const { scanLibrary, scanState } = await import("../src/scanner.js");
await import("../src/index.js");
const base = `http://127.0.0.1:${port}`;
let token = "", geprueft = 0;
const hole = (pfad, body) => fetch(base + pfad + `${pfad.includes("?") ? "&" : "?"}token=${token}`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
const js = async (...a) => { const r = await hole(...a); const d = await r.json(); assert.equal(r.status, 200, JSON.stringify(d)); return d; };
const ok = (wert, text) => { assert.ok(wert, text); geprueft++; console.log("  ✓ " + text); };
const scan = async () => { await scanLibrary(); assert.equal(scanState.lastResult, "ok", scanState.lastResult); };
const film = (titel) => db.prepare("SELECT * FROM movies WHERE title=?").get(titel);

try {
  token = (await js("/api/accounts/setup", { email: "a@example.test", password: "ein-passwort", setupKey: readFileSync(join(DATEN, "account-setup-key"), "utf8") })).token;
  await js("/api/accounts/select-profile", { id: 1 });
  await scan();

  console.log("\n── Aufgeteilte Folgen ──");
  const teile = db.prepare("SELECT id FROM shows WHERE title='Teile'").get().id;
  const folgen = async () => (await js(`/api/shows/${teile}`)).seasons[0].episodes;
  let liste = await folgen();
  ok(liste.length === 4 && liste[0].path.includes("Part1") && liste[1].path.includes("Part2"), "Part 1 und Part 2 stehen als zwei Einträge nacheinander in der Liste");
  ok(liste.every((e, i) => e.episode === [1, 1, 2, 3][i]) && /Part ?2|Teil 2/.test(liste[1].title), "Beide behalten ihre Folgennummer, der zweite heißt nach seinem Teil");
  ok(Math.abs(liste[0].duration - 4) < 0.3 && Math.abs(liste[1].duration - 6) < 0.3, "Jeder Teil hat seine eigene Laufzeit");
  const web = (await js("/api/invoke/list_show_episodes", { showId: teile })).result;
  ok(web.map((e) => e.id).join() === liste.map((e) => e.id).join(), "Web und Apps sehen dieselbe Reihenfolge");
  const finale = (await js("/api/invoke/episode_versions", { id: liste[3].id })).result;
  ok(finale.length === 2 && liste[3].height === 360, "„Finale Part 1“ in zwei Auflösungen bleibt EINE Folge mit zwei Fassungen");
  await js("/api/progress", { mediaType: "episode", refId: liste[0].id, position: 2, duration: 4, watched: false });
  await scan(); await scan();
  ok((await folgen()).map((e) => e.id).join() === liste.map((e) => e.id).join(), "Weitere Suchläufe ändern daran nichts");

  console.log("\n── Ersetzte und bessere Dateien ──");
  const fassung = () => db.prepare("SELECT e.* FROM episodes e JOIN shows s ON s.id=e.show_id WHERE s.title='Fassung'").get();
  ok(Math.abs(fassung().duration - 3) < 0.3, "Erste Fassung: 3 Sekunden");
  video(F("Fassung S01E01 1080p.mkv"), 8, "640x360", "-c:a", "ac3"); await scan();
  ok(Math.abs(fassung().duration - 8) < 0.4 && fassung().acodec === "ac3" && fassung().path.includes("1080p"), "Kommt eine längere Fassung dazu, gelten deren Laufzeit und Codec");
  video(F("Fassung S01E01 2160p sample.mkv"), 2, "1280x720"); await scan();
  ok(fassung().path.includes("1080p"), "Ein kurzer Ausschnitt in 4K verdrängt nicht die ganze Folge");
  copyFileSync(T("Teile S01E01 Part2.mp4"), T("Teile S01E02.mp4")); await scan();
  ok(Math.abs((await folgen())[2].duration - 6) < 0.3, "Eine unter gleichem Namen ersetzte Datei wird neu gelesen");

  console.log("\n── Fortschritt und Merkliste bleiben ──");
  const stand = async (id) => (await js("/api/progress")).find((p) => p.refId === id);
  const n = film("Nordwind"), s = film("Sturm");
  await js("/api/progress", { mediaType: "movie", refId: n.id, position: 90, duration: 100, watched: true });
  await js("/api/favorites", { mediaType: "movie", refId: n.id });
  await js("/api/favorites", { mediaType: "show", refId: teile });
  db.prepare("UPDATE movies SET tmdb_id=77 WHERE id=?").run(s.id);
  await js("/api/favorites", { mediaType: "movie", refId: s.id });
  renameSync(n.path, join(FILME, "Nordwind - Neu geschnitten (2020).mp4")); await scan();
  const neu = db.prepare("SELECT id FROM movies WHERE path LIKE '%Neu geschnitten%'").get();
  ok(neu.id !== n.id && (await stand(neu.id))?.watched === 1, "Umbenannter Film bleibt gesehen");
  ok((await js("/api/favorites")).some((f) => f.mediaType === "movie" && f.refId === neu.id), "und steht weiter auf der Liste");
  renameSync(join(SERIEN, "Teile"), join(DATEN, "weg")); await scan();
  ok(!db.prepare("SELECT 1 FROM shows WHERE title='Teile'").get(), "Serienordner verschwunden: Die Serie ist weg");
  renameSync(join(DATEN, "weg"), join(SERIEN, "Teile")); await scan();
  const wieder = db.prepare("SELECT id FROM shows WHERE title='Teile'").get().id;
  ok((await js("/api/favorites")).some((f) => f.mediaType === "show" && f.refId === wieder), "Ist er wieder da, steht die Serie wieder auf der Liste");
  const erste = (await js(`/api/shows/${wieder}`)).seasons[0].episodes[0];
  ok((await stand(erste.id))?.position === 2, "und die gemerkte Stelle ist auch noch da");
  await js("/api/invoke/reset_library", {}); await scan();
  const listeNeu = await js("/api/favorites"), fortschrittNeu = await js("/api/progress");
  ok(listeNeu.length === 3 && fortschrittNeu.length === 2, "„Bibliothek neu aufbauen“ behält beides vollständig");
  const film2 = db.prepare("SELECT id FROM movies WHERE title='Sturm'").get().id;
  await js("/api/favorites", { mediaType: "movie", refId: film2 }); await scan();
  ok(!(await js("/api/favorites")).some((f) => f.refId === film2 && f.mediaType === "movie"), "Von der Liste Genommenes kommt nicht zurück");

  console.log("\n── Ton, Aufnahmen, Vorschaubilder ──");
  const laden = async (pfad, name) => { const r = await hole(pfad); const z = join(DATEN, name); writeFileSync(z, Buffer.from(await r.arrayBuffer())); return [r.status, dauer(z)]; };
  const zwei = film("Zweiton").id, ts = film("Aufnahme").id, alt = film("Alt");
  await js(`/api/play/movie/${zwei}`);
  const [a, b] = await Promise.all([laden(`/api/transcode/movie/${zwei}?q=original&a=1`, "z.mp4"), laden(`/api/transcode/movie/${ts}?q=original`, "t.mp4")]);
  ok(a[0] === 200 && Math.abs(a[1] - 6) < 0.4, "Zweite Tonspur in AC3 läuft auch mit „Original“ durch");
  ok(b[0] === 200 && Math.abs(b[1] - 6) < 0.4, "Fernsehaufnahme (.ts) bricht nicht nach dem Start ab");
  const leer = await hole(`/api/transcode/movie/${zwei}?q=high&t=5000`);
  ok(leer.status === 500 && /nichts mehr|fehlgeschlagen/.test((await leer.json()).error), "Kommt kein Bild, meldet der Server einen Fehler statt eines leeren Videos");
  const { buildTrickplay } = await import("../src/thumbs.js");
  const blatt = await buildTrickplay(alt.path, alt.duration);
  ok(blatt.count >= 30 && blatt.tileHeight === 180, "Vorschaubilder eines 4:3-Films haben ihre echte Höhe (240 × 180)");

  console.log("\n── Niemand kann den Server von außen beenden ──");
  const roh = (zeile) => new Promise((r) => { const c = connect(port, "127.0.0.1", () => c.write(`GET ${zeile} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`)); let t = ""; c.on("data", (d) => { t += d; }); c.on("close", () => r(t)); c.on("error", () => r(t)); });
  const antworten = await Promise.all(["//", "///", "//?x=1", "http://["].map(roh));
  ok(antworten.every((t) => /^HTTP\/1\.1 4\d\d/.test(t)), "Ungültige Adressen werden abgewiesen");
  const gross = await fetch(`${base}/api/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "x".repeat(30_000_000) }).then((r) => r.status, () => "getrennt");
  ok([413, "getrennt"].includes(gross) && (await js("/api/ping")).ok, "Eine riesige Anfrage wird abgebrochen, der Server läuft weiter");
  if (process.platform === "linux") {
    const offen = () => readdirSync("/proc/self/fd").filter((fd) => { try { return readlinkSync(`/proc/self/fd/${fd}`).startsWith(FILME); } catch { return false; } }).length;
    await Promise.all(Array.from({ length: 40 }, async () => { const c = new AbortController(); const r = await fetch(`${base}/api/stream/movie/${alt.id}?token=${token}`, { signal: c.signal, headers: { Range: "bytes=0-" } }); await r.body.getReader().read(); c.abort(); }).map((p) => p.catch(() => {})));
    for (let i = 0; i < 20 && offen(); i++) await new Promise((r) => setTimeout(r, 100));
    ok(offen() === 0, "Abgebrochene Übertragungen lassen keine Filmdatei offen");
  }

  const { killAllTranscodes } = await import("../src/stream.js"); await killAllTranscodes();
  console.log(`\n${geprueft} Prüfungen bestanden.`);
  db.close(); rmSync(DATEN, { recursive: true, force: true });
  process.exit(0);
} catch (e) { console.error(e); process.exit(1); }
