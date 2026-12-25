/**
 * Bausteine der Oberfläche: Kacheln, Reihen, Kopfbild, Knöpfe, Dialog.
 *
 * Alles hier ist mit der Fernbedienung bedienbar — jedes Element meldet sich
 * beim Fokus-Kern an und zeichnet seine Markierung selbst. Am Handy
 * funktioniert weiterhin der Fingertipp; beides schließt sich nicht aus.
 */
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Image, RefreshControl, ScrollView, Text, TextInput, View, useWindowDimensions } from "react-native";
import { isRecentlyAdded } from "../../shared/movies.js";
import { useAuffrischen } from "./ebenen.js";
import { FKnopf, FokusReihe, FokusOverlay, useFokusElement, useFokusSystem } from "./fokus.js";
import { playerDevice } from "./player-device.js";
import { C, D, M, akzent, gross, st } from "./stile.js";
import { qrErzeugen } from "./qr.js";
import { Icon } from "./Icons.js";
import { Auftritt, Balken, Drift, Funken, KartenAuftritt, Plopp } from "./bewegung.js";

/* ══ Kleinkram ═══════════════════════════════════════════════════════════ */

export const fmtZeit = (s) => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h
    ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}`
    : `${m}:${String(x).padStart(2, "0")}`;
};

export const se = (s, e) => `S${String(s).padStart(2, "0")}E${String(e).padStart(2, "0")}`;

/** Genres kommen je nach Quelle als JSON-Liste oder als "Action, Drama". */
export function parseGenres(g) {
  if (!g) return [];
  if (Array.isArray(g)) return g;
  const s = String(g).trim();
  if (s.startsWith("[")) {
    try { return JSON.parse(s); } catch { return []; }
  }
  return s.split(",").map((x) => x.trim()).filter(Boolean);
}

export function Laden({ text }) {
  return (
    <View style={st.center}>
      <ActivityIndicator color={C.red} size="large" />
      {!!text && <Text style={[st.gedaempft, { marginTop: 14 }]}>{text}</Text>}
    </View>
  );
}

/* ══ Seitengerüst ════════════════════════════════════════════════════════ */

/** Nach unten ziehen lädt neu (nur Handy, nur auf den Hauptseiten). */
export function useZiehen() {
  const a = useAuffrischen();
  if (!a || gross) return undefined;
  return <RefreshControl refreshing={a.laeuft} onRefresh={a.starten} tintColor={C.red} colors={[C.red]} progressBackgroundColor={C.surface2} />;
}

/** Eine ScrollView, die dem Fokus-System ihre Bewegung meldet. */
export function Seite({ children, ziehen, ...rest }) {
  const sys = useFokusSystem();
  return (
    <ScrollView
      ref={(r) => sys?.setzeScrollRef?.(r)}
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingBottom: gross ? 70 : 44 }}
      onLayout={(e) => sys?.merkeSichtHoehe?.(e.nativeEvent.layout.height)}
      onScroll={(e) => sys?.merkeScrollY?.(e.nativeEvent.contentOffset.y)}
      scrollEventThrottle={16}
      showsVerticalScrollIndicator={false}
      // Sonst schließt der erste Tipp bei offener Tastatur nur die Tastatur.
      keyboardShouldPersistTaps="handled"
      refreshControl={ziehen}
      {...rest}
    >
      {children}
    </ScrollView>
  );
}

/** Laden fehlgeschlagen: sagen, was los ist, und einen Weg weiter anbieten.
 *  Vorher drehte sich hier für immer der Ladekreis. */
export function LadeFehler({ text, nochmal, zurueck }) {
  return (
    <View style={[st.center, { padding: M.rand, gap: 16 }]}>
      <Text accessibilityRole="alert" style={[st.h2, { textAlign: "center" }]}>Das hat nicht geklappt</Text>
      <Text style={[st.gedaempft, { textAlign: "center" }]}>{text}</Text>
      <FokusReihe zeile={0}><View style={{ flexDirection: "row", gap: 10 }}>
        <Knopf text="Erneut versuchen" symbol="⟳" haupt spalte={0} onPress={nochmal} />
        {!!zurueck && <Knopf text="Zurück" symbol="←" spalte={1} onPress={zurueck} />}
      </View></FokusReihe>
    </View>
  );
}

/** Beschreibung: gekürzt, am Handy per Tipp ganz lesbar. */
export function Beschreibung({ text, zeilen = 3, style }) {
  const [offen, setOffen] = useState(false);
  if (!text) return null;
  return <Text numberOfLines={offen ? undefined : zeilen} onPress={gross ? undefined : () => setOffen((o) => !o)} accessibilityHint={gross ? undefined : "Tippen zeigt den ganzen Text"} style={style}>{text}</Text>;
}

/* ══ Verlauf ohne Zusatzmodul ════════════════════════════════════════════
 * Gestapelte Streifen zunehmender Deckkraft ergeben einen weichen Übergang.
 * Das spart expo-linear-gradient — und jedes native Modul weniger ist eines,
 * das beim Start nicht fehlen kann (siehe BERICHT.md, Nachtrag 9).
 */
export function Verlauf({ hoehe = 170, farbe = C.bg, von = "unten" }) {
  const stufen = 48;
  return (
    <>
      {Array.from({ length: stufen }, (_, i) => {
        const anteil = (i + 1) / stufen;
        const h = hoehe / stufen;
        const pos = von === "unten" ? { bottom: (stufen - 1 - i) * h } : { top: (stufen - 1 - i) * h };
        return (
          <View
            key={i}
            pointerEvents="none"
            style={{
              position: "absolute", left: 0, right: 0, height: h,
              backgroundColor: farbe, opacity: Math.pow(anteil, 1.5), ...pos,
            }}
          />
        );
      })}
    </>
  );
}

/* ══ Knöpfe ══════════════════════════════════════════════════════════════ */

/** @param {boolean} [gemerkt]  Merker-Knopf: Beim Einschalten springt das Symbol und es sprüht Funken. */
export function Knopf({ text, symbol, haupt, zeile, spalte, onPress, bereich, style, gemerkt }) {
  const war = useRef(gemerkt), getippt = useRef(0), [funken, setFunken] = useState(0);
  useEffect(() => {
    // Nur nach einem Tipp hier, nicht wenn die Merkliste gerade erst geladen ist.
    if (gemerkt && war.current === false && Date.now() - getippt.current < 4000) setFunken((n) => n + 1);
    war.current = gemerkt;
  }, [gemerkt]);
  return (
    <FKnopf
      zeile={zeile}
      spalte={spalte}
      bereich={bereich}
      onPress={gemerkt === undefined ? onPress : (e) => { getippt.current = Date.now(); return onPress(e); }}
      hitSlop={gross ? 0 : 4}
      style={[st.knopf, haupt && st.knopfHaupt, style]}
      fokusStil={st.fokus}
    >
      {!!symbol && <Plopp k={`${symbol}${!!gemerkt}`}><Icon name={symbol} size={18} color={gemerkt ? C.redHell : "#fff"} /></Plopp>}
      <Text style={[st.knopfText, haupt && st.knopfTextHaupt]}>{text}</Text>
      {gemerkt !== undefined && <Funken nr={funken} />}
    </FKnopf>
  );
}

/* ══ Textfeld ════════════════════════════════════════════════════════════
 * Am Fernseher wird ein Textfeld nicht direkt getippt: Erst wählt man es mit
 * dem Steuerkreuz aus (weißer Rahmen), dann öffnet OK die Bildschirmtastatur.
 * Ohne diesen Zwischenschritt würde der Fokus-Anker (siehe fokus.js) sofort
 * zurückspringen und Tippen wäre unmöglich.
 */
export function FFeld({ zeile, spalte, bereich, wert, aufWert, platzhalter, style, onBlur, onFocus, onPressIn, onSubmitEditing, ...rest }) {
  const ref = useRef(null), ich = useRef({}).current;
  const sys = useFokusSystem();
  // Mit OK oder der Maus geöffnet — im Gegensatz zu Androids eigener Fokus-Suche (siehe fokus.js)
  const oeffnen = () => { if (sys?.aktiv) sys.feld.current = ich; };
  const offen = () => !!sys?.aktiv && sys.feld.current === ich;
  const schliessen = () => { if (sys?.feld.current === ich) sys.feld.current = null; sys?.ankerHolen(); };
  const an = useFokusElement({
    zeile, spalte, bereich,
    onPress: () => { oeffnen(); try { ref.current?.focus(); } catch {} },
  });
  // Mit den Pfeilen weitergegangen oder die Seite gewechselt: Die Tasten gehören wieder der App.
  useEffect(() => { if (!an && offen()) { ref.current?.blur(); schliessen(); } }, [an]);
  useEffect(() => () => { if (offen()) schliessen(); }, [sys]);
  return (
    <TextInput
      ref={ref}
      value={wert}
      onChangeText={aufWert}
      placeholder={platzhalter}
      placeholderTextColor={C.muted}
      onSubmitEditing={e => { onSubmitEditing?.(e); ref.current?.blur(); schliessen(); }}
      onPressIn={e => { oeffnen(); onPressIn?.(e); }}
      onFocus={e => {
        if (sys?.aktiv && !offen()) { sys.ankerHolen(); return; }
        if (offen()) void playerDevice.showKeyboard();
        onFocus?.(e);
      }}
      onBlur={e => { onBlur?.(e); schliessen(); }}
      style={[st.feld, an && st.feldFokus, style]}
      {...rest}
    />
  );
}

/* ══ Poster-Kachel ═══════════════════════════════════════════════════════ */

/** Wiedergabestand der Filme, einmal für alle Kacheln: { film(x) → Zeile | null } */
export const StandCtx = createContext(null);

/** Häkchen für gesehene, Balken für angefangene Filme — wie auf den Karten im Web. */
export function StandZeichen({ x }) {
  const stand = useContext(StandCtx);
  if (!stand || x._t !== "movie") return null;
  const p = stand.film(x);
  if (p?.watched) return <View accessibilityLabel="Gesehen" style={st.abzeichenGesehen}><Plopp k="gesehen" gleich><Icon name="check" size={gross ? 15 : 13} /></Plopp></View>;
  const anteil = p?.duration > 0 ? Math.min(1, p.position / p.duration) : 0;
  return anteil > 0.01 ? <Balken anteil={anteil} hinter={st.fortschrittBg} vorn={st.fortschrittFg} /> : null;
}

function PosterKachel({ x, img, onPress, onLang, spalte }) {
  const neu = isRecentlyAdded(x.added_at);
  const note = Number(x.rating) || 0;
  return (
    <FKnopf
      spalte={spalte}
      onPress={() => onPress(x)}
      onLang={onLang ? () => onLang(x) : undefined}
      style={[st.kachel, { width: M.posterB + 8 }]}
      fokusStil={st.kachelFokus}
    >
      <View>
        {x.poster ? (
          <Image source={{ uri: img(x.poster, "w342") }} style={st.poster} />
        ) : (
          <View style={[st.poster, st.center, { padding: 8 }]}>
            <Text numberOfLines={5} style={{ color: C.muted, fontSize: M.klein, textAlign: "center" }}>
              {x.title}
            </Text>
          </View>
        )}
        {neu && D.badges && (
          <View style={st.abzeichenNeu}>
            <Text style={st.abzeichenText}>NEU</Text>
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

/**
 * Fernseher: QR-Code links, Text und Knöpfe daneben. Untereinander passt es nicht auf einen
 * Schirm mit 540 Punkten Höhe, der Code war unten abgeschnitten und ließ sich nicht scannen.
 *
 * Gehört MIT seinem Knopf in eine <FokusReihe>: Die Seite rollt immer nur zur gewählten
 * Reihe, und unter dem letzten Knopf bekäme man den Code nie zu sehen.
 * @param {React.ReactNode} knoepfe  unten, auf Höhe der Unterkante des Codes
 */
export function QrNeben({ text, groesse = 240, knoepfe, children }) {
  return (
    <View style={{ flexDirection: "row", gap: 26 }}>
      <QrBild text={text} groesse={groesse} />
      <View style={{ flex: 1, minWidth: 0, justifyContent: "space-between", gap: 12 }}>
        <View style={{ gap: 10 }}>{children}</View>
        {knoepfe}
      </View>
    </View>
  );
}

/** Waagerechte Reihe mit Postern. */
export function PosterReihe({ zeile, items, img, onPress, onLang }) {
  const listeRef = useRef(null);
  if (!items?.length) return null;
  return (
    <FokusReihe zeile={zeile} listeRef={listeRef}>
      <FlatList
        ref={listeRef}
        horizontal
        data={items}
        keyExtractor={(x, i) => `${x._t || ""}${x.id ?? i}`}
        contentContainerStyle={{ paddingHorizontal: M.rand - 4, gap: M.luecke - 4 }}
        showsHorizontalScrollIndicator={false}
        removeClippedSubviews={false}
        initialNumToRender={Math.min(items.length, 20)}
        windowSize={5}
        renderItem={({ item, index }) => (
          <KartenAuftritt index={index}><PosterKachel x={item} img={img} onPress={onPress} onLang={onLang} spalte={index} /></KartenAuftritt>
        )}
        getItemLayout={(_, i) => ({
          length: M.posterB + 8 + M.luecke - 4,
          offset: (M.posterB + 8 + M.luecke - 4) * i,
          index: i,
        })}
      />
    </FokusReihe>
  );
}

/* ══ Breite Karte (Weiterschauen / Verlauf) ══════════════════════════════ */

function BreitKachel({ x, img, onPress, onLang, spalte, ohneFortschritt }) {
  const bild = x.still || x.mBackdrop || x.sBackdrop || x.backdrop || x.poster;
  const anteil = x.duration > 0 ? Math.min(1, x.position / x.duration) : 0;
  return (
    <FKnopf
      spalte={spalte}
      onPress={() => onPress(x)}
      onLang={onLang ? () => onLang(x) : undefined}
      style={[st.kachel, { width: M.breitB + 8 }]}
      fokusStil={st.kachelFokus}
    >
      <View>
        {bild ? (
          <Image source={{ uri: img(bild, "w500") }} style={st.breitBild} />
        ) : (
          <View style={[st.breitBild, st.center]}>
            <Text style={{ color: C.muted, fontSize: M.klein }}>kein Bild</Text>
          </View>
        )}
        <View style={st.spielPunkt}>
          <Icon name="play" size={gross ? 21 : 18} />
        </View>
        {!ohneFortschritt && anteil > 0 && (
          <Balken anteil={anteil} hinter={st.fortschrittBg} vorn={st.fortschrittFg} />
        )}
      </View>
      <Text numberOfLines={1} style={st.kachelTitel}>{x.title}</Text>
      <Text numberOfLines={1} style={st.kachelUnter}>
        {x.mediaType === "episode" && x.season != null ? se(x.season, x.episode) + "  " : ""}
        {!ohneFortschritt && x.duration > 0 ? fmtZeit(x.duration - x.position) + " übrig" : ""}
      </Text>
    </FKnopf>
  );
}

export function BreitReihe({ zeile, items, img, onPress, onLang, ohneFortschritt }) {
  const listeRef = useRef(null);
  if (!items?.length) return null;
  return (
    <FokusReihe zeile={zeile} listeRef={listeRef}>
      <FlatList
        ref={listeRef}
        horizontal
        data={items}
        keyExtractor={(x, i) => `${x.mediaType}${x.refId}${i}`}
        contentContainerStyle={{ paddingHorizontal: M.rand - 4, gap: M.luecke - 4 }}
        showsHorizontalScrollIndicator={false}
        removeClippedSubviews={false}
        initialNumToRender={Math.min(items.length, 20)}
        renderItem={({ item, index }) => (
          <KartenAuftritt index={index}><BreitKachel
            x={item} img={img} onPress={onPress} onLang={onLang}
            spalte={index} ohneFortschritt={ohneFortschritt}
          /></KartenAuftritt>
        )}
        getItemLayout={(_, i) => ({
          length: M.breitB + 8 + M.luecke - 4,
          offset: (M.breitB + 8 + M.luecke - 4) * i,
          index: i,
        })}
      />
    </FokusReihe>
  );
}

/* ══ Kopfbild ════════════════════════════════════════════════════════════ */

export function Hero({ x, img, zeile, aufAnsehen, aufInfos }) {
  if (!x) return null;
  const meta = [
    x._t === "show" ? "Serie" : "Film",
    x.year,
    x.rating ? `★ ${Number(x.rating).toFixed(1)}` : null,
    x._t === "show" && x.seasons ? `${x.seasons} Staffeln` : null,
    ...parseGenres(x.genres).slice(0, 2),
  ].filter(Boolean).join("   ·   ");

  return (
    <View style={st.hero}>
      {x.backdrop ? (
        <Drift source={{ uri: img(x.backdrop, "w1280") }} style={st.heroBild} />
      ) : (
        <View style={st.heroBild} />
      )}
      <Verlauf hoehe={M.heroH * 0.85} />
      <Auftritt key={x.id} style={st.heroText}>
        <Text numberOfLines={2} style={st.heroTitel}>{x.title}</Text>
        <Text style={st.heroMeta}>{meta}</Text>
        {!!x.overview && (
          <Text numberOfLines={gross ? 3 : 2} style={st.heroBeschreibung}>{x.overview}</Text>
        )}
        <FokusReihe zeile={zeile}>
          <View style={st.heroKnopfReihe}>
            <Knopf text="Ansehen" symbol="▶" haupt spalte={0} onPress={aufAnsehen} />
            <Knopf text="Mehr Infos" spalte={1} onPress={aufInfos} />
          </View>
        </FokusReihe>
      </Auftritt>
    </View>
  );
}

/* ══ Kopfbereich der Detailseiten ════════════════════════════════════════ */

export function BackdropKopf({ uri, hoehe }) {
  const h = hoehe ?? (gross ? Math.min(220, M.heroH) : 174);
  if (!uri) return <View style={{ height: gross ? 40 : 20 }} />;
  return (
    <View style={{ height: h }}>
      <Image source={{ uri }} style={{ width: "100%", height: h, opacity: 0.92 }} />
      <Verlauf hoehe={gross ? 150 : 110} />
    </View>
  );
}

/* ══ Dialog ══════════════════════════════════════════════════════════════ */

export function Dialog({ titel, children, aufSchliessen }) {
  return (
    <FokusOverlay><Auftritt von="nur" style={st.dialogHinter}>
      <Auftritt von="gross" style={st.dialogKasten}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 14 }}>
          {!!titel && <Text style={[st.h2, { flex: 1 }]}>{titel}</Text>}
          {aufSchliessen && <FKnopf accessibilityLabel="Menü schließen" bereich="dialog" zeile={-1} spalte={1} onPress={aufSchliessen} style={st.rundKnopf} fokusStil={st.fokus}><Icon name="close" /></FKnopf>}
        </View>
        {children}
      </Auftritt>
    </Auftritt></FokusOverlay>
  );
}

/* ══ Auswahlliste im Dialog (Staffel, Tonspur, Profil …) ═════════════════ */

export function DialogListe({ eintraege, aktiv, aufWahl }) {
  const ref = useRef(null);
  const positionen = useRef(new Map());
  const { height } = useWindowDimensions();
  /* Fernbedienung: beim aktuellen Eintrag beginnen. Sonst lag die Auswahl auf dem „✕",
     und wer gewohnt OK drückte, schloss das Menü wieder. */
  const sys = useFokusSystem();
  useEffect(() => {
    const start = Math.max(0, eintraege.findIndex((e) => e.wert === aktiv));
    const t = setTimeout(() => sys?.kern.setzen(`liste:${start}`), 0);
    return () => clearTimeout(t);
    // Nur beim Öffnen, nicht bei jeder Änderung der Liste.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <ScrollView ref={ref} style={{ maxHeight: height * .57 }} contentContainerStyle={{ gap: 6, padding: 3 }}>
      {eintraege.map((e, i) => (
        <FKnopf
          key={e.wert ?? i}
          id={`liste:${i}`}
          bereich="dialog"
          zeile={i}
          spalte={0}
          onPress={() => aufWahl(e.wert)}
          onLayout={(event) => positionen.current.set(i, event.nativeEvent.layout.y)}
          onFokus={() => ref.current?.scrollTo({ y: Math.max(0, (positionen.current.get(i) || 0) - 80), animated: true })}
          style={[
            st.knopf,
            { justifyContent: "space-between", backgroundColor: C.surface },
            aktiv === e.wert && { backgroundColor: akzent(0.15), borderColor: akzent(0.35) },
          ]}
          fokusStil={st.fokus}
        >
          <View style={{ flex: 1 }}>
            <Text style={st.knopfText}>{e.text}</Text>
            {!!e.zusatz && <Text style={[st.gedaempft, { fontSize: M.klein, marginTop: 2 }]}>{e.zusatz}</Text>}
          </View>
          {aktiv === e.wert && <Plopp k={aktiv} gleich><Icon name="check" color={C.red} /></Plopp>}
        </FKnopf>
      ))}
    </ScrollView>
  );
}

/* ══ QR-Code ═════════════════════════════════════════════════════════════
 * Gezeichnet aus einfachen Rechtecken — kein react-native-svg nötig.
 *
 * Bewusst NICHT ein Rechteck je Punkt: Bei Version 4 wären das über 1200
 * einzelne Views, was auf einem schwachen Fernseher spürbar ruckelt.
 * Stattdessen wird jede Zeile in waagerechte Streifen gleicher Farbe
 * zusammengefasst — bei einem typischen QR-Code sind das etwa zehnmal
 * weniger Elemente, und das Ergebnis sieht identisch aus.
 */
export function QrBild({ text, groesse: wunschGroesse }) {
  const q = useMemo(() => qrErzeugen(text), [text]);
  if (!q) return null;

  const rand = 4;                       // Ruhezone, von der Norm gefordert
  const felder = q.groesse + rand * 2;
  const seite = wunschGroesse ?? (gross ? 320 : 210);
  const punkt = seite / felder;

  const streifen = [];
  for (let z = 0; z < q.groesse; z++) {
    let start = -1;
    for (let s = 0; s <= q.groesse; s++) {
      const schwarz = s < q.groesse && q.punkte[z][s];
      if (schwarz && start < 0) start = s;
      if (!schwarz && start >= 0) {
        streifen.push({ z, s: start, breite: s - start });
        start = -1;
      }
    }
  }

  return (
    <View testID="qr-code" style={{
      width: seite, height: seite, backgroundColor: "#ffffff",
      borderRadius: 8, padding: rand * punkt,
    }}>
      <View style={{ width: q.groesse * punkt, height: q.groesse * punkt }}>
        {streifen.map((r, i) => (
          <View
            key={i}
            style={{
              position: "absolute",
              left: r.s * punkt,
              top: r.z * punkt,
              width: r.breite * punkt + 0.5,   // halber Punkt gegen Haarlinien
              height: punkt + 0.5,
              backgroundColor: "#000000",
            }}
          />
        ))}
      </View>
    </View>
  );
}
