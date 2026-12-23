// Was tun, wenn der Strom abreißt? Gemeinsam für Handy, TV, Browser und Windows.

/* Neustart an derselben Stelle. Nach drei Versuchen ohne Fortschritt ist Schluss:
   Dann ist die Datei wirklich zu Ende oder kaputt. Ist nur das Netz weg (Tunnel,
   Aufzug), lohnt Geduld — gut eine Minute lang. */
export const SERVER_WAITS = [0, 1500, 4000];
export const NETWORK_WAITS = [0, 1500, 3000, 6000, 12000, 15000, 15000, 15000];

export const OFFLINE = "Der Server ist gerade nicht erreichbar. Prüfe deine Verbindung und versuche es erneut.";
/** Steht statt OFFLINE da, solange waitForServer() läuft. */
export const OFFLINE_WAITING = "Der Server ist gerade nicht erreichbar. Sobald er wieder antwortet, geht es von selbst weiter.";

/**
 * Der Player hat aufgegeben, weil niemand antwortet (langer Tunnel, Router oder Server
 * startet neu): alle zehn Sekunden nachsehen und dann von selbst weitermachen.
 *
 * Nach einer Viertelstunde ist Schluss. Sonst liefe der Film am Fernseher mitten in der
 * Nacht los, weil der Server wieder angeht.
 *
 * @param {() => unknown} reachable  antwortet der Server? (darf ein Promise sein)
 * @param {() => void} back          er ist wieder da
 * @param {() => void} [over]        die Viertelstunde ist um
 * @returns {() => void} aufhören zu warten
 */
export function waitForServer(reachable, back, over) {
  let left = 90, asking = false, done = false;
  const stop = () => { done = true; clearInterval(timer); };
  const timer = setInterval(async () => {
    if (asking) return;
    if (left-- === 0) { stop(); over?.(); return; }
    asking = true;
    const there = await Promise.resolve().then(reachable).catch(() => false);
    asking = false;
    if (there && !done) { stop(); back(); }
  }, 10000);
  return stop;
}
