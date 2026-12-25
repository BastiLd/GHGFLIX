/**
 * ══════════════════════════════════════════════════════════════════════════
 *  VIDEOPLAYER
 * ══════════════════════════════════════════════════════════════════════════
 *
 * WAS VORHER NICHT GING
 * „Ich kann ihn überhaupt nicht steuern. Es ist ganz schwer, in diese
 *  Oberfläche reinzukommen, und dann kann man nichts machen."
 *
 * Der Grund: Die Bedienleiste hing an Androids eigenem View-Fokus. Über
 * einem formatfüllenden Video findet dessen geometrische Suche kaum einen
 * Weg dorthin, und ausgeblendete Knöpfe sind gar nicht erreichbar.
 *
 * WIE ES JETZT FUNKTIONIERT
 * Der Player benutzt dasselbe Fokus-System wie der Rest der App (fokus.js).
 * Die Bedienleiste ist ein festes Raster:
 *
 *     Zeile 0   [────────── Fortschrittsbalken ──────────]
 *     Zeile 1   [−10 s] [Play/Pause] [+30 s] [Nächste Folge]
 *     Zeile 2   [Sprache & Untertitel] [Optionen]
 *
 * ← → auf dem Balken springen im Video (der Balken behält die Tasten für
 * sich, siehe aufRichtung im Fokus-Kern). ↑ ↓ wechseln zwischen Balken und
 * Knöpfen. Die Medientasten der Fernbedienung wirken immer, auch bei
 * ausgeblendeter Leiste.
 *
 * ── TON UND UNTERTITEL ────────────────────────────────────────────────────
 * Der Server meldet alle Spuren der Datei (server/src/spuren.js), inklusive
 * Untertiteldateien, die neben dem Video liegen. Umgeschaltet wird so:
 *
 *   Ton bei Direktwiedergabe    expo-video schaltet die eingebettete Spur um
 *   Ton beim Umwandeln          der Server bekommt &a=<Nummer>, der Strom
 *                               wird an derselben Stelle neu aufgebaut
 *   Untertitel immer            als Text vom Server geholt und selbst
 *                               gezeichnet — dadurch sofortiges Umschalten
 *                               und einstellbare Größe und Farbe
 *
 * ── QUALITÄT ──────────────────────────────────────────────────────────────
 * „Original" spielt die Datei direkt, jede andere Stufe kommt umgewandelt vom
 * Server. „Automatisch" misst die Leitung vor dem Start und schaltet beim
 * Stocken herunter (Regeln: shared/quality.js, Messung: leitung.js). Ein
 * Wechsel baut den Strom an derselben Stelle neu auf — wie beim Tonwechsel.
 *
 * ── WAS ÜBER EINE FOLGE HINAUS GILT ───────────────────────────────────────
 * Tonspur, Untertitel, Tempo und Bildanpassung bleiben für die nächsten Folgen
 * derselben Serie so, wie man sie eingestellt hat (shared/tracks.js).
 *
 * ── WICHTIG ZUM ABSTURZ "NativeSharedObjectNotFoundException" ─────────────
 * expo-video gibt das native Player-Objekt frei, sobald der Bildschirm
 * verlassen wird. Jeder spätere Zugriff auf player.currentTime & Co. wirft
 * dann. Deshalb werden Position und Dauer fortlaufend in Refs gespiegelt und
 * NUR aus diesen gespeichert; jeder direkte Zugriff läuft über safe().
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, AppState, Dimensions, BackHandler, useWindowDimensions, Platform, Pressable, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FKnopf, FokusReihe, FokusRolle, useDialog, useFernbedienung, useFernbedienungVorher, useFokusSystem, useFokusElement } from "./fokus.js";
import { folgenNach, folgenVor } from "./folgen.js";
import { C, F, M, R, gross, st } from "./stile.js";
import { Dialog, DialogListe, fmtZeit } from "./bausteine.js";
import { untertitelHolen } from "./untertitel.js";
import { erzeugeFortschrittsSicherung } from "./fortschritt-sicherung.js";
import { jetzt as einstellungenJetzt, sichern as einstellungenSichern, sitzungswahl, sitzungswahlMerken, spurwahlLaden, spurwahlMerken, waehleTon, waehleUntertitel } from "./einstellungen.js";
import { Icon } from "./Icons.js";
import { Auftritt, Kippschalter, Plopp, Puls } from "./bewegung.js";
import { SpurenDialog } from "./SpurenDialog.js";
import { istTVProdukt } from "./produkt.js";
import { legacySubtitle, normalizeSubtitle, normalizeGestures } from "../../shared/player-settings.js";
import { NETWORK_WAITS, OFFLINE, OFFLINE_WAITING, SERVER_WAITS, waitForServer } from "../../shared/offline.js";
import { availableQuality, createAutoQuality, qualityChoices, qualityLevels, qualityName } from "../../shared/quality.js";
import { trackChoice } from "../../shared/tracks.js";
import { leitungMessen, mobileDaten } from "./leitung.js";
import { ping } from "./netzsuche.js";
import { NativeSubtitleEditor, NativePreferenceFields, SubtitlePreview, SubtitleText, GESTURE_FIELDS } from "./PlayerSettingsEditor.js";
import { PlayerGestureSurface } from "./PlayerGestureSurface.js";
import { PlayerScrubber } from "./PlayerScrubber.js";
import { playerDevice } from "./player-device.js";

/* ── expo-video vorsichtig laden ──────────────────────────────────────────
   Fehlt das Modul, soll die App eine verständliche Meldung zeigen statt
   beim Start wortlos abzustürzen (die Lehre aus dem expo-asset-Vorfall). */
let VideoView = null, useVideoPlayer = null, videoLadeFehler = null;
try {
  const v = require("expo-video");
  VideoView = v.VideoView;
  useVideoPlayer = v.useVideoPlayer;
  if (typeof useVideoPlayer !== "function") throw new Error("expo-video unvollständig geladen");
} catch (e) {
  videoLadeFehler = String(e?.message || e);
  useVideoPlayer = () => null;
}

let wachhalten = null;
try { wachhalten = require("expo-keep-awake"); } catch {}

/** So lange vor dem Ende erscheint die Karte „Nächste Folge". */
const KARTE_AB = 15;
/** Die Verbindung ist weg — im Gegensatz zu einem Format, das das Gerät nicht kann. */
const NETZFEHLER = /(unable|failed) to connect|time[d ]*\s?out|resolve host|unknownhost|no route|unreachable|connection (reset|abort|refused|closed)|broken pipe|unexpected end of stream|ssl|network/i;
const ANTWORT = /response code:? *(\d{3})/i;
const VERSUCHE = { server: SERVER_WAITS, netz: NETWORK_WAITS };

/** Bildformate, die Android-Geräte in der Regel selbst können. */
const ANDROID_BILD = ["h264", "hevc", "vp8", "vp9", "av1", "mpeg4"];

/** Warum liefert der Server nichts? Er begründet es selbst, etwa mit „zu viele
 *  gleichzeitige Umwandlungen" — der Player kennt davon nur die Nummer. */
async function serverGrund(uri) {
  const abbruch = new AbortController(), uhr = setTimeout(() => abbruch.abort(), 6000);
  try {
    // Range: Antwortet er doch, darf hier nicht der ganze Film geladen werden.
    const r = await fetch(uri, { signal: abbruch.signal, headers: { Range: "bytes=0-0" } });
    return r.ok ? null : (await r.json())?.error || null;
  } catch { return null; } finally { clearTimeout(uhr); }
}

/* ════════════════════════════════════════════════════════════════════════ */

export function PlayerScreen(props) {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const titel = `${props.type}:${props.id}`;
  const identity = JSON.stringify([props.base, props.conn?.profile, props.type, props.id, attempt]);

  /* Überlebt „Erneut versuchen" und einen Adresswechsel (WLAN → unterwegs): Die Wiedergabe
     geht dort weiter, wo sie stand, nicht an der zuletzt auf dem Server gesicherten Stelle. */
  const merkzettel = useRef({});
  if (merkzettel.current.titel !== titel || merkzettel.current.profil !== props.conn?.profile) merkzettel.current = { titel, profil: props.conn?.profile };

  /* Eine Umwandlung rechnet auf dem Server weiter, auch wenn hier niemand mehr zuschaut.
     Deshalb Bescheid geben, sobald der Titel wechselt oder der Player zugeht. */
  const apiRef = useRef(props.api);
  apiRef.current = props.api;
  useEffect(() => {
    const zettel = merkzettel.current;
    return () => {
      if (zettel.umgewandelt) Promise.resolve(apiRef.current(`/api/hls/stop?titel=${titel}`, { method: "POST" })).catch(() => {});
    };
  }, [titel, props.conn?.profile]);

  /* Vollbild und Ausrichtung gehören hierher und nicht in die einzelne Sitzung:
     Beim Wechsel zur nächsten Folge bliebe sonst kurz alles im Hochformat stehen. */
  const drehbar = !istTVProdukt && playerDevice.windowAvailable;
  const [quer, setQuer] = useState(() => drehbar && !!einstellungenJetzt().querformat);
  useEffect(() => {
    if (!drehbar) return;
    void playerDevice.setPlayerWindow(true, quer);
    const ab = AppState.addEventListener("change", (z) => { if (z === "active") void playerDevice.setPlayerWindow(true, quer); });
    return () => ab.remove();
  }, [drehbar, quer]);
  useEffect(() => () => { if (drehbar) void playerDevice.setPlayerWindow(false); }, [drehbar]);
  const drehen = () => setQuer((alt) => { einstellungenSichern({ ...einstellungenJetzt(), querformat: !alt }); return !alt; });

  return <PlayerSession key={identity} {...props} merkzettel={merkzettel} quer={quer} drehen={drehbar ? drehen : null} retry={retry} />;
}

function PlayerSession({ api, pop, push, base, conn, type, id, title, subtitle, showId, nextEp: initialNextEp, prevEp: initialPrevEp, retry, quer, drehen, merkzettel }) {
  const { width, height } = useWindowDimensions();
  const kompakt = gross || width > height;
  const fokusSystem = useFokusSystem();
  const [E, setE] = useState(einstellungenJetzt);
  const subtitleStyle = legacySubtitle(E);
  const gestureSettings = normalizeGestures(E.gestures);
  const anpassen = (patch) => { const neu = { ...einstellungenJetzt(), ...patch }; setE(neu); einstellungenSichern(neu); };
  // Wofür gilt eine Umstellung? Bei Folgen für die ganze Serie.
  const reihe = showId ? `serie:${showId}` : `${type}:${id}`;
  const spurMerken = useCallback((teil) => { void spurwahlMerken(conn?.serverId || base, conn?.profile, reihe, teil); }, [conn?.serverId, conn?.profile, base, reihe]);

  const [info, setInfo] = useState(null);
  const [resume, setResume] = useState(0);
  const [fehler, setFehler] = useState(null);
  const [nextEp, setNextEp] = useState(initialNextEp);
  const [prevEp, setPrevEp] = useState(initialPrevEp);
  const [folgenFehler, setFolgenFehler] = useState(false);
  const [folgenVersuch, setFolgenVersuch] = useState(0);
  const [leisteAn, setLeisteAn] = useState(true);
  const [laeuft, setLaeuft] = useState(true);
  const [puffert, setPuffert] = useState(true);
  const [pos, setPos] = useState(0);
  const [dauer, setDauer] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  const scrubbingRef = useRef(false);
  const [preview, setPreview] = useState(null);
  const [hud, setHud] = useState(null), [puls, setPuls] = useState(0);
  const hudTimer = useRef(null);
  const [brightness, setBrightness] = useState(1);
  const brightnessRef = useRef(1), originalBrightness = useRef(null), brightnessQueue = useRef(Promise.resolve());
  const brightnessDirty = useRef(false);
  const playerVolume = useRef(Number.isFinite(E.playerVolume) ? Math.max(0,Math.min(1,E.playerVolume)) : 1), systemVolume = useRef(1);
  const [dialog, setDialog] = useState(null);   // null | "spuren" | "qualitaet" | "optionen" | "tempo" | …
  const dialogVon = useRef(null);
  /** `von`: Dialog, zu dem „Zurück" führt. Direkt aus der Leiste geöffnet, führt es ins Bild. */
  const oeffne = useCallback((neu, von = null) => { dialogVon.current = von; setDialog(neu); }, []);
  const [tempo, setTempo] = useState(() => sitzungswahl(reihe).tempo ?? E.tempo);
  const [holding, setHolding] = useState(false);
  const tempoRef = useRef(tempo);
  tempoRef.current = holding ? gestureSettings.holdRate : tempo;
  const [bildmodus, setBildmodus] = useState(() => sitzungswahl(reihe).bildmodus ?? E.bildmodus);

  // Qualität: gewählte Einstellung und die Stufe, die gerade wirklich läuft
  const [qualitaet, setQualitaet] = useState("auto");
  const [stufe, setStufe] = useState(null);
  const stufeRef = useRef("original");
  const automatik = useRef(null);
  const mobilRef = useRef(false), kbpsRef = useRef(null);
  const bildGeht = useRef(false), stumm = useRef(new Set());   // was dieses Gerät selbst abspielen kann
  const [ladeNr, setLadeNr] = useState(0);      // zählt Neuaufbauten, für den 45-s-Wächter
  const wartetSeit = useRef(null), stufenWechsel = useRef(0);
  const rettung = useRef({ bei: -1, versuche: 0, timer: null });
  const [stoerung, setStoerung] = useState(false);   // „Verbindung unterbrochen – neuer Versuch …"
  const rand = useSafeAreaInsets();
  const [karteWeg, setKarteWeg] = useState(false);   // „Nächste Folge" abgebrochen
  const [fortgesetzt, setFortgesetzt] = useState(false); // Hinweis „Fortgesetzt bei …" mit „Von vorn"
  const introFertig = useRef(false);

  // Spuren
  const [tonSpur, setTonSpur] = useState(null);
  const [utSpur, setUtSpur] = useState(null);
  const [utSucher, setUtSucher] = useState(null);
  const [utText, setUtText] = useState(null);
  const [utLaedt, setUtLaedt] = useState(null);   // Text, solange geladen wird
  const [utFehler, setUtFehler] = useState(null);
  const [tonFehler, setTonFehler] = useState(null);

  const offsetRef = useRef(0);   // beim Umwandeln: Startpunkt des Datenstroms
  const modeRef = useRef("direct");
  const posRef = useRef(0);
  const durRef = useRef(0);
  const lebtRef = useRef(true);
  const versteckRef = useRef(null);
  const tonRef = useRef(null);   // aktuelle Tonspur für den Umwandel-Neustart
  const quelleRef = useRef(null);
  const ladeKette = useRef(Promise.resolve());
  const laufWunsch = useRef(true);
  const fortschrittRef = useRef(null); // only confirmed positions, never stale/loading events
  const letzterSprung = useRef(0), sprungUhr = useRef(null);
  const naechsterFokus = useRef("player:pause");

  /** Jeder Zugriff auf das native Player-Objekt — niemals ungeschützt. */
  const safe = useCallback((fn, fallback = undefined) => {
    if (!lebtRef.current) return fallback;
    try { return fn(); } catch { return fallback; }
  }, []);

  useEffect(() => {
    lebtRef.current = true;
    return () => {
      lebtRef.current = false;
      if (versteckRef.current) clearTimeout(versteckRef.current);
      if (hudTimer.current) clearTimeout(hudTimer.current);
      clearTimeout(rettung.current.timer); clearTimeout(sprungUhr.current);
    };
  }, []);

  /** Kann das Gerät die Datei mit dieser Tonspur selbst abspielen? */
  const direktGeht = useCallback((ton = tonRef.current) => bildGeht.current && !(ton?.codec && stumm.current.has(ton.codec)), []);

  const messen = useCallback((hoechstalter) => leitungMessen({ base, token: conn?.token, profil: conn?.profile, mobil: mobilRef.current, hoechstalter }), [base, conn?.token, conn?.profile]);
  /** Neue Automatik für diese Datei; liefert die Startstufe. */
  const automatikStarten = useCallback((i, kbps) => {
    let stufen = qualityLevels(i);
    // 4K, das dieses Gerät nicht direkt spielt, müsste der Server in voller Größe
    // umrechnen. Das schafft kaum ein NAS in Echtzeit.
    if (!direktGeht() && (i.height || 0) > 1088 && stufen.length > 1) stufen = stufen.slice(1);
    automatik.current = createAutoQuality(stufen);
    kbpsRef.current = kbps;
    return automatik.current.start(kbps, { cellular: mobilRef.current }).id;
  }, [direktGeht]);

  /* ── Infos und gespeicherten Fortschritt holen ─────────────────────── */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Messen läuft neben den ohnehin nötigen Anfragen, damit nichts später startet.
      const leitung = mobileDaten().then(async (mobil) => {
        mobilRef.current = mobil;
        const wahl = einstellungenJetzt()[mobil ? "qualitaetMobil" : "qualitaet"] || "auto";
        return { wahl, kbps: wahl === "auto" ? await messen() : null };
      });
      const [i, fortschritt, { wahl, kbps }, gewaehlt, ohneTon] = await Promise.all([
        api(`/api/play/${type}/${id}`),
        api("/api/progress"),
        leitung,
        spurwahlLaden(conn?.serverId || base, conn?.profile, reihe),
        playerDevice.silentAudio(),
      ]);
      if (cancelled || !lebtRef.current) return;
      if (!i || i.error || typeof i.directUrl !== "string" || typeof i.transcodeUrl !== "string") {
        throw new Error(i?.error || "Der Server hat keine gültigen Medieninformationen geliefert.");
      }
      const gemerkt = (Array.isArray(fortschritt) ? fortschritt : []).find((x) => x.mediaType === type && x.refId === +id);
      const bei = merkzettel.current.position ?? (
        gemerkt && !gemerkt.watched && gemerkt.position > (E.fortsetzenAb || 30) &&
        gemerkt.position < (gemerkt.duration || 1e9) * 0.95
          ? gemerkt.position : 0);

      // Spuren nach den Vorlieben vorbelegen
      const ton = waehleTon(i.spuren?.audio, E.tonSprache, gewaehlt.audio);
      tonRef.current = ton;
      setTonSpur(ton);
      setUtSpur(waehleUntertitel(i.spuren?.sub, E.utSprache, E.utAn, gewaehlt.sub));

      // Die Server-Angabe beschreibt Browser. Android kann mit seinen nativen
      // Decodern oft auch MKV/HEVC/E-AC3 direkt spielen. Erst ein echter
      // Decoderfehler rechtfertigt die teure Umwandlung auf dem Server.
      bildGeht.current = !!(i.direct || (Platform.OS === "android" && ANDROID_BILD.includes(i.vcodec)));
      stumm.current = i.direct ? new Set() : ohneTon;
      const start = wahl === "auto" ? automatikStarten(i, kbps) : availableQuality(i, wahl);
      stufeRef.current = start; setStufe(start); setQualitaet(wahl);
      const direkt = start === "original" && direktGeht();
      modeRef.current = direkt ? "direct" : "transcode";
      offsetRef.current = direkt ? 0 : bei;
      posRef.current = bei;
      durRef.current = Number.isFinite(i.duration) && i.duration > 0 ? i.duration : 0;

      setResume(bei);
      setFortgesetzt(bei > 0 && merkzettel.current.position == null);
      setDauer(durRef.current);
      setPos(bei);
      setInfo(i);
      setPreview(i.trickplay && i.trickplayUrl ? { ...i.trickplay, url: i.trickplayUrl } : null);
    })().catch((e) => {
      if (!cancelled && lebtRef.current) { setFehler(e.message || "Medien konnten nicht geladen werden."); setPuffert(false); }
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, type, id]);

  // Continue/history entries carry the show ID, but no prebuilt episode queue.
  useEffect(() => {
    if (type !== "episode" || !showId || (initialNextEp !== undefined && initialPrevEp !== undefined)) return;
    let cancelled = false;
    setFolgenFehler(false);
    api(`/api/shows/${showId}`).then((data) => {
      if (!cancelled && lebtRef.current) {
        const episodes = data.seasons.flatMap(s => s.episodes);
        if (initialNextEp === undefined) setNextEp(folgenNach(episodes, +id));
        if (initialPrevEp === undefined) setPrevEp(folgenVor(episodes, +id));
      }
    }).catch(() => { if (!cancelled && lebtRef.current) setFolgenFehler(true); });
    return () => { cancelled = true; };
  }, [api, type, id, showId, initialNextEp, initialPrevEp, folgenVersuch]);

  const quelleFuer = useCallback(
    (i, t) => {
      /* Die Adressen aus /api/play tragen den Zugangsschlüssel bereits in
         sich. Vorher wurde er ein ZWEITES Mal mit "?" angehängt — daraus
         wurde "…?x=1&token=ABC?token=ABC", und der Server las als Token den
         Text "ABC?token=ABC". Mit gesetztem Server-Passwort endete deshalb
         jede Wiedergabe am Handy in einem 401. */
      const dran = (url, zusatz) => `${base}${url}${url.includes("?") ? "&" : "?"}${zusatz}`;
      const profil = encodeURIComponent(conn?.profile ?? 1);
      if (modeRef.current === "direct") return dran(i.directUrl, `profile=${profil}`);
      const a = tonRef.current?.nr ?? 0;
      /* Punkt 2 der Übergabe: Auf iPhone und iPad spielt AVFoundation den
         endlosen fragmentierten MP4-Strom von /api/transcode NICHT ab — das
         Bild bleibt schwarz. Für Apple liefert der Server denselben Inhalt
         als HLS (siehe server/src/hls.js). */
      const weg = (Platform.OS === "ios" || Platform.OS === "android") && i.hlsUrl ? i.hlsUrl : i.transcodeUrl;
      // „Original" kommt hier nur an, wenn das Gerät die Datei nicht direkt kann.
      // Dann auf maximal 1080p: Eine nicht dekodierbare 4K-Datei darf nicht drei
      // ungebremste 4K-Umwandlungen durch Player-Retries auslösen. Scheitert es nur am
      // Ton, reicht der Server das Bild möglichst unverändert durch.
      const nurTon = bildGeht.current && i.vcodec === "h264" && (i.height || 0) <= 1088;
      const q = stufeRef.current === "original" && !nurTon ? "high" : stufeRef.current;
      merkzettel.current.umgewandelt = weg === i.hlsUrl;
      return dran(weg, `profile=${profil}&a=${a}&t=${Math.floor(t)}&q=${q}`);
    },
    [base, conn?.profile, merkzettel],
  );

  const player = useVideoPlayer(null, (p) => {
    if (!p) return;
    p.timeUpdateEventInterval = 0.25;   // flüssige Untertitel
    p.preservesPitch = gestureSettings.preservePitch;
  });
  /* expo-video beschreibt preservesPitch als „standardmäßig an", auf Android steht
     es aber auf false: Beim Halten für 2× klangen Stimmen wie Micky Maus. Deshalb
     immer ausdrücklich setzen — abschaltbar unter „Geschwindigkeit". */
  useEffect(() => { safe(() => { player.preservesPitch = gestureSettings.preservePitch; }); }, [player, safe, gestureSettings.preservePitch]);

  useEffect(() => {
    safe(() => { player.volume = gestureSettings.volumeTarget === "system" && playerDevice.systemVolumeAvailable ? 1 : playerVolume.current; });
  }, [player, safe, gestureSettings.volumeTarget]);

  useEffect(() => {
    if (istTVProdukt) return;
    let active = true;
    const capture = () => brightnessQueue.current.then(() => playerDevice.getBrightness()).then(v => {
      if (active && Number.isFinite(v)) { originalBrightness.current = v; brightnessRef.current = v; setBrightness(v); }
    }).catch(() => {});
    capture();
    playerDevice.getVolume().then(v => { if (active && Number.isFinite(v)) systemVolume.current = v; }).catch(() => {});
    const volumeSub = playerDevice.observeVolume(v => { if(active && Number.isFinite(v))systemVolume.current=v; });
    const restore = () => {
      if (!brightnessDirty.current) return;
      brightnessDirty.current = false;
      const original = originalBrightness.current;
      brightnessQueue.current = brightnessQueue.current.then(() => playerDevice.restoreBrightness(original)).catch(() => {});
    };
    const sub = AppState.addEventListener("change", state => {
      if (state !== "active") { active = false; restore(); }
      else { active = true; capture(); }
    });
    return () => { active = false; sub.remove(); volumeSub.remove(); restore(); einstellungenSichern({ ...einstellungenJetzt(), playerVolume: playerVolume.current }); };
  }, []);

  const showHud = useCallback(text => {
    setHud(text);
    if (hudTimer.current) clearTimeout(hudTimer.current);
    hudTimer.current = setTimeout(() => { if (lebtRef.current) setHud(null); }, 900);
  }, []);

  // Retry preview metadata only on demand; it must never reload playback.
  const previewBusy = useRef(false);
  const refreshPreview = useCallback(() => {
    if (preview || previewBusy.current) return;
    previewBusy.current = true;
    api(`/api/play/${type}/${id}`).then(i => {
      if (lebtRef.current && i?.trickplay && i.trickplayUrl) setPreview({ ...i.trickplay, url: i.trickplayUrl });
    }).catch(() => {}).finally(() => { previewBusy.current = false; });
  }, [api, type, id, preview]);
  useEffect(() => {
    if (!scrubbing || preview) return;
    const timer = setInterval(refreshPreview,2000);
    return () => clearInterval(timer);
  }, [scrubbing, preview, refreshPreview]);

  // A replacement has its own identity. No old stream may update the new
  // offset, and iOS asset loading must not block the UI thread.
  const ladeQuelle = useCallback((i, target) => {
    if (!lebtRef.current || !i) return;
    const offset = modeRef.current === "direct" ? 0 : Math.floor(target);
    const raw = quelleFuer(i, target);
    const source = { uri: `${raw}${raw.includes("?") ? "&" : "?"}ghg_session=${(quelleRef.current?.generation ?? 0) + 1}`,
      generation: (quelleRef.current?.generation ?? 0) + 1, pending: true,
      seek: modeRef.current === "direct" ? target : 0, offset };
    quelleRef.current = source;
    offsetRef.current = offset;
    clearTimeout(rettung.current.timer); clearTimeout(sprungUhr.current);
    rettung.current.timer = null;
    automatik.current?.settle(Date.now());
    setLadeNr(source.generation);
    setPuffert(true); setFehler(null);
    safe(() => player.pause());
    const replace = async () => {
      if (!lebtRef.current || quelleRef.current !== source) return;
      try {
        if (player.replaceAsync) await player.replaceAsync(source.uri);
        else player.replace(source.uri);
        if (!lebtRef.current || quelleRef.current !== source) return;
        player.playbackRate = tempoRef.current;
        if (laufWunsch.current) player.play(); else player.pause();
      } catch (e) {
        if (lebtRef.current && quelleRef.current === source) { setFehler(e.message || "Wiedergabe konnte nicht geladen werden."); setPuffert(false); }
      }
    };
    ladeKette.current = ladeKette.current.then(replace, replace);
  }, [player, quelleFuer, safe]);

  /* Der Strom ist abgerissen (Server hat eine lange pausierte Sitzung geschlossen,
     WLAN kurz weg, Umwandlung unterbrochen): an derselben Stelle neu ansetzen.
     Nach einigen Versuchen ohne Fortschritt ist Schluss. */
  const wiederaufnehmen = useCallback((i, bei, art = "server") => {
    const r = rettung.current;
    if (Math.abs(bei - r.bei) > 5) { r.bei = bei; r.versuche = 0; r.amEnde = false; }
    if (!i || r.versuche >= VERSUCHE[art].length) return false;
    const warten = VERSUCHE[art][r.versuche++], quelle = quelleRef.current;
    if (art === "netz" && r.versuche > 1) setStoerung(true);
    wartetSeit.current = null;                          // jeder Versuch bekommt die volle Frist
    setPuffert(true);
    clearTimeout(r.timer);
    if (!warten) ladeQuelle(i, bei);
    else r.timer = setTimeout(() => { r.timer = null; if (lebtRef.current && quelleRef.current === quelle) ladeQuelle(i, bei); }, warten);
    return true;
  }, [ladeQuelle]);

  /** Das Gerät kann die Datei doch nicht selbst abspielen: ab hier rechnet der Server um. */
  const umwandeln = useCallback((i) => {
    modeRef.current = "transcode";
    if (automatik.current) { const neu = automatikStarten(i, kbpsRef.current); stufeRef.current = neu; setStufe(neu); }
    ladeQuelle(i, posRef.current);
  }, [automatikStarten, ladeQuelle]);

  /** Endgültig gescheitert — mit der Begründung des Servers, wenn er eine hat. */
  const aufgeben = useCallback(async (netz = false) => {
    const quelle = quelleRef.current, grund = quelle?.uri ? await serverGrund(quelle.uri) : null;
    if (!lebtRef.current || quelleRef.current !== quelle) return;
    setPuffert(false);
    // War pausiert, bleibt es beim Knopf: Sonst liefe plötzlich Ton los.
    setFehler(grund || (!netz ? "Dieses Medium konnte nicht abgespielt werden. Bitte erneut versuchen." : laufWunsch.current ? OFFLINE_WAITING : OFFLINE));
  }, []);
  useEffect(() => {
    if (fehler !== OFFLINE_WAITING) return;
    return waitForServer(() => AppState.currentState !== "background" && ping(base, 4000), retry, () => setFehler(OFFLINE));
  }, [fehler, base, retry]);

  /** Andere Stufe an derselben Stelle weiterspielen. */
  const wechsleStufe = useCallback((neu, hinweis) => {
    if (!info || !lebtRef.current || neu === stufeRef.current) return;
    stufenWechsel.current++;
    stufeRef.current = neu; setStufe(neu);
    modeRef.current = neu === "original" && direktGeht() ? "direct" : "transcode";
    ladeQuelle(info, posRef.current);
    if (hinweis) showHud(hinweis);
  }, [info, ladeQuelle, showHud, direktGeht]);

  const waehleQualitaet = useCallback(async (wahl) => {
    setDialog(null); setQualitaet(wahl);
    // Gilt auch für die nächsten Folgen — getrennt für WLAN und mobile Daten.
    einstellungenSichern({ ...einstellungenJetzt(), [mobilRef.current ? "qualitaetMobil" : "qualitaet"]: wahl });
    if (wahl !== "auto") { automatik.current = null; wechsleStufe(availableQuality(info, wahl), `Qualität ${qualityName(info, availableQuality(info, wahl))}`); return; }
    const kbps = await messen();
    if (!lebtRef.current || !info) return;
    const start = automatikStarten(info, kbps);
    wechsleStufe(start, `Automatisch · ${qualityName(info, start)}`);
  }, [info, messen, automatikStarten, wechsleStufe]);

  /* Automatik: einmal pro Sekunde nachsehen, ob es stockt oder reichlich Luft ist. */
  useEffect(() => {
    if (!info) return;
    let misst = false;
    const t = setInterval(async () => {
      const a = automatik.current;
      if (!a || misst || !lebtRef.current || !quelleRef.current) return;
      const puffer = safe(() => player.bufferedPosition), stelle = safe(() => player.currentTime, 0);
      const aktion = a.tick(Date.now(), {
        wantsPlay: laufWunsch.current && AppState.currentState === "active",
        buffering: safe(() => player.status) === "loading",
        ahead: Number.isFinite(puffer) && puffer > 0 ? Math.max(0, puffer - stelle) : null,
      });
      if (!aktion) return;
      misst = true;
      const kbps = await messen(0);
      misst = false;
      if (kbps) kbpsRef.current = kbps;
      if (!lebtRef.current || automatik.current !== a) return;
      const neu = aktion.type === "down" ? a.down(Date.now(), kbps) : a.up(Date.now(), kbps);
      if (neu) wechsleStufe(neu.id, `${aktion.type === "down" ? "Verbindung langsam" : "Verbindung besser"} · jetzt ${qualityName(info, neu.id)}`);
    }, 1000);
    return () => clearInterval(t);
  }, [info, player, safe, messen, wechsleStufe]);

  // Die Vorliebe muss nach dem Laden auch am nativen Decoder ankommen.
  // Nur die Beschriftung zu setzen spielte bisher weiter die Standardspur.
  const nativenTonSetzen = useCallback(() => safe(() => {
    if (modeRef.current !== "direct" || !tonRef.current) return false;
    const spur = (player.availableAudioTracks || [])[tonRef.current.nr];
    if (!spur) return false;
    player.audioTrack = spur;
    return true;
  }, false), [player, safe]);
  useEffect(() => {
    if (!player?.addListener) return;
    const a = player.addListener("availableAudioTracksChange", nativenTonSetzen);
    const b = player.addListener("sourceLoad", () => { nativenTonSetzen(); safe(() => { player.subtitleTrack = null; }); });
    return () => { a.remove(); b.remove(); };
  }, [player, nativenTonSetzen, safe]);


  /* ── Untertitel holen, sobald eine Spur gewählt ist ────────────────── */
  useEffect(() => {
    let abgebrochen = false;
    setUtFehler(null); setUtSucher(null); setUtText(null); setUtLaedt(null);
    if (!utSpur) return;
    if (!info?.untertitelUrl) { setUtFehler("Der Server liefert für diese Spur keine Untertiteladresse."); return; }
    setUtLaedt("Untertitel werden geladen …");
    const tr = info.untertitelUrl.includes("?") ? "&" : "?", abbruch = new AbortController();
    untertitelHolen(`${base}${info.untertitelUrl}${tr}track=${utSpur.id}`.replace(base + base, base),
      { signal: abbruch.signal, melden: (text) => { if (!abgebrochen) setUtLaedt(text); } })
      .then((s) => { if (!abgebrochen) { setUtSucher(s); setUtLaedt(null); } })
      .catch((e) => { if (!abgebrochen) { setUtLaedt(null); setUtFehler(e.message); } });
    return () => { abgebrochen = true; abbruch.abort(); };
  }, [utSpur, info, base]);

  /* ── Laufende Werte spiegeln ───────────────────────────────────────── */
  useEffect(() => {
    if (!player?.addListener) return;
    const abos = [];
    const beendet = () => {
      const d = durRef.current;
      laufWunsch.current = false; setLaeuft(false); setPuffert(false);
      // ExoPlayer can be ended with playWhenReady still true. A later seek
      // would otherwise restart silently while the UI continues to say Play.
      safe(() => player.pause());
      if (d > 0) { posRef.current = d; setPos(d); fortschrittRef.current = { position: d, duration: d }; }
      endeRef.current?.();
    };
    try {
      abos.push(player.addListener("sourceLoad", (e) => {
        const source = quelleRef.current;
        const uri = typeof e?.videoSource === "string" ? e.videoSource : e?.videoSource?.uri;
        if (!lebtRef.current || !source || uri !== source.uri) return;
        /* Kein Decoder für dieses Bild (etwa AV1 oder Dolby Vision)? Dann meldet ExoPlayer
           keinen Fehler, sondern spielt nur den Ton zu schwarzem Bild. „Nicht unterstützt"
           heißt aber auch „über den Angaben des Herstellers" und läuft dann oft trotzdem.
           Deshalb kurz spielen lassen und nachsehen, ob ein Bild kommt (timeUpdate). */
        const bilder = e?.availableVideoTracks;
        source.bildPruefen = Platform.OS === "android" && modeRef.current === "direct" && Array.isArray(bilder) && bilder.every((b) => b.isSupported === false);
        source.pending = false;
        /* Bei Direktwiedergabe kennt der Player die echte Länge der Datei. Die
           Angabe des Servers kann von einer früheren, kürzeren Fassung stammen —
           dann endete die Zeitleiste zu früh. */
        if ((modeRef.current === "direct" || !durRef.current) && Number.isFinite(e.duration) && e.duration > 0) {
          durRef.current = source.offset + e.duration; setDauer(durRef.current);
        }
        safe(() => { player.currentTime = source.seek; player.playbackRate = tempoRef.current; });
        if (source.seek === 0) source.seek = null;
        safe(() => laufWunsch.current ? player.play() : player.pause());
        setLaeuft(laufWunsch.current);
        setPuffert(safe(() => player.status) !== "readyToPlay");
      }));
      abos.push(player.addListener("timeUpdate", () => {
        const source = quelleRef.current;
        if (!lebtRef.current || !source || source.pending) return;
        // Read current native state rather than a queued event from an old seek.
        const nativeTime = safe(() => player.currentTime);
        if (!Number.isFinite(nativeTime) || nativeTime < 0) return;
        if (source.seek != null) {
          if (Math.abs(nativeTime - source.seek) > 2) return;
          source.seek = null;
        }
        if (source.bildPruefen) {
          source.bildAb ??= nativeTime;
          if (nativeTime - source.bildAb > 1.5) {
            source.bildPruefen = false;
            if (!safe(() => player.videoTrack)) { bildGeht.current = false; umwandeln(info); return; }
          }
        }
        setStoerung(false);
        const p = source.offset + nativeTime;
        // Native status/source notifications can arrive in either order. Read
        // readiness again from the current engine so a playing stream cannot
        // remain on the 45-second loading watchdog after its ready event.
        if (safe(() => player.status) === "readyToPlay" || Math.abs(p-posRef.current) > .05) setPuffert(false);
        posRef.current = durRef.current ? Math.min(p, durRef.current) : p;
        setPos(posRef.current);
        if (durRef.current > 0) fortschrittRef.current = { position: posRef.current, duration: durRef.current };
        merkzettel.current.position = posRef.current;
      }));
      abos.push(player.addListener("playingChange", (e) => {
        if (!lebtRef.current || !quelleRef.current || quelleRef.current.pending) return;
        const playing = !!(typeof e === "object" ? e?.isPlaying : e);
        // isPlaying also becomes false while buffering. It is not a pause command.
        setLaeuft(safe(() => player.status) === "loading" ? laufWunsch.current : playing);
      }));
      abos.push(player.addListener("playToEnd", () => {
        if (!lebtRef.current || !quelleRef.current || quelleRef.current.pending) return;
        /* „Zu Ende" kommt auch, wenn der umgewandelte Strom mittendrin abreißt.
           Fehlt noch ein ganzes Stück, ist das kein Ende, sondern eine Störung. */
        const bei = posRef.current, d = durRef.current;
        if (modeRef.current !== "direct" && d > 0 && bei < d - Math.max(5, d * 0.01) && wiederaufnehmen(info, bei)) { rettung.current.amEnde = true; return; }
        beendet();
      }));
      abos.push(player.addListener("statusChange", (e) => {
        if (!lebtRef.current || !quelleRef.current) return;
        const s = typeof e === "object" ? e?.status : e;
        if (s === "loading") setPuffert(true);
        if (s === "readyToPlay" && !quelleRef.current?.pending) setPuffert(false);
        if (s !== "error" || !info) return;
        const text = String(e?.error?.message || ""), nummer = ANTWORT.exec(text)?.[1];
        if (!nummer && NETZFEHLER.test(text)) {
          // Nur ein Aussetzer der Leitung: auf demselben Weg weiter, nicht umwandeln.
          if (!wiederaufnehmen(info, posRef.current, "netz")) void aufgeben(true);
        } else if (modeRef.current === "direct") {
          if (!nummer) { bildGeht.current = false; umwandeln(info); }
          // Der Server gibt die Datei nicht heraus (Platte weg, überlastet): Umwandeln hülfe nicht.
          else if (nummer[0] !== "5" || !wiederaufnehmen(info, posRef.current)) void aufgeben();
        } else if (rettung.current.amEnde && Math.abs(posRef.current - rettung.current.bei) <= 5) {
          // Auch der Neustart liefert ab hier nichts mehr: Die Datei ist kürzer als
          // angegeben. Das IST das Ende — kein Fehlerbildschirm nach dem Abspann.
          beendet();
        } else if (!wiederaufnehmen(info, posRef.current)) {
          void aufgeben();
        }
      }));
    } catch {}
    return () => abos.forEach((a) => { try { a?.remove?.(); } catch {} });
  }, [player, info, umwandeln, wiederaufnehmen, aufgeben, safe, merkzettel]);

  // Subscribe before replacing: very fast/native cached loads can emit immediately.
  useEffect(() => {
    if (info) ladeQuelle(info, resume);
    // Loading is tied to the selected media, not to playback-rate changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info, player, resume]);

  // Auch ein nicht antwortender Stream muss enden koennen. Native Player
  // melden in diesem Fall mitunter nur 'loading', aber niemals 'error'.
  useEffect(() => {
    if (!puffert) { wartetSeit.current = null; stufenWechsel.current = 0; }
    if (!puffert || !info || fehler) return;
    // Schaltet die Automatik gerade herunter, bekommt die kleinere Stufe etwas mehr
    // Zeit — insgesamt aber nie länger als anderthalb Minuten.
    wartetSeit.current ??= Date.now();
    const frist = 45000 + Math.min(3, stufenWechsel.current) * 15000 - (Date.now() - wartetSeit.current);
    const t = setTimeout(() => {
      if (rettung.current.timer) return;                // gleich folgt ein neuer Versuch
      setFehler(`Der Videostream antwortet seit ${Math.round((Date.now() - (wartetSeit.current ?? Date.now())) / 1000)} Sekunden nicht. Bitte erneut versuchen, unter „Qualität“ eine kleinere Stufe wählen oder den Medienserver prüfen.`);
      automatik.current = null;
      setPuffert(false); setLaeuft(false);
      quelleRef.current = null;
      safe(() => player.pause());
      ladeKette.current = ladeKette.current.then(() => { if (lebtRef.current) return player.replaceAsync ? player.replaceAsync(null) : player.replace(null); }).catch(() => {});
    }, Math.max(0, frist));
    return () => clearTimeout(t);
  }, [puffert, info, fehler, player, safe, ladeNr]);

  /* ── Untertiteltext zur aktuellen Stelle bestimmen ─────────────────── */
  useEffect(() => {
    if (!utSucher) { setUtText(null); return; }
    const neu = utSucher.beiZeit(pos, subtitleStyle.delaySeconds);
    setUtText((alt) => (alt === neu ? alt : neu));
  }, [pos, utSucher, subtitleStyle.delaySeconds]);

  /* ── Fortschritt sichern ───────────────────────────────────────────── */
  const fortschrittSchreiben = useMemo(() => erzeugeFortschrittsSicherung((body) =>
    api("/api/progress", { method: "POST", body })), [api]);
  const sichern = useCallback(
    () => {
      const confirmed = fortschrittRef.current;
      if (!confirmed || type === "extra") return; // Bonusmaterial hat keinen Fortschritt
      const { duration: d, position: p } = confirmed;
      fortschrittSchreiben({ mediaType: type, refId: +id, position: p, duration: d, watched: p >= d * 0.95 });
    },
    [fortschrittSchreiben, type, id],
  );
  useEffect(() => {
    const t = setInterval(() => sichern(), 10000);
    return () => { clearInterval(t); sichern(); };
  }, [sichern]);

  /* ── Bedienleiste ein- und ausblenden ──────────────────────────────── */
  /* Ob die Leiste gehen darf, zählt erst, wenn die Zeit um ist. Vorher stand das schon beim
     Stellen der Uhr fest, mit dem Stand VOR dem Tastendruck: Fünf Sekunden nach dem Anhalten
     war am Fernseher nichts mehr zu sehen, was auf Pause hindeutet. */
  const leisteBleibt = useRef(false);
  leisteBleibt.current = !laeuft || puffert || !!dialog;
  const wecken = useCallback(() => {
    setLeisteAn(true);
    clearTimeout(versteckRef.current);
    const nach = (E.leisteAus ?? 5) * 1000;
    if (nach > 0) versteckRef.current = setTimeout(() => { if (!leisteBleibt.current && !scrubbingRef.current) setLeisteAn(false); }, nach);
  }, [E.leisteAus]);
  useEffect(() => { wecken(); }, [wecken, laeuft, puffert, dialog, scrubbing]);


  /* ── Steuerung ─────────────────────────────────────────────────────── */
  const springeAuf = useCallback((t) => {
    if (!info || !Number.isFinite(t)) return;
    const ziel = Math.max(0, Math.min(t, durRef.current || t));
    wartetSeit.current = null; stufenWechsel.current = 0;
    automatik.current?.settle(Date.now());
    posRef.current = ziel;
    merkzettel.current.position = ziel;
    setFortgesetzt(false);
    setPos(ziel);
    const jetzt = Date.now(), schnell = jetzt - letzterSprung.current < 700;
    letzterSprung.current = jetzt;
    clearTimeout(sprungUhr.current);
    if (modeRef.current === "direct") {
      if (quelleRef.current) quelleRef.current.seek = ziel;
      if (!quelleRef.current?.pending) safe(() => { player.currentTime = ziel; if (laufWunsch.current) player.play(); else player.pause(); });
    } else if (!schnell) ladeQuelle(info, ziel);
    else {
      /* Beim Umwandeln startet jeder Sprung auf dem Server eine neue Berechnung. Wer
         fünfmal hintereinander „vor" drückt, meint aber einen einzigen Sprung. */
      quelleRef.current = { ...quelleRef.current, uri: null, pending: true };
      setPuffert(true);
      sprungUhr.current = setTimeout(() => { if (lebtRef.current) ladeQuelle(info, posRef.current); }, 350);
    }
    wecken();
  }, [player, info, ladeQuelle, safe, wecken, merkzettel]);

  const springeUm = useCallback((d) => springeAuf(posRef.current + d), [springeAuf]);

  const anHalten = useCallback(() => {
    // Nach dem Ende heißt „Abspielen": noch einmal von vorn.
    if (!laufWunsch.current && durRef.current > 0 && posRef.current >= durRef.current - 0.5) {
      laufWunsch.current = true; setLaeuft(true);
      springeAuf(0);
      return;
    }
    // Solange noch gar keine Quelle da ist, zählt nur der Wunsch: Wer sofort „Pause"
    // drückte, bekam die Folge sonst trotzdem abgespielt.
    const waiting = !quelleRef.current || quelleRef.current.pending || safe(() => player.status) === "loading";
    laufWunsch.current = !(waiting ? laufWunsch.current : safe(() => player.playing, laufWunsch.current));
    setLaeuft(laufWunsch.current);
    setPuls((n) => n + 1);
    safe(() => laufWunsch.current ? player.play() : player.pause());
    wecken();
  }, [player, safe, wecken, springeAuf]);

  /* Anhalten, wenn niemand mehr zuschaut: App verlassen, Bildschirm aus, Kopfhörer
     abgezogen. expo-video tut das nur, wenn das Bild gerade läuft — wer die App beim
     Laden verließ, hörte die Folge kurz darauf aus der Hosentasche. */
  useEffect(() => {
    const anhalten = () => {
      if (!lebtRef.current) return;
      laufWunsch.current = false; setLaeuft(false);
      safe(() => player.pause());
      sichern();
    };
    if (AppState.currentState === "background") anhalten();
    const app = AppState.addEventListener("change", (z) => { if (z === "background") anhalten(); });
    const kopfhoerer = playerDevice.onUnplugged(anhalten);
    return () => { app.remove(); kopfhoerer.remove(); };
  }, [player, safe, sichern]);

  // Bildschirm nur wach halten, solange etwas läuft — in der Pause darf er ausgehen.
  const wach = laeuft && !fehler;
  useEffect(() => {
    if (!wach) return;
    Promise.resolve(wachhalten?.activateKeepAwakeAsync?.("ghgflix-player")).catch(() => {});
    return () => { Promise.resolve(wachhalten?.deactivateKeepAwake?.("ghgflix-player")).catch(() => {}); };
  }, [wach]);

  const verlassen = useCallback(() => {
    sichern();
    lebtRef.current = false;
    pop();
  }, [sichern, pop]);

  const naechsteFolge = useCallback(() => {
    if (!nextEp || !lebtRef.current) return;
    sichern();
    lebtRef.current = false;
    push({
      name: "play", replace: true, type: "episode", id: nextEp.id, title, showId,
      subtitle: nextEp.subtitle ?? ((nextEp.se || "") + (nextEp.title ? " · " + nextEp.title : "")),
      nextEp: nextEp.next ?? null,
      prevEp: { id: +id, subtitle, prev: prevEp ?? null },
    });
  }, [nextEp, prevEp, sichern, push, title, subtitle, id, showId]);

  const vorherigeFolge = useCallback(() => {
    if (!prevEp || !lebtRef.current) return;
    sichern(); lebtRef.current = false;
    push({ name: "play", replace: true, type: "episode", id: prevEp.id, title, showId,
      subtitle: prevEp.subtitle ?? ((prevEp.se || "") + (prevEp.title ? " · " + prevEp.title : "")),
      prevEp: prevEp.prev ?? null, nextEp: { id: +id, subtitle, next: nextEp ?? null },
    });
  }, [prevEp, nextEp, sichern, push, id, title, subtitle, showId]);

  const tapControls = () => {
    if (dialog) return;
    if (versteckRef.current) clearTimeout(versteckRef.current);
    if (leisteAn) setLeisteAn(false); else wecken();
  };
  const gestures = {
    settings: () => gestureSettings, canHold: () => laeuft && !puffert && !dialog,
    onTap: tapControls,
    onSeek: seconds => { springeUm(seconds); showHud(`${seconds > 0 ? "+" : "−"}${Math.abs(seconds)} Sek`); },
    onHold: active => {
      tempoRef.current = active ? gestureSettings.holdRate : tempo;
      setHolding(active); safe(() => { player.playbackRate = tempoRef.current; });
    },
    onSwipe: (kind, delta) => {
      if (kind === "brightness") {
        const native = playerDevice.brightnessAvailable && originalBrightness.current != null;
        const level = Math.max(native ? .05 : .1, Math.min(1, brightnessRef.current + delta));
        brightnessRef.current = level; setBrightness(level);
        if (native) { brightnessDirty.current = true; brightnessQueue.current = brightnessQueue.current.then(() => lebtRef.current ? playerDevice.setBrightness(brightnessRef.current) : undefined).catch(() => showHud("Helligkeit konnte nicht geändert werden")); }
        showHud(`${native ? "Helligkeit" : "Bildhelligkeit"} ${Math.round(level*100)} %`);
      } else {
        const system = gestureSettings.volumeTarget === "system" && playerDevice.systemVolumeAvailable;
        const ref = system ? systemVolume : playerVolume;
        ref.current = Math.max(0, Math.min(1, ref.current + delta));
        if (system) playerDevice.setVolume(ref.current).catch(() => showHud("Systemlautstärke nicht verfügbar"));
        else safe(() => { player.volume = ref.current; });
        showHud(`${system ? "Systemlautstärke" : "GHGFlix"} ${Math.round(ref.current*100)} %`);
      }
    },
  };

  /* ── Nächste Folge von selbst starten ──────────────────────────────────
     Früher bei 95 % der Laufzeit — bei 45 Minuten fehlten so gut zwei Minuten.
     Jetzt läuft die Folge wirklich zu Ende (playToEnd). Die Karte davor kündigt
     den Wechsel an und lässt ihn abbrechen. Nur wer in den Einstellungen „Abspann
     überspringen" wählt, springt früher. */
  const automatischWeiter = !!E.autoNaechste && !!nextEp && !karteWeg;
  const rest = dauer > 0 ? dauer - pos : Infinity;
  const vorher = E.naechsteVorher || 0;
  const karte = automatischWeiter && !fehler && rest <= vorher + KARTE_AB && rest > 0 && dauer > 60;
  const endeRef = useRef(null);
  endeRef.current = () => { if (automatischWeiter) naechsteFolge(); else wecken(); };
  const abspannWeg = automatischWeiter && vorher > 0 && dauer > vorher * 4 && rest <= vorher && !scrubbing;
  useEffect(() => { if (abspannWeg) naechsteFolge(); }, [abspannWeg, naechsteFolge]);

  /* ── Intro überspringen (Kapitel, Erkennung oder von Hand gesetzt) ─────── */
  const intro = info?.intro || null;
  const imIntro = !!intro && pos >= intro.start - 0.5 && pos < intro.end - 1;
  const introWeg = useCallback(() => { introFertig.current = true; if (intro) springeAuf(intro.end); }, [intro, springeAuf]);
  useEffect(() => { if (E.introAutomatisch && imIntro && !introFertig.current && laeuft && !puffert) introWeg(); }, [E.introAutomatisch, imIntro, laeuft, puffert, introWeg]);

  /* Ohne Hinweis wirkte eine fortgesetzte Folge wie eine mit abgeschnittenem Anfang. */
  const vonVorn = fortgesetzt && !imIntro && !karte && pos < resume + 12;

  /* ── Tonspur wechseln ──────────────────────────────────────────────── */
  const tonWaehlen = useCallback((kennung) => {
    const spur = (info?.spuren?.audio || []).find((s) => s.id === kennung);
    if (!spur || spur.id === tonRef.current?.id) return;
    const vorher = tonRef.current;
    tonRef.current = spur;
    setTonFehler(null);

    if (modeRef.current === "direct" && direktGeht()) {
      /* Bei Direktwiedergabe schaltet expo-video die eingebettete Spur
         selbst um — ohne Neuladen und ohne Aussetzer. */
      if (nativenTonSetzen()) { setTonSpur(spur); spurMerken({ audio: trackChoice(spur) }); }
      else { tonRef.current = vorher; setTonFehler("Diese Tonspur ist am Player noch nicht verfügbar. Bitte kurz warten und erneut wählen."); }
      return;
    }
    /* Beim Umwandeln entscheidet der Server, welche Spur im Strom landet.
       Also an derselben Stelle neu anfordern — die Position bleibt erhalten.
       Kann das Gerät nur eine der Spuren selbst, wechselt dabei auch der Weg. */
    modeRef.current = stufeRef.current === "original" && direktGeht() ? "direct" : "transcode";
    setTonSpur(spur);
    spurMerken({ audio: trackChoice(spur) });
    ladeQuelle(info, posRef.current);
    wecken();
  }, [info, nativenTonSetzen, ladeQuelle, wecken, direktGeht, spurMerken]);

  /* ── Untertitel wechseln ───────────────────────────────────────────── */
  const utWaehlen = useCallback((kennung) => {
    if (kennung === "aus") { setUtSpur(null); setUtSucher(null); setUtText(null); spurMerken({ sub: null }); return; }
    const spur = (info?.spuren?.sub || []).find((s) => s.id === kennung);
    if (spur) { setUtSpur({ ...spur }); spurMerken({ sub: trackChoice(spur) }); }
    wecken();
  }, [info, wecken, spurMerken]);

  const setzeTempo = useCallback((v) => {
    setTempo(v);
    sitzungswahlMerken(reihe, { tempo: v });
    safe(() => { player.playbackRate = v; });
    setDialog(null);
  }, [player, safe, reihe]);

  const dialogZurueck = () => oeffne(dialogVon.current);

  useFernbedienungVorher((taste) => {
    if (dialog) return false;
    // Ist nur „Intro überspringen" bzw. „Nächste Folge" zu sehen, gilt OK dafür.
    if (!leisteAn && taste === "select" && (imIntro || karte)) { if (imIntro) introWeg(); else naechsteFolge(); return true; }
    wecken();
    if (leisteAn) return false;
    if (taste === "select") anHalten();
    else if (taste === "left" || taste === "right") {
      // Die Auswahl gehört dann auf den Balken: Der nächste Druck soll weiter spulen und
      // nicht zwischen den Knöpfen wandern.
      naechsterFokus.current = "player:balken";
      springeUm(taste === "left" ? -(E.sprungZurueck || 10) : E.sprungVor || 30);
    }
    return true;
  });

  /* ── Fernbedienung: Medientasten wirken immer ──────────────────────── */
  useFernbedienung((taste) => {
    switch (taste) {
      case "playPause": anHalten(); break;
      case "fastForward": springeUm(E.sprungVor || 30); break;
      case "rewind": springeUm(-(E.sprungZurueck || 10)); break;
      case "next": naechsteFolge(); break;
      case "previous": if (prevEp) vorherigeFolge(); else springeAuf(0); break;
      case "stop": verlassen(); break;
      case "info": oeffne(dialog === "info" ? null : "info"); break;
      default: wecken();
    }
  });

  useEffect(() => {
    const ab = BackHandler.addEventListener("hardwareBackPress", () => {
      if (dialog) { dialogZurueck(); return true; }
      verlassen(); return true;
    });
    return () => ab.remove();
  }, [dialog, verlassen]);
  useDialog(!!dialog, dialogZurueck);

  /* ── Fortschrittsbalken als Fokus-Element ──────────────────────────── */
  const balkenRichtung = useCallback((r) => {
    if (r === "left") { springeUm(-(E.sprungZurueck || 10)); return true; }
    if (r === "right") { springeUm(E.sprungVor || 30); return true; }
    return false;
  }, [springeUm, E.sprungVor, E.sprungZurueck]);

  const balkenAn = useFokusElement({
    bereich: "inhalt", zeile: 0, spalte: 0,
    onPress: anHalten,
    aufRichtung: balkenRichtung,
    id: "player:balken",
    uebersprigen: !leisteAn || !!fehler || !!videoLadeFehler || !VideoView,
  });

  // Nach der Balken-Anmeldung: sie übernimmt zuerst die vorgemerkte Position.
  useEffect(() => {
    // OK im Player soll bei Play/Pause landen. Der erste registrierte Knopf
    // war bisher Zurueck; nach erneutem Einblenden konnte OK dadurch den Film
    // verlassen, statt ihn anzuhalten.
    if (!leisteAn || fehler) return;
    fokusSystem?.kern.setzen(naechsterFokus.current);
    naechsterFokus.current = "player:pause";
  }, [leisteAn, fehler, fokusSystem]);

  /* ── Anzeige ───────────────────────────────────────────────────────── */
  const tonListe = info?.spuren?.audio || [];
  const kapitel = info?.kapitel || [];
  const schmal = width < 430;
  const laufendeStufe = info && stufe ? qualityName(info, stufe) : "";
  const qualitaetText = qualitaet === "auto" ? (schmal || !laufendeStufe ? "Auto" : `Auto · ${laufendeStufe}`) : laufendeStufe || "Qualität";

  if (fehler) return <View style={[st.center, { padding: 30, gap: 10 }]}>
    <Text style={[st.h2, { textAlign: "center" }]}>Wiedergabe nicht verfügbar</Text>
    <Text accessibilityRole="alert" style={[st.fliess, { textAlign: "center", maxWidth: 520, marginBottom: 12 }]}>{fehler}</Text>
    <FKnopf zeile={0} spalte={0} onPress={retry} style={[st.knopf, st.knopfHaupt]} fokusStil={st.fokus}><Text style={[st.knopfText, st.knopfTextHaupt]}>Erneut versuchen</Text></FKnopf>
    <FKnopf zeile={1} spalte={0} onPress={verlassen} style={st.knopf} fokusStil={st.fokus}><Text style={st.knopfText}>Zurück</Text></FKnopf>
  </View>;

  if (videoLadeFehler || !VideoView) {
    return (
      <View style={[st.center, { padding: 30 }]}>
        <Text style={[st.h2, { textAlign: "center", marginBottom: 10 }]}>
          Wiedergabe nicht verfügbar
        </Text>
        <Text style={[st.gedaempft, { textAlign: "center", marginBottom: 20 }]}>
          {fehler || `Das Video-Modul konnte nicht geladen werden: ${videoLadeFehler}`}
        </Text>
        {info && <FKnopf onPress={retry} spalte={0} zeile={0} style={[st.knopf, st.knopfHaupt, { marginBottom: 12 }]} fokusStil={st.fokus}>
          <Text style={[st.knopfText, st.knopfTextHaupt]}>Erneut versuchen</Text>
        </FKnopf>}
        <FKnopf onPress={pop} spalte={0} zeile={1} style={[st.knopf, st.knopfHaupt]} fokusStil={st.fokus}>
          <Text style={[st.knopfText, st.knopfTextHaupt]}>Zurück</Text>
        </FKnopf>
      </View>
    );
  }

  /* Das Bild füllt den ganzen Schirm, auch neben Kamera-Aussparung und Rundungen; nur die
     Knöpfe halten Abstand. Die App selbst (App.js) lässt diese Ränder sonst überall frei. */
  const seiten = { paddingLeft: M.rand + rand.left, paddingRight: M.rand + rand.right };
  return (
    <View style={[st.playerWurzel, { marginTop: -rand.top, marginBottom: -rand.bottom, marginLeft: -rand.left, marginRight: -rand.right }]}>
      {Platform.OS === "ios" && <StatusBar hidden />}
      <VideoView
        style={{ flex: 1 }}
        player={player}
        contentFit={bildmodus}
        nativeControls={false}
        fullscreenOptions={{ enable: false }}
        pointerEvents="none"
      />

      {!playerDevice.brightnessAvailable && brightness < 1 && <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "#000", opacity: 1-brightness }}/>}
      {istTVProdukt ? <Pressable testID="player-wecken" accessible={!leisteAn} accessibilityRole="button" accessibilityLabel="Bedienelemente anzeigen" focusable={false} onPress={wecken} style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}/> : <PlayerGestureSurface callbacks={gestures} visible={leisteAn} width={width} height={height} enabled={!dialog}/>}
      {(holding || hud) && <Plopp k={holding ? "halten" : String(hud).replace(/\d+/g, "")} gleich von={0.6} style={{ position: "absolute", top: "22%", alignSelf: "center" }}><View pointerEvents="none" style={{ padding: 12, borderRadius: 10, backgroundColor: "#000b" }}><Text style={{ color: "white", fontSize: 18 }}>{holding ? `${gestureSettings.holdRate}× · zum Beenden loslassen` : hud}</Text></View></Plopp>}
      {!puffert && <Puls nr={puls}><Icon name={laeuft ? "play" : "pause"} size={34} /></Puls>}

      {puffert && (
        <View pointerEvents="none" style={[st.center, { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "transparent" }]}>
          <ActivityIndicator size="large" color={C.red} />
          {stoerung && <Text accessibilityRole="alert" style={{ color: "white", fontSize: F(14), fontWeight: "600", marginTop: 16 }}>Verbindung unterbrochen – neuer Versuch …</Text>}
        </View>
      )}

      {/* ── Untertitel ────────────────────────────────────────────────── */}
      {!!utText && (
        <View
          pointerEvents="none"
          style={{
            position: "absolute", left: "6%", right: "6%",
            // Die neue zweizeilige Bedienung darf den Untertitel nicht überdecken.
            bottom: leisteAn ? rand.bottom + (kompakt ? 140 : 180) : `${subtitleStyle.bottomPercent}%`,
            alignItems: "center",
          }}
        >
          <SubtitleText value={subtitleStyle} baseSize={gross ? 30 : 18} text={utText}/>
        </View>
      )}

      {/* ── Kopfzeile ─────────────────────────────────────────────────── */}
      {leisteAn && (
        <Auftritt von="oben" weg={18} pointerEvents="box-none" style={[st.playerKopf, seiten, { paddingTop: st.playerKopf.paddingTop + rand.top }]}>
          <FokusReihe zeile={-1}>
            <FKnopf
              spalte={0}
              onPress={verlassen}
              style={[st.rundKnopf, { minWidth: 40, height: 40 }]}
              fokusStil={st.fokus}
              id="player:zurueck" accessibilityLabel="Wiedergabe verlassen"
            >
              <Icon name="back" />
            </FKnopf>
          </FokusReihe>
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={st.playerTitel}>{title}</Text>
            {!!subtitle && <Text numberOfLines={1} style={st.playerUnter}>{subtitle}</Text>}
          </View>
        </Auftritt>
      )}

      {/* ── Bedienleiste ──────────────────────────────────────────────── */}
      {leisteAn && (
        <Auftritt weg={24} pointerEvents="box-none" style={[st.playerFuss, seiten, { paddingBottom: st.playerFuss.paddingBottom + rand.bottom }]}>
          {folgenFehler && <View><Text style={st.gedaempft}>Folgenliste konnte nicht geladen werden.</Text><FKnopf accessibilityLabel="Folgenliste erneut laden" onPress={() => setFolgenVersuch(n => n + 1)} style={st.knopf} fokusStil={st.fokus}><Text style={st.knopfText}>Folgenliste erneut laden</Text></FKnopf></View>}
          <View style={[st.balkenRahmen, balkenAn && st.fokus]}>
            <Text style={st.playerZeit}>{fmtZeit(pos)}</Text>
            <PlayerScrubber position={pos} duration={dauer} onSeek={springeAuf} focused={balkenAn}
              onDragging={value => { scrubbingRef.current = value; setScrubbing(value); if (value && versteckRef.current) clearTimeout(versteckRef.current); }}
              onPreview={refreshPreview} sprite={preview}
              spriteUrl={preview ? `${base}${preview.url}${preview.url.includes("?") ? "&" : "?"}profile=${encodeURIComponent(conn?.profile ?? 1)}` : null}/>
            <Text style={[st.playerZeit, { textAlign: "right" }]}>−{fmtZeit(Math.max(0, dauer - pos))}</Text>
          </View>

          {balkenAn && (
            <Text style={[st.gedaempft, { textAlign: "center", marginTop: 2, fontSize: M.klein }]}>
              ← {E.sprungZurueck || 10} Sek zurück   ·   OK Pause   ·   {E.sprungVor || 30} Sek vor →
            </Text>
          )}

          <View style={{ flexDirection: kompakt ? "row" : "column", justifyContent: "space-between", gap: 8, marginTop: 6 }}>
          <FokusReihe zeile={1}>
            <View style={st.playerKnopfReihe}>
              <PKnopf spalte={0} text={`${E.sprungZurueck || 10} s`} label="Zurückspulen" symbol="rewind" onPress={() => springeUm(-(E.sprungZurueck || 10))} />
              <PKnopf id="player:pause" spalte={1} symbol={laeuft ? "pause" : "play"} label={laeuft ? "Pausieren" : "Abspielen"} haupt grossKnopf onPress={anHalten} aufRichtung={(r) => { if (r !== "down") return false; fokusSystem?.kern.setzen("player:spuren"); return true; }} />
              <PKnopf spalte={2} text={`${E.sprungVor || 30} s`} label="Vorspulen" symbol="forward" onPress={() => springeUm(E.sprungVor || 30)} />
              {!!prevEp && <PKnopf spalte={3} label="Vorherige Folge" symbol="previous" onPress={vorherigeFolge} />}
              {!!nextEp && <PKnopf spalte={4} label="Nächste Folge" symbol="next" onPress={naechsteFolge} />}
            </View>
          </FokusReihe>
          <FokusReihe zeile={kompakt ? 1 : 2}>
            <View style={{ flexDirection: "row", gap: 6, justifyContent: "center" }}>
              <FKnopf id="player:spuren" accessibilityLabel="Sprache & Untertitel" hitSlop={gross ? 0 : 3} spalte={kompakt ? 5 : 1} aufRichtung={(r) => { if (r !== "up") return false; fokusSystem?.kern.setzen("player:pause"); return true; }} onPress={() => { fokusSystem?.kern.setzen("player:spuren"); oeffne("spuren"); }} style={[st.rundKnopf, { flex: kompakt ? undefined : 1, paddingHorizontal: 10, gap: 7 }]} fokusStil={st.fokus}>
                <Icon name="subtitles" size={20} />
                <Text numberOfLines={1} style={{ color: "white", fontSize: F(12), fontWeight: "600", flexShrink: 1 }}>{schmal ? "Sprache & UT" : "Sprache & Untertitel"}</Text>
              </FKnopf>
              <FKnopf id="player:qualitaet" accessibilityLabel={`Qualität: ${qualitaetText}`} hitSlop={gross ? 0 : 3} spalte={kompakt ? 6 : 2} onPress={() => oeffne("qualitaet")} style={[st.rundKnopf, { gap: 6 }]} fokusStil={st.fokus}>
                <Icon name="quality" size={19} />
                <Text numberOfLines={1} style={{ color: "white", fontSize: F(12), fontWeight: "600" }}>{qualitaetText}</Text>
              </FKnopf>
              {!!drehen && <PKnopf spalte={kompakt ? 7 : 3} symbol={quer ? "shrink" : "expand"} label={quer ? "Zurück ins Hochformat" : "Im Querformat ansehen"} onPress={drehen} />}
              <PKnopf id="player:optionen" spalte={kompakt ? 8 : 4} symbol="settings" label="Optionen" onPress={() => oeffne("optionen")} />
            </View>
          </FokusReihe>
          </View>
          {(utLaedt || utFehler) && <Text accessibilityRole="alert" style={{ color: utFehler ? "#ffca85" : "#bbc2d2", textAlign: "center", marginTop: 10, fontSize: M.klein }}>{utLaedt || utFehler}</Text>}
        </Auftritt>
      )}

      {/* ── Intro überspringen / Nächste Folge ────────────────────────────
          Auch bei ausgeblendeter Leiste sichtbar; OK auf der Fernbedienung
          löst dann genau diesen Knopf aus. */}
      {!dialog && !scrubbing && (imIntro || karte || vonVorn) && (
        <Auftritt key={imIntro ? "intro" : karte ? "karte" : "vorn"} von="rechts" weg={40} pointerEvents="box-none" style={{ position: "absolute", right: M.rand + rand.right, bottom: rand.bottom + (leisteAn ? (kompakt ? 160 : 225) : 28), maxWidth: "88%" }}>
          <FokusReihe zeile={-0.5}>
            {imIntro ? (
              <FKnopf id="player:intro" spalte={0} accessibilityLabel="Intro überspringen" onPress={introWeg} style={[st.knopf, { backgroundColor: "#000000c8", borderColor: "#ffffff55", minHeight: 44, paddingHorizontal: 16 }]} fokusStil={[st.fokus, { backgroundColor: "#23232dee" }]}>
                <Text style={st.knopfText}>Intro überspringen</Text><Icon name="skip" size={18} />
              </FKnopf>
            ) : vonVorn ? (
              <FKnopf id="player:vonvorn" spalte={0} accessibilityLabel="Von vorn beginnen" onPress={() => springeAuf(0)} style={[st.knopf, { backgroundColor: "#000000c8", borderColor: "#ffffff55", minHeight: 44, paddingHorizontal: 16, gap: 10 }]} fokusStil={[st.fokus, { backgroundColor: "#23232dee" }]}>
                <Text style={[st.gedaempft, { color: "#d6d8e2", fontSize: M.klein }]}>Fortgesetzt bei {fmtZeit(resume)}</Text><Text style={st.knopfText}>Von vorn</Text>
              </FKnopf>
            ) : (
              <View style={{ backgroundColor: "#14141af2", borderColor: C.line, borderWidth: 1, borderRadius: R(12), padding: 12, gap: 10, width: gross ? 340 : 280 }}>
                <View>
                  <Text style={[st.gedaempft, { fontSize: M.klein }]}>Nächste Folge in {Math.max(1, Math.ceil(rest - vorher))} Sek</Text>
                  <Text numberOfLines={2} style={[st.knopfText, { marginTop: 3 }]}>{nextEp.subtitle ?? ((nextEp.se || "") + (nextEp.title ? " · " + nextEp.title : ""))}</Text>
                </View>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <FKnopf id="player:jetzt" spalte={0} onPress={naechsteFolge} style={[st.knopf, st.knopfHaupt, { flex: 1, justifyContent: "center" }]} fokusStil={st.fokus}><Text style={[st.knopfText, st.knopfTextHaupt]}>Jetzt</Text></FKnopf>
                  <FKnopf spalte={1} onPress={() => setKarteWeg(true)} style={[st.knopf, { flex: 1, justifyContent: "center" }]} fokusStil={st.fokus}><Text style={st.knopfText}>Abbrechen</Text></FKnopf>
                </View>
              </View>
            )}
          </FokusReihe>
        </Auftritt>
      )}

      {/* ── Dialoge ───────────────────────────────────────────────────── */}
      {dialog === "spuren" && <SpurenDialog
        audio={tonListe} untertitel={info?.spuren?.sub || []} ton={tonSpur} ut={utSpur}
        aufTon={tonWaehlen} aufUt={utWaehlen} aufSchliessen={() => setDialog(null)}
        aufDarstellung={() => oeffne("utstil", "spuren")} status={tonFehler || utFehler || utLaedt} geltung={showId ? "Gilt auch für die nächsten Folgen dieser Serie" : "Auswahl für diesen Titel"}
        aufMerken={() => anpassen({ tonSprache: tonSpur?.sprache || "", utAn: !!utSpur, utSprache: utSpur?.sprache || "" })}
      />}
      {dialog === "optionen" && <Dialog titel="Wiedergabeoptionen" aufSchliessen={() => setDialog(null)}>
        <DialogListe aufWahl={(d) => oeffne(d, "optionen")} eintraege={[
          { wert: "qualitaet", text: `Qualität · ${qualitaet === "auto" ? `Automatisch${laufendeStufe ? ` (${laufendeStufe})` : ""}` : laufendeStufe}` },
          { wert: "tempo", text: `Geschwindigkeit · ${tempo}×` },
          { wert: "bild", text: `Bild · ${bildmodus === "contain" ? "Einpassen" : bildmodus === "cover" ? "Füllen" : "Strecken"}` },
          { wert: "utstil", text: "Untertitel-Darstellung" },
          ...(kapitel.length > 1 ? [{ wert: "kapitel", text: `Kapitel · ${kapitel.length}` }] : []),
          ...(!istTVProdukt ? [{ wert: "gesten", text: "Touch-Gesten" }] : []),
          { wert: "info", text: "Wiedergabeinformationen" },
        ]} />
      </Dialog>}
      {dialog === "qualitaet" && <Dialog titel="Qualität" aufSchliessen={dialogZurueck}>
        <DialogListe aktiv={qualitaet} aufWahl={waehleQualitaet} eintraege={qualityChoices(info, { current: stufe }).map((c) => ({ wert: c.id, text: c.label, zusatz: c.detail }))} />
        <Text style={[st.gedaempft, { marginTop: 10, fontSize: M.klein }]}>{istTVProdukt ? "" : mobilRef.current ? "Gilt für mobile Daten. " : "Gilt für WLAN. "}Bei langsamer Verbindung hilft eine kleinere Stufe sofort.</Text>
      </Dialog>}
      {dialog === "kapitel" && <Dialog titel="Kapitel" aufSchliessen={dialogZurueck}>
        <DialogListe aktiv={kapitel.reduce((n, k, i) => (pos >= k.time ? i : n), 0)} aufWahl={(i) => { setDialog(null); springeAuf(kapitel[i].time); }} eintraege={kapitel.map((k, i) => ({ wert: i, text: k.title || `Kapitel ${i + 1}`, zusatz: fmtZeit(k.time) }))} />
      </Dialog>}
      {dialog === "utstil" && <Dialog titel="Untertitel-Darstellung" aufSchliessen={dialogZurueck}>
        <SubtitlePreview value={subtitleStyle}/>
        <FokusRolle style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled"><NativeSubtitleEditor preview={false} value={subtitleStyle} onChange={patch => anpassen({ subtitleStyle: normalizeSubtitle({ ...subtitleStyle, ...patch }) })}/></FokusRolle>
      </Dialog>}
      {dialog === "gesten" && <Dialog titel="Touch-Gesten" aufSchliessen={dialogZurueck}><FokusRolle style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled"><NativePreferenceFields fields={GESTURE_FIELDS} values={gestureSettings} systemVolume={playerDevice.systemVolumeAvailable} onChange={patch => anpassen({ gestures: normalizeGestures({ ...gestureSettings, ...patch }) })}/><Text style={st.gedaempft}>Tippen: Bedienung ein/aus. Links/rechts doppeltippen: zurück/vor. Halten: vorübergehend schneller. Links wischen: Helligkeit; rechts: Lautstärke. Die Handy-Helligkeit wird beim Verlassen wiederhergestellt.</Text></FokusRolle></Dialog>}

      {dialog === "tempo" && (
        <Dialog titel="Geschwindigkeit" aufSchliessen={dialogZurueck}>
          <DialogListe
            aktiv={tempo}
            aufWahl={setzeTempo}
            eintraege={[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((v) => ({
              wert: v, text: v === 1 ? "Normal (1×)" : `${v}×`,
            }))}
          />
          <FokusReihe zeile={20}><FKnopf bereich="dialog" spalte={0} accessibilityLabel="Tonhöhe beibehalten" onPress={() => anpassen({ gestures: normalizeGestures({ ...gestureSettings, preservePitch: !gestureSettings.preservePitch }) })} style={[st.knopf, { marginTop: 10, minHeight: 48, justifyContent: "space-between", gap: 12 }]} fokusStil={st.fokus}>
            <View style={{ flex: 1 }}><Text style={st.knopfText}>Tonhöhe beibehalten</Text><Text style={[st.gedaempft, { fontSize: M.klein }]}>Stimmen klingen auch schneller normal, nicht höher.</Text></View>
            <Kippschalter an={!!gestureSettings.preservePitch} />
          </FKnopf></FokusReihe>
        </Dialog>
      )}

      {dialog === "bild" && (
        <Dialog titel="Bildanpassung" aufSchliessen={dialogZurueck}>
          <DialogListe
            aktiv={bildmodus}
            aufWahl={(v) => { setBildmodus(v); sitzungswahlMerken(reihe, { bildmodus: v }); setDialog(null); }}
            eintraege={[
              { wert: "contain", text: "Einpassen — nichts wird abgeschnitten" },
              { wert: "cover", text: "Füllen — schwarze Balken weg, Ränder ab" },
              { wert: "fill", text: "Verzerren — füllt alles, Bild wird gedehnt" },
            ]}
          />
        </Dialog>
      )}

      {dialog === "info" && (
        <Dialog titel={title} aufSchliessen={dialogZurueck}>
          {!!subtitle && <Text style={[st.fliess, { marginBottom: 10 }]}>{subtitle}</Text>}
          <Text style={st.gedaempft}>
            {[
              `Laufzeit: ${fmtZeit(dauer)}`,
              `Position: ${fmtZeit(pos)}`,
              modeRef.current === "direct" ? "Wird direkt abgespielt" : `Wird für dieses Gerät umgewandelt${laufendeStufe ? ` (${laufendeStufe})` : ""}`,
              info?.width ? `Auflösung: ${info.width}×${info.height}` : null,
              info?.vcodec ? `Video: ${String(info.vcodec).toUpperCase()}` : null,
              info?.acodec ? `Ton: ${String(info.acodec).toUpperCase()}` : null,
              tonListe.length ? `Tonspuren: ${tonListe.length}` : null,
              info?.spuren?.sub?.length ? `Untertitel: ${info.spuren.sub.length}` : null,
            ].filter(Boolean).join("\n")}
          </Text>
          <View style={{ height: 16 }} />
          <FKnopf
            bereich="dialog" zeile={0} spalte={0}
            onPress={() => setDialog(null)}
            style={[st.knopf, st.knopfHaupt]}
            fokusStil={st.fokus}
          >
            <Text style={[st.knopfText, st.knopfTextHaupt]}>Schließen</Text>
          </FKnopf>
        </Dialog>
      )}
    </View>
  );
}

/** Knopf der Bedienleiste. */
function PKnopf({ id, spalte, text, symbol, label, haupt, onPress, grossKnopf, aufRichtung }) {
  return (
    <FKnopf
      id={id}
      accessibilityLabel={label || text}
      aufRichtung={aufRichtung}
      spalte={spalte}
      onPress={onPress}
      hitSlop={gross ? 0 : 3}
      style={[
        st.rundKnopf,
        haupt && st.rundKnopfHaupt,
        grossKnopf && { minWidth: 44, height: 40 },
      ]}
      fokusStil={st.fokus}
    >
      {!!symbol && <Plopp k={symbol}><Icon name={symbol} size={grossKnopf ? 23 : 20} /></Plopp>}
      {!!text && <Text style={st.rundKnopfText}>{text}</Text>}
    </FKnopf>
  );
}
