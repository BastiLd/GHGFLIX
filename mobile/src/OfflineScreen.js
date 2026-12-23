/**
 * „Server gerade nicht erreichbar" — statt so zu tun, als wäre man abgemeldet.
 *
 * Gemeldet: Nach einem Neustart des Handys, einem Update oder längerer Pause
 * landete man wieder bei der Anmeldung. Oft war das WLAN beim Start nur noch nicht
 * verbunden oder der Server schlief. Verbindung und Anmeldung bleiben hier
 * unangetastet; die App versucht es von selbst weiter und macht dann einfach
 * weiter. Hat der Server eine neue Adresse bekommen, wird er im selben Netz
 * gesucht und an seiner festen Kennung wiedererkannt.
 */
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Text, View } from "react-native";
import { FokusRolle, FokusReihe } from "./fokus.js";
import { Knopf } from "./bausteine.js";
import { Wortmarke } from "./Wortmarke.js";
import { sucheServer } from "./netzsuche.js";
import { playerDevice } from "./player-device.js";
import { C, M, gross, st } from "./stile.js";

export function OfflineScreen({ conn, hinweis, aufVersuch, aufGefunden, aufAdresse }) {
  const [melde, setMelde] = useState("Verbindung wird hergestellt …");
  const halt = useRef({}); halt.current = { aufVersuch, aufGefunden, conn };
  const anstoss = useRef(() => {});

  useEffect(() => {
    let aktiv = true, runde = 0, timer = null, laeuft = false, nochmal = false;
    const versuchen = async () => {
      if (!aktiv || AppState.currentState === "background") return;
      if (laeuft) { nochmal = true; return; }   // „Jetzt versuchen" bricht eine laufende Suche ab
      laeuft = true; nochmal = false; clearTimeout(timer); runde++;
      setMelde("Verbindung wird hergestellt …");
      let da = await halt.current.aufVersuch();
      /* Nach drei Fehlversuchen: neue Adresse suchen, aber nur im eigenen und im bisherigen
         Netz. Alle üblichen Netze dauern über zwei Minuten, und so lange merkte die App
         nicht, dass der Server längst wieder da ist. */
      if (aktiv && !da && runde % 6 === 3) {
        const c = halt.current.conn, bekannt = [c?.manualUrl, ...(c?.list || []).map((e) => e.url)].filter(Boolean);
        const treffer = await sucheServer(bekannt, setMelde, () => !aktiv || nochmal, { eigene: await playerDevice.localAddresses(), raten: false });
        if (aktiv && treffer && (!c?.serverId || treffer.info?.id === c.serverId)) da = await halt.current.aufGefunden(treffer.url);
      }
      laeuft = false;
      if (!aktiv || da) return;
      if (nochmal) { void versuchen(); return; }
      const warten = Math.min(30, 3 + runde * 2);
      setMelde(`Nächster Versuch in ${warten} Sekunden`);
      timer = setTimeout(versuchen, warten * 1000);
    };
    anstoss.current = () => { clearTimeout(timer); void versuchen(); };
    timer = setTimeout(versuchen, 1500);
    const ab = AppState.addEventListener("change", (z) => { if (z === "active") anstoss.current(); });
    return () => { aktiv = false; clearTimeout(timer); ab.remove(); };
  }, []);

  return (
    <FokusRolle style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ flexGrow: 1, padding: M.rand, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: "100%", maxWidth: gross ? 640 : 460, gap: 16 }}>
        <Wortmarke groesse={gross ? 34 : 28} />
        <View style={[st.karte, { gap: 12 }]}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <ActivityIndicator color={C.red} />
            <Text accessibilityRole="header" style={[st.h2, { flex: 1 }]}>Dein Server antwortet gerade nicht</Text>
          </View>
          <Text style={st.fliess}>Du bleibst angemeldet. Sobald der Server wieder da ist, geht es von selbst weiter.</Text>
          <Text accessibilityLiveRegion="polite" style={st.gedaempft}>{melde}</Text>
          {!!hinweis && <Text style={[st.gedaempft, { fontSize: M.klein }]}>{hinweis}</Text>}
          <Text style={[st.gedaempft, { fontSize: M.klein }]}>Zuletzt verbunden: {conn?.manualUrl || conn?.list?.[0]?.url || "unbekannt"}</Text>
          <FokusReihe zeile={0}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
              <Knopf text="Jetzt versuchen" symbol="⟳" haupt spalte={0} onPress={() => anstoss.current()} />
              <Knopf text="Andere Adresse" spalte={1} onPress={aufAdresse} />
            </View>
          </FokusReihe>
        </View>
        <Text style={[st.gedaempft, { fontSize: M.klein, textAlign: "center" }]}>Ist das {gross ? "Gerät" : "Handy"} im richtigen WLAN? Läuft der Server?</Text>
      </View>
    </FokusRolle>
  );
}
