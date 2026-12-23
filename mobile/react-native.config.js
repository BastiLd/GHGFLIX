/**
 * Native Pakete, die nur in eine der beiden Apps gehören.
 *
 * react-native-volume-manager ist für die Wischgeste „Systemlautstärke" am Handy da. Auf
 * Android setzt es den Fokus aber ständig auf einen Rahmen ÜBER der App: bei jeder Rückkehr
 * und sobald er ein Textfeld verlässt. Am Fernseher ist der Anker in fokus.js, der die
 * Fernbedienung empfängt, selbst ein Textfeld. Danach kam keine Taste mehr an.
 */
const tv = process.env.EXPO_PUBLIC_APP_VARIANT === "tv";

module.exports = { dependencies: tv ? { "react-native-volume-manager": { platforms: { android: null } } } : {} };
