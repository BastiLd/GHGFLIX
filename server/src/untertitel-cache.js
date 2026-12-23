import { createHash } from "node:crypto";
import { stat, readFile, writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";

/** Große MKVs müssen für eine Textspur vollständig gelesen werden. Ergebnisse
 * werden deshalb geteilt und im Server-Datenordner statt bei den Filmen abgelegt.
 *
 * Alle Spuren einer Datei kosten denselben einen Durchgang. `laden` darf deshalb statt
 * eines Textes eine Map {Spurnummer → Text} liefern; `geschwister` nennt die Spuren,
 * die sie enthalten wird — wer währenddessen eine davon anfordert, wartet mit. */
export function erzeugeUntertitelCache(ordner = null) {
  const laufend = new Map(), fertig = new Map();
  const gueltig = (vtt) => typeof vtt === "string" && vtt.startsWith("WEBVTT");
  const merken = (key, vtt) => {
    fertig.set(key, vtt);
    if (fertig.size > 32) fertig.delete(fertig.keys().next().value);
  };
  return async (datei, spur, laden, geschwister = []) => {
    let info;
    try { info = await stat(datei); } catch { return null; }
    const keyVon = (nr) => createHash("sha256").update(JSON.stringify([resolve(datei), info.size, info.mtimeMs, nr])).digest("hex");
    const key = keyVon(spur);
    if (fertig.has(key)) return fertig.get(key);
    if (laufend.has(key)) return laufend.get(key);
    const ergebnisse = new Map();
    const job = (async () => {
      if (ordner) {
        let vtt = null;
        try { vtt = await readFile(join(ordner, `${key}.vtt`), "utf8"); } catch {}
        if (gueltig(vtt)) { ergebnisse.set(key, vtt); merken(key, vtt); return; }
      }
      const geladen = await laden();
      for (const [nr, vtt] of geladen instanceof Map ? geladen : [[spur, geladen]]) {
        // Fehlgeschlagene Extraktionen dürfen einen späteren Versuch nicht vergiften.
        if (!gueltig(vtt)) continue;
        const k = keyVon(nr);
        ergebnisse.set(k, vtt);
        merken(k, vtt);
        if (ordner) { try { await mkdir(ordner, { recursive: true }); await writeFile(join(ordner, `${k}.vtt`), vtt, "utf8"); } catch {} }
      }
    })();
    const keys = [...new Set([spur, ...geschwister])].map(keyVon).filter((k) => !laufend.has(k));
    for (const k of keys) laufend.set(k, job.then(() => ergebnisse.get(k) ?? null));
    try { return await laufend.get(key); } finally { for (const k of keys) laufend.delete(k); }
  };
}
