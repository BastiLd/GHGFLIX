/**
 * Verteilung der Apps (3.8.0): Handy- und TV-Paket getrennt, Hochladen nur durch den
 * Besitzer (auch ohne gewähltes Profil, so wie das Upload-Skript), sonst die neueste
 * Veröffentlichung von GitHub. GitHub wird hier nachgestellt, der Server ist echt.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DATEN = mkdtempSync(join(tmpdir(), "ghgflix-verteilung-"));
const port = await new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
Object.assign(process.env, { DATA_DIR: DATEN, PORT: String(port), HOST: "127.0.0.1", GHGFLIX_PASSWORD: "server-passwort", GHGFLIX_ACCOUNT_SETUP_KEY: "besitzer", AUTO_SCAN: "off", SUPABASE_URL: "", FEED_INTERVAL_SEC: "99999" });

const echt = globalThis.fetch, LADEN = "https://github.com/BastiLd/GHGFLIX/releases/download/v9.9.9";
let github = { assets: [{ name: "x.apk", browser_download_url: "https://example.test/GHGFlix-TV-9.9.9.apk" }, { browser_download_url: `${LADEN}/GHGFlix-Mobile-9.9.9.apk` }, { browser_download_url: `${LADEN}/GHGFlix-TV-9.9.9.apk` }] }, githubAnfragen = 0;
globalThis.fetch = (url, o) => (String(url).startsWith("https://api.github.com/") ? (githubAnfragen++, Promise.resolve(new Response(JSON.stringify(github)))) : echt(url, o));

await import("../src/index.js");
const base = `http://127.0.0.1:${port}`;
let geprueft = 0;
const ok = (wert, text) => { assert.ok(wert, text); geprueft++; console.log("  ✓ " + text); };
const hole = (pfad, o) => echt(base + pfad, { redirect: "manual", ...o });
const js = async (pfad, body, token) => { const r = await hole(pfad, body && { method: "POST", headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
const laden = (pfad, token, bytes) => hole(`/api/apk?token=${token}${pfad}`, { method: "POST", body: bytes });

try {
  let r = await hole("/apk/tv"), h = await hole("/apk");
  ok(r.status === 302 && r.headers.get("location") === `${LADEN}/GHGFlix-TV-9.9.9.apk` && h.headers.get("location") === `${LADEN}/GHGFlix-Mobile-9.9.9.apk`, "Ohne eigene Datei führen /apk und /apk/tv zum jeweils richtigen Paket auf GitHub");
  ok(githubAnfragen === 1, "GitHub wird dafür nur einmal gefragt");

  const zugang = (await js("/api/login", { password: "server-passwort" })).token;
  await js("/api/accounts/setup", { email: "besitzer@example.test", password: "ein-langes-passwort", setupKey: "besitzer" }, zugang);
  const konto = await js("/api/accounts/login", { email: "besitzer@example.test", password: "ein-langes-passwort" }, zugang);
  ok(konto.account?.isAdmin, "Anmeldung wie im Upload-Skript: Server-Passwort, dann Besitzer-Account");
  // Eine APK ist ein ZIP und beginnt mit „PK".
  const paket = (n, fuellung) => Buffer.concat([Buffer.from("PK"), Buffer.alloc(n, fuellung)]), tv = paket(3000, 7), handy = paket(4000, 9);
  ok((await laden("", zugang, tv)).status === 401, "Das gemeinsame Server-Passwort allein genügt nicht zum Hochladen");
  r = await laden("&version=3.8.0&tv=1", konto.token, tv);
  ok(r.status === 200 && (await r.json()).url === "/apk/tv", "Der Besitzer lädt die TV-App hoch, ohne ein Profil gewählt zu haben");
  ok(existsSync(join(DATEN, "apk", "GHGFlix-TV.apk")) && !existsSync(join(DATEN, "apk", "GHGFlix.apk")), "Sie liegt als eigene Datei auf dem Server");
  const stand = await js("/api/apk/status?tv=1"), standHandy = await js("/api/apk/status");
  ok(stand.available && stand.version === "3.8.0" && stand.geraet === "tv" && standHandy.available === false, "Der Fernseher sieht sie, das Handy nicht");
  h = await hole("/apk");
  ok(h.status === 302 && h.headers.get("location").includes("Mobile"), "/apk bietet weiterhin die Handy-App an, nie die TV-App");
  await laden("&version=3.8.0", konto.token, handy);
  const [a, b] = await Promise.all(["/apk", "/apk/tv"].map(async (p) => Buffer.from(await (await hole(p)).arrayBuffer())));
  ok(a.equals(handy) && b.equals(tv), "Beide Adressen liefern unverändert ihr eigenes Paket");

  // Von Hand ausgetauscht (Dateimanager): Version und Prüfsumme der alten gelten nicht mehr.
  const ziel = join(DATEN, "apk", "GHGFlix.apk"), getauscht = paket(6000, 3);
  writeFileSync(ziel, getauscht); utimesSync(ziel, new Date(), new Date(Date.now() + 5000));
  const hand = await js("/api/apk/status");
  ok(hand.version === null && hand.sha256 === createHash("sha256").update(getauscht).digest("hex"), "Von Hand ausgetauschte Datei: keine falsche Version, richtige Prüfsumme");

  const gast = await js("/api/accounts/register", { email: "gast@example.test", password: "noch-ein-passwort", serverPassword: "server-passwort" }, zugang);
  ok((await laden("&tv=1", gast.token, paket(5000, 1))).status === 403 && readFileSync(join(DATEN, "apk", "GHGFlix-TV.apk")).equals(tv), "Andere Accounts können nichts austauschen");
  r = await laden("&tv=1", konto.token, Buffer.alloc(3_000_000, 65));
  ok(r.status === 400 && /keine APK-Datei/.test((await r.json()).error) && readFileSync(join(DATEN, "apk", "GHGFlix-TV.apk")).equals(tv), "Eine falsche Datei wird mit verständlicher Begründung abgelehnt, die alte bleibt");
  console.log(`\n${geprueft} Prüfungen bestanden.`);
  rmSync(DATEN, { recursive: true, force: true });
  process.exit(0);
} catch (e) { console.error(e); process.exit(1); }
