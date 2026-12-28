import zlib from "node:zlib";
import { test, expect } from "@playwright/test";
import { juiceHub } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";
import { SYNC_CHANGE } from "./juice-pages.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {}));

// The speed of the new page, told by what it waits for and by how often it asks, never by a clock.
const PLAN = "# Release plan\n\nThe team ships every second week.\n", NEXT = PLAN.replace("second", "single");
let hub;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub({ decisions: true, reviews: { Maple: { before: { "docs/plan.md": PLAN }, after: { "docs/plan.md": NEXT } }, Cedar: { before: { "docs/plan.md": PLAN }, after: { "docs/plan.md": NEXT } } } }); });
test.afterAll(async () => { await hub?.close(); });

let problems;
test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name === "chromium-mobile", "the same code, and a pointer");
  problems = [];
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
});
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks/.test(text))).toEqual([]); });

/** Holds the answers of these addresses until `open()`. */
async function gate(page, match) {
  let open; const wait = new Promise((done) => { open = done; }), asked = [];
  await page.route(match, async (route) => { asked.push(route.request().url()); await wait; await route.continue().catch(() => {}); });
  return { open, asked };
}
const HUB = (url) => url.pathname === "/api/context-hub", LISTS = /\/api\/context-hub\/project-(docs|agents|tools|page)\?/;
const stored = (page) => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith("context-room:known:"))));
/** A project opened once, and its lists kept. */
async function visit(page, url, title) {
  await page.goto(url);
  await expect(page.locator(".project-title")).toHaveText(title);
  await expect.poll(async () => Object.keys(await stored(page)).join(), { timeout: 30_000 }).toMatch(/known:1:hub.*/);
}

test("two parts of the page that need the same list ask for it once", async ({ page }) => {
  const asked = [];
  // No news from the Hub here: a file that changes is a reason to ask again.
  await page.route("**/api/runtime-events**", () => {});
  page.on("request", (request) => { const url = new URL(request.url()); if (LISTS.test(url.pathname + "?") && url.searchParams.get("projectId") === hub.others.Forma.id) asked.push(url.pathname.split("-").pop() + (url.searchParams.get("provider") || "")); });
  await page.goto(hub.agents(hub.others.Forma.id));
  await expect.poll(() => new Set(asked).size, { timeout: 30_000 }).toBeGreaterThanOrEqual(3);
  await page.waitForLoadState("networkidle");
  expect(asked.filter((name, i) => name !== "docs" && asked.indexOf(name) !== i)).toEqual([]);
});

test("the text of a review does not wait for the queue, and nothing is decided before the queue answers", async ({ page }) => {
  const queue = await gate(page, "**/api/docqa"), accept = page.locator('[data-act="accept"]').filter({ visible: true }).first();
  const sent = []; page.on("request", (request) => { if (request.method() === "POST" && /save-reviewed|review-baseline|docqa\/review$/.test(new URL(request.url()).pathname)) sent.push(request.url()); });
  await page.goto(hub.read(hub.reviews.Maple.id, "docs/plan.md", "&review=1"));
  await expect(page.locator(".diff-passage")).toHaveCount(1);
  await expect(page.locator("#reviewProse")).toContainText("every single week");
  await expect.poll(() => queue.asked.length).toBe(1);
  await page.waitForTimeout(500);
  await expect(accept).toBeDisabled();
  await page.keyboard.press("a");
  queue.open();
  await expect(accept).toBeEnabled({ timeout: 30_000 });
  await expect(page.locator(".diff-passage")).toHaveCount(1);
  expect(sent).toEqual([]);
});

test("a file under review opened again shows its text at once, and waits for the disk before a decision", async ({ page }) => {
  const url = hub.read(hub.reviews.Cedar.id, "docs/plan.md", "&review=1"), accept = page.locator('[data-act="accept"]').filter({ visible: true }).first();
  await page.goto(hub.page(hub.reviews.Cedar.id));
  await page.evaluate((to) => { const link = document.createElement("a"); link.href = to; link.textContent = "review"; document.querySelector("#screen").append(link); link.click(); }, url);
  await expect(accept).toBeEnabled({ timeout: 30_000 });
  await page.goBack();
  await expect(page.locator("#reviewProse")).toHaveCount(0);
  hub.reviews.Cedar.put("docs/plan.md", PLAN.replace("second", "third"));
  const disk = await gate(page, /\/api\/(file|docqa|file\/diff|review-baseline|context-hub\/document-inspect)(\?|$)/);
  await page.goForward();
  await expect(page.locator("#reviewProse")).toContainText("every single week");
  await page.waitForTimeout(500);
  await expect(accept).toBeDisabled();
  disk.open();
  // The file changed meanwhile: only its text of now can be accepted.
  await expect(page.locator("#reviewProse")).toContainText("every third week", { timeout: 30_000 });
  await expect(accept).toBeEnabled({ timeout: 30_000 });
});
