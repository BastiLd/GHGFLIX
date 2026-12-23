/**
 * Pfeile reagieren beim Drücken und dürfen gehalten werden; OK löst einmal aus.
 * @param {() => boolean} [imTextfeld]  tippt gerade jemand? Dann gehört OK (oder Enter) dem Feld.
 */
export function erzeugeTastenSteuerung({ bewegen, ausloesen, langDruecken, weiter, imTextfeld = () => false, jetzt = Date.now }) {
  const gehalten = new Map();
  return (e) => {
    const taste = e?.eventType;
    if (!taste || taste === "focus" || taste === "blur") return;
    const runter = e.eventKeyAction === 0;
    const hoch = e.eventKeyAction === 1;
    const alt = gehalten.get(taste);
    if (runter) {
      if (!alt) gehalten.set(taste, { start: jetzt(), letzte: -Infinity, imTextfeld: imTextfeld() });
    }
    const zustand = gehalten.get(taste);
    if (["left", "right", "up", "down"].includes(taste)) {
      if (hoch && alt) { gehalten.delete(taste); return; }
      if (runter && jetzt() - zustand.letzte < 110) return;
      if (zustand) zustand.letzte = jetzt();
      if (!bewegen(taste)) weiter(taste);
    } else if (taste === "select") {
      if (runter) return;
      /* Enter schließt das Feld schon beim Drücken; das Loslassen öffnete es sofort wieder.
         Bei „Fertig" auf der Bildschirmtastatur kommt überhaupt nur das Loslassen an. */
      if (!alt || alt.imTextfeld) { gehalten.delete(taste); return; }
      if (jetzt() - alt.start > 550 && langDruecken()) { gehalten.delete(taste); return; }
      if (!ausloesen()) weiter(taste);
    } else if (!runter) weiter(taste);
    if (hoch) gehalten.delete(taste);
  };
}
