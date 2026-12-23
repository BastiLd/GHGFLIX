/**
 * Suche nach Serien, Filmen, Genres und einzelnen Folgen — wie im Web.
 *
 * Titel und Genres durchsucht die App selbst, Folgentitel kennt nur der Server.
 * Gezeichnet wird erst, wenn beim Tippen eine kurze Pause entsteht: Vorher baute
 * schon der erste Buchstabe jedes passende Poster auf, und die Tastatur hakte.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Image, Text, View } from "react-native";
import { FFeld, Seite, parseGenres, se } from "./bausteine.js";
import { FKnopf, FokusReihe } from "./fokus.js";
import { RasterZeile, inZeilen, spaltenZahl, useBreite } from "./raster.js";
import { C, M, gross, st } from "./stile.js";

/** Am Fernseher steht jede Zeile im Baum; mehr als das blättert dort niemand durch. */
const HOECHSTENS_TV = 60;

/** Umlaute, Akzente und Satzzeichen sollen einen Treffer nicht verhindern. */
const vereinfachen = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, " ").trim();

/** Treffer am Titelanfang zuerst, dann am Wortanfang, dann irgendwo, zuletzt über das Genre. */
export function sucheTitel(titel, text) {
  const s = vereinfachen(text);
  if (!s) return [];
  const rang = (x) => {
    const t = vereinfachen(x.title);
    if (t.startsWith(s)) return 0;
    if (t.includes(` ${s}`)) return 1;
    if (t.includes(s)) return 2;
    if (s.length >= 3 && parseGenres(x.genres).some((g) => vereinfachen(g).startsWith(s))) return 3;
    return -1;
  };
  return titel.map((x, i) => ({ x, i, r: rang(x) })).filter((t) => t.r >= 0).sort((a, b) => a.r - b.r || a.i - b.i).map((t) => t.x);
}

export function SuchSeite({ api, lib, img, anfang = "", aufText, aufTitel, aufMenue, aufFolge }) {
  const [text, setText] = useState(anfang);
  const [frage, setFrage] = useState(anfang.trim());
  const [folgen, setFolgen] = useState([]);
  const [breite, messen] = useBreite();
  const spalten = spaltenZahl(breite);

  const tippen = (t) => { setText(t); aufText?.(t); };
  useEffect(() => {
    const uhr = setTimeout(() => setFrage(text.trim()), 220);
    return () => clearTimeout(uhr);
  }, [text]);

  const nr = useRef(0);
  useEffect(() => {
    const eigene = ++nr.current;
    if (vereinfachen(frage).length < 2) { setFolgen([]); return; }
    api("/api/invoke/search_episodes", { method: "POST", body: { query: frage } })
      // Nur Folgen, deren eigener Titel passt: Zum Serientitel steht schon die Serie da.
      .then((r) => { if (eigene === nr.current) setFolgen((Array.isArray(r?.result) ? r.result : []).filter((e) => vereinfachen(e.title).includes(vereinfachen(frage)))); })
      .catch(() => { if (eigene === nr.current) setFolgen([]); });
  }, [api, frage]);

  const serien = useMemo(() => sucheTitel(lib?.shows || [], frage).map((x) => ({ ...x, _t: "show" })), [lib, frage]);
  const filme = useMemo(() => sucheTitel(lib?.movies || [], frage).map((x) => ({ ...x, _t: "movie" })), [lib, frage]);
  const anzahl = serien.length + filme.length + folgen.length;

  const kuerzen = (l) => (gross ? l.slice(0, HOECHSTENS_TV) : l);
  const zeilen = useMemo(() => {
    const block = (titel, items, art) => !items.length ? [] : [
      { art: "titel", id: titel, text: titel, zahl: items.length },
      ...(art === "folge" ? kuerzen(items).map((e) => ({ art, id: `f${e.id}`, e })) : inZeilen(kuerzen(items), spalten).map((r) => ({ art, id: `${titel}${r[0].id}`, items: r }))),
    ];
    let zeile = 1;
    return [...block("Serien", serien, "kacheln"), ...block("Filme", filme, "kacheln"), ...block("Folgen", folgen, "folge")]
      .map((z) => (z.art === "titel" ? z : { ...z, zeile: zeile++ }));
  }, [serien, filme, folgen, spalten]);

  const zeichne = (z) => z.art === "titel"
    ? <Text key={z.id} accessibilityRole="header" style={[st.reihenTitel, { marginTop: 12 }]}>{z.text} <Text style={st.gedaempft}>{z.zahl}</Text></Text>
    : z.art === "kacheln"
      ? <RasterZeile key={z.id} items={z.items} zeile={z.zeile} breite={breite} spalten={spalten} img={img} onPress={aufTitel} onLang={aufMenue} />
      : <Folge key={z.id} e={z.e} zeile={z.zeile} img={img} aufFolge={aufFolge} />;

  const kopf = (
    <View style={{ paddingHorizontal: M.rand, paddingTop: gross ? 24 : 16 }}>
      <Text style={[st.h1, { marginBottom: 12 }]}>Suche</Text>
      <FokusReihe zeile={0}>
        <FFeld spalte={0} wert={text} aufWert={tippen} platzhalter="Titel eingeben …" autoCapitalize="none" autoCorrect={false} returnKeyType="search" accessibilityLabel="Suche" />
      </FokusReihe>
      <Text accessibilityLiveRegion="polite" style={[st.gedaempft, { marginTop: 8 }]}>
        {frage
          ? `${anzahl} Treffer`
          : gross ? "Feld auswählen und OK drücken, um einen Titel zu suchen." : "Suche nach Serien, Filmen, Folgen oder einem Genre wie „Komödie“."}
      </Text>
    </View>
  );

  if (gross) return <Seite><View onLayout={messen}>{kopf}{zeilen.map(zeichne)}</View></Seite>;
  return (
    <View style={{ flex: 1 }} onLayout={messen}>
      <FlatList
        data={zeilen} keyExtractor={(z) => z.id} renderItem={({ item }) => zeichne(item)}
        ListHeaderComponent={kopf} contentContainerStyle={{ paddingBottom: 44 }}
        initialNumToRender={5} windowSize={7} showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      />
    </View>
  );
}

function Folge({ e, zeile, img, aufFolge }) {
  return (
    <FokusReihe zeile={zeile}>
      <FKnopf
        spalte={0} fokusStil={st.fokus}
        onPress={() => aufFolge({ mediaType: "episode", refId: e.id, showId: e.showId, title: e.showTitle, season: e.season, episode: e.episode })}
        style={[st.kachel, { flexDirection: "row", gap: 14, padding: 8, marginBottom: 6, marginHorizontal: M.rand - 8, alignItems: "center" }]}
      >
        {e.stillPath
          ? <Image source={{ uri: img(e.stillPath, "w300") }} style={{ width: 108, height: 61, borderRadius: 8, backgroundColor: C.surface }} />
          : <View style={{ width: 108, height: 61, borderRadius: 8, backgroundColor: C.surface }} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={2} style={{ color: C.text, fontWeight: "700", fontSize: M.kachelTitel + 1 }}>{e.title || `Folge ${e.episode}`}</Text>
          <Text numberOfLines={1} style={[st.gedaempft, { marginTop: 2 }]}>{e.showTitle} · {se(e.season, e.episode)}{e.runtime > 0 ? ` · ${e.runtime} Min.` : ""}</Text>
        </View>
      </FKnopf>
    </FokusReihe>
  );
}
