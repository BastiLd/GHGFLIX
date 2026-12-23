/** Bedient die gebaute TV-APK in einem Android-TV-Emulator — nur mit der Fernbedienung.
 *
 *    node tests/integration/android-tv.mjs pfad/zur.apk */
import assert from "node:assert/strict";
import { KONTO, adb, bild, bis, fokusAnsicht, keinAbsturz, knoten, nurEmulator, ok, protokoll, raeumeAuf, richteKontoEin, sh, sieht, stand, starteServer, suche, tastatur, warte } from "./android-hilfe.mjs";

const APK = process.argv[2], PAKET = "com.bastild.ghgflix.tv";
nurEmulator();
const TASTE = { hoch: 19, runter: 20, links: 21, rechts: 22, ok: 23, zurueck: 4, fertig: 66 };
const druecke = async (...tasten) => { for (const t of tasten) { sh(`input keyevent ${TASTE[t]}`); await warte(450); await melde(t); } };
/** DIAGNOSE=1: nach jeder Taste Auswahl, Android-Fokus und Tastatur ins Protokoll. */
async function melde(taste) {
  if (!process.env.DIAGNOSE) return;
  console.log(`    [${taste}] Auswahl „${auswahl()}" · Tastatur ${tastatur() ? "offen" : "zu"} · Fokus ${fokusAnsicht()}`);
}
const tippe = async (text) => { await druecke("ok"); sh(`input text '${text}'`); await druecke("fertig"); };
/** Was hat gerade die Markierung? Die App kennzeichnet es selbst (testID "tv-focus"). */
const auswahl = (l = knoten()) => { const k = l.find((x) => x.kennung.endsWith("tv-focus")); if (!k) return ""; return k.name || l.filter((x) => x.text && Math.abs(x.y - k.y) < 60 && Math.abs(x.x - k.x) < 200).map((x) => x.text).join(" "); };
const markiert = (muster, text) => bis(() => muster.test(auswahl()), `Auswahl auf ${text}, liegt auf „${auswahl()}“`, 20000);

try {
  await starteServer(8484); await richteKontoEin();   // 8484: Nur dort sucht die App von selbst
  sh("settings put secure show_ime_with_hard_keyboard 0"); sh("settings put secure immersive_mode_confirmations confirmed");
  adb("logcat", "-c"); adb("install", "-r", APK);
  sh(`am start -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -n ${PAKET}/.MainActivity`);
  await sieht("Server gefunden", 60000); bild("tv-gefunden"); ok("Die App findet den Server im Netz von selbst");
  if (process.env.DIAGNOSE) {
    // Drei Wege aus einem Textfeld: Tastatur mit „Zurück" schließen, ihre Fertig-Taste, Enter einer echten Tastatur
    const gross = "scale=640:-1";
    for (const [name, ime, weg] of [["zurueck", 1, async () => druecke("zurueck")], ["fertigtaste", 1, async () => { sh("input tap 1850 1010"); await warte(900); await melde("Tipp unten rechts"); }], ["enter", 0, async () => druecke("fertig")]]) {
      console.log(`  -- ${name}`); sh(`settings put secure show_ime_with_hard_keyboard ${ime}`); await warte(500);
      await melde("Beginn"); await druecke("hoch"); await druecke("ok"); await warte(1500); bild(`tv-${name}-1`, gross); sh("input text 'x'"); await warte(500); await melde("Text"); await weg(); await warte(800); bild(`tv-${name}-2`, gross);
      await druecke("runter"); await druecke("rechts"); await druecke("rechts"); await druecke("links"); await druecke("links"); bild(`tv-${name}-3`, gross);
    }
    console.log(sh("dumpsys activity top").split("\n").filter((z) => /\{[0-9a-f]+ [VIG]F/.test(z)).map((z) => z.replace(/\s+$/, "").slice(0, 170)).slice(0, 40).join("\n"));
    throw new Error("Ende der Diagnose");
  }
  await druecke("hoch"); await tippe("test"); await druecke("runter"); await markiert(/Verbinden/, "Verbinden"); await druecke("ok");
  await sieht("Dein Account", 40000); await warte(1000); await tippe(KONTO.email); await druecke("runter"); await tippe(KONTO.password); await druecke("runter"); await markiert(/Anmelden/, "Anmelden"); bild("tv-anmelden"); await druecke("ok");
  await sieht(/^(Deine Profile|Neu hinzugefügt)$/, 40000); if (suche("Deine Profile")) { await warte(800); await druecke("ok"); }
  await sieht("Neu hinzugefügt", 40000); bild("tv-start"); ok("Anmeldung nur mit der Fernbedienung");

  await markiert(/Testserie|Start/, "die erste Kachel"); if (/^Start/.test(auswahl())) await druecke("rechts"); await druecke("rechts"); await markiert(/Film/, "Film"); await druecke("ok");
  await markiert(/Abspielen/, "Abspielen"); bild("tv-detail"); await druecke("ok");
  await bis(async () => (await stand("movie", 1)).position > 8, "der Film läuft"); bild("tv-player"); ok("Film läuft");
  await druecke("ok"); await warte(3000); const pause = (await stand("movie", 1)).position; await warte(12000); assert.ok((await stand("movie", 1)).position - pause < 2, "OK hält den Film nicht an"); bild("tv-pause"); ok("OK hält an");
  await druecke("ok"); await warte(7000); await druecke("rechts", "rechts"); await bis(async () => (await stand("movie", 1)).position > pause + 50, "→ → springt eine Minute vor"); bild("tv-gespult"); ok("→ bei ausgeblendeter Leiste spult");
  await druecke("zurueck"); await sieht(/Angesehen bis/); await druecke("zurueck"); await sieht("Weiterschauen"); ok("Zurück führt Schritt für Schritt zur Startseite");
  keinAbsturz(PAKET); console.log("\nAlles bestanden.");
} catch (e) { console.log("  ✗", e.message); process.exitCode = 1; try { bild("tv-fehler"); console.log(protokoll()); } catch { /* Emulator antwortet nicht mehr */ } } finally { await raeumeAuf(); }
