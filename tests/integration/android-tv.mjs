/** Bedient die gebaute TV-APK in einem Android-TV-Emulator — nur mit der Fernbedienung.
 *
 *    node tests/integration/android-tv.mjs pfad/zur.apk */
import assert from "node:assert/strict";
import { KONTO, adb, bild, bis, fokusAnsicht, keinAbsturz, knoten, nurEmulator, ok, protokoll, raeumeAuf, richteKontoEin, sh, sieht, stand, starteServer, suche, tastatur, warte } from "./android-hilfe.mjs";

const APK = process.argv[2], PAKET = "com.bastild.ghgflix.tv";
const START = `am start -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -n ${PAKET}/.MainActivity`;
nurEmulator();
const TASTE = { hoch: 19, runter: 20, links: 21, rechts: 22, ok: 23, zurueck: 4, fertig: 66 };
const druecke = async (...tasten) => { for (const t of tasten) { sh(`input keyevent ${TASTE[t]}`); await warte(450); await melde(t); } };
/** DIAGNOSE=1: nach jeder Taste Auswahl, Android-Fokus und Tastatur ins Protokoll. */
async function melde(taste) {
  if (!process.env.DIAGNOSE) return;
  console.log(`    [${taste}] Auswahl „${auswahl()}" · Tastatur ${tastatur() ? "offen" : "zu"} · Fokus ${fokusAnsicht()}`);
}
/** Feld mit OK öffnen, tippen und auf einem der drei Wege schließen, die es am Fernseher gibt. */
async function tippe(text, weg) {
  await druecke("ok"); await bis(tastatur, "die Bildschirmtastatur öffnet sich beim ersten OK", 8000);
  sh(`input text '${text}'`); await warte(600); bild(`tv-tastatur-${weg}`);
  if (weg === "haken") {   // ✓ auf der Bildschirmtastatur, vom Wortvorschlag aus: fünfmal ↓, viermal →
    // Einzeln und in Ruhe: Bei fünf Tasten auf einmal stürzte die Google-Tastatur selbst ab
    await warte(1500); for (const t of [20, 20, 20, 20, 20, 22, 22, 22, 22]) { sh(`input keyevent ${t}`); await warte(350); }
    bild("tv-haken", "scale=640:-1"); sh("input keyevent 23");
  } else await druecke(weg);
  await bis(() => !tastatur(), `die Tastatur schließt sich (${weg})`, 8000); await warte(500); await melde(weg);
}
/** Was hat gerade die Markierung? Die App kennzeichnet es selbst (testID "tv-focus"). */
const auswahl = (l = knoten()) => { const k = l.find((x) => x.kennung.endsWith("tv-focus")); if (!k) return ""; return k.name || l.filter((x) => x.text && Math.abs(x.y - k.y) < 60 && Math.abs(x.x - k.x) < 200).map((x) => x.text).join(" "); };
const markiert = (muster, text) => bis(() => muster.test(auswahl()), `Auswahl auf ${text}, liegt auf „${auswahl()}“`, 20000);

try {
  await starteServer(8484); await richteKontoEin();   // 8484: Nur dort sucht die App von selbst
  sh("settings put secure show_ime_with_hard_keyboard 1"); sh("settings put secure immersive_mode_confirmations confirmed");
  adb("logcat", "-c"); adb("install", "-r", APK);
  sh(START);
  await sieht("Server gefunden", 60000); bild("tv-gefunden"); ok("Die App findet den Server im Netz von selbst");
  await druecke("hoch"); await tippe("test", "zurueck"); await druecke("runter"); await markiert(/Verbinden/, "Verbinden"); await druecke("ok");
  await sieht("Dein Account", 40000); await warte(1000); await tippe(KONTO.email, "haken"); await druecke("runter"); await tippe(KONTO.password, "fertig"); await druecke("runter"); await markiert(/Anmelden/, "Anmelden"); bild("tv-anmelden"); await druecke("ok");
  await sieht(/^(Deine Profile|Neu hinzugefügt)$/, 40000); if (suche("Deine Profile")) { await warte(800); await druecke("ok"); }
  await sieht("Neu hinzugefügt", 40000); bild("tv-start"); ok("Anmeldung nur mit der Fernbedienung");

  // Bei jedem Druck wandert die Auswahl weiter — auch nach dem Verlassen und Zurückkehren
  for (const runde of ["", " nach der Rückkehr vom Startbildschirm"]) {
    const orte = []; for (const t of ["rechts", "rechts", "links", "runter", "runter", "hoch", "hoch", "links", "runter", "hoch"]) { await druecke(t); orte.push(auswahl()); }
    const wechsel = orte.filter((o, i) => i && o !== orte[i - 1]).length; assert.ok(wechsel >= 5, `Die Auswahl bleibt stehen: ${orte.join(" → ")}`); ok(`Fernbedienung bleibt ansprechbar${runde} (${wechsel} Wechsel)`);
    if (!runde) { sh("input keyevent 3"); await warte(4000); sh(START); await sieht("Neu hinzugefügt", 40000); await warte(1500); }
  }
  sh(`am force-stop ${PAKET}`); sh(START); await sieht("Neu hinzugefügt", 60000); await warte(1500); ok("Nach dem Beenden weiter angemeldet");
  await markiert(/Testserie|Start/, "die erste Kachel"); if (/^Start/.test(auswahl())) await druecke("rechts"); await druecke("rechts"); await markiert(/Film/, "Film"); await druecke("ok");
  await markiert(/Abspielen/, "Abspielen"); bild("tv-detail"); await druecke("ok");
  await bis(async () => (await stand("movie", 1)).position > 8, "der Film läuft"); bild("tv-player"); ok("Film läuft");
  await druecke("ok"); await warte(3000); const pause = (await stand("movie", 1)).position; await warte(12000); assert.ok((await stand("movie", 1)).position - pause < 2, "OK hält den Film nicht an"); bild("tv-pause"); ok("OK hält an");
  await druecke("ok"); await warte(7000); await druecke("rechts", "rechts"); await bis(async () => (await stand("movie", 1)).position > pause + 50, "→ → springt eine Minute vor"); bild("tv-gespult"); ok("→ bei ausgeblendeter Leiste spult");
  await druecke("zurueck"); await sieht(/Angesehen bis/); await druecke("zurueck"); await sieht("Weiterschauen"); ok("Zurück führt Schritt für Schritt zur Startseite");
  // Erste Einrichtung ohne Tippen: Der Fernseher zeigt einen Code, das Handy gibt das Passwort ein
  sh(`pm clear ${PAKET}`); sh(START); await sieht("Server gefunden", 60000); await warte(800);
  for (let i = 0; i < 4 && !/Mit Handy/.test(auswahl()); i++) await druecke(/Verbinden/.test(auswahl()) ? "rechts" : "runter");
  await markiert(/Mit Handy verbinden/, "Mit Handy verbinden"); await druecke("ok"); const code = (await sieht(/^[34679ACDEFGHJKMNPQRTUVWXY]{6}$/, 15000)).text; bild("tv-kopplung");
  const antwort = await fetch("http://127.0.0.1:8484/koppeln", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ code, password: "test", passwort: "test" }) }); assert.ok(antwort.ok, `Kopplung am Handy: ${antwort.status}`);
  await sieht("Dein Account", 30000); ok("Kopplung mit dem Handy: Der Fernseher verbindet sich ohne Eingabe");
  keinAbsturz(PAKET); console.log("\nAlles bestanden.");
} catch (e) { console.log("  ✗", e.message); process.exitCode = 1; try { bild("tv-fehler"); console.log(protokoll()); } catch { /* Emulator antwortet nicht mehr */ } } finally { await raeumeAuf(); }
