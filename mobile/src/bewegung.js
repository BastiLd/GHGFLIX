/**
 * Bewegung für Handy und Fernseher: Drücken, Wackeln, Auftritt, Funken.
 *
 * Nur React Natives eigenes Animated, kein Zusatzpaket: Ein neues natives Modul würde ein
 * neues APK erzwingen und kann beim Start fehlen. Alles läuft über den nativen Antrieb,
 * also auch dann flüssig, wenn JavaScript gerade die Mediathek sortiert — deshalb werden
 * ausschließlich Deckkraft und transform bewegt, nie Breite oder Höhe.
 *
 * Still bei „Weniger Bewegung" im Betriebssystem und bei Einstellungen → Design →
 * Animationen. Der Fernseher bekommt weniger: Auf Geräten mit wenig Speicher sollen
 * keine hundert Poster gleichzeitig einschweben.
 */
import React, { useEffect, useRef, useState } from "react";
import * as RN from "react-native";
import { C, D, gross } from "./stile.js";

const { AccessibilityInfo, Animated: A, Easing, Platform, Pressable, View } = RN;
/** In den Tests ohne Bildschirm gibt es kein Animated. Dann stehen alle Bausteine still. */
const kann = !!A && typeof A.Value === "function" && typeof A.createAnimatedComponent === "function" && typeof A.spring === "function" && !!A.View;
const nativ = Platform.OS !== "web";

let ruhig = false;
try {
  Promise.resolve(AccessibilityInfo?.isReduceMotionEnabled?.()).then((an) => { ruhig = an === true; }, () => {});
  AccessibilityInfo?.addEventListener?.("reduceMotionChanged", (an) => { ruhig = !!an; });
} catch { /* ältere Geräte kennen die Abfrage nicht */ }
export const bewegt = () => kann && !ruhig && D.motion !== false;

const wert = (v) => (kann ? new A.Value(v) : null);
const feder = (v, zu, art = {}) => A.spring(v, { toValue: zu, friction: 6, tension: 170, useNativeDriver: nativ, ...art });
const lauf = (v, zu, ms, mehr = {}) => A.timing(v, { toValue: zu, duration: ms, easing: Easing?.out?.(Easing.cubic), useNativeDriver: nativ, ...mehr });
const AView = kann ? A.View : View;
const AKnopf = kann ? A.createAnimatedComponent(Pressable) : Pressable;

const glatt = (s) => (Array.isArray(s) ? Object.assign({}, ...s.map(glatt)) : s || {});

/* ══ Drücken ═════════════════════════════════════════════════════════════ */

/**
 * Pressable, das unter dem Finger nachgibt und beim Loslassen ausschwingt wie Wackelpudding.
 * Der Ausschlag ist in Punkten begrenzt: Ein kleiner Knopf und eine Zeile über die ganze
 * Breite wackeln gleich stark. `gewaehlt` = mit der Fernbedienung ausgewählt, macht einen Satz.
 */
export function DruckKnopf({ style, onPress, onPressIn, onPressOut, onLayout, gewaehlt, wackelRef, ...rest }) {
  const v = useRef(null);
  if (!v.current) v.current = { tief: wert(1), quer: wert(0), breite: 120 };
  const { tief, quer } = v.current, halten = (e) => { v.current.breite = e?.nativeEvent?.layout?.width || 120; onLayout?.(e); };
  const los = () => {
    if (!bewegt()) return;
    quer.setValue(Math.min(0.09, 7 / v.current.breite));
    feder(quer, 0, { friction: 3.2, tension: 230 }).start();
    feder(tief, 1, { friction: 5, tension: 260 }).start();
  };
  if (wackelRef) wackelRef.current = los;
  const erst = useRef(true);
  useEffect(() => {
    if (erst.current) { erst.current = false; if (!gewaehlt) return; }
    if (!gewaehlt || !bewegt()) return;
    tief.setValue(1 - Math.min(0.08, 9 / v.current.breite));
    feder(tief, 1, { friction: 4.5, tension: 210 }).start();
  }, [gewaehlt]);
  const eigen = kann ? [style, { transform: [...(glatt(style).transform || []), { scale: tief }, { scaleX: A.add(1, quer) }, { scaleY: A.subtract(1, quer) }] }] : style;
  return <AKnopf {...rest} style={eigen} onLayout={halten}
    onPressIn={(e) => { if (bewegt()) feder(tief, 1 - Math.min(0.09, 10 / v.current.breite), { friction: 9, tension: 420 }).start(); onPressIn?.(e); }}
    // Auch wenn aus dem Tippen ein Scrollen wird: ruhig zurück. Gewackelt wird erst beim echten Tipp.
    onPressOut={(e) => { if (kann) feder(tief, 1, { friction: 7, tension: 260 }).start(); onPressOut?.(e); }}
    onPress={onPress ? (e) => { los(); onPress(e); } : undefined} />;
}

/* ══ Auftritt ════════════════════════════════════════════════════════════ */

/** Kinder blenden beim ersten Zeichnen ein und gleiten an ihren Platz.
 *  @param {number} index  Reihenfolge; spätere kommen einen Hauch später
 *  @param {"unten"|"oben"|"rechts"|"gross"|"nur"} von */
export function Auftritt({ index = 0, von = "unten", weg = 22, style, children, ...rest }) {
  const v = useRef(null);
  if (!v.current) v.current = wert(bewegt() ? 0 : 1);
  useEffect(() => {
    if (!kann || !bewegt()) { v.current?.setValue(1); return; }
    const a = feder(v.current, 1, { friction: 8, tension: 90, delay: Math.min(index, 9) * 38 });
    a.start();
    return () => a.stop();
  }, []);
  if (!kann) return <View {...rest} style={style}>{children}</View>;
  const t = v.current, strecke = (n) => t.interpolate({ inputRange: [0, 1], outputRange: [n, 0] });
  const transform = von === "nur" ? [] : von === "gross" ? [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) }, { translateY: strecke(weg) }]
    : von === "rechts" ? [{ translateX: strecke(weg) }] : [{ translateY: strecke(von === "oben" ? -weg : weg) }, { scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }) }];
  return <AView {...rest} style={[style, { opacity: t.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1], extrapolate: "clamp" }), transform }]}>{children}</AView>;
}
/** Poster am Handy; am Fernseher stehen sie sofort da. */
export const KartenAuftritt = ({ index, children, style }) => (gross ? <View style={style}>{children}</View> : <Auftritt index={index} style={style}>{children}</Auftritt>);

/** Springt auf, sobald sich `k` ändert (und beim Erscheinen, wenn `gleich`). */
export function Plopp({ k, gleich = false, von = 0.35, style, children }) {
  const v = useRef(null), erst = useRef(true);
  if (!v.current) v.current = wert(1);
  useEffect(() => {
    const neu = erst.current; erst.current = false;
    if ((neu && !gleich) || !bewegt()) return;
    v.current.setValue(von);
    feder(v.current, 1, { friction: 4, tension: 190 }).start();
  }, [k]);
  return <AView style={kann ? [style, { transform: [{ scale: v.current }] }] : style}>{children}</AView>;
}
/** Größe, die federnd auf den gewünschten Wert geht (Griffe beim Ziehen). */
export function Feder({ zu = 1, style, children, ...rest }) {
  const v = useRef(null);
  if (!v.current) v.current = wert(zu);
  useEffect(() => { if (!kann) return; if (bewegt()) feder(v.current, zu, { friction: 5, tension: 240 }).start(); else v.current.setValue(zu); }, [zu]);
  return <AView {...rest} style={kann ? [style, { transform: [{ scale: v.current }] }] : style}>{children}</AView>;
}

/* ══ Anzeigen ════════════════════════════════════════════════════════════ */

/** Balken, der von links hereinwächst. */
export function Balken({ anteil, hinter, vorn }) {
  const v = useRef(null), [breite, setBreite] = useState(0);
  if (!v.current) v.current = wert(bewegt() ? 0 : 1);
  useEffect(() => { if (kann && breite) (bewegt() ? lauf(v.current, 1, 800, { delay: 260 }).start() : v.current.setValue(1)); }, [breite > 0]);
  return <View style={[hinter, { overflow: "hidden" }]} onLayout={(e) => setBreite(e.nativeEvent.layout.width)}>
    <AView style={[vorn, { width: `${Math.round(anteil * 100)}%` }, kann && { transform: [{ translateX: v.current.interpolate({ inputRange: [0, 1], outputRange: [-(breite || 400), 0] }) }] }]} />
  </View>;
}

/** Schalter für An/Aus: Der Knopf rutscht hinüber. */
export function Kippschalter({ an }) {
  const v = useRef(null);
  if (!v.current) v.current = wert(an ? 1 : 0);
  useEffect(() => { if (!kann) return; if (bewegt()) feder(v.current, an ? 1 : 0, { friction: 6, tension: 150 }).start(); else v.current.setValue(an ? 1 : 0); }, [an]);
  return <View accessible={false} style={{ width: 46, height: 27, borderRadius: 14, padding: 3, backgroundColor: an ? C.red : "#ffffff26" }}>
    <AView style={[{ width: 21, height: 21, borderRadius: 11, backgroundColor: "#fff" }, kann ? { transform: [{ translateX: v.current.interpolate({ inputRange: [0, 1], outputRange: [0, 19] }) }] } : { marginLeft: an ? 19 : 0 }]} />
  </View>;
}

/** Fläche hinter dem gewählten Platz einer Leiste mit gleich breiten Plätzen. */
export function Gleiter({ platz, anzahl, style }) {
  const v = useRef(null), [breite, setBreite] = useState(0);
  if (!v.current) v.current = wert(platz);
  useEffect(() => { if (kann && platz >= 0) (bewegt() ? feder(v.current, platz, { friction: 7, tension: 95 }).start() : v.current.setValue(platz)); }, [platz]);
  const je = breite / (anzahl || 1);
  return <View pointerEvents="none" onLayout={(e) => setBreite(e.nativeEvent.layout.width)} style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}>
    {breite > 0 && platz >= 0 && <AView style={[{ width: je - 12, marginLeft: 6 }, style, { transform: [{ translateX: kann ? A.multiply(v.current, je) : platz * je }] }]} />}
  </View>;
}

/** Titelbild, das sich ganz langsam nähert. Nur am Handy: Am Fernseher kostet das dauernd Leistung. */
export function Drift({ style, ...rest }) {
  const v = useRef(null);
  if (!v.current) v.current = wert(0);
  useEffect(() => {
    if (gross || !bewegt()) return;
    const a = A.loop(A.sequence([lauf(v.current, 1, 16000, { easing: Easing.inOut(Easing.quad) }), lauf(v.current, 0, 16000, { easing: Easing.inOut(Easing.quad) })]));
    a.start();
    return () => a.stop();
  }, []);
  if (!kann || gross) return <RN.Image style={style} {...rest} />;
  return <View style={[style, { overflow: "hidden" }]}><A.Image {...rest} style={{ width: "100%", height: "100%", transform: [{ scale: v.current.interpolate({ inputRange: [0, 1], outputRange: [1.01, 1.1] }) }] }} /></View>;
}

/** Zeichen in der Bildmitte bei Start und Pause; `nr` erhöhen löst es aus. */
export function Puls({ nr, children }) {
  const v = useRef(null);
  if (!v.current) v.current = wert(1);
  useEffect(() => { if (!nr || !bewegt()) return; v.current.setValue(0); const a = lauf(v.current, 1, 520); a.start(); return () => a.stop(); }, [nr]);
  if (!nr || !kann) return null;
  return <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
    <AView style={{ width: 82, height: 82, borderRadius: 26, backgroundColor: "#000000a8", alignItems: "center", justifyContent: "center", opacity: v.current.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 0] }), transform: [{ scale: v.current.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.5, 1.08, 1.45] }) }] }}>{children}</AView>
  </View>;
}

/** Funken aus einem Knopf, wenn etwas gemerkt wurde. `nr` erhöhen löst sie aus. */
const FUNKEN = Array.from({ length: 10 }, (_, i) => ({ winkel: (i / 10) * Math.PI * 2, weit: 34 + (i % 3) * 15, gross: 6 + (i % 4) * 2 }));
export function Funken({ nr }) {
  const v = useRef(null), [an, setAn] = useState(false);
  if (!v.current) v.current = wert(0);
  useEffect(() => {
    if (!nr || !bewegt()) return;
    setAn(true); v.current.setValue(0);
    const a = lauf(v.current, 1, 760);
    a.start(({ finished }) => finished && setAn(false));
    return () => a.stop();
  }, [nr]);
  if (!an || !kann) return null;
  return <View pointerEvents="none" style={{ position: "absolute", left: "50%", top: "50%" }}>
    {FUNKEN.map((f, i) => <AView key={i} style={{ position: "absolute", width: f.gross, height: f.gross, borderRadius: i % 2 ? f.gross : 1, backgroundColor: i % 3 ? C.redHell : "#fff",
      opacity: v.current.interpolate({ inputRange: [0, 0.6, 1], outputRange: [1, 1, 0] }),
      transform: [{ translateX: v.current.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(f.winkel) * f.weit] }) }, { translateY: v.current.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, Math.sin(f.winkel) * f.weit * 0.85 - 10, Math.sin(f.winkel) * f.weit + 16] }) }, { rotate: v.current.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${200 + i * 30}deg`] }) }] }} />)}
  </View>;
}
