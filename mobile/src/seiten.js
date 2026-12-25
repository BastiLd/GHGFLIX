/**
 * Die Seiten der App — dieselben wie in der Desktop-Fassung.
 *
 *   Start          Kopfbild + Reihen (Weiterschauen, Neu, Meine Liste, …)
 *   Filme/Serien   Raster über die ganze Sammlung
 *   Meine Liste    Favoriten
 *   Suche          Eingabe + Treffer
 *   Einstellungen  Server, Profil, Bildgröße, Info
 *   Detailseiten   Serie (mit Staffeln und Folgen) und Film
 *
 * Alles ist mit der Fernbedienung bedienbar: jede Reihe bekommt eine
 * Zeilennummer, jede Kachel eine Spaltennummer, und der Fokus-Kern führt
 * daran entlang. Zeilennummern werden fortlaufend vergeben — deshalb steht
 * bei den Startseiten-Reihen `zeile={z++}` statt einer festen Zahl: Reihen,
 * die gerade leer sind (z. B. „Weiterschauen“ bei einem frischen Profil),
 * werden gar nicht gezeichnet und dürfen dann auch keine Zeile verbrauchen.
 */
import { folgenNach, folgenVor } from "./folgen.js";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, Image, ScrollView, Text, View } from "react-native";
import { FKnopf, FokusReihe, useDialog } from "./fokus.js";
import {
  BackdropKopf, Beschreibung, BreitReihe, Dialog, DialogListe, Hero, Knopf, LadeFehler, Laden,
  PosterReihe, Seite, fmtZeit, parseGenres, se, useZiehen,
} from "./bausteine.js";
import { Auftritt, Balken, KartenAuftritt, Plopp } from "./bewegung.js";
import { Icon } from "./Icons.js";
import { useSichtbar, useWiederSichtbar } from "./ebenen.js";
import { RasterKachel, RasterZeile, inZeilen, kachelBreite, spaltenZahl, useBreite } from "./raster.js";
import { C, D, M, gross, istTV, st } from "./stile.js";
import { FELDER, laden as ladeEinstellungen, sichern as sichereEinstellungen, staffelLaden, staffelMerken } from "./einstellungen.js";
import { initialSeason, latestEpisode, nextEpisode } from "../../shared/seasons.js";
import { isMovieVersion, resolutionName, similarTitles, versionLabels } from "../../shared/movies.js";
import { TrailerDialog } from "./TrailerDialog.js";
import { Wortmarke } from "./Wortmarke.js";
import { UpdateKarte } from "./app-update.js";
import { DesignEinstellungen } from "./DesignEinstellungen.js";
import { NativeSubtitleEditor, NativePreferenceFields, GESTURE_FIELDS } from "./PlayerSettingsEditor.js";
import { legacySubtitle, normalizeSubtitle, normalizeGestures } from "../../shared/player-settings.js";
import { playerDevice } from "./player-device.js";

/* ══ Startseite ══════════════════════════════════════════════════════════ */

export function StartSeite({ lib, weiter, verlauf, meine, img, aufTitel, aufAbspielen, aufMenue }) {
  const [heroNr, setHeroNr] = useState(0);
  const ziehen = useZiehen(), sichtbar = useSichtbar();

  const alle = useMemo(() => [
    ...(lib?.shows || []).map((x) => ({ ...x, _t: "show" })),
    ...(lib?.movies || []).map((x) => ({ ...x, _t: "movie" })),
  ], [lib]);

  const heroListe = useMemo(
    () => alle.filter((x) => x.backdrop).sort((a, b) => (b.added_at || 0) - (a.added_at || 0)).slice(0, 8),
    [alle],
  );
  useEffect(() => {
    if (heroListe.length < 2 || !D.hero || !sichtbar) return;
    const t = setInterval(() => setHeroNr((n) => n + 1), 14000);
    return () => clearInterval(t);
  }, [heroListe.length, sichtbar]);
  const hero = D.hero ? heroListe[heroNr % (heroListe.length || 1)] : null;

  const neu = useMemo(
    () => [...alle].sort((a, b) => (b.added_at || 0) - (a.added_at || 0)).slice(0, 20),
    [alle],
  );
  const top = useMemo(
    () => alle.filter((x) => (x.rating || 0) >= 7).sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 20),
    [alle],
  );
  const genreReihen = useMemo(() => {
    const zaehler = new Map();
    for (const x of alle) for (const g of parseGenres(x.genres)) zaehler.set(g, (zaehler.get(g) || 0) + 1);
    return [...zaehler.entries()]
      .filter(([, n]) => n >= 3)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([g]) => ({ genre: g, items: alle.filter((x) => parseGenres(x.genres).includes(g)).slice(0, 20) }));
  }, [alle]);

  if (!lib) return <Laden text="Bibliothek wird geladen …" />;
  if (!alle.length) return <LeerHinweis />;

  // Stabile Komponenten und Schlüssel: Ein Hero-Wechsel darf keine Reihe neu
  // montieren und damit die gerade ausgewählte Kachel verlieren.
  // `id` entspricht HOME_ROWS in shared/design.js — ausblendbar unter „Design".
  const reihen = [
    { id: "continue", titel: "Weiterschauen", items: weiter, breit: true, aufDruck: aufAbspielen },
    { id: "recent", titel: "Neu hinzugefügt", items: neu, aufDruck: aufTitel },
    { id: "list", titel: "Meine Liste", items: meine, aufDruck: aufTitel },
    { id: "shows", titel: "Serien", items: (lib.shows || []).map((x) => ({ ...x, _t: "show" })), aufDruck: aufTitel },
    { id: "movies", titel: "Filme", items: (lib.movies || []).map((x) => ({ ...x, _t: "movie" })), aufDruck: aufTitel },
    { id: "top", titel: "Top bewertet", items: top, aufDruck: aufTitel },
    { id: "history", titel: "Zuletzt gesehen", items: verlauf, breit: true, ohneFortschritt: true, aufDruck: aufAbspielen },
    ...genreReihen.map((g) => ({ id: "genres", titel: g.genre, items: g.items, aufDruck: aufTitel })),
  ].filter((r) => r.items?.length && !D.hiddenRows.includes(r.id));

  return (
    <Seite ziehen={ziehen}>
      {hero && (
        <Hero
          x={hero}
          img={img}
          zeile={0}
          aufAnsehen={() => aufAbspielen(hero)}
          aufInfos={() => aufTitel(hero)}
        />
      )}
      {reihen.map((r, i) => <StartReihe key={r.titel} {...r} zeile={i + (hero ? 1 : 0)} img={img} aufMenue={aufMenue} />)}
    </Seite>
  );
}

function StartReihe({ titel, items, breit, ohneFortschritt, aufDruck, aufMenue, zeile, img }) {
  return <><Text style={st.reihenTitel}>{titel}</Text>{breit
    ? <BreitReihe zeile={zeile} items={items} img={img} onPress={aufDruck} onLang={aufMenue} ohneFortschritt={ohneFortschritt} />
    : <PosterReihe zeile={zeile} items={items} img={img} onPress={aufDruck} onLang={aufMenue} />}</>;
}

function LeerHinweis() {
  return (
    <View style={[st.center, { padding: M.rand }]}>
      <Text style={[st.h2, { marginBottom: 10, textAlign: "center" }]}>Noch nichts da</Text>
      <Text style={[st.gedaempft, { textAlign: "center" }]}>
        Die Bibliothek ist leer. Starte am Server oder in der Desktop-App{"\n"}
        einen Suchlauf, damit die Filme und Serien eingelesen werden.
      </Text>
    </View>
  );
}

/* ══ Raster-Seite (Filme / Serien / Meine Liste) ═════════════════════════ */

const SORTIERUNGEN = {
  titel: ["Titel A–Z", (a, b) => String(a.title).localeCompare(String(b.title), "de", { numeric: true })],
  neu: ["Neu hinzugefügt", (a, b) => (b.added_at || 0) - (a.added_at || 0)],
  note: ["Beste Bewertung", (a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0)],
  jahr: ["Neueste zuerst", (a, b) => (b.year || 0) - (a.year || 0)],
};
/** Bleibt beim Hin- und Herwechseln zwischen Seiten erhalten. */
const rasterWahl = new Map();

export function RasterSeite({ titel, items, img, aufTitel, aufMenue, leerText }) {
  const [breite, messen] = useBreite();
  const ziehen = useZiehen();
  const [wahl, setWahl] = useState(() => rasterWahl.get(titel) || { sort: titel === "Meine Liste" ? "liste" : "titel", genre: "" });
  const [dialog, setDialog] = useState(null);
  useDialog(!!dialog, () => setDialog(null));
  const spalten = spaltenZahl(breite);
  const aendern = (teil) => { const neu = { ...wahl, ...teil }; rasterWahl.set(titel, neu); setWahl(neu); setDialog(null); };

  const genres = useMemo(() => [...new Set((items || []).flatMap((x) => parseGenres(x.genres)))].sort((a, b) => a.localeCompare(b, "de")), [items]);
  const genre = genres.includes(wahl.genre) ? wahl.genre : "";
  const sichtbar = useMemo(() => {
    const l = (items || []).filter((x) => !genre || parseGenres(x.genres).includes(genre));
    const [, vergleich] = SORTIERUNGEN[wahl.sort] || [];
    return vergleich ? [...l].sort(vergleich) : l;
  }, [items, genre, wahl.sort]);

  if (!items) return <Laden />;

  const kopf = (
    <View style={{ paddingHorizontal: M.rand, paddingTop: gross ? 24 : 16, paddingBottom: 4 }}>
      <Text style={st.h1}>{titel}</Text>
      <Text style={st.gedaempft}>
        {sichtbar.length} {sichtbar.length === 1 ? "Eintrag" : "Einträge"}
      </Text>
      {/* Zeile −1: Beim Öffnen liegt die Auswahl der Fernbedienung weiter auf der
          ersten Kachel, ↑ führt zu Sortierung und Genre. */}
      {items.length > 1 && <FokusReihe zeile={-1}><View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
        <Knopf text={SORTIERUNGEN[wahl.sort]?.[0] ?? "Zuletzt gemerkt"} symbol="sort" spalte={0} onPress={() => setDialog("sort")} />
        {genres.length > 1 && <Knopf text={genre || "Alle Genres"} symbol="filter" spalte={1} onPress={() => setDialog("genre")} />}
      </View></FokusReihe>}
    </View>
  );
  const auswahl = dialog && (
    <Dialog titel={dialog === "sort" ? "Sortieren" : "Genre"} aufSchliessen={() => setDialog(null)}>
      {dialog === "sort"
        ? <DialogListe aktiv={wahl.sort} aufWahl={(sort) => aendern({ sort })} eintraege={[...(titel === "Meine Liste" ? [{ wert: "liste", text: "Zuletzt gemerkt" }] : []), ...Object.entries(SORTIERUNGEN).map(([wert, [text]]) => ({ wert, text }))]} />
        : <DialogListe aktiv={genre} aufWahl={(g) => aendern({ genre: g })} eintraege={[{ wert: "", text: "Alle Genres" }, ...genres.map((g) => ({ wert: g, text: g }))]} />}
    </Dialog>
  );
  const leer = (
    <View style={{ padding: M.rand * 2, alignItems: "center" }}>
      <Text style={[st.gedaempft, { textAlign: "center" }]}>{genre ? "Keine Titel in diesem Genre." : leerText || "Nichts vorhanden."}</Text>
    </View>
  );

  /* Am Handy zeichnet eine Liste nur, was gerade zu sehen ist: Bei mehreren
     hundert Postern öffnete sich die Seite sonst spürbar verzögert. Am Fernseher
     muss jede Kachel angemeldet sein, damit das Steuerkreuz sie erreicht. */
  if (!gross) return (
    <View style={{ flex: 1 }} onLayout={messen}>
      <FlatList
        key={spalten} data={sichtbar} numColumns={spalten} keyExtractor={(x) => `${x._t || ""}${x.id}`}
        ListHeaderComponent={<View style={{ marginHorizontal: -(M.rand - 4), marginBottom: 10 }}>{kopf}</View>} ListEmptyComponent={leer}
        contentContainerStyle={{ paddingHorizontal: M.rand - 4, paddingBottom: 44 }} columnWrapperStyle={{ gap: M.luecke - 4, marginBottom: M.luecke - 4 }}
        initialNumToRender={8} windowSize={7} showsVerticalScrollIndicator={false} refreshControl={ziehen}
        renderItem={({ item, index }) => <FokusReihe zeile={Math.floor(index / spalten)}><KartenAuftritt index={index < 12 ? index : index % spalten}><RasterKachel x={item} img={img} breite={kachelBreite(breite, spalten)} spalte={index % spalten} onPress={aufTitel} onLang={aufMenue} /></KartenAuftritt></FokusReihe>}
      />
      {auswahl}
    </View>
  );

  return (
    <Seite>
      <View onLayout={messen}>
        {kopf}
        {sichtbar.length === 0 ? leer : (
          <View style={{ paddingTop: 10 }}>
            {inZeilen(sichtbar, spalten).map((zeile, r) => (
              <RasterZeile key={r} items={zeile} zeile={r} breite={breite} spalten={spalten} img={img} onPress={aufTitel} onLang={aufMenue} />
            ))}
          </View>
        )}
      </View>
      {auswahl}
    </Seite>
  );
}

/* ══ Detailseiten: gemeinsamer Anhang ════════════════════════════════════ */

const freigabe = (cert) => (cert ? (/^\d+$/.test(String(cert)) ? `FSK ${cert}` : String(cert)) : null);

/** Besetzung und ähnliche Titel aus der eigenen Mediathek — wie im Web. */
function Anhang({ api, art, titel, lib, img, aufTitel, zeile }) {
  const [besetzung, setBesetzung] = useState([]);
  const tmdb = titel.tmdb_id;
  useEffect(() => {
    if (!tmdb) return;
    let aktiv = true;
    // Im Kinderprofil lehnt der Server das ab — dann bleibt der Bereich einfach weg.
    api("/api/invoke/tmdb_extras", { method: "POST", body: { mediaType: art === "show" ? "tv" : "movie", tmdbId: tmdb } })
      .then((r) => { if (aktiv) setBesetzung(Array.isArray(r?.result?.cast) ? r.result.cast : []); }).catch(() => {});
    return () => { aktiv = false; };
  }, [api, art, tmdb]);

  const aehnlich = useMemo(() => similarTitles(
    { id: titel.id, genres: parseGenres(titel.genres) },
    (art === "show" ? lib?.shows : lib?.movies) || [],
    (x) => parseGenres(x.genres),
  ).map((x) => ({ ...x, _t: art })), [titel.id, titel.genres, art, lib]);

  const bild = gross ? 76 : 64;
  return (
    <>
      {besetzung.length > 0 && <>
        <Text accessibilityRole="header" style={st.reihenTitel}>Besetzung</Text>
        {/* Reine Anzeige: Am Fernseher stehen so viele Köpfe da, wie nebeneinander passen. */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: M.rand, gap: 12 }}>
          {besetzung.map((p, i) => (
            <View key={`${p.name}${i}`} style={{ width: bild + 18, alignItems: "center" }}>
              {p.profilePath
                ? <Image source={{ uri: img(p.profilePath, "w185") }} style={{ width: bild, height: bild, borderRadius: bild / 2, backgroundColor: C.surface }} />
                : <View style={{ width: bild, height: bild, borderRadius: bild / 2, backgroundColor: C.surface2, alignItems: "center", justifyContent: "center" }}><Text style={{ color: C.muted, fontSize: 22, fontWeight: "700" }}>{(p.name || "?")[0]}</Text></View>}
              <Text numberOfLines={2} style={{ color: C.text, fontSize: M.klein, fontWeight: "600", textAlign: "center", marginTop: 6 }}>{p.name}</Text>
              {!!p.character && <Text numberOfLines={1} style={{ color: C.muted, fontSize: M.klein - 1, textAlign: "center" }}>{p.character}</Text>}
            </View>
          ))}
        </ScrollView>
      </>}
      {aehnlich.length >= 3 && <>
        <Text accessibilityRole="header" style={st.reihenTitel}>{art === "show" ? "Ähnliche Serien" : "Ähnliche Filme"}</Text>
        <PosterReihe zeile={zeile} items={aehnlich} img={img} onPress={aufTitel} />
      </>}
    </>
  );
}

/* ══ Detailseite Serie ═══════════════════════════════════════════════════ */

const EXTRA_ARTEN = { special: "Special", blooper: "Pannen", behind: "Hinter den Kulissen", deleted: "Gelöschte Szenen", featurette: "Featurette", interview: "Interview", trailer: "Trailer", sonstiges: "Bonus" };

export function SerienSeite({ api, img, id, lib, startStaffel, server, profil, aufTitel, aufAbspielen, aufZurueck }) {
  const [daten, setDaten] = useState(null);
  const [fehler, setFehler] = useState("");
  const [fortschritt, setFortschritt] = useState([]);
  const [favorit, setFavorit] = useState(false);
  const [staffel, setStaffel] = useState(startStaffel ?? null);
  const [dialog, setDialog] = useState(null);   // null | "staffel" | "trailer" | "gesehen"
  const [extras, setExtras] = useState([]);
  /* Punkt 3: "Filme" ist ein eigener Bereich NEBEN den Staffeln — kein
     Staffelwert, sonst müsste jede Rechnung auf `staffel` plötzlich auch
     Nicht-Zahlen vertragen. Dasselbe gilt für das Bonusmaterial. */
  const [bereich, setBereich] = useState("folgen");   // folgen | filme | bonus
  const filmeAn = bereich === "filme";

  /* Staffel erst bestimmen, wenn Folgen, Fortschritt und Merkzettel da sind —
     sonst blitzt kurz Staffel 1 auf. Gemeldet: "sollte gespeichert werden, dass
     man bei Staffel 3 war, nicht bei Staffel 1". Regeln: shared/seasons.js */
  const laden = useCallback(() => {
    setFehler("");
    Promise.all([
      api(`/api/shows/${id}`),
      api("/api/progress").catch(() => []),
      staffelLaden(server, profil, id),
    ]).then(([d, p, gemerkt]) => {
      if (!d?.show || !Array.isArray(d.seasons)) throw new Error("Der Server hat keine Daten zu dieser Serie geliefert.");
      const liste = Array.isArray(p) ? p : [], map = new Map(liste.filter((x) => x.mediaType === "episode").map((x) => [x.refId, x]));
      setFortschritt(liste);
      setStaffel((alt) => alt ?? initialSeason({ seasons: d.seasons, progressOf: (e) => map.get(e), remembered: gemerkt, explicit: startStaffel ?? null }));
      setDaten(d);
    }).catch((e) => setFehler(e.message || "Die Serie konnte nicht geladen werden."));
    api("/api/favorites")
      .then((f) => setFavorit(!!(Array.isArray(f) && f.find((x) => x.mediaType === "show" && x.refId === +id))))
      .catch(() => {});
    api("/api/invoke/show_extras", { method: "POST", body: { showId: +id } }).then((r) => setExtras(Array.isArray(r?.result) ? r.result : [])).catch(() => {});
  }, [api, id, server, profil, startStaffel]);
  useEffect(laden, [laden]);

  useDialog(!!dialog, () => setDialog(null));

  const fMap = useMemo(
    () => new Map(fortschritt.filter((x) => x.mediaType === "episode").map((x) => [x.refId, x])),
    [fortschritt],
  );

  /* Zurück vom Player: neuer Stand, und wer beim Durchschauen in die nächste Staffel
     gerutscht ist, soll sie hier auch sehen. */
  const standLaden = useCallback(async () => {
    const p = await api("/api/progress").catch(() => null);
    if (!Array.isArray(p)) return;
    setFortschritt(p);
    if (!daten) return;
    const neu = new Map(p.filter((x) => x.mediaType === "episode").map((x) => [x.refId, x]));
    const vorher = latestEpisode(daten.seasons, (e) => fMap.get(e)), jetzt = latestEpisode(daten.seasons, (e) => neu.get(e));
    if (jetzt && jetzt.episode.id !== vorher?.episode.id) { setStaffel(jetzt.episode.season); setBereich("folgen"); }
  }, [api, daten, fMap]);
  useWiederSichtbar(standLaden);

  if (fehler && !daten) return <LadeFehler text={fehler} nochmal={laden} zurueck={aufZurueck} />;
  if (!daten) return <Laden />;
  const { show, seasons } = daten;
  const filme = daten.movies ?? [];
  const hatSpecials = seasons.some((s) => s.season === 0);
  // Specials (Staffel 0) sind keine eigene Staffel — sie bekommen einen
  // eigenen Reiter und dürfen die Staffelzahl nicht mitzählen.
  const echteStaffeln = seasons.filter((s) => s.season > 0);
  const aktuelle =
    staffel != null && seasons.some((s) => s.season === staffel)
      ? staffel
      : (seasons.find((s) => s.season > 0) ?? seasons[0])?.season;
  const folgen = seasons.find((s) => s.season === aktuelle)?.episodes ?? [];
  const alleFolgen = seasons.flatMap((s) => s.episodes);
  const naechste = nextEpisode(seasons, (e) => fMap.get(e));
  const angefangen = alleFolgen.some((e) => { const f = fMap.get(e.id); return f?.watched || f?.position > 0; });
  const istGesehen = (e) => !!fMap.get(e.id)?.watched;
  const staffelGesehen = folgen.length > 0 && folgen.every(istGesehen);
  const gesehenZahl = alleFolgen.filter(istGesehen).length;

  const waehleStaffel = (w) => { setStaffel(w); setBereich("folgen"); setDialog(null); void staffelMerken(server, profil, id, w); };
  const spiele = (e) =>
    aufAbspielen({
      type: "episode", id: e.id, title: show.title, showId: id,
      subtitle: `${se(e.season, e.episode)}${e.title ? " · " + e.title : ""}`,
      nextEp: folgenNach(alleFolgen, e.id), prevEp: folgenVor(alleFolgen, e.id),
    });

  const favUm = () =>
    api("/api/favorites", { method: "POST", body: { mediaType: "show", refId: +id } })
      .then((r) => setFavorit(!!r.favorite))
      .catch(() => {});
  const gesehenSetzen = (body) =>
    api("/api/watched", { method: "POST", body })
      .then(() => api("/api/progress").then((p) => setFortschritt(Array.isArray(p) ? p : [])))
      .catch(() => {});
  const gesehenUm = (e, wert) => gesehenSetzen({ mediaType: "episode", refId: e.id, watched: wert });
  const staffelName = aktuelle === 0 ? "Specials" : `Staffel ${aktuelle}`;
  const gesehenWahl = {
    staffel: () => gesehenSetzen({ mediaType: "season", refId: +id, season: aktuelle, watched: !staffelGesehen }),
    alleAn: () => gesehenSetzen({ mediaType: "show", refId: +id, watched: true }),
    alleAus: () => gesehenSetzen({ mediaType: "show", refId: +id, watched: false }),
  };

  return (
    <Seite>
      <BackdropKopf uri={show.backdrop ? img(show.backdrop, "w1280") : null} />

      <View style={{ paddingHorizontal: M.rand, marginTop: -10 }}>
        <Text style={st.h1}>{show.title}</Text>
        <Text style={[st.gedaempft, { marginTop: 4, marginBottom: 10 }]}>
          {[
            show.year,
            show.rating ? `★ ${Number(show.rating).toFixed(1)}` : null,
            `${echteStaffeln.length} Staffel${echteStaffeln.length === 1 ? "" : "n"}`,
            gesehenZahl ? `${gesehenZahl} von ${alleFolgen.length} Folgen gesehen` : `${alleFolgen.length} Folgen`,
            freigabe(show.cert),
            ...parseGenres(show.genres).slice(0, 3),
          ].filter(Boolean).join("   ·   ")}
        </Text>
        <Beschreibung text={show.overview} style={[st.fliess, { marginBottom: 12, maxWidth: gross ? 650 : undefined }]} />

        <FokusReihe zeile={0}>
          <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
            {!!naechste && (
              <Knopf
                text={`${angefangen ? "Weiter mit" : "Starten mit"} ${se(naechste.season, naechste.episode)}`}
                symbol="▶" haupt spalte={0}
                onPress={() => spiele(naechste)}
              />
            )}
            <Knopf
              text={favorit ? "In meiner Liste" : "Zu meiner Liste"}
              symbol={favorit ? "♥" : "♡"} gemerkt={favorit}
              spalte={1}
              onPress={favUm}
            />
            {echteStaffeln.length > 1 && (
              <Knopf
                text={bereich !== "folgen" || aktuelle === 0 ? "Staffeln" : `Staffel ${aktuelle}`}
                symbol="▾" spalte={2}
                onPress={() => setDialog("staffel")}
              />
            )}
            {/* Punkt 3: Specials und Filme als eigene Reiter */}
            {hatSpecials && (
              <Knopf
                text="Specials"
                symbol="★" spalte={3}
                onPress={() => waehleStaffel(0)}
              />
            )}
            {filme.length > 0 && (
              <Knopf
                text={`Filme (${filme.length})`}
                symbol="▣" spalte={4}
                onPress={() => setBereich("filme")}
              />
            )}
            {extras.length > 0 && <Knopf text={`Bonus (${extras.length})`} symbol="star" spalte={5} onPress={() => setBereich("bonus")} />}
            {!!show.tmdb_id && <Knopf text="Trailer" symbol="trailer" spalte={6} onPress={() => setDialog("trailer")} />}
            {alleFolgen.length > 0 && <Knopf text="Gesehen …" symbol="✓" spalte={7} onPress={() => setDialog("gesehen")} />}
            {/* Feste Spaltennummern mit Lücken — das Fokus-System kommt damit
                zurecht (bei nur einer Staffel fehlt Spalte 2 schon immer). */}
            <Knopf text="Zurück" symbol="←" spalte={8} onPress={aufZurueck} />
          </View>
        </FokusReihe>

        <Text style={[st.h2, { marginTop: gross ? 20 : 16, marginBottom: 10 }]}>
          {bereich === "bonus"
            ? `Bonusmaterial · ${extras.length}`
            : filmeAn
            ? `Filme zu dieser Serie · ${filme.length}`
            : aktuelle === 0
              ? `Specials · ${folgen.length} Folgen`
              : `Staffel ${aktuelle} · ${folgen.length} Folgen`}
        </Text>
      </View>

      {/* Reiter „Filme": Kinofilme dieser Serie (Punkt 3) */}
      {filmeAn && (
        <View style={{ paddingHorizontal: M.rand }}>
          {filme.map((mv, i) => (
            <FokusReihe key={mv.id} zeile={i + 1}>
              <FKnopf
                spalte={0}
                onPress={() => aufAbspielen({ type: "movie", id: mv.id, title: mv.title, subtitle: "" })}
                style={[
                  st.kachel,
                  { flexDirection: "row", gap: 14, padding: 8, marginBottom: 8, alignItems: "center" },
                ]}
                fokusStil={st.fokus}
              >
                {mv.poster ? (
                  <Image
                    source={{ uri: img(mv.poster, "w300") }}
                    style={{ width: gross ? 100 : 70, height: gross ? 150 : 105, borderRadius: 8, backgroundColor: C.surface }}
                  />
                ) : (
                  <View style={{ width: gross ? 100 : 70, height: gross ? 150 : 105, borderRadius: 8, backgroundColor: C.surface }} />
                )}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: C.text, fontWeight: "700", fontSize: gross ? 14 : 12 }}>
                    {mv.title}
                    {mv.year ? `  (${mv.year})` : ""}
                  </Text>
                  {!!mv.overview && (
                    <Text numberOfLines={3} style={[st.gedaempft, { marginTop: 3 }]}>{mv.overview}</Text>
                  )}
                  {mv.duration > 0 && (
                    <Text style={[st.gedaempft, { marginTop: 3, fontSize: M.klein }]}>{fmtZeit(mv.duration)}</Text>
                  )}
                </View>
              </FKnopf>
            </FokusReihe>
          ))}
        </View>
      )}

      {/* Bonusmaterial: Pannen, Hinter den Kulissen … — wie im Web */}
      {bereich === "bonus" && (
        <View style={{ paddingHorizontal: M.rand }}>
          {extras.map((x, i) => (
            <FokusReihe key={x.id} zeile={i + 1}>
              <FKnopf spalte={0} onPress={() => aufAbspielen({ type: "extra", id: x.id, title: show.title, subtitle: x.titel })}
                style={[st.karte, { padding: 14, marginBottom: 8, borderWidth: 2 }]} fokusStil={st.fokus}>
                <Text style={st.knopfText}>{x.titel}</Text>
                <Text style={[st.gedaempft, { marginTop: 3 }]}>{[EXTRA_ARTEN[x.art] ?? x.art, x.staffel ? `Staffel ${x.staffel}` : null, x.notiz].filter(Boolean).join(" · ")}</Text>
              </FKnopf>
            </FokusReihe>
          ))}
        </View>
      )}

      {/* Bewusst NICHT nur ausgeblendet: beide Listen melden ihre Knöpfe beim
          Fokus-System unter denselben Zeilen/Spalten an. Lägen sie gleichzeitig
          im Baum, würde die Fernbedienung auf unsichtbare Einträge springen. */}
      {bereich === "folgen" && (
      <View style={{ paddingHorizontal: M.rand }}>
        {folgen.map((e, i) => {
          const f = fMap.get(e.id);
          const anteil = f?.duration > 0 ? Math.min(1, f.position / f.duration) : 0;
          return (
            <FokusReihe key={e.id} zeile={i + 1}>
              <FKnopf
                spalte={0}
                onPress={() => spiele(e)}
                onLang={() => gesehenUm(e, !f?.watched)}
                style={[
                  st.kachel,
                  { flexDirection: "row", gap: 14, padding: 8, marginBottom: 8, alignItems: "center" },
                ]}
                fokusStil={st.fokus}
              >
                <Auftritt index={i} von="rechts" weg={gross ? 0 : 26}>
                  {e.still ? (
                    <Image
                      source={{ uri: img(e.still, "w300") }}
                      style={{ width: gross ? 150 : 108, height: gross ? 84 : 61, borderRadius: 8, backgroundColor: C.surface }}
                    />
                  ) : (
                    <View style={{ width: gross ? 150 : 108, height: gross ? 84 : 61, borderRadius: 8, backgroundColor: C.surface }} />
                  )}
                  {anteil > 0 && <Balken anteil={anteil} hinter={st.fortschrittBg} vorn={st.fortschrittFg} />}
                  {!!f?.watched && <View style={[st.abzeichenGesehen, { right: 4, bottom: undefined, top: 4 }]}><Plopp k="gesehen" gleich><Icon name="check" size={13} /></Plopp></View>}
                </Auftritt>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: C.text, fontWeight: "700", fontSize: gross ? 14 : 12 }}>
                    {se(e.season, e.episode)}{e.title ? " · " + e.title : ""}
                    {f?.watched ? "  ✓" : ""}
                  </Text>
                  <Beschreibung text={e.overview} zeilen={2} style={[st.gedaempft, { marginTop: 3 }]} />
                  {e.duration > 0 && (
                    <Text style={[st.gedaempft, { marginTop: 3, fontSize: M.klein }]}>
                      {fmtZeit(e.duration)}
                      {anteil > 0 && !f?.watched ? `  ·  noch ${fmtZeit(f.duration - f.position)}` : ""}
                    </Text>
                  )}
                </View>
              </FKnopf>
            </FokusReihe>
          );
        })}
        <Text style={[st.gedaempft, { fontSize: M.klein, marginTop: 6 }]}>
          Tipp: {gross ? "OK gedrückt halten markiert eine Folge" : "Eine Folge lange gedrückt halten markiert sie"} als gesehen.
        </Text>
      </View>
      )}

      <Anhang api={api} art="show" titel={show} lib={lib} img={img} aufTitel={aufTitel} zeile={5000} />

      {dialog === "staffel" && (
        <Dialog titel="Staffel wählen" aufSchliessen={() => setDialog(null)}>
          <DialogListe
            aktiv={aktuelle}
            aufWahl={waehleStaffel}
            eintraege={seasons.map((s) => {
              const gesehen = s.episodes.filter((e) => fMap.get(e.id)?.watched).length;
              return {
                wert: s.season,
                // Staffel 0 heißt überall „Specials" — „Staffel 0" versteht niemand.
                text: `${s.season === 0 ? "Specials" : `Staffel ${s.season}`} · ${s.episodes.length} Folgen`,
                zusatz: gesehen ? (gesehen === s.episodes.length ? "Alle gesehen" : `${gesehen} gesehen`) : null,
              };
            })}
          />
        </Dialog>
      )}
      {dialog === "gesehen" && (
        <Dialog titel="Gesehen" aufSchliessen={() => setDialog(null)}>
          <DialogListe
            aufWahl={(w) => { setDialog(null); void gesehenWahl[w](); }}
            eintraege={[
              bereich === "folgen" && { wert: "staffel", text: `${staffelName} als ${staffelGesehen ? "ungesehen" : "gesehen"} markieren` },
              gesehenZahl < alleFolgen.length && { wert: "alleAn", text: "Ganze Serie als gesehen markieren", zusatz: `${alleFolgen.length} Folgen` },
              gesehenZahl > 0 && { wert: "alleAus", text: "Ganze Serie als ungesehen markieren", zusatz: "Gemerkte Stellen gehen dabei verloren" },
            ].filter(Boolean)}
          />
        </Dialog>
      )}
      {dialog === "trailer" && <TrailerDialog api={api} art="tv" tmdbId={show.tmdb_id} aufSchliessen={() => setDialog(null)} />}
    </Seite>
  );
}

/* ══ Detailseite Film ════════════════════════════════════════════════════ */

export function FilmSeite({ api, img, id, lib, aufTitel, aufAbspielen, aufZurueck }) {
  const [mv, setMv] = useState(null);
  const [favoriten, setFavoriten] = useState([]);
  const [fortschritt, setFortschritt] = useState([]);
  const [fassungen, setFassungen] = useState([]);
  const [fehler, setFehler] = useState("");
  const [dialog, setDialog] = useState(null);   // null | "trailer" | "fassung"
  useDialog(!!dialog, () => setDialog(null));

  const standLaden = useCallback(() => {
    api("/api/favorites").then((f) => setFavoriten(Array.isArray(f) ? f : [])).catch(() => {});
    return api("/api/progress").then((p) => setFortschritt(Array.isArray(p) ? p : [])).catch(() => {});
  }, [api]);
  const laden = useCallback(() => {
    setFehler("");
    api(`/api/movies/${id}`).then(setMv).catch((e) => setFehler(e.message || "Der Film konnte nicht geladen werden."));
    api("/api/invoke/movie_versions", { method: "POST", body: { id: +id } }).then((r) => setFassungen(Array.isArray(r?.result) ? r.result : [])).catch(() => {});
    void standLaden();
  }, [api, id, standLaden]);
  useEffect(laden, [laden]);
  useWiederSichtbar(standLaden);

  if (fehler && !mv) return <LadeFehler text={fehler} nochmal={laden} zurueck={aufZurueck} />;
  if (!mv) return <Laden />;

  /* Derselbe Film in 4K und 1080p sind zwei Dateien mit eigenen Nummern. Merkliste und
     Fortschritt gelten für alle; weitergespielt wird die zuletzt benutzte Fassung. */
  const alle = { id: +id, versionIds: fassungen.map((v) => v.id) };
  const staende = fortschritt.filter((x) => x.mediaType === "movie" && isMovieVersion(alle, x.refId));
  const gesehen = staende.some((x) => x.watched);
  const zuletzt = [...staende].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).find((x) => x.position > 0) || null;
  const anteil = !gesehen && zuletzt?.duration > 0 ? Math.min(1, zuletzt.position / zuletzt.duration) : 0;
  const vorgemerkt = favoriten.find((x) => x.mediaType === "movie" && isMovieVersion(alle, x.refId));
  const namen = versionLabels(fassungen);

  const spiele = (nr) => aufAbspielen({ type: "movie", id: nr, title: mv.title, subtitle: "" });
  const favUm = () =>
    api("/api/favorites", { method: "POST", body: { mediaType: "movie", refId: vorgemerkt?.refId ?? +id } })
      .then(standLaden).catch(() => {});
  const gesehenUm = () =>
    // „Ungesehen" muss alle Fassungen zurücksetzen, sonst bliebe das Häkchen stehen.
    Promise.all((gesehen ? staende.filter((x) => x.watched).map((x) => x.refId) : [+id])
      .map((refId) => api("/api/watched", { method: "POST", body: { mediaType: "movie", refId, watched: !gesehen } })))
      .then(standLaden).catch(() => {});

  return (
    <Seite>
      <BackdropKopf uri={mv.backdrop ? img(mv.backdrop, "w1280") : null} />
      <View style={{ paddingHorizontal: M.rand, marginTop: -10 }}>
        <Text style={st.h1}>{mv.title}</Text>
        <Text style={[st.gedaempft, { marginTop: 4, marginBottom: 10 }]}>
          {[
            mv.year,
            mv.rating ? `★ ${Number(mv.rating).toFixed(1)}` : null,
            mv.duration ? fmtZeit(mv.duration) : null,
            fassungen.length > 1 ? null : resolutionName(mv.width, mv.height),
            freigabe(mv.cert),
            ...parseGenres(mv.genres).slice(0, 3),
          ].filter(Boolean).join("   ·   ")}
        </Text>
        <Beschreibung text={mv.overview} zeilen={gross ? 6 : 5} style={[st.fliess, { marginBottom: 8, maxWidth: gross ? 900 : undefined }]} />
        {anteil > 0 && (
          <Text style={[st.gedaempft, { marginBottom: 14 }]}>
            Angesehen bis {fmtZeit(zuletzt.position)} · noch {fmtZeit(zuletzt.duration - zuletzt.position)}
          </Text>
        )}

        <FokusReihe zeile={0}>
          <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap", marginTop: 8 }}>
            <Knopf
              text={anteil > 0 ? "Fortsetzen" : "Abspielen"}
              symbol="▶" haupt spalte={0}
              onPress={() => spiele(anteil > 0 ? zuletzt.refId : mv.id)}
            />
            <Knopf
              text={vorgemerkt ? "In meiner Liste" : "Zu meiner Liste"}
              symbol={vorgemerkt ? "♥" : "♡"} gemerkt={!!vorgemerkt} spalte={1} onPress={favUm}
            />
            <Knopf
              text={gesehen ? "Als ungesehen" : "Als gesehen"}
              symbol={gesehen ? "↺" : "✓"} spalte={2} onPress={gesehenUm}
            />
            {fassungen.length > 1 && <Knopf text={`Fassung: ${namen.find((v) => v.id === (zuletzt?.refId ?? mv.id))?.label ?? namen[0].label}`} symbol="▾" spalte={3} onPress={() => setDialog("fassung")} />}
            {!!mv.tmdb_id && <Knopf text="Trailer" symbol="trailer" spalte={4} onPress={() => setDialog("trailer")} />}
            <Knopf text="Zurück" symbol="←" spalte={5} onPress={aufZurueck} />
          </View>
        </FokusReihe>
      </View>

      <Anhang api={api} art="movie" titel={mv} lib={lib} img={img} aufTitel={aufTitel} zeile={1} />

      {dialog === "fassung" && (
        <Dialog titel="Fassung abspielen" aufSchliessen={() => setDialog(null)}>
          <DialogListe
            aktiv={zuletzt?.refId ?? mv.id}
            aufWahl={(nr) => { setDialog(null); spiele(nr); }}
            eintraege={namen.map(({ id: nr, label }) => { const v = fassungen.find((x) => x.id === nr); return { wert: nr, text: label, zusatz: v.width && v.height ? `${v.width} × ${v.height}` : null }; })}
          />
          <Text style={[st.gedaempft, { marginTop: 10 }]}>Bei langsamem Internet ist die kleinere Datei meist die bessere Wahl.</Text>
        </Dialog>
      )}
      {dialog === "trailer" && <TrailerDialog api={api} art="movie" tmdbId={mv.tmdb_id} aufSchliessen={() => setDialog(null)} />}
    </Seite>
  );
}

/* ══ Profilauswahl ═══════════════════════════════════════════════════════ */

export { ProfilSeite } from "./ProfileScreen.js";

/* ══ Einstellungen ═══════════════════════════════════════════════════════ */

export function EinstellungenSeite({
  conn, base, serverInfo, version, aufUpdateSuchen,
  aufServerAendern, aufProfilWechseln, aufNeuEinlesen,
}) {
  const [werte, setWerte] = useState(null);
  const [offenerDialog, setOffenerDialog] = useState(null);   // { name, titel, ... }

  useEffect(() => { ladeEinstellungen().then(setWerte); }, []);
  useDialog(!!offenerDialog, () => setOffenerDialog(null));

  const [suchlauf, setSuchlauf] = useState({ laeuft: false, text: "" });
  const neuEinlesen = async () => {
    if (suchlauf.laeuft) return;
    setSuchlauf({ laeuft: true, text: "Suchlauf wird gestartet …" });
    try {
      await aufNeuEinlesen((text) => setSuchlauf({ laeuft: true, text }));
      setSuchlauf((alt) => ({ ...alt, laeuft: false }));
    } catch (e) {
      // Vorher stand hier „gestartet", auch wenn der Server abgelehnt hatte.
      setSuchlauf({ laeuft: false, text: e.message || "Der Suchlauf konnte nicht gestartet werden." });
    }
  };

  const setzen = async (name, wert) => {
    const neu = { ...werte, [name]: wert };
    setWerte(neu);
    await sichereEinstellungen(neu);
    setOffenerDialog(null);
  };

  if (!werte) return <Laden />;

  // Zeilennummern fortlaufend vergeben — jede Karte bekommt ihren Block
  let z = 0;

  return (
    <Seite>
      <View style={{ padding: M.rand, paddingTop: gross ? 24 : 16 }}>
        <Text style={[st.h1, { marginBottom: 4 }]}>Einstellungen</Text>
        <Text style={[st.gedaempft, { marginBottom: gross ? 26 : 18 }]}>
          GHGFlix{version ? ` · App-Version ${version}` : ""}
        </Text>

        <View style={[st.karte, { marginBottom: 14 }]}>
          <Text style={[st.h2, { marginBottom: 8 }]}>Account & Profile</Text>
          <Text style={[st.gedaempft,{marginBottom:12}]}>Profilbilder, Kinderfreigaben, PIN, Account-Passwort und Abmeldung findest du direkt beim Profil.</Text>
          <FokusReihe zeile={z++}><Knopf text="Account & Profile öffnen" symbol="👤" spalte={0} onPress={aufProfilWechseln}/></FokusReihe>
        </View>
        {/* ── App-Aktualisierung ─────────────────────────────────────── */}
        <UpdateKarte zeile={z++} aufSuchen={aufUpdateSuchen} />

        {/* ── Server ────────────────────────────────────────────────── */}
        <View style={[st.karte, { marginBottom: 14 }]}>
          <Text style={[st.h2, { marginBottom: 10 }]}>Server</Text>
          <Zeile name="Adresse" wert={base || "nicht verbunden"} />
          <Zeile name="Version" wert={serverInfo?.version || "unbekannt"} />
          <Zeile name="Anmeldung" wert={conn?.token ? "angemeldet" : serverInfo?.auth ? "Passwort nötig" : "kein Passwort"} />
          <View style={{ height: 14 }} />
          <FokusReihe zeile={z++}>
            <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
              <Knopf text="Server wechseln" symbol="⟳" spalte={0} onPress={aufServerAendern} />
              {/* Nur der Serverbesitzer darf einen Suchlauf starten. */}
              {!!aufNeuEinlesen && <Knopf text="Bibliothek neu einlesen" symbol="⟳" spalte={1} onPress={neuEinlesen} />}
            </View>
          </FokusReihe>
          {!!suchlauf.text && <Text accessibilityLiveRegion="polite" style={[st.gedaempft, { marginTop: 10 }]}>{suchlauf.text}</Text>}
        </View>

        {/* ── Design ────────────────────────────────────────────────── */}
        <DesignEinstellungen zeile={(z += 40) - 40} design={werte.design} aufDesign={(design) => {
          // Funktionsform: Beim Ziehen am Farbwähler kommen Änderungen schneller als neu gezeichnet wird.
          setWerte((alt) => { const neu = { ...alt, design }; void sichereEinstellungen(neu); return neu; });
        }} />

        {/* ── Alle einstellbaren Werte ──────────────────────────────── */}
        {FELDER.map((gruppe) => (
          <View key={gruppe.gruppe} style={[st.karte, { marginBottom: 14 }]}>
            <Text style={[st.h2, { marginBottom: 12 }]}>{gruppe.gruppe}</Text>
            {gruppe.eintraege.filter(f => gruppe.gruppe !== "Untertitel" || ["utAn", "utSprache"].includes(f.name)).map((f) => {
              const zeile = z++;
              const zeige = f.anzeige || ((v) => String(v) + (f.einheit ? " " + f.einheit : ""));
              return (
                <FokusReihe key={f.name} zeile={zeile}>
                  <FKnopf
                    spalte={0}
                    onPress={() => setOffenerDialog(f)}
                    style={[
                      st.kachel,
                      { flexDirection: "row", alignItems: "center", padding: 10, marginBottom: 4 },
                    ]}
                    fokusStil={st.fokus}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ color: C.text, fontSize: gross ? 15.5 : 13, fontWeight: "700" }}>
                        {f.titel}
                      </Text>
                      {!!f.hinweis && (
                        <Text style={[st.gedaempft, { fontSize: M.klein, marginTop: 2 }]}>{f.hinweis}</Text>
                      )}
                    </View>
                    <Text style={{ color: C.redHell, fontSize: gross ? 15 : 12.5, fontWeight: "700", marginLeft: 12, maxWidth: "45%", textAlign: "right" }}>
                      {zeige(werte[f.name])}  ▾
                    </Text>
                  </FKnopf>
                </FokusReihe>
              );
            })}
            {gruppe.gruppe === "Untertitel" && (() => {
              const row = z; z += 14;
              return <NativeSubtitleEditor area="inhalt" startRow={row} value={legacySubtitle(werte)} onChange={patch => {
                const neu = { ...werte, subtitleStyle: normalizeSubtitle({ ...legacySubtitle(werte), ...patch }) }; setWerte(neu); sichereEinstellungen(neu);
              }}/>;
            })()}
            {gruppe.gruppe === "Bedienung" && !istTV && (() => {
              const row = z; z += GESTURE_FIELDS.length + 1;
              return <NativePreferenceFields area="inhalt" startRow={row} fields={GESTURE_FIELDS} values={normalizeGestures(werte.gestures)} systemVolume={playerDevice.systemVolumeAvailable} onChange={patch => {
                const neu = { ...werte, gestures: normalizeGestures({ ...normalizeGestures(werte.gestures), ...patch }) }; setWerte(neu); sichereEinstellungen(neu);
              }}/>;
            })()}
          </View>
        ))}

        {/* ── Bedienung ─────────────────────────────────────────────── */}
        <View style={[st.karte, { marginBottom: 14 }]}>
          <Text style={[st.h2, { marginBottom: 10 }]}>{gross ? "Tasten der Fernbedienung" : "So geht’s"}</Text>
          {(gross ? [
            ["Steuerkreuz", "Auswahl bewegen — das Gewählte ist weiß umrandet"],
            ["OK", "Auswahl bestätigen"],
            ["OK gedrückt halten", "Menü zum Titel, Folge als gesehen markieren"],
            ["Zurück", "eine Ebene zurück"],
            ["⏯ / ⏪ / ⏩", "im Player: Pause, zurück, vor"],
            ["← / →  im Player", "auf dem Fortschrittsbalken springen"],
            ["⏭", "nächste Folge"],
            ["ℹ", "Infos zum laufenden Titel"],
          ] : [
            ["Lange drücken", "auf eine Karte: Liste, gesehen, aus „Weiterschauen“ entfernen"],
            ["Nach unten ziehen", "lädt die Mediathek neu"],
            ["Doppelt tippen", "im Player links oder rechts: springen"],
            ["Gedrückt halten", "im Player: schneller abspielen"],
            ["Hoch / runter wischen", "im Player: Helligkeit und Lautstärke"],
          ]).map(([a, b]) => (
            <View key={a} style={{ flexDirection: "row", marginBottom: 7 }}>
              <Text style={{ color: C.text, fontSize: gross ? 14 : 12, fontWeight: "700", width: gross ? 190 : 140 }}>
                {a}
              </Text>
              <Text style={[st.gedaempft, { flex: 1 }]}>{b}</Text>
            </View>
          ))}
        </View>

        <View style={{ alignItems: "center", gap: 6, marginTop: 12 }}>
          <Wortmarke mitte />
          <Text style={[st.gedaempft, { fontSize: M.klein }]}>ZickZack Edition{version ? ` · Version ${version}` : ""}</Text>
        </View>
      </View>

      {/* ── Auswahl-Dialog ────────────────────────────────────────────── */}
      {offenerDialog && (
        <Dialog titel={offenerDialog.titel}>
          {!!offenerDialog.hinweis && (
            <Text style={[st.gedaempft, { marginBottom: 12 }]}>{offenerDialog.hinweis}</Text>
          )}
          <DialogListe
            aktiv={werte[offenerDialog.name]}
            aufWahl={(v) => setzen(offenerDialog.name, v)}
            eintraege={[...new Set(offenerDialog.werte)].map((v) => ({
              wert: v,
              text: (offenerDialog.anzeige || ((x) => String(x) + (offenerDialog.einheit ? " " + offenerDialog.einheit : "")))(v),
            }))}
          />
        </Dialog>
      )}
    </Seite>
  );
}

function Zeile({ name, wert }) {
  return (
    <View style={{ flexDirection: "row", marginBottom: 6 }}>
      <Text style={{ color: C.muted, fontSize: gross ? 14 : 12, width: gross ? 150 : 110 }}>{name}</Text>
      <Text style={{ color: C.text, fontSize: gross ? 14 : 12, flex: 1 }} numberOfLines={2}>{wert}</Text>
    </View>
  );
}
