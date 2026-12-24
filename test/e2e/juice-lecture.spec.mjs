import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { juiceHub } from "./juice-hub.mjs";
import { SYNC_CHANGE } from "./juice-pages.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });
// A route that still waits for the Hub when a test ends is not a fault of that test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {})); // a test can have closed its page

// The new page (/?ui=juice), reading screen: one Markdown document of a project, on real data.
let hub;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub(); });
test.afterAll(async () => { await hub?.close(); });

let problems;
const watch = (page) => {
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("request", (request) => { if (!request.url().startsWith(hub.origin) && !/^(data|blob):/.test(request.url())) problems.push("outside: " + request.url()); });
};
test.beforeEach(async ({ page }) => { problems = []; watch(page); });
// WebKit reports a read that the page left behind, and Chromium warns about the sandbox of the HTML reader (juice-page-html.spec.mjs); nothing else is let through.
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks|An iframe which has both allow-scripts and allow-same-origin/.test(text))).toEqual([]); });
/** The browser itself writes a line for each 404 a test asks for. */
const expected404 = () => { problems = problems.filter((text) => !/404/.test(text)); };

const E = "docs/engineering/", SYNC_FILE = E + "offline-sync.md", READING = E + "reading-page.md", RULES = E + "reading-rules.md";
const read = async (page, id, file, query) => { await page.goto(hub.read(id, file, query)); await expect(page.locator(".doc-title")).toBeVisible(); };
const orbit = () => hub.others.Orbit;
const param = (page, name) => new URL(page.url()).searchParams.get(name);
const top = (page) => page.evaluate(() => document.querySelector(".main-scroll").scrollTop);
const desktopOnly = (info) => test.skip(info.project.name === "chromium-mobile", "keyboard and mouse");
const more = (page) => page.locator("[data-act=more]").filter({ visible: true }).first();
const menuItem = (page, name) => page.locator("#moreMenu").getByRole("menuitem", { name });

test("a waiting change: the accepted text is read, and never the pending one", async ({ page }) => {
  await read(page, hub.atlas.id, SYNC_FILE);
  await expect(page).toHaveTitle("How offline sync works — Atlas — Context Room");
  await expect(page.locator(".review-waiting-card")).toContainText("1 proposed change awaiting your review");
  await expect(page.locator(".review-waiting-card")).toContainText("You are reading the accepted version.");
  await expect(page.locator(".doc-meta")).toHaveText("Accepted version · Markdown");
  await expect(page.locator("#docProse")).toContainText(SYNC_CHANGE[0]);
  await expect(page.locator("#docProse")).not.toContainText(SYNC_CHANGE[1]);
  // The title is written once; the picture of the project folder is shown.
  await expect(page.locator("#docProse h1")).toBeHidden();
  await expect(page.locator("#docProse .doc-figure img")).toHaveJSProperty("complete", true);
  expect(await page.locator("#docProse .doc-figure img").evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  const enter = page.locator(".review-waiting-card a"), target = new URL(await enter.getAttribute("href"), hub.origin);
  expect([target.searchParams.get("ui"), target.searchParams.get("review")]).toEqual(["juice", "1"]);
  expect(target.searchParams.get("file")).toBe(SYNC_FILE);
  await enter.click();
  await page.waitForURL((url) => url.searchParams.get("review") === "1" && url.searchParams.get("file") === "docs/engineering/offline-sync.md");
  await expect(page.locator("#reviewProse")).toContainText(SYNC_CHANGE[1]);
});

test("each block keeps the line of its source", async ({ page }) => {
  await read(page, orbit().id, READING);
  const lines = fs.readFileSync(path.join(orbit().folder, READING), "utf8").split("\n");
  const blocks = await page.locator("#docProse [data-line-number]").evaluateAll((nodes) => nodes.map((n) => [Number(n.dataset.lineNumber), Number(n.dataset.lineIndex), n.textContent.replace(/ /g, " ").trim()]));
  expect(blocks.length).toBeGreaterThan(80);
  const plain = (text) => text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*#\s-]/g, "");
  for (const [number, index, text] of blocks) { expect(index).toBe(number - 1); expect(plain(text)).toContain(plain(lines[index] || "")); }
});

test("a numbered list shows its numbers, beside the text", async ({ page }) => {
  await read(page, hub.atlas.id, SYNC_FILE);
  const items = page.locator("#docProse ol > li");
  await expect(items).toHaveCount(3);
  for (let i = 0; i < 3; i += 1) {
    const number = items.nth(i).locator("> .markdown-marker");
    await expect(number).toBeVisible();
    await expect(number).toHaveText(`${i + 1}.`);
    const [mark, item, prose] = await Promise.all([number, items.nth(i), page.locator("#docProse")].map((box) => box.boundingBox()));
    expect(mark.x + mark.width).toBeLessThanOrEqual(item.x);
    expect(mark.x).toBeGreaterThanOrEqual(prose.x - 1);
  }
});

test("the page says what is known, and nothing more", async ({ page }) => {
  await read(page, orbit().id, READING);
  await expect(page.locator(".doc-meta")).toHaveText(/^Accepted version · Updated .+ · Markdown$/);
  await expect(page.locator(".review-waiting-card")).toHaveCount(0);
  await read(page, orbit().id, E + "new-page.md");
  await expect(page.locator(".review-waiting-card")).toContainText("New document awaiting your review");
  await expect(page.locator(".doc-meta")).toContainText("Not accepted yet");
  await expect(page.locator("#screen")).not.toContainText("Accepted version");
  await read(page, orbit().id, "AGENTS.md");
  await expect(page.locator(".doc-meta")).toHaveText("Read only");
  for (const role of ["link", "button"]) await expect(page.getByRole(role, { name: /^(Discuss|Edit|Edit document)$/ }).filter({ visible: true })).toHaveCount(0);
  await more(page).click();
  await expect(menuItem(page, "Context")).toBeVisible();
  await expect(menuItem(page, /Delete/)).toHaveCount(0);
  await read(page, hub.atlas.id, hub.path("Atlas", "Pricing notes"));
  await expect(page.locator(".doc-meta")).toContainText("Not watched");
  await expect(page.locator("#screen")).not.toContainText("Accepted version");
});

test("what cannot be read is said, with a way out", async ({ page }) => {
  await page.goto(hub.read(orbit().id, E + "none.md"));
  await expect(page.locator(".missing-card")).toContainText("This file no longer exists");
  await expect(page.locator(".missing-path")).toHaveText(E + "none.md");
  await page.getByRole("link", { name: "Back to Orbit" }).click();
  await expect(page.locator(".project-title")).toHaveText("Orbit");
  await page.goto(hub.read("no-such-project", READING));
  await expect(page.locator(".missing-card")).toContainText("This project is not in Context Room any more");
  await page.locator(".missing-card").getByRole("link", { name: "All projects" }).click();
  await page.waitForURL((url) => !url.searchParams.has("file"));
  expected404();
});

test("a file saved between two reads is never called accepted", async ({ page }) => {
  let wrong = 1, asked = 0;
  await page.route("**/api/file/review-base?*", async (route) => {
    const response = await route.fetch(), body = await response.json();
    asked++;
    if (wrong-- > 0) body.currentHash = "0".repeat(64);
    await route.fulfill({ response, json: body });
  });
  await read(page, orbit().id, READING);
  await expect(page.locator(".doc-meta")).toContainText("Accepted version");
  expect(asked).toBeGreaterThan(1);
  wrong = Infinity;
  await page.reload();
  await expect(page.locator(".doc-title")).toBeVisible();
  await expect(page.locator(".doc-meta")).toContainText("Markdown");
  await page.waitForLoadState("networkidle").catch(() => {});
  await expect(page.locator(".doc-meta")).not.toContainText("Accepted");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a slow comparison: a text that waits for nobody is read at once, a waiting one is not", async ({ page }) => {
  let answer = [];
  await page.route("**/api/file/review-base?*", async (route) => { await new Promise((done) => answer.push(done)); await route.continue(); });
  const release = () => { for (const done of answer) done(); answer = []; }, edit = page.locator("[data-act=edit]").filter({ visible: true });
  await read(page, orbit().id, READING);
  await expect(page.locator("#docProse")).toContainText("reading");
  // Nothing is claimed yet, and nothing can be written.
  await expect(page.locator(".doc-meta")).not.toContainText("Accepted");
  await expect(edit).toHaveCount(0);
  release();
  await expect(page.locator(".doc-meta")).toContainText("Accepted version");
  await expect(edit).toHaveCount(1);
  await page.goto(hub.read(hub.atlas.id, SYNC_FILE));
  await expect.poll(() => answer.length).toBe(1);
  await page.waitForTimeout(1_500);
  await expect(page.locator(".opening")).toBeVisible();
  await expect(page.locator(".doc-title")).toHaveCount(0);
  release();
  await expect(page.locator("#docProse")).toContainText(SYNC_CHANGE[0]);
  await expect(page.locator("#docProse")).not.toContainText(SYNC_CHANGE[1]);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("the sidebar, the project page and Go to open this screen, for a text and for an HTML page", async ({ page }, info) => {
  desktopOnly(info);
  await page.goto(hub.page(hub.atlas.id));
  await expect(page.locator(".doc-row").first()).toBeVisible();
  const inside = (url) => url.searchParams.get("ui") === "juice" && url.searchParams.get("view") === "file";
  await page.locator(".doc-row", { hasText: "Data model" }).first().locator("a").first().click();
  await page.waitForURL(inside);
  // The address changes first: the rows of the project page (also .doc-title) stay until the reader is there.
  await expect(page.locator("h1.doc-title")).toHaveText("Data model");
  const row = page.locator("#sidebar .tree-doc-btn.is-active");
  await expect(row).toContainText("Data model");
  await page.locator("#sidebar .tree-doc-btn", { hasText: "Conflict resolution" }).click();
  await expect(page.locator(".doc-title")).toHaveText("Conflict resolution");
  await page.keyboard.press("ControlOrMeta+k");
  await page.locator("#searchInput").fill("offline sync");
  await expect(page.locator(".search-result-item").first()).toContainText("How offline sync works");
  await page.keyboard.press("Enter");
  await expect(page.locator(".doc-title")).toHaveText("How offline sync works");
  expect(inside(new URL(page.url()))).toBe(true);
  // The open document is brought into view in the sidebar, also when the list comes late.
  await page.reload();
  await expect(row).toBeInViewport();
  await page.goto(hub.page(hub.atlas.id));
  const html = page.locator('.doc-row a[href*=".html"]').first();
  await html.click();
  await page.waitForURL(inside);
  await expect(page.locator("iframe.html-preview-frame")).toBeVisible();
});

test("sections and links: outline, address, document ID, and Back finds the place", async ({ page }, info) => {
  desktopOnly(info);
  await read(page, orbit().id, READING);
  const near = (slug) => page.evaluate((slug) => { const at = document.querySelector('#docProse [data-heading-id="' + slug + '"]')?.getBoundingClientRect().top; return at >= 0 && at < innerHeight; }, slug);
  await page.locator("#rightPanel .toc-link", { hasText: "Step 12" }).click();
  await expect.poll(() => near("step-12")).toBe(true);
  expect(new URL(page.url()).hash).toBe("#step-12");
  await expect(page.locator('#rightPanel .toc-link[aria-current="location"]')).toHaveText("Step 12");
  await page.reload();
  await expect.poll(() => near("step-12")).toBe(true);
  await read(page, orbit().id, READING);
  await page.locator("#docProse a", { hasText: "its own end" }).click();
  await expect.poll(() => near("step-24")).toBe(true);
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, -900);
  await page.waitForTimeout(400);
  // The place is a line of the text: heights above it are known only once they were on screen.
  const reading = () => page.evaluate(() => { const at = [...document.querySelectorAll('#docProse [data-heading-id^="step-"]')].map((h) => [h.dataset.headingId, Math.round(h.getBoundingClientRect().top)]).find(([, y]) => y >= 0 && y < innerHeight); return at || ["", 0]; });
  // An engine rounds a scroll to a whole pixel.
  const same = async () => { const [slug, y] = await reading(); return slug === kept[0] && Math.abs(y - kept[1]) <= 1; };
  expect(await top(page)).toBeGreaterThan(500);
  const kept = await reading();
  expect(kept[0]).toMatch(/^step-/);
  await page.keyboard.press("ControlOrMeta+k");
  await page.locator("#searchInput").fill("reading rules");
  await expect(page.locator(".search-result-item").first()).toContainText("Reading rules");
  await page.keyboard.press("Enter");
  await expect(page.locator(".doc-title")).toHaveText("Reading rules");
  expect(await top(page)).toBe(0);
  await page.goBack();
  await expect(page.locator(".doc-title")).toHaveText("Reading page");
  await expect.poll(same).toBe(true);
  await page.reload();
  await expect.poll(same).toBe(true);
  await read(page, orbit().id, READING);
  await page.locator("#docProse a", { hasText: "the rules" }).click();
  await expect(page.locator(".doc-title")).toHaveText("Reading rules");
  expect(new URL(page.url()).hash).toBe("#second-rule");
  await expect.poll(() => near("second-rule")).toBe(true);
  await read(page, orbit().id, READING);
  await page.locator("#docProse a", { hasText: "by name" }).click();
  await expect(page.locator(".doc-title")).toHaveText("Reading rules");
  expect(param(page, "file")).toBe(RULES);
  expect(param(page, "ui")).toBe("juice");
});

test("Context: details, links and dependencies, with the keyboard", async ({ page }, info) => {
  desktopOnly(info);
  await read(page, orbit().id, READING);
  await more(page).click();
  await menuItem(page, "Context").click();
  const panel = page.locator("#rightPanel"), tab = (name) => panel.getByRole("tab", { name });
  await expect(page.locator("#panelClose")).toBeFocused();
  await expect(panel).toContainText(READING);
  await expect(panel).toContainText("orbit.reading-page");
  await tab("Details").focus();
  await page.keyboard.press("End");
  await expect(tab("Depends on")).toBeFocused();
  await expect(tab("Depends on")).toHaveAttribute("aria-selected", "true");
  await expect(panel.locator(".dep-card")).toContainText("Reading rules");
  await page.keyboard.press("ArrowLeft");
  await expect(tab("Links")).toBeFocused();
  await expect(panel.locator(".right-section").first()).toContainText("Reading rules");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(tab("Details")).toBeFocused();
  await panel.getByRole("button", { name: "All metadata" }).click();
  await expect(panel.locator(".disclosure-body")).toContainText("orbit.reading-rules");
  await page.keyboard.press("Escape");
  await expect(panel).toContainText("On this page");
  await expect(more(page)).toBeFocused();
  // A document without an ID: the links of its text are known, the links to it are not.
  await read(page, hub.atlas.id, SYNC_FILE);
  await more(page).click();
  await menuItem(page, "Context").click();
  await tab("Links").click();
  await expect(panel.locator(".right-section").first()).toContainText("Retry rules");
  await expect(panel.locator(".right-section").nth(1)).toContainText("Not available for this document.");
  await expect(panel).toContainText("sync-order.svg");
});

test("find in the page", async ({ page }, info) => {
  desktopOnly(info);
  await read(page, orbit().id, READING);
  await page.keyboard.press("/");
  const input = page.locator("#findInput"), count = page.locator(".find-count");
  await expect(input).toBeFocused();
  await page.keyboard.type("sync");
  await expect(count).toHaveText("1 of 3");
  await page.keyboard.press("Enter");
  await expect(count).toHaveText("2 of 3");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("Shift+Enter");
  await expect(count).toHaveText("3 of 3");
  await page.getByRole("button", { name: "Exact" }).click();
  await expect(count).toHaveText("1 of 2");
  await expect(page.getByRole("button", { name: "Exact" })).toHaveAttribute("aria-pressed", "true");
  await input.fill("nothing like this");
  await expect(count).toHaveText("No match");
  const before = await page.locator("#docProse").innerHTML();
  await input.fill("the reader keeps");
  await expect(count).toHaveText("No match");
  await page.getByRole("button", { name: "Exact" }).click();
  await expect(count).toHaveText("1 of 192");
  expect(await page.locator("#docProse").innerHTML()).toBe(before);
  await page.keyboard.press("Escape");
  await expect(input).toHaveCount(0);
  await expect(more(page)).toBeFocused();
});

test("the menu: text size, page buttons, previous and next", async ({ page }) => {
  await read(page, orbit().id, READING);
  const size = () => page.locator("#docProse p").first().evaluate((p) => parseFloat(getComputedStyle(p).fontSize)), normal = await size();
  await more(page).click();
  await menuItem(page, "Text size").click();
  const modal = page.locator("#readingModal");
  await expect(modal).toBeVisible();
  await modal.locator(".size-pill").last().click();
  expect(await size()).toBeGreaterThan(normal);
  await modal.getByText("Page buttons").click();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();
  await expect(more(page)).toBeFocused();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect.poll(() => top(page)).toBeGreaterThan(300);
  // Both choices are kept on this device.
  await page.reload();
  await expect(page.getByRole("button", { name: "Next page" })).toBeAttached();
  expect(await size()).toBeGreaterThan(normal);
  const next = page.locator(".doc-nav-card.is-next"), name = (await next.locator(".doc-nav-title").textContent()).replace(" →", "");
  await next.click();
  await expect(page.locator(".doc-title")).toHaveText(name);
  await more(page).click();
  await menuItem(page, "Previous file").click();
  await expect(page.locator(".doc-title")).toHaveText("Reading page");
});

test("a document runs nothing and calls nobody", async ({ page }) => {
  await read(page, orbit().id, E + "hostile-page.md");
  await expect(page.locator("#docProse svg[id^=juice-diagram]")).toBeVisible();
  await expect(page.locator("#docProse")).toContainText("1 line left out");
  await expect(page.locator("#docProse")).toContainText("could not be shown");
  const found = await page.locator("#docProse").evaluate((box) => ({
    active: box.querySelectorAll("script, iframe, object, embed, foreignObject").length,
    handlers: [...box.querySelectorAll("*")].flatMap((n) => [...n.attributes]).filter((a) => /^on/i.test(a.name)).map((a) => a.name),
    links: [...box.querySelectorAll("a")].map((a) => a.getAttribute("href") || a.getAttribute("xlink:href") || "").filter((to) => /^\s*(javascript|data):/i.test(to)),
    images: [...box.querySelectorAll("img, image")].map((i) => i.getAttribute("src") || i.getAttribute("href")).filter((to) => !/^data:image\//.test(to || "")),
  }));
  expect(found).toEqual({ active: 0, handlers: [], links: [], images: [] });
  const chart = page.locator("#docProse a", { hasText: "Remote chart" });
  await expect(chart).toHaveAttribute("rel", "noopener noreferrer");
  await expect(chart).toHaveAttribute("target", "_blank");
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
  expected404();
});

test("a change on the disk becomes a waiting change, and the accepted text stays", async ({ page }) => {
  const file = path.join(orbit().folder, RULES), before = fs.readFileSync(file, "utf8");
  await read(page, orbit().id, RULES);
  await expect(page.locator(".doc-meta")).toContainText("Accepted version");
  try {
    fs.writeFileSync(file, before.replace("One idea in each.", "Two ideas in each."));
    await expect(async () => { await page.reload(); await expect(page.locator(".review-waiting-card")).toBeVisible({ timeout: 5_000 }); }).toPass({ timeout: 45_000 });
    await expect(page.locator("#docProse")).toContainText("One idea in each.");
    await expect(page.locator("#docProse")).not.toContainText("Two ideas in each.");
  } finally { fs.writeFileSync(file, before); }
});

test("both colours are readable, with the panel and find open", async ({ page }, info) => {
  desktopOnly(info);
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    await read(page, hub.atlas.id, SYNC_FILE);
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);
    await expect(page.locator("#docProse .doc-figure img")).toBeVisible();
    const check = async (what) => {
      await page.waitForTimeout(400); // the colours fade
      const { violations } = await new AxeBuilder({ page }).exclude({ fromShadowDom: [".cr-side", ".is-dimmed"] }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      // The approved dark drawing writes small dates in #666666: 3:1 on its background, not 4.5:1. Nothing may go lower.
      const approved = (id, node) => id === "color-contrast" && colorScheme === "dark" && node.any[0]?.data?.fgColor === "#666666" && node.any[0].data.contrastRatio >= 3;
      expect(violations.flatMap(({ id, nodes }) => nodes.filter((node) => !approved(id, node)).map((node) => id + " " + node.target.flat().join(" ") + " " + JSON.stringify(node.any[0]?.data?.contrastRatio ?? ""))), colorScheme + " " + what).toEqual([]);
    };
    await check("text");
    await page.keyboard.press("/");
    await page.keyboard.type("sync");
    await more(page).click();
    await check("menu and find");
    await menuItem(page, "Context").click();
    await check("Context");
  }
});

test("touch: large targets, no zoom on a field, the panel is a drawer", async ({ browser }, info) => {
  for (const viewport of info.project.name === "chromium-mobile" ? [{ width: 390, height: 844 }] : [{ width: 1180, height: 820 }]) {
    const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true }), page = await context.newPage();
    watch(page);
    await read(page, hub.atlas.id, SYNC_FILE);
    await expect(page.locator("#docProse .doc-figure img")).toBeVisible();
    // Links inside a sentence follow the line of text (WCAG 2.5.8, inline); every other control is large.
    const small = () => page.evaluate(() => {
      const nodes = [], walk = (box) => box.querySelectorAll("*").forEach((node) => { if (node.matches("a, button, input, [role=menuitem]") && !node.closest("#docProse")) nodes.push(node); if (node.shadowRoot) walk(node.shadowRoot); });
      walk(document);
      return nodes.filter((node) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((node) => {
        let { width, height } = (node.type === "checkbox" ? node.closest("label") || node : node).getBoundingClientRect();
        for (const side of ["::before", "::after"]) { const s = getComputedStyle(node, side); if (s.position === "absolute" && s.content !== "none") { width = Math.max(width, parseFloat(s.width) || 0); height = Math.max(height, parseFloat(s.height) || 0); } }
        return { what: node.id || node.className || node.tagName, text: node.textContent.trim().slice(0, 20), width: Math.round(width), height: Math.round(height), font: node.matches("input:not([type=checkbox])") ? parseFloat(getComputedStyle(node).fontSize) : 16 };
      }).filter((n) => n.width && (n.width < 40 || n.height < 40 || n.font < 16));
    });
    expect(await small(), "text").toEqual([]);
    if (viewport.width < 820) {
      await page.getByRole("button", { name: "On this page" }).tap();
      expect(await small(), "outline").toEqual([]);
      await page.locator(".mobile-toc-list .toc-link", { hasText: "Known limits" }).tap();
      await expect(page.locator('#docProse [data-heading-id="known-limits"]')).toBeInViewport();
      await page.evaluate(() => { document.querySelector(".main-scroll").scrollTop = 0; });
      await page.waitForTimeout(200);
    }
    await more(page).tap();
    expect(await small(), "menu").toEqual([]);
    await menuItem(page, "Find in page").tap();
    await expect(page.locator("#findInput")).toBeFocused();
    expect(await small(), "find").toEqual([]);
    await page.getByRole("button", { name: "Close find" }).tap();
    await more(page).tap();
    await menuItem(page, "Text size").tap();
    expect(await small(), "text size").toEqual([]);
    await page.locator("#readingModal [data-act=modal-close]").tap();
    await more(page).tap();
    await menuItem(page, "Context").tap();
    await expect(page.locator("#panelClose")).toBeInViewport();
    for (const name of ["Details", "Links", "Depends on"]) { await page.getByRole("tab", { name }).tap(); expect(await small(), name).toEqual([]); }
    await page.locator("#panelClose").tap();
    await expect(more(page)).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await context.close();
  }
});

test("@perf the reading screen stays small, and the classic page is not loaded", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "measured once");
  const files = new Map(), other = [];
  page.on("response", async (response) => {
    const { pathname } = new URL(response.url()), kind = pathname === "/" ? "html" : pathname.endsWith(".css") ? "css" : /\.m?js$/.test(pathname) ? "js" : "";
    if (/\/ui\/app\.(mjs|css)$|\/vendor\//.test(pathname)) other.push(pathname);
    if (kind && !files.has(pathname)) files.set(pathname, { kind, size: zlib.brotliCompressSync(await response.body()).length });
  });
  await read(page, orbit().id, READING);
  await page.waitForLoadState("load");
  await page.waitForTimeout(500);
  const sizes = { html: 0, css: 0, js: 0 };
  for (const { kind, size } of files.values()) sizes[kind] += size;
  console.log("juice reading sizes (brotli)", JSON.stringify(sizes), JSON.stringify([...files].map(([name, { size }]) => [name, size])));
  // The diagram viewer comes only with a document that has a diagram.
  expect(other).toEqual([]);
  expect(sizes.html).toBeLessThan(2_500);
  expect(sizes.css).toBeLessThan(14_000);
  // About 6 000 of it is the conversation button, which comes after the text (lot 8a).
  expect(sizes.js).toBeLessThan(60_000);
});
