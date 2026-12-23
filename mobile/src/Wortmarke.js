import React from "react";
import { Image, Text, View } from "react-native";
import { C } from "./stile.js";
import { ZICKZACK } from "./grafik-daten.js";

/** Die Marke wie im Web und am Desktop: „GHG" hell, „Flix" im GHG-Rot, darunter
 *  die ZickZack-Linie. Bewusst unabhängig vom gewählten Theme (C.marke). */
export function Wortmarke({ groesse = 21, linie = true, mitte = false }) {
  return (
    <View accessible accessibilityRole="header" accessibilityLabel="GHGFlix" style={{ alignItems: mitte ? "center" : "flex-start" }}>
      <Text allowFontScaling={false} style={{ color: C.text, fontWeight: "900", fontSize: groesse, lineHeight: groesse * 1.15, letterSpacing: -groesse * 0.035 }}>
        GHG<Text style={{ color: C.marke }}>Flix</Text>
      </Text>
      {linie && <Image accessible={false} source={{ uri: ZICKZACK }} resizeMode="stretch" style={{ width: groesse * 3.3, height: groesse * 0.3, marginTop: groesse * 0.08, tintColor: C.marke }} />}
    </View>
  );
}
