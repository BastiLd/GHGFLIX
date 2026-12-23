// Ausschließlich lokale Beispieldaten. Kein Zugriff auf die echte Mediathek.
const names = ["Nachtzug", "Orbit", "Wildnis", "Die letzte Welle", "Nordlicht", "Horizont", "Echo", "Tiefblau", "Morgenrot", "Unter dem Eis", "Sternenstaub", "Ferne Ufer"];
const colors = ["#7c496a", "#354d86", "#436b4e", "#457782", "#53647d", "#aa7149"];
const now = Math.floor(Date.now() / 1000);
export const library = {
  movies: Array.from({ length: 30 }, (_, i) => ({ id: i + 1, title: names[i % names.length] + (i >= 12 ? ` ${Math.floor(i / 12) + 1}` : ""), year: 2024 + i % 3, rating: 7.2 + i % 4 * .4, genres: '["Drama","Abenteuer"]', poster: `movie:${i}`, backdrop: `wide:${i}`, added_at: now - i * 86400, overview: "Eine Reise ins Unbekannte. Zwischen vertrauten Orten und neuen Begegnungen beginnt eine Geschichte, die alles verändert.", duration: 90, width: 1920, height: 1080, tmdb_id: 1000 + i, _t: "movie" })),
  shows: Array.from({ length: 14 }, (_, i) => ({ id: 101 + i, title: ["Zwischen den Welten", "Die Küste", "Licht und Schatten", "Aufbruch"][i % 4] + (i >= 4 ? ` ${Math.floor(i / 4) + 1}` : ""), year: 2025, rating: 8.4, seasons: 3, genres: '["Drama","Abenteuer"]', poster: `show:${i}`, backdrop: `wide:${i + 3}`, added_at: now - (i + 1) * 86400, overview: "Alte Geheimnisse, neue Wege. Eine Gruppe von Freunden entdeckt, wie nah Abenteuer und Zuhause beieinanderliegen.", tmdb_id: 2000 + i, _t: "show" })),
};
/* Schalter für Tests in der Adresse: ?leitung=900 (kbit/s), ?staffel3=1 (zuletzt Staffel 3
   geschaut), ?update=1 (neue Fassung auf GitHub), ?kurz=1 (Folge kurz vor dem Ende),
   ?weiter=1 (erster Film bis 0:40 gesehen), ?serievorn=1 (Kopfbild zeigt eine Serie). */
const schalter = new URLSearchParams(location.search);
if (schalter.get("serievorn")) library.shows[0].added_at = now + 60;
const show = (id) => library.shows.find((x) => x.id === id);
const TITEL = ["Ein neuer Anfang", "Die Entscheidung", "Auf der Suche"];
/** Staffel 0 = Specials. Folgennummern: Staffel × 100 + laufende Nummer. */
const seasonsOf = () => [0, 1, 2, 3].map((s) => ({ season: s, episodes: Array.from({ length: s ? 8 : 2 }, (_, i) => ({ id: s * 100 + i + (s ? 0 : 900), season: s, episode: i + 1, title: s ? TITEL[i % 3] : "Hinter den Kulissen", duration: 90, overview: "Die Geschichte geht weiter. Was als kurzer Ausflug beginnt, führt die Gruppe an einen Ort, den niemand von ihnen vergessen wird.", still: `wide:${i}` })) }));
const play = (type, id) => ({
  direct: true, directUrl: `/sample.mp4?titel=${type}-${id}`, transcodeUrl: `/sample.mp4?titel=${type}-${id}&umgewandelt=1`,
  duration: 90, kbps: 9000, width: 1920, height: 1080, vcodec: "h264", acodec: "aac", messUrl: "/api/messung?x=1",
  stufen: [{ id: "medium", height: 720, kbps: 4160 }, { id: "low", height: 480, kbps: 2128 }, { id: "mini", height: 360, kbps: 996 }, { id: "minimal", height: 240, kbps: 464 }],
  kapitel: type === "episode" ? [{ title: "Vorspann", time: 0 }, { title: "Ankunft", time: 20 }, { title: null, time: 50 }] : [],
  intro: type === "episode" ? { start: 2, end: 20 } : null,
  trickplay: { interval: 30, tileWidth: 160, tileHeight: 90, cols: 3, rows: 1, count: 3 }, trickplayUrl: "/player-sprite.svg", untertitelUrl: "/api/preview-subtitles?x=1",
  spuren: { audio: [{ id: "a0", nr: 0, name: "Deutsch", sprache: "deu" }], sub: Array.from({ length: schalter.get("tracks") === "none" ? 0 : 16 }, (_, i) => ({ id: `s${i}`, nr: i, name: `Sprache ${String(i + 1).padStart(2, "0")}`, sprache: i === 0 ? "deu" : "eng", text: true, bild: false })) },
});
/** Antworten auf /api/invoke/<Befehl> */
const invoke = (befehl, body) => ({
  scan_status: { running: false },
  search_episodes: String(body.query || "").length > 2 && "die entscheidung".includes(String(body.query).toLowerCase()) ? [{ id: 101, showId: 101, showTitle: show(101).title, season: 1, episode: 2, title: "Die Entscheidung" }] : [],
  movie_versions: body.id === 2 ? [{ id: 2, width: 1920, height: 1080 }, { id: 2002, width: 1280, height: 720 }] : [],
  tmdb_extras: { cast: ["Mara Lindt", "Jonas Berg", "Ada Winter", "Elif Kaya"].map((name, i) => ({ id: i, name, character: ["Kapitänin", "Funker", "Ärztin", "Lotsin"][i] })), trailers: [] },
  tmdb_videos: [], show_extras: [],
  feed_groups: [{ id: "g1", name: "Wissen", abos: 1, ungelesen: 1 }], feeds_list: [{ id: "f1", titel: "Labor", gruppeIds: ["g1"], benachrichtigen: true }], feed_unread: 1, get_setting: null,
  feed_items: [{ id: "i1", titel: "Wie weit ist es bis zum Mond?", feedId: "f1", feedTitel: "Labor", gelesen: false, istShort: false, bild: image("x:3", "w1280"), beschreibung: "Eine kurze Reise mit Umwegen. ".repeat(6), url: "https://www.youtube.com/watch?v=abcdefghijk" }],
})[befehl] ?? null;
let favorites = [{ mediaType: "movie", refId: 2 }, { mediaType: "show", refId: 101 }];
let progress = [{ mediaType: "movie", refId: 1, position: schalter.get("weiter") ? 40 : 12, duration: 90, watched: false, updatedAt: 1 },
  ...(schalter.get("staffel3") ? [{ mediaType: "episode", refId: 303, position: 88, duration: 90, watched: true, updatedAt: 9 }] : []),
  ...(schalter.get("kurz") ? [{ mediaType: "episode", refId: 100, position: 70, duration: 90, watched: false, updatedAt: 2 }] : [])];
/** Was die App an den Server geschickt hat — für die Tests. */
export const gesendet = (globalThis.__gesendet = []);
export function image(p, size) {
  const i = +(p?.split(":")[1] || 0), wide = size === "w1280", w = wide ? 1280 : 500, h = wide ? 720 : 750;
  const name = names[i % names.length].toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${colors[i % colors.length]}"/><stop offset="1" stop-color="#10121e"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><circle cx="${w * .73}" cy="${h * .32}" r="${w * .22}" fill="#ffffff" opacity=".10"/><path d="M0 ${h * .73} L${w * .35} ${h * .3} L${w * .7} ${h * .72} L${w} ${h * .5} V${h} H0Z" fill="#050913" opacity=".45"/><path d="M0 ${h * .85} L${w * .6} ${h * .58} L${w} ${h * .8} V${h} H0Z" fill="#080a11" opacity=".6"/><text x="${w * .09}" y="${h * .83}" fill="white" font-family="Arial,sans-serif" font-size="${wide ? 65 : 40}" font-weight="800">${name}</text><text x="${w * .09}" y="${h * .89}" fill="#cbd0df" font-family="Arial,sans-serif" font-size="${wide ? 20 : 16}" letter-spacing="4">GHGFLIX · VORSCHAUDATEN</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
export function installFixtures() {
  const original = window.fetch.bind(window);
  window.fetch = async (input, opts = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.origin);
    if (url.host === "api.github.com") {
      const datei = (art) => ({ name: `GHGFlix-${art}-99.0.0.apk`, size: 61000000, browser_download_url: `https://github.com/BastiLd/GHGFLIX/releases/download/v99.0.0/GHGFlix-${art}-99.0.0.apk` });
      return new Response(JSON.stringify({ assets: schalter.get("update") ? [datei("Mobile"), datei("TV")] : [] }));
    }
    if (!url.pathname.startsWith("/api/")) return original(input, opts);
    await new Promise((resolve) => setTimeout(resolve, 30));
    const p = url.pathname, body = opts.body ? JSON.parse(opts.body) : {};
    if (p === "/api/library" && new URLSearchParams(location.search).get("fault") === "library") return new Response(JSON.stringify({ error: "Vorschau: Server vorübergehend nicht erreichbar." }), { status: 503 });
    if (opts.method === "POST") gesendet.push({ p: p + url.search, body });
    if (p === "/api/messung") {
      const kb = +url.searchParams.get("kb"), kbps = +(schalter.get("leitung") || 60000);
      await new Promise((resolve) => setTimeout(resolve, (kb * 8192) / kbps));
      return new Response(new Uint8Array(kb * 1024));
    }
    let data;
    if (p === "/api/ping") data = { app: "ghgflix-server", version: "2.8.0", auth: schalter.has("passwort"), accounts:true, id:"preview", server_id: "preview" };
    // Kopplung und Google-Anmeldung zeigen am Fernseher einen QR-Code und warten dann auf das Handy
    else if (p === "/api/pair/start") data = { code: "K7M4XP", abholToken: "x".repeat(64) };
    else if (p === "/api/pair/check") data = { status: "offen" };
    else if (p === "/api/accounts/google/start") data = { url: `${location.origin}/api/accounts/google/go?id=${"k3Jx_Qz7".repeat(4)}`, id: "g1" };
    else if (p === "/api/accounts/google/check") data = { state: "pending" };
    else if (p === "/api/accounts/me" && schalter.has("abgemeldet")) return new Response(JSON.stringify({ error: "Bitte anmelden.", code: "account_required" }), { status: 401 });
    else if(p==='/api/accounts/me')data={account:{id:1,email:'preview@example.test',isAdmin:true},profile:{id:1,name:'Alex',avatar:null,is_child:0,max_age:12}};
    else if(p==='/api/accounts/status')data={required:true,setupNeeded:false,registration:true,google:schalter.has("abgemeldet")};
    else if(p==='/api/accounts/select-profile')data={id:body.id,name:body.id===1?'Alex':'Familie',avatar:null,is_child:0,max_age:12};
    else if (p === "/api/library") data = library;
    else if (p === "/api/profiles") data = [{ id: 1, name: "Alex", color: "#e50914" }, { id: 2, name: "Familie", color: "#477cc2" }];
    else if (p === "/api/continue" || p === "/api/history") data = library.movies.slice(0, 6).map((m) => ({ ...m, mediaType: "movie", refId: m.id, position: 12, duration: 90 }));
    else if (p.startsWith("/api/invoke/")) data = { result: invoke(p.split("/").pop(), body) };
    else if (p === "/api/scan" || p === "/api/hls/stop") data = { ok: true };
    else if (p === "/api/favorites") {
      if (opts.method === "POST") { const existing = favorites.some((f) => f.mediaType === body.mediaType && f.refId === body.refId); favorites = existing ? favorites.filter((f) => !(f.mediaType === body.mediaType && f.refId === body.refId)) : [...favorites, body]; data = { favorite: !existing }; }
      else data = favorites;
    }
    else if (p === "/api/progress") { if (opts.method === "POST") { progress = [...progress.filter((x) => !(x.mediaType === body.mediaType && x.refId === body.refId)), body]; data = { ok: true }; } else data = progress; }
    else if (p.startsWith("/api/movies/")) data = library.movies.find((x) => x.id === +p.split("/").pop());
    else if (p.startsWith("/api/shows/")) data = { show: show(+p.split("/").pop()), seasons: seasonsOf(), movies: [] };
    else if (p.startsWith("/api/play/")) data = play(...p.split("/").slice(3));
    else if (p === "/api/preview-subtitles") return new Response("WEBVTT\n\n00:00:00.000 --> 00:01:30.000\nVorschau-Untertitel\n", { headers: { "Content-Type": "text/vtt" } });
    else if (p === "/api/apk/status") data = { available: false };
    else if (p === "/api/settings") data = {};
    else if (p === "/api/watched") data = { ok: true };
    else return new Response(JSON.stringify({ error: `Vorschau-Endpunkt fehlt: ${p}` }), { status: 404 });
    return new Response(JSON.stringify(data ?? {}), { headers: { "Content-Type": "application/json" } });
  };
}
