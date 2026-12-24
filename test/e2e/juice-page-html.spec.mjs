import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { writeDocReviewDecision } from "../../src/context_room.mjs";
import { juiceHub } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });

// The new page (/?ui=juice), reading screen: HTML pages, images and PDFs of a project, on real data.
let hub, outside, visits = [];
test.beforeAll(async () => {
  test.setTimeout(300_000);
  outside = http.createServer((request, response) => { visits.push(request.url); response.writeHead(200, { "access-control-allow-origin": "*" }); response.end("ok"); });
  await new Promise((resolve) => outside.listen(0, "127.0.0.1", resolve));
  hub = await juiceHub({ pages: "http://127.0.0.1:" + outside.address().port });
});
test.afterAll(async () => { await hub?.close(); outside?.closeAllConnections(); outside?.close(); });

let problems;
test.beforeEach(async ({ page }) => {
  problems = []; visits = [];
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("request", (request) => { if (!request.url().startsWith(hub.origin) && !/^(data|blob|about):/.test(request.url())) problems.push("outside: " + request.url()); });
});
// WebKit reports a read that the page left behind. Chromium warns about the sandbox of the reader, the same as in the classic page:
// its policy refuses every script, and the isolation test proves it. The lock on the service worker is a script of Playwright,
// and a page that runs without an origin refuses it. Nothing else is let through.
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks|An iframe which has both allow-scripts and allow-same-origin|Service Worker is disabled because the context is sandboxed/i.test(text))).toEqual([]); });

const P = "docs/pages/", GUIDE = P + "guide.html", LIVE = P + "live.html";
const orbit = () => hub.others.Orbit;
const frame = (page) => page.frameLocator("iframe.html-preview-frame");
const read = async (page, file, query, id = orbit().id) => { await page.goto(hub.read(id, file, query)); await expect(frame(page).locator("h1")).toBeVisible(); };
const desktopOnly = (info) => test.skip(info.project.name === "chromium-mobile", "keyboard and mouse");
const more = (page) => page.locator("#moreMenuBtn");
const menuItem = (page, name) => page.locator("#moreMenu").getByRole("menuitem", { name });
const place = (page) => new URL(page.url());
const top = (page) => page.locator("iframe.html-preview-frame").evaluate((node) => node.contentDocument.scrollingElement.scrollTop);
const run = (page) => page.getByRole("button", { name: "Run JavaScript" });
const live = (page) => page.getByRole("dialog", { name: /Live JavaScript/ });
const inner = (page) => live(page).frameLocator("iframe").frameLocator("iframe");

test("a page fills the reading zone, with its own look", async ({ page }) => {
  await read(page, GUIDE);
  await expect(page).toHaveTitle("Field guide — Orbit — Context Room");
  const [zone, surface] = await Promise.all([page.locator(".main-scroll"), page.locator(".page-surface")].map((box) => box.boundingBox()));
  expect(Math.abs(zone.width - surface.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(zone.y + zone.height - surface.y - surface.height)).toBeLessThanOrEqual(1);
  await expect(frame(page).locator("h1")).toHaveCSS("color", "rgb(1, 120, 90)");
  await expect(page.locator(".doc-title, .review-bar, .page-buttons, .doc-nav")).toHaveCount(0);
  await expect(run(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Discuss" }).filter({ visible: true })).toHaveCount(1);
  await more(page).click();
  await expect(menuItem(page, "View HTML and JavaScript")).toHaveCount(0);
  // A Markdown document after a page has its own frame again.
  await menuItem(page, /Previous file|Next file/).first().click();
  await expect(page).not.toHaveTitle(/Field guide/);
});

test("a page shows the pictures and the fonts of its project, and nothing of the web", async ({ page }) => {
  for (const at of [hub.read(orbit().id, P + "photos.html"), hub.read(orbit().id, P + "photos.html").replace("ui=juice&", "")]) {
    await page.goto(at);
    await expect(frame(page).locator("h1")).toHaveText("Photos");
    await expect.poll(() => page.locator("iframe.html-preview-frame").evaluate(async (node) => {
      const doc = node.contentDocument, wall = (id) => node.contentWindow.getComputedStyle(doc.getElementById(id)).backgroundImage.slice(0, 20);
      return { near: doc.getElementById("near").naturalWidth, web: doc.getElementById("web").getAttribute("src"), wall: wall("wall"), card: wall("card"), fonts: [...doc.fonts].map((font) => font.family.replaceAll('"', "") + " " + font.status).sort() };
    })).toEqual({ near: 320, web: null, wall: 'url("data:image/png;', card: 'url("data:image/png;', fonts: ["Plate loaded", "Sheet loaded"] });
  }
  expect(visits).toEqual([]);
  // The policy stops the wall of the web before it leaves (no visit above); the browser still names it.
  problems = problems.filter((text) => !/\/wall\.png/.test(text));
});

test("On this page: a section is found and opened, also inside a closed tab", async ({ page }) => {
  await read(page, GUIDE);
  const button = page.getByRole("button", { name: "On this page" }), menu = page.locator("#tocMenu"), items = menu.locator(".menu-item");
  await button.click();
  await expect(menu.getByRole("textbox", { name: "Search headings" })).toBeFocused();
  await expect(items).toHaveText(["Tides", "Prepare", "Send", "Compare", "Résumé of the day", "Close"]);
  await page.keyboard.type("resume");
  await expect(items).toHaveText(["Résumé of the day"]);
  await page.keyboard.press("ArrowDown");
  await expect(items).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  await expect(frame(page).locator("#step-4")).toBeInViewport();
  expect(place(page).hash).toBe("#step-4");
  await button.click();
  await menu.locator("input").fill("zzz");
  await expect(menu).toContainText("No headings");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(button).toBeFocused();
  await expect(frame(page).locator("#sea")).toBeHidden();
  await button.click();
  await items.first().click();
  await expect(frame(page).locator("#tides")).toBeInViewport();
});

test("a waiting change: the accepted page is read, and Enter review opens it in this page", async ({ page }) => {
  const file = hub.path("Atlas", "How a change travels");
  await read(page, file, "", hub.atlas.id);
  await expect(page.locator(".review-bar")).toContainText("1 proposed change awaiting your review");
  await expect(page.locator(".review-bar")).toContainText("You are reading the accepted version.");
  await expect(frame(page).locator("body")).not.toContainText("twice as long");
  const enter = new URL(await page.getByRole("link", { name: "Enter review" }).getAttribute("href"), hub.origin);
  expect([enter.searchParams.get("ui"), enter.searchParams.get("file")]).toEqual(["juice", file]);
});

test("links are followed in place, and Back and Forward find the place again", async ({ page }) => {
  await read(page, GUIDE);
  const marked = () => page.evaluate(() => globalThis.sameApp === true);
  await page.evaluate(() => { globalThis.sameApp = true; });
  await expect(frame(page).locator("a", { hasText: "nothing" })).not.toHaveAttribute("href", /./);
  await frame(page).locator("a", { hasText: "last step" }).click();
  await expect(frame(page).locator("#step-5")).toBeInViewport();
  expect(place(page).hash).toBe("#step-5");
  await page.locator("iframe.html-preview-frame").evaluate((node) => node.contentWindow.scrollTo(0, 420));
  await expect.poll(() => page.evaluate(() => history.state?.at?.frame)).toBe(420);
  await frame(page).locator("a", { hasText: "results" }).evaluate((link) => link.click());
  await expect(frame(page).locator("h1")).toHaveText("Live counter");
  expect([place(page).searchParams.get("file"), place(page).searchParams.get("ui"), place(page).hash]).toEqual([LIVE, "juice", "#results"]);
  await page.goBack();
  await expect(frame(page).locator("h1")).toHaveText("Field guide");
  await expect.poll(() => top(page)).toBe(420);
  await page.goForward();
  await expect(frame(page).locator("h1")).toHaveText("Live counter");
  await page.goBack();
  await expect.poll(() => top(page).catch(() => 0)).toBe(420);
  await frame(page).locator("a", { hasText: "second rule" }).evaluate((link) => link.click());
  await expect(page.locator(".doc-title")).toHaveText("Reading rules");
  expect(place(page).hash).toBe("#second-rule");
  await page.goBack();
  await expect(frame(page).locator("h1")).toHaveText("Field guide");
  await frame(page).locator("a", { hasText: "reading page" }).evaluate((link) => link.click());
  await page.waitForURL((url) => url.searchParams.get("file") === "docs/engineering/reading-page.md");
  await expect(page.locator(".doc-title")).toBeVisible();
  expect(await marked()).toBe(true);
});

test("find in the page: every match, in the visible text only", async ({ page }, info) => {
  desktopOnly(info);
  await read(page, GUIDE);
  // The key works from inside the page too.
  await frame(page).locator("h1").click();
  await page.keyboard.press("/");
  const field = page.locator("#findInput"), count = page.locator(".find-count");
  await expect(field).toBeFocused();
  await field.fill("change travels across");
  await expect(count).toHaveText("1 of 1");
  await field.fill("lagoon");
  await expect(count).toHaveText(/^(0|No|0 \/ 0)/);
  await frame(page).getByRole("tab", { name: "Sea" }).click();
  await expect(count).toHaveText("1 of 1");
  await field.fill("step starts");
  await expect(count).toHaveText("1 of 60");
  await field.press("Shift+Enter");
  await expect(count).toHaveText("60 of 60");
  await expect.poll(() => top(page)).toBeGreaterThan(300);
  await expect(field).toBeFocused();
  const marks = () => page.locator("iframe.html-preview-frame").evaluate((node) => node.contentWindow.CSS?.highlights?.get("juice-find")?.size ?? -1);
  if (await marks() !== -1) expect(await marks()).toBe(60);
  await field.press("Escape");
  await expect(field).toHaveCount(0);
});

test("the options: Context over the page, text size, HTML and JavaScript", async ({ page }) => {
  await read(page, LIVE);
  await more(page).click();
  await menuItem(page, "Context").click();
  const panel = page.locator("#rightPanel");
  await expect(panel).toBeInViewport();
  expect(await page.locator("#main").evaluate((node) => node.inert)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(panel).not.toBeInViewport();
  await expect(more(page)).toBeFocused();
  const size = () => frame(page).locator("#state").evaluate((node) => node.getBoundingClientRect().height);
  const before = await size();
  await more(page).click();
  await menuItem(page, "Text size").click();
  await page.locator("#readingModal button[data-size]").last().click();
  await expect.poll(size).toBeGreaterThan(before);
  await page.keyboard.press("Escape");
  await more(page).click();
  await menuItem(page, "View HTML and JavaScript").click();
  const source = page.getByRole("dialog", { name: "Live counter — HTML & JavaScript" });
  await expect(source.locator(".code-pre")).toContainText('<script>const out');
  await expect(source).toContainText("Opens an isolated view. External scripts stay off.");
  await page.keyboard.press("Escape");
  await expect(source).toHaveCount(0);
  await expect(more(page)).toBeFocused();
  // Only an external script: it never runs, and there is no Run.
  await read(page, P + "remote.html");
  await expect(run(page)).toHaveCount(0);
  await more(page).click();
  await menuItem(page, "View HTML and JavaScript").click();
  await expect(page.locator(".modal-window[open]")).toContainText("Only inline JavaScript can run. External scripts stay off.");
});

test("Run JavaScript: on demand, in its own view, and only for the accepted version", async ({ page }) => {
  const file = path.join(orbit().folder, LIVE), source = fs.readFileSync(file, "utf8");
  await read(page, LIVE);
  await expect(frame(page).locator("script")).toHaveCount(0);
  await expect(frame(page).locator("#state")).toHaveText("Still");
  await run(page).click();
  await expect(live(page).locator("iframe")).toHaveAttribute("sandbox", "allow-scripts");
  await expect(inner(page).locator("#state")).toHaveText("Running");
  await inner(page).getByRole("button").click();
  await expect(inner(page).locator("output")).toHaveText("200");
  await expect(frame(page).locator("output")).toHaveText("100");
  await live(page).getByRole("button", { name: "Restart" }).click();
  await expect(inner(page).locator("output")).toHaveText("100");
  await live(page).getByRole("button", { name: "Close" }).click();
  await expect(live(page)).toHaveCount(0);
  await expect(run(page)).toBeFocused();
  await run(page).click();
  await expect(inner(page).locator("#state")).toHaveText("Running");
  try {
    // The file changes as Restart checks it: the view closes, and Run goes away.
    await page.route((url) => url.pathname === "/api/file" && url.searchParams.get("interactive") === "1", async (route) => { fs.writeFileSync(file, source.replace("+ 100", "+ 999")); await route.continue(); }, { times: 1 });
    await live(page).getByRole("button", { name: "Restart" }).click();
    await expect(live(page)).toHaveCount(0);
    await expect(run(page)).toHaveCount(0);
    // Opened again: the accepted page is read, its change waits, nothing runs.
    await read(page, LIVE);
    await expect(page.locator(".review-bar")).toBeVisible();
    await expect(run(page)).toHaveCount(0);
  } finally { fs.writeFileSync(file, source); writeDocReviewDecision(orbit().folder, LIVE, { status: "verified" }); }
});

test("isolation: a script of a document reaches neither the app, nor its tokens, nor an outside address", async ({ page }) => {
  const messages = [];
  await page.exposeFunction("heard", (text) => messages.push(text));
  await page.addInitScript(() => { if (top === window) addEventListener("message", (event) => { void globalThis.heard(JSON.stringify(event.data)); }); });
  // The outside address does count a visit.
  await fetch("http://127.0.0.1:" + outside.address().port + "/control");
  expect(visits.splice(0)).toEqual(["/control"]);
  await read(page, P + "hostile.html");
  // The tokens are there to be taken: this is what the document must not reach.
  expect(await page.evaluate(() => [...document.querySelectorAll('meta[name^="context-room"]')].filter((meta) => meta.content.length > 10).length)).toBeGreaterThan(0);
  const reader = page.locator("iframe.html-preview-frame"), clean = async () => {
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => globalThis.hacked)).toBeUndefined();
    expect(visits).toEqual([]);
    expect([place(page).origin, place(page).searchParams.get("file")]).toEqual([hub.origin, P + "hostile.html"]);
    await expect(page.locator(".app-line")).toBeVisible();
  };
  // The reader: nothing that runs is left in the copy, and nothing is asked for.
  await expect(frame(page).locator("script, iframe, object, embed, base, link[href], [onload], [onerror], a[href^=javascript]")).toHaveCount(0);
  await expect(frame(page).locator("#log li")).toHaveCount(0);
  await frame(page).locator("#js").click();
  await frame(page).locator("#send").click();
  await clean();
  // Even a script put into the frame by hand is refused by the policy of the frame.
  await reader.evaluate((node) => {
    const doc = node.contentDocument, script = doc.createElement("script"), image = doc.createElement("img");
    script.textContent = "parent.hacked='injected'"; image.setAttribute("onerror", "parent.hacked='handler'"); image.src = "data:,";
    doc.body.append(script, image);
  });
  await clean();
  // The running view: every attempt is written by the page itself.
  await run(page).click();
  await expect(live(page).locator("iframe")).toHaveAttribute("sandbox", "allow-scripts");
  expect(await live(page).locator("iframe").evaluate((node) => node.contentDocument)).toBeNull();
  // The document tries to leave at the end: its report is read before that.
  let report = [];
  await expect.poll(async () => { const lines = await inner(page).locator("#log li").allTextContents().catch(() => []); if (lines.length > report.length) report = lines; return report.at(-1); }, { timeout: 30_000, intervals: [50] }).toBe("end: done");
  expect(report).toHaveLength(19);
  expect(report.filter((line) => !/: (blocked|done)$/.test(line))).toEqual([]);
  await page.waitForTimeout(2600); // it has tried to leave
  await clean();
  // Its messages reach no listener of the app that would act: the app has none for them, and nothing changed.
  expect(messages.every((text) => text === '{"hacked":1}')).toBe(true);
  await live(page).getByRole("button", { name: "Close" }).click();
  await clean();
  // The browser writes one line for each refusal, and names the address it did not ask for: nobody came to it.
  problems = problems.filter((text) => !/^outside: |invalid `href`|Content Security Policy|Content-Security-Policy|sandbox|Blocked|Unsafe attempt|Refused|cross-origin|allow-|establish a connection to the server/i.test(text));
});

test("the colours of the app change under the page, and the place stays", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await read(page, GUIDE);
  const ground = () => frame(page).locator("body").evaluate((body) => getComputedStyle(body.ownerDocument.documentElement).colorScheme);
  expect(await ground()).toContain("dark");
  await page.locator("iframe.html-preview-frame").evaluate((node) => node.contentWindow.scrollTo(0, 500));
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => ground().catch(() => "")).toContain("light");
  await expect.poll(() => top(page)).toBe(500);
});

test("an image and a PDF open in the same frame, with the viewer of the classic page", async ({ page }) => {
  await page.goto(hub.read(orbit().id, P + "picture.png"));
  const image = page.locator(".page-surface .dv-content img");
  await expect(image).toBeVisible();
  expect(await image.evaluate((node) => node.naturalWidth)).toBe(320);
  await expect(page).toHaveTitle(/picture.*Orbit — Context Room/);
  await expect(page.getByRole("button", { name: "On this page" })).toHaveCount(0);
  await more(page).click();
  await expect(menuItem(page, /Find in page|Text size|JavaScript/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.goto(hub.read(orbit().id, P + "report.pdf"));
  await expect(page.locator(".dv-canvas")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(".dv-pages")).toContainText("3");
  await page.getByRole("button", { name: /Next page/ }).click();
  await expect(page.locator(".dv-page-input")).toHaveValue("2");
});

test("the page has no accessibility fault, dark and light", async ({ page }, info) => {
  desktopOnly(info);
  for (const colorScheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme });
    await read(page, LIVE);
    await expect(run(page)).toBeVisible();
    const check = async (name) => { const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).include("#main").include("#rightPanel").exclude("iframe").analyze(); expect(violations.map((v) => name + ": " + v.id + " " + v.nodes.map((n) => n.target).join(" "))).toEqual([]); };
    await check("page");
    await page.getByRole("button", { name: "On this page" }).click();
    await check("sections");
    await page.keyboard.press("Escape");
    await more(page).click(); await menuItem(page, "View HTML and JavaScript").click();
    await check("source");
  }
});

test("touch: large targets, no zoom on a field, nothing wider than the screen", async ({ browser }, info) => {
  test.skip(info.project.name === "webkit-desktop", "Chromium emulates touch");
  for (const viewport of [{ width: 1180, height: 820 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true }), page = await context.newPage();
    const small = () => page.evaluate(() => [...document.querySelectorAll("#main button, #main a, #main input, #tocMenu :is(button, input), #moreMenu button, dialog[open] button")].filter((n) => n.checkVisibility({ visibilityProperty: true })).map((n) => [n.textContent.trim() || n.id, n.getBoundingClientRect(), parseFloat(getComputedStyle(n).fontSize), n.tagName]).filter(([, r, font, tag]) => r.width && (r.height < 40 || r.width < 40 || tag === "INPUT" && font < 16)).map(([name, r, font]) => name + " " + Math.round(r.width) + "x" + Math.round(r.height) + " " + font));
    await read(page, GUIDE);
    expect(await small()).toEqual([]);
    await page.getByRole("button", { name: "On this page" }).tap();
    expect(await small()).toEqual([]);
    await expect(page.locator("#tocMenu")).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await more(page).tap();
    expect(await small()).toEqual([]);
    await menuItem(page, "Find in page").tap();
    expect(await small()).toEqual([]);
    await read(page, LIVE);
    await run(page).tap();
    await expect(inner(page).locator("#state")).toHaveText("Running");
    expect(await small()).toEqual([]);
    await read(page, hub.path("Atlas", "How a change travels"), "", hub.atlas.id);
    expect(await small()).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await context.close();
  }
});

test("@perf a page adds little, and the classic page is not loaded", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "measured once");
  const files = new Map(), other = [];
  page.on("response", async (response) => {
    const { pathname } = new URL(response.url()), kind = pathname === "/" ? "html" : pathname.endsWith(".css") ? "css" : /\.m?js$/.test(pathname) ? "js" : "";
    if (/\/ui\/app\.(mjs|css)$|\/vendor\/|document-viewer/.test(pathname)) other.push(pathname);
    if (kind && !files.has(pathname)) files.set(pathname, { kind, size: zlib.brotliCompressSync(await response.body()).length });
  });
  await read(page, LIVE);
  await page.waitForTimeout(500);
  const sizes = { html: 0, css: 0, js: 0 };
  for (const { kind, size } of files.values()) sizes[kind] += size;
  console.log("juice page sizes (brotli)", JSON.stringify(sizes), JSON.stringify([...files].map(([name, { size }]) => [name, size])));
  // The viewer of images and PDFs comes only with one of them.
  expect(other).toEqual([]);
  expect(sizes.html).toBeLessThan(2_500);
  expect(sizes.css).toBeLessThan(14_000);
  // The reading screen (60 000), the page itself and its plan.
  expect(sizes.js).toBeLessThan(82_000);
});
