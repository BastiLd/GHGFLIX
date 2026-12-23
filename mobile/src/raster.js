/** Das Kachelraster von Filme, Serien, Meine Liste und Suche. */
import React, { useState } from "react";
import { Image, Text, View, useWindowDimensions } from "react-native";
import { StandZeichen } from "./bausteine.js";
import { FKnopf, FokusReihe } from "./fokus.js";
import { C, D, M, st } from "./stile.js";

/** Wie viele Kacheln passen nebeneinander ins Raster? Gerundet statt abgerundet:
 *  Die Kacheln füllen die Breite aus (kachelBreite), sonst blieb auf einem Handy
 *  mit 390 Punkten ein Drittel der Seite leer. */
export const spaltenZahl = (breite) =>
  Math.max(2, Math.round((breite - M.rand * 2 + M.luecke) / (M.posterB + 8 + M.luecke)));
export const kachelBreite = (breite, spalten) => Math.floor((breite - (M.rand - 4) * 2 - (spalten - 1) * (M.luecke - 4)) / spalten);

/** Verfügbare Breite: sofort die des Fensters, nach dem ersten Zeichnen die echte. */
export function useBreite() {
  const { width } = useWindowDimensions();
  const [gemessen, setGemessen] = useState(0);
  return [gemessen || width, (e) => { const b = e.nativeEvent.layout.width; if (b) setGemessen(b); }];
}

export function RasterKachel({ x, img, spalte, onPress, onLang, breite }) {
  const note = Number(x.rating) || 0;
  // Rahmen (2) und Innenabstand (2) der Kachel auf beiden Seiten abziehen
  const poster = [st.poster, breite && { width: breite - 8, height: Math.round((breite - 8) * 1.5) }];
  return (
    <FKnopf
      spalte={spalte}
      onPress={() => onPress(x)}
      onLang={onLang ? () => onLang(x) : undefined}
      style={[st.kachel, { width: breite || M.posterB + 8 }]}
      fokusStil={st.kachelFokus}
    >
      <View>
        {x.poster ? (
          <Image source={{ uri: img(x.poster, "w342") }} style={poster} />
        ) : (
          <View style={[...poster, st.center, { padding: 8, flex: undefined }]}>
            <Text numberOfLines={5} style={{ color: C.muted, fontSize: M.klein, textAlign: "center" }}>
              {x.title}
            </Text>
          </View>
        )}
        {note > 0 && D.badges && (
          <View style={st.abzeichenNote}>
            <Text style={st.abzeichenText}>★ {note.toFixed(1)}</Text>
          </View>
        )}
        <StandZeichen x={x} />
      </View>
      <Text numberOfLines={2} style={st.kachelTitel}>{x.title}</Text>
      <Text numberOfLines={1} style={st.kachelUnter}>
        {x.seasons ? `${x.seasons} Staffel${x.seasons > 1 ? "n" : ""}` : x.year ? String(x.year) : " "}
      </Text>
    </FKnopf>
  );
}

/** Eine Zeile des Rasters. Die Fernbedienung braucht saubere Zeilen und Spalten. */
export function RasterZeile({ items, zeile, breite, spalten, img, onPress, onLang }) {
  return (
    <FokusReihe zeile={zeile}>
      <View style={{ flexDirection: "row", gap: M.luecke - 4, marginBottom: M.luecke - 4, paddingHorizontal: M.rand - 4 }}>
        {items.map((x, i) => (
          <RasterKachel key={`${x._t || ""}${x.id}`} x={x} img={img} breite={kachelBreite(breite, spalten)} spalte={i} onPress={onPress} onLang={onLang} />
        ))}
      </View>
    </FokusReihe>
  );
}

/** Eine flache Liste in Zeilen zu je `spalten` Einträgen teilen. */
export const inZeilen = (items, spalten) =>
  Array.from({ length: Math.ceil(items.length / spalten) }, (_, r) => items.slice(r * spalten, r * spalten + spalten));
