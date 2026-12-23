import { pipeline } from "node:stream";

/**
 * Eine Datei oder einen Datenstrom an den Client schicken.
 *
 * WARUM NICHT EINFACH quelle.pipe(res)
 * pipe() kümmert sich um zwei Dinge nicht, die beim Abspielen ständig vorkommen:
 *   - Der Client bricht ab (jedes Spulen!). Die Datei blieb dann geöffnet, bis der
 *     Server neu startete: Festplatten ließen sich nicht auswerfen, der Platz
 *     gelöschter Filme wurde nicht frei, der Speicherverbrauch wuchs.
 *   - Ein Lesefehler (USB-Platte weg, Netzlaufwerk hängt). Ohne Empfänger für den
 *     Fehler beendete er den ganzen Server und damit die Filme aller anderen.
 */
export const senden = (quelle, res) => pipeline(quelle, res, () => {});
