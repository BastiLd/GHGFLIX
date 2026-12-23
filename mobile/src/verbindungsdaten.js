/**
 * Was die App über ihren Server weiß — gespeichert unter "ghgflix.conn".
 *
 * ZWEI SCHLÜSSEL, DIE MAN NICHT VERWECHSELN DARF
 *   serverToken  Zutritt zum Server (Server-Passwort oder Kopplung per QR-Code)
 *   token        womit die App gerade anfragt: nach der Anmeldung die persönliche
 *                Sitzung, davor derselbe Wert wie serverToken
 *
 * Vorher landete beim erneuten „Verbinden" die persönliche Sitzung im Feld
 * serverToken. Nach dem nächsten Abmelden hielt die App damit eine gelöschte
 * Sitzung für ihren Zutritt: Jede Anmeldung endete mit „unauthorized", auch mit
 * dem richtigen Passwort.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { normUrl } from "./netzsuche.js";

const SCHLUESSEL = "ghgflix.conn";
export const standardConn = { list: [], manualUrl: "", token: "", serverToken: "", profile: 0, serverId: "" };

/** Alle bekannten Adressen, die bevorzugte zuerst, jede nur einmal. */
export const adressen = (c) =>
  [...new Set([c?.manualUrl, ...(c?.list || []).map((e) => e.url)].filter(Boolean).map(normUrl))];

export async function ladeConn() {
  try {
    const roh = await AsyncStorage.getItem(SCHLUESSEL);
    return roh ? { ...standardConn, ...JSON.parse(roh) } : { ...standardConn };
  } catch {
    return { ...standardConn };
  }
}
export const sichereConn = (c) => AsyncStorage.setItem(SCHLUESSEL, JSON.stringify(c)).catch(() => {});

/** Trägt die Verbindung eine persönliche Sitzung (statt nur den Server-Zutritt)? */
export const istAngemeldet = (c) => !!c?.token && c.token !== c.serverToken;

/**
 * Was nach „Verbinden" gespeichert wird.
 *
 * Derselbe Server unter neuer Adresse behält Anmeldung und Profil — man muss
 * sich nicht neu anmelden, nur weil der Router eine andere IP vergeben hat.
 * Ein ANDERER Server fängt leer an: Alte Adressen und Schlüssel gehören dort
 * nicht hin, sonst fragte die App später den falschen Server.
 *
 * @param {object} alt  bisherige Verbindungsdaten
 * @param {{url:string, serverId?:string, serverToken?:string}} neu
 */
export function nachVerbinden(alt, { url, serverId = "", serverToken = "" }) {
  const basis = normUrl(url);
  const gleicher = !!alt?.serverId && alt.serverId === serverId;
  const zutritt = serverToken || (gleicher ? alt.serverToken : "") || "";
  const bleibt = gleicher && istAngemeldet(alt);
  return {
    ...standardConn,
    manualUrl: basis,
    list: [
      { name: "Gefunden", url: basis },
      ...(gleicher ? alt.list || [] : []).filter((e) => normUrl(e.url) !== basis),
    ].slice(0, 4),
    serverId,
    serverToken: zutritt,
    token: bleibt ? alt.token : zutritt,
    profile: bleibt ? alt.profile || 0 : 0,
  };
}

/** Fehlertext für alles, was gar keine Antwort bekam (WLAN weg, Server aus, zu langsam). */
export const NETZFEHLER = "Der Server antwortet gerade nicht. Läuft er, und ist dieses Gerät im richtigen WLAN?";
