// Bewegung und Farbwahl: reagiert wirklich, bleibt nirgends hängen und schweigt bei „Weniger Bewegung".
import { test, expect, type Page } from "@playwright/test";
import { mockAccount } from "./account-fixture";

const pic = '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="75"><rect width="50" height="75" fill="#354d86"/></svg>';
async function open(page: Page, path: string, settings: Record<string, string> = {}) {
  const favorites: { mediaType: string; refId: number }[] = [];
  await page.addInitScript(() => localStorage.setItem("ghgflix.account.browser-fixture", "fixture-token"));
  await page.route("**/api/**", async (route) => {
    if (await mockAccount(route)) return;
    const url = new URL(route.request().url()), cmd = url.pathname.split("/").pop()!;
    if (cmd === "img") return route.fulfill({ contentType: "image/svg+xml", body: pic });
    let args: Record<string, never> & { key?: string; value?: string; id?: number; mediaType?: string; refId?: number } = {};
    try { args = route.request().postDataJSON() ?? {}; } catch { /* GET */ }
    const movies = ["Nachtzug", "Orbit", "Wildnis", "Echo", "Horizont", "Tiefblau"].map((title, i) => ({ id: i + 1, title, year: 2020 + i, genres: '["Drama"]', posterPath: `/p${i}.jpg`, backdropPath: `/b${i}.jpg`, addedAt: i, path: `${i}.mkv`, width: 1920, height: 1080, tmdbId: i + 1 }));
    const show = { id: 1, title: "Testserie", year: 2025, genres: "[]", seasonCount: 2, episodeCount: 2, addedAt: 1, tmdbId: 9 };
    const seasons = [1, 2].map((season) => ({ season, episodes: [{ id: season, showId: 1, season, episode: 1, title: `Folge ${season}`, path: "a.mkv" }] }));
    if (cmd === "set_setting") settings[args.key!] = args.value!;
    if (cmd === "toggle_favorite") favorites.push({ mediaType: args.mediaType!, refId: args.refId! });
    const answers: Record<string, unknown> = {
      get_setting: settings[args.key!] ?? null, get_libraries: [{ id: 1, path: "/x", kind: "movie" }], list_movies: movies, list_shows: [show], get_movie: movies.find((m) => m.id === args.id),
      get_show_detail: { show, seasons, movies: [] }, list_show_episodes: seasons.flatMap((s) => s.episodes), list_favorites: favorites, toggle_favorite: true, scan_status: { running: false }, feed_unread: 0,
    };
    for (const list of ["list_progress", "continue_watching", "recently_watched", "movie_versions", "get_season_art", "show_extras", "list_ignored_files"]) answers[list] = [];
    await route.fulfill({ json: { result: answers[cmd] ?? null } });
  });
  await page.goto(`/#${path}`);
}
/** Laufende Bewegungen an diesem Element. */
const running = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => el.getAnimations().length);
const accent = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--color-ghg-red").trim());

test("Akzentfarbe: Farbwähler passt in die Karte, Farbton-Regler ist bunt und färbt die App", async ({ page }) => {
  await open(page, "/settings");
  await page.getByRole("button", { name: /^Akzentfarbe: / }).click();
  const hue = page.getByRole("slider", { name: "Akzentfarbe: Farbton" }), panel = page.locator(".color-picker-panel");
  await expect(hue).toBeVisible();
  // War nur in den Untertitel-Einstellungen gestaltet; hier stand ein blauer Strich.
  expect(await hue.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("linear-gradient");
  await expect.poll(() => panel.evaluate((el) => {
    const p = el.getBoundingClientRect(), card = el.closest(".fx-light")!.getBoundingClientRect();
    return p.left >= card.left && p.right <= card.right && p.width > 220;
  })).toBe(true);
  await hue.fill("120");
  await expect.poll(async () => { const c = await accent(page); return parseInt(c.slice(3, 5), 16) > 180 && parseInt(c.slice(1, 3), 16) < 40; }).toBe(true);
  const area = page.getByRole("slider", { name: "Akzentfarbe: Sättigung und Helligkeit" });
  await area.scrollIntoViewIfNeeded();
  const b = (await area.boundingBox())!;
  await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 }); await page.mouse.up();
  await expect.poll(async () => { const c = await accent(page); const g = parseInt(c.slice(3, 5), 16); return g > 110 && g < 145; }).toBe(true);
  const chosen = await accent(page);
  await page.reload();
  await expect.poll(() => accent(page)).toBe(chosen);
});

test("Theme wählen löst die eigene Farbe ab, auch nach dem Neustart", async ({ page }) => {
  // So lag die Farbe bis 3.8.0 im Speicher: Nach dem Neustart gewann sie gegen jedes Theme.
  await page.addInitScript(() => { if (!localStorage.getItem("einmal")) { localStorage.setItem("einmal", "1"); localStorage.setItem("ghgflix.customAccent", "#00ff00"); } });
  await open(page, "/settings");
  await expect.poll(() => accent(page)).toBe("#00ff00");
  await page.getByRole("button", { name: "Theme-Store öffnen" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ocean" }).click();
  await expect.poll(() => accent(page)).toBe("#2196f3");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Einstellungen" })).toBeVisible();
  expect(await accent(page)).toBe("#2196f3");
});

test("Knöpfe geben nach, wackeln aus und stehen danach still", async ({ page }) => {
  await open(page, "/movie/2");
  const button = page.getByRole("button", { name: "Abspielen", exact: true }).first();
  await expect(button).toBeVisible();
  await page.waitForTimeout(900);
  const b = (await button.boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.8, b.y + b.height * 0.3); await page.mouse.down();
  await expect.poll(() => button.evaluate((el) => getComputedStyle(el).transform)).toContain("matrix3d");
  // Daneben loslassen: kein Klick, und nichts bleibt schief stehen.
  await page.mouse.move(b.x + b.width / 2, b.y + 160); await page.mouse.up();
  await expect.poll(() => button.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
  await expect(page).toHaveURL(/movie\/2$/);
});

test("Merken sprüht Funken, die Markierung der Staffel gleitet mit", async ({ page }) => {
  await open(page, "/movie/2");
  const fav = page.getByRole("button", { name: "Meine Liste", exact: true });
  await expect(fav).toHaveAttribute("aria-pressed", "false");
  await fav.click();
  await expect(fav).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.locator(".fx-spark").count()).toBeGreaterThan(5);
  await expect(page.locator(".fx-spark")).toHaveCount(0);
  await page.goto("/#/show/1");
  const second = page.getByRole("button", { name: "Staffel 2", exact: true });
  await second.click();
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => { const a = await second.boundingBox(), g = await page.locator("main .fx-glider").boundingBox(); return Math.abs(a!.x - g!.x) < 2 && Math.abs(a!.width - g!.width) < 2; }).toBe(true);
});

test("Auftritte hinterlassen kein transform: Dialoge sitzen auch weit unten in der Bildmitte", async ({ page }) => {
  await open(page, "/settings");
  await page.getByRole("button", { name: "Theme-Store öffnen" }).click();
  await page.waitForTimeout(900);
  const box = (await page.getByRole("dialog").boundingBox())!, view = page.viewportSize()!;
  expect(Math.abs(box.y + box.height / 2 - view.height / 2)).toBeLessThan(4);
  await page.getByRole("button", { name: "Schließen" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("[data-ghost]")).toHaveCount(0);
  expect(await page.locator("main *").evaluateAll((all) => all.filter((el) => el.getAnimations().some((a) => a.playState === "running" && a.effect!.getTiming().iterations !== Infinity)).length)).toBe(0);
});

test("„Weniger Bewegung“ und ausgeschaltete Animationen: Alles steht sofort", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "/movies");
  await expect(page.locator(".media-card")).toHaveCount(6);
  await expect(page.locator("html")).not.toHaveClass(/\bfx\b/);
  expect(await running(page, ".media-card")).toBe(0);
  await expect(page.getByText("(6)")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(page.locator("html")).toHaveClass(/\bfx\b/);
  await page.goto("/#/settings");
  await page.getByLabel("Animationen").first().uncheck();
  await expect(page.locator("html")).not.toHaveClass(/\bfx\b/);
});
