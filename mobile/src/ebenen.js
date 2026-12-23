/**
 * Seiten übereinander: Die untere bleibt stehen, während eine Detailseite oder
 * der Player darüber liegt.
 *
 * Vorher wurde sie abgebaut und beim Zurückgehen neu aufgebaut — der Suchtext
 * war weg, jede Liste stand wieder ganz oben. Gilt nur am Handy: Am Fernseher
 * meldet sich jede gezeichnete Kachel beim Fokus-Kern an, eine verdeckte Seite
 * würde dort mitgesteuert. (Der Kern merkt sich die Auswahl ohnehin selbst.)
 *
 * Verdeckt heißt: aus dem Bild geschoben, in UNVERÄNDERTER Größe. `display: none`
 * gäbe der Liste auf Android die Höhe 0, und damit springt sie an den Anfang. Die
 * feste Größe sorgt dafür, dass auch das Querformat des Players die verdeckte
 * Seite nicht umbricht. Kommt sie zurück, während das Handy noch quer steht,
 * behält sie diese Größe kurz weiter — bis Android zurückgedreht hat.
 */
import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";

const SichtbarCtx = createContext(true);
/** Ist die Seite, in der dieser Baustein sitzt, gerade zu sehen? */
export const useSichtbar = () => useContext(SichtbarCtx);

/** Beim Wieder-Erscheinen (nicht beim ersten Zeichnen) etwas auffrischen. */
export function useWiederSichtbar(fn) {
  const sichtbar = useSichtbar(), vorher = useRef(sichtbar), halt = useRef(fn);
  halt.current = fn;
  useEffect(() => {
    if (sichtbar && !vorher.current) halt.current();
    vorher.current = sichtbar;
  }, [sichtbar]);
}

const DREHZEIT_MS = 900;

export function Ebene({ sichtbar = true, children }) {
  const oben = useSichtbar();
  const { width, height } = useWindowDimensions(), quer = width > height;
  const [mass, setMass] = useState(null);           // letzte Größe im sichtbaren Zustand
  const lage = useRef(quer);                        // … und die Ausrichtung dazu
  const [war, setWar] = useState(sichtbar);
  const [wartetAufDrehung, setWartet] = useState(false);
  if (war !== sichtbar) {
    // Beim Zeichnen entscheiden, nicht danach: Ein einziges Bild in der falschen
    // Breite genügt, damit die Listen darin neu umbrechen.
    setWar(sichtbar);
    setWartet(sichtbar && !!mass && quer !== lage.current);
  }
  useEffect(() => {
    if (!wartetAufDrehung) return;
    if (quer === lage.current) { setWartet(false); return; }
    const uhr = setTimeout(() => setWartet(false), DREHZEIT_MS); // das Handy liegt wirklich quer
    return () => clearTimeout(uhr);
  }, [wartetAufDrehung, quer]);

  const fest = { position: "absolute", left: 0, width: mass?.width, height: mass?.height };
  // Im Browser (Vorschau) genügt display:none, dort bleibt die Scrollposition erhalten.
  const lageStil = sichtbar ? (wartetAufDrehung ? { ...fest, top: 0 } : StyleSheet.absoluteFill)
    : Platform.OS === "web" ? { display: "none" } : { ...fest, top: 30000 };
  return (
    <View
      collapsable={false}
      style={lageStil}
      pointerEvents={sichtbar ? "auto" : "none"}
      accessibilityElementsHidden={!sichtbar}
      importantForAccessibility={sichtbar ? "auto" : "no-hide-descendants"}
      onLayout={(e) => {
        const { width: b, height: h } = e.nativeEvent.layout;
        if (!sichtbar || wartetAufDrehung || !b || !h) return;
        lage.current = quer;
        setMass((alt) => (alt?.width === b && alt?.height === h ? alt : { width: b, height: h }));
      }}
    >
      <SichtbarCtx.Provider value={oben && sichtbar}>{children}</SichtbarCtx.Provider>
    </View>
  );
}

/* ══ Nach unten ziehen zum Aktualisieren ═════════════════════════════════
 * { laeuft, starten } — gesetzt von App.js für die Hauptseiten. */
export const AuffrischenCtx = createContext(null);
export const useAuffrischen = () => useContext(AuffrischenCtx);
