/** Bedient die gebaute Handy-APK in einem Android-Emulator, gegen einen echten Server.
 *
 *    node tests/integration/android-app.mjs pfad/zur.apk
 *
 *  Braucht genau EINEN laufenden Emulator (adb), ffmpeg und `npm ci --prefix server`.
 *  Die Bedienung läuft über die Bedienungshilfen von Android, also so, wie auch ein
 *  Vorleseprogramm die App sieht. Bilder landen in test-results/android/. */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const APK = process.argv[2], PAKET = "com.bastild.ghgflix", PORT = 19844, BASIS = `http://127.0.0.1:${PORT}`;
const KONTO = { email: "test@example.test", password: "ein-passwort" };
const AUS = "test-results/android"; mkdirSync(AUS, { recursive: true });
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...a) => execFileSync("adb", a, { maxBuffer: 1 << 26, timeout: 90000, stdio: ["ignore", "pipe", "pipe"] });
const sh = (befehl) => adb("shell", befehl).toString();
const geraete = adb("devices").toString().split("\n").slice(1).filter((z) => /\tdevice/.test(z));
assert.ok(geraete.length === 1 && geraete[0].startsWith("emulator-"), "Es muss genau ein Emulator laufen — echte Geräte fasst dieses Skript nicht an");

/* ── Oberfläche lesen und bedienen ── */
const klartext = (s) => s.replace(/&#10;/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
function knoten() {
  for (let i = 0; i < 5; i++) {
    let roh = "";
    // Erst löschen: Solange sich etwas bewegt, scheitert das Auslesen, und es bliebe die alte Datei.
    try { roh = sh("rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; cat /sdcard/ui.xml 2> /dev/null || true"); } catch { /* noch einmal */ }
    const a = roh.indexOf("<hierarchy"), b = roh.lastIndexOf("</hierarchy>");
    if (a < 0 || b < 0) continue;
    return [...roh.slice(a, b).matchAll(/<node ([^>]*?)\/?>/g)].map(([, z]) => {
      const w = (n) => klartext(new RegExp(`(?:^| )${n}="([^"]*)"`).exec(z)?.[1] ?? ""), [x1, y1, x2, y2] = w("bounds").match(/\d+/g).map(Number);
      return { text: w("text"), name: w("content-desc"), art: w("class"), paket: w("package"), druck: w("clickable") === "true", x: (x1 + x2) >> 1, y: (y1 + y2) >> 1, sichtbar: x2 > x1 && y2 > y1 };
    }).filter((k) => k.sichtbar);
  }
  return [];
}
const passt = (muster, wert) => !!wert && (typeof muster === "string" ? wert === muster : muster.test(wert));
const suche = (muster, liste = knoten()) => liste.filter((k) => passt(muster, k.text) || passt(muster, k.name)).sort((a, b) => b.druck - a.druck)[0] ?? null;
async function sieht(muster, ms = 20000) {
  for (const ende = Date.now() + ms; ;) {
    const liste = knoten(), k = suche(muster, liste), haengt = liste.find((x) => x.paket === "android" && x.text === "Wait");
    if (k) return k;
    if (haengt) sh(`input tap ${haengt.x} ${haengt.y}`); // „… isn't responding" des langsamen Emulators
    if (Date.now() > ende) throw new Error(`Nicht zu sehen: ${muster}. Sichtbar: ${[...new Set(liste.map((x) => x.name || x.text).filter(Boolean))].join(" | ").slice(0, 900)}`);
    await warte(400);
  }
}
async function tippe(muster, ms) { const k = await sieht(muster, ms); sh(`input tap ${k.x} ${k.y}`); await warte(500); return k; }
async function schreibe(nr, text) { const feld = knoten().filter((k) => /EditText/.test(k.art))[nr]; assert.ok(feld, `Eingabefeld ${nr + 1} fehlt`); sh(`input tap ${feld.x} ${feld.y}`); await warte(400); sh(`input text '${text}'`); await warte(300); }
/** So weit rollen, bis das Gesuchte frei liegt, nicht halb unter Kopf- oder Fußzeile. */
async function rolleZu(muster, hoch = false) {
  for (let i = 0; i < 18; i++) { const k = suche(muster); if (k && k.y > 300 && k.y < 1950) return k; sh(hoch ? "input swipe 540 900 540 1500 300" : "input swipe 540 1500 540 900 300"); await warte(600); }
  return sieht(muster, 1000);
}
const zurueck = async () => { sh("input keyevent 4"); await warte(700); };
const oeffne = async () => { sh(`am start -n ${PAKET}/.MainActivity`); await warte(1500); };
let bildNr = 0;
function bild(name) {
  const datei = join(AUS, `${String(++bildNr).padStart(2, "0")}-${name}.png`);
  writeFileSync(datei, adb("exec-out", "screencap -p"));
  if (process.env.BILDER_INS_PROTOKOLL) {
    const jpg = execFileSync("ffmpeg", ["-loglevel", "error", "-i", datei, "-vf", "scale=300:-1", "-q:v", "7", "-f", "mjpeg", "-"]).toString("base64");
    for (let i = 0; i < jpg.length; i += 4000) console.log(`BILD ${bildNr}-${name} ${jpg.slice(i, i + 4000)}`);
  }
}

/* ── Server ── */
const daten = mkdtempSync(join(tmpdir(), "ghgflix-android-"));
let server, token = "";
const starteServer = async () => {
  server = spawn(process.execPath, ["tests/integration/film-server.mjs"], { env: { ...process.env, DATA_DIR: daten, PORT: String(PORT) }, stdio: "ignore" });
  for (let i = 0; i < 300; i++) { if (await fetch(`${BASIS}/api/ping`).then((r) => r.ok, () => false)) return; await warte(200); }
  throw new Error("Testserver startet nicht");
};
const frage = async (pfad, body) => { const r = await fetch(`${BASIS}${pfad}${pfad.includes("?") ? "&" : "?"}profile=1&token=${token}`, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); const d = await r.json(); assert.ok(r.ok, `${pfad}: ${JSON.stringify(d)}`); return d; };
const stand = async (typ, id) => (await frage("/api/progress")).find((p) => p.mediaType === typ && p.refId === id) ?? { position: 0, watched: false };
async function bis(was, text, ms = 40000) { for (const ende = Date.now() + ms; ;) { const w = await was(); if (w) return w; if (Date.now() > ende) throw new Error(`Nicht eingetreten: ${text}`); await warte(500); } }
const ok = (text) => console.log(`  ✓ ${text}`);

try {
  await starteServer();
  token = (await frage("/api/login", { password: "test" })).token;
  token = (await frage("/api/accounts/setup", { ...KONTO, setupKey: readFileSync(join(daten, "account-setup-key"), "utf8") })).token;
  await frage("/api/accounts/select-profile", { id: 1 });
  sh("settings put secure show_ime_with_hard_keyboard 0"); adb("logcat", "-c");
  adb("install", "-r", APK);

  console.log("\n── Start und Anmeldung ──");
  await oeffne(); await sieht("Adresse eingeben", 60000); bild("verbinden");
  await schreibe(0, `10.0.2.2:${PORT}`); await schreibe(1, "test"); await tippe("Verbinden");
  await sieht("Dein Account", 30000); await schreibe(0, KONTO.email); await schreibe(1, KONTO.password); bild("anmelden"); await tippe("Anmelden");
  await sieht(/^(Deine Profile|Neu hinzugefügt)$/, 30000);
  if (suche("Deine Profile")) { const p = (await frage("/api/profiles"))[0].name; await tippe(new RegExp(`^(. )?${p}$`)); }
  await sieht("Neu hinzugefügt", 30000); bild("start"); ok("App startet, verbindet sich und meldet an");

  console.log("\n── Wiedergabe und Qualität ──");
  await tippe(/^Film\b/); await tippe(/^(Abspielen|Ansehen|Starten|Fortsetzen)/); await warte(4000); bild("player");
  const vorher = await bis(async () => { const s = await stand("movie", 1); return s.position > 8 && s.position; }, "der Film läuft und meldet seinen Stand"); ok(`Film läuft (${vorher.toFixed(0)} s)`);
  sh("input keyevent 3"); await warte(2500); const beimVerlassen = (await stand("movie", 1)).position; await warte(6000);
  assert.ok((await stand("movie", 1)).position - beimVerlassen < 2, "Nach dem Verlassen der App lief der Film weiter"); ok("Beim Verlassen der App hält der Film an");
  await oeffne(); await sieht(/^Qualität/, 20000); bild("angehalten");
  await tippe(/^Qualität/); await sieht("Automatisch"); bild("qualitaet"); await tippe("360p");
  await bis(() => { try { return /scale=[^ ]*640/.test(execFileSync("pgrep", ["-af", "ffmpeg"]).toString()); } catch { return false; } }, "der Server rechnet auf 360p um"); ok("Qualität 360p kommt vom Server");
  if (suche("Abspielen")) await tippe("Abspielen");
  await bis(async () => (await stand("movie", 1)).position > beimVerlassen + 8, "läuft in 360p weiter"); const danach = (await stand("movie", 1)).position; assert.ok(danach < beimVerlassen + 40, `Sprung von ${beimVerlassen} auf ${danach}`); bild("360p"); ok("… und läuft an derselben Stelle weiter");
  await zurueck(); await sieht(/Angesehen bis/); bild("detail");

  console.log("\n── Untertitel: Schriften des Geräts, Farbwähler ──");
  await zurueck(); await tippe("Mehr"); const s = await rolleZu("Schrift von diesem Gerät wählen"); sh(`input tap ${s.x} ${s.y}`); await warte(2500);
  const schriften = knoten().map((k) => k.name).filter((n) => /^Schrift (?!suchen|von)/.test(n)); bild("schriften"); assert.ok(schriften.length >= 3, `Nur ${schriften.length} Schriften gefunden`); ok(`Geräteschriften gelesen, z. B. ${schriften.slice(0, 5).map((n) => n.slice(8)).join(", ")}`);
  const farbe = await rolleZu(/^Schriftfarbe: /, true); sh(`input tap ${farbe.x} ${farbe.y}`); await sieht("Schriftfarbe: Sättigung und Helligkeit"); bild("farbwaehler"); ok("Farbwähler öffnet sich");

  console.log("\n── Angemeldet bleiben ──");
  sh(`am force-stop ${PAKET}`); await oeffne(); await sieht("Weiterschauen", 40000); assert.ok(!suche("Dein Account")); bild("neustart"); ok("Nach dem Beenden weiter angemeldet");
  adb("install", "-r", APK); await oeffne(); await sieht("Weiterschauen", 40000); ok("Nach einem Update weiter angemeldet");
  server.kill("SIGKILL"); await warte(500); sh(`am force-stop ${PAKET}`); await oeffne(); await sieht("Dein Server antwortet gerade nicht", 40000); bild("server-weg");
  await starteServer(); await sieht("Weiterschauen", 60000); ok("Server kurz weg: Die App wartet und meldet nicht ab");

  console.log("\n── Ganze Folgen, richtige Staffel ──");
  await tippe("Serien"); await tippe(/^Testserie/); await sieht(/^Starten mit S01E01/); await tippe(/^Staffel 1/); await tippe(/^Staffel 3/); const folge = await rolleZu(/Folge 1 der Staffel 3/); sh(`input tap ${folge.x} ${folge.y}`);
  await bis(async () => (await stand("episode", 5)).watched, "S03E01 läuft zu Ende", 60000); assert.ok((await stand("episode", 5)).position > 19, "Die Folge wurde vor dem Ende beendet");
  await bis(async () => (await stand("episode", 6)).position > 3, "S03E02 startet von selbst", 40000); bild("naechste-folge"); ok("Folge läuft ganz zu Ende, danach startet die nächste");
  sh("input keyevent 3"); await warte(1000); await oeffne(); await zurueck(); await sieht(/Staffel 3/); bild("staffel"); sh(`am force-stop ${PAKET}`); await oeffne(); await sieht("Weiterschauen", 40000);
  await tippe("Serien"); await tippe(/^Testserie/); await sieht(/Staffel 3 · 2 Folgen/); ok("Die Serie öffnet bei Staffel 3, auch nach einem Neustart");

  const absturz = adb("logcat", "-d", "-b", "crash").toString(); assert.ok(!absturz.includes(PAKET), absturz.slice(-3000)); ok("Kein Absturz im Protokoll");
  console.log("\nAlles bestanden.");
} catch (e) {
  console.log("\n✗", e.message); try { bild("fehler"); console.log(adb("logcat", "-d", "-t", "400", "*:W").toString().split("\n").filter((z) => /ReactNative|AndroidRuntime|ghgflix|Exo|expo/i.test(z)).slice(-60).join("\n")); } catch { /* Emulator antwortet nicht mehr */ }
  process.exitCode = 1;
} finally { server?.kill("SIGKILL"); await warte(300); rmSync(daten, { recursive: true, force: true }); }
