/** Die gemeldeten Probleme und Wünsche, einmal wirklich bedient (Version 3.8.0). */
import { test, expect } from "@playwright/test";

const HANDY = { width: 390, height: 844 };
const quelle = (page) => page.locator("video").evaluate((v) => v.src);
const zeit = (page) => page.locator("video").evaluate((v) => v.currentTime);
/** Stelle im FILM laut Zeitleiste — gilt auch, wenn gerade eine kleinere Stufe läuft (deren Strom beginnt bei null). */
const stelle = async (page) => { const [min, sek] = (await page.getByText(/^\d+:\d\d$/).first().textContent()).split(":").map(Number); return min * 60 + sek; };
const taste = async (page, k, n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press(k); await page.waitForTimeout(130); } };

async function start(page, zusatz = "", groesse = HANDY, device = "mobile") {
  await page.setViewportSize(groesse);
  await page.goto(`/app.html?device=${device}${zusatz}`);
  await expect(page.getByText("Weiterschauen", { exact: true })).toBeVisible();
}
async function serie(page) {
  await page.getByText("Serien", { exact: true }).last().click();
  await page.getByRole("button", { name: /Zwischen den Welten/ }).first().click();
  await expect(page.getByText(/^Weiter mit|^Ansehen ab|^Abspielen/).last()).toBeVisible();
}
async function folge(page, zusatz = "") { await start(page, `&staffel3=1${zusatz}`); await serie(page); await page.getByText(/^Weiter mit/).click(); await expect.poll(() => zeit(page)).toBeGreaterThan(.2); }

test("Qualität: von Hand umschalten geht an derselben Stelle weiter und gilt auch für die nächste Folge", async ({ page }) => {
  await folge(page);
  expect(await quelle(page)).not.toContain("umgewandelt");                 // schnelle Leitung: Original
  await page.locator("video").evaluate((v) => { v.currentTime = 40; });
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: /^Qualität/ }).click();
  await expect(page.getByText("ca. 0,5 Mbit/s · 210 MB pro Stunde")).toBeVisible();
  await page.screenshot({ path: "evidence/mobile-quality.png" });
  await page.getByText("480p", { exact: true }).click();
  await expect.poll(() => quelle(page)).toMatch(/umgewandelt=1.*t=4\d&q=low/);
  await expect(page.getByRole("button", { name: "Qualität: 480p" })).toBeVisible();
  await page.getByRole("button", { name: "Nächste Folge", exact: true }).click();
  await expect.poll(() => quelle(page)).toMatch(/episode-305.*q=low/);
});

test("Qualität: „Automatisch“ beginnt bei langsamer Leitung klein, mobile Daten haben eine eigene Einstellung", async ({ page }) => {
  await folge(page, "&leitung=1500&mobil=1");
  expect(await quelle(page)).toContain("q=mini");
  await page.getByRole("button", { name: /^Qualität/ }).click();
  await expect(page.getByText(/jetzt 360p/)).toBeVisible();
  await expect(page.getByText(/Gilt für mobile Daten/)).toBeVisible();
  await page.getByText("240p", { exact: true }).click();
  await expect.poll(() => quelle(page)).toContain("q=minimal");
  const gespeichert = await page.evaluate(() => JSON.parse(localStorage.getItem("ghgflix-preview:mobile:ghgflix.einstellungen")));
  expect([gespeichert.qualitaet, gespeichert.qualitaetMobil]).toEqual(["auto", "minimal"]);
});

test("Halten für 2×: Die Tonhöhe bleibt, und der Schalter dafür wirkt sofort", async ({ page }) => {
  await folge(page);
  const v = page.locator("video"), flaeche = await page.getByTestId("player-wecken").boundingBox();
  const werte = () => v.evaluate((e) => [e.playbackRate, e.preservesPitch]);
  expect(await werte()).toEqual([1, true]);
  await page.mouse.move(flaeche.x + 195, flaeche.y + 250); await page.mouse.down();
  await expect.poll(werte).toEqual([2, true]);
  await page.mouse.up();
  await expect.poll(werte).toEqual([1, true]);
  if (!await page.getByRole("button", { name: "Optionen", exact: true }).isVisible()) await page.getByTestId("player-wecken").click({ position: { x: 195, y: 250 } });
  await page.getByRole("button", { name: "Optionen", exact: true }).click();
  await page.getByText(/^Geschwindigkeit ·/).click();
  await page.getByRole("button", { name: "Tonhöhe beibehalten" }).click();
  expect(await werte()).toEqual([1, false]);
});

test("Nichts wird abgeschnitten: Die Folge läuft ganz zu Ende, die Karte kündigt die nächste an", async ({ page }) => {
  await folge(page);
  await page.locator("video").evaluate((v) => { v.currentTime = 86.5; });     // 96 %: Früher sprang die App hier schon weiter
  await expect(page.getByText(/^Nächste Folge in \d Sek$/)).toBeVisible();
  await expect(page.getByText("S03E06 · Auf der Suche").last()).toBeVisible();
  await page.screenshot({ path: "evidence/mobile-next-card.png" });
  expect(await quelle(page)).toContain("episode-304");
  await expect.poll(() => zeit(page)).toBeGreaterThan(88.5);
  expect(await quelle(page)).toContain("episode-304");
  await expect.poll(() => quelle(page), { timeout: 8000 }).toContain("episode-305");
  await page.locator("video").evaluate((v) => { v.currentTime = 88; });
  await page.getByText("Abbrechen", { exact: true }).click();
  await expect.poll(() => page.locator("video").evaluate((v) => v.ended || v.paused), { timeout: 8000 }).toBe(true);
  expect(await quelle(page)).toContain("episode-305");
});

test("Intro überspringen nur bei bekanntem Intro, und dann genau bis zu dessen Ende", async ({ page }) => {
  await folge(page);
  await page.getByRole("button", { name: "Intro überspringen", exact: true }).click();
  await expect.poll(() => zeit(page)).toBeGreaterThanOrEqual(20);
  expect(await zeit(page)).toBeLessThan(23);
  await expect(page.getByRole("button", { name: "Intro überspringen", exact: true })).toHaveCount(0);
});

test("Serie merkt sich die Staffel: zuletzt geschaut oder zuletzt selbst gewählt", async ({ page }) => {
  await start(page, "&staffel3=1"); await serie(page);
  await expect(page.getByText("Weiter mit S03E05")).toBeVisible();
  await expect(page.getByText("Staffel 3 · 8 Folgen")).toBeVisible();
  await page.getByRole("button", { name: "Staffel 3", exact: true }).click();
  await page.getByText("Staffel 2 · 8 Folgen", { exact: true }).click();
  await expect(page.getByText("Staffel wählen")).toHaveCount(0);
  await expect(page.getByText("Staffel 2 · 8 Folgen")).toBeVisible();
  await page.reload(); await serie(page);
  await expect(page.getByText("Staffel 2 · 8 Folgen")).toBeVisible();
});

test("Startseite: „Ansehen“ bei einer Serie spielt gleich die Folge, die dran ist", async ({ page }) => {
  await start(page, "&staffel3=1&serievorn=1");
  await page.getByRole("button", { name: "Ansehen", exact: true }).click();
  await expect.poll(() => quelle(page)).toContain("episode-304");
  await expect(page.getByText(/S03E05/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Nächste Folge", exact: true })).toBeVisible();
});

test("Fortsetzen: Der Player sagt, wo er weitermacht, und kann von vorn beginnen", async ({ page }) => {
  await start(page, "&weiter=1");
  await page.getByRole("button", { name: /^Nachtzug/ }).first().click();
  await expect.poll(() => quelle(page)).toContain("movie-1");
  await expect(page.getByText("Fortgesetzt bei 0:40")).toBeVisible();
  await page.screenshot({ path: "evidence/mobile-resume.png" });
  await page.getByRole("button", { name: "Von vorn beginnen" }).click();
  await expect.poll(() => stelle(page)).toBeLessThan(6);
  await expect(page.getByText(/^Fortgesetzt bei/)).toHaveCount(0);
});

test("Farbwähler: mit dem Finger ziehen färbt die Untertitel, Farbcode geht weiterhin", async ({ page }) => {
  await start(page);
  await page.getByText("Mehr", { exact: true }).click();
  await page.getByRole("button", { name: /^Schriftfarbe: / }).click();
  const streifen = page.getByTestId("farbton:Schriftfarbe"), flaeche = page.getByTestId("farbflaeche:Schriftfarbe");
  await flaeche.scrollIntoViewIfNeeded();
  let b = await streifen.boundingBox();
  await page.mouse.move(b.x + 10, b.y + 15); await page.mouse.down(); await page.mouse.move(b.x + b.width / 3, b.y + 15, { steps: 8 }); await page.mouse.up();
  b = await flaeche.boundingBox();
  await page.mouse.move(b.x + 40, b.y + 40); await page.mouse.down(); await page.mouse.move(b.x + b.width - 1, b.y + 1, { steps: 8 }); await page.mouse.up();
  const vorschau = page.getByText(/So sehen deine Untertitel aus/).first();
  // Ein Drittel des Farbkreises ist Grün, oben rechts ist volle Sättigung.
  await expect.poll(async () => { const [r, g, bl] = (await vorschau.evaluate((e) => getComputedStyle(e).color)).match(/\d+/g).map(Number); return g > 240 && r < 25 && bl < 25; }).toBe(true);
  await page.screenshot({ path: "evidence/mobile-colorpicker.png" });
  const code = page.getByRole("textbox", { name: "Schriftfarbe", exact: true });
  await code.fill("#1e90ff"); await code.press("Tab");
  await expect(vorschau).toHaveCSS("color", "rgb(30, 144, 255)");
});

test("Schriften des Geräts lassen sich für Untertitel wählen und bleiben gewählt", async ({ page }) => {
  await page.addInitScript(() => { globalThis.__GHG_PREVIEW_DEVICE__ = { geladen: [], getFontsAsync: async () => [{ name: "Comic Neue", path: "/system/fonts/ComicNeue.ttf", index: 0 }, { name: "Roboto", path: "/system/fonts/Roboto.ttf", index: 0 }], async loadFontAsync(name) { this.geladen.push(name); } }; });
  await start(page);
  await page.getByText("Mehr", { exact: true }).click();
  await page.getByRole("button", { name: "Schrift von diesem Gerät wählen" }).click();
  await page.getByText("Comic Neue", { exact: true }).last().click();
  const vorschau = page.getByText(/So sehen deine Untertitel aus/).first();
  await expect.poll(() => vorschau.evaluate((e) => getComputedStyle(e).fontFamily)).toContain("Comic Neue");
  await page.reload(); await page.getByText("Mehr", { exact: true }).click();
  await expect.poll(() => vorschau.evaluate((e) => getComputedStyle(e).fontFamily)).toContain("Comic Neue");
});

test("Design: eigene Farbe gilt sofort und nach dem Neustart, das Logo bleibt GHGFlix-Rot", async ({ page }) => {
  await start(page);
  const knopf = page.getByRole("button", { name: "Ansehen", exact: true }), logo = page.getByText("Flix", { exact: true }).first();
  await expect(knopf).toHaveCSS("background-color", "rgb(229, 9, 20)");
  await page.getByText("Mehr", { exact: true }).click();
  await page.getByText("Ocean", { exact: true }).click();
  await page.getByText("Start", { exact: true }).last().click();
  await expect(knopf).not.toHaveCSS("background-color", "rgb(229, 9, 20)");
  const farbe = await knopf.evaluate((e) => getComputedStyle(e).backgroundColor);
  await page.reload();
  await expect(knopf).toHaveCSS("background-color", farbe);
  await expect(logo).toHaveCSS("color", "rgb(229, 9, 20)");
});

test("Zurück behält Suchtext und Scrollposition", async ({ page }) => {
  await start(page);
  await page.getByText("Filme", { exact: true }).last().click();
  await page.mouse.move(195, 500); await page.mouse.wheel(0, 900); await page.waitForTimeout(400);
  const kachel = page.getByRole("button", { name: /Nordlicht 2/ }).first(), vorher = await kachel.boundingBox();
  await kachel.click();
  await expect(page.getByText("Trailer", { exact: true })).toBeVisible();
  await page.getByText("Zurück", { exact: true }).click();
  await expect.poll(async () => Math.round((await kachel.boundingBox())?.y ?? -1)).toBe(Math.round(vorher.y));
  await page.getByRole("button", { name: "Suche", exact: true }).click();
  await page.getByPlaceholder(/Titel|Suche/).first().fill("wildnis");
  await page.getByRole("button", { name: /Wildnis 3/ }).click();
  await page.getByText("Zurück", { exact: true }).last().click();
  await expect(page.getByPlaceholder(/Titel|Suche/).first()).toHaveValue("wildnis");
});

test("Neue App-Fassung: Hinweis auf der Startseite, wegklicken hält", async ({ page }) => {
  await start(page, "&update=1");
  await expect(page.getByText("GHGFlix 99.0.0 ist da")).toBeVisible();
  await page.getByRole("button", { name: /Hinweis|Schließen|Später/ }).last().click();
  await expect(page.getByText("GHGFlix 99.0.0 ist da")).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("Weiterschauen", { exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByText("GHGFlix 99.0.0 ist da")).toHaveCount(0);
});

test("TV: Qualität mit der Fernbedienung, Auswahl beginnt beim aktuellen Eintrag", async ({ page }) => {
  await start(page, "&staffel3=1", { width: 1280, height: 720 }, "tv");
  await page.getByRole("button", { name: "Serien", exact: true }).click();
  await taste(page, "ArrowRight"); await taste(page, "Enter");
  await expect(page.getByText("Weiter mit S03E05")).toBeVisible();
  await taste(page, "Enter");
  await expect.poll(() => zeit(page)).toBeGreaterThan(.2);
  await taste(page, "ArrowDown"); await taste(page, "ArrowRight");
  const auswahl = page.getByTestId("tv-focus");
  await expect(auswahl).toHaveAttribute("aria-label", /^Qualität/);
  await taste(page, "Enter");
  await expect(auswahl).toContainText("Automatisch");
  await taste(page, "ArrowDown", 2); await expect(auswahl).toContainText("720p");
  await page.screenshot({ path: "evidence/tv-quality.png" });
  await taste(page, "Enter");
  await expect.poll(() => quelle(page)).toContain("q=medium");
});

test("TV: Farbe mit den Pfeiltasten einstellen", async ({ page }) => {
  await start(page, "", { width: 1280, height: 720 }, "tv");
  await page.getByRole("button", { name: "Einstellungen", exact: true }).click();
  const auswahl = page.getByTestId("tv-focus"), vorschau = page.getByText(/So sehen deine Untertitel aus/).first();
  await taste(page, "ArrowRight");
  for (let i = 0; i < 45 && !/^Schriftfarbe: /.test(await auswahl.getAttribute("aria-label") ?? ""); i++) await taste(page, "ArrowDown");
  await taste(page, "Enter"); await taste(page, "ArrowDown"); await taste(page, "ArrowRight", 12);
  await expect(auswahl).toHaveAttribute("aria-label", "Farbton: 120°");
  await expect(vorschau).toHaveCSS("color", "rgb(0, 255, 0)");
  await page.screenshot({ path: "evidence/tv-colorpicker.png" });
});

test("TV: „Von vorn“ liegt auf dem Weg nach oben, OK hält trotzdem nur an", async ({ page }) => {
  await start(page, "&weiter=1", { width: 1280, height: 720 }, "tv");
  const auswahl = page.getByTestId("tv-focus");
  await expect(async () => { await taste(page, "ArrowRight"); await expect(auswahl).toContainText("Ansehen", { timeout: 300 }); }).toPass();
  await taste(page, "Enter");
  await expect(page.getByText("Fortgesetzt bei 0:40")).toBeVisible();
  await expect.poll(() => stelle(page)).toBeGreaterThan(39);
  await expect(auswahl).toHaveAttribute("aria-label", /^(Pausieren|Abspielen)$/);
  await taste(page, "Enter");
  await expect.poll(() => page.locator("video").evaluate((v) => v.paused)).toBe(true);
  expect(await stelle(page)).toBeGreaterThan(39);
  await taste(page, "ArrowUp", 2); // erst der Balken, dann der Hinweis darüber
  await expect(auswahl).toHaveAttribute("aria-label", "Von vorn beginnen");
  await page.screenshot({ path: "evidence/tv-resume.png" });
  await taste(page, "Enter");
  await expect.poll(() => stelle(page)).toBeLessThan(6);
});

/* Ein Fernseher hat 960 × 540 Layoutpunkte. Der Code zum Koppeln stand unten heraus und ließ
   sich nicht scannen; andere lagen unter dem letzten Knopf, wohin keine Fernbedienung kommt. */
test("TV: QR-Codes liegen ganz auf dem Schirm, samt dem Knopf daneben", async ({ page }) => {
  const auswahl = page.getByTestId("tv-focus"), code = page.getByTestId("qr-code");
  const bis = async (muster, richtung, mal = 30) => { for (let i = 0; i < mal && !muster.test((await auswahl.getAttribute("aria-label", { timeout: 500 }).catch(() => "")) || await auswahl.innerText({ timeout: 500 }).catch(() => "")); i++) await taste(page, richtung); };
  const ganzZuSehen = async (was) => { await expect(async () => { for (const e of [code, auswahl]) { const b = await e.boundingBox(); expect(b, was).not.toBeNull(); expect(b.y, was).toBeGreaterThanOrEqual(0); expect(b.y + b.height, was).toBeLessThanOrEqual(540); } }).toPass({ timeout: 3000 }); };
  await page.setViewportSize({ width: 960, height: 540 });

  await page.goto("/app.html?device=tv&setup=1&passwort=1"); await expect(page.getByText("Server gefunden")).toBeVisible();
  await bis(/Verbinden/, "ArrowDown", 3); await bis(/Mit Handy verbinden/, "ArrowRight", 3); await taste(page, "Enter");
  await ganzZuSehen("Kopplung"); await expect(page.getByText("K7M4XP")).toBeInViewport({ ratio: 1 }); await page.screenshot({ path: "evidence/tv-kopplung.png" });

  await page.goto("/app.html?device=tv&abgemeldet=1"); await expect(page.getByText("Mit Google anmelden")).toBeAttached();
  await bis(/Mit Google anmelden/, "ArrowDown"); await taste(page, "Enter"); await expect(auswahl).toContainText("Abbrechen");   // ohne weiteren Tastendruck
  await ganzZuSehen("Google-Anmeldung"); await page.screenshot({ path: "evidence/tv-google.png" });

  await start(page, "", { width: 960, height: 540 }, "tv"); await page.getByRole("button", { name: "Account & Profile" }).click();
  await page.getByText("Alex bearbeiten").click(); await taste(page, "ArrowRight"); await bis(/Speichern/, "ArrowDown", 12);
  await ganzZuSehen("Profilbild am Handy"); await page.screenshot({ path: "evidence/tv-profilbild.png" });

  await start(page, "", { width: 960, height: 540 }, "tv"); await page.getByRole("button", { name: "Kanäle", exact: true }).click(); await page.getByText("Alle Beiträge").click(); await page.getByText("Wie weit ist es bis zum Mond?").click();
  await expect(code).toBeAttached(); await taste(page, "ArrowRight"); await bis(/Beitrag öffnen/, "ArrowDown", 12);
  await ganzZuSehen("Beitrag am Handy öffnen"); await page.screenshot({ path: "evidence/tv-beitrag.png" });
});

test("TV: Die Auswahl bleibt auf Formularen im Bild, auch weiter unten", async ({ page }) => {
  const auswahl = page.getByTestId("tv-focus");
  await page.setViewportSize({ width: 960, height: 540 });
  await page.goto("/app.html?device=tv&abgemeldet=1"); await page.getByText("Neuen Account erstellen").click();
  for (let i = 0; i < 9; i++) await taste(page, "ArrowDown");                 // letzte Zeile des Registrierens
  await expect(auswahl).toBeInViewport({ ratio: 1 }); await expect(auswahl).toContainText(/Serverzugang|Google/);
  await page.screenshot({ path: "evidence/tv-registrieren.png" });
  for (let i = 0; i < 12; i++) await taste(page, "ArrowUp");                  // ganz hinauf: Die Überschrift ist wieder zu sehen
  await expect(page.getByText(/Mindestens 10 Zeichen/)).toBeInViewport(); await expect(page.getByText(/^Nach dem Serverzugang/)).toBeInViewport({ ratio: 1 });
});

test("TV: Untertitel-Darstellung im Player rollt mit der Auswahl mit", async ({ page }) => {
  await start(page, "", { width: 960, height: 540 }, "tv"); const auswahl = page.getByTestId("tv-focus");
  await expect(async () => { await taste(page, "ArrowRight"); await expect(auswahl).toContainText("Ansehen", { timeout: 300 }); }).toPass(); await taste(page, "Enter");
  await expect.poll(() => zeit(page)).toBeGreaterThan(.2); await taste(page, "Enter");
  await page.getByRole("button", { name: "Sprache & Untertitel", exact: true }).click(); await page.getByText("Darstellung", { exact: true }).click();
  await expect(page.getByText("Untertitel-Darstellung")).toBeVisible();
  for (let i = 0; i < 16; i++) { await taste(page, "ArrowDown"); await page.waitForTimeout(250); if (await auswahl.count()) await expect(auswahl, `nach ${i + 1}× ↓`).toBeInViewport({ ratio: 0.99 }); }
  await page.screenshot({ path: "evidence/tv-untertitel-darstellung.png" });
});
