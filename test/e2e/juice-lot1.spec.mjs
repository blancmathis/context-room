import fs from "node:fs";
import zlib from "node:zlib";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { juiceHub, HOSTILE } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });
// A route that still waits for the Hub when a test ends is not a fault of that test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {})); // a test can have closed its page

// The new page: start page, frame, sidebar, « Go to » and project page, on real data.
let hub;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub(); });
test.afterAll(async () => { await hub?.close(); });

let problems;
test.beforeEach(async ({ page }) => {
  problems = [];
  // WebKit writes « due to access control checks » when a page leaves before the end of a read.
  page.on("console", (message) => { if (isFault(message) && !/due to access control checks/.test(message.text())) problems.push(message.text()); });
  page.on("pageerror", (error) => { if (!/due to access control checks/.test(String(error))) problems.push(String(error)); });
  page.on("request", (request) => { if (!request.url().startsWith(hub.origin) && !/^(data|blob):/.test(request.url())) problems.push("outside: " + request.url()); });
});
// WebKit reports a read that the page left behind; nothing else is let through.
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks/.test(text))).toEqual([]); });

const open = async (page, id, query) => { await page.goto(hub.page(id, query)); await expect(page.locator(".project-title")).toBeVisible(); };
const row = (page, title) => page.locator(".doc-row", { hasText: title }).first();
const param = (page, name) => new URL(page.url()).searchParams.get(name);
const desktopOnly = (info) => test.skip(info.project.name === "chromium-mobile", "keyboard and mouse");

// The browser never asks again for a module that did not arrive: only a new load of the page brings it.
test("a screen opened while the Hub is stopped says it, and opens by itself when the Hub is back", async ({ page }) => {
  await open(page, hub.atlas.id);
  await expect(row(page, "Product vision")).toBeVisible();
  await hub.stop();
  try {
    await row(page, "Product vision").locator(".doc-row-main").click();
    const card = page.locator(".unread-card");
    await expect(card).toContainText("The page opens by itself when it is back.");
    expect(param(page, "view")).toBe("file");
    await card.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator("#toast, .toast").filter({ hasText: "Context Room does not answer yet." }).first()).toBeVisible();
    await expect(card).toBeVisible();
  } finally { await hub.start(); }
  await expect(page.locator("#docProse")).toContainText("Product vision", { timeout: 60_000 });
  await expect(page.locator(".unread-card")).toHaveCount(0);
  problems = [];
});

test("a window asked while the Hub is stopped: the page says it, loads again when the Hub is back, and the window opens", async ({ page }) => {
  await open(page, hub.atlas.id);
  await expect(page.locator(".doc-row").first()).toBeVisible();
  await page.evaluate(() => { globalThis.sameLoad = true; });
  await hub.stop();
  const create = page.locator("#addDocBtn");
  try {
    await create.click();
    await expect(page.locator("#toast, .toast").filter({ hasText: "Not loaded." }).first()).toBeVisible();
  } finally { await hub.start(); }
  await expect.poll(() => page.evaluate(() => globalThis.sameLoad).catch(() => true), { timeout: 60_000 }).toBeUndefined();
  await expect(page.locator(".doc-row").first()).toBeVisible();
  await create.click();
  await expect(page.locator(".modal-window").filter({ visible: true }).first()).toBeVisible();
  problems = [];
});

// WebKit asks the server again for a stylesheet link whose media changes, and draws the screen without it until the answer.
test("each screen keeps its drawing: a stylesheet is asked once, whatever screens open after it", async ({ page }) => {
  const asked = [], sheetName = (url) => new URL(url).pathname.split("/").pop();
  await page.route(/\/assets\/ui\/juice\/[a-z]+\.css$/, (route) => { const name = sheetName(route.request().url()), again = asked.includes(name); asked.push(name); return again ? route.abort() : route.continue(); });
  const drawing = (selector) => page.locator(selector).first().evaluate((node) => { const { display, padding, fontSize, borderRadius } = getComputedStyle(node); return [display, padding, fontSize, borderRadius, node.getBoundingClientRect().height].join(" "); });
  await open(page, hub.atlas.id);
  await expect(row(page, "Product vision")).toBeVisible();
  const before = await drawing(".doc-row-main");
  await row(page, "Product vision").locator(".doc-row-main").click();
  await expect(page.locator("#docProse")).toContainText("Product vision");
  await page.goBack();
  await expect(row(page, "Product vision")).toBeVisible();
  await page.waitForTimeout(500);
  expect(await drawing(".doc-row-main")).toBe(before);
  expect(asked).toContain("projet.css");
  expect(asked.filter((name, i) => asked.indexOf(name) !== i)).toEqual([]);
});

test("an answer of the project page that comes late does not write over the title of the document opened since", async ({ page }) => {
  let release;
  const held = new Promise((done) => { release = done; });
  await page.route("**/api/context-hub/project-page?**", async (route) => { const answer = await route.fetch(); await held; await route.fulfill({ response: answer }); });
  await open(page, hub.atlas.id);
  await row(page, "Product vision").locator(".doc-row-main").click();
  await expect(page.locator("#docProse")).toContainText("Product vision");
  const title = await page.title();
  expect(title).toContain("Product vision");
  const late = page.waitForResponse(/project-page/);
  release();
  await late;
  await page.waitForTimeout(300);
  expect(await page.title()).toBe(title);
});

test("the project page shows the real project and leads to its review", async ({ page }) => {
  await open(page, hub.atlas.id);
  await expect(page.locator(".project-title")).toHaveText("Atlas");
  await expect(page.locator(".project-subtitle")).toContainText("40 documents · Local");
  await expect(page.locator(".review-strip")).toHaveCount(2);
  await expect(page.locator(".pending-tag")).toHaveCount(4);
  await expect(page.locator(".doc-row.is-unwatched")).toHaveCount(3);
  const enter = page.locator(".enter-review-btn").first(), target = new URL(await enter.getAttribute("href"), hub.origin);
  expect(target.searchParams.get("ui")).toBeNull();
  await enter.click();
  await page.waitForURL((url) => url.searchParams.get("review") === "1" && url.searchParams.get("view") === "file");
  await expect(page.locator("#reviewProse")).toBeVisible();
  expect(param(page, "file")).toMatch(/^docs\//);
  await page.goBack();
  await expect(page.locator(".project-title")).toHaveText("Atlas");
  problems = problems.filter((text) => !/classic/.test(text));
});

test("the sidebar is put away and comes back: the page takes the width, and the choice stays", async ({ page }, info) => {
  await open(page, hub.atlas.id);
  const side = page.locator("#sidebar"), back = page.locator("#sideOpenBtn"), fold = page.locator("#sidebar .cr-fold"), width = () => page.locator("#main").evaluate((node) => node.getBoundingClientRect().width);
  if (info.project.name === "chromium-mobile") {
    await expect(back).toBeHidden();
    await page.locator("#mobileMenuBtn").click();
    await expect(side).toHaveClass(/is-open/);
    await expect(fold).toBeHidden();
    return;
  }
  await expect(back).toBeHidden();
  const before = await width();
  await fold.click();
  await expect(side).toBeHidden();
  await expect(back).toBeFocused();
  expect(await width()).toBe(before + 276);
  // It stays away on the next load, and from the first paint.
  await page.reload({ waitUntil: "commit" });
  await expect(page.locator("html")).toHaveClass(/no-side/);
  await expect(page.locator(".project-title")).toBeVisible();
  await expect(side).toBeHidden();
  // A page with a top bar leaves the button its place.
  await page.locator(".doc-row-main").first().click();
  await expect(page.locator(".project-title")).toHaveCount(0);
  await expect(side).toBeHidden();
  await back.click();
  await expect(side).toBeVisible();
  await expect(fold).toBeFocused();
  await expect(back).toBeHidden();
  // The keys do the same, but not while one writes.
  await page.keyboard.press("ControlOrMeta+b");
  await expect(side).toBeHidden();
  await page.keyboard.press("ControlOrMeta+b");
  await expect(side).toBeVisible();
  // Under the bar of a phone, the sidebar opens over the page as before.
  await back.evaluate(() => localStorage.setItem("context-room:no-side", "1"));
  await page.setViewportSize({ width: 700, height: 800 });
  await page.reload();
  await expect(back).toBeHidden();
  await page.locator("#mobileMenuBtn").click();
  await expect(side).toBeInViewport();
});

test("Go to: the keyboard finds a project and a document", async ({ page }, info) => {
  desktopOnly(info);
  await open(page, hub.atlas.id);
  await page.locator("#findBtn").focus();
  await page.keyboard.press("ControlOrMeta+k");
  const input = page.locator("#searchInput");
  await expect(input).toBeFocused();
  await expect(page.locator(".search-group-label").first()).toHaveText("To review");
  await page.keyboard.press("Escape");
  await expect(page.locator("#findBtn")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+k");
  await input.fill("orbit");
  await expect(page.locator(".search-result-item").first()).toContainText("Orbit");
  await page.keyboard.press("Enter");
  await expect(page.locator(".project-title")).toHaveText("Orbit");
  expect(param(page, "ui")).toBeNull();
  await page.keyboard.press("ControlOrMeta+k");
  await input.fill("glossary");
  await expect(page.locator(".search-group-label", { hasText: "Documents" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".search-result-item.is-selected")).toHaveAttribute("id", "hit-1");
  expect(await input.getAttribute("aria-activedescendant")).toBe("hit-1");
  await input.fill("nothing like this");
  await expect(page.locator(".search-empty")).toContainText("No result");
});

test("find in the project, order and folders", async ({ page }, info) => {
  desktopOnly(info);
  await open(page, hub.atlas.id);
  await expect(page.locator(".doc-row").first()).toBeVisible();
  await page.keyboard.press("/");
  await expect(page.locator("#findInput")).toBeFocused();
  await page.keyboard.type("sync");
  await expect(page.locator("#findCount")).toHaveText(/^\d+ matches of 40$/);
  await expect(page.locator(".search-highlight").first()).toHaveText(/sync/i);
  await page.locator("#findInput").fill("zzz");
  await expect(page.locator(".state-card")).toHaveText("No matches for “zzz”.");
  await page.keyboard.press("Escape");
  await expect(page.locator("#findBar")).not.toBeVisible();
  await expect(page.locator("#findBtn")).toBeFocused();
  await page.locator("#sortBtn").press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.locator("#sortBtn")).toContainText("By date");
  await expect(page.locator('.doc-row[data-path^="docs/"]').first()).toContainText("How offline sync works");
  await page.reload();
  await expect(page.locator("#sortBtn")).toContainText("By date");
  await page.locator("#sortBtn").click();
  await page.locator("#sortMenu [data-sort=folder]").click();
  const head = page.locator(".folder-head", { hasText: "Engineering" });
  await expect(page.locator(".folder-more-btn")).toHaveText("+ 1 more");
  await page.locator(".folder-more-btn").click();
  await expect(page.locator(".folder-more-btn")).toHaveCount(0);
  await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(head).toHaveAttribute("aria-expanded", "false");
  await head.click();
});

test("Back finds the place in the page again", async ({ page }, info) => {
  desktopOnly(info);
  await open(page, hub.atlas.id);
  await expect(page.locator(".doc-row").first()).toBeVisible();
  const at = () => page.evaluate(() => document.querySelector(".main-scroll").scrollTop);
  await page.mouse.move(800, 600);
  await page.mouse.wheel(0, 700);
  await expect.poll(at).toBeGreaterThan(600);
  await page.waitForTimeout(250);
  const kept = await at();
  await page.keyboard.press("ControlOrMeta+k");
  await page.locator("#searchInput").fill("field notes");
  await expect(page.locator(".search-result-item").first()).toContainText("Field Notes");
  await page.keyboard.press("Enter");
  await expect(page.locator(".project-title")).toHaveText("Field Notes");
  expect(await at()).toBe(0);
  await page.goBack();
  await expect(page.locator(".project-title")).toHaveText("Atlas");
  await expect.poll(at).toBe(kept);
  await page.goForward();
  await expect(page.locator(".project-title")).toHaveText("Field Notes");
  // A full reload keeps the place too.
  await page.goBack();
  await expect.poll(at).toBe(kept);
  await page.waitForTimeout(250);
  await page.reload();
  await expect.poll(at).toBe(kept);
});

test("a pinned document stays pinned, and other shortcuts are kept", async ({ page }, info) => {
  desktopOnly(info);
  await open(page, hub.notes.id);
  const pin = async (title, name) => {
    await row(page, title).hover();
    await row(page, title).locator(".row-more-btn").click();
    await page.locator("#docRowMenu").getByRole("menuitem", { name }).click();
  };
  await pin("Card sort results", "Pin to project page");
  await expect(page.locator(".pinned-chip")).toHaveCount(1);
  await pin("Session checklist", "Pin to project page");
  await expect(page.locator(".pinned-link")).toHaveText(["Card sort results", "Session checklist"]);
  await page.locator(".pinned-more").nth(1).click();
  await page.getByRole("menuitem", { name: "Move left" }).click();
  await expect(page.locator(".pinned-link")).toHaveText(["Session checklist", "Card sort results"]);
  await expect(page.locator("#toast")).toHaveText("Moved");
  await page.reload();
  await expect(page.locator(".pinned-link")).toHaveText(["Session checklist", "Card sort results"]);
  await pin("Session checklist", "Unpin from project page");
  await expect(page.locator(".pinned-link")).toHaveText(["Card sort results"]);
  await expect(page.locator("#toast")).toHaveText("Removed from the project page");
  const key = await page.evaluate(async (id) => { const { projects } = await (await fetch("/api/context-hub")).json(); const p = projects.find((x) => x.id === id); return p.projectKey || p.id; }, hub.notes.id);
  const saved = await page.evaluate(async (key) => (await (await fetch("/api/context-hub/project-page?project=" + encodeURIComponent(key))).json()).page.tiles, key);
  expect(saved.filter((tile) => tile.type === "folder").map((tile) => tile.path).sort()).toEqual(["docs"]);
  expect(saved.filter((tile) => tile.type === "file")).toHaveLength(1);
});

test("a worktree, a hostile title and the empty states", async ({ page }) => {
  await open(page, hub.others.Northstar.id);
  await page.locator("#worktreeBtn").click();
  await page.locator("#worktreeMenu").getByRole("menuitemradio", { name: "pricing-page" }).click();
  await expect(page.locator("#worktreeBtn")).toContainText("pricing-page");
  expect(param(page, "project")).toBe(hub.others.Northstar.branch);
  await open(page, hub.others.Tide.id);
  await expect(row(page, HOSTILE)).toBeVisible();
  expect(await page.evaluate(() => [window.hacked, document.querySelectorAll("#screen img").length])).toEqual([undefined, 0]);
  await open(page, hub.empty.id);
  await expect(page.locator(".state-card")).toContainText("No documents yet.");
  await open(page, hub.fresh.id);
  await expect(page.locator(".notice-title")).toHaveText("First review. No files are approved for agents yet.");
  await page.goto(hub.page("not-a-project"));
  await expect(page.locator(".state-card")).toContainText("not in Context Room any more");
  await page.goto(hub.page());
  await expect(page.locator("#homeSearchBtn, .mobile-projects-block").filter({ visible: true }).first()).toBeVisible();
  // The folder goes away while the page is open.
  await open(page, hub.others.Pine.id);
  const { folder } = hub.others.Pine;
  fs.renameSync(folder, folder + "-away");
  try {
    await page.reload();
    await expect(page.locator(".notice-title")).toHaveText("Folder not found", { timeout: 45_000 }); // it looks at every project again
    // The Hub learns it from the first refused reads; once the notice is there, the folder is left alone.
    await page.waitForTimeout(1000);
    const refused = problems.filter((text) => /409/.test(text)).length;
    await page.waitForTimeout(4000);
    expect(problems.filter((text) => /409/.test(text)).length).toBe(refused);
    problems = problems.filter((text) => !/409/.test(text));
    fs.renameSync(folder + "-away", folder);
    await page.locator("[data-act=again]").click();
    await expect(page.locator(".doc-row").first()).toBeVisible();
  } finally { if (fs.existsSync(folder + "-away")) fs.renameSync(folder + "-away", folder); }
});

test("colours follow the device while the page is open, and both are readable", async ({ page }, info) => {
  desktopOnly(info);
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    if (colorScheme === "light") await open(page, hub.atlas.id);
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    await expect(page.locator(".doc-row").first()).toBeVisible();
    await page.waitForTimeout(400); // the colours fade
    const { violations } = await new AxeBuilder({ page })
      // The approved drawing dims what is not watched; everything else must be readable.
      .exclude(".doc-row.is-unwatched").exclude({ fromShadowDom: [".cr-side", ".is-dimmed"] })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    // The approved dark drawing writes dates and counts in #666666: 3:1 on its background, not 4.5:1. Nothing may go lower.
    const approved = (id, node) => id === "color-contrast" && colorScheme === "dark" && node.any[0]?.data?.fgColor === "#666666" && node.any[0].data.contrastRatio >= 3;
    expect(violations.flatMap(({ id, nodes }) => nodes.filter((node) => !approved(id, node)).map((node) => id + " " + node.target.flat().join(" "))), colorScheme).toEqual([]);
  }
});

test("touch: large targets, no zoom on a field, nothing behind a hover", async ({ browser }, info) => {
  for (const viewport of info.project.name === "chromium-mobile" ? [{ width: 390, height: 844 }] : [{ width: 1180, height: 820 }]) {
    const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true }), page = await context.newPage();
    await open(page, hub.atlas.id);
    await expect(page.locator(".doc-row").first()).toBeVisible();
    await expect(page.locator(".row-more-btn").first()).toHaveCSS("opacity", "1");
    if (viewport.width < 820) { await page.locator("#mobileMenuBtn").tap(); await expect(page.locator("#sidebar")).toHaveClass(/is-open/); }
    await expect(page.locator(".tree-folder").first()).toBeVisible();
    // The area that reacts, with what ::before and ::after add around the drawing.
    const small = () => page.evaluate(() => {
      const nodes = [], walk = (box) => box.querySelectorAll("*").forEach((node) => { if (node.matches("a, button, input, [role=menuitem]")) nodes.push(node); if (node.shadowRoot) walk(node.shadowRoot); });
      walk(document);
      return nodes.filter((node) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((node) => {
        let { width, height } = node.getBoundingClientRect();
        for (const side of ["::before", "::after"]) { const s = getComputedStyle(node, side); if (s.position === "absolute" && s.content !== "none") { width = Math.max(width, parseFloat(s.width) || 0); height = Math.max(height, parseFloat(s.height) || 0); } }
        return { what: node.id || node.className || node.tagName, width: Math.round(width), height: Math.round(height), font: node.tagName === "INPUT" ? parseFloat(getComputedStyle(node).fontSize) : 16 };
      }).filter((n) => n.width && (n.width < 40 || n.height < 40 || n.font < 16));
    });
    expect(await small()).toEqual([]);
    if (viewport.width < 820) { await page.locator("#sidebarBackdrop").tap({ position: { x: 370, y: 400 } }); await expect(page.locator("#sidebar")).not.toHaveClass(/is-open/); }
    await page.locator(".row-more-btn").first().tap();
    await expect(page.locator("#docRowMenu")).toBeVisible();
    expect(await small()).toEqual([]);
    await page.locator("#docRowMenu [data-act=copy-path]").waitFor();
    await page.locator(".project-title").tap();
    await expect(page.locator("#docRowMenu")).not.toBeVisible();
    await page.locator("#findBtn").tap();
    await expect(page.locator("#findInput")).toBeFocused();
    expect(await small()).toEqual([]);
    await page.locator(viewport.width < 820 ? "#mobileSearchBtn" : "#sidebar button[aria-label*='Go to']").tap();
    await expect(page.locator("#searchInput")).toBeFocused();
    expect(await small()).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await context.close();
  }
});

test("@perf the new page stays small and quick", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "measured once");
  const files = new Map(), classic = [];
  page.on("response", async (response) => {
    const { pathname } = new URL(response.url()), kind = pathname === "/" ? "html" : pathname.endsWith(".css") ? "css" : /\.m?js$/.test(pathname) ? "js" : "";
    if (/\/ui\/app\.(mjs|css)$/.test(pathname)) classic.push(pathname);
    if (kind && !files.has(pathname)) files.set(pathname, { kind, size: zlib.brotliCompressSync(await response.body()).length });
  });
  await open(page, hub.atlas.id);
  await expect(page.locator(".doc-row").first()).toBeVisible();
  await page.waitForLoadState("load");
  await page.waitForTimeout(500);
  const boots = [];
  for (let i = 0; i < 5; i++) {
    await page.reload();
    await expect(page.locator(".doc-row").first()).toBeVisible();
    // The kept rows are in the page before its first picture: the browser notes that picture a little later.
    boots.push(await page.evaluate(async () => { for (;;) { const [first] = performance.getEntriesByName("first-contentful-paint"); if (first) return first.startTime; await new Promise(requestAnimationFrame); } }));
  }
  const sizes = { html: 0, css: 0, js: 0 };
  for (const { kind, size } of files.values()) sizes[kind] += size;
  console.log("juice sizes (brotli)", JSON.stringify(sizes), "first paint", boots.map(Math.round).join(" "));
  expect(classic).toEqual([]);
  expect(sizes.html).toBeLessThan(2_500);
  expect(sizes.css).toBeLessThan(14_000);
  expect(sizes.js).toBeLessThan(34_000);
  expect(boots.sort((a, b) => a - b)[2]).toBeLessThan(400);
});
