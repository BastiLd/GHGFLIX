/* Liest unsere QR-Codes mit einem fremden Programm (jsQR), so wie es ein Handy täte. Der
   eigene Leser in qr.test.mjs hatte denselben blinden Fleck wie der Erzeuger. */
import jsQR from "jsqr";
import { expect, it } from "vitest";
import { qrErzeugen } from "../src/qr.js";

/** Bild mit 6 Punkten je Feld und der vorgeschriebenen Ruhezone. */
function lesen({ groesse, punkte }) {
  const f = 6, rand = 4, breite = (groesse + rand * 2) * f, bild = new Uint8ClampedArray(breite * breite * 4).fill(255);
  for (let z = 0; z < groesse; z++) for (let s = 0; s < groesse; s++) if (punkte[z][s])
    for (let y = 0; y < f; y++) for (let x = 0; x < f; x++) { const i = (((z + rand) * f + y) * breite + (s + rand) * f + x) * 4; bild[i] = bild[i + 1] = bild[i + 2] = 0; }
  return jsQR(bild, breite, breite)?.data ?? null;
}
const adresse = (zeichen) => ("https://blog.example/2026/12/ein-beitrag-mit-einem-langen-titel-" + "und-noch-mehr-woertern-".repeat(8)).slice(0, zeichen);

it.each([[20, 2], [40, 3], [60, 4], [80, 5], [106, 6], [107, 7], [122, 7], [130, 8], [152, 8], [180, 9], [213, 10]])("%i Zeichen (Version %i) sind lesbar", (zeichen, version) => {
  const code = qrErzeugen(adresse(zeichen));
  expect(code.version).toBe(version); expect(lesen(code)).toBe(adresse(zeichen));
});
it("Kopplung, Umlaute und die Grenze", () => {
  for (const text of ["http://192.168.68.157:8484/koppeln?code=K7M4XP", "Grüße vom Fernseher — mit Gedankenstrich"]) expect(lesen(qrErzeugen(text))).toBe(text);
  expect(qrErzeugen(adresse(214))).toBeNull();
});
