/** Schriften, die auf DIESEM Gerät installiert sind — für die Untertitel.
 *
 *  Windows-App      Rust liest die Schriften des Systems (list_system_fonts).
 *  Chrome/Edge      Local Font Access API, fragt einmal um Erlaubnis und gibt es
 *                   nur über https oder localhost.
 *  sonst            Es wird ausprobiert: Eine bekannte Schrift gilt als vorhanden,
 *                   wenn Text damit anders breit wird als mit der Ersatzschrift. */
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { IS_TAURI } from "./platform";
import { isDeviceFont } from "../../shared/player-settings.js";

const KNOWN = `Arial|Arial Black|Arial Narrow|Arial Rounded MT Bold|Bahnschrift|Baskerville|Bookman Old Style|Bradley Hand|Calibri|Cambria|Candara|Cantarell|Century Gothic|Chalkboard SE|Charter|Cochin|Comic Neue|Comic Sans MS|Consolas|Constantia|Copperplate|Corbel|Courier New|DejaVu Sans|DejaVu Sans Mono|DejaVu Serif|Didot|DIN Alternate|DIN Condensed|Droid Sans|Droid Serif|Ebrima|Franklin Gothic Medium|Futura|Gabriola|Gadugi|Garamond|Geneva|Georgia|Gill Sans|Gill Sans MT|Helvetica|Helvetica Neue|Hoefler Text|Impact|Ink Free|Inter|Iowan Old Style|Lato|Leelawadee UI|Liberation Sans|Liberation Serif|Lucida Console|Lucida Sans Unicode|Lucida Grande|Marker Felt|Menlo|Microsoft Sans Serif|Monaco|Montserrat|MV Boli|Noteworthy|Noto Sans|Noto Serif|Nirmala UI|Open Sans|Optima|Palatino|Palatino Linotype|Papyrus|Phosphate|Poppins|Roboto|Roboto Condensed|Roboto Mono|Roboto Serif|Rockwell|San Francisco|Segoe Print|Segoe Script|Segoe UI|Segoe UI Black|Segoe UI Light|Segoe UI Semibold|SignPainter|Sitka Text|Skia|Source Sans Pro|Sylfaen|Tahoma|Times New Roman|Trattatello|Trebuchet MS|Tw Cen MT|Ubuntu|Ubuntu Mono|Verdana|Yu Gothic|Zapfino`.split("|");

type FontApi = Window & { queryLocalFonts?: () => Promise<{ family: string }[]> };
let cache: string[] | null = null;

const clean = (names: string[]) => [...new Set(names.map((n) => n.trim()).filter((n) => isDeviceFont(`font:${n}`)))].sort((a, b) => a.localeCompare(b, "de"));

function probe(): string[] {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return [];
  const text = "mmmmMMMwwwlliÄÖÜß 0123456789", bases = ["monospace", "serif", "sans-serif"];
  const width = (font: string) => { ctx.font = `40px ${font}`; return ctx.measureText(text).width; };
  const plain = bases.map(width);
  return KNOWN.filter((name) => bases.some((b, i) => Math.abs(width(`"${name}", ${b}`) - plain[i]) > 0.5));
}

/** Aus einem Klick heraus aufrufen — der Browser fragt sonst nicht um Erlaubnis. */
export async function listDeviceFonts(): Promise<string[]> {
  if (cache) return cache;
  let names: string[] = [];
  if (IS_TAURI) names = await tauriInvoke<string[]>("list_system_fonts").catch(() => []);
  else if ((window as FontApi).queryLocalFonts) names = (await (window as FontApi).queryLocalFonts!().catch(() => [])).map((f) => f.family);
  if (!names.length) names = probe();
  cache = clean(names);
  return cache;
}
