// Erzeugt mobile/src/grafik-daten.js: ZickZack-Linie der Marke und die Verläufe
// des Farbwählers als kleine PNG-Daten. Warum keine Bibliothek: Verläufe bräuchten
// in React Native ein zusätzliches natives Modul — jedes weniger ist eines, das
// beim Start nicht fehlen kann. Aufruf im Projektordner: node scripts/make-client-graphics.mjs
import { writeFileSync } from "node:fs";
import sharp from "sharp";
import { hsvToHex } from "../shared/colors.js";

const uri = (b) => `data:image/png;base64,${b.toString("base64")}`;
const raw = (width, height, pixel) => {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(pixel(x, y), (y * width + x) * 4);
  return sharp(data, { raw: { width, height, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
};
// Dieselben Punkte wie ZigZag in src/components/Brand.tsx
const zickzack = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="48" viewBox="0 0 120 12"><polyline points="2,9 14,3 26,9 38,3 50,9 62,3 74,9 86,3 98,9 110,3 118,7" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>')).png({ compressionLevel: 9 }).toBuffer();
const saettigung = await raw(128, 2, (x) => [255, 255, 255, Math.round(255 * (1 - x / 127))]);
const helligkeit = await raw(2, 128, (_x, y) => [0, 0, 0, Math.round(255 * (y / 127))]);
const farbton = await raw(180, 2, (x) => { const n = parseInt(hsvToHex({ h: (x / 179) * 359.9, s: 1, v: 1 }).slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255]; });
writeFileSync(new URL("../mobile/src/grafik-daten.js", import.meta.url), `// Erzeugt mit scripts/make-client-graphics.mjs — nicht von Hand ändern.
export const ZICKZACK = "${uri(zickzack)}";
/** Farbwähler: Weiß → durchsichtig, durchsichtig → Schwarz, Farbkreis. */
export const SAETTIGUNG = "${uri(saettigung)}";
export const HELLIGKEIT = "${uri(helligkeit)}";
export const FARBTON = "${uri(farbton)}";
`);

/* ── Zusätzliche Symbole (Lucide, gleiche Machart wie mobile/src/icon-daten.js) ── */
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");
const lucide = await import("lucide-react");
const SYMBOLE = { quality: "Layers", rotate: "RotateCw", expand: "Maximize", shrink: "Minimize", chapters: "ListVideo", palette: "Palette", trailer: "Clapperboard", up: "ChevronUp", skip: "ChevronsRight", close2: "X", filter: "SlidersHorizontal", eye: "Eye", trash: "Trash2", sort: "ArrowDownUp" };
const symbole = {};
for (const [name, komponente] of Object.entries(SYMBOLE)) {
  const svg = renderToStaticMarkup(createElement(lucide[komponente], { size: 96, color: "#fff", strokeWidth: 2 }));
  symbole[name] = uri(await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer());
}
writeFileSync(new URL("../mobile/src/icon-daten-neu.js", import.meta.url), `// Erzeugt mit scripts/make-client-graphics.mjs. Lucide ISC-Lizenz siehe mobile/assets/ICONS-LICENSE.txt.\nexport default ${JSON.stringify(symbole, null, 2)};\n`);
