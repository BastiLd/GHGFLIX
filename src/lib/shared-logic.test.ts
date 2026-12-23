import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { availableQuality, createAutoQuality, measureBandwidth, qualityChoices, qualityLevels, qualityName, resolutionLabel } from "../../shared/quality.js";
import { initialSeason, neighbours, nextEpisode, rememberSeason } from "../../shared/seasons.js";
import { findTrack, rememberTracks, sameLanguage, trackChoice } from "../../shared/tracks.js";
import { hexToHsv, hsvToHex, parseHex, textOn } from "../../shared/colors.js";
import { APP_THEMES, BRAND, normalizeDesign, themeColors } from "../../shared/design.js";
import { cssFontFamily, mpvSubtitleProps, normalizeSubtitle } from "../../shared/player-settings.js";
import { versionLabels } from "../../shared/movies.js";
import { NETWORK_WAITS, waitForServer } from "../../shared/offline.js";

const film = { height: 1080, width: 1920, kbps: 12000, stufen: [{ id: "high", height: 1080, kbps: 8160 }, { id: "medium", height: 720, kbps: 4160 }, { id: "low", height: 480, kbps: 2128 }, { id: "mini", height: 360, kbps: 996 }, { id: "minimal", height: 240, kbps: 464 }] };

describe("Qualität", () => {
  it("benennt Auflösungen, auch Breitbild und 4K", () => {
    expect(resolutionLabel(800, 1920)).toBe("1080p"); expect(resolutionLabel(2160, 3840)).toBe("4K"); expect(resolutionLabel(360, 640)).toBe("360p");
    expect(qualityName(film, "original")).toBe("1080p");
    expect(qualityChoices(film, { current: "medium" })[0].detail).toContain("jetzt 720p");
    expect(qualityChoices(film).find((c) => c.id === "low")!.detail).toBe("ca. 2,1 Mbit/s · 960 MB pro Stunde");
  });
  it("wählt nie eine Stufe, die mehr Daten braucht als gewünscht", () => {
    const klein = { height: 480, kbps: 900, stufen: [{ id: "minimal", height: 240, kbps: 464 }] };
    expect(availableQuality(klein, "medium")).toBe("original"); expect(availableQuality(klein, "mini")).toBe("original");
    expect(availableQuality({ ...klein, kbps: 6000, stufen: [{ id: "low", height: 480, kbps: 2128 }] }, "medium")).toBe("low");
    expect(availableQuality(film, "low")).toBe("low");
  });
  it("kommt mit Servern vor 3.8.0 zurecht", () => {
    expect(qualityLevels({ height: 1080 }).map((l) => l.id)).toEqual(["original", "medium", "low"]);
    expect(availableQuality({ height: 720 }, "high")).toBe("original");
  });
  it("startet passend zur gemessenen Leitung", () => {
    const stufe = (kbps: number | null, opts = {}) => createAutoQuality(qualityLevels(film)).start(kbps, opts).id;
    expect(stufe(100000)).toBe("original"); expect(stufe(12000)).toBe("high"); expect(stufe(3000)).toBe("low"); expect(stufe(700)).toBe("minimal"); expect(stufe(50)).toBe("minimal");
    expect(stufe(null)).toBe("original"); expect(stufe(null, { cellular: true })).toBe("medium");
  });
  it("schaltet beim Stocken herunter und erst nach ruhiger Zeit wieder hoch", () => {
    const a = createAutoQuality(qualityLevels(film)); a.start(20000);
    const lauf = { wantsPlay: true, buffering: false, ahead: 20 }, stockt = { wantsPlay: true, buffering: true };
    a.settle(0);
    expect(a.tick(3000, stockt)).toBeNull();                       // normales Laden nach dem Start
    for (let t = 9000; t < 13000; t += 1000) expect(a.tick(t, stockt)).toBeNull();
    expect(a.tick(13000, stockt)).toEqual({ type: "down" });
    expect(a.tick(14000, stockt)).toBeNull();                      // nicht doppelt fragen
    expect(a.down(15000, 3500)!.id).toBe("low");                   // gleich passend, nicht Stufe für Stufe
    for (let t = 26000; t < 86000; t += 1000) expect(a.tick(t, lauf)).toBeNull();
    expect(a.tick(86000, lauf)).toEqual({ type: "probe" });
    expect(a.up(86000, 3500)).toBeNull();                          // reicht nicht sicher
    expect(a.up(86000, 8000)!.id).toBe("medium");
  });
  it("lässt eine schnelle Leitung in Ruhe, wenn nur die Festplatte aufwacht", () => {
    const a = createAutoQuality(qualityLevels(film)); a.start(200000); a.settle(0);
    a.tick(9000, { wantsPlay: true, buffering: true });
    expect(a.tick(13000, { wantsPlay: true, buffering: true })).toEqual({ type: "down" });
    expect(a.down(13500, 200000)).toBeNull();
    expect(a.tick(15000, { wantsPlay: true, buffering: true })).toBeNull();
    a.tick(20000, { wantsPlay: true, buffering: true });
    expect(a.down(30000, 200000)!.id).toBe("high");               // hört nicht auf → doch kleiner
  });
  it("misst schnelle und langsame Leitungen richtig", async () => {
    const leitung = (kbit: number, ping: number) => { let jetzt = 0; return measureBandwidth(async (kb) => { jetzt += ping + (kb * 1024 * 8) / kbit; }, () => jetzt); };
    for (const [kbit, ping] of [[1000, 80], [5000, 60], [50000, 10], [300000, 3]]) { const m = (await leitung(kbit, ping))!; expect(m).toBeGreaterThan(kbit * 0.7); expect(m).toBeLessThan(kbit * 1.3); }
    expect(await measureBandwidth(async () => { throw new Error("offline"); })).toBeNull();
  });
});

describe("Staffel und nächste Folge", () => {
  const seasons = [{ season: 0, episodes: [{ id: 90 }] }, ...[1, 2, 3].map((s) => ({ season: s, episodes: [1, 2, 3].map((e) => ({ id: s * 10 + e })) }))];
  const mit = (p: Record<number, object>) => (id: number) => p[id] as never;
  it("öffnet die zuletzt geschaute Staffel, nicht Staffel 1 oder die Specials", () => {
    expect(initialSeason({ seasons, progressOf: mit({}) })).toBe(1);
    const p = mit({ 11: { watched: 1, updatedAt: 5 }, 32: { watched: 0, position: 300, updatedAt: 9 } });
    expect(initialSeason({ seasons, progressOf: p })).toBe(3); expect(nextEpisode(seasons, p)!.id).toBe(32);
  });
  it("macht nach der letzten Folge einer Staffel mit der nächsten weiter", () => {
    const p = mit({ 23: { watched: true, updatedAt: 9 } });
    expect(nextEpisode(seasons, p)!.id).toBe(31); expect(initialSeason({ seasons, progressOf: p })).toBe(3);
  });
  it("die neuere Entscheidung gewinnt: selbst gewählt oder geschaut", () => {
    const p = mit({ 21: { watched: 0, positionSec: 100, updatedAt: 50 } });
    expect(initialSeason({ seasons, progressOf: p, remembered: { season: 3, at: 60 } })).toBe(3);
    expect(initialSeason({ seasons, progressOf: p, remembered: { season: 3, at: 40 } })).toBe(2);
    expect(initialSeason({ seasons, progressOf: p, remembered: { season: 9, at: 99 } })).toBe(2);
    expect(initialSeason({ seasons, progressOf: p, remembered: { season: 3, at: 60 }, explicit: 1 })).toBe(1);
  });
  it("zählt „als ungesehen markiert“ nicht als zuletzt geschaut", () => {
    expect(nextEpisode(seasons, mit({ 33: { watched: 0, position: 0, updatedAt: 99 } }))!.id).toBe(11);
  });
  it("begrenzt den Merkzettel und verkraftet kaputte Daten", () => {
    let store: unknown = "kaputt"; for (let i = 0; i < 310; i++) store = rememberSeason(store, i, 2, i);
    expect(Object.keys(store as object)).toHaveLength(300); expect((store as Record<string, unknown>)["0"]).toBeUndefined();
  });
});

describe("Farben und Design", () => {
  it("rechnet Farben verlustfrei hin und her", () => {
    for (const c of ["#e50914", "#ffffff", "#000000", "#12c4ab", "#808080", "#f5e663"]) expect(hsvToHex(hexToHsv(c))).toBe(c);
    expect(parseHex("fff")).toBe("#ffffff"); expect(parseHex(" #FF0000 ")).toBe("#ff0000"); expect(parseHex("rot")).toBeNull();
    expect(textOn("#ffffff")).toBe("#000000"); expect(textOn("#e50914")).toBe("#ffffff");
  });
  it("lässt nur gültige Einstellungen durch und hält die Marke fest", () => {
    const d = normalizeDesign({ theme: "light", accent: "javascript:1", corners: "rund", hiddenRows: ["top", "x"], textScale: 9 });
    expect(d).toMatchObject({ theme: "ghg", accent: null, corners: "rund", hiddenRows: ["top"], textScale: 1 });
    expect(themeColors({ theme: "ocean", oled: true })).toMatchObject({ accent: "#2196f3", bg: "#000000" });
    expect(BRAND.red).toBe("#e50914"); expect(APP_THEMES.every((t) => /^#[0-9a-f]{6}$/.test(t.accent))).toBe(true);
  });
  it("nimmt Geräteschriften an, aber keinen eingeschleusten Code", () => {
    expect(normalizeSubtitle({ fontFamily: "font:Comic Neue" }).fontFamily).toBe("font:Comic Neue");
    for (const v of ["font:a\"; } body{", "font:</style>", "font:", "Arial", "font:a;b"]) expect(normalizeSubtitle({ fontFamily: v }).fontFamily).toBe("sans");
    expect(cssFontFamily("font:Comic Neue")).toBe("\"Comic Neue\", sans-serif"); expect(cssFontFamily("mono")).toBe("monospace");
  });
});

describe("Nachbarfolgen und gemerkte Spuren", () => {
  const folgen = [{ id: 1, season: 0 }, { id: 2, season: 0 }, { id: 3, season: 1 }, { id: 4, season: 1 }, { id: 5, season: 2 }];
  it("Specials und Staffeln sind getrennte Reihen", () => {
    const ids = (id: number) => { const n = neighbours(folgen, id); return [n.before.map((e) => e.id), n.after.map((e) => e.id)]; };
    expect(ids(3)).toEqual([[], [4, 5]]); expect(ids(2)).toEqual([[1], []]); expect(ids(5)).toEqual([[3, 4], []]); expect(ids(99)).toEqual([[], []]);
  });
  const de = { id: 1, lang: "ger", name: "Deutsch · 5.1" }, kommentar = { id: 2, lang: "ger", name: "Deutsch · Kommentar" }, en = { id: 3, sprache: "en-US", name: "Englisch" };
  it("findet dieselbe Spur auch bei anderer Reihenfolge und Schreibweise", () => {
    expect(sameLanguage("deu", "de-AT")).toBe(true); expect(sameLanguage("ger", null)).toBe(false);
    expect(findTrack([de, kommentar, en], trackChoice(kommentar))).toBe(kommentar);
    expect(findTrack([de, en], trackChoice(kommentar))).toBe(de);
    expect(findTrack([de, en], { lang: "eng", name: "English 5.1", forced: false })).toBe(en);
    expect(findTrack([de], trackChoice(en))).toBeUndefined();
  });
  it("unterscheidet ausgeschaltet von nichts gemerkt; erzwungene ersetzen keine vollen Untertitel", () => {
    expect(findTrack([de], null)).toBeNull(); expect(findTrack([de], undefined)).toBeUndefined();
    const kurz = { id: 7, lang: "ger", name: "Deutsch · erzwungen", erzwungen: true }, voll = { id: 8, lang: "ger", name: "Deutsch · Datei" };
    expect(findTrack([kurz, voll], { lang: "ger", name: "Deutsch", forced: false })).toBe(voll);
  });
  it("ergänzt die Merkliste, statt sie zu ersetzen, und begrenzt sie", () => {
    let m = rememberTracks(null, "serie:1", { audio: trackChoice(de) }, 1);
    m = rememberTracks(m, "serie:1", { sub: null }, 2);
    expect(m["serie:1"]).toEqual({ audio: trackChoice(de), sub: null, at: 2 });
    for (let i = 2; i < 320; i++) m = rememberTracks(m, `serie:${i}`, { sub: null }, i + 1);
    expect(Object.keys(m)).toHaveLength(300); expect(m["serie:1"]).toBeUndefined();
  });
});

describe("Untertitelstil für mpv (Windows)", () => {
  const props = (v: object) => new Map(mpvSubtitleProps(normalizeSubtitle(v)));
  it("schreibt die Deckkraft nach vorn, sonst wird aus Gelb Lila", () => {
    const p = props({ textColor: "#ffdd00", backgroundColor: "#102030", backgroundOpacity: 60 });
    expect(p.get("sub-color")).toBe("#ffffdd00"); expect(p.get("sub-back-color")).toBe("#99102030");
    expect(p.get("sub-border-style")).toBe("background-box");
  });
  it("lässt die Schattenfarbe den Hintergrund nicht übermalen", () => {
    expect(props({ backgroundOpacity: 60, edgeStyle: "shadow" }).has("sub-shadow-color")).toBe(false);
    const names = mpvSubtitleProps(normalizeSubtitle({ backgroundOpacity: 0, edgeStyle: "shadow", edgeColor: "#ff0000", edgeWidth: 4 })), at = (n: string) => names.findIndex(([k]) => k === n);
    expect(names[at("sub-back-color")][1]).toBe("#00000000"); expect(names[at("sub-shadow-color")][1]).toBe("#ffff0000");
    expect(at("sub-shadow-color")).toBeGreaterThan(at("sub-back-color")); expect(names[at("sub-shadow-offset")][1]).toBe(4);
  });
});

describe("Server nicht erreichbar", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  it("versucht es über eine Minute lang, bevor der Player aufgibt", () => {
    expect(NETWORK_WAITS.reduce((a, b) => a + b, 0)).toBeGreaterThan(60000);
  });
  it("macht genau einmal weiter, sobald der Server wieder antwortet", async () => {
    let da = false; const weiter = vi.fn(), vorbei = vi.fn();
    waitForServer(async () => { if (!da) throw new Error("offline"); return true; }, weiter, vorbei);
    await vi.advanceTimersByTimeAsync(180000); expect(weiter).not.toHaveBeenCalled();
    da = true; await vi.advanceTimersByTimeAsync(60000);
    expect(weiter).toHaveBeenCalledTimes(1); expect(vorbei).not.toHaveBeenCalled();
  });
  it("startet nichts mehr nach einer Viertelstunde oder nach dem Schließen", async () => {
    let da = false; const weiter = vi.fn(), vorbei = vi.fn();
    waitForServer(() => da, weiter, vorbei);
    await vi.advanceTimersByTimeAsync(16 * 60000); expect(vorbei).toHaveBeenCalledTimes(1);
    const halt = waitForServer(() => da, weiter); halt(); da = true;
    await vi.advanceTimersByTimeAsync(60000); expect(weiter).not.toHaveBeenCalled();
  });
  it("fragt bei einer hängenden Leitung nicht mehrfach gleichzeitig", async () => {
    const frage = vi.fn(() => new Promise(() => {})), halt = waitForServer(frage, () => {});
    await vi.advanceTimersByTimeAsync(60000); halt();
    expect(frage).toHaveBeenCalledTimes(1);
  });
});

describe("Fassungen eines Films", () => {
  const v = (id: number, path: string, height = 1080) => ({ id, path, height, width: Math.round(height * 16 / 9) });
  it("nennt Auflösungen und nummeriert gleiche", () => {
    expect(versionLabels([v(1, "Film.mkv", 2160), v(2, "Film (1080p).mkv"), v(3, "Film b.mkv")]).map((x) => x.label)).toEqual(["4K", "1080p (1)", "1080p (2)"]);
  });
  it("erkennt auf zwei CDs verteilte Filme und bringt sie in die richtige Reihenfolge", () => {
    expect(versionLabels([v(8, "D:\\Filme\\Film cd2.avi", 480), v(7, "D:\\Filme\\Film cd1.avi", 480)]).map((x) => [x.id, x.label])).toEqual([[7, "Teil 1"], [8, "Teil 2"]]);
    // „Part" im Titel eines einzelnen Films macht noch keinen Mehrteiler.
    expect(versionLabels([v(1, "Kill Bill Part 2.mkv", 2160), v(2, "Kill Bill Part 2 (1080p).mkv")]).map((x) => x.label)).toEqual(["4K", "1080p"]);
  });
});
