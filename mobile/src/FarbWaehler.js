/**
 * Farbwähler für Handy und Fernseher.
 *
 * Gemeldet: "Überall, wo ein Colorpicker ist, ist gar kein Colorpicker, sondern
 * nur ein HEX-Eingabefeld." Jetzt: Farbfläche und Farbton-Streifen zum Ziehen,
 * Schnellwahl zum Antippen; der Farbcode bleibt für alle, die ihn kennen. Am
 * Fernseher gibt es statt der Fläche drei Regler, die ← und → verstellen.
 */
import React, { useEffect, useRef, useState } from "react";
import { Image, Text, View } from "react-native";
import { SWATCHES, hexToHsv, hsvToHex, parseHex, textOn } from "../../shared/colors.js";
import { FKnopf, FokusReihe } from "./fokus.js";
import { FFeld } from "./bausteine.js";
import { F, R, gross, st } from "./stile.js";
import { FARBTON, HELLIGKEIT, SAETTIGUNG } from "./grafik-daten.js";
import { Auftritt, Feder, Plopp } from "./bewegung.js";

const grenze = (v) => Math.min(1, Math.max(0, v));
/** Rundet sich selbst ab statt über die Fläche — die schnitte sonst am Rand den Griff ab. */
const Verlauf = ({ bild, rund }) => <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, right: 0, bottom: 0, borderRadius: rund, overflow: "hidden" }}><Image source={{ uri: bild }} resizeMode="stretch" style={{ width: "100%", height: "100%" }} /></View>;

/** Ziehfläche: meldet die Position als Anteil (0–1) von Breite und Höhe. `children`
 *  bekommt, ob gerade gezogen wird — der Griff wächst dann unter dem Finger hervor. */
function ZiehFlaeche({ aufPosition, style, children, ...rest }) {
  const masse = useRef({ w: 1, h: 1 }), start = useRef(null), [zieht, setZieht] = useState(false);
  const melden = (e) => {
    if (!start.current) return;
    aufPosition(grenze((e.nativeEvent.pageX - start.current.x) / masse.current.w), grenze((e.nativeEvent.pageY - start.current.y) / masse.current.h));
  };
  return <View {...rest} style={style} onLayout={(e) => { masse.current = { w: e.nativeEvent.layout.width || 1, h: e.nativeEvent.layout.height || 1 }; }}
    onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
    onResponderGrant={(e) => {
      start.current = { x: e.nativeEvent.pageX - e.nativeEvent.locationX, y: e.nativeEvent.pageY - e.nativeEvent.locationY };
      setZieht(true); melden(e);
      return true; // Android: Die umgebende Liste darf beim Ziehen nicht mitscrollen.
    }}
    onResponderMove={melden} onResponderRelease={() => { start.current = null; setZieht(false); }} onResponderTerminate={() => { start.current = null; setZieht(false); }}>{typeof children === "function" ? children(zieht) : children}</View>;
}

/** Fernbedienung: ein Wert, den ← und → verändern. */
function Regler({ zeile, bereich, name, anzeige, aufSchritt }) {
  return <FokusReihe zeile={zeile}><FKnopf bereich={bereich} spalte={0} accessibilityLabel={`${name}: ${anzeige}`} onPress={() => aufSchritt(1)}
    aufRichtung={(r) => { if (r !== "left" && r !== "right") return false; aufSchritt(r === "right" ? 1 : -1); return true; }}
    style={[st.knopf, { justifyContent: "space-between" }]} fokusStil={st.fokus}>
    <Text style={st.knopfText}>{name}</Text><Text style={st.knopfText}>◀  {anzeige}  ▶</Text>
  </FKnopf></FokusReihe>;
}

/** Beim Ziehen ändert sich der Wert mit jedem Bild; Speichern und Neuzeichnen der ganzen
 *  Seite so oft ließ ältere Handys stocken. Weitergegeben wird höchstens alle 80 ms.
 *  @returns {[(wert) => void, () => boolean]} melden, und: ist gerade etwas unterwegs? */
function useGedrosselt(fn) {
  const halt = useRef(fn), offen = useRef(null), uhr = useRef(null);
  halt.current = fn;
  useEffect(() => () => { clearTimeout(uhr.current); if (offen.current) halt.current(offen.current); }, []);
  return [(wert) => {
    if (uhr.current) { offen.current = wert; return; }
    halt.current(wert);
    const pause = () => { uhr.current = null; if (offen.current) { halt.current(offen.current); offen.current = null; uhr.current = setTimeout(pause, 80); } };
    uhr.current = setTimeout(pause, 80);
  }, () => uhr.current !== null];
}

export function FarbWaehler({ label, wert, aufWert, bereich = "dialog", zeile = 1 }) {
  const [offen, setOffen] = useState(false);
  // Eigener Stand in HSV: Bei Grau und Schwarz geht der Farbton in #rrggbb
  // verloren, der Regler spränge sonst beim Ziehen auf Rot zurück.
  const [hsv, zeigen] = useState(() => hexToHsv(wert));
  const stand = useRef(hsv);   // beim Ziehen oft neuer als das zuletzt Gezeichnete
  const setHsv = (neu) => { stand.current = neu; zeigen(neu); };
  const [text, setText] = useState(wert), [fehler, setFehler] = useState(false);
  const [melden, unterwegs] = useGedrosselt(aufWert);
  useEffect(() => {
    setText(wert); setFehler(false);
    // Beim Ziehen kommt hier der eigene, ältere Wert zurück: Mit ihm spränge der Griff zurück.
    if (unterwegs() || hsvToHex(stand.current) === wert) return;
    const neu = hexToHsv(wert); setHsv(neu.s === 0 ? { ...neu, h: stand.current.h } : neu);
  }, [wert]);
  const setze = (teil) => { setHsv({ ...stand.current, ...teil }); melden(hsvToHex(stand.current)); };
  // Von Weiß, Grau oder Schwarz aus wäre ein neuer Farbton unsichtbar.
  const farbton = (h) => setze({ h, ...(stand.current.s < 0.02 ? { s: 1 } : {}), ...(stand.current.v < 0.02 ? { v: 1 } : {}) });
  const uebernehmen = () => { const hex = parseHex(text); if (hex) { setFehler(false); aufWert(hex); } else setFehler(true); };
  const prozent = (v) => `${Math.round(v * 100)} %`;

  return <View style={{ marginVertical: 5 }}>
    <FokusReihe zeile={zeile}>
      <FKnopf bereich={bereich} spalte={0} accessibilityLabel={`${label}: ${wert}, Farbe wählen`} accessibilityHint={offen ? "Schließt die Farbauswahl" : "Öffnet die Farbauswahl"} onPress={() => setOffen((o) => !o)}
        style={[st.knopf, { minHeight: 48, justifyContent: "space-between", gap: 12 }]} fokusStil={st.fokus}>
        <Text style={[st.knopfText, { flex: 1 }]}>{label}</Text>
        <Text style={[st.gedaempft, { fontVariant: ["tabular-nums"] }]}>{wert.toUpperCase()}</Text>
        <View style={{ width: 30, height: 30, borderRadius: R(8), borderWidth: 1, borderColor: "#ffffff66", backgroundColor: wert }} />
      </FKnopf>
    </FokusReihe>
    {offen && <Auftritt von="oben" weg={14} style={[st.karte, { padding: 12, gap: 12, marginTop: 6 }]}>
      {gross ? <>
        <Regler zeile={zeile + 0.1} bereich={bereich} name="Farbton" anzeige={`${Math.round(hsv.h)}°`} aufSchritt={(r) => farbton((hsv.h + r * 10 + 360) % 360)} />
        <Regler zeile={zeile + 0.2} bereich={bereich} name="Sättigung" anzeige={prozent(hsv.s)} aufSchritt={(r) => setze({ s: grenze(hsv.s + r * 0.05) })} />
        <Regler zeile={zeile + 0.3} bereich={bereich} name="Helligkeit" anzeige={prozent(hsv.v)} aufSchritt={(r) => setze({ v: grenze(hsv.v + r * 0.05) })} />
      </> : <>
        <ZiehFlaeche testID={`farbflaeche:${label}`} accessible accessibilityRole="adjustable" accessibilityLabel={`${label}: Sättigung und Helligkeit`} accessibilityValue={{ text: `Sättigung ${prozent(hsv.s)}, Helligkeit ${prozent(hsv.v)}` }}
          accessibilityActions={[{ name: "increment", label: "heller" }, { name: "decrement", label: "dunkler" }]} onAccessibilityAction={(e) => setze({ v: grenze(hsv.v + (e.nativeEvent.actionName === "increment" ? 0.1 : -0.1)) })}
          aufPosition={(x, y) => setze({ s: x, v: 1 - y })} style={{ height: 168, borderRadius: R(10), backgroundColor: hsvToHex({ h: hsv.h, s: 1, v: 1 }), touchAction: "none" }}>
          {(zieht) => <><Verlauf bild={SAETTIGUNG} rund={R(10)} /><Verlauf bild={HELLIGKEIT} rund={R(10)} />
            <Feder zu={zieht ? 1.5 : 1} pointerEvents="none" style={{ position: "absolute", left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, width: 28, height: 28, marginLeft: -14, marginTop: -14, borderRadius: 14, borderWidth: 3, borderColor: "#fff", backgroundColor: hsvToHex(hsv) }} /></>}
        </ZiehFlaeche>
        <ZiehFlaeche testID={`farbton:${label}`} accessible accessibilityRole="adjustable" accessibilityLabel={`${label}: Farbton`} accessibilityValue={{ min: 0, max: 360, now: Math.round(hsv.h) }}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]} onAccessibilityAction={(e) => farbton((hsv.h + (e.nativeEvent.actionName === "increment" ? 10 : 350)) % 360)}
          aufPosition={(x) => farbton(x * 359.9)} style={{ height: 34, justifyContent: "center", touchAction: "none" }}>
          {(zieht) => <><Verlauf bild={FARBTON} rund={17} />
            <Feder zu={zieht ? 1.25 : 1} pointerEvents="none" style={{ position: "absolute", left: `${(hsv.h / 360) * 100}%`, width: 30, height: 30, marginLeft: -15, borderRadius: 15, borderWidth: 4, borderColor: "#fff", backgroundColor: hsvToHex({ h: hsv.h, s: 1, v: 1 }) }} /></>}
        </ZiehFlaeche>
      </>}
      {[0, 1].map((r) => <FokusReihe key={r} zeile={zeile + 0.4 + r / 10}><View style={{ flexDirection: "row", gap: 6 }}>
        {SWATCHES.slice(r * 8, r * 8 + 8).map((farbe, i) => <FKnopf key={farbe} bereich={bereich} spalte={i} accessibilityLabel={`Farbe ${farbe}`} hitSlop={2} onPress={() => aufWert(farbe)}
          style={{ flex: 1, height: 34, borderRadius: R(8), borderWidth: 2, borderColor: farbe === wert ? "#fff" : "#ffffff33", backgroundColor: farbe, alignItems: "center", justifyContent: "center" }} fokusStil={{ borderColor: "#fff", transform: [{ scale: 1.12 }] }}>
          {farbe === wert && <Plopp k={farbe} gleich><Text style={{ color: textOn(farbe), fontWeight: "900", fontSize: F(13) }}>✓</Text></Plopp>}
        </FKnopf>)}
      </View></FokusReihe>)}
      <FokusReihe zeile={zeile + 0.6}><View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text style={[st.gedaempft, { flex: 1 }]}>Farbcode</Text>
        <FFeld bereich={bereich} spalte={0} accessibilityLabel={label} wert={text} aufWert={(t) => { setText(t); setFehler(false); }} onBlur={uebernehmen} autoCapitalize="none" autoCorrect={false} maxLength={7} style={{ width: 120 }} />
      </View></FokusReihe>
      {fehler && <Text accessibilityRole="alert" style={{ color: "#ffca85" }}>Bitte einen Farbcode wie #FF0000 eingeben.</Text>}
    </Auftritt>}
  </View>;
}
