/**
 * ══════════════════════════════════════════════════════════════════════════
 *  UNTERTITEL
 * ══════════════════════════════════════════════════════════════════════════
 *
 * Der Server liefert Untertitel als WebVTT-Text (siehe server/src/spuren.js).
 * Diese Datei zerlegt ihn und sagt zu jedem Zeitpunkt, was gerade angezeigt
 * werden soll.
 *
 * WARUM SELBST ZEICHNEN STATT EINBRENNEN
 * ffmpeg könnte die Untertitel ins Bild rendern. Das erzwingt aber eine
 * Neukodierung des Videos (Last auf dem NAS), jedes Umschalten dauert
 * Sekunden, und Größe und Farbe wären festgelegt. Als Text kosten sie
 * praktisch nichts, schalten sofort um — und lassen sich einstellen, was
 * am Fernseher aus drei Metern Entfernung den Unterschied macht.
 *
 * ZUR SUCHE
 * Ein Film hat schnell 1500 Untertitel. Bei vier Zeitangaben pro Sekunde alle
 * durchzugehen wäre Verschwendung, deshalb wird binär gesucht (halbieren
 * statt durchlaufen).
 */

/** "00:01:02.500" oder "01:02.500" -> Sekunden */
export function vttZeit(text) {
  const m = String(text).trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/);
  if (!m) return null;
  const [, h, min, sek, ms] = m;
  return (
    (h ? parseInt(h, 10) * 3600 : 0) +
    parseInt(min, 10) * 60 +
    parseInt(sek, 10) +
    parseInt(ms.padEnd(3, "0"), 10) / 1000
  );
}

/**
 * WebVTT zerlegen.
 * @returns {{von:number, bis:number, text:string}[]} nach Startzeit sortiert
 */
export function vttLesen(roh) {
  if (!roh) return [];
  const zeilen = String(roh)
    .replace(/^﻿/, "")          // Byte-Order-Mark am Dateianfang
    .replace(/\r\n?/g, "\n")
    .split("\n");

  const stuecke = [];
  let i = 0;
  // Kopfzeile "WEBVTT" samt allem bis zur ersten Leerzeile überspringen
  if (/^WEBVTT/.test(zeilen[0] || "")) {
    while (i < zeilen.length && zeilen[i].trim() !== "") i++;
  }

  while (i < zeilen.length) {
    const zeile = zeilen[i];
    if (!zeile.includes("-->")) {
      // NOTE- und STYLE-Blöcke ganz überspringen
      if (/^(NOTE|STYLE|REGION)\b/.test(zeile.trim())) {
        while (i < zeilen.length && zeilen[i].trim() !== "") i++;
      }
      i++;
      continue;
    }
    const [linksRoh, rechtsRoh] = zeile.split("-->");
    const von = vttZeit(linksRoh);
    // rechts können Ausrichtungsangaben stehen: "00:00:04.000 line:90% align:middle"
    const bis = vttZeit(String(rechtsRoh).trim().split(/\s+/)[0]);
    i++;
    const text = [];
    while (i < zeilen.length && zeilen[i].trim() !== "") {
      text.push(zeilen[i]);
      i++;
    }
    if (von != null && bis != null && bis > von) {
      stuecke.push({ von, bis, text: saeubern(text.join("\n")) });
    }
  }
  stuecke.sort((a, b) => a.von - b.von);
  return stuecke;
}

/**
 * Auszeichnungen entfernen, die sich nicht sinnvoll darstellen lassen.
 * <i>, <b> und Sprecher-Marken wie <v Anna> kommen häufig vor; sie als
 * rohen Text stehen zu lassen wäre störender als sie wegzulassen.
 */
function saeubern(t) {
  return String(t)
    .replace(/<[^>]*>/g, "")
    .replace(/\{\\[^}]*\}/g, "")   // ASS-Reste wie {\an8}
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

/**
 * Was steht zu einem Zeitpunkt im Bild?
 *
 * Oft sind das mehrere Einträge auf einmal: Zwei Personen reden durcheinander, oder
 * während des Dialogs wird ein Schild übersetzt. Bisher erschien nur der zuletzt
 * begonnene — die andere Zeile verschwand mitten im Satz.
 *
 * @param {{von:number,bis:number,text:string}[]} stuecke nach Startzeit sortiert
 */
export function erzeugeSucher(stuecke) {
  // Spätestes Ende aller Einträge bis hierher: So weiß die Suche, wie weit sie
  // zurückgehen muss, ohne den ganzen Film durchzusehen.
  let spaetestes = 0;
  const endeBis = stuecke.map((s) => (spaetestes = Math.max(spaetestes, s.bis)));

  /** @returns {string|null} der Text zum Zeitpunkt, oder null */
  function beiZeit(t, versatz = 0) {
    const zeit = t - versatz;
    // Halbierend suchen: das letzte Stück finden, das vor `zeit` beginnt
    let links = 0, rechts = stuecke.length - 1, treffer = -1;
    while (links <= rechts) {
      const mitte = (links + rechts) >> 1;
      if (stuecke[mitte].von <= zeit) { treffer = mitte; links = mitte + 1; }
      else rechts = mitte - 1;
    }
    const texte = [];
    for (let k = treffer; k >= 0 && endeBis[k] > zeit; k--) {
      if (stuecke[k].bis > zeit && !texte.includes(stuecke[k].text)) texte.unshift(stuecke[k].text);
    }
    // Aufwendig gestaltete Anime-Untertitel legen Dutzende Schilder übereinander.
    return texte.length ? texte.slice(-4).join("\n") : null;
  }

  return { beiZeit, anzahl: stuecke.length };
}

const FEHLT = "Untertitel konnten nicht geladen werden. Bitte eine andere Spur wählen oder erneut versuchen.";

/**
 * Untertitel vom Server holen und aufbereiten. Bei großen Dateien braucht er dafür
 * Minuten; er meldet dann 202, und die App fragt wieder nach (`melden` sagt Bescheid).
 * @throws mit einem Text, den der Player anzeigen kann
 */
export async function untertitelHolen(url, { signal, melden } = {}) {
  for (const ende = Date.now() + 15 * 60000; ;) {
    const controller = new AbortController(), weiter = () => controller.abort();
    const timeout = setTimeout(weiter, 65000);
    signal?.addEventListener?.("abort", weiter);
    let res, roh;
    try {
      res = await fetch(`${url}&warten=1`, { signal: controller.signal });
      roh = await res.text();
    } catch { throw new Error(FEHLT); }
    finally { clearTimeout(timeout); signal?.removeEventListener?.("abort", weiter); }
    if (res.status === 202 && Date.now() < ende) {
      melden?.("Untertitel werden vorbereitet …");
      await new Promise((r) => setTimeout(r, (Number(res.headers?.get?.("Retry-After")) || 4) * 1000));
      if (signal?.aborted) throw new Error(FEHLT);
      continue;
    }
    if (!res.ok || res.status === 202) {
      let grund = null;
      try { grund = JSON.parse(roh).error; } catch { /* keine Auskunft */ }
      throw new Error(grund ? `Untertitel: ${grund}` : FEHLT);
    }
    const stuecke = vttLesen(roh);
    if (!stuecke.length) throw new Error("Diese Untertitelspur enthält keinen Text.");
    return erzeugeSucher(stuecke);
  }
}
