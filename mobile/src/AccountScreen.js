/** Persönliche Anmeldung: Anmelden, Account erstellen, Serverbesitzer einrichten. */
import React, { useEffect, useState } from "react";
import { BackHandler, Text, View } from "react-native";
import { FFeld, Knopf } from "./bausteine.js";
import { FokusRolle, FokusReihe } from "./fokus.js";
import { GoogleLogin } from "./GoogleLogin.js";
import { C, M, st } from "./stile.js";

const TITEL = { login: "Dein Account", register: "Account erstellen", setup: "Besitzer-Account" };

export function AccountScreen({ api, onSession, onZutritt, onServer }) {
  const [mode, setMode] = useState("login");
  const [status, setStatus] = useState(null);
  const [zutrittFehlt, setZutrittFehlt] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [setupKey, setSetupKey] = useState("");
  const [serverPassword, setServerPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let aktiv = true;
    setZutrittFehlt(false);
    api("/api/accounts/status")
      .then((s) => { if (aktiv) setStatus(s); })
      .catch((e) => {
        if (!aktiv) return;
        // 401 heißt hier: Das Server-Passwort fehlt oder wurde geändert. Vorher stand
        // nur „unauthorized" da, und jede richtige Anmeldung scheiterte.
        if (e.status === 401) setZutrittFehlt(true); else setError(e.message);
      });
    return () => { aktiv = false; };
  }, [api]);

  const wechsle = (neu) => { setMode(neu); setError(""); };
  // Zurück führt aus „Account erstellen" zur Anmeldung, nicht aus der App.
  useEffect(() => {
    if (mode === "login") return;
    const ab = BackHandler.addEventListener("hardwareBackPress", () => { wechsle("login"); return true; });
    return () => ab.remove();
  }, [mode]);

  const ausfuehren = async (fn) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const submit = () => ausfuehren(async () => {
    if (mode !== "login" && password !== repeat) throw Error("Die Passwörter stimmen nicht überein.");
    await onSession(await api("/api/accounts/" + mode, { method: "POST", body: { email, password, setupKey, serverPassword } }));
  });
  const oeffnen = () => ausfuehren(async () => { await onZutritt(serverPassword); setServerPassword(""); });

  const seite = (inhalt) => (
    <FokusRolle style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: M.rand, alignItems: "center" }} keyboardShouldPersistTaps="handled">
      <View style={{ width: "100%", maxWidth: 520, gap: 12 }}>{inhalt}</View>
    </FokusRolle>
  );
  const meldung = !!error && <Text accessibilityRole="alert" style={{ color: C.redHell, fontSize: M.kachelTitel + 1 }}>{error}</Text>;

  if (zutrittFehlt) return seite(<>
    <Text style={st.h1}>Server-Passwort nötig</Text>
    <Text style={st.gedaempft}>Dein Server verlangt sein Passwort neu, zum Beispiel weil es geändert wurde. Danach meldest du dich wie gewohnt mit deinem Account an.</Text>
    <FokusReihe zeile={0}><FFeld spalte={0} accessibilityLabel="Server-Passwort" wert={serverPassword} aufWert={setServerPassword} platzhalter="Server-Passwort" secureTextEntry autoCapitalize="none" /></FokusReihe>
    {meldung}
    <FokusReihe zeile={1}><Knopf spalte={0} haupt text={busy ? "Bitte warten …" : "Weiter"} onPress={oeffnen} /></FokusReihe>
    <FokusReihe zeile={2}><Knopf spalte={0} text="Anderen Server wählen" onPress={onServer} /></FokusReihe>
  </>);

  return seite(<>
    <Text style={st.h1}>{TITEL[mode]}</Text>
    <Text style={st.gedaempft}>Nach dem Serverzugang meldest du dich persönlich an. Deine Profile, Bilder und Wiedergabestände gehören zu deinem Account.</Text>
    <FokusReihe zeile={0}><FFeld spalte={0} accessibilityLabel="E-Mail" wert={email} aufWert={setEmail} platzhalter="E-Mail" autoCapitalize="none" keyboardType="email-address" autoComplete="email" maxLength={254} /></FokusReihe>
    <FokusReihe zeile={1}><FFeld spalte={0} accessibilityLabel="Account-Passwort" wert={password} aufWert={setPassword} platzhalter="Account-Passwort" secureTextEntry autoCapitalize="none" autoComplete={mode === "login" ? "current-password" : "new-password"} maxLength={128} /></FokusReihe>
    {mode !== "login" && <>
      <Text style={st.gedaempft}>Mindestens 10 Zeichen. Die E-Mail ist dein Anmeldename; es wird keine Bestätigungs-Mail verschickt.</Text>
      <FokusReihe zeile={2}><FFeld spalte={0} accessibilityLabel="Passwort wiederholen" wert={repeat} aufWert={setRepeat} platzhalter="Passwort wiederholen" secureTextEntry maxLength={128} /></FokusReihe>
    </>}
    {mode === "setup" && <>
      <FokusReihe zeile={3}><FFeld spalte={0} accessibilityLabel="Besitzer-Schlüssel" wert={setupKey} aufWert={setSetupKey} platzhalter="Besitzer-Schlüssel" secureTextEntry autoCapitalize="none" /></FokusReihe>
      <Text style={st.gedaempft}>Der einmalige Schlüssel liegt auf deinem Server in DATA_DIR/account-setup-key. Er ordnet dir die bisherigen Profile zu.</Text>
    </>}
    {mode === "register" && <FokusReihe zeile={3}><FFeld spalte={0} accessibilityLabel="Server-Passwort für neuen Account" wert={serverPassword} aufWert={setServerPassword} platzhalter="Server-Passwort für neuen Account" secureTextEntry autoCapitalize="none" /></FokusReihe>}
    {meldung}
    <FokusReihe zeile={4}><Knopf spalte={0} haupt text={busy ? "Bitte warten …" : mode === "login" ? "Anmelden" : "Account anlegen"} onPress={submit} /></FokusReihe>
    <FokusReihe zeile={5}><View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
      {mode !== "login"
        ? <Knopf spalte={0} text="Zur Anmeldung" onPress={() => wechsle("login")} />
        : status?.registration ? <Knopf spalte={0} text="Neuen Account erstellen" onPress={() => wechsle("register")} /> : null}
      {status?.setupNeeded && mode !== "setup" && <Knopf spalte={1} text="Ich bin Serverbesitzer" onPress={() => wechsle("setup")} />}
    </View></FokusReihe>
    <FokusReihe zeile={6}><Knopf spalte={0} text="Serverzugang ändern" onPress={onServer} /></FokusReihe>
    {mode === "login" && !!status && (status.google
      ? <GoogleLogin api={api} onSession={onSession} />
      : <Text style={st.gedaempft}>Google-Anmeldung ist am Server noch nicht eingerichtet.</Text>)}
  </>);
}
