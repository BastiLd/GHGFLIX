/**
 * Expo-Zusatz: Android zeigt auch das Drumherum dunkel.
 *
 * Stellt jemand sein Handy auf das helle Design, malte Android die Navigationsleiste
 * hellgrau unter die schwarze App; mit Wischgesten war der Strich unten nicht mehr zu
 * sehen, und Rückfragen des Systems erschienen in Weiß. "userInterfaceStyle": "dark" in
 * app.json ändert daran nichts (dafür bräuchte es expo-system-ui, und das käme erst nach
 * dem Einrichten des Fensters). Deshalb hier, gleich beim Start des Prozesses.
 */
const { withMainApplication } = require("expo/config-plugins");

module.exports = function withDunklesSystem(config) {
  return withMainApplication(config, (cfg) => {
    const alt = cfg.modResults.contents;
    if (alt.includes("MODE_NIGHT_YES")) return cfg;
    const neu = alt
      .replace("import android.app.Application\n", "import android.app.Application\nimport androidx.appcompat.app.AppCompatDelegate\n")
      .replace("    super.onCreate()\n", "    super.onCreate()\n    AppCompatDelegate.setDefaultNightMode(AppCompatDelegate.MODE_NIGHT_YES)\n");
    // Ändert Expo die Vorlage, soll der Bau hier scheitern und nicht still hell bleiben.
    if ((neu.match(/AppCompatDelegate/g) || []).length !== 3) throw new Error("withDunklesSystem: MainApplication.kt sieht anders aus als erwartet");
    cfg.modResults.contents = neu;
    return cfg;
  });
};
