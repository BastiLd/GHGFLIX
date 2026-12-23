/** Bedient die gebaute Handy-APK in einem Android-Emulator, gegen einen echten Server.
 *
 *    node tests/integration/android-app.mjs pfad/zur.apk */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { KONTO, adb, bild, bis, frage, geraetNeuStarten, keinAbsturz, knoten, letzteMessung, nurEmulator, ok, protokoll, raeumeAuf, richteKontoEin, sh, sieht, stand, starteServer, stoppeServer, suche, tastatur, tastaturZu, tonhoehe, uhrZuSehen, warte, zurueck } from "./android-hilfe.mjs";

const APK = process.argv[2], PAKET = "com.bastild.ghgflix", PORT = 8484;   // 8484: Nur dort sucht die App von selbst
const BILD_UND_TEXT = "crop=1080:1330:0:880,scale=600:-1";   // hochkant stehen Untertitel unter dem Bild
nurEmulator();

async function tippe(muster, ms) { const k = await sieht(muster, ms); sh(`input tap ${k.x} ${k.y}`); await warte(500); return k; }
async function schreibe(nr, text) { const feld = knoten().filter((k) => /EditText/.test(k.art))[nr]; assert.ok(feld, `Eingabefeld ${nr + 1} fehlt`); sh(`input tap ${feld.x} ${feld.y}`); await warte(400); sh(`input text '${text}'`); await warte(300); }
/** So weit rollen, bis das Gesuchte frei liegt, nicht halb unter Kopf- oder Fußzeile. */
async function rolleZu(muster, hoch = false) {
  for (let i = 0; i < 18; i++) { const k = suche(muster); if (k && k.y > 300 && k.y < 1950) return k; sh(hoch ? "input swipe 540 900 540 1500 300" : "input swipe 540 1500 540 900 300"); await warte(600); }
  return sieht(muster, 1000);
}
async function leere(nr) { const f = knoten().filter((k) => /EditText/.test(k.art))[nr]; sh(`input tap ${f.x} ${f.y}`); await warte(400); sh(`input keyevent 123${" 67".repeat(f.text.length)}`); await warte(300); }
/** Wo sitzt die Unterleiste? Blieb nach dem Schließen der Tastatur ein Streifen frei, saß sie zu hoch. */
let leiste = 0;
const leistenLage = async () => { await sieht("Mehr"); return Math.max(...knoten().filter((k) => k.text === "Mehr").map((k) => k.y)); };
/** Unten in der Navigation: Überschriften auf der Seite heißen oft genauso. */
async function reiter(name) { await sieht(name); const k = knoten().filter((x) => x.text === name || x.name.startsWith(name)).sort((a, b) => b.y - a.y)[0]; sh(`input tap ${k.x} ${k.y}`); await warte(700); }
const oeffne = async () => { sh(`am start -n ${PAKET}/.MainActivity`); await warte(1500); };

const stelle = async () => (await stand("movie", 1)).position;
async function spieleFilm() { await tippe(/^Film\b/); await tippe(/^(Abspielen|Fortsetzen)/); const vor = await stelle(); await bis(async () => (await stelle()) > vor + 5, "der Film läuft"); }
/** @returns {Promise<number>} letzter Stand, den der Server vor dem Ausfall kennt */
async function netzAus() { sh("svc wifi disable; svc data disable"); await warte(1500); return stelle(); }
const netzAn = () => sh("svc wifi enable; svc data enable");
/** Läuft der Film nach dem Ausfall wirklich weiter? Die erste neue Meldung ist nur die Stelle, an
 *  der der Vorrat aufgebraucht war. Erst was DANACH dazukommt, ist neu Geladenes. */
async function laeuftWieder(davor) {
  const steht = await bis(async () => { const p = await stelle(); return p > davor && p; }, "die App meldet sich wieder", 60000), ab = Date.now();
  await bis(async () => (await stelle()) > steht + 12, `der Film läuft weiter (steht bei ${steht} s)`, 90000);
  return `stand bei ${steht.toFixed(0)} s und lief von selbst weiter (12 s Film nach ${Math.round((Date.now() - ab) / 1000)} s)`;
}

/** Ein Abschnitt, immer ab der Startseite; scheitert er, geht es mit dem nächsten weiter. */
let fehler = 0;
async function abschnitt(name, fn, pflicht = false) {
  console.log(`\n── ${name} ──`);
  try {
    // Läuft noch ein Film, lässt sich die Oberfläche nicht auslesen: dann erst neu starten
    if (!pflicht) { if (!suche("Mehr")) { sh(`am force-stop ${PAKET}`); await oeffne(); } await reiter("Start"); await sieht("Neu hinzugefügt"); }
    await fn();
  } catch (e) {
    fehler++; process.exitCode = 1; console.log("  ✗", e.message);
    try { bild("fehler"); console.log(protokoll()); } catch { /* Emulator antwortet nicht mehr */ }
    if (pflicht) throw e;
    sh(`am force-stop ${PAKET}`); await oeffne(); await sieht("Neu hinzugefügt", 40000);
  }
}

try {
  await starteServer(PORT); await richteKontoEin();
  sh("settings put secure show_ime_with_hard_keyboard 1");   // echte Bildschirmtastatur
  sh("settings put secure immersive_mode_confirmations confirmed"); // Androids einmaliger Hinweis „Viewing full screen"
  adb("logcat", "-c");
  adb("install", "-r", APK);

  await abschnitt("Start und Anmeldung", async () => {
    await oeffne(); await sieht("Adresse eingeben", 60000); bild("verbinden");
    await tippe("Automatisch suchen"); await sieht("Server gefunden", 30000); bild("gefunden"); ok("Automatische Suche findet den Server im WLAN");
    await tippe("Andere Adresse"); await sieht("Adresse eingeben"); await leere(0); await schreibe(0, "10.0.2.2"); await schreibe(1, "test"); bild("adresse"); await tastaturZu(); await tippe("Verbinden");
    await sieht("Dein Account", 30000); await schreibe(0, KONTO.email); await schreibe(1, KONTO.password); bild("anmelden"); await tippe("Anmelden");
    await sieht(/^(Deine Profile|Neu hinzugefügt)$/, 30000);
    if (suche("Deine Profile")) { const p = (await frage("/api/profiles"))[0].name; await tippe(new RegExp(`^(. )?${p}$`)); }
    await sieht("Neu hinzugefügt", 30000); await tastaturZu(); bild("start"); ok("App startet, verbindet sich (Adresse ohne Port) und meldet an");
    await reiter("Suche"); await schreibe(0, "test"); await sieht(/^Testserie/); bild("suche"); await tastaturZu(); leiste = await leistenLage(); bild("suche-ohne-tastatur"); ok("Suche mit offener Tastatur");
  }, true);

  await abschnitt("Ton: Halten für doppelte Geschwindigkeit", async () => {
    sh("cmd media_session volume --stream 3 --set 15"); await spieleFilm(); const normal = await tonhoehe();
    if (normal === null) { console.log(`  – Ton nicht aufgenommen, nicht geprüft (${letzteMessung})`); return; }
    assert.ok(Math.abs(normal - 440) <= 15, `Der Testton liegt bei 1× auf ${normal} statt 440 Hz`);
    // Mit der Originaldatei: Umwandeln in doppelter Geschwindigkeit schafft der geteilte Rechner nicht
    const halten = async (name) => { const finger = spawn("adb", ["shell", "input swipe 800 620 800 620 6500"]); await warte(2200); bild(name); const hz = await tonhoehe(2500); console.log(`    ${name}: ${letzteMessung}`); await new Promise((r) => finger.once("exit", r)); await warte(500); return hz; };
    const schalten = async () => { sh("input keyevent 3"); await warte(1500); await oeffne(); await tippe("Optionen"); await tippe(/^Geschwindigkeit/); await tippe("Tonhöhe beibehalten"); await zurueck(); await zurueck(); await tippe("Abspielen"); await warte(2500); };
    const mit = await halten("halten"); await schalten(); const ohne = await halten("halten-ohne-ausgleich"); await schalten();   // Gegenprobe: ohne Ausgleich muss er doppelt so hoch sein
    assert.ok(mit !== null && Math.abs(mit - 440) <= 25, `Beim Halten klingt der 440-Hz-Ton mit ${mit} Hz`); assert.ok(ohne > 800, `Gegenprobe ohne Ausgleich: ${ohne} Hz`);
    ok(`Halten für 2×: Der 440-Hz-Ton bleibt bei ${mit} Hz. Mit ausgeschaltetem Schalter, also wie früher: ${ohne} Hz`);
  });

  await abschnitt("Wiedergabe und Qualität", async () => {
    const start = await stelle(); await tippe(/^Film\b/); await tippe(/^(Abspielen|Ansehen|Starten|Fortsetzen)/); await warte(4000); bild("player");
    const vorher = await bis(async () => { const p = await stelle(); return p > start + 8 && p; }, "der Film läuft und meldet seinen Stand"); ok(`Film läuft (${vorher.toFixed(0)} s)`);
    sh("input keyevent 3"); await warte(2500); const beimVerlassen = (await stand("movie", 1)).position; await warte(6000);
    assert.ok((await stand("movie", 1)).position - beimVerlassen < 2, "Nach dem Verlassen der App lief der Film weiter"); ok("Beim Verlassen der App hält der Film an");
    await oeffne(); await sieht(/^Qualität/, 20000); bild("angehalten");
    // „Stelle 23" muss zu der Zeit stehen, die oben links ins Testbild eingebrannt ist
    await tippe(/^Sprache & Untertitel/); await tippe("Untertitel"); bild("spuren"); await tippe(/^Untertitel: (?!Aus)/); await zurueck(); await tippe("Abspielen"); await warte(6000); bild("untertitel", BILD_UND_TEXT); sh("input keyevent 3"); await warte(1500); await oeffne();
    await tippe(/^Qualität/); await sieht("Automatisch"); bild("qualitaet"); await tippe("360p");
    await bis(() => { try { return /scale=[^ ]*640/.test(execFileSync("pgrep", ["-af", "ffmpeg"]).toString()); } catch { return false; } }, "der Server rechnet auf 360p um"); ok("Qualität 360p kommt vom Server");
    if (suche("Abspielen")) await tippe("Abspielen");
    // Über 30 Sekunden: Erst dann erscheint der Film unter „Weiterschauen"
    await bis(async () => (await stand("movie", 1)).position > Math.max(35, beimVerlassen + 8), "läuft in 360p weiter"); const danach = (await stand("movie", 1)).position; assert.ok(danach < beimVerlassen + 60, `Sprung von ${beimVerlassen} auf ${danach}`); bild("360p"); bild("360p-untertitel", BILD_UND_TEXT); ok("… und läuft an derselben Stelle weiter");
    await zurueck(); await sieht(/Angesehen bis/); bild("detail"); await zurueck(); await sieht("Neu hinzugefügt");
  });

  await abschnitt("Untertitel: Schriften des Geräts, Farbwähler", async () => {
    await reiter("Mehr"); const s = await rolleZu("Schrift von diesem Gerät wählen"); sh(`input tap ${s.x} ${s.y}`); await warte(2500);
    const schriften = knoten().map((k) => k.name).filter((n) => /^Schrift (?!suchen|von)/.test(n)); bild("schriften"); assert.ok(schriften.length >= 3, `Nur ${schriften.length} Schriften gefunden`); ok(`Geräteschriften gelesen, z. B. ${schriften.slice(0, 5).map((n) => n.slice(8)).join(", ")}`);
    const eine = "Dancing Script", such = await rolleZu("Schrift suchen"); sh(`input tap ${such.x} ${such.y}`); await warte(600); sh("input text 'dancing'"); await warte(800); await tastaturZu();
    const wahl = await rolleZu(`Schrift ${eine}`); sh(`input tap ${wahl.x} ${wahl.y}`); await warte(1200);
    await rolleZu("So sehen deine Untertitel aus. Auch über zwei Zeilen.", true); bild("schrift-vorschau"); ok(`Schrift ${eine} gewählt`);
    const farbe = await rolleZu(/^Schriftfarbe: /, true); sh(`input tap ${farbe.x} ${farbe.y}`); await sieht(/^Schriftfarbe: Sättigung/); bild("farbwaehler"); ok("Farbwähler öffnet sich");
    // Ein Eingabefeld weit unten muss über der Tastatur bleiben
    const code = await rolleZu("Farbcode"); sh(`input tap 850 ${code.y}`); await bis(tastatur, "die Tastatur geht auf", 8000); await warte(1200); bild("tastatur");
    const feld = knoten().find((k) => k.fokus && /EditText/.test(k.art)), kante = tastatur(); assert.ok(feld && feld.unten <= kante, `Feld endet bei ${feld?.unten}, die Tastatur beginnt bei ${kante}`); ok("Eingabefeld bleibt über der Tastatur"); await tastaturZu();
  });

  await abschnitt("Angemeldet bleiben", async () => {
    sh(`am force-stop ${PAKET}`); await oeffne(); await sieht("Weiterschauen", 40000); assert.ok(!suche("Dein Account")); bild("neustart"); ok("Nach dem Beenden weiter angemeldet");
    const neu = await leistenLage(); assert.ok(Math.abs(neu - leiste) <= 3, `Nach dem Tippen saß die Leiste bei ${leiste}, richtig ist ${neu}`); ok("Unterleiste sitzt auch nach dem Tippen richtig");
    await geraetNeuStarten(); await oeffne(); await sieht("Weiterschauen", 60000); assert.ok(!suche("Dein Account")); bild("nach-geraetestart"); ok("Nach einem Neustart des Handys weiter angemeldet");
    adb("install", "-r", APK); await oeffne(); await sieht("Weiterschauen", 40000); ok("Nach einem Update weiter angemeldet");
    await stoppeServer(); sh(`am force-stop ${PAKET}`); await oeffne(); await sieht("Dein Server antwortet gerade nicht", 40000); bild("server-weg");
    await starteServer(); await sieht("Weiterschauen", 60000); ok("Server kurz weg: Die App wartet und meldet nicht ab");
  });

  await abschnitt("Ganze Folgen, richtige Staffel", async () => {
    await reiter("Serien"); await tippe(/^Testserie/); await sieht(/^Starten mit S01E01/); await tippe(/^Staffel 1/); await tippe(/^Staffel 3/); const folge = await rolleZu(/Folge 1 der Staffel 3/); sh(`input tap ${folge.x} ${folge.y}`);
    await bis(async () => (await stand("episode", 5)).watched, "S03E01 läuft zu Ende", 60000); assert.ok((await stand("episode", 5)).position > 19, "Die Folge wurde vor dem Ende beendet");
    await bis(async () => (await stand("episode", 6)).position > 3, "S03E02 startet von selbst", 40000); bild("naechste-folge"); ok("Folge läuft ganz zu Ende, danach startet die nächste");
    sh("input keyevent 3"); await warte(1000); await oeffne(); await zurueck(); await sieht(/Staffel 3/); bild("staffel"); sh(`am force-stop ${PAKET}`); await oeffne(); await sieht("Weiterschauen", 40000);
    await reiter("Serien"); await tippe(/^Testserie/); await sieht(/Staffel 3 · 2 Folgen/); ok("Die Serie öffnet bei Staffel 3, auch nach einem Neustart");
  });

  await abschnitt("Querformat mit Kamera-Aussparung, große Schrift", async () => {
    const LOCH = "com.android.internal.display.cutout.emulation.tall";
    try {
      sh(`cmd overlay enable --user 0 ${LOCH}`); sh("settings put system font_scale 1.3"); await warte(4000); await oeffne(); await sieht("Neu hinzugefügt"); bild("grosse-schrift");
      await tippe(/^Film\b/); await warte(800); bild("grosse-schrift-film"); await tippe(/^(Abspielen|Fortsetzen)/); await warte(4000); sh("input keyevent 3"); await warte(1500); await oeffne(); await sieht("Im Querformat ansehen"); bild("grosse-schrift-player");
      const ab = Date.now(); await bis(() => !uhrZuSehen(), "Androids Leisten verschwinden nach der Rückkehr in den Player", 25000); console.log(`    Systemleisten weg nach ${Math.round((Date.now() - ab) / 1000)} s`);
      await tippe("Im Querformat ansehen"); await warte(2500); bild("quer", "scale=900:-1"); const quer = knoten(); assert.ok(Math.max(...quer.map((k) => k.x)) > 1100, "Das Bild dreht sich nicht ins Querformat");
      for (const name of ["Wiedergabe verlassen", "Optionen"]) assert.ok(suche(name, quer), `Im Querformat fehlt „${name}"`);
      await zurueck(); await sieht(/^(Abspielen|Fortsetzen)/); await warte(1500); bild("wieder-hoch"); assert.ok(Math.max(...knoten().map((k) => k.x)) < 1080, "Nach dem Player bleibt das Handy im Querformat"); ok("Querformat und zurück, auch mit Aussparung und großer Schrift");
    } finally { sh(`cmd overlay disable --user 0 ${LOCH}`); sh("settings put system font_scale 1.0"); await warte(3000); }
  });

  await abschnitt("Netz über eine Minute weg", async () => {
    await spieleFilm(); const davor = await netzAus(); await warte(75000); bild("ohne-netz"); netzAn();
    ok(`Über eine Minute ohne Netz: Der Film ${await laeuftWieder(davor)}`); bild("wieder-da");
  });

  await abschnitt("Netz so lange weg, dass der Player aufgibt", async () => {
    await spieleFilm(); const davor = await netzAus(); await sieht(/Sobald er wieder antwortet/, 240000); bild("aufgegeben"); netzAn();
    ok(`Player hatte aufgegeben: Der Film ${await laeuftWieder(davor)}`); bild("von-selbst-weiter");
  });

  console.log("  Decoder:", [...new Set(adb("logcat", "-d").toString().match(/(?:c2|OMX)\.[\w.]*(?:avc|h264)[\w.]*decoder/g) ?? ["?"])].join(", "));
  keinAbsturz(PAKET);
  console.log(fehler ? `\n${fehler} Abschnitt(e) fehlgeschlagen.` : "\nAlles bestanden.");
} catch (e) { console.log("\n✗", e.message); process.exitCode = 1; } finally { await raeumeAuf(); }
