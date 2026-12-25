/**
 * Design der App — anpassbar, ohne dass GHGFlix aufhört, wie GHGFlix auszusehen.
 *
 * Fest bleiben Wortmarke, ZickZack-Linie und App-Symbol im GHG-Rot (C.marke).
 * Änderungen gelten sofort und nur auf diesem Gerät.
 */
import React from "react";
import { Text, View } from "react-native";
import { APP_THEMES, DESIGN_DEFAULTS, HOME_ROWS, normalizeDesign } from "../../shared/design.js";
import { FKnopf, FokusReihe } from "./fokus.js";
import { FarbWaehler } from "./FarbWaehler.js";
import { Icon } from "./Icons.js";
import { Kippschalter, Plopp } from "./bewegung.js";
import { C, F, M, R, akzent, gross, st } from "./stile.js";

/** Antippen schaltet zum nächsten Wert weiter. */
function Schalter({ zeile, titel, hinweis, werte, wert, aufWert }) {
  const i = Math.max(0, werte.findIndex(([v]) => v === wert));
  return <FokusReihe zeile={zeile}><FKnopf spalte={0} accessibilityLabel={`${titel}: ${werte[i][1]}`} onPress={() => aufWert(werte[(i + 1) % werte.length][0])}
    style={[st.kachel, { flexDirection: "row", alignItems: "center", padding: 10, marginBottom: 4 }]} fokusStil={st.fokus}>
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ color: C.text, fontSize: F(gross ? 15.5 : 13), fontWeight: "700" }}>{titel}</Text>
      {!!hinweis && <Text style={[st.gedaempft, { fontSize: M.klein, marginTop: 2 }]}>{hinweis}</Text>}
    </View>
    {werte === AN_AUS ? <View style={{ marginLeft: 12 }}><Kippschalter an={wert} /></View>
      : <Plopp k={werte[i][1]} von={0.7} style={{ marginLeft: 12 }}><Text style={{ color: C.redHell, fontSize: F(gross ? 15 : 12.5), fontWeight: "800" }}>{werte[i][1]}</Text></Plopp>}
  </FKnopf></FokusReihe>;
}
const AN_AUS = [[true, "An"], [false, "Aus"]];

export function DesignEinstellungen({ design, aufDesign, zeile }) {
  const d = normalizeDesign(design);
  const setze = (teil) => aufDesign({ ...d, ...teil });
  const jeZeile = gross ? 6 : 4, themenZeilen = Math.ceil(APP_THEMES.length / jeZeile);
  let z = zeile;
  return (
    <View style={[st.karte, { marginBottom: 14 }]}>
      <Text style={[st.h2, { marginBottom: 4 }]}>Design</Text>
      <Text style={[st.gedaempft, { marginBottom: 12 }]}>Gilt sofort und nur auf diesem Gerät. Logo und Marke bleiben immer im GHGFlix-Rot.</Text>

      {Array.from({ length: themenZeilen }, (_, r) => (
        <FokusReihe key={r} zeile={z++}><View style={{ flexDirection: "row", gap: 8, marginBottom: 8 }}>
          {Array.from({ length: jeZeile }, (_, i) => {
            const t = APP_THEMES[r * jeZeile + i];
            if (!t) return <View key={i} style={{ flex: 1 }} />;
            const an = d.theme === t.id && !d.accent;
            return <FKnopf key={t.id} spalte={i} accessibilityLabel={`Theme ${t.name}${an ? ", ausgewählt" : ""}`} onPress={() => setze({ theme: t.id, accent: null })}
              style={{ flex: 1, minHeight: 56, borderRadius: R(10), borderWidth: 2, borderColor: an ? C.weiss : "#ffffff22", backgroundColor: t.bg2 ?? "#101014", alignItems: "center", justifyContent: "center", gap: 5, padding: 5 }} fokusStil={{ borderColor: C.weiss, transform: [{ scale: 1.04 }] }}>
              <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: t.accent, alignItems: "center", justifyContent: "center" }}>{an && <Plopp k="an" gleich><Icon name="check" size={14} /></Plopp>}</View>
              <Text numberOfLines={1} style={{ color: t.text ?? "#f5f5f7", fontSize: F(10.5), fontWeight: "600" }}>{t.name}</Text>
            </FKnopf>;
          })}
        </View></FokusReihe>
      ))}

      <FarbWaehler label="Eigene Akzentfarbe" wert={d.accent ?? C.red} aufWert={(accent) => setze({ accent })} bereich="inhalt" zeile={z++} />
      {!!d.accent && <FokusReihe zeile={z++}><FKnopf spalte={0} onPress={() => setze({ accent: null })} style={[st.knopf, { marginBottom: 6, justifyContent: "center" }]} fokusStil={st.fokus}><Text style={st.knopfText}>Eigene Farbe entfernen</Text></FKnopf></FokusReihe>}

      <Schalter zeile={z++} titel="Tiefschwarzer Hintergrund" hinweis="Spart auf OLED-Displays Strom." werte={AN_AUS} wert={d.oled} aufWert={(oled) => setze({ oled })} />
      <Schalter zeile={z++} titel="Kachelgröße" werte={[["klein", "Klein"], ["normal", "Normal"], ["gross", "Groß"]]} wert={d.cardSize} aufWert={(cardSize) => setze({ cardSize })} />
      <Schalter zeile={z++} titel="Ecken" werte={[["eckig", "Eckig"], ["normal", "Normal"], ["rund", "Rund"]]} wert={d.corners} aufWert={(corners) => setze({ corners })} />
      <Schalter zeile={z++} titel="Schriftgröße" werte={[[0.9, "Klein"], [1, "Normal"], [1.1, "Groß"], [1.2, "Sehr groß"]]} wert={d.textScale} aufWert={(textScale) => setze({ textScale })} />
      <Schalter zeile={z++} titel="Abzeichen auf Postern" hinweis="„NEU“ und Bewertung" werte={AN_AUS} wert={d.badges} aufWert={(badges) => setze({ badges })} />
      <Schalter zeile={z++} titel="Animationen" hinweis="Aus: Alles steht sofort an seinem Platz." werte={AN_AUS} wert={d.motion} aufWert={(motion) => setze({ motion })} />
      <Schalter zeile={z++} titel="App startet mit" werte={[["home", "Start"], ["movies", "Filme"], ["shows", "Serien"], ["list", "Meine Liste"]]} wert={d.startPage} aufWert={(startPage) => setze({ startPage })} />

      <Text style={[st.h2, { marginTop: 14, marginBottom: 6, fontSize: F(gross ? 16 : 13.5) }]}>Startseite</Text>
      <Schalter zeile={z++} titel="Großes Titelbild" werte={AN_AUS} wert={d.hero} aufWert={(hero) => setze({ hero })} />
      <FokusReihe zeile={z++}><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
        {HOME_ROWS.map(([id, name], i) => {
          const an = !d.hiddenRows.includes(id);
          return <FKnopf key={id} spalte={i} accessibilityLabel={`Reihe ${name}: ${an ? "sichtbar" : "ausgeblendet"}`} onPress={() => setze({ hiddenRows: an ? [...d.hiddenRows, id] : d.hiddenRows.filter((x) => x !== id) })}
            style={[st.knopf, { minHeight: 40 }, an && { backgroundColor: akzent(0.2), borderColor: akzent(0.5) }]} fokusStil={st.fokus}>
            {an && <Icon name="check" size={15} />}<Text style={[st.knopfText, !an && { color: C.muted }]}>{name}</Text>
          </FKnopf>;
        })}
      </View></FokusReihe>
      <FokusReihe zeile={z++}><FKnopf spalte={0} onPress={() => aufDesign({ ...DESIGN_DEFAULTS })} style={[st.knopf, { marginTop: 14, justifyContent: "center" }]} fokusStil={st.fokus}><Text style={st.knopfText}>GHGFlix-Standard wiederherstellen</Text></FKnopf></FokusReihe>
    </View>
  );
}
