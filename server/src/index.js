import { sendNewPosts,unsubscribePush } from "./push.js";
import { checkNativeReceipts,unsubscribeNativePush } from "./native-push.js";
// GHGFlix Server — a small Plex/Jellyfin-style media server with zero npm
// dependencies. HTTP + routing on node:http, storage on node:sqlite,
// video via ffmpeg. Designed for ZimaOS/Docker (see ../Dockerfile).
import { createServer } from "node:http";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, readFileSync, writeFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { join, normalize, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openDb, getSetting, setSetting, settingOr, listLibraries, addLibrary, removeLibrary, resolveProfile } from "./db.js";
import { listServerProfiles, saveServerProfile, recordFavorite, favoriteStates, applyFavoriteStates } from './profile.js';
import { scanLibrary, scanState, removeLibraryContent, detectLibraries, BROWSE_ROOTS, primaryRoot, isSystemDir } from "./scanner.js";
import { canDirectPlay, killAllTranscodes, serveFile, serveTranscode } from "./stream.js";
import { senden } from "./senden.js";
import { mitTeil } from "./parser.js";
import { medium, mediumZeile } from "./medium.js";
import { stufenFuer } from "./qualitaet.js";
import { alleHlsBeenden, haeppchenListe, haeppchenSenden, hlsVerlassen, istAppleClient, masterPlaylist, sitzung, sitzungStarten } from "./hls.js";
import { dateiAlsVtt, eingebettetAlsVtt, spurenHolen } from "./spuren.js";
import { kopplungsSeite, loeseKopplungEin, pruefeKopplung, starteKopplung } from "./koppeln.js";
import { cachedImage, tmdbEnabled } from "./tmdb.js";
import * as supabase from "./supabase.js";
import { handleInvoke } from "./invoke.js";
import * as serienfilme from "./serienfilme.js";
import * as kanaele from "./kanaele.js";
import { makeThumb, trickplayInfo, ensureTrickplay, pruneThumbCache, TRICK_DIR } from "./thumbs.js";
import { isLocalRef, localRefPath, imageMime } from "./artwork.js";
import { isImage } from "./parser.js";
import { spawn } from "node:child_process";
import * as accounts from './accounts.js';
import {googleConfigured,startGoogle,googleCallback,checkGoogle,finishGoogle,googleAuthorizationUrl} from './google-auth.js';
import { accountContext } from './account-context.js';
import { authorizeInvoke, filterInvoke, authorizeRest, requireAdmin, requireMedia, requirePath, filterMedia, filterRefs } from './access.js';

const PORT = parseInt(process.env.PORT || "8484", 10);
const SERVER_ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
// webapp/ = the REAL desktop UI built for the browser (vite build:web);
// web/    = legacy fallback (icon, manifest) for files not in the build
const WEBAPP_DIR = process.env.GHGFLIX_WEB_DIR ? resolve(process.env.GHGFLIX_WEB_DIR) : join(SERVER_ROOT, "webapp");
const LEGACY_DIR = join(SERVER_ROOT, "web");
const WEB_DIR = existsSync(join(WEBAPP_DIR, "index.html")) ? WEBAPP_DIR : LEGACY_DIR;
const VERSION = "3.9.0";

const db = openDb();
accounts.initializeAccounts();

// ARCH-16: stable per-installation ID (random UUID, created once). Clients use
// it to key their sync cursors (S-017) so switching between addresses
// (LAN/Domain/Tailscale) of the SAME server doesn't create duplicate cursors.
if (!getSetting("server_id")) setSetting("server_id", randomBytes(16).toString("hex"));
const SERVER_ID = getSetting("server_id");

// ── auth ────────────────────────────────────────────────────────────────────
// Optional: set GHGFLIX_PASSWORD (env or setting). Tokens survive restarts.
// SEC-003: tokens expire 180 days after their last USE (verlorene/verkaufte
// Geräte behalten keinen ewig gültigen Zugang, ein täglich benutztes Handy wird
// aber nicht mitten in der Folge abgemeldet). Altes Format wird migriert.
const password = () => settingOr("password", "GHGFLIX_PASSWORD", "");
const DAY_MS = 24 * 60 * 60 * 1000;
const TOKEN_TTL_MS = 180 * DAY_MS;
const TOKEN_MAX = 200;
const tokens = new Map(); // token → lastUsedAt (ms), älteste Nutzung zuerst
try {
  for (const t of JSON.parse(getSetting("auth_tokens") || "[]")) {
    if (Array.isArray(t)) tokens.set(String(t[0]), Number(t[1]) || Date.now());
    else tokens.set(String(t), Date.now());
  }
} catch {}
const saveTokens = () => {
  // Obergrenze nach letzter Nutzung. Vorher flog bei der 51. Anmeldung das
  // älteste Token raus — auch wenn der Fernseher es gerade benutzte.
  while (tokens.size > TOKEN_MAX) tokens.delete(tokens.keys().next().value);
  setSetting("auth_tokens", JSON.stringify([...tokens.entries()]));
};
/** Nutzung vermerken: höchstens einmal am Tag schreiben, ans Ende rücken. */
function touchToken(t) {
  const now = Date.now();
  if (now - tokens.get(t) < DAY_MS) return;
  tokens.delete(t); tokens.set(t, now);
  saveTokens();
}
const tokenValid = (t) => tokens.has(t) && Date.now() - tokens.get(t) <= TOKEN_TTL_MS;

function authed(req, url) {
  if (!password()) return true;
  const h = req.headers.authorization || "";
  const t = h.startsWith("Bearer ") ? h.slice(7) : url.searchParams.get("token") || "";
  const session = accounts.sessionFor(t);
  if (session) {
    const serverToken = [...tokens.keys()].find((x) => accounts.digest(x) === session.server_token_hash);
    if (!serverToken || !tokenValid(serverToken)) return false;
    touchToken(serverToken);
    return true;
  }
  if (!tokens.has(t)) return false;
  if (!tokenValid(t)) {
    tokens.delete(t);
    saveTokens();
    return false;
  }
  touchToken(t);
  return true;
}

// SEC-008/SRV-007: Brute-Force-Schutz für /api/login — nach 8 Fehlversuchen
// von derselben IP 5 Minuten Sperre.
const loginFails = new Map(); // ip → { n, until }

// ── helpers ─────────────────────────────────────────────────────────────────
const json = (res, data, status = 200) => {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
};
/**
 * Anfrage-Inhalt einlesen.
 *
 * Versteht JSON (so sprechen die Apps) und Formulardaten im Format
 * application/x-www-form-urlencoded. Letzteres braucht die Kopplungsseite,
 * die das Handy nach dem Scannen des QR-Codes öffnet: Ein schlichtes
 * HTML-Formular funktioniert auf jedem Browser, auch ohne JavaScript —
 * und genau das ist dort gewollt.
 */
const readBody = (req) =>
  new Promise((resolve, reject) => {
    let buf = "", zuGross = false;
    req.on("error", reject);
    req.on("data", (d) => {
      if (zuGross) return;
      buf += d;
      if (buf.length <= 10_000_000) return;
      // Wirklich aufhören: Vorher wurde weiter gesammelt, bis der Speicher voll war und
      // der Server abstürzte — ganz ohne Anmeldung.
      zuGross = true; buf = "";
      reject(Object.assign(new Error("Anfrage zu groß"), { status: 413 }));
      req.pause();
    });
    req.on("end", () => {
      if (zuGross) return;
      if (!buf) return resolve({});
      const art = String(req.headers["content-type"] || "");
      if (art.includes("x-www-form-urlencoded")) {
        const aus = {};
        for (const [k, v] of new URLSearchParams(buf)) aus[k] = v;
        return resolve(aus);
      }
      try {
        resolve(JSON.parse(buf));
      } catch {
        // Kein JSON, aber vielleicht doch ein Formular ohne passenden Kopf
        if (buf.includes("=")) {
          const aus = {};
          for (const [k, v] of new URLSearchParams(buf)) aus[k] = v;
          return resolve(aus);
        }
        reject(new Error("invalid json"));
      }
    });
  });

// "extra" = Bonusmaterial einer Serie (Tabelle extras) — spielt über dieselben
// Wege wie Filme und Folgen, hat aber keinen Fortschritt.
const mediaRow = (type, id) => mediumZeile(type, id);
/** `f=<episode_files.id>` wählt eine Qualitätsvariante derselben Folge. */
const variante = (url) => parseInt(url.searchParams.get("f") || "", 10) || null;

/* Prüfdaten für die Geschwindigkeitsmessung der Apps. Zufall, damit unterwegs
   nichts komprimiert wird und ein langsames Netz schnell aussehen lässt. */
const MESSDATEN = randomBytes(1024 * 1024);

/**
 * Intro-Bereich einer Folge: eigenes Kapitel "Intro" → an der Folge gemerkt →
 * an der Serie gemerkt. Kein geratener Wert: Ohne Angabe gibt es keinen Knopf,
 * denn blind 85 Sekunden zu überspringen schneidet den Anfang der Folge ab.
 */
function introFenster(db, folge, kapitel) {
  const i = kapitel.findIndex((k) => /intro|opening|\bop\b|vorspann|titelsong|theme song/i.test(k.title || ""));
  if (i >= 0) {
    const start = kapitel[i].time, ende = kapitel[i + 1]?.time;
    if (ende > start + 2) return { start, end: ende };
  }
  for (const r of [folge, db.prepare("SELECT intro_start, intro_end FROM shows WHERE id=?").get(folge.show_id)]) {
    if (r?.intro_start != null && r.intro_end > r.intro_start + 2) return { start: r.intro_start, end: r.intro_end };
  }
  return null;
}

/** Rohes Bearer-/Query-Token der Anfrage (für Bild-URLs ohne Header). */
function bearerToken(req, url) {
  const h = req.headers.authorization || "";
  return h.startsWith("Bearer ") ? h.slice(7) : url.searchParams.get("token") || "";
}

/**
 * SICHERHEIT: Nur Dateien, die wirklich in der Bibliothek stehen, dürfen als
 * Vorschau/Standbild verarbeitet werden. Vorher nahm /api/thumbfile JEDEN Pfad
 * entgegen — ein angemeldeter Nutzer hätte Einzelbilder beliebiger Dateien des
 * Containers ziehen können.
 */
function isLibraryFile(path) {
  if (!path) return false;
  return !!(
    db.prepare("SELECT 1 FROM movies WHERE path = ?").get(path) ||
    db.prepare("SELECT 1 FROM episodes WHERE path = ?").get(path) ||
    db.prepare("SELECT 1 FROM episode_files WHERE path = ?").get(path) ||
    db.prepare("SELECT 1 FROM extras WHERE path = ?").get(path)
  );
}

/**
 * Ordner-Browser: nur innerhalb der konfigurierten Wurzeln (BROWSE_ROOTS) bzw.
 * unterhalb bereits eingetragener Bibliotheken navigieren.
 */
function withinBrowseRoots(target) {
  const norm = (s) => normalize(String(s)).replace(/\\/g, "/").replace(/\/+$/, "") || "/";
  const t = norm(target);
  const roots = [...BROWSE_ROOTS, ...listLibraries().map((l) => l.path), primaryRoot()].map(norm);
  return roots.some((r) => r === "/" || t === r || t.startsWith(r + "/"));
}

/** Lokale Bilddatei: muss eine Bildendung haben UND unter einer Bibliothek
 *  bzw. im Daten-Ordner (erzeugte Standbilder) liegen. */
function isAllowedImage(file) {
  if (!isImage(file)) return false;
  if (!existsSync(file)) return false;
  const norm = (s) => s.replace(/\\/g, "/").replace(/\/+$/, "");
  const roots = [...listLibraries().map((l) => l.path), process.env.DATA_DIR || "/data"];
  return roots.some((r) => norm(file).startsWith(norm(r) + "/"));
}

/**
 * Wo liegt die Handy-/TV-App (APK)? Zuerst im DATEN-Ordner (überlebt jedes
 * Server-Update, dort legt der Nutzer sie über ZimaOS → Files ab), sonst die
 * im Image mitgelieferte. Gibt null zurück, wenn keine vorhanden ist.
 */
/**
 * Version der hinterlegten App-Datei.
 *
 * Die Versionsnummer steckt zwar in der APK selbst, liegt dort aber im
 * binären Android-Manifest — sie herauszulesen wäre unverhältnismäßig
 * aufwendig. Stattdessen legt das Upload-Skript sie als kleine Textdatei
 * daneben. Fehlt sie (Datei von Hand kopiert), meldet der Server null und
 * die Apps bieten das Update schlicht ohne Versionsvergleich an.
 */
function apkVersion(tv = false) {
  const datei = apkPath(tv);
  if (!datei || !beidateiGilt(datei, ".version")) return null;
  try {
    const v = readFileSync(datei + ".version", "utf8").trim();
    return /^[\d.]+$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * Pruefsumme der hinterlegten App-Datei (SHA-256).
 *
 * WOZU: Am Fernseher meldet Android bei einer unvollstaendig geladenen Datei
 * nur "Problem beim Parsen des Pakets" und nennt keinen Grund. Mit einer
 * veroeffentlichten Pruefsumme laesst sich in zehn Sekunden feststellen, ob
 * ueberhaupt dieselbe Datei angekommen ist — statt im Dunkeln zu suchen.
 *
 * Die Summe wird beim Hochladen einmal berechnet und daneben abgelegt. Fehlt
 * sie (Datei von Hand kopiert), wird sie beim ersten Abruf nachgeholt: bei
 * 60 MB dauert das den Bruchteil einer Sekunde, danach steht sie in der Datei.
 */
function apkHash(tv = false) {
  const datei = apkPath(tv);
  if (!datei) return null;
  try {
    const h = beidateiGilt(datei, ".sha256") ? readFileSync(datei + ".sha256", "utf8").trim() : "";
    if (/^[0-9a-f]{64}$/.test(h)) return h;
  } catch { /* noch nicht berechnet — unten nachholen */ }
  try {
    const h = createHash("sha256").update(readFileSync(datei)).digest("hex");
    try { writeFileSync(datei + ".sha256", h); } catch { /* nur ein Zwischenspeicher */ }
    return h;
  } catch {
    return null;
  }
}

/** Wurde die APK danach von Hand ausgetauscht, beschreiben Version und Prüfsumme daneben
 *  noch die alte: Handys sahen dann kein Update, und die Prüfsumme passte nie. */
function beidateiGilt(datei, endung) {
  try { return statSync(datei + endung).mtimeMs >= statSync(datei).mtimeMs; } catch { return false; }
}

/** Hinterlegte App-Datei. Handy und Fernseher haben getrennte Pakete: Die Handy-App hat
 *  am Fernseher keinen Eintrag im Startmenü und ist dort „installiert, aber nirgends". */
function apkPath(tv = false) {
  const ordner = join(process.env.DATA_DIR || "/data", "apk");
  const kandidaten = tv
    ? [join(ordner, "GHGFlix-TV.apk")]
    : [join(ordner, "GHGFlix.apk"), join(ordner, "ghgflix.apk"), join(SERVER_ROOT, "apk", "GHGFlix.apk")];
  for (const f of kandidaten) {
    try { if (statSync(f).isFile()) return f; } catch { /* nicht da */ }
  }
  // beliebige .apk im Daten-Ordner akzeptieren (falls anders benannt)
  try {
    const hit = readdirSync(ordner).find((f) => f.toLowerCase().endsWith(".apk") && /tv/i.test(f) === tv);
    if (hit) return join(ordner, hit);
  } catch { /* Ordner fehlt */ }
  return null;
}

/* Liegt keine App-Datei auf dem Server, führt /apk (bzw. /apk/tv) zur neuesten
   Veröffentlichung. So genügt am Fernseher immer dieselbe kurze Adresse, ohne dass
   vorher jemand eine Datei hochladen muss. */
const veroeffentlicht = { um: 0, apk: {} };
async function neuesteApk(tv) {
  if (Date.now() - veroeffentlicht.um > 30 * 60_000) {
    veroeffentlicht.um = Date.now();
    try {
      const r = await fetch("https://api.github.com/repos/BastiLd/GHGFLIX/releases/latest", {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "GHGFlix-Server" }, signal: AbortSignal.timeout(8000),
      });
      const dateien = r.ok ? (await r.json()).assets || [] : [];
      const finde = (muster) => dateien.map((a) => a.browser_download_url).find((u) => muster.test(String(u)));
      veroeffentlicht.apk = {
        tv: finde(/^https:\/\/github\.com\/BastiLd\/GHGFLIX\/releases\/download\/[^/]+\/GHGFlix-TV-[\d.]+\.apk$/),
        handy: finde(/^https:\/\/github\.com\/BastiLd\/GHGFLIX\/releases\/download\/[^/]+\/GHGFlix-Mobile-[\d.]+\.apk$/),
      };
    } catch { veroeffentlicht.um = Date.now() - 29 * 60_000; /* gleich noch einmal versuchen dürfen */ }
  }
  return veroeffentlicht.apk[tv ? "tv" : "handy"] ?? null;
}

/**
 * Bilder für die EINFACHE API (Handy-App, TV-Browser): lokale Dateien
 * (poster.jpg/fanart.jpg neben dem Film) bzw. aus dem Video erzeugte
 * Standbilder haben Vorrang vor TMDb — sonst blieben dort Kacheln leer,
 * obwohl der Server längst ein Bild hat.
 */
function withArt(row) {
  if (!row) return row;
  const local = (v) => (v ? (isLocalRef(v) ? v : "local:" + v) : null);
  return {
    ...row,
    poster: local(row.local_poster) ?? row.poster ?? null,
    backdrop: local(row.local_backdrop) ?? row.backdrop ?? null,
    still: row.still ?? local(row.local_still) ?? null,
  };
}

/** progress rows in TMDb coordinates (the cross-device sync format). */
function progressAsTmdb(profileId, since = 0) {
  return db
    .prepare(
      `SELECT pr.media_type, pr.position, pr.duration, pr.watched, pr.updated_at,
              COALESCE(m.tmdb_id, s.tmdb_id) tmdb_id,
              COALESCE(e.season, -1) season, COALESCE(e.episode, -1) episode
       FROM progress pr
       LEFT JOIN movies m ON pr.media_type='movie' AND m.id = pr.ref_id
       LEFT JOIN episodes e ON pr.media_type='episode' AND e.id = pr.ref_id
       LEFT JOIN shows s ON s.id = e.show_id
       WHERE pr.profile_id = ? AND pr.updated_at > ? AND COALESCE(m.tmdb_id, s.tmdb_id) IS NOT NULL
         AND COALESCE(e.teil,1) = 1 -- weitere Teile kennt TMDb nicht`,
    )
    .all(profileId, since);
}

async function upsertTmdbProgress(profileId, rows) {
  let applied = 0;
  for (const r of rows) {
    if (!r || !r.tmdbId || !["movie", "episode"].includes(r.mediaType)) continue;
    db.prepare(
      `INSERT INTO pending_progress (profile_id, media_type, tmdb_id, season, episode, position, duration, watched, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT(profile_id, media_type, tmdb_id, season, episode) DO UPDATE SET
         position=excluded.position, duration=excluded.duration, watched=excluded.watched, updated_at=excluded.updated_at
       WHERE excluded.updated_at > pending_progress.updated_at`,
    ).run(
      profileId,
      r.mediaType,
      r.tmdbId,
      r.season ?? -1,
      r.episode ?? -1,
      r.position ?? 0,
      r.duration ?? 0,
      r.watched ? 1 : 0,
      r.updatedAt ?? Date.now(),
    );
    applied++;
  }
  // resolve immediately for known media — awaited so the HTTP response only
  // returns once the rows are actually visible in `progress` (S-011: the old
  // fire-and-forget version raced against the client's next pull)
  const { applyPendingProgress } = await import("./scanner.js");
  applyPendingProgress(db);
  return applied;
}

// ── static web UI ───────────────────────────────────────────────────────────
const STATIC_MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".json": "application/json",
};
function serveStatic(res, urlPath) {
  let rel = urlPath === "/" ? "/index.html" : urlPath;
  let file = normalize(join(WEB_DIR, rel));
  if ((!file.startsWith(WEB_DIR) || !existsSync(file) || !statSync(file).isFile()) && WEB_DIR !== LEGACY_DIR) {
    const legacy = normalize(join(LEGACY_DIR, rel));
    if (legacy.startsWith(LEGACY_DIR) && existsSync(legacy) && statSync(legacy).isFile()) file = legacy;
  }
  if ((!file.startsWith(WEB_DIR) && !file.startsWith(LEGACY_DIR)) || !existsSync(file) || !statSync(file).isFile()) {
    // SPA-Rückfall
    const index = join(WEB_DIR, "index.html");
    if (!existsSync(index)) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Weboberfläche nicht gefunden (webapp/index.html fehlt im Image)");
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return senden(createReadStream(index), res);
  }
  res.writeHead(200, {
    "Content-Type": STATIC_MIME[extname(file)] || "application/octet-stream",
    "Cache-Control": ["/index.html", "/sw.js", "/manifest.webmanifest", "/build-info.json"].includes(rel) ? "no-cache" : "public, max-age=3600",
  });
  senden(createReadStream(file), res);
}

// ── request handling ────────────────────────────────────────────────────────
async function handle(req, res) {
  // "//" oder "http://[" sind keine gültigen Adressen. Die Ausnahme daraus beendete den
  // ganzen Server — jeder, der den Port erreichte, konnte ihn so abschalten.
  let url;
  try { url = new URL(req.url, "http://x"); } catch { return res.writeHead(400).end(); }
  const p = url.pathname;

  res.setHeader("Access-Control-Allow-Origin", "*"); // desktop app + Expo dev
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  // SRV-034: Basis-Sicherheitsheader für die Web-Oberfläche
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  /* URSACHE VON "Fehler 153" IN DER YOUTUBE-EINBETTUNG — nicht zurückdrehen:
     Hier stand `no-referrer`. Damit schickt der Browser beim Laden des
     YouTube-<iframe> KEINEN Referer-Header. YouTube verweigert die
     Einbettung dann mit "Fehler 153 – Fehler bei der Konfiguration des
     Videoplayers", weil es nicht feststellen kann, wer da einbettet.

     `strict-origin-when-cross-origin` ist der heutige Browser-Standard:
     fremde Seiten bekommen NUR den Ursprung (kein Pfad, keine Parameter,
     also auch kein Token), und bei einem Rückschritt von https auf http gar
     nichts. Der Datenschutz-Gewinn von `no-referrer` gegenüber dieser
     Einstellung ist minimal — der Preis war ein kaputter Trailer. */
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  if (req.method === "OPTIONS") return res.writeHead(204).end();

  if(p==='/api/accounts/google/go'){
    res.writeHead(302,{Location:googleAuthorizationUrl(url.searchParams.get('id')),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});return res.end();
  }
  if(p==='/api/accounts/google/callback') {
    try{await googleCallback(url.searchParams);res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'"});return res.end('<!doctype html><meta name="viewport" content="width=device-width"><title>GHGFlix Anmeldung</title><body style="background:#111;color:white;font:20px system-ui;padding:40px">Google bestätigt. Kehre zur GHGFlix-App zurück, um die Anmeldung abzuschließen.</body>');}
    catch{res.writeHead(400,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});return res.end('Anmeldung abgebrochen oder abgelaufen. Bitte in GHGFlix neu starten.');}
  }
  // ── App-Verteilung: Installationsseite + APK-Download ──────────────────────
  // Bewusst OHNE Anmeldung erreichbar: am Fernseher tippt man die Adresse in
  // die "Downloader"-App ein, die kein Login-Formular anzeigen kann.
  if (p === "/app" || p === "/install" || p === "/api/app") {
    const file = join(LEGACY_DIR, "install.html");
    if (!existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    return senden(createReadStream(file), res);
  }
  const fuerTv = p === "/apk/tv" || url.searchParams.get("tv") === "1";
  if (["/apk", "/apk/tv", "/GHGFlix.apk", "/ghgflix.apk", "/api/apk/download"].includes(p)) {
    const file = apkPath(fuerTv);
    if (!file) {
      const extern = await neuesteApk(fuerTv);
      if (extern) return res.writeHead(302, { Location: extern, "Cache-Control": "no-store" }).end();
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Noch keine App-Datei hinterlegt. Anleitung: " + "/app");
    }
    const st = statSync(file);
    res.writeHead(200, {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Length": st.size,
      "Content-Disposition": `attachment; filename="GHGFlix${fuerTv ? "-TV" : ""}.apk"`,
      "Cache-Control": "no-cache",
    });
    return senden(createReadStream(file), res);
  }
  if (p === "/api/apk/status") {
    const file = apkPath(fuerTv);
    if (!file) return json(res, { available: false, canUpload: !!password() });
    const st = statSync(file);
    return json(res, {
      available: true,
      version: apkVersion(fuerTv),
      geraet: fuerTv ? "tv" : "handy",
      sizeMb: (st.size / 1024 / 1024).toFixed(1),
      bytes: st.size,
      sha256: apkHash(fuerTv),
      modified: new Date(st.mtimeMs).toLocaleDateString("de-DE"),
      url: fuerTv ? "/apk/tv" : "/api/apk/download",
      canUpload: !!password(),
    });
  }
  /* ── Kopplung: Zugang ohne Tippen am Fernseher ───────────────────────
     Der Fernseher holt sich einen Code, zeigt ihn als QR-Code, das Handy
     scannt ihn und gibt das Passwort ein. Details in src/koppeln.js.
     Diese drei Endpunkte liegen bewusst VOR der Token-Pruefung — sie sind
     ja gerade dafuer da, ein Token zu bekommen.

     ACHTUNG: Diese drei Blöcke steckten bis 07/2026 versehentlich INNERHALB
     des /api/apk-Blocks. Eine Anfrage kann nie gleichzeitig /api/apk UND
     /api/pair/start sein — die Kopplung war dadurch über HTTP nie
     erreichbar, obwohl koppeln.js für sich getestet war und die Funktion
     als fertig gemeldet wurde. Nicht wieder hineinschieben:
     test/routen.test.mjs prüft genau diese Erreichbarkeit. */
  if (p === "/api/pair/start" && req.method === "POST") {
    if (!password()) return json(res, { error: "Ohne Server-Passwort ist keine Kopplung noetig." }, 400);
    const body = await readBody(req).catch(() => ({}));
    const vorgang = starteKopplung(body?.geraet || "Fernseher");
    if (!vorgang) return json(res, { error: "Kein Code frei — kurz warten." }, 503);
    return json(res, vorgang);
  }

  if (p === "/api/pair/check") {
    const ergebnis = pruefeKopplung(url.searchParams.get("code"),url.searchParams.get("abholToken"));
    return json(res, ergebnis);
  }

  /* Die Seite, die das Handy nach dem Scannen oeffnet. */
  if (p === "/koppeln" || p === "/api/pair/page") {
    if (req.method === "POST") {
      const body = await readBody(req).catch(() => ({}));
      const code = String(body.code || "").toUpperCase().trim();
      const pw = String(body.passwort ?? body.password ?? "");
      const html = (o) => {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(kopplungsSeite(o));
      };
      if (!password()) return html({ code, meldung: "Dieser Server hat kein Passwort — der Fernseher kommt auch so hinein." });
      if (pw !== password()) return html({ code, meldung: "Falsches Passwort." });
      const t = randomBytes(24).toString("hex");
      if (!loeseKopplungEin(code, t)) {
        return html({ code, meldung: "Dieser Code ist abgelaufen. Am Fernseher einen neuen anzeigen lassen." });
      }
      tokens.set(t, Date.now());
      saveTokens();
      console.log("[koppeln] Fernseher freigeschaltet");
      return html({ fertig: true });
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(kopplungsSeite({ code: String(url.searchParams.get("code") || "").toUpperCase() }));
  }

  // App-Datei vom PC hochladen — spart das Herumschieben im Datei-Manager.
  // NUR mit gesetztem Server-Passwort UND gültigem Token: ohne Passwort wäre
  // das ein offenes Tor, um eine Datei auf dem NAS abzulegen.
  if (p === "/api/apk" && req.method === "POST") {
    if (!password()) {
      return json(res, { error: "Hochladen nur mit gesetztem Server-Passwort (GHGFLIX_PASSWORD)." }, 403);
    }
    if (!authed(req, url)) return json(res, { error: "unauthorized" }, 401);
    const uploader=accounts.sessionFor(bearerToken(req,url));
    if (!uploader) return json(res,{error:'Bitte mit deinem Account anmelden.',code:'account_required'},401);
    // Das Upload-Skript meldet sich nur an und wählt kein Profil. Ist eines aktiv, darf es
    // kein Kinderprofil sein.
    requireAdmin(uploader, uploader.profile_id ? accounts.activeProfile(uploader) : null);
    const dir = join(process.env.DATA_DIR || "/data", "apk");
    const target = join(dir, fuerTv ? "GHGFlix-TV.apk" : "GHGFlix.apk");
    const tmp = target + ".teil";
    try {
      mkdirSync(dir, { recursive: true });
    } catch (e) {
      return json(res, { error: "Ordner nicht anlegbar: " + String(e.message || e) }, 500);
    }
    return new Promise((resolve) => {
      let bytes = 0;
      let magicOk = null;
      let abgebrochen = false;
      const out = createWriteStream(tmp);
      const abbruch = (msg, code = 400) => {
        if (abgebrochen) return;
        abgebrochen = true;
        req.unpipe(out);
        out.destroy();
        try { rmSync(tmp, { force: true }); } catch { /* egal */ }
        /* Erst antworten, dann trennen: Früher wurde die Verbindung zuerst gekappt, und
           statt „Das ist keine APK-Datei" stand im Skript nur „Verbindung unterbrochen". */
        res.setHeader("Connection", "close");
        if (!res.destroyed) json(res, { error: msg }, code);
        req.resume();
        setTimeout(() => req.destroy(), 1500).unref();
        resolve();
      };
      req.on("data", (chunk) => {
        if (abgebrochen) return;
        // Eine APK ist ein ZIP: die ersten beiden Bytes sind "PK".
        if (magicOk === null && chunk.length >= 2) {
          magicOk = chunk[0] === 0x50 && chunk[1] === 0x4b;
          if (!magicOk) return abbruch("Das ist keine APK-Datei (ZIP-Kennung fehlt).");
        }
        bytes += chunk.length;
        if (bytes > 500 * 1024 * 1024) return abbruch("Datei zu groß (max. 500 MB).", 413);
      });
      req.on("error", () => abbruch("Übertragung abgebrochen.", 400));
      req.pipe(out);
      out.on("finish", () => {
        if (bytes < 1024) return abbruch("Datei ist leer.");
        try {
          renameSync(tmp, target);
        } catch (e) {
          return abbruch("Speichern fehlgeschlagen: " + String(e.message || e), 500);
        }
        /* Versionsnummer daneben ablegen, damit die Apps vergleichen koennen,
           ob sich das Herunterladen ueberhaupt lohnt. Sie kommt vom
           Upload-Skript als ?version=3.1.0 mit. */
        const version = String(url.searchParams.get("version") || "").trim();
        try {
          if (/^[\d.]+$/.test(version)) writeFileSync(target + ".version", version);
          else rmSync(target + ".version", { force: true });
        } catch { /* nicht schlimm - dann eben ohne Versionsvergleich */ }

        /* Pruefsumme neu berechnen und daneben legen. Wichtig: die ALTE Summe
           muss vorher weg, sonst gehoert sie zur vorigen Datei und wuerde
           faelschlich einen Uebertragungsfehler melden. */
        try {
          rmSync(target + ".sha256", { force: true });
          writeFileSync(target + ".sha256", createHash("sha256").update(readFileSync(target)).digest("hex"));
        } catch { /* dann wird sie beim ersten Abruf nachgeholt */ }

        console.log(`[apk] neue App-Datei abgelegt (${(bytes / 1024 / 1024).toFixed(1)} MB${version ? ", Version " + version : ""})`);
        json(res, { ok: true, version: version || null, sizeMb: (bytes / 1024 / 1024).toFixed(1), url: fuerTv ? "/apk/tv" : "/apk" });
        resolve();
      });
    });
  }

  if (!p.startsWith("/api/")) return serveStatic(res, p);

  // open endpoints (needed for auto-discovery + login)
  if (p === "/api/ping") {
    return json(res, {
      ok: true,
      app: "ghgflix-server",
      version: VERSION,
      name: getSetting("server_name") || "GHGFlix",
      id: SERVER_ID, // ARCH-16 (stable installation ID for cursor keys, S-017)
      accounts: true,
      auth: !!password(),
      time: Date.now(),
    });
  }
  if (p === "/api/login" && req.method === "POST") {
    const ip = req.socket.remoteAddress || "?";
    const rl = loginFails.get(ip);
    if (rl && rl.until > Date.now()) {
      return json(res, { error: "Zu viele Fehlversuche — bitte 5 Minuten warten" }, 429);
    }
    const body = await readBody(req);
    if (!password()) return json(res, { token: null, auth: false });
    if (body.password !== password()) {
      const f = { n: (rl?.n ?? 0) + 1, until: 0 };
      if (f.n >= 8) {
        f.until = Date.now() + 5 * 60_000;
        f.n = 0;
      }
      loginFails.set(ip, f);
      return json(res, { error: "Falsches Passwort" }, 401);
    }
    loginFails.delete(ip);
    const t = randomBytes(24).toString("hex");
    tokens.set(t, Date.now());
    saveTokens();
    return json(res, { token: t });
  }

  if (!authed(req, url)) return json(res, { error: "unauthorized" }, 401);

  res.setHeader('Cache-Control','private, no-store');
  const credential=bearerToken(req,url), session=accounts.sessionFor(credential);
  const ip=req.socket.remoteAddress || '?';
  if (p==='/api/accounts/status') return json(res,{...accounts.accountStatus(),google:googleConfigured()});
  if(p.startsWith('/api/accounts/google/')&&req.method==='POST'){
    const body=await readBody(req),hash=session?.server_token_hash??accounts.digest(credential);
    if(p.endsWith('/start'))return json(res,await accounts.limitedLogin(ip,'google-start',()=>startGoogle(hash)));
    if(p.endsWith('/check'))return json(res,checkGoogle(body,hash));
    if(p.endsWith('/finish'))return json(res,await accounts.limitedLogin(ip,'google:'+body.id,()=>finishGoogle(body,hash)));
  }
  if (['/api/accounts/register','/api/accounts/setup','/api/accounts/login'].includes(p) && req.method==='POST') {
    const body=await readBody(req);
    const serverHash=session?.server_token_hash ?? accounts.digest(credential);
    return json(res,await accounts.limitedLogin(ip,body.email,()=>p.endsWith('/login')
      ? accounts.loginAccount(body,serverHash) : accounts.registerAccount(body,serverHash,p.endsWith('/setup'))));
  }
  if (!session) return json(res,{error:'Bitte mit deinem persönlichen Account anmelden.',code:'account_required'},401);
  accounts.touchSession(session);
  return accountContext.run({accountId:session.account_id},()=>handleAccount(req,res,url,session));
}
async function handleAccount(req,res,url,session) {
  const p=url.pathname;
  const accountOp = async (fn) => {
    const body=await readBody(req);
    return json(res,await accounts.limitedLogin(req.socket.remoteAddress || '?',session.email,()=>fn(body)));
  };
  if(p==='/api/accounts/me') return json(res,accounts.sessionInfo(session));
  if(p==='/api/accounts/logout' && req.method==='POST') {
    const body=await readBody(req);
    if(body.pushEndpoint)unsubscribePush(body.pushEndpoint);
    if(body.nativePushTokens)unsubscribeNativePush(body.nativePushTokens);
    accounts.logoutAccount(session);return json(res,{ok:true});
  }
  if(p==='/api/accounts/password' && req.method==='POST') return accountOp(b=>accounts.changePassword(session,b));
  if(p==='/api/accounts/claim-owner' && req.method==='POST') return accountOp(b=>accounts.claimOwner(session,b));
  if(p==='/api/accounts/select-profile' && req.method==='POST') return accountOp(b=>accounts.selectProfile(session,b));
  if(p==='/api/profiles' && req.method==='GET') return json(res,accounts.accountProfiles(session));
  if(p==='/api/profiles' && req.method==='POST') return accountOp(b=>accounts.saveAccountProfile(session,null,b));
  const profileRoute=p.match(/^\/api\/profiles\/(\d+)$/);
  if(profileRoute && req.method==='PATCH') return accountOp(b=>accounts.saveAccountProfile(session,Number(profileRoute[1]),b));
  if(profileRoute && req.method==='DELETE') return accountOp(b=>accounts.deleteAccountProfile(session,Number(profileRoute[1]),b));
  const profile=accounts.activeProfile(session,url.searchParams.get('profile'));
  const profileId=profile.id;
  authorizeRest(session,profile,p,url,req.method);

  // ── library ──
  if (p === "/api/library") {
    // CASE WHEN e.season > 0: Specials (Staffel 0) sind keine eigene Staffel.
    // Siehe Erklaerung in invoke.js/showOut.
    const shows = db.prepare("SELECT s.*, COUNT(DISTINCT CASE WHEN e.season > 0 THEN e.season END) seasons, COUNT(e.id) episodes FROM shows s LEFT JOIN episodes e ON e.show_id=s.id GROUP BY s.id ORDER BY s.title").all();
    const movies = db.prepare("SELECT * FROM movies ORDER BY title").all();
    return json(res, { shows: filterMedia(profile,'show',shows).map(withArt), movies: filterMedia(profile,'movie',movies).map(withArt) });
  }
  let m;
  if ((m = p.match(/^\/api\/shows\/(\d+)$/))) {
    const show = db.prepare("SELECT * FROM shows WHERE id = ?").get(+m[1]);
    if (!show) return json(res, { error: "not found" }, 404);
    const eps = db.prepare("SELECT * FROM episodes WHERE show_id = ? ORDER BY season, episode, COALESCE(teil,0)").all(show.id);
    const seasons = [];
    for (const e of eps) {
      let s = seasons.find((x) => x.season === e.season);
      if (!s) seasons.push((s = { season: e.season, episodes: [] }));
      s.episodes.push(withArt({ ...e, title: mitTeil(e.title, e.teil) }));
    }
    // Punkt 3: Kinofilme dieser Serie — die Handy-App zeigt sie als eigenen
    // Reiter neben den Staffeln und den Specials.
    const movies = filterMedia(profile,'movie',serienfilme.fuerSerie(show, eps)).map(withArt);
    return json(res, { show: withArt(show), seasons, movies });
  }
  if ((m = p.match(/^\/api\/movies\/(\d+)$/))) {
    const movie = db.prepare("SELECT * FROM movies WHERE id = ?").get(+m[1]);
    return movie ? json(res, withArt(movie)) : json(res, { error: "not found" }, 404);
  }

  // ── progress ──
  if (p === "/api/progress" && req.method === "GET") {
    return json(res, filterRefs(profile,db.prepare("SELECT media_type mediaType, ref_id refId, position, duration, watched, updated_at updatedAt FROM progress WHERE profile_id = ?").all(profileId)));
  }
  if (p === "/api/progress" && req.method === "POST") {
    const b = await readBody(req);
    if (!["movie", "episode"].includes(b.mediaType) || !b.refId) return json(res, { error: "bad payload" }, 400);
    requireMedia(profile,b.mediaType,b.refId);
    db.prepare(
      `INSERT INTO progress (profile_id, media_type, ref_id, position, duration, watched, updated_at) VALUES (?,?,?,?,?,?,?)
       ON CONFLICT(profile_id, media_type, ref_id) DO UPDATE SET position=excluded.position, duration=excluded.duration, watched=excluded.watched, updated_at=excluded.updated_at`,
    ).run(profileId, b.mediaType, b.refId, b.position ?? 0, b.duration ?? 0, b.watched ? 1 : 0, Date.now());
    return json(res, { ok: true });
  }
  if (p === "/api/continue") {
    const rows = db
      .prepare(
        `SELECT pr.media_type mediaType, pr.ref_id refId, pr.position, pr.duration, pr.updated_at updatedAt,
                COALESCE(mv.title, sh.title) title, e.season, e.episode, e.title epTitle,
                COALESCE(mv.poster, sh.poster) poster, e.show_id showId, mv.backdrop mBackdrop, sh.backdrop sBackdrop, e.still still,
                COALESCE(mv.local_poster, sh.local_poster) local_poster,
                COALESCE(mv.local_backdrop, sh.local_backdrop) local_backdrop, e.local_still local_still
         FROM progress pr
         LEFT JOIN movies mv ON pr.media_type='movie' AND mv.id=pr.ref_id
         LEFT JOIN episodes e ON pr.media_type='episode' AND e.id=pr.ref_id
         LEFT JOIN shows sh ON sh.id=e.show_id
         WHERE pr.profile_id=? AND pr.watched=0 AND pr.position > 30 AND pr.duration > 0
           AND COALESCE(mv.id, e.id) IS NOT NULL
         ORDER BY pr.updated_at DESC LIMIT 20`,
      )
      .all(profileId);
    return json(res, filterRefs(profile,rows).map(withArt));
  }
  // "Zuletzt gesehen" — most recent progress rows (watched or in-progress)
  if (p === "/api/history") {
    const rows = db
      .prepare(
        `SELECT pr.media_type mediaType, pr.ref_id refId, pr.updated_at updatedAt,
                COALESCE(mv.title, sh.title) title, e.season, e.episode,
                COALESCE(mv.poster, sh.poster) poster, e.show_id showId, e.still still,
                mv.backdrop mBackdrop, sh.backdrop sBackdrop,
                COALESCE(mv.local_poster, sh.local_poster) local_poster,
                COALESCE(mv.local_backdrop, sh.local_backdrop) local_backdrop, e.local_still local_still
         FROM progress pr
         LEFT JOIN movies mv ON pr.media_type='movie' AND mv.id=pr.ref_id
         LEFT JOIN episodes e ON pr.media_type='episode' AND e.id=pr.ref_id
         LEFT JOIN shows sh ON sh.id=e.show_id
         WHERE pr.profile_id=? AND COALESCE(mv.id, e.id) IS NOT NULL
         ORDER BY pr.updated_at DESC LIMIT 20`,
      )
      .all(profileId);
    return json(res, filterRefs(profile,rows).map(withArt));
  }

  // ── favorites / Meine Liste ──
  if (p === "/api/favorites" && req.method === "GET") {
    return json(res, filterRefs(profile,db.prepare("SELECT media_type mediaType, ref_id refId, added_at addedAt FROM favorites WHERE profile_id = ? ORDER BY added_at DESC").all(profileId)));
  }
  if (p === "/api/favorites" && req.method === "POST") {
    const b = await readBody(req);
    if (!["movie", "show"].includes(b.mediaType) || !b.refId) return json(res, { error: "bad payload" }, 400);
    requireMedia(profile,b.mediaType,b.refId);
    const existing = db.prepare("SELECT 1 FROM favorites WHERE profile_id=? AND media_type=? AND ref_id=?").get(profileId, b.mediaType, b.refId);
    if (existing) {
      recordFavorite(db,profileId,b.mediaType,b.refId,true);
      db.prepare("DELETE FROM favorites WHERE profile_id=? AND media_type=? AND ref_id=?").run(profileId, b.mediaType, b.refId);
      return json(res, { favorite: false });
    }
    recordFavorite(db,profileId,b.mediaType,b.refId,false);
    db.prepare("INSERT INTO favorites (profile_id, media_type, ref_id, added_at) VALUES (?,?,?,?)").run(profileId, b.mediaType, b.refId, Date.now());
    return json(res, { favorite: true });
  }
  // mark a whole movie/show (or single episode) watched / unwatched
  if (p === "/api/watched" && req.method === "POST") {
    const b = await readBody(req);
    requireMedia(profile,b.mediaType==='season'?'show':b.mediaType,b.refId);
    const now = Date.now();
    const setOne = (mediaType, refId, dur) =>
      db.prepare(
        `INSERT INTO progress (profile_id, media_type, ref_id, position, duration, watched, updated_at) VALUES (?,?,?,0,?,?,?)
         ON CONFLICT(profile_id, media_type, ref_id) DO UPDATE SET watched=excluded.watched, position=0, updated_at=excluded.updated_at`,
      ).run(profileId, mediaType, refId, dur ?? 0, b.watched ? 1 : 0, now);
    if (b.mediaType === "movie") setOne("movie", b.refId, 0);
    else if (b.mediaType === "episode") setOne("episode", b.refId, 0);
    else if (b.mediaType === "show") {
      for (const e of db.prepare("SELECT id, duration FROM episodes WHERE show_id = ?").all(b.refId)) setOne("episode", e.id, e.duration);
    } else if (b.mediaType === "season") {
      for (const e of db.prepare("SELECT id, duration FROM episodes WHERE show_id = ? AND season = ?").all(b.refId, b.season)) setOne("episode", e.id, e.duration);
    } else return json(res, { error: "bad payload" }, 400);
    return json(res, { ok: true });
  }

  // ── sync (desktop app + phone, TMDb-keyed) ──
  if (p === "/api/sync/progress" && req.method === "GET") {
    const since = parseInt(url.searchParams.get("since") || "0", 10);
    const rows=new Map();
    for(const r of [...db.prepare('SELECT * FROM pending_progress WHERE profile_id=? AND updated_at>?').all(profileId,since),...progressAsTmdb(profileId,since)]){
      const k=[r.media_type,r.tmdb_id,r.season??-1,r.episode??-1].join(':');
      if(!rows.has(k)||rows.get(k).updated_at<r.updated_at)rows.set(k,r);
    }
    return json(res, { now: Date.now(), rows: [...rows.values()] });
  }
  if (p === "/api/sync/progress" && req.method === "POST") {
    const b = await readBody(req);
    const applied = await upsertTmdbProgress(profileId, Array.isArray(b.rows) ? b.rows : []);
    return json(res, { ok: true, applied });
  }
  if(p==='/api/sync/favorites'){
    if(req.method==='POST'){
      const b=await readBody(req);applyFavoriteStates(profileId,Array.isArray(b.rows)?b.rows:[]);
    }
    return json(res,{rows:favoriteStates(profileId)});
  }

  // ── playback ──
  /* Geschwindigkeitsmessung für "Qualität: Automatisch". Geht bewusst durch die
     Anmeldung — sonst könnte jeder Fremde die Leitung des Servers belegen. */
  if (p === "/api/messung") {
    const kb = Math.min(4096, Math.max(16, parseInt(url.searchParams.get("kb") || "256", 10) || 256));
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": kb * 1024, "Cache-Control": "no-store, no-transform" });
    for (let rest = kb * 1024; rest > 0; rest -= MESSDATEN.length) res.write(rest >= MESSDATEN.length ? MESSDATEN : MESSDATEN.subarray(0, rest));
    return res.end();
  }
  if ((m = p.match(/^\/api\/play\/(movie|episode|extra)\/(\d+)$/))) {
    const row = await medium(m[1], +m[2], variante(url));
    if (!row) return json(res, { error: "not found" }, 404);
    if (row.size == null) {
      return json(res, { error: "Die Videodatei ist gerade nicht erreichbar. Ist die Festplatte oder das Netzlaufwerk am Server verbunden?", code: "file_missing" }, 404);
    }
    const token = url.searchParams.get("token");
    const tq = (row.datei ? `&f=${row.datei}` : "") + (token ? `&token=${token}` : "");
    const direct = canDirectPlay(row);
    // Sprite-Blatt für die Vorschau schon mal im Hintergrund bauen lassen
    if (row.duration) ensureTrickplay(row.path, row.duration);

    /* Ton- und Untertitelspuren. Beim ersten Mal werden sie ermittelt und
       gespeichert; danach kommen sie ohne ffprobe aus der Datenbank. Findet
       sich nichts (Datei geloescht, ffprobe fehlt), bleiben die Listen leer
       und die Apps zeigen die Auswahl schlicht nicht an. */
    const spuren = await spurenHolen(db, row.tabelle, row);
    const kapitel = spuren.kapitel ?? [];
    return json(res, {
      duration: row.duration,
      // Datenrate + sinnvolle Stufen: Grundlage der Qualitätsauswahl und der
      // automatischen Anpassung an die Verbindung (siehe src/qualitaet.js).
      kbps: row.kbps,
      stufen: stufenFuer(row),
      messUrl: `/api/messung?x=1${token ? `&token=${token}` : ""}`,
      kapitel,
      intro: m[1] === "episode" ? introFenster(db, row, kapitel) : null,
      direct,
      vcodec: row.vcodec,
      acodec: row.acodec,
      width: row.width,
      height: row.height,
      aspect: row.aspect ?? (row.width && row.height ? row.width / row.height : null),
      directUrl: `/api/stream/${m[1]}/${row.id}?x=1${tq}`,
      transcodeUrl: `/api/transcode/${m[1]}/${row.id}?x=1${tq}`,
      /* Punkt 2: Apple-Geräte können das fragmentierte MP4 von
         /api/transcode nicht abspielen (schwarzes Bild). Für sie gibt es
         denselben Inhalt als HLS. `hlsPflicht` sagt dem Client, dass er
         diesen Weg nehmen MUSS — der Server erkennt das Gerät am User-Agent,
         der Client kann es aber auch selbst entscheiden. */
      hlsUrl: `/api/hls/${m[1]}/${row.id}/master.m3u8?x=1${tq}`,
      hlsPflicht: istAppleClient(req.headers["user-agent"]),
      trickplayUrl: trickplayInfo(row.path) ? `/api/trickplay?path=${encodeURIComponent(row.path)}${tq}` : null,
      trickplay: trickplayInfo(row.path),
      audioStreams: row.audioStreams ?? [],
      // Ton- und Untertitelspuren, aufbereitet fuer die Apps. Beim ersten
      // Abspielen einer Datei kostet das einen ffprobe-Aufruf, danach kommt
      // es aus der Datenbank.
      spuren,
      untertitelUrl: `/api/untertitel/${m[1]}/${row.id}?x=1${tq}`,
    });
  }
  /* ── Untertitel als WebVTT ───────────────────────────────────────────
     Die Apps zeichnen Untertitel selbst, statt sie ins Bild einbrennen zu
     lassen. Das hat drei Vorteile: kein erneutes Kodieren des Videos (Last
     auf dem NAS), sofortiges Umschalten, und Groesse sowie Farbe bleiben
     einstellbar. Geliefert wird deshalb reiner Text im WebVTT-Format.

     ?track=s0  eingebettete Spur Nummer 0
     ?track=d1  Untertiteldatei Nummer 1 neben dem Video            */
  if ((m = p.match(/^\/api\/untertitel\/(movie|episode|extra)\/(\d+)$/))) {
    const row = await medium(m[1], +m[2], variante(url));
    if (!row) return json(res, { error: "not found" }, 404);
    const kennung = String(url.searchParams.get("track") || "");

    const spuren = await spurenHolen(db, row.tabelle, row);
    const spur = (spuren.sub || []).find((x) => x.id === kennung);
    if (!spur) return json(res, { error: "Diese Untertitelspur gibt es nicht" }, 404);
    if (spur.bild) {
      return json(res, { error: "Bild-Untertitel (PGS/VOBSUB) enthalten keinen Text" }, 415);
    }

    const textspuren = spuren.sub.filter((x) => x.text && x.quelle !== "datei").map((x) => x.nr);
    const arbeit = spur.quelle === "datei" ? dateiAlsVtt(spur.datei) : eingebettetAlsVtt(row.path, spur.nr, textspuren);
    /* Bei sehr großen Dateien dauert das Herausholen Minuten. Apps ab 3.8.0 (warten=1)
       bekommen nach 15 Sekunden Bescheid und fragen wieder nach; die Arbeit läuft
       weiter. Ältere warten wie bisher auf die Antwort. */
    if (url.searchParams.get("warten") === "1") {
      const NOCH_NICHT = Symbol();
      let uhr;
      const zuerst = await Promise.race([arbeit, new Promise((r) => { uhr = setTimeout(() => r(NOCH_NICHT), 15_000); })]);
      clearTimeout(uhr);
      if (zuerst === NOCH_NICHT) {
        arbeit.catch(() => {});
        res.setHeader("Retry-After", "4");
        return json(res, { status: "wird vorbereitet" }, 202);
      }
    }
    const vtt = await arbeit;

    if (!vtt) return json(res, { error: "Untertitel konnten nicht gelesen werden" }, 500);
    res.writeHead(200, {
      "Content-Type": "text/vtt; charset=utf-8",
      // Eine Datei neben dem Film kann jemand nachbessern — deshalb nur eine Stunde.
      "Cache-Control": "private, max-age=3600",
    });
    return res.end(vtt);
  }

  if ((m = p.match(/^\/api\/stream\/(movie|episode|extra)\/(\d+)$/))) {
    const row = await medium(m[1], +m[2], variante(url));
    if (!row) return res.writeHead(404).end();
    return serveFile(req, res, row.path);
  }
  if ((m = p.match(/^\/api\/transcode\/(movie|episode|extra)\/(\d+)$/))) {
    const row = await medium(m[1], +m[2], variante(url));
    if (!row) return res.writeHead(404).end();
    /* Reißt die Verbindung ab, fragt Chrome mit „ab Byte N" nach. Einen laufend erzeugten
       Strom gibt es aber kein zweites Mal: Statt der Fortsetzung begann die Umwandlung von
       vorn, und ein Bild kam nie. So merkt der Player den Abriss und setzt selbst neu an. */
    if (/^bytes=[1-9]/.test(req.headers.range || "")) return res.writeHead(416, { "Content-Range": "bytes */*" }).end();
    return serveTranscode(req, res, row, {
      start: parseFloat(url.searchParams.get("t") || "0") || 0,
      quality: url.searchParams.get("q") || "original",
      audioIndex: parseInt(url.searchParams.get("a") || "0", 10) || 0,
    });
  }
  /* ── HLS für Apple-Geräte (Punkt 2) ──────────────────────────────────
     Warum überhaupt: siehe Kopf von src/hls.js. Kurz — iOS spielt das
     fragmentierte MP4 von /api/transcode nicht ab, das Bild bleibt schwarz. */
  const geraet = session.token_hash; // je Anmeldung eine, steht also für dieses eine Gerät
  if (p === "/api/hls/stop" && req.method === "POST") {
    await hlsVerlassen(geraet, url.searchParams.get("titel"));
    return json(res, { ok: true });
  }
  if ((m = p.match(/^\/api\/hls\/(movie|episode|extra)\/(\d+)\/master\.m3u8$/))) {
    const row = await medium(m[1], +m[2], variante(url));
    if (!row) return res.writeHead(404).end();
    const token = url.searchParams.get("token");
    const tq = token ? `?token=${encodeURIComponent(token)}` : "";
    let s;
    try {
      s = await sitzungStarten(row, {
        start: parseFloat(url.searchParams.get("t") || "0") || 0,
        quality: url.searchParams.get("q") || "original",
        audioIndex: parseInt(url.searchParams.get("a") || "0", 10) || 0,
        besitzer: geraet, titel: `${m[1]}:${m[2]}`,
      });
    } catch (e) {
      res.writeHead(e.code === 503 ? 503 : 500, {
        "Content-Type": "application/json; charset=utf-8",
        ...(e.code === 503 ? { "Retry-After": "10" } : {}),
      });
      return res.end(JSON.stringify({ error: String(e.message || e) }));
    }
    res.writeHead(200, {
      "Content-Type": "application/vnd.apple.mpegurl",
      "Cache-Control": "no-store",
      // wie beim MP4-Weg: der Client kennt damit den Versatz des Datenstroms
      "X-GHG-Stream-Start": String(s.start),
    });
    return res.end(masterPlaylist(s, tq));
  }
  if ((m = p.match(/^\/api\/hls\/s\/([a-f0-9]+)\/index\.m3u8$/))) {
    const s = sitzung(m[1]);
    if (!s) return res.writeHead(404).end("Sitzung abgelaufen");
    requirePath(profile,s.pfad);
    const token = url.searchParams.get("token");
    const tq = token ? `?token=${encodeURIComponent(token)}` : "";
    try {
      const liste = await haeppchenListe(s, tq);
      res.writeHead(200, { "Content-Type": "application/vnd.apple.mpegurl", "Cache-Control": "no-store" });
      return res.end(liste);
    } catch (e) {
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      return res.end(JSON.stringify({ error: String(e.message || e) }));
    }
  }
  if ((m = p.match(/^\/api\/hls\/s\/([a-f0-9]+)\/([^/]+)$/))) {
    const s = sitzung(m[1]);
    if (!s) return res.writeHead(404).end("Sitzung abgelaufen");
    requirePath(profile,s.pfad);
    return haeppchenSenden(res, s, m[2]);
  }

  if ((m = p.match(/^\/api\/thumb\/(movie|episode|extra)\/(\d+)$/))) {
    const row = mediaRow(m[1], +m[2]);
    if (!row) return res.writeHead(404).end();
    const at = row.duration ? Math.min(row.duration * 0.25, 420) : 300;
    // über den Plattencache statt bei jedem Aufruf erneut ffmpeg zu starten
    const file = await makeThumb(row.path, Math.round(at), 480);
    if (!file) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" });
    return senden(createReadStream(file), res);
  }

  // ── desktop-app command surface (the web UI runs the SAME React app as the
  //    Windows app; src/lib/backend.ts routes every Tauri invoke() here) ──
  if ((m = p.match(/^\/api\/invoke\/([a-z0-9_]+)$/)) && req.method === "POST") {
    const args = await readBody(req);
    try {
      // Token durchreichen, damit Kommandos Bild-URLs bauen können, die ein
      // <img>-Tag auch bei gesetztem Passwort laden darf (kann keine Header).
      const selected=authorizeInvoke(session,m[1],args);
      args.__token = bearerToken(req, url);
      if(args.__privateSetting)return json(res,{result:null});
      if((!session.is_admin||profile.is_child)&&m[1]==='scan_status')return json(res,{result:{running:false}});
      if((!session.is_admin||profile.is_child)&&m[1]==='is_scanning')return json(res,{result:false});
      const result = filterInvoke(selected,m[1],await handleInvoke(m[1], args));
      return json(res, { result: result === undefined ? null : result });
    } catch (e) {
      return json(res, { error: String(e?.message || e), code:e.code }, e.status || 400);
    }
  }
  // Einzelbild für die Zeitleisten-Vorschau (erzeugt + gecacht)
  if (p === "/api/thumbfile") {
    const path = url.searchParams.get("path") || "";
    if (!isLibraryFile(path)) return json(res, { error: "unbekannte Datei" }, 403);
    const t = parseInt(url.searchParams.get("t") || "0", 10) || 0;
    const w = Math.min(960, Math.max(80, parseInt(url.searchParams.get("w") || "320", 10) || 320));
    const file = await makeThumb(path, t, w);
    if (!file) return res.writeHead(404).end();
    res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" });
    return senden(createReadStream(file), res);
  }
  // Sprite-Blatt (Trickplay): EIN Bild mit allen Vorschaupositionen
  if (p === "/api/trickplay") {
    const path = url.searchParams.get("path") || "";
    if (!isLibraryFile(path)) return json(res, { error: "unbekannte Datei" }, 403);
    const info = trickplayInfo(path);
    if (!info) return res.writeHead(404).end();
    const file = join(TRICK_DIR, info.file);
    res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, no-store" });
    return senden(createReadStream(file), res);
  }
  // embedded text subtitles → WebVTT (browsers can only render VTT)
  if ((m = p.match(/^\/api\/subs\/(movie|episode|extra)\/(\d+)\/(\d+)\.vtt$/))) {
    const row = await medium(m[1], +m[2], variante(url));
    if (!row) return res.writeHead(404).end();
    const vtt = await eingebettetAlsVtt(row.path, +m[3]);
    if (!vtt) return json(res, { error: "Untertitel konnten nicht gelesen werden" }, 500);
    res.writeHead(200, { "Content-Type": "text/vtt; charset=utf-8", "Cache-Control": "private, max-age=3600" });
    return res.end(vtt);
  }

  // ── Bilder (TMDb-Proxy mit Cache + lokale Dateien wie bei Plex/Jellyfin) ──
  if (p === "/api/img") {
    const raw = url.searchParams.get("path") || "";
    // "local:<Pfad>" = Bilddatei, die neben dem Film/der Serie auf der Platte
    // liegt (poster.jpg, fanart.jpg, aus dem Video geschnittenes Standbild …)
    if (isLocalRef(raw)) {
      const file = localRefPath(raw);
      if (!file || !isAllowedImage(file)) return res.writeHead(404).end();
      res.writeHead(200, { "Content-Type": imageMime(file), "Cache-Control": "private, max-age=3600" });
      return senden(createReadStream(file), res);
    }
    const stream = await cachedImage(raw, url.searchParams.get("size") || "w342");
    if (!stream) return res.writeHead(404).end();
    /* Der Browser darf Poster behalten. Mit "no-store" lud jeder Seitenwechsel alle
       Bilder neu — bei langsamem Internet blieb die Mediathek minutenlang grau. "private":
       nur in diesem Browser, nie in einem Zwischenspeicher unterwegs. */
    res.writeHead(200, { "Content-Type": /\.png$/i.test(raw) ? "image/png" : "image/jpeg", "Cache-Control": "private, max-age=604800" });
    return senden(stream, res);
  }

  // ── libraries (Einstellungen → Bibliotheken: beliebig viele Ordner/Platten) ──
  if (p === "/api/libraries" && req.method === "GET") {
    return json(res, listLibraries());
  }
  if (p === "/api/libraries" && req.method === "POST") {
    const b = await readBody(req);
    const path = String(b.path || "").trim();
    const kind = b.kind === "movie" || b.kind === "mixed" ? b.kind : "show";
    if (!path) return json(res, { error: "Pfad fehlt" }, 400);
    if (!existsSync(path) || !statSync(path).isDirectory()) {
      return json(res, { error: "Dieser Ordner ist im Server-Container nicht sichtbar. Ist die Festplatte im docker-compose gemountet?" }, 400);
    }
    const lib = addLibrary(path, kind, b.name || null);
    void scanLibrary();
    return json(res, lib);
  }
  if ((m = p.match(/^\/api\/libraries\/(\d+)$/)) && req.method === "DELETE") {
    const lib = removeLibrary(+m[1]);
    if (lib) removeLibraryContent(lib.path, lib.kind);
    return json(res, { ok: true });
  }
  // Browse the container-visible filesystem so folders can be picked by
  // clicking instead of typing paths blind — mirrors the desktop app's
  // folder picker. With the whole host mounted at /host, this lets the user
  // navigate their ENTIRE ZimaOS and find media wherever it really lives.
  // System folders (proc, sys, AppData, …) are hidden.
  if (p === "/api/browse") {
    const root = primaryRoot();
    let target = url.searchParams.get("path");
    if (!target || target === "roots") target = root; // start at the real root
    // SICHERHEIT: nur innerhalb der erlaubten Wurzeln stöbern. Vorher wurde
    // JEDER absolute Pfad ausgeliefert (z. B. ?path=/etc).
    if (!withinBrowseRoots(target)) return json(res, { error: "Pfad außerhalb der erlaubten Ordner" }, 403);
    let entries;
    try {
      entries = readdirSync(target, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !isSystemDir(e.name))
        .map((e) => ({ name: e.name, path: join(target, e.name) }))
        .sort((a, b) => a.name.localeCompare(b.name, "de"));
    } catch (e) {
      return json(res, { error: "Ordner nicht lesbar: " + String(e.message || e) }, 400);
    }
    // never navigate above the browse root
    const atRoot = normalize(target) === normalize(root);
    const parent = atRoot ? null : normalize(join(target, ".."));
    return json(res, { path: target, root, parent, entries });
  }
  // Auto-detect media library folders across all mounted drives.
  if (p === "/api/detect") {
    return json(res, { found: detectLibraries() });
  }

  // ── scan ──
  if (p === "/api/scan" && req.method === "POST") {
    void scanLibrary();
    return json(res, { started: true });
  }
  if (p === "/api/scan/status") return json(res, { ...scanState, tmdb: tmdbEnabled() });

  // ── settings (server-side) ──
  // SEC-002: the service-role key is NEVER echoed back — only `supabase_key_set`,
  // mirroring the existing tmdb_key_set pattern.
  if (p === "/api/settings" && req.method === "GET") {
    return json(res, {
      server_name: getSetting("server_name") || "GHGFlix",
      tmdb_key_set: tmdbEnabled(),
      password_set: !!password(),
      supabase_configured: supabase.supabaseConfigured(),
      supabase_url: settingOr("supabase_url", "SUPABASE_URL", ""),
      supabase_key_set: !!settingOr("supabase_key", "SUPABASE_SERVICE_KEY", ""),
      supabase_user_id: settingOr("supabase_user_id", "SUPABASE_USER_ID", ""),
      supabase_push: getSetting("supabase_push") !== "off",
      supabase_pull: getSetting("supabase_pull") !== "off",
      supabase_status: supabase.supabaseStatus(),
    });
  }
  if (p === "/api/settings" && req.method === "POST") {
    const b = await readBody(req);
    const allowed = ["server_name", "tmdb_key", "tmdb_lang", "password", "supabase_url", "supabase_key", "supabase_user_id", "supabase_push", "supabase_pull"];
    for (const k of allowed) {
      if (!(k in b)) continue;
      // S-021: an empty value DELETES the row so a docker-compose env var
      // (SUPABASE_SERVICE_KEY, …) becomes visible again instead of being
      // masked by an empty-string setting.
      if (String(b[k]) === "") db.prepare("DELETE FROM settings WHERE key = ?").run(k);
      else setSetting(k, String(b[k]));
    }
    return json(res, { ok: true });
  }
  // SEC-004: "Alle Geräte abmelden" — invalidiert JEDES gespeicherte Token
  // (verlorenes Handy / verkaufter TV-Stick), ohne das Passwort zu ändern.
  if (p === "/api/logout_all" && req.method === "POST") {
    db.prepare('DELETE FROM account_sessions').run();
    tokens.clear();
    saveTokens();
    return json(res, { ok: true });
  }
  if (p === "/api/supabase/import" && req.method === "POST") {
    try {
      const r = await supabase.importFromSupabase();
      return json(res, { ok: true, ...r });
    } catch (e) {
      return json(res, { error: String(e.message || e) }, 400);
    }
  }

  return json(res, { error: "not found" }, 404);
}

const server = createServer((req, res) => {
  handle(req, res).catch((e) => {
    // Ohne Abfrageteil: Dort steht der Zugangsschlüssel.
    if (!e.status) console.error("[http]", String(req.url).split("?")[0], e.message);
    if (e.status === 413) { if (!res.headersSent) res.setHeader("Connection", "close"); res.once("finish", () => req.destroy()); }
    if (!res.headersSent) json(res, { error: e.status?e.message:"server error",code:e.code }, e.status||500);
    else res.end();
  });
});
server.listen(PORT, process.env.HOST || "0.0.0.0", () => {
  console.log(`GHGFlix Server v${VERSION} → http://${process.env.HOST || "0.0.0.0"}:${PORT}`);
});

// SRV-005: graceful shutdown — laufende ffmpeg-Prozesse sauber beenden, bevor
// Docker den Container stoppt (Update mitten in einer Wiedergabe).
const shutdown = async (sig) => {
  console.log(`[server] ${sig} — fahre herunter`);
  try {
    server.close();
  } catch {}
  await alleHlsBeenden(); // beendet die HLS-ffmpegs und räumt deren Temp-Ordner weg
  try { await killAllTranscodes(); } catch (e) { console.warn("[shutdown]", e.message); }
  setTimeout(() => process.exit(0), 400).unref();
};
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// initial scan + periodic rescan (default: every 30 min) + Supabase loop
if (process.env.AUTO_SCAN !== "off") void scanLibrary();
const every = Math.max(300, parseInt(process.env.SCAN_INTERVAL_SEC || "1800", 10)) * 1000;
if (process.env.AUTO_SCAN !== "off") setInterval(() => void scanLibrary(), every).unref();
supabase.startSupabaseLoop();

/* ── Kanäle & Feeds (Punkt 5) ──────────────────────────────────────────────
   Abonnierte YouTube-Kanäle und Blogs regelmäßig abholen. Der Server macht
   das, damit die Benachrichtigung auch dann ankommt, wenn gerade niemand die
   Oberfläche offen hat — beim nächsten Öffnen steht die Zahl da.
   Standard 30 Minuten; YouTubes Atom-Feed hat kein Kontingent, öfter wäre
   trotzdem nur unnötiger Verkehr. */
const feedTakt = Math.max(300, parseInt(process.env.FEED_INTERVAL_SEC || "1800", 10)) * 1000;
const feedsAbholen = async () => {
  const owners=db.prepare('SELECT id FROM accounts').all();
  for (const {id} of owners) await accountContext.run({accountId:id},async()=>{
    try { const posts=await kanaele.abholen(); await sendNewPosts(posts,kanaele.feedsLaden()); }
    catch(e) { console.warn('[feeds] Abruf fehlgeschlagen',e.message); }
  });
};
// Erster Abruf 20 s nach dem Start — nicht sofort, damit der Boot nicht auf
// externe Server wartet.
setTimeout(feedsAbholen, 20_000).unref();
setInterval(feedsAbholen, feedTakt).unref();
setInterval(() => void checkNativeReceipts().catch(() => console.warn("[native-push] Zustellstatus nicht erreichbar")), 5*60_000).unref();

// S-030: pending_progress nicht unbegrenzt wachsen lassen — Einträge, die nach
// 180 Tagen immer noch keinem Medium zugeordnet werden konnten (Medien, die es
// auf diesem Server schlicht nicht gibt), täglich aufräumen.
setInterval(() => {
  try {
    const r = db.prepare("DELETE FROM pending_progress WHERE updated_at < ?").run(Date.now() - 180 * 24 * 3600 * 1000);
    if (r.changes > 0) console.log(`[cleanup] ${r.changes} alte pending_progress-Einträge entfernt`);
  } catch {}
}, 24 * 3600 * 1000).unref();

// Vorschaubild-Cache begrenzen (Standard 512 MB, THUMB_CACHE_MB). Ohne das
// wuchs thumb-cache/ unbegrenzt — auf einem NAS mit kleiner Systemplatte ein
// echtes Problem. Einmal kurz nach dem Start, danach stündlich.
setTimeout(() => pruneThumbCache(), 60_000).unref();
setInterval(() => pruneThumbCache(), 3600_000).unref();
