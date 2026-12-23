/**
 * Verbindungsbildschirm — der erste Eindruck der App.
 *
 * Ziel: Am Fernseher soll man NICHTS eintippen müssen. Deshalb sucht die App
 * den Server beim Öffnen von selbst (netzsuche.js) und meldet nur noch, was
 * sie gefunden hat. Die Eingabe von Hand bleibt als Rückfalltür bestehen —
 * am Handy ist sie oft schneller, und für einen Server außerhalb des
 * Heimnetzes (Fernzugriff) gibt es keinen anderen Weg.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { FokusRolle, FKnopf, FokusReihe } from "./fokus.js";
import { FFeld, Knopf, QrBild, QrNeben } from "./bausteine.js";
import { C, M, gross, st } from "./stile.js";
import { Wortmarke } from "./Wortmarke.js";
import { normAdresse, normUrl, ping, sucheServer } from "./netzsuche.js";
import { playerDevice } from "./player-device.js";
import { istAngemeldet } from "./verbindungsdaten.js";

/** Derselbe Server, bei dem dieses Gerät schon angemeldet ist? */
const bekannterServer = (conn, info) => !!conn?.serverId && info?.id === conn.serverId && (istAngemeldet(conn) || !!conn.serverToken || !info.auth);

/** Lässt der Server diesen Zugang herein? null = keine Antwort */
async function zugangGilt(basis, token) {
  try {
    const r = await fetch(`${basis}/api/accounts/status${token ? `?token=${encodeURIComponent(token)}` : ""}`);
    return r.status !== 401;
  } catch { return null; }
}

/**
 * @param aufSpeichern ({ url, serverId, serverToken? }) — serverToken nur, wenn hier ein
 *   neuer Zutritt geholt wurde (siehe verbindungsdaten.js)
 */
export function VerbindungsScreen({ conn, aufSpeichern, aufAbbruch }) {
  const [zustand, setZustand] = useState(gross ? "suche" : "hand");   // suche | gefunden | hand
  const [melde, setMelde] = useState("Server wird gesucht …");
  const [gefunden, setGefunden] = useState(null);
  const [adresse, setAdresse] = useState(conn?.manualUrl || conn?.list?.[0]?.url || "");
  const [passwort, setPasswort] = useState("");
  const [hinweis, setHinweis] = useState("");
  const [beschaeftigt, setBeschaeftigt] = useState(false);
  const [kopplung, setKopplung] = useState(null);   // { code, url }
  const [neuesPasswort, setNeuesPasswort] = useState(false);  // gespeicherter Zugang gilt nicht mehr
  const abbruchRef = useRef(false);
  const pollRef = useRef(null);

  const bekannte = [
    ...(conn?.list || []).map((e) => e.url),
    conn?.manualUrl,
  ].filter(Boolean);

  /* ── Automatische Suche beim Öffnen ───────────────────────────────── */
  /**
   * @param {string} [zusatz] von Hand eingetippte Adresse ODER nur die ersten
   *   drei Zahlen eines Netzes ("192.168.78"). Das ist der Fall für alle, die
   *   NICHT in einem der üblichen Heimnetze sitzen: Man liest die drei Zahlen
   *   am Router ab, die letzte sucht die App selbst.
   */
  const suchen = useCallback(async (zusatz) => {
    abbruchRef.current = false;
    setZustand("suche");
    setMelde("Server wird gesucht …");
    const t = await sucheServer(
      bekannte,
      setMelde,
      () => abbruchRef.current,
      { zusatz: typeof zusatz === "string" && zusatz.trim() ? [zusatz] : [], eigene: await playerDevice.localAddresses() },
    );
    if (abbruchRef.current) return;
    if (t) {
      setGefunden(t);
      setZustand("gefunden");
    } else {
      setMelde("Kein Server gefunden");
      setZustand("hand");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(bekannte)]);

  useEffect(() => {
    if (gross || bekannte.length > 0) suchen();
    return () => { abbruchRef.current = true; };
  }, [suchen]);

  /* ── Kopplung: Passwort am Handy eingeben statt am Fernseher ───────
     Der Server gibt einen kurzen Code aus, der als QR-Code angezeigt wird.
     Wer ihn mit dem Handy scannt, landet auf einer schlichten Seite des
     Servers, gibt dort das Passwort ein — und der Fernseher bekommt sein
     Zugangs-Token von selbst. Details in server/src/koppeln.js. */
  const kopplungStarten = useCallback(async (serverUrl) => {
    const basis = normUrl(serverUrl);
    try {
      const r = await fetch(`${basis}/api/pair/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ geraet: gross ? "GHGFlix TV" : "GHGFlix Mobile" }),
      }).then((x) => x.json());
      if (!r?.code) { setHinweis(r?.error || "Der Server bietet keine Kopplung an."); return; }
      setKopplung({ code: r.code, abholToken: r.abholToken, url: `${basis}/koppeln?code=${r.code}`, basis });
      setZustand("koppeln");
    } catch {
      setHinweis("Der Server antwortet nicht mehr.");
    }
  }, []);

  // Regelmäßig nachsehen, ob am Handy bestätigt wurde
  useEffect(() => {
    if (zustand !== "koppeln" || !kopplung) return;
    let gestoppt = false;
    const sehen = async () => {
      try {
        const r = await fetch(`${kopplung.basis}/api/pair/check?code=${kopplung.code}&abholToken=${encodeURIComponent(kopplung.abholToken||"")}`)
          .then((x) => x.json());
        if (gestoppt) return;
        if (r?.status === "fertig" && r.token) {
          const info = await ping(kopplung.basis, 4000);
          if (!gestoppt) aufSpeichern({ url: kopplung.basis, serverId: info?.id || gefunden?.info?.id, serverToken: r.token });
          return;
        }
        if (r?.status === "unbekannt") {
          setHinweis("Der Code ist abgelaufen. Bitte einen neuen anzeigen lassen.");
          setZustand("gefunden");
          return;
        }
      } catch { /* Netz kurz weg — beim nächsten Mal wieder */ }
      if (!gestoppt) pollRef.current = setTimeout(sehen, 2000);
    };
    pollRef.current = setTimeout(sehen, 1500);
    return () => { gestoppt = true; if (pollRef.current) clearTimeout(pollRef.current); };
  }, [zustand, kopplung, aufSpeichern, gefunden]);

  /* ── Übernehmen ───────────────────────────────────────────────────── */
  const uebernehmen = async (url, pw) => {
    setBeschaeftigt(true);
    setHinweis("");
    // „192.168.1.50" ohne Port: erst genau so, sonst auf dem üblichen Port des Servers.
    const mitPort = normAdresse(url);
    const adressen = [...new Set([normUrl(url), mitPort?.art === "adresse" ? mitPort.url : ""].filter(Boolean))];
    const antworten = await Promise.all(adressen.map((a) => ping(a, 4000)));
    const treffer = antworten.findIndex(Boolean), basis = adressen[treffer], antwort = antworten[treffer];
    if (!antwort) {
      setHinweis("Unter dieser Adresse antwortet kein GHGFlix-Server.");
      setBeschaeftigt(false);
      return;
    }
    let serverToken = "";
    if (antwort.auth && pw) {
      try {
        const r = await fetch(`${basis}/api/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: pw }),
        }).then((x) => x.json());
        if (r?.token) serverToken = r.token;
        else {
          setHinweis(r?.error || "Passwort nicht angenommen.");
          setBeschaeftigt(false);
          return;
        }
      } catch {
        setHinweis("Anmeldung fehlgeschlagen.");
        setBeschaeftigt(false);
        return;
      }
    } else if (antwort.auth) {
      // Beim selben Server gilt der gespeicherte Zugang weiter — vorausgesetzt, er stimmt noch.
      const gilt = bekannterServer(conn, antwort) && await zugangGilt(basis, conn.token || conn.serverToken);
      if (!gilt) {
        setHinweis(gilt === null ? "Der Server antwortet nicht mehr." : "Dieser Server verlangt ein Passwort.");
        setBeschaeftigt(false);
        setNeuesPasswort(true);
        setAdresse(basis);
        if (zustand !== "gefunden") setZustand("hand");
        return;
      }
    }
    setBeschaeftigt(false);
    aufSpeichern({ url: basis, serverId: antwort.id || "", serverToken });
  };

  /* ── Anzeige ──────────────────────────────────────────────────────── */
  const koppelCode = kopplung && <Text style={{ color: C.text, fontSize: gross ? 30 : 22, fontWeight: "900", letterSpacing: 6 }}>{kopplung.code}</Text>;
  const koppelHilfe = kopplung && (
    <Text style={[st.gedaempft, { fontSize: M.klein, textAlign: gross ? "left" : "center" }]}>
      Falls die Kamera nichts erkennt, am Handy diese Adresse öffnen:{"\n"}{kopplung.basis}/koppeln
    </Text>
  );
  const koppelWarten = <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><ActivityIndicator color={C.red} /><Text style={st.gedaempft}>Warte auf die Bestätigung …</Text></View>;
  const koppelKnoepfe = kopplung && (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
      <Knopf text="Abbrechen" spalte={0} onPress={() => setZustand("gefunden")} />
      <Knopf text="Passwort selbst eingeben" spalte={1} onPress={() => { setAdresse(kopplung.basis); setZustand("hand"); }} />
    </View>
  );
  const bekannt = bekannterServer(conn, gefunden?.info);
  const brauchtPasswort = !!gefunden?.info?.auth && (!bekannt || neuesPasswort);
  return (
    <FokusRolle
      keyboardShouldPersistTaps="handled"
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ padding: M.rand, paddingTop: gross ? 36 : 46, alignItems: "center" }}
    >
      <View style={{ width: "100%", maxWidth: gross ? 760 : 520 }}>
        <View style={{ marginBottom: 10 }}><Wortmarke groesse={gross ? 34 : 28} /></View>
        <Text style={[st.gedaempft, { marginBottom: gross ? 30 : 20 }]}>
          Verbindung zum Medienserver
        </Text>

        {/* ── Suche läuft ──────────────────────────────────────────── */}
        {zustand === "suche" && (
          <View style={[st.karte, { alignItems: "center", paddingVertical: gross ? 42 : 30 }]}>
            <ActivityIndicator size="large" color={C.red} />
            <Text style={[st.h2, { marginTop: 18, textAlign: "center" }]}>Suche läuft</Text>
            <Text style={[st.gedaempft, { marginTop: 8, textAlign: "center" }]}>{melde}</Text>
            <Text style={[st.gedaempft, { marginTop: 14, textAlign: "center", fontSize: M.klein }]}>
              Der Server wird im eigenen Netz gesucht.{"\n"}Das dauert meist nur ein paar Sekunden.
            </Text>
            <View style={{ height: 20 }} />
            <FokusReihe zeile={0}>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <Knopf
                  text="Adresse von Hand eingeben"
                  spalte={0}
                  onPress={() => { abbruchRef.current = true; setZustand("hand"); }}
                />
                {!!aufAbbruch && <Knopf text="Zurück" spalte={1} onPress={aufAbbruch} />}
              </View>
            </FokusReihe>
          </View>
        )}

        {/* ── Server gefunden ──────────────────────────────────────── */}
        {zustand === "gefunden" && gefunden && (
          <View style={st.karte}>
            <Text style={[st.h2, { marginBottom: 4 }]}>Server gefunden</Text>
            <Text style={[st.fliess, { marginBottom: 4 }]}>{gefunden.url}</Text>
            <Text style={[st.gedaempft, { marginBottom: 18 }]}>
              GHGFlix-Server
              {gefunden.info?.version ? ` · Version ${gefunden.info.version}` : ""}
              {brauchtPasswort ? " · Passwort nötig" : bekannt ? " · dein Server" : ""}
            </Text>

            {brauchtPasswort && (
              <View style={{ marginBottom: 16 }}>
                <Text style={[st.gedaempft, { marginBottom: 6 }]}>Server-Passwort</Text>
                <FokusReihe zeile={0}>
                  <FFeld
                    spalte={0}
                    wert={passwort}
                    aufWert={setPasswort}
                    platzhalter="Passwort"
                    secureTextEntry
                  />
                </FokusReihe>
              </View>
            )}

            {!!hinweis && (
              <View style={[st.hinweis, { marginBottom: 14 }]}>
                <Text style={{ color: C.text, fontSize: M.klein }}>{hinweis}</Text>
              </View>
            )}

            <FokusReihe zeile={1}>
              <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
                <Knopf
                  text={beschaeftigt ? "Verbinde …" : "Verbinden"}
                  symbol="✓"
                  haupt
                  spalte={0}
                  onPress={() => !beschaeftigt && uebernehmen(gefunden.url, passwort)}
                />
                {brauchtPasswort && (
                  <Knopf text="Mit Handy verbinden" symbol="📱" spalte={1}
                         onPress={() => kopplungStarten(gefunden.url)} />
                )}
                <Knopf text="Erneut suchen" spalte={2} onPress={suchen} />
                <Knopf text="Andere Adresse" spalte={3} onPress={() => { setAdresse(gefunden.url); setZustand("hand"); }} />
                {!!aufAbbruch && <Knopf text="Zurück" spalte={4} onPress={aufAbbruch} />}
              </View>
            </FokusReihe>
          </View>
        )}

        {/* ── Kopplung mit dem Handy ───────────────────────────────── */}
        {zustand === "koppeln" && kopplung && (gross ? (
          <View style={st.karte}>
            <FokusReihe zeile={0}>
              <QrNeben text={kopplung.url} groesse={300} knoepfe={koppelKnoepfe}>
                <Text style={st.h2}>Mit dem Handy verbinden</Text>
                <Text style={st.gedaempft}>Scanne den Code mit der Handy-Kamera. Dort einmal das Server-Passwort eingeben — fertig.</Text>
                {koppelCode}
                {koppelHilfe}
                {koppelWarten}
              </QrNeben>
            </FokusReihe>
          </View>
        ) : (
          <View style={[st.karte, { alignItems: "center" }]}>
            <Text style={[st.h2, { marginBottom: 6 }]}>Mit dem Handy verbinden</Text>
            <Text style={[st.gedaempft, { marginBottom: 18, textAlign: "center" }]}>
              Scanne den Code mit der Handy-Kamera.{"\n"}
              Dort einmal das Server-Passwort eingeben — fertig.
            </Text>
            <QrBild text={kopplung.url} />
            <View style={{ height: 18 }} />
            {koppelCode}
            <View style={{ height: 4 }} />
            {koppelHilfe}
            <View style={{ height: 18 }} />
            {koppelWarten}
            <View style={{ height: 18 }} />
            <FokusReihe zeile={0}>{koppelKnoepfe}</FokusReihe>
          </View>
        ))}

        {/* ── Von Hand ─────────────────────────────────────────────── */}
        {zustand === "hand" && (
          <View style={st.karte}>
            <Text style={[st.h2, { marginBottom: 4 }]}>Adresse eingeben</Text>
            <Text style={[st.gedaempft, { marginBottom: 16 }]}>
              Zum Beispiel 192.168.1.50:8484 — „http://“ wird von selbst ergänzt.{"\n"}
              Du kennst nur die ersten drei Zahlen? Dann gib nur die ein (etwa
              192.168.78) und drücke „Dieses Netz durchsuchen“ — die letzte Zahl
              findet die App selbst.
            </Text>

            {!!conn?.serverId && (
              <Text style={[st.gedaempft, { marginBottom: 16 }]}>
                Gibst du hier eine zweite Adresse deines Servers ein (etwa für unterwegs), merkt sich
                die App beide und nimmt von selbst die, die gerade erreichbar ist. Du bleibst angemeldet.
              </Text>
            )}
            <Text style={[st.gedaempft, { marginBottom: 6 }]}>Server-Adresse</Text>
            <FokusReihe zeile={0}>
              <FFeld
                spalte={0}
                wert={adresse}
                aufWert={setAdresse}
                platzhalter="192.168.1.50:8484"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
            </FokusReihe>

            <View style={{ height: 14 }} />
            <Text style={[st.gedaempft, { marginBottom: 6 }]}>Passwort (nur falls eingerichtet)</Text>
            <FokusReihe zeile={1}>
              <FFeld
                spalte={0}
                wert={passwort}
                aufWert={setPasswort}
                platzhalter="leer lassen, wenn keins vergeben"
                secureTextEntry
              />
            </FokusReihe>

            {!!hinweis && (
              <View style={[st.hinweis, { marginTop: 14 }]}>
                <Text style={{ color: C.text, fontSize: M.klein }}>{hinweis}</Text>
              </View>
            )}

            <View style={{ height: 18 }} />
            <FokusReihe zeile={2}>
              <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
                <Knopf
                  text={beschaeftigt ? "Prüfe …" : "Verbinden"}
                  symbol="✓"
                  haupt
                  spalte={0}
                  onPress={() => !beschaeftigt && adresse.trim() && uebernehmen(adresse, passwort)}
                />
                <Knopf
                  text="Dieses Netz durchsuchen"
                  symbol="⌕"
                  spalte={1}
                  onPress={() => !beschaeftigt && suchen(adresse)}
                />
                <Knopf text="Automatisch suchen" symbol="⟳" spalte={2} onPress={() => suchen()} />
                {!!aufAbbruch && <Knopf text="Zurück" spalte={3} onPress={aufAbbruch} />}
              </View>
            </FokusReihe>
          </View>
        )}

        <Text style={[st.gedaempft, { marginTop: 20, fontSize: M.klein, textAlign: "center" }]}>
          Tipp: Der Server muss im selben WLAN laufen wie dieses Gerät.
        </Text>
      </View>
    </FokusRolle>
  );
}
