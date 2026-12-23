/** Trailer & Videos zu einem Titel — dieselben wie im Web, geöffnet in der
 *  YouTube-App (oder im Browser, falls sie fehlt). */
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Text, View } from "react-native";
import { Dialog, DialogListe, QrBild } from "./bausteine.js";
import { C, istTV, st } from "./stile.js";

const SPRACHEN = { de: "Deutsch", en: "Englisch", fr: "Französisch", es: "Spanisch", it: "Italienisch", ja: "Japanisch" };
const ARTEN = { Clip: "Ausschnitt", "Behind the Scenes": "Hinter den Kulissen", Bloopers: "Pannen", "Opening Credits": "Vorspann" };

export function TrailerDialog({ api, art, tmdbId, aufSchliessen }) {
  const [videos, setVideos] = useState(null), [fehler, setFehler] = useState(""), [qr, setQr] = useState(null);
  useEffect(() => {
    let aktiv = true;
    api("/api/invoke/tmdb_videos", { method: "POST", body: { mediaType: art === "movie" ? "movie" : "tv", tmdbId } })
      .then((r) => { if (aktiv) setVideos(Array.isArray(r?.result) ? r.result : []); })
      .catch((e) => { if (aktiv) { setVideos([]); setFehler(e.message || "Trailer konnten nicht geladen werden."); } });
    return () => { aktiv = false; };
  }, [api, art, tmdbId]);
  const oeffnen = async (key) => {
    const url = `https://www.youtube.com/watch?v=${encodeURIComponent(key)}`;
    // Am Fernseher fehlt oft Browser und YouTube-App: dann den Code zum Scannen zeigen.
    try { await Linking.openURL(url); } catch { if (istTV) setQr(url); else setFehler("YouTube konnte nicht geöffnet werden."); }
  };
  return (
    <Dialog titel="Trailer & Videos" aufSchliessen={aufSchliessen}>
      {!videos && <View style={{ padding: 24 }}><ActivityIndicator color={C.red} /></View>}
      {!!fehler && <Text accessibilityRole="alert" style={st.gedaempft}>{fehler}</Text>}
      {videos?.length === 0 && !fehler && <Text style={st.gedaempft}>Zu diesem Titel gibt es keine Trailer.</Text>}
      {qr ? <View style={{ alignItems: "center", gap: 10 }}><QrBild text={qr} /><Text style={st.gedaempft}>Mit dem Handy scannen und dort ansehen.</Text></View>
        : !!videos?.length && <DialogListe aufWahl={oeffnen} eintraege={videos.slice(0, 40).map((v) => ({ wert: v.key, text: v.name || "Video", zusatz: [ARTEN[v.type] ?? v.type, SPRACHEN[v.lang] ?? v.lang?.toUpperCase()].filter(Boolean).join(" · ") }))} />}
    </Dialog>
  );
}
