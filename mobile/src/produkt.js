import app from "../app.json";

/** Der Build bestimmt das Produkt; die Bildschirmbreite macht kein Handy zum TV. */
export const istTVProdukt = process.env.EXPO_PUBLIC_APP_VARIANT === "tv";
/** Immer aus app.json. Hier stand eine zweite, von Hand gepflegte Nummer: Die
 *  App 3.7.0 meldete sich deshalb als 3.6.1 und bot endlos ein Update an. */
export const APP_VERSION = app.expo.version;
export const APP_NAME = istTVProdukt ? "GHGFlix TV" : "GHGFlix Mobile";
