const basis = require("./app.json").expo;

/* Ohne diese Anmeldung bricht Android die Installation einer selbst geladenen APK
   stumm ab: „Aktualisieren" lud die ganze Datei, danach passierte nichts. */
const RECHTE = ["android.permission.REQUEST_INSTALL_PACKAGES"];

module.exports = () => {
  const tv = process.env.EXPO_PUBLIC_APP_VARIANT === "tv";
  return {
    ...basis,
    name: tv ? "GHGFlix TV" : "GHGFlix Mobile",
    orientation: tv ? "landscape" : "default",
    runtimeVersion: tv ? "tv-5" : "mobile-5",
    plugins: [["./plugins/withAndroidTv.js", { tv }], "./plugins/withDunklesSystem.js", ...basis.plugins.filter(p => (Array.isArray(p) ? p[0] : p) !== "./plugins/withAndroidTv.js")],
    android: { ...basis.android, permissions: [...(basis.android.permissions || []), ...RECHTE], package: tv ? "com.bastild.ghgflix.tv" : "com.bastild.ghgflix",
      ...(!tv && process.env.GOOGLE_SERVICES_JSON ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON } : {}) },
    extra: { ...basis.extra, appVariant: tv ? "tv" : "mobile" },
  };
};
