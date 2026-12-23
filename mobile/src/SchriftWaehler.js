/** Schriftart der Untertitel: drei Standardarten oder jede Schrift dieses Geräts. */
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { deviceFontName, fontLabel } from "../../shared/player-settings.js";
import { FKnopf, FokusReihe } from "./fokus.js";
import { FFeld } from "./bausteine.js";
import { C, F, akzent, gross, st } from "./stile.js";
import { geraeteSchriften, useSchrift } from "./schriften.js";

const SEITE = 12;

/** Ein Eintrag, geschrieben in seiner eigenen Schrift. */
function Eintrag({ wert, name, aktiv, aufWahl, bereich, spalte = 0, style }) {
  const familie = useSchrift(wert);
  return <FKnopf bereich={bereich} spalte={spalte} accessibilityLabel={`Schrift ${name}${aktiv ? ", ausgewählt" : ""}`} onPress={() => aufWahl(wert)}
    style={[st.knopf, { minHeight: 44, justifyContent: "center" }, aktiv && { backgroundColor: akzent(0.22), borderColor: akzent(0.6) }, style]} fokusStil={st.fokus}>
    <Text numberOfLines={1} style={{ color: C.text, fontFamily: familie, fontSize: F(gross ? 16 : 15), fontWeight: familie ? "400" : "700" }}>{name}</Text>
  </FKnopf>;
}

export function SchriftWaehler({ feld, wert, aufWert, bereich = "dialog", zeile = 1 }) {
  const [offen, setOffen] = useState(false), [namen, setNamen] = useState(null), [suche, setSuche] = useState(""), [anzahl, setAnzahl] = useState(SEITE);
  useEffect(() => {
    if (!offen || namen) return;
    let aktiv = true;
    geraeteSchriften().then((n) => { if (aktiv) setNamen(n); });
    return () => { aktiv = false; };
  }, [offen, namen]);
  const treffer = (namen || []).filter((n) => n.toLowerCase().includes(suche.trim().toLowerCase()));
  const eigene = deviceFontName(wert);
  return <View style={{ marginVertical: 6 }}>
    <Text style={[st.fliess, { marginBottom: 6 }]}>{feld.label}</Text>
    <FokusReihe zeile={zeile}><View style={{ flexDirection: "row", gap: 6 }}>
      {feld.choices.map(([v, name], i) => <Eintrag key={v} bereich={bereich} spalte={i} wert={v} name={name} aktiv={wert === v} aufWahl={aufWert} style={{ flex: 1, paddingHorizontal: 4 }} />)}
    </View></FokusReihe>
    <FokusReihe zeile={zeile + 0.1}><FKnopf bereich={bereich} spalte={0} accessibilityLabel="Schrift von diesem Gerät wählen" onPress={() => { setOffen((o) => !o); setAnzahl(SEITE); }}
      style={[st.knopf, { minHeight: 48, marginTop: 6, justifyContent: "space-between" }, eigene && { backgroundColor: akzent(0.22), borderColor: akzent(0.6) }]} fokusStil={st.fokus}>
      <Text style={st.knopfText}>Schrift von diesem Gerät</Text><Text style={st.gedaempft}>{eigene ? fontLabel(wert) : offen ? "Schließen" : "Auswählen"}</Text>
    </FKnopf></FokusReihe>
    {offen && !namen && <View style={{ padding: 14 }}><ActivityIndicator color={C.red} /></View>}
    {offen && !!namen && <View style={{ gap: 4, marginTop: 6 }}>
      {namen.length > SEITE && <FokusReihe zeile={zeile + 0.2}><FFeld bereich={bereich} spalte={0} accessibilityLabel="Schrift suchen" wert={suche} aufWert={(t) => { setSuche(t); setAnzahl(SEITE); }} platzhalter="Schrift suchen …" autoCorrect={false} /></FokusReihe>}
      {treffer.slice(0, anzahl).map((n, i) => <FokusReihe key={n} zeile={zeile + 0.3 + i / 1000}><Eintrag bereich={bereich} wert={`font:${n}`} name={n} aktiv={eigene === n} aufWahl={aufWert} style={{ justifyContent: "flex-start" }} /></FokusReihe>)}
      {treffer.length > anzahl && <FokusReihe zeile={zeile + 0.9}><FKnopf bereich={bereich} spalte={0} onPress={() => setAnzahl((a) => a + SEITE * 2)} style={[st.knopf, { justifyContent: "center" }]} fokusStil={st.fokus}><Text style={st.knopfText}>Weitere anzeigen ({treffer.length - anzahl})</Text></FKnopf></FokusReihe>}
      {!treffer.length && <Text style={[st.gedaempft, { padding: 8 }]}>Keine passende Schrift gefunden.</Text>}
    </View>}
  </View>;
}
