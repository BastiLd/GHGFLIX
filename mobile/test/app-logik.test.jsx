/** Logik der App-Hülle ohne Oberfläche: Verbindung, Adresswahl, Updates, Suche. */
import { describe, expect, it, vi } from "vitest";
import updateQuelle from "../src/update.js?raw";
import { besteAdresse } from "../src/netzsuche.js";
import { adressen, istAngemeldet, nachVerbinden } from "../src/verbindungsdaten.js";
import { pruefeUpdate } from "../src/update.js";
import { sucheTitel } from "../src/SuchSeite.js";

const HEIM = "http://192.168.1.5:8484", DOMAIN = "https://filme.example";
const angemeldet = { list: [{ name: "Gefunden", url: HEIM }], manualUrl: HEIM, serverToken: "zutritt", token: "sitzung", profile: 3, serverId: "s1" };

describe("Leitung messen", () => {
  it("merkt sich ein Funkloch nicht als langsame Leitung", async () => {
    const { leitungMessen } = await vi.importActual("../src/leitung.js");
    vi.useFakeTimers();
    let loch = true;
    vi.stubGlobal("fetch", vi.fn((url, { signal }) => loch
      ? new Promise((_, nein) => signal.addEventListener("abort", () => nein(new Error("aus"))))
      : new Promise((ja) => setTimeout(() => ja({ ok: true, blob: async () => ({}) }), 60))));
    const messen = async () => { const p = leitungMessen({ base: HEIM }); await vi.advanceTimersByTimeAsync(3000); return p; };
    expect(await messen()).toBe(200);
    loch = false; expect(await messen()).toBeGreaterThan(5000);
    const anfragen = fetch.mock.calls.length; await messen(); expect(fetch.mock.calls.length).toBe(anfragen);   // ein echtes Ergebnis gilt weiter
    vi.unstubAllGlobals(); vi.useRealTimers();
  });
});

describe("Server neu verbinden", () => {
  it("behält beim selben Server Anmeldung und Profil und merkt sich beide Adressen", () => {
    const neu = nachVerbinden(angemeldet, { url: DOMAIN + "/", serverId: "s1" });
    expect(neu).toMatchObject({ manualUrl: DOMAIN, token: "sitzung", serverToken: "zutritt", profile: 3, serverId: "s1" });
    expect(adressen(neu)).toEqual([DOMAIN, HEIM]);
  });
  it("speichert niemals die persönliche Sitzung als Server-Zutritt", () => {
    // Genau das sperrte nach dem nächsten Abmelden jede Anmeldung aus.
    const neu = nachVerbinden(angemeldet, { url: HEIM, serverId: "s1", serverToken: "neuer-zutritt" });
    expect(neu.serverToken).toBe("neuer-zutritt");
    expect(neu.token).toBe("sitzung");
    expect(istAngemeldet(neu)).toBe(true);
  });
  it("fängt bei einem anderen Server leer an", () => {
    const neu = nachVerbinden(angemeldet, { url: "10.0.0.9:8484", serverId: "s2", serverToken: "t2" });
    expect(neu).toMatchObject({ token: "t2", serverToken: "t2", profile: 0, serverId: "s2" });
    expect(adressen(neu)).toEqual(["http://10.0.0.9:8484"]);
    expect(istAngemeldet(neu)).toBe(false);
  });
});

describe("Mehrere Adressen", () => {
  const fragen = (antworten) => (url) => new Promise((r) => setTimeout(() => r(antworten[url]?.[1] ?? null), antworten[url]?.[0] ?? 0));
  const info = (id) => ({ app: "ghgflix-server", id });
  it("nimmt die vorderste, auch wenn eine hintere schneller antwortet", async () => {
    const r = await besteAdresse([HEIM, DOMAIN], 1000, undefined, { fragen: fragen({ [HEIM]: [40, info("s1")], [DOMAIN]: [5, info("s1")] }), nachfrist: 200 });
    expect(r.treffer.url).toBe(HEIM);
  });
  it("wartet auf eine tote Adresse nicht die volle Frist", async () => {
    const start = Date.now();
    const r = await besteAdresse([HEIM, DOMAIN], 5000, undefined, { fragen: fragen({ [HEIM]: [3000, null], [DOMAIN]: [5, info("s1")] }), nachfrist: 60 });
    expect(r.treffer.url).toBe(DOMAIN);
    expect(Date.now() - start).toBeLessThan(1000);
  });
  it("verwechselt einen anderen Server nicht mit dem eigenen", async () => {
    const r = await besteAdresse([HEIM], 100, (i) => i.id === "s1", { fragen: fragen({ [HEIM]: [1, info("fremd")] }) });
    expect(r).toEqual({ treffer: null, fremd: HEIM });
  });
  it("kommt ohne Adressen und mit lauter Ausfällen zurück", async () => {
    expect(await besteAdresse([], 10)).toEqual({ treffer: null, fremd: null });
    expect(await besteAdresse([HEIM], 10, undefined, { fragen: () => { throw new Error("netz"); } })).toEqual({ treffer: null, fremd: null });
  });
});

describe("Neue Fassung finden", () => {
  const github = (...assets) => vi.fn(async () => ({ ok: true, json: async () => ({ assets }) }));
  const datei = (name, url = `https://github.com/BastiLd/GHGFLIX/releases/download/v9/${name}`) => ({ name, size: 60 * 1048576, browser_download_url: url });
  const keinServer = async () => ({ available: false });
  it("meldet die Veröffentlichung für das richtige Gerät", async () => {
    const holen = github(datei("GHGFlix-TV-9.0.0.apk"), datei("GHGFlix-Mobile-9.0.0.apk"));
    const handy = await pruefeUpdate(keinServer, "3.8.0", { holen });
    expect(handy).toMatchObject({ neuer: true, version: "9.0.0", groesse: "60 MB", quelle: "github" });
    expect(handy.url).toContain("Mobile");
    expect((await pruefeUpdate(keinServer, "3.8.0", { isTV: true, holen })).url).toContain("TV");
  });
  it("bietet keine Datei von einer fremden Adresse an", async () => {
    expect(await pruefeUpdate(keinServer, "3.8.0", { holen: github(datei("GHGFlix-Mobile-9.0.0.apk", "https://boese.example/GHGFlix-Mobile-9.0.0.apk")) })).toBeNull();
  });
  it("nimmt bei gleicher Fassung den eigenen Server, sonst die neuere", async () => {
    const server = (version) => async () => ({ available: true, version, url: "/api/apk/download", bytes: 5 });
    const holen = github(datei("GHGFlix-Mobile-9.0.0.apk"));
    expect((await pruefeUpdate(server("9.0.0"), "3.8.0", { holen })).quelle).toBe("server");
    expect((await pruefeUpdate(server("8.0.0"), "3.8.0", { holen })).quelle).toBe("github");
  });
  it("bleibt still, wenn weder Server noch Internet antworten", async () => {
    const weg = async () => { throw new Error("offline"); };
    expect(await pruefeUpdate(weg, "3.8.0", { holen: weg })).toBeNull();
  });
});

describe("Neue Fassung installieren", () => {
  // update.js holt die nativen Zusätze erst beim Aufruf (require), hier über einen kleinen Lader.
  const mitNativ = async (fs, intent, fassung, aufAnteil) => {
    const quelle = updateQuelle.replace(/^export /gm, "");
    const browser = vi.fn(async () => {});
    const require = (name) => ({ "expo-file-system/legacy": fs, "expo-intent-launcher": intent, "react-native": { Linking: { openURL: browser } } })[name] ?? (() => { throw new Error(name); })();
    const { starteUpdate } = new Function("require", `${quelle}\nreturn { starteUpdate };`)(require);
    return { r: await starteUpdate(fassung, aufAnteil).catch((e) => e), browser };
  };
  const dateien = (status, vorhanden = { exists: false }) => {
    const downloadAsync = vi.fn(async () => ({ status, uri: "file:///cache/x.apk" }));
    return {
      cacheDirectory: "file:///cache/", downloadAsync,
      createDownloadResumable: vi.fn((url, ziel, o, melden) => { melden({ totalBytesWritten: 50, totalBytesExpectedToWrite: 100 }); return { downloadAsync }; }),
      getInfoAsync: vi.fn(async () => vorhanden), deleteAsync: vi.fn(async () => {}), getContentUriAsync: vi.fn(async (u) => u.replace("file:", "content:")),
    };
  };
  const fassung = { url: "https://github.com/x.apk", version: "9.0.0", bytes: 100 };
  it("lädt mit Fortschritt und übergibt die Datei an Android", async () => {
    const fs = dateien(200), start = vi.fn(async () => ({ resultCode: 0 })), anteile = [];
    const { r } = await mitNativ(fs, { startActivityAsync: start }, fassung, (a) => anteile.push(a));
    expect(r).toEqual({ weg: "installation" });
    expect(anteile).toEqual([null, 0.5, 1]);
    expect(start.mock.calls[0][1]).toMatchObject({ data: "content:///cache/GHGFlix-9.0.0.apk", flags: 1 });
  });
  it("gibt eine Fehlerseite nicht als App aus", async () => {
    const fs = dateien(404), start = vi.fn();
    const { r } = await mitNativ(fs, { startActivityAsync: start }, fassung);
    expect(r).toBeInstanceOf(Error);
    expect(start).not.toHaveBeenCalled();
    expect(fs.deleteAsync).toHaveBeenCalled();
  });
  it("lädt eine schon vollständige Datei nicht noch einmal", async () => {
    const fs = dateien(200, { exists: true, size: 100 });
    await mitNativ(fs, { startActivityAsync: vi.fn(async () => ({})) }, fassung);
    expect(fs.createDownloadResumable).not.toHaveBeenCalled();
  });
  it("weicht ohne nativen Zusatz in den Browser aus", async () => {
    const { r, browser } = await mitNativ(dateien(200), null, fassung);
    expect(r).toEqual({ weg: "browser" });
    expect(browser).toHaveBeenCalledWith(fassung.url);
  });
});

describe("Suche", () => {
  const titel = [
    { id: 1, title: "Der große Horizont", genres: '["Drama"]' },
    { id: 2, title: "Horizont", genres: '["Science Fiction"]' },
    { id: 3, title: "Käpt’n Blaubär", genres: '["Komödie"]' },
  ];
  it("stellt Titelanfang vor Wortanfang und findet Genres", () => {
    expect(sucheTitel(titel, "horiz").map((x) => x.id)).toEqual([2, 1]);
    expect(sucheTitel(titel, "komödie").map((x) => x.id)).toEqual([3]);
  });
  it("übersieht keine Treffer wegen Umlauten, Akzenten oder Satzzeichen", () => {
    expect(sucheTitel(titel, "grosse").map((x) => x.id)).toEqual([1]);
    expect(sucheTitel(titel, "blaubar").map((x) => x.id)).toEqual([3]);
    expect(sucheTitel(titel, "kapt n").map((x) => x.id)).toEqual([3]);
    expect(sucheTitel(titel, "  ")).toEqual([]);
  });
});
