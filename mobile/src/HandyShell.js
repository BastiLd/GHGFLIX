import React, { useEffect, useState } from "react";
import { Image, Keyboard, Text, View } from "react-native";
import { UpdateHinweis } from "./app-update.js";
import { FKnopf } from "./fokus.js";
import { C, akzent } from "./stile.js";
import { Wortmarke } from "./Wortmarke.js";
import { Unterleiste } from "./seitenleiste.js";
import { Icon } from "./Icons.js";

/** Ist die Bildschirmtastatur offen? Dann macht die Navigation Platz für den Inhalt. */
export function useTastatur() {
  const [offen, setOffen] = useState(false);
  useEffect(() => {
    const abos = [Keyboard.addListener("keyboardDidShow", () => setOffen(true)), Keyboard.addListener("keyboardDidHide", () => setOffen(false))];
    return () => abos.forEach((a) => a?.remove?.());
  }, []);
  return offen;
}

export function HandyShell({ seite, aufSeite, zahlen, profilName, profilAvatar, child = false, children }) {
  const tastatur = useTastatur();
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ height: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: C.line }}>
        <Wortmarke />
        <View style={{ flexDirection: "row", gap: 10 }}>
          <FKnopf accessibilityLabel="Meine Liste" hitSlop={5} onPress={() => aufSeite("list")} style={{ width: 34, height: 34, borderRadius: 8, justifyContent: "center", alignItems: "center", backgroundColor: seite === "list" ? akzent(0.16) : "transparent" }}><Icon name="heart" size={20} /></FKnopf>
          <FKnopf accessibilityLabel="Account & Profile" hitSlop={5} onPress={() => aufSeite("profiles")} style={{ width: 32, height: 32, borderRadius: 16, overflow: "hidden", backgroundColor: profilAvatar ? "transparent" : "#39445c", justifyContent: "center", alignItems: "center" }}>{profilAvatar?<Image source={{uri:profilAvatar}} style={{width:32,height:32,borderRadius:16}}/>:<Text style={{ color: C.text, fontSize: 13, fontWeight: "700" }}>{(profilName || "P")[0]}</Text>}</FKnopf>
        </View>
      </View>
      <View style={{ flex: 1, minHeight: 0 }}>{children}</View>
      {!tastatur && <>
        <UpdateHinweis />
        <Unterleiste seite={seite} aufSeite={aufSeite} zahlen={zahlen} child={child} handy />
      </>}
    </View>
  );
}
