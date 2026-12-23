// Einmaliger Vergleich: Bleibt die Fernbedienung in der veröffentlichten TV-App stehen?
import { adb, bild, bis, fokusAnsicht, knoten, nurEmulator, sh, sieht, warte } from "./android-hilfe.mjs";
const PAKET = "com.bastild.ghgflix.tv"; nurEmulator();
const auswahl = () => { const l = knoten(), k = l.find((x) => x.kennung.endsWith("tv-focus")); return k ? k.name || l.filter((x) => x.text && Math.abs(x.y - k.y) < 60 && Math.abs(x.x - k.x) < 200).map((x) => x.text).join(" ") : "(Feld)"; };
try {
  adb("install", "-r", process.argv[2]); sh(`am start -a android.intent.action.MAIN -c android.intent.category.LEANBACK_LAUNCHER -n ${PAKET}/.MainActivity`);
  await sieht("Adresse von Hand eingeben", 60000); await warte(1500); bild("alt-start", "scale=640:-1");
  const taste = async (name, code) => { sh(`input keyevent ${code}`); await warte(700); console.log(`  [${name}] Auswahl „${auswahl()}" · Fokus ${fokusAnsicht()}`); };
  await taste("ok", 23); await bis(() => knoten().some((k) => k.text === "Adresse eingeben"), "Adresse eingeben", 15000); bild("alt-hand", "scale=640:-1");
  for (const [n, c] of [["runter", 20], ["runter", 20], ["rechts", 22], ["rechts", 22], ["links", 21], ["runter", 20], ["hoch", 19], ["hoch", 19], ["hoch", 19], ["runter", 20]]) await taste(n, c);
  bild("alt-ende", "scale=640:-1");
} catch (e) { console.log("  ✗", e.message); try { bild("alt-fehler", "scale=640:-1"); } catch {} }
adb("uninstall", PAKET); process.exit(0);
