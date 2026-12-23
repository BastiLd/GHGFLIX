/**
 * Menü beim langen Drücken auf eine Karte (am Fernseher: OK gedrückt halten).
 *
 * Vorher tat langes Drücken nichts: Ein versehentlich gestarteter Film blieb für
 * immer in „Weiterschauen" stehen, und für „Meine Liste" musste man jede
 * Detailseite einzeln öffnen.
 */
import React, { useState } from "react";
import { Text } from "react-native";
import { Dialog, DialogListe, se } from "./bausteine.js";
import { useDialog } from "./fokus.js";
import { st } from "./stile.js";

export function KartenMenue({ x, api, favoriten, stand, aufSchliessen, aufTitel, aufAbspielen, aufGeaendert }) {
  useDialog(true, aufSchliessen);
  const [fehler, setFehler] = useState("");
  // Einträge aus „Weiterschauen" und „Zuletzt gesehen" beschreiben eine laufende Folge
  // oder einen Film, Poster dagegen den Titel selbst.
  const verlauf = !!x.mediaType && x.refId != null;
  const serie = !verlauf && (x._t === "show" || x.seasons != null);
  const nummern = x.versionIds || [x.id];
  const vorgemerkt = !verlauf && favoriten.find((f) => f.mediaType === (serie ? "show" : "movie") && nummern.includes(f.refId));
  const gesehen = verlauf ? !!x.watched : !serie && !!stand.film(x)?.watched;

  const ausfuehren = async (fn) => {
    setFehler("");
    try { await fn(); await aufGeaendert(); aufSchliessen(); }
    catch (e) { setFehler(e.message || "Das hat nicht geklappt."); }
  };
  const senden = (pfad, body) => ausfuehren(() => api(pfad, { method: "POST", body }));
  const medium = verlauf ? { mediaType: x.mediaType, refId: x.refId } : { mediaType: "movie", refId: x.id };
  const oeffnen = (fn) => { aufSchliessen(); fn(); };

  const aktionen = {
    abspielen: () => oeffnen(() => aufAbspielen(x)),
    details: () => oeffnen(() => aufTitel(x)),
    zumTitel: () => oeffnen(() => aufTitel(x.mediaType === "episode" ? { _t: "show", id: x.showId } : { _t: "movie", id: x.refId })),
    gesehen: () => senden("/api/watched", { ...medium, watched: !gesehen }),
    entfernen: () => senden("/api/watched", { ...medium, watched: false }),
    liste: () => senden("/api/favorites", { mediaType: serie ? "show" : "movie", refId: vorgemerkt?.refId ?? x.id }),
  };
  const eintraege = [
    !serie && { wert: "abspielen", text: verlauf && x.position > 0 ? "Fortsetzen" : "Abspielen" },
    !verlauf && { wert: "details", text: "Details öffnen" },
    verlauf && (x.mediaType !== "episode" || x.showId) && { wert: "zumTitel", text: x.mediaType === "episode" ? "Zur Serie" : "Zum Film" },
    !verlauf && { wert: "liste", text: vorgemerkt ? "Aus „Meine Liste“ entfernen" : "Zu „Meine Liste“ hinzufügen" },
    !serie && { wert: "gesehen", text: gesehen ? "Als ungesehen markieren" : "Als gesehen markieren" },
    verlauf && x.position > 0 && { wert: "entfernen", text: "Aus „Weiterschauen“ entfernen", zusatz: "Beginnt beim nächsten Mal von vorn" },
  ].filter(Boolean);

  return (
    <Dialog titel={x.title} aufSchliessen={aufSchliessen}>
      {verlauf && x.mediaType === "episode" && x.season != null && <Text style={[st.gedaempft, { marginTop: -8, marginBottom: 10 }]}>{se(x.season, x.episode)}{x.epTitle ? ` · ${x.epTitle}` : ""}</Text>}
      {!!fehler && <Text accessibilityRole="alert" style={[st.gedaempft, { marginBottom: 8 }]}>{fehler}</Text>}
      <DialogListe eintraege={eintraege} aufWahl={(w) => aktionen[w]()} />
    </Dialog>
  );
}
