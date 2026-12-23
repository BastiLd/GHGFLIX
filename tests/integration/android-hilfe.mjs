/** Gemeinsame Helfer für android-app.mjs (Handy) und android-tv.mjs (Fernseher).
 *
 *  Braucht genau EINEN laufenden Emulator (adb), ffmpeg und `npm ci --prefix server`.
 *  Die Bedienung läuft über die Bedienungshilfen von Android, also so, wie auch ein
 *  Vorleseprogramm die App sieht. Bilder landen in test-results/android/. */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const AUS = "test-results/android"; mkdirSync(AUS, { recursive: true });
export const KONTO = { email: "test@example.test", password: "ein-passwort" };
export const warte = (ms) => new Promise((r) => setTimeout(r, ms));
export const adb = (...a) => execFileSync("adb", a, { maxBuffer: 1 << 26, timeout: 90000, stdio: ["ignore", "pipe", "pipe"] });
export const sh = (befehl) => adb("shell", befehl).toString();
export function nurEmulator() {
  const geraete = adb("devices").toString().split("\n").slice(1).filter((z) => /\tdevice/.test(z));
  assert.ok(geraete.length === 1 && geraete[0].startsWith("emulator-"), "Es muss genau ein Emulator laufen — echte Geräte fasst dieses Skript nicht an");
}

/* ── Oberfläche lesen und bedienen ── */
const klartext = (s) => s.replace(/&#10;/g, " ").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&apos;/g, "'").replace(/&amp;/g, "&");
export function knoten() {
  for (let i = 0; i < 5; i++) {
    let roh = "";
    // Erst löschen: Solange sich etwas bewegt, scheitert das Auslesen, und es bliebe die alte Datei.
    try { roh = sh("rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml > /dev/null 2>&1; cat /sdcard/ui.xml 2> /dev/null || true"); } catch { /* noch einmal */ }
    const a = roh.indexOf("<hierarchy"), b = roh.lastIndexOf("</hierarchy>");
    if (a < 0 || b < 0) continue;
    return [...roh.slice(a, b).matchAll(/<node ([^>]*?)\/?>/g)].map(([, z]) => {
      const w = (n) => klartext(new RegExp(`(?:^| )${n}="([^"]*)"`).exec(z)?.[1] ?? ""), [x1, y1, x2, y2] = w("bounds").match(/\d+/g).map(Number);
      return { text: w("text"), name: w("content-desc"), art: w("class"), paket: w("package"), druck: w("clickable") === "true", x: (x1 + x2) >> 1, y: (y1 + y2) >> 1, kennung: w("resource-id"), fokus: w("focused") === "true", unten: y2, sichtbar: x2 > x1 && y2 > y1 };
    }).filter((k) => k.sichtbar);
  }
  return [];
}
const passt = (muster, wert) => !!wert && (typeof muster === "string" ? wert === muster : muster.test(wert));
export const suche = (muster, liste = knoten()) => liste.filter((k) => passt(muster, k.text) || passt(muster, k.name)).sort((a, b) => b.druck - a.druck)[0] ?? null;
export async function sieht(muster, ms = 20000) {
  for (const ende = Date.now() + ms; ;) {
    const liste = knoten(), k = suche(muster, liste), haengt = liste.find((x) => x.paket === "android" && x.text === "Wait");
    if (k) return k;
    if (haengt) sh(`input tap ${haengt.x} ${haengt.y}`); // „… isn't responding" des langsamen Emulators
    if (Date.now() > ende) throw new Error(`Nicht zu sehen: ${muster}. Sichtbar: ${[...new Set(liste.map((x) => x.name || x.text).filter(Boolean))].join(" | ").slice(0, 900)}`);
    await warte(400);
  }
}
export const zurueck = async () => { sh("input keyevent 4"); await warte(700); };
/** Oberkante der Bildschirmtastatur, null = zu. */
export const tastatur = () => (/mInputShown=true/.test(sh("dumpsys input_method")) ? Number(/InputMethod'.*?touchableRegion=\[\d+,(\d+)\]/.exec(sh("dumpsys input"))?.[1] ?? 0) || null : null);
export async function tastaturZu() { if (tastatur()) { sh("input keyevent 4"); await bis(() => !tastatur(), "die Tastatur geht zu", 8000); await warte(500); } }
let bildNr = 0;
const BREITE = process.argv[1].endsWith("android-tv.mjs") ? 640 : 300;
/** @param {string} [filter] Ausschnitt/Größe nur für die Kopie im Protokoll */
export function bild(name, filter = `scale=${BREITE}:-1`) {
  const datei = join(AUS, `${String(++bildNr).padStart(2, "0")}-${name}.png`);
  writeFileSync(datei, adb("exec-out", "screencap -p"));
  if (process.env.BILDER_INS_PROTOKOLL) {
    const jpg = execFileSync("ffmpeg", ["-loglevel", "error", "-i", datei, "-vf", filter, "-q:v", "7", "-f", "mjpeg", "-"]).toString("base64");
    for (let i = 0; i < jpg.length; i += 4000) console.log(`BILD ${bildNr}-${name} ${jpg.slice(i, i + 4000)}`);
  }
}

/** Stehen oben Uhr und Symbole von Android? Im Player gehört der ganze Schirm dem Film. */
export function uhrZuSehen() {
  const grau = execFileSync("ffmpeg", ["-loglevel", "error", "-i", "-", "-vf", "crop=170:70:30:30,format=gray", "-f", "rawvideo", "-"], { input: adb("exec-out", "screencap -p"), maxBuffer: 1 << 26 });
  return grau.some((h) => h > 180);
}

/* ── Ton ── */
/** Der stärkste Ton der nächsten `ms` in Hertz. Der Emulator schreibt seinen Ton dafür in eine
 *  Datei (`-audio wav`, EMULATOR_TON): 16 bit, stereo, 44,1 kHz. null = nichts aufgenommen. */
export let letzteMessung = "";
export async function tonhoehe(ms = 2500) {
  const groesse = () => { try { return 44 + Math.floor((statSync(process.env.EMULATOR_TON).size - 44) / 4) * 4; } catch { return 44; } };
  const von = groesse(); await warte(ms); const neu = groesse() - von, lang = Math.min(neu, 44100 * 4); letzteMessung = `${neu} Byte in ${ms} ms`; if (lang < 60000) return null;
  const roh = Buffer.alloc(lang), datei = openSync(process.env.EMULATOR_TON, "r"); readSync(datei, roh, 0, lang, von); closeSync(datei);
  // Kurze Fenster (93 ms), Leistung gemittelt: Beim Strecken verschiebt sich der Ton um ein, zwei Hertz
  const F = 4096, n = Math.floor(lang / 4 / F), links = Float64Array.from({ length: n * F }, (_, i) => roh.readInt16LE(i * 4)); let best = 0, hertz = null;
  for (let f = 200; f <= 2000; f += 5) {
    const w = 2 * Math.PI * f / 44100; let summe = 0;
    for (let a = 0; a < n; a++) { let re = 0, im = 0; for (let i = 0; i < F; i++) { const v = links[a * F + i]; re += v * Math.cos(w * i); im += v * Math.sin(w * i); } summe += re * re + im * im; }
    if (summe > best) { best = summe; hertz = f; }
  }
  const laut = 2 * Math.sqrt(best / n) / F; letzteMessung += `, ${hertz} Hz mit Ausschlag ${laut.toFixed(1)} von 32768`;
  return laut > 8 ? hertz : null;   // Stille ist kein Ton
}

/* ── Server ── */
const daten = mkdtempSync(join(tmpdir(), "ghgflix-android-"));
let server, token = "", basis = "", port = 0;
export async function starteServer(aufPort = port) {
  port = aufPort; basis = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["tests/integration/film-server.mjs"], { env: { ...process.env, DATA_DIR: daten, PORT: String(port) }, stdio: "ignore" });
  for (let i = 0; i < 400; i++) { if (await fetch(`${basis}/api/ping`).then((r) => r.ok, () => false)) return; await warte(200); }
  throw new Error("Testserver startet nicht");
}
export const stoppeServer = async () => { const weg = new Promise((r) => server.once("exit", r)); server.kill("SIGKILL"); await weg; };
export async function raeumeAuf() { if (server?.exitCode === null && server.signalCode === null) await stoppeServer(); rmSync(daten, { recursive: true, force: true }); }
/** Besitzer-Account anlegen und dieses Skript selbst anmelden, um den Stand abzufragen. */
export async function richteKontoEin() {
  token = (await frage("/api/login", { password: "test" })).token;
  token = (await frage("/api/accounts/setup", { ...KONTO, setupKey: readFileSync(join(daten, "account-setup-key"), "utf8") })).token;
  await frage("/api/accounts/select-profile", { id: 1 });
}
export const frage = async (pfad, body) => { const r = await fetch(`${basis}${pfad}${pfad.includes("?") ? "&" : "?"}profile=1&token=${token}`, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); const d = await r.json(); assert.ok(r.ok, `${pfad}: ${JSON.stringify(d)}`); return d; };
export const stand = async (typ, id) => (await frage("/api/progress")).find((p) => p.mediaType === typ && p.refId === id) ?? { position: 0, watched: false };
export async function bis(was, text, ms = 40000) { for (const ende = Date.now() + ms; ;) { const w = await was(); if (w) return w; if (Date.now() > ende) throw new Error(`Nicht eingetreten: ${text}`); await warte(500); } }
export const ok = (text) => console.log(`  ✓ ${text}`);
/** Welche Ansicht hält den Android-Fokus? Tasten erreichen React Native nur, wenn sie in dessen Baum liegt. */
export function fokusAnsicht() {
  const alles = sh("dumpsys activity top"), zeilen = alles.slice(alles.lastIndexOf("ACTIVITY com.bastild")).split("\n"), i = zeilen.findIndex((z) => /\{[0-9a-f]+ [VIG][F.]\S* \.F/.test(z));
  if (i < 0) return "keine";
  const tiefe = (z) => z.search(/\S/), kurz = (z) => z.trim().replace(/^.*?([A-Za-z0-9_$]+)\{(\S+) (\S+) (\S+) (\S+).*$/, "$1 $5");
  const pfad = [kurz(zeilen[i])]; let t = tiefe(zeilen[i]);
  for (let k = i - 1; k >= 0 && pfad.length < 5; k--) if (/\{[0-9a-f]+ /.test(zeilen[k]) && tiefe(zeilen[k]) < t) { t = tiefe(zeilen[k]); pfad.push(kurz(zeilen[k])); }
  return pfad.join(" < ");
}
/** Gerät neu starten und warten, bis der Startbildschirm da ist. */
export async function geraetNeuStarten() {
  adb("reboot"); await warte(8000);
  await bis(() => { try { return adb("shell", "getprop sys.boot_completed").toString().trim() === "1"; } catch { return false; } }, "das Gerät startet neu", 240000);
  await warte(6000); sh("input keyevent 82"); sh("wm dismiss-keyguard"); await warte(1500);
}
/** Abstürze (auch fremder Programme, etwa der Tastatur) und die letzten Meldungen der App. */
export const protokoll = (zeilen = 12) => [...adb("logcat", "-d", "-b", "crash").toString().split("\n").filter((z) => /FATAL|Process:|Exception|Error|Caused by/.test(z)).slice(-12),
  ...adb("logcat", "-d", "-t", "600", "*:W").toString().split("\n").filter((z) => /ReactNative|ghgflix|Exo|expo/i.test(z) && !/unknown tag: -1/.test(z)).slice(-zeilen)].map((z) => z.slice(0, 400)).join("\n");
export function keinAbsturz(paket) { const text = adb("logcat", "-d", "-b", "crash").toString(); assert.ok(!text.includes(paket), text.slice(-3000)); ok("Kein Absturz im Protokoll"); }
