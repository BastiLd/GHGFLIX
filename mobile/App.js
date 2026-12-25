/**
 * ══════════════════════════════════════════════════════════════════════════
 *  GHGFlix — Handy und Fernseher
 * ══════════════════════════════════════════════════════════════════════════
 *
 * Der Aufbau folgt genau der Desktop-App: links die Navigation, rechts der
 * Inhalt. Wer die Desktop-Fassung kennt, findet sich hier sofort zurecht —
 * das war die ausdrückliche Vorgabe („so wie in Plex, so wie bei Jellyfin,
 * so wie in der Desktop-App").
 *
 * WO WAS STEHT
 *   src/fokus-kern.js       Auswahl-Logik der Fernbedienung (ohne React, testbar)
 *   src/fokus.js            Verbindung dieser Logik mit React Native
 *   src/stile.js            Farben und Maße, aus dem gewählten Design berechnet
 *   src/bausteine.js        Kacheln, Reihen, Kopfbild, Dialoge
 *   src/seitenleiste.js     die Navigation
 *   src/seiten.js           Start, Filme, Serien, Detailseiten, Einstellungen
 *   src/SuchSeite.js        Suche nach Titeln, Genres und Folgen
 *   src/ebenen.js           Seiten übereinander (Zurück findet alles wie vorher)
 *   src/player.js           Wiedergabe
 *   src/netzsuche.js        findet den Server im Heimnetz von selbst
 *   src/verbindungsdaten.js was über den Server gespeichert wird
 *   src/verbindung.js       erster Bildschirm, falls noch kein Server bekannt
 *   src/app-update.js       Hinweis auf neue App-Fassungen
 *
 * Diese Datei hält nur noch alles zusammen: Verbindung, Navigation, Daten.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Network from "expo-network";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { AppState, BackHandler, KeyboardAvoidingView, Platform, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView, initialWindowMetrics } from "react-native-safe-area-context";

import { dedupeMovies, isMovieVersion } from "../shared/movies.js";
import { nextEpisode } from "../shared/seasons.js";
import { FokusProvider, useFokusSystem } from "./src/fokus.js";
import { Knopf, Laden, StandCtx, se } from "./src/bausteine.js";
import { AuffrischenCtx, Ebene } from "./src/ebenen.js";
import { Auftritt } from "./src/bewegung.js";
import { folgenNach, folgenVor } from "./src/folgen.js";
import { useKanalmeldungen } from "./src/kanalmeldungen.js";
import { useNativePushNavigation } from "./src/native-push.js";
import { KanaeleSeite } from "./src/kanaele.js";
import { KartenMenue } from "./src/KartenMenue.js";
import { PlayerScreen } from "./src/player.js";
import { AccountScreen } from "./src/AccountScreen.js";
import { VerbindungsScreen } from "./src/verbindung.js";
import { NETZFEHLER, adressen, istAngemeldet, ladeConn, nachVerbinden, sichereConn } from "./src/verbindungsdaten.js";
import { OfflineScreen } from "./src/OfflineScreen.js";
import { besteAdresse, ping } from "./src/netzsuche.js";
import { updateSuchen } from "./src/app-update.js";
import { jetzt as einstellungenJetzt, laden as ladeEinstellungen } from "./src/einstellungen.js";
import { C, M, beiDesignWechsel, istTV, st } from "./src/stile.js";
import { APP_VERSION } from "./src/produkt.js";
import { HandyShell, useTastatur } from "./src/HandyShell.js";
import { TVShell } from "../tv/src/TVShell.js";
import { EinstellungenSeite, FilmSeite, ProfilSeite, RasterSeite, SerienSeite, StartSeite } from "./src/seiten.js";
import { SuchSeite } from "./src/SuchSeite.js";


/* ══ Absturzfang ═════════════════════════════════════════════════════════
 * Stürzt irgendwo etwas ab, soll der Bildschirm nicht schwarz bleiben,
 * sondern die Ursache anzeigen. Am Fernseher gibt es sonst keinerlei
 * Anhaltspunkt, was schiefging — genau das hat früher Wochen gekostet.
 */
class Absturzfang extends React.Component {
  constructor(p) { super(p); this.state = { fehler: null }; }
  static getDerivedStateFromError(fehler) { return { fehler }; }
  componentDidCatch(fehler, info) {
    AsyncStorage.setItem(
      "ghgflix.absturz",
      JSON.stringify({
        zeit: Date.now(),
        text: String(fehler?.message || fehler),
        stapel: info?.componentStack,
      }),
    ).catch(() => {});
  }
  render() {
    if (!this.state.fehler) return this.props.children;
    return (
      <View style={[st.center, { padding: 28 }]}>
        <Text style={[st.h2, { marginBottom: 12, textAlign: "center" }]}>
          Da ist etwas schiefgelaufen
        </Text>
        <Text style={[st.gedaempft, { textAlign: "center" }]}>
          {String(this.state.fehler?.message || this.state.fehler)}
        </Text>
        <View style={{ marginTop: 20 }}><Knopf text="App neu laden" symbol="⟳" haupt onPress={() => this.setState({ fehler: null })} /></View>
        <Text style={[st.gedaempft, { marginTop: 18, textAlign: "center", fontSize: M.klein }]}>
          Bleibt es dabei: App ganz schließen und neu öffnen.{"\n"}Der Fehler ist für die Suche nach der Ursache gespeichert.
        </Text>
      </View>
    );
  }
}

/* ══ Hilfen ══════════════════════════════════════════════════════════════ */

const GEWECHSELT = "Profil wurde gewechselt.";
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const liste = (x) => (Array.isArray(x) ? x : []);
const gleich = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Hat sich an der Mediathek etwas geändert, das man sieht? Erspart beim stillen
 *  Nachladen das Neuzeichnen aller Poster. */
const SICHTBARE_FELDER = ["id", "title", "year", "poster", "backdrop", "rating", "genres", "overview", "height", "seasons", "episodes", "added_at", "versionIds"];
const gleicheTitel = (a, b) => a.length === b.length && a.every((x, i) => SICHTBARE_FELDER.every((f) => gleich(x[f], b[i][f])));

/** So alt darf die Mediathek sein, bevor sie beim Öffnen einer Seite still nachgeladen wird. */
const FRISCH_MS = 60000;
/** So viele Detailseiten bleiben unter der sichtbaren stehen. */
const TIEFE = 4;

/* ══ Hauptteil ═══════════════════════════════════════════════════════════ */

function AppInner() {
  const sys = useFokusSystem();
  const [conn, setConn] = useState(null);
  const connRef = useRef(null);
  const [basis, setBasis] = useState(null);
  const basisRef = useRef(null);
  basisRef.current = basis;
  const [serverInfo, setServerInfo] = useState(null);
  const [pruefe, setPruefe] = useState(true);
  // Server kennt uns, antwortet aber nicht: warten statt Anmeldung zeigen
  const [kontoFehler, setKontoFehler] = useState(null);
  const [account, setAccount] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [seite, setSeite] = useState("home");
  const [stapel, setStapel] = useState([]);      // Detailseiten und Player über der Hauptseite
  const [ansichtNr, setAnsichtNr] = useState(0);
  const eintragNr = useRef(0);
  const rueckspruenge = useRef([]);
  const suche = useRef("");                      // Suchtext überlebt am Fernseher die Detailseite

  const [lib, setLib] = useState(null);
  const [datenFehler, setDatenFehler] = useState(null);
  const [weiter, setWeiter] = useState([]);
  const [verlauf, setVerlauf] = useState([]);
  const [favoriten, setFavoriten] = useState([]);
  const [fortschritt, setFortschritt] = useState([]);
  const [profile, setProfile] = useState([]);
  const [frischt, setFrischt] = useState(false);
  const geladenUm = useRef(0);
  const [kanalRevision, setKanalRevision] = useState(0);
  const [menue, setMenue] = useState(null);      // Langdruck auf eine Karte

  const startSeite = () => einstellungenJetzt().design?.startPage || "home";
  const oben = stapel[stapel.length - 1] || null;
  const spielt = oben?.name === "play";
  const spieltRef = useRef(false);
  spieltRef.current = spielt;

  useNativePushNavigation(account && conn?.profile ? serverInfo?.id : null,
    () => { setStapel([]); setSeite("channels"); setKanalRevision((v) => v + 1); },
    () => setKanalRevision((v) => v + 1));

  /* ── Navigation ───────────────────────────────────────────────────── */
  const push = useCallback((s) => {
    const e = sys?.kern.aktivesElement;
    if (!s.replace) rueckspruenge.current.push(e ? { bereich: e.bereich, zeile: e.zeile, spalte: e.spalte } : undefined);
    sys?.kern.vormerken();
    const eintrag = { ...s, nr: ++eintragNr.current };
    setStapel((alt) => [...(s.replace ? alt.slice(0, -1) : alt), eintrag]);
  }, [sys]);
  const pop = useCallback(() => {
    sys?.kern.vormerken(rueckspruenge.current.pop());
    setStapel((alt) => alt.slice(0, -1));
  }, [sys]);

  useEffect(() => {
    const ab = BackHandler.addEventListener("hardwareBackPress", () => {
      if (stapel.length > 0) { pop(); return true; }
      if (seite !== startSeite()) { setSeite(startSeite()); return true; }
      return false;
    });
    return () => ab.remove();
  }, [stapel.length, seite, pop]);

  /* ── Verbindung herstellen ────────────────────────────────────────── */
  /** Immer vom neuesten Stand ausgehen, nicht von dem der letzten Zeichnung. */
  const aendereConn = useCallback(async (teil) => {
    const neu = { ...connRef.current, ...teil };
    connRef.current = neu;
    setConn(neu);
    await sichereConn(neu);
    return neu;
  }, []);

  const verbindungsNr = useRef(0);
  const verbinden = useCallback(async (c, { still = false } = {}) => {
    const nr = ++verbindungsNr.current;
    if (!still) setPruefe(true);
    const { treffer, fremd } = await besteAdresse(adressen(c), still ? 5000 : 3000, (r) => !c.serverId || !r.id || r.id === c.serverId);
    if (nr !== verbindungsNr.current) return false;   // inzwischen wurde neu verbunden
    if (treffer) {
      setBasis(treffer.url);
      setServerInfo((alt) => (alt && ["id", "version", "name", "auth"].every((f) => alt[f] === treffer.info[f]) ? alt : treffer.info));
      if (treffer.info.id && !c.serverId) void aendereConn({ serverId: treffer.info.id });
    } else {
      if (!still) setBasis(null);
      if (fremd) setKontoFehler(`Unter ${fremd} antwortet ein anderer GHGFlix-Server als bisher (neu eingerichtet?). Mit „Andere Adresse“ verbindest du dich neu.`);
    }
    setPruefe(false);
    return !!treffer;
  }, [aendereConn]);

  useEffect(() => {
    // Einstellungen zuerst laden — Player und Design greifen ohne Warten darauf zu
    Promise.all([ladeConn(), ladeEinstellungen().catch(() => null)]).then(([c, E]) => {
      if (E?.design?.startPage) setSeite(E.design.startPage);
      connRef.current = c;
      setConn(c);
      void verbinden(c);
    });
  }, [verbinden]);

  /* Wer das Haus verlässt, wechselt vom Heimnetz zur zweiten Adresse (Domain,
     Tailscale) und zurück. Vorher wurde nur beim Start gesucht: Unterwegs drehte
     sich auf jeder Seite der Ladekreis, bis man die App beendete. */
  const prueftAdresse = useRef(false);
  const adressePruefen = useCallback(async ({ netzNeu = false } = {}) => {
    if (prueftAdresse.current || !basisRef.current) return;
    prueftAdresse.current = true;
    try {
      // Ein laufendes Video bleibt auf seiner Adresse, solange sie antwortet. Sonst
      // darf ein neues Netz auch wieder zur bevorzugten Adresse zurückführen.
      if ((netzNeu && !spieltRef.current) || !(await ping(basisRef.current, 4000))) await verbinden(connRef.current, { still: true });
    } finally { prueftAdresse.current = false; }
  }, [verbinden]);

  useEffect(() => {
    let uhr = null, netz = null;
    const zurueck = AppState.addEventListener("change", (z) => { if (z === "active") void adressePruefen(); });
    try {
      netz = Network.addNetworkStateListener?.((e) => {
        if (e?.isConnected === false) return;
        // Android meldet den Wechsel, bevor die neue Verbindung wirklich trägt.
        clearTimeout(uhr);
        uhr = setTimeout(() => void adressePruefen({ netzNeu: true }), 1500);
      });
    } catch { /* ohne Meldung des Systems reicht die Prüfung beim Zurückkehren */ }
    return () => { clearTimeout(uhr); zurueck.remove(); netz?.remove?.(); };
  }, [adressePruefen]);

  /* ── Serverzugriff ────────────────────────────────────────────────── */
  const leeren = useCallback(() => {
    setStapel([]); setMenue(null); setLib(null); setDatenFehler(null); setWeiter([]); setVerlauf([]); setFavoriten([]); setFortschritt([]);
    rueckspruenge.current = []; geladenUm.current = 0; suche.current = "";
  }, []);

  const token = conn?.token || "", profil = conn?.profile || 0;
  const api = useCallback(async (pfad, opt = {}) => {
    if (!basis) throw new Error(NETZFEHLER);
    // Antworten auf Anfragen eines früheren Profils oder Accounts zählen nicht mehr.
    const aktuell = () => (connRef.current?.token || "") === token && (connRef.current?.profile || 0) === profil;
    const methode = opt.method || "GET";
    const url = `${basis}${pfad}${pfad.includes("?") ? "&" : "?"}profile=${profil}${token ? `&token=${token}` : ""}`;
    const anfrage = async () => {
      const abbruch = new AbortController();
      const frist = setTimeout(() => abbruch.abort(), opt.frist || 12000);
      try {
        const res = await fetch(url, {
          method: methode,
          signal: abbruch.signal,
          headers: opt.body ? { "Content-Type": "application/json" } : {},
          body: opt.body ? JSON.stringify(opt.body) : undefined,
        });
        return [res, await res.json().catch((e) => { if (res.ok) throw e; return null; })];
      } finally { clearTimeout(frist); }
    };

    let res, data;
    for (let versuch = 0; ; versuch++) {
      try { [res, data] = await anfrage(); break; }
      catch {
        if (!aktuell()) throw new Error(GEWECHSELT);
        // Kurzer Aussetzer (WLAN wechselt, Server startet neu): einmal still wiederholen.
        if (methode === "GET" && versuch === 0) { await warte(1200); continue; }
        void adressePruefen();
        throw Object.assign(new Error(NETZFEHLER), { netz: true });
      }
    }
    if (!aktuell()) throw new Error(GEWECHSELT);
    if (!res.ok) {
      // PIN geändert oder Profil gelöscht: angemeldet bleiben, Profil neu wählen.
      if (data?.code === "profile_required") {
        setAccount((alt) => alt && { ...alt, profile: null });
        void aendereConn({ profile: 0 });
      }
      if (res.status === 401 && data?.code !== "invalid_credentials" && !pfad.endsWith("/login")) {
        setAccount(null); leeren(); setProfile([]);
        if (istAngemeldet(connRef.current)) void aendereConn({ token: connRef.current.serverToken || "", profile: 0 });
      }
      throw Object.assign(new Error(data?.error || `Serverfehler (${res.status})`), { status: res.status, code: data?.code });
    }
    return data;
  }, [basis, token, profil, adressePruefen, aendereConn, leeren]);

  const kanalUngelesen = useKanalmeldungen(api, !!basis && !!account && !account.profile?.is_child && !!profil, kanalRevision);

  const img = useCallback((pfad, groesse = "w342") => {
    if (globalThis.__GHG_PREVIEW_IMAGE__) return globalThis.__GHG_PREVIEW_IMAGE__(pfad, groesse);
    if (!pfad) return null;
    return `${basis}/api/img?path=${encodeURIComponent(pfad)}&size=${groesse}&profile=${profil}${token ? `&token=${token}` : ""}`;
  }, [basis, token, profil]);

  /* ── Account und Profil ───────────────────────────────────────────── */
  /* NUR eine klare Absage des Servers (401) heißt „abgemeldet". Zeitüberschreitung,
     Neustart des Servers oder ein Netzwechsel sind Störungen: Die Anmeldung bleibt
     gespeichert, OfflineScreen versucht es weiter. Vorher warf jeder Aussetzer beim
     Start auf den Anmeldebildschirm. */
  const kontoPruefen = useCallback(async () => {
    try {
      const data = await api("/api/accounts/me");
      setKontoFehler(null); setAccount(data); setAuthChecked(true);
      const c = connRef.current, teil = {};
      if ((c.profile || 0) !== (data.profile?.id || 0)) teil.profile = data.profile?.id || 0;
      // Bis 3.7 konnte die persönliche Sitzung auch als Server-Zutritt gespeichert sein.
      if (c.token && c.token === c.serverToken) teil.serverToken = "";
      if (Object.keys(teil).length) void aendereConn(teil);
      return true;
    } catch (e) {
      if (e.message === GEWECHSELT) return false;
      setAuthChecked(true);
      if (e.status === 401) { setKontoFehler(null); setAccount(null); return true; }
      setKontoFehler(e.message);
      return false;
    }
  }, [api, aendereConn]);
  const kontoDa = useRef(false);
  kontoDa.current = !!account;
  useEffect(() => {
    if (!basis || !connRef.current) return;
    // Wer angemeldet ist, merkt von der Prüfung nichts (Adresswechsel im Betrieb).
    if (!kontoDa.current) setAuthChecked(false);
    void kontoPruefen();
    // Bewusst nur bei neuem Server/Token/Profil, nicht bei jeder neuen Funktion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basis, token, profil]);

  const kontoNeuLaden = async () => setAccount(await api("/api/accounts/me"));
  const acceptAccount = async (data) => {
    const c = connRef.current;
    leeren(); setProfile([]); setSeite(startSeite());
    // Vor der ersten Anmeldung ist `token` noch der Server-Zutritt, danach die Sitzung.
    await aendereConn({ serverToken: c.serverToken || (account ? "" : c.token) || "", token: data.token, profile: data.profile?.id || 0 });
    setAccount(data);
  };
  const selectProfile = async (p) => {
    leeren(); setSeite(startSeite());
    await aendereConn({ profile: p.id });
    setAccount((alt) => ({ ...alt, profile: p }));
  };
  const zutrittHolen = async (password) => {
    const r = await api("/api/login", { method: "POST", body: { password } });
    if (r?.token) await aendereConn({ serverToken: r.token, token: r.token, profile: 0 });
  };
  const logout = async () => {
    const merkzettel = `ghgflix.push.${serverInfo?.id}`;
    try {
      const bekannt = JSON.parse((await AsyncStorage.getItem(merkzettel)) || "[]");
      await api("/api/accounts/logout", { method: "POST", body: { nativePushTokens: bekannt } });
      await AsyncStorage.removeItem(merkzettel);
    } catch { /* ohne Verbindung meldet sich wenigstens dieses Gerät ab */ }
    setAccount(null); leeren(); setProfile([]);
    await aendereConn({ token: connRef.current.serverToken || "", profile: 0 });
    setSeite("home");
  };

  /* ── Daten laden ──────────────────────────────────────────────────── */
  const bereit = !!basis && !!profil && !!account;
  const libRef = useRef(null);
  libRef.current = lib;
  const mediathekLaden = useCallback(async () => {
    try {
      const roh = await api("/api/library");
      const neu = { shows: liste(roh?.shows), movies: dedupeMovies(liste(roh?.movies)) };
      geladenUm.current = Date.now();
      setLib((alt) => (alt && gleicheTitel(alt.shows, neu.shows) && gleicheTitel(alt.movies, neu.movies) ? alt : neu));
      setDatenFehler(null);
    } catch (e) {
      // Ist die Mediathek schon da, bleibt sie stehen; der nächste Versuch kommt von selbst.
      if (e.message !== GEWECHSELT && !libRef.current) setDatenFehler(e.message);
    }
  }, [api]);
  const reihenLaden = useCallback(() => {
    const holen = (pfad, setzen) => api(pfad).then((r) => setzen((alt) => (gleich(alt, liste(r)) ? alt : liste(r)))).catch(() => {});
    return Promise.all([
      holen("/api/continue", setWeiter), holen("/api/history", setVerlauf),
      holen("/api/favorites", setFavoriten), holen("/api/progress", setFortschritt),
    ]);
  }, [api]);
  const profileLaden = useCallback(() => api("/api/profiles").then((p) => setProfile((alt) => (gleich(alt, liste(p)) ? alt : liste(p)))).catch(() => {}), [api]);

  useEffect(() => { if (bereit) { void mediathekLaden(); void profileLaden(); } }, [bereit, mediathekLaden, profileLaden]);
  /* Auch nach dem Verlassen einer Detailseite, damit „Weiterschauen" sofort stimmt. */
  const aufHauptseite = stapel.length === 0;
  useEffect(() => { if (bereit && aufHauptseite) void reihenLaden(); }, [bereit, aufHauptseite, reihenLaden]);

  /* Android hält die App tagelang im Speicher: Ohne Auffrischen fehlten neue Filme,
     bis man sie beendete. Außerdem kann inzwischen ein anderes Gerät weitergeschaut haben. */
  const nachladen = useCallback(() => {
    if (Date.now() - geladenUm.current > FRISCH_MS) void mediathekLaden();
  }, [mediathekLaden]);
  useEffect(() => {
    if (!bereit) return;
    const ab = AppState.addEventListener("change", (z) => { if (z === "active") { void reihenLaden(); void profileLaden(); nachladen(); } });
    // Namen und Bilder der Profile kommen auch von anderen Geräten.
    const uhr = setInterval(() => { if (AppState.currentState !== "background" && !spieltRef.current) void profileLaden(); }, 60000);
    return () => { ab.remove(); clearInterval(uhr); };
  }, [bereit, reihenLaden, profileLaden, nachladen]);

  const auffrischen = useMemo(() => ({
    laeuft: frischt,
    starten: async () => { setFrischt(true); try { await Promise.all([mediathekLaden(), reihenLaden()]); } finally { setFrischt(false); } },
  }), [frischt, mediathekLaden, reihenLaden]);

  /** Bibliothek auf dem Server neu einlesen und am Ende hier nachladen. */
  const neuEinlesen = async (melden) => {
    await api("/api/scan", { method: "POST", body: {} });
    melden("Der Server durchsucht deine Ordner …");
    for (const ende = Date.now() + 45 * 60000; Date.now() < ende;) {
      await warte(3000);
      const s = await api("/api/invoke/scan_status", { method: "POST", body: {} }).then((r) => r?.result, () => null);
      if (s && !s.running) break;
      if (s?.total) melden(`${s.message} ${s.current} von ${s.total}`);
    }
    await mediathekLaden();
    melden("Fertig. Neue Titel stehen jetzt in deiner Mediathek.");
  };

  useEffect(() => {
    if (!bereit) return;
    void updateSuchen(api, basis);
    const ab = AppState.addEventListener("change", (z) => { if (z === "active") void updateSuchen(api, basis); });
    return () => ab.remove();
  }, [bereit, api, basis]);

  /** Fortschritt eines Films — egal, welche seiner Fassungen gelaufen ist. */
  const standWert = useMemo(() => {
    const filme = new Map(fortschritt.filter((p) => p.mediaType === "movie").map((p) => [p.refId, p]));
    return {
      film: (x) => {
        const p = (x.versionIds || [x.id]).map((nr) => filme.get(nr)).filter(Boolean);
        return p.find((s) => s.watched) || p.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0] || null;
      },
    };
  }, [fortschritt]);

  /* ── Öffnen und Abspielen ─────────────────────────────────────────── */
  const aufTitel = useCallback((x) => {
    const typ = x._t || (x.seasons != null || x.mediaType === "show" ? "show" : "movie");
    push(typ === "show" ? { name: "show", id: x.id } : { name: "movie", id: x.id });
  }, [push]);

  const aufAbspielen = useCallback((x) => {
    // Aus „Weiterschauen“/Verlauf kommen Einträge mit mediaType/refId
    if (x.mediaType && x.refId != null) {
      push({
        name: "play", type: x.mediaType, id: x.refId, title: x.title, showId: x.showId,
        subtitle: x.mediaType === "episode" && x.season != null ? se(x.season, x.episode) : "",
      });
      return;
    }
    // Aus dem Kopfbild: Film sofort abspielen, bei Serien die Folge, die gerade dran ist
    if ((x._t || "") !== "show" && x.seasons == null) { push({ name: "play", type: "movie", id: x.id, title: x.title, subtitle: "" }); return; }
    const nr = ++eintragNr.current, nochHier = () => eintragNr.current === nr;
    Promise.all([api(`/api/shows/${x.id}`), api("/api/progress")]).then(([d, stand]) => {
      if (!nochHier()) return; // inzwischen wurde etwas anderes geöffnet
      const gesehen = new Map(stand.filter((p) => p.mediaType === "episode").map((p) => [p.refId, p]));
      const folge = nextEpisode(d.seasons, (nr) => gesehen.get(nr)), alle = d.seasons.flatMap((s) => s.episodes);
      push({
        name: "play", type: "episode", id: folge.id, title: d.show.title, showId: x.id,
        subtitle: `${se(folge.season, folge.episode)}${folge.title ? " · " + folge.title : ""}`,
        nextEp: folgenNach(alle, folge.id), prevEp: folgenVor(alle, folge.id),
      });
    }).catch(() => { if (nochHier()) push({ name: "show", id: x.id }); }); // die Seite dort zeigt, was los ist
  }, [push, api]);

  const spielAus = useCallback((p) => push({ name: "play", ...p }), [push]);

  /** Vorgemerkte Titel; mehrere Fassungen eines Films ergeben trotzdem nur einen Eintrag. */
  const meineListe = useMemo(() => {
    if (!lib) return null;
    const shows = new Map(lib.shows.map((s) => [s.id, s])), schon = new Set();
    return favoriten.map((f) => {
      const t = f.mediaType === "show" ? shows.get(f.refId) : lib.movies.find((m) => isMovieVersion(m, f.refId));
      return t && { ...t, _t: f.mediaType === "show" ? "show" : "movie" };
    }).filter((x) => x && !schon.has(x._t + x.id) && schon.add(x._t + x.id));
  }, [lib, favoriten]);
  const serien = useMemo(() => lib && lib.shows.map((x) => ({ ...x, _t: "show" })), [lib]);
  const filme = useMemo(() => lib && lib.movies.map((x) => ({ ...x, _t: "movie" })), [lib]);

  /* ── Frühe Zustände ───────────────────────────────────────────────── */
  if (!conn || pruefe) return <Laden text="Verbinde mit deinem Server …" />;

  if (seite !== "verbindung" && adressen(conn).length > 0 && (!basis || (authChecked && kontoFehler && !account))) {
    return <OfflineScreen
      conn={conn} hinweis={kontoFehler}
      aufVersuch={async () => (await verbinden(connRef.current, { still: true })) && (!basisRef.current || kontoPruefen())}
      aufGefunden={async (url) => {
        const c = connRef.current;
        return verbinden(await aendereConn({ manualUrl: url, list: [{ name: "Gefunden", url }, ...(c.list || []).filter((e) => e.url !== url)].slice(0, 4) }), { still: true });
      }}
      aufAdresse={() => setSeite("verbindung")}
    />;
  }
  if (!basis || seite === "verbindung") {
    return (
      <VerbindungsScreen
        conn={conn}
        aufAbbruch={basis ? () => setSeite(account ? "settings" : startSeite()) : adressen(conn).length ? () => setSeite(startSeite()) : null}
        aufSpeichern={async (gefunden) => {
          const neu = nachVerbinden(connRef.current, gefunden);
          setKontoFehler(null);
          // Derselbe Server unter anderer Adresse: Anmeldung und Profil bleiben.
          if (!istAngemeldet(neu)) { setAccount(null); leeren(); setProfile([]); }
          await verbinden(await aendereConn(neu));
          setSeite(startSeite());
        }}
      />
    );
  }

  const profilSeite = (aufZurueck) => (
    <ProfilSeite
      base={basis} api={api} account={account.account} activeProfile={account.profile}
      aufWahl={selectProfile} aufAbmelden={logout} onRefresh={kontoNeuLaden} onSession={acceptAccount} aufZurueck={aufZurueck}
    />
  );
  if (!account) {
    if (!authChecked) return <Laden text="Account wird geprüft …" />;
    return <AccountScreen api={api} onSession={acceptAccount} onZutritt={zutrittHolen} onServer={() => setSeite("verbindung")} />;
  }
  if (!conn.profile) return profilSeite();
  const kind = !!account.profile?.is_child;
  if (kind && ["channels", "settings"].includes(seite)) return profilSeite(() => setSeite("home"));

  /* ── Inhalt bestimmen ─────────────────────────────────────────────── */
  const detail = (s) => {
    const props = { api, img, id: s.id, lib, aufTitel, aufAbspielen: spielAus, aufZurueck: pop };
    return s.name === "show"
      ? <SerienSeite {...props} startStaffel={s.season} server={serverInfo?.id} profil={conn.profile} />
      : <FilmSeite {...props} />;
  };

  const wechsle = (s) => {
    sys?.kern.vormerken();
    rueckspruenge.current = []; suche.current = "";
    eintragNr.current++;
    setAnsichtNr((n) => n + 1); setStapel([]); setSeite(s);
    nachladen();
  };

  const wurzel = () => {
    if (datenFehler && !lib && ["home", "movies", "shows", "list", "search"].includes(seite)) return (
      <View style={[st.center, { padding: M.rand, gap: 18 }]}>
        <Text style={st.h2}>Mediathek nicht erreichbar</Text>
        <Text style={[st.gedaempft, { textAlign: "center" }]}>{datenFehler}</Text>
        <Knopf text="Erneut versuchen" haupt spalte={0} zeile={0} onPress={() => { setDatenFehler(null); void auffrischen.starten(); }} />
        <Knopf text="Server wechseln" spalte={1} zeile={0} onPress={() => wechsle("verbindung")} />
      </View>
    );
    switch (seite) {
      case "home": return <StartSeite lib={lib} weiter={weiter} verlauf={verlauf} meine={meineListe} img={img} aufTitel={aufTitel} aufAbspielen={aufAbspielen} aufMenue={setMenue} />;
      case "movies": return <RasterSeite titel="Filme" img={img} aufTitel={aufTitel} aufMenue={setMenue} items={filme} leerText="Noch keine Filme eingelesen." />;
      case "shows": return <RasterSeite titel="Serien" img={img} aufTitel={aufTitel} aufMenue={setMenue} items={serien} leerText="Noch keine Serien eingelesen." />;
      case "list": return <RasterSeite titel="Meine Liste" img={img} aufTitel={aufTitel} aufMenue={setMenue} items={meineListe} leerText={"Noch nichts vorgemerkt.\nAuf einer Detailseite „Zu meiner Liste“ wählen."} />;
      case "search": return <SuchSeite api={api} lib={lib} img={img} anfang={suche.current} aufText={(t) => { suche.current = t; }} aufTitel={aufTitel} aufMenue={setMenue} aufFolge={aufAbspielen} />;
      case "channels": return <KanaeleSeite key={conn.profile} api={api} serverId={serverInfo?.id} onChange={() => setKanalRevision((v) => v + 1)} />;
      case "profiles": return profilSeite(() => setSeite("home"));
      default: return (
        <EinstellungenSeite
          conn={conn} base={basis} serverInfo={serverInfo} version={APP_VERSION}
          aufUpdateSuchen={() => updateSuchen(api, basis, true)}
          aufServerAendern={() => setSeite("verbindung")}
          aufProfilWechseln={() => setSeite("profiles")}
          aufNeuEinlesen={account.account?.isAdmin && !kind ? neuEinlesen : null}
        />
      );
    }
  };

  const aktivesProfil = profile.find((p) => p.id === conn.profile) || account.profile || null;
  const huelle = {
    child: kind, seite, aufSeite: wechsle, profilName: aktivesProfil?.name, profilAvatar: aktivesProfil?.avatar,
    zahlen: { movies: lib?.movies.length, shows: lib?.shows.length, list: meineListe?.length || undefined, channels: kanalUngelesen || undefined },
  };
  const player = () => (
    <PlayerScreen
      api={api} pop={pop} push={push} base={basis} conn={conn}
      type={oben.type} id={oben.id} title={oben.title}
      subtitle={oben.subtitle} nextEp={oben.nextEp} prevEp={oben.prevEp} showId={oben.showId}
    />
  );
  const kartenMenue = menue && (
    <KartenMenue x={menue} api={api} favoriten={favoriten} stand={standWert} aufSchliessen={() => setMenue(null)}
      aufTitel={aufTitel} aufAbspielen={aufAbspielen} aufGeaendert={reihenLaden} />
  );

  /* ── Fernseher: immer nur eine Seite im Baum (siehe ebenen.js) ────── */
  if (istTV) {
    if (spielt) return player();
    return (
      <StandCtx.Provider value={standWert}>
        <TVShell {...huelle}>
          <Auftritt key={oben ? `d${oben.nr}` : `${seite}:${ansichtNr}`} von="nur" style={{ flex: 1 }}>{oben ? detail(oben) : wurzel()}</Auftritt>
        </TVShell>
        {kartenMenue}
      </StandCtx.Provider>
    );
  }

  /* ── Handy: Seiten liegen übereinander, Zurück findet alles wie vorher ── */
  const details = stapel.filter((s) => s.name !== "play").slice(-TIEFE);
  return (
    <StandCtx.Provider value={standWert}><AuffrischenCtx.Provider value={auffrischen}>
      <View style={{ flex: 1 }}>
        <Ebene sichtbar={!spielt}>
          <HandyShell {...huelle}>
            <Ebene key={`${seite}:${ansichtNr}`} sichtbar={!details.length}><Auftritt von="nur" style={{ flex: 1 }}>{wurzel()}</Auftritt></Ebene>
            {details.map((s, i) => <Ebene key={s.nr} sichtbar={i === details.length - 1}><Auftritt von="rechts" weg={56} style={{ flex: 1 }}>{detail(s)}</Auftritt></Ebene>)}
          </HandyShell>
        </Ebene>
        {spielt && <Ebene key="player">{player()}</Ebene>}
      </View>
      {kartenMenue}
    </AuffrischenCtx.Provider></StandCtx.Provider>
  );
}

/**
 * Platz für die Bildschirmtastatur. Android zeichnet die App seit Fassung 15 bis unter die
 * Tastatur und schiebt sie nicht mehr selbst hoch — Felder in der unteren Hälfte lagen
 * sonst darunter.
 *
 * `enabled` nur, solange sie offen ist: Beim Schließen meldet React Native (0.81, Android)
 * als Unterkante die HÖHE des sichtbaren Bereichs. KeyboardAvoidingView hält den Rest für
 * eine Tastatur und ließe bis zum Neustart unten einen Streifen frei, auch unter dem Video.
 */
function TastaturPlatz({ children }) {
  const offen = useTastatur();
  return <KeyboardAvoidingView behavior="padding" enabled={offen || Platform.OS === "ios"} style={{ flex: 1 }}>{children}</KeyboardAvoidingView>;
}

export default function App() {
  // Design-Änderung: Farben und Maße sind neu befüllt (stile.js), einmal alles neu zeichnen.
  const [, neuZeichnen] = useReducer((n) => n + 1, 0);
  useEffect(() => beiDesignWechsel(neuZeichnen), []);
  const inhalt = <FokusProvider aktiv={istTV}><AppInner /></FokusProvider>;
  return (
    <Absturzfang>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
          <StatusBar style="light" hidden={istTV} />
          {istTV ? inhalt : <TastaturPlatz>{inhalt}</TastaturPlatz>}
        </SafeAreaView>
      </SafeAreaProvider>
    </Absturzfang>
  );
}
