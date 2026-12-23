/**
 * Wiedergabe-Verträge, auf die sich alle Apps verlassen (3.8.0):
 *   - Qualitätsstufen: nur sinnvolle werden angeboten, jede liefert wirklich
 *     die versprochene Auflösung (HLS und MP4)
 *   - eine Folge kommt vollständig an, auch nach dem Spulen
 *   - ersetzte/fertig kopierte Dateien bekommen ihre echte Laufzeit
 *   - Qualitätsvarianten spielen ihre eigene Datei
 *   - eine abgebrochene Umwandlung sieht nicht wie ein Videoende aus
 *   - Kapitel/Intro, Untertiteldateien, Messpunkt
 * Benutzt echte ffmpeg-Dateien und den echten Server.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DATEN = mkdtempSync(join(tmpdir(), "ghgflix-wiedergabe-"));
const MEDIEN = join(DATEN, "medien");
mkdirSync(MEDIEN, { recursive: true });
const port = await new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
Object.assign(process.env, { DATA_DIR: DATEN, PORT: String(port), HOST: "127.0.0.1", GHGFLIX_PASSWORD: "test", AUTO_SCAN: "off", SUPABASE_URL: "", SUPABASE_SERVICE_KEY: "", FEED_INTERVAL_SEC: "99999", TRANSCODE_MAX: "8" });

const ff = (...args) => { const r = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { encoding: "utf8" }); assert.equal(r.status, 0, r.stderr); };
const probe = (pfad, ...args) => JSON.parse(spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", ...args, pfad], { encoding: "utf8" }).stdout || "{}");
const video = (ziel, { sek = 12, groesse = "1920x1080", extra = [] } = {}) => ff("-f", "lavfi", "-i", `testsrc2=size=${groesse}:rate=24:duration=${sek}`, "-f", "lavfi", "-i", `sine=frequency=440:duration=${sek}`, ...extra, "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-g", "48", "-c:a", "aac", ziel);

const FILM = join(MEDIEN, "Film.mp4"), FOLGE = join(MEDIEN, "S01E01.mkv"), KLEIN = join(MEDIEN, "S01E01.klein.mp4"), KURZ = join(MEDIEN, "kurz.mp4");
const META = join(DATEN, "kapitel.txt");
writeFileSync(META, ";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1\nSTART=0\nEND=2\ntitle=Rueckblick\n[CHAPTER]\nTIMEBASE=1/1\nSTART=2\nEND=6\ntitle=Intro\n[CHAPTER]\nTIMEBASE=1/1\nSTART=6\nEND=12\ntitle=Teil 1\n");
video(FILM);
video(FOLGE, { extra: ["-i", META, "-map_metadata", "2"] });
video(KLEIN, { groesse: "640x360" });
video(KURZ, { sek: 4, groesse: "640x360" });
writeFileSync(join(MEDIEN, "S01E01.de.srt"), "1\n00:00:01,000 --> 00:00:03,000\nHallo\n");

const { openDb } = await import("../src/db.js");
const db = openDb();
db.prepare("INSERT INTO movies(id,title,path,added_at) VALUES(1,'Film',?,1)").run(FILM);
db.prepare("INSERT INTO shows(id,title,added_at,intro_start,intro_end) VALUES(1,'Serie',1,NULL,NULL)").run();
db.prepare("INSERT INTO episodes(id,show_id,season,episode,path,added_at) VALUES(1,1,1,1,?,1)").run(FOLGE);
db.prepare("INSERT INTO episode_files(id,episode_id,path,added_at) VALUES(7,1,?,1),(8,1,?,1)").run(FOLGE, KLEIN);
await import("../src/index.js");
const base = `http://127.0.0.1:${port}`;
let token = "";
const hole = (pfad, body) => fetch(base + pfad + (pfad.includes("token=") ? "" : `${pfad.includes("?") ? "&" : "?"}token=${token}`), body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
const js = async (...a) => { const r = await hole(...a); const d = await r.json(); assert.equal(r.status, 200, JSON.stringify(d)); return d; };
let geprueft = 0;
const ok = (wert, text) => { assert.ok(wert, text); geprueft++; console.log("  ✓ " + text); };

/** Eine HLS-Umwandlung bis zum Ende abholen und zu EINER Datei zusammensetzen. */
let hlsNr = 0;
async function hlsGanz(url) {
  const master = await (await hole(url)).text();
  const liste = master.split("\n").find((l) => l.startsWith("/api/hls/s/"));
  let text = "";
  for (let i = 0; i < 160 && !text.includes("#EXT-X-ENDLIST"); i++) { text = await (await fetch(base + liste)).text(); if (!text.includes("#EXT-X-ENDLIST")) await new Promise((r) => setTimeout(r, 250)); }
  assert.ok(text.includes("#EXT-X-ENDLIST"), "HLS-Liste wurde nie fertig");
  const ordner = liste.split("/index.m3u8")[0], teile = [];
  for (const seg of text.split("\n").filter((l) => /^seg/.test(l))) teile.push(Buffer.from(await (await fetch(`${base}${ordner}/${seg}`)).arrayBuffer()));
  const ziel = join(DATEN, `hls-${++hlsNr}.ts`); writeFileSync(ziel, Buffer.concat(teile));
  return { ziel, master, summe: [...text.matchAll(/#EXTINF:([\d.]+)/g)].reduce((n, m) => n + Number(m[1]), 0) };
}

try {
  token = (await js("/api/login", { password: "test" })).token;
  const konto = await js("/api/accounts/setup", { email: "a@example.test", password: "ein-passwort", setupKey: readFileSync(join(DATEN, "account-setup-key"), "utf8") });
  token = konto.token;
  await js("/api/accounts/select-profile", { id: 1 });

  console.log("\n── Qualitätsstufen ──");
  const film = await js("/api/play/movie/1");
  ok(film.kbps > 0 && film.duration > 11.5, "Datenrate und Laufzeit werden gemeldet");
  ok(!film.stufen.some((s) => s.id === "high" && s.kbps >= film.kbps), "Keine Stufe, die mehr Daten bräuchte als das Original");
  ok(film.stufen.some((s) => s.id === "minimal" && s.height === 240) && film.stufen.some((s) => s.id === "mini"), "Es gibt Stufen für sehr langsames Internet");
  const { stufenFuer } = await import("../src/qualitaet.js");
  ok([[1080, 1700], [1080, 5000], [1080, 9000], [720, 1200], [2160, 25000], [480, 900]].every(([height, kbps]) => { const l = stufenFuer({ height, kbps }); return l.length >= 2 && l.every((s, i) => s.kbps < (l[i - 1]?.kbps ?? kbps)); }), "Jede kleinere Stufe braucht weniger Daten als die darüber — auch bei sparsamen Dateien");
  const { bildArgs, stufe } = await import("../src/qualitaet.js");
  const groesse = (w, h, name) => { const z = join(DATEN, `g-${w}x${h}.mp4`); const f = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", `color=red:size=${w}x${h}:rate=5:duration=0.4`, ...bildArgs(stufe(name)), z], { encoding: "utf8" }); assert.equal(f.status, 0, f.stderr); return spawnSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height", "-of", "csv=p=0", z], { encoding: "utf8" }).stdout.trim(); };
  ok(groesse(3840, 1600, "high") === "1920,800" && groesse(1440, 1080, "medium") === "960,720" && groesse(640, 266, "high") === "640,266", "1080p heißt höchstens 1920×1080: Kinobreite, 4:3 und kleine Dateien behalten ihr Seitenverhältnis");
  const nachfrage = await fetch(`${base}/api/transcode/movie/1?q=low&token=${token}`, { headers: { Range: "bytes=5000-" } });
  ok(nachfrage.status === 416, "Nachfragen „ab Byte N“ nach einem Abriss starten keine Umwandlung von vorn");
  const [k360, k240, mp4] = await Promise.all([
    hlsGanz("/api/hls/movie/1/master.m3u8?q=mini"), hlsGanz("/api/hls/movie/1/master.m3u8?q=minimal"),
    hole("/api/transcode/movie/1?q=low").then(async (r) => { const z = join(DATEN, "low.mp4"); writeFileSync(z, Buffer.from(await r.arrayBuffer())); return z; }),
  ]);
  const hoehe = (f) => probe(f).streams.find((s) => s.codec_type === "video").height;
  ok(hoehe(k360.ziel) === 360 && hoehe(k240.ziel) === 240 && hoehe(mp4) === 480, "360p, 240p und 480p kommen wirklich in dieser Auflösung an");
  ok(/RESOLUTION=640x360/.test(k360.master), "Die Master-Liste nennt die ausgelieferte Auflösung");
  ok(Math.abs(k360.summe - 12) < 0.6 && Math.abs(Number(probe(mp4).format.duration) - 12) < 0.6, "Der Film kommt vollständig an (HLS und MP4)");
  const ab8 = await hlsGanz("/api/hls/movie/1/master.m3u8?q=mini&t=8");
  ok(Math.abs(ab8.summe - 4) < 0.6, "Nach dem Spulen fehlt am Ende nichts");

  console.log("\n── Echte Laufzeit statt altem Stand ──");
  copyFileSync(KURZ, join(MEDIEN, "Wechsel.mp4"));
  db.prepare("INSERT INTO movies(id,title,path,added_at) VALUES(2,'Wechsel',?,1)").run(join(MEDIEN, "Wechsel.mp4"));
  ok(Math.abs((await js("/api/play/movie/2")).duration - 4) < 0.3, "Erste (noch unvollständige) Fassung: 4 Sekunden");
  copyFileSync(FILM, join(MEDIEN, "Wechsel.mp4"));
  const fertig = await js("/api/play/movie/2");
  ok(Math.abs(fertig.duration - 12) < 0.3 && fertig.height === 1080, "Nach dem Ersetzen gilt sofort die neue Laufzeit");
  ok(db.prepare("SELECT duration FROM movies WHERE id=2").get().duration > 11, "und sie steht auch in der Bibliothek");
  db.prepare("INSERT INTO movies(id,title,path,added_at) VALUES(3,'Weg','/gibt/es/nicht.mkv',1)").run();
  const weg = await hole("/api/play/movie/3");
  ok(weg.status === 404 && /nicht erreichbar/.test((await weg.json()).error), "Fehlende Datei: klare Meldung statt endlosem Laden");

  console.log("\n── Varianten, Kapitel, Untertiteldateien ──");
  const gross = await js("/api/invoke/play_info", { path: FOLGE }), klein = await js("/api/invoke/play_info", { path: KLEIN });
  ok(gross.result.height === 1080 && klein.result.height === 360 && klein.result.datei === 8, "Jede Version meldet ihre eigene Auflösung");
  const laenge = async (u) => Number((await fetch(`${base}${u}&token=${token}`, { headers: { Range: "bytes=0-1" } })).headers.get("content-range").split("/")[1]);
  ok(await laenge(gross.result.directUrl) === readFileSync(FOLGE).length && await laenge(klein.result.directUrl) === readFileSync(KLEIN).length, "und spielt ihre eigene Datei");
  ok((await hole("/api/stream/episode/1?f=999")).status === 404, "Fremde Datei-Kennungen werden abgewiesen");
  const folge = await js("/api/play/episode/1");
  ok(folge.kapitel.length === 3 && folge.intro?.start === 2 && folge.intro?.end === 6, "Intro kommt aus dem Kapitel");
  ok(gross.result.subtitleStreams.some((s) => s.track === "d0" && s.lang === "de"), "Untertiteldateien neben dem Video sind auch im Webplayer da");
  ok(/Hallo/.test(await (await hole(`${gross.result.untertitelUrl}&track=d0`)).text()), "und lassen sich laden");
  db.prepare("UPDATE episodes SET tracks=?").run(JSON.stringify({ audio: [], sub: [], kapitel: [] }));
  ok((await js("/api/play/episode/1")).intro === null, "Ohne Angabe wird kein Intro geraten");
  db.prepare("UPDATE shows SET intro_start=1, intro_end=5").run();
  ok((await js("/api/play/episode/1")).intro?.end === 5, "Das an der Serie festgelegte Intro gilt");

  console.log("\n── Abbruch ist kein Ende ──");
  const { killAllTranscodes } = await import("../src/stream.js");
  const antwort = await hole("/api/transcode/movie/1?q=original&t=1");
  const leser = antwort.body.getReader(); await leser.read();
  setTimeout(() => void killAllTranscodes(), 50);
  let sauber = true;
  try { while (!(await leser.read()).done); } catch { sauber = false; }
  ok(!sauber, "Bricht ffmpeg ab, reißt die Verbindung statt sauber zu enden");

  console.log("\n── Verlassene Umwandlungen blockieren niemanden ──");
  const { activeTranscodeCount } = await import("../src/stream.js");
  const hls = await import("../src/hls.js");
  await hls.alleHlsBeenden(); await killAllTranscodes();
  // Lang genug, dass die (gedrosselte) Umwandlung während des ganzen Abschnitts läuft
  for (const [id, name] of [[11, "lang1.mkv"], [12, "lang2.mkv"], [13, "lang3.mkv"]]) {
    if (id === 11) video(join(MEDIEN, name), { sek: 240, groesse: "160x90" }); else copyFileSync(join(MEDIEN, "lang1.mkv"), join(MEDIEN, name));
    db.prepare("INSERT INTO movies(id,title,path,added_at) VALUES(?,?,?,1)").run(id, name, join(MEDIEN, name));
  }
  process.env.TRANSCODE_MAX = "1";
  const zweites = (await js("/api/login", { password: "test" })).token;
  const freund = (await (await fetch(`${base}/api/accounts/login?token=${zweites}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "a@example.test", password: "ein-passwort" }) })).json()).token;
  await fetch(`${base}/api/accounts/select-profile?token=${freund}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: 1 }) });
  const oeffnen = async (id, wer = token) => { const r = await fetch(`${base}/api/hls/movie/${id}/master.m3u8?q=mini&token=${wer}`); return { status: r.status, text: await r.text() }; };
  const sidVon = (o) => o.text.match(/\/api\/hls\/s\/([a-f0-9]+)\//)[1];
  const eins = await oeffnen(11);
  const wachsend = await (await fetch(`${base}/api/hls/s/${sidVon(eins)}/index.m3u8?token=${token}`)).text();
  ok(/^#EXTM3U\n#EXT-X-START:TIME-OFFSET=0/.test(wachsend) && !wachsend.includes("ENDLIST"), "Eine wachsende Liste beginnt am Anfang, nicht 30 Sekunden später");
  ok((await oeffnen(12)).status === 200 && activeTranscodeCount() === 1, "Öffnet dasselbe Gerät etwas Neues, macht seine alte Umwandlung Platz");
  const belegt = await oeffnen(13, freund);
  ok(belegt.status === 503 && /Zu viele gleichzeitige/.test(belegt.text), "Wer gerade zuschaut, wird von anderen nicht unterbrochen");
  hls.sitzung(sidVon(await oeffnen(12))).letzterZugriff = Date.now() - 25000;
  ok((await oeffnen(13, freund)).status === 200 && activeTranscodeCount() === 1, "Hat ein Gerät still aufgehört, bekommt das nächste den Platz");
  await fetch(`${base}/api/hls/stop?titel=movie:12&token=${freund}`, { method: "POST" });
  ok(activeTranscodeCount() === 1, "Eine verspätete Abmeldung vom vorigen Titel trifft den neuen nicht");
  await fetch(`${base}/api/hls/stop?titel=movie:13&token=${freund}`, { method: "POST" });
  ok(activeTranscodeCount() === 0 && hls.hlsSitzungsZahl() === 0, "Player geschlossen: Die Umwandlung endet sofort");
  process.env.TRANSCODE_MAX = "8";

  console.log("\n── Messpunkt ──");
  const mess = await hole("/api/messung?kb=256");
  ok((await mess.arrayBuffer()).byteLength === 256 * 1024, "Liefert genau die angeforderte Menge");
  ok((await hole("/api/messung?kb=999999")).headers.get("content-length") === String(4096 * 1024), "ist nach oben begrenzt");
  ok((await fetch(`${base}/api/messung?kb=16`)).status === 401, "und nicht ohne Anmeldung erreichbar");

  console.log("\n── Anmeldung bleibt bei Nutzung bestehen ──");
  const accounts = await import("../src/accounts.js");
  const TAG = 86400000, zeile = () => db.prepare("SELECT expires_at FROM account_sessions WHERE token_hash=?").get(accounts.digest(token));
  db.prepare("UPDATE account_sessions SET expires_at=?").run(Date.now() + 2 * TAG);
  await js("/api/accounts/me");
  ok(zeile().expires_at > Date.now() + 179 * TAG, "Jede Nutzung verlängert die Sitzung um 180 Tage");
  db.prepare("UPDATE account_sessions SET expires_at=?").run(Date.now() - 1000);
  ok((await hole("/api/accounts/me")).status === 401, "Ein ein halbes Jahr unbenutztes Gerät muss sich neu anmelden");

  const { alleHlsBeenden } = await import("../src/hls.js");
  await alleHlsBeenden(); await killAllTranscodes();
  console.log(`\n${geprueft} Prüfungen bestanden.`);
  db.close(); rmSync(DATEN, { recursive: true, force: true });
  process.exit(0);
} catch (e) { console.error(e); process.exit(1); }
