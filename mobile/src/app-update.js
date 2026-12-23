/**
 * Neue App-Fassung: nachsehen, melden, installieren — für Handy und Fernseher.
 *
 * Die Arbeit macht update.js. Hier liegt der Zustand für die Oberfläche, bewusst
 * außerhalb von App.js: Der Download meldet seinen Stand vielfach pro Sekunde, und
 * davon soll nur der Hinweis neu gezeichnet werden, nicht die ganze Mediathek.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useEffect, useState } from "react";
import { Linking, Platform, Text, View } from "react-native";
import { Knopf } from "./bausteine.js";
import { laden as ladeEinstellungen } from "./einstellungen.js";
import { FKnopf, FokusReihe } from "./fokus.js";
import { Icon } from "./Icons.js";
import { APP_VERSION } from "./produkt.js";
import { C, M, akzent, istTV, st } from "./stile.js";
import { DOWNLOADSEITE, imBrowserLaden, pruefeUpdate, starteUpdate } from "./update.js";

const MERKZETTEL = "ghgflix.update.gesehen";
const ABSTAND_MS = 6 * 3600 * 1000;

let stand = { fassung: null, basis: "", laedt: false, anteil: null, meldung: "", gesehen: "", geprueft: 0 };
const hoerer = new Set();
const setze = (teil) => { stand = { ...stand, ...teil }; hoerer.forEach((h) => h(stand)); };

export function useUpdateStand() {
  const [s, setS] = useState(stand);
  useEffect(() => { hoerer.add(setS); setS(stand); return () => { hoerer.delete(setS); }; }, []);
  return s;
}

/** Höchstens alle sechs Stunden nachsehen; `sofort` für den Knopf in den Einstellungen. */
export async function updateSuchen(api, basis, sofort = false) {
  if (Platform.OS === "ios" || !basis) return null; // iPhones installieren keine APK
  if (!sofort) {
    if (Date.now() - stand.geprueft < ABSTAND_MS || (await ladeEinstellungen()).updatePruefen === false) return stand.fassung;
  }
  setze({ geprueft: Date.now(), basis });
  const [fassung, gesehen] = await Promise.all([
    pruefeUpdate(api, APP_VERSION, { isTV: istTV, holen: (...a) => fetch(...a) }),
    AsyncStorage.getItem(MERKZETTEL).catch(() => ""),
  ]);
  setze({ fassung, gesehen: gesehen || "" });
  return fassung;
}

const adresse = () => (stand.fassung.url.startsWith("/") ? stand.basis + stand.fassung.url : stand.fassung.url);

export async function updateInstallieren() {
  if (!stand.fassung || stand.laedt) return;
  setze({ laedt: true, anteil: null, meldung: "" });
  let letzter = -1;
  try {
    const { weg } = await starteUpdate({ ...stand.fassung, url: adresse() }, (anteil) => {
      const prozent = anteil == null ? null : Math.floor(anteil * 100);
      if (prozent !== letzter) { letzter = prozent; setze({ anteil: prozent }); }
    });
    setze({ laedt: false, anteil: null, meldung: weg === "browser"
      ? "Der Download läuft im Browser. Danach die geladene Datei öffnen und installieren."
      // Nach einem gelungenen Update startet Android die App neu; hierher kommt sie nur sonst.
      : "Noch nicht installiert. Falls Android nachfragt: die Installation aus dieser Quelle erlauben und noch einmal auf „Installieren“ tippen." });
  } catch (e) {
    setze({ laedt: false, anteil: null, meldung: `${e?.message || "Der Download hat nicht geklappt."} Alternativ im Browser laden.` });
  }
}

const verwerfen = () => {
  const v = stand.fassung?.version || "";
  setze({ gesehen: v });
  void AsyncStorage.setItem(MERKZETTEL, v).catch(() => {});
};
const imBrowser = () => imBrowserLaden(stand.fassung ? adresse() : DOWNLOADSEITE).catch(() => setze({ meldung: "Der Browser konnte nicht geöffnet werden." }));
const knopfText = (s) => (s.laedt ? (s.anteil == null ? "Wird geladen …" : `Wird geladen … ${s.anteil} %`) : s.meldung ? "Installieren" : "Aktualisieren");

/** Schmaler Hinweis über der Navigation am Handy. Weggetippt kommt er erst zur nächsten Fassung wieder. */
export function UpdateHinweis() {
  const s = useUpdateStand();
  if (!s.fassung?.neuer || (s.gesehen === s.fassung.version && !s.laedt)) return null;
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingLeft: 14, paddingRight: 6, paddingVertical: 6, backgroundColor: C.surface2, borderTopWidth: 1, borderTopColor: akzent(0.5) }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: C.text, fontSize: M.klein + 1, fontWeight: "700" }}>GHGFlix {s.fassung.version} ist da</Text>
        <Text numberOfLines={2} style={{ color: C.muted, fontSize: M.klein }}>{s.meldung || `Installiert ist ${APP_VERSION}`}</Text>
      </View>
      <Knopf text={knopfText(s)} haupt onPress={updateInstallieren} style={{ paddingVertical: 8 }} />
      <FKnopf accessibilityLabel="Hinweis schließen" hitSlop={4} onPress={verwerfen} style={{ width: 40, height: 44, alignItems: "center", justifyContent: "center" }}><Icon name="close" size={18} color={C.muted} /></FKnopf>
    </View>
  );
}

/** Karte in den Einstellungen; `zeile` belegt zwei Zeilen des Fokus-Systems. */
export function UpdateKarte({ zeile, aufSuchen }) {
  const s = useUpdateStand();
  const [sucht, setSucht] = useState(false);
  const f = s.fassung;
  const suchen = async () => { if (sucht) return; setSucht(true); try { await aufSuchen(); } finally { setSucht(false); } };
  const text = f?.neuer
    ? `Version ${f.version} ist da${f.groesse ? ` (${f.groesse})` : ""}. Installiert ist ${APP_VERSION}. Deine Verbindung und deine Einstellungen bleiben erhalten.`
    : f && !f.version
      ? `Auf deinem Server liegt eine App-Datei ohne Versionsangabe${f.datum ? ` vom ${f.datum}` : ""}. Installiert ist ${APP_VERSION}.`
      : s.geprueft && f ? `Du hast die neueste Fassung (${APP_VERSION}).` : `Installiert ist ${APP_VERSION}.`;
  return (
    <View style={[st.karte, { marginBottom: 14 }, f?.neuer && { borderColor: C.red }]}>
      <Text style={[st.h2, { marginBottom: 6 }]}>{f?.neuer ? "Neue Fassung verfügbar" : "App aktualisieren"}</Text>
      <Text style={[st.gedaempft, { marginBottom: 12 }]}>{text}</Text>
      {!!s.meldung && <View style={[st.hinweis, { marginBottom: 12 }]}><Text accessibilityLiveRegion="polite" style={{ color: C.text, fontSize: M.klein }}>{s.meldung}</Text></View>}
      <FokusReihe zeile={zeile}>
        <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
          {f && (f.neuer || !f.version) && <Knopf text={knopfText(s)} symbol="⬇" haupt={f.neuer} spalte={0} onPress={updateInstallieren} />}
          <Knopf text={sucht ? "Sucht …" : "Nach Updates suchen"} symbol="⟳" spalte={1} onPress={suchen} />
          <Knopf text={f?.neuer ? "Im Browser laden" : "Alle Downloads"} spalte={2} onPress={f?.neuer ? imBrowser : () => Linking.openURL(DOWNLOADSEITE).catch(() => setze({ meldung: "Der Browser konnte nicht geöffnet werden." }))} />
        </View>
      </FokusReihe>
    </View>
  );
}
