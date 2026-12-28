import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { juiceHub } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });
// A route that still waits for the Hub when a test ends is not a fault of that test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {})); // a test can have closed its page

// The new page, writing in a Markdown document: each guard of a save, on real files of a temporary Hub.
let hub;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub(); });
test.afterAll(async () => { await hub?.close(); });

let problems, allowed;
const watch = (page) => {
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
};
test.beforeEach(async ({ page }) => { problems = []; allowed = []; watch(page); });
// The browser itself writes a line for each refusal a test asks for: that test names it, and nothing else is let through.
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks/.test(text) && !allowed.some((one) => one.test(text)))).toEqual([]); });

const mod = process.platform === "darwin" ? "Meta" : "Control";
const hash = (text) => createHash("sha256").update(text).digest("hex");
const doc = (entry, title) => { const file = hub.path(entry.title, title), full = path.join(entry.folder, file); return { entry, file, full, disk: () => fs.readFileSync(full, "utf8") }; };
const editor = (page) => page.locator("#docEditor");
const status = (page) => page.locator(".save-status").filter({ visible: true });
const act = (page, name) => page.locator('[data-act="edit-' + name + '"]').filter({ visible: true });
const more = (page) => page.locator("[data-act=more]").filter({ visible: true }).first();
const menuItem = (page, name) => page.locator("#moreMenu").getByRole("menuitem", { name });
const dialog = (page) => page.locator(".modal-window[role=dialog], .modal-backdrop.is-open .modal-window").filter({ visible: true }).first();
const desktopOnly = (info) => test.skip(info.project.name === "chromium-mobile", "keyboard and mouse");
const read = async (page, { entry, file }) => { await page.goto(hub.read(entry.id, file)); await expect(page.locator("#docProse .markdown-line:not(.blank)").last()).toBeVisible(); };
const start = async (page, one) => {
  await read(page, one);
  await page.locator('[data-act="edit"]').filter({ visible: true }).click();
  await expect(editor(page)).toBeFocused();
  await expect(status(page)).toHaveText("Saved");
};
const toEnd = (page) => editor(page).evaluate((area) => { area.focus({ preventScroll: true }); area.setSelectionRange(area.value.length, area.value.length); });
/** The module the page itself has loaded: the same file at another address would be a second page. */
const socle = (page, work, value) => page.evaluate(async ({ body, value }) => { const { name } = performance.getEntriesByType("resource").find((one) => /\/juice\/socle\.js/.test(one.name)); return new Function("m", "value", "return (" + body + ")(m, value)")(await import(name), value); }, { body: String(work), value });
const type = async (page, text) => { await toEnd(page); await page.keyboard.type(text); };
/** Each write that leaves the page, as the server gets it. */
const writes = (page) => { const all = []; page.on("request", (request) => { if (/\/api\/file\/save/.test(request.url())) all.push(request.postDataJSON()); }); return all; };

test("a tap before the comparison is there is kept: the editor opens at that place, or nowhere when the page changed", async ({ page }) => {
  const one = doc(hub.others.Meridian, "Glossary"), before = one.disk(), sent = writes(page);
  let open = false; const held = [];
  // The comparison waits until the test lets it go.
  await page.route("**/api/file/review-base**", (route) => { if (open) return route.continue(); held.push(route); });
  const free = async () => { open = true; for (const route of held.splice(0)) await route.continue().catch(() => {}); };
  const place = page.locator("#docProse .markdown-line", { hasText: "The step runs" });
  await read(page, one);
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await place.click({ position: { x: 2, y: 12 } });
  await page.waitForTimeout(600);
  await expect(editor(page)).toHaveCount(0);
  await free();
  await expect(editor(page)).toBeFocused();
  expect(await editor(page).evaluate((area) => area.selectionStart)).toBe(before.indexOf("The step runs"));
  await expect(status(page)).toHaveText("Saved");
  await act(page, "done").click();
  await expect(editor(page)).toHaveCount(0);
  // The page is left before the answer: nothing opens on the next one.
  open = false;
  await read(page, one);
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await place.click({ position: { x: 2, y: 12 } });
  const other = hub.path("Meridian", "Welcome");
  await socle(page, (m, to) => m.go(to), new URL(hub.read(one.entry.id, other)).search);
  await expect(page.locator(".doc-title")).toHaveText("Welcome");
  await free();
  await page.waitForTimeout(1000);
  await expect(editor(page)).toHaveCount(0);
  expect(sent).toEqual([]);
  expect(one.disk()).toBe(before);
});

test("a file changed on disk before the first key: the reader shows it, and a key pressed at that moment is never lost", async ({ page }) => {
  const one = doc(hub.others.Kite, "Product vision"), before = one.disk(), sent = writes(page);
  await start(page, one);
  // Nobody writes: the reader comes back with the new version.
  fs.writeFileSync(one.full, before + "Agent one.\n");
  await expect(page.locator(".toast")).toHaveText("This file changed on disk.");
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator(".review-waiting-card")).toBeVisible({ timeout: 45_000 });
  fs.writeFileSync(one.full, before);
  await expect(page.locator(".review-waiting-card")).toHaveCount(0, { timeout: 45_000 });
  // The first key comes at the same moment as the other version, faster than an eye can read the message.
  await start(page, one);
  await page.evaluate(() => {
    const area = document.querySelector("#docEditor"), seen = new MutationObserver(() => {
      if (![...document.querySelectorAll(".toast")].some((node) => node.textContent.includes("This file changed on disk."))) return;
      seen.disconnect();
      area.setSelectionRange(0, 0);
      document.execCommand("insertText", false, "Mine. ");
    });
    seen.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  fs.writeFileSync(one.full, before + "Agent two.\n");
  await expect(page.locator(".disk-notice")).toContainText("This file also changed on disk. Choose which version to keep before saving.");
  await page.waitForTimeout(1500);
  await expect(editor(page)).toBeFocused();
  await expect(editor(page)).toHaveValue("Mine. " + before);
  await expect(status(page)).toHaveText("Not saved");
  expect(one.disk()).toBe(before + "Agent two.\n");
  expect(sent).toEqual([]);
  await act(page, "reload").click();
  await dialog(page).getByRole("button", { name: "Reload from disk" }).click();
  await expect(editor(page)).toHaveValue(before + "Agent two.\n");
});

test("a tap on the text writes there; Saving, Saved, Done", async ({ page }, info) => {
  const one = doc(hub.others.Meridian, "Glossary"), before = one.disk(), sent = writes(page);
  await read(page, one);
  const line = page.locator("#docProse .markdown-line", { hasText: "The step runs" });
  if (info.project.name === "chromium-mobile") await line.tap({ position: { x: 3, y: 12 } }); else await line.click({ position: { x: 2, y: 12 } });
  await expect(editor(page)).toBeFocused();
  expect(await editor(page).evaluate((area) => area.selectionStart)).toBe(before.indexOf("The step runs"));
  await expect(page.locator(".doc-title")).toHaveText("Glossary");
  await expect(page.locator("#docProse")).toBeHidden();
  await expect(act(page, "undo")).toBeDisabled();
  await page.keyboard.type("Now: ");
  await expect(status(page)).toHaveText("Saving…");
  expect(one.disk()).toBe(before);
  await expect(status(page)).toHaveText("Saved");
  const after = before.replace("The step runs", "Now: The step runs");
  expect(one.disk()).toBe(after);
  expect(sent).toEqual([{ path: one.file, content: after, expectedContentHash: hash(before) }]);
  // The next save starts from the version the server has just confirmed.
  await page.keyboard.type("again, ");
  await act(page, "done").click();
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator("#docProse")).toContainText("Now: again, The step runs");
  await expect(page.locator(".doc-meta")).toContainText("Accepted version");
  await expect(page.locator(".review-waiting-card")).toHaveCount(0);
  expect(sent).toHaveLength(2);
  expect(sent[1].expectedContentHash).toBe(hash(after));
  await expect(page.locator('[data-act="edit"]').filter({ visible: true })).toBeFocused();
  // Nothing is left on this device once the server has the text.
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => /draft/.test(key)))).toEqual([]);
});

test("undo and redo, with the buttons and with the keys; Escape goes back to reading", async ({ page }, info) => {
  const one = doc(hub.others.Meridian, "Roadmap"), before = one.disk();
  await start(page, one);
  await type(page, "First.");
  await act(page, "undo").click();
  await expect(editor(page)).toHaveValue(before);
  await expect(editor(page)).toBeFocused();
  await act(page, "redo").click();
  await expect(editor(page)).toHaveValue(before + "First.");
  if (info.project.name !== "chromium-mobile") {
    await page.keyboard.press(mod + "+z");
    await expect(editor(page)).toHaveValue(before);
    await page.keyboard.press(mod + "+Shift+z");
    await expect(editor(page)).toHaveValue(before + "First.");
  }
  await page.keyboard.press("Escape");
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator("#docProse")).toContainText("First.");
  expect(one.disk()).toBe(before + "First.");
});

test("the keyboard alone: open, find, replace, save, leave", async ({ page }, info) => {
  desktopOnly(info);
  const one = doc(hub.others.Meridian, "Welcome"), before = one.disk();
  await read(page, one);
  await page.locator('[data-act="edit"]').filter({ visible: true }).focus();
  await page.keyboard.press("Enter");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.press(mod + "+f");
  const bar = page.locator(".markdown-editor-shell, #docContainer").locator("input:focus");
  await expect(bar).toHaveCount(1);
  await page.keyboard.type("30 seconds");
  // Escape closes the bar first, and the writing stays.
  await page.keyboard.press("Escape");
  await expect(editor(page)).toBeFocused();
  await toEnd(page);
  await page.keyboard.type("More");
  await page.keyboard.press(mod + "+s");
  await expect(status(page)).toHaveText("Saved");
  expect(one.disk()).toBe(before + "More");
  await page.keyboard.press("Escape");
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator('[data-act="edit"]').filter({ visible: true })).toBeFocused();
});

test("the letters under the eye are the letters that are written", async ({ page }, info) => {
  await start(page, { entry: hub.others.Orbit, file: "docs/engineering/reading-page.md" });
  const looks = await page.evaluate(() => ["#docEditor", "#docHighlighter"].map((id) => { const node = document.querySelector(id), s = getComputedStyle(node); return [s.fontSize, s.fontFamily, Math.round(node.getBoundingClientRect().width)]; }));
  expect(looks[0]).toEqual(looks[1]);
  // A click on the third word of a line in the middle of the document puts the caret there.
  const wanted = "The reader keeps", spot = await page.evaluate((text) => {
    const line = [...document.querySelectorAll("#docHighlighter .markdown-line")].filter((node) => node.textContent.startsWith(text))[9];
    line.scrollIntoView({ block: "center" });
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT), node = walker.nextNode(), range = document.createRange();
    range.setStart(node, 11); range.setEnd(node, 12);
    const box = range.getBoundingClientRect(), before = document.querySelector("#docEditor").value.split("\n").slice(0, Number(line.dataset.lineIndex)).join("\n").length + 1;
    return { x: box.left + 1, y: box.top + box.height / 2, offset: before + 11 };
  }, wanted);
  if (info.project.name === "chromium-mobile") await page.touchscreen.tap(spot.x, spot.y); else await page.mouse.click(spot.x, spot.y);
  await expect.poll(() => editor(page).evaluate((area) => area.selectionStart)).toBe(spot.offset);
  const caret = await page.locator("#markdownEditorCaret").boundingBox();
  expect(Math.abs(caret.x - spot.x)).toBeLessThan(4);
  expect(Math.abs(caret.y + caret.height / 2 - spot.y)).toBeLessThan(8);
});

test("a long Markdown text: a key draws its own line again, and the page stays what the full drawing gives", async ({ page }) => {
  const one = doc(hub.others.Pine, "Data model"), rows = [];
  for (let i = 0; i < 3000; i++) rows.push(i % 10 ? "Line " + i + " keeps **bold** words and a [link](welcome.md)." : "## Part " + i);
  await start(page, one);
  await editor(page).evaluate((area, long) => { area.value = long; area.dispatchEvent(new InputEvent("input", { inputType: "insertReplacementText" })); }, "# Data model\n\n" + rows.join("\n") + "\n");
  // Each line drawn at the start is marked: a line that loses its mark was drawn again.
  const mark = () => page.evaluate(() => { for (const line of document.querySelectorAll("#docHighlighter > *")) line.seen = true; });
  const fresh = () => page.evaluate(() => [...document.querySelectorAll("#docHighlighter > *")].filter((line) => !line.seen).length);
  const same = () => page.evaluate(async () => {
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const { name } = performance.getEntriesByType("resource").find((entry) => /\/juice\/texte\.js/.test(entry.name)), { engine } = await import(name);
    const full = document.createElement("div"), area = document.querySelector("#docEditor"), layer = document.querySelector("#docHighlighter").cloneNode(true);
    full.innerHTML = engine.renderMarkdownLines(area.value, { sourceFaithful: true });
    const row = area.value.slice(0, area.selectionStart).split("\n").length - 1, cursor = [...layer.querySelectorAll(".md-cursor")].map((line) => Number(line.dataset.lineIndex));
    for (const line of layer.querySelectorAll(".md-cursor")) line.classList.remove("md-cursor");
    // The outline gives each heading its name after the drawing.
    for (const line of layer.querySelectorAll("[data-heading-id]")) line.removeAttribute("data-heading-id");
    const other = [...layer.children].findIndex((line, i) => line.outerHTML !== full.children[i]?.outerHTML);
    return { text: other < 0 && layer.children.length === full.children.length ? true : [layer.children[other]?.outerHTML, full.children[other]?.outerHTML], cursor: cursor.length === 1 && cursor[0] === row };
  });
  const good = { text: true, cursor: true };
  await editor(page).evaluate((area) => { const at = area.value.indexOf("Line 1501 "); area.setSelectionRange(at, at); });
  // The long text is drawn at the next frame: the marks come after it.
  await expect.poll(same).toEqual(good);
  await mark();
  await page.keyboard.type("abc");
  expect(await same()).toEqual(good);
  expect(await fresh()).toBe(1);
  // The caret does not move with this key: the line drawn again still knows the cursor is on it.
  await page.keyboard.press("Delete");
  expect(await same()).toEqual(good);
  await mark();
  await page.keyboard.press("Enter");
  expect(await same()).toEqual(good);
  expect(await fresh()).toBeLessThan(3);
  // A fence turns every line after it into code, and its end turns them back.
  await page.keyboard.type("```");
  await page.keyboard.press("Enter");
  expect(await same()).toEqual(good);
  await page.keyboard.type("```");
  await page.keyboard.press("Enter");
  expect(await same()).toEqual(good);
  for (let i = 0; i < 4; i++) { await page.keyboard.press(mod + "+z"); expect(await same()).toEqual(good); }
  await page.keyboard.press(mod + "+a");
  await page.keyboard.type("# New");
  expect(await same()).toEqual(good);
});

test("the line being read stays in place, on the way in and on the way out", async ({ page }) => {
  await read(page, { entry: hub.others.Orbit, file: "docs/engineering/reading-page.md" });
  const at = (root) => page.evaluate((id) => { const edge = document.querySelector(".main-scroll").getBoundingClientRect().top, head = [...document.querySelectorAll(id + " .markdown-line")].find((node) => /Step 12$/.test(node.textContent)); return Math.round(head.getBoundingClientRect().top - edge); }, root);
  await page.evaluate(() => { [...document.querySelectorAll("#docProse h2")].find((node) => /Step 12$/.test(node.textContent)).scrollIntoView(); });
  await page.waitForTimeout(400);
  const before = await at("#docProse");
  await page.evaluate(() => [...document.querySelectorAll('[data-act="edit"]')].at(-1).click());
  await expect(editor(page)).toBeFocused();
  await expect.poll(async () => Math.abs(await at("#docHighlighter") - before)).toBeLessThan(40);
  await page.waitForTimeout(400);
  const inside = await at("#docHighlighter");
  await page.keyboard.press("Escape");
  await expect(editor(page)).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(Math.abs(await at("#docProse") - inside)).toBeLessThan(40);
});

test("the file is deleted on disk while someone writes: it does not come back without a choice", async ({ page }) => {
  allowed = [/404|409/];
  const one = doc(hub.others.Tide, "Glossary"), before = one.disk();
  await start(page, one);
  await type(page, "Written by me.\n");
  fs.unlinkSync(one.full);
  await expect(page.locator(".disk-notice")).toContainText("This file was deleted on disk. Keep your edits to write it again.", { timeout: 20_000 });
  await type(page, "And more.\n");
  await page.waitForTimeout(2500);
  expect(fs.existsSync(one.full)).toBe(false);
  await expect(status(page)).toHaveText("Not saved");
  await page.locator(".disk-notice").getByRole("button", { name: /Keep/ }).click();
  await expect(dialog(page)).toContainText("The file is written again with your text.");
  await dialog(page).getByRole("button", { name: "Keep my edits" }).click();
  await expect(status(page)).toHaveText("Saved");
  expect(one.disk()).toBe(before + "Written by me.\nAnd more.\n");
});

test("the file changes on disk while someone writes: nothing is written, and Compare joins the two", async ({ page }) => {
  allowed = [/409/];
  const one = doc(hub.others.Forma, "Welcome"), before = one.disk(), sent = writes(page);
  await start(page, one);
  const theirs = before.replace("# Welcome\n", "# Welcome\n\nWritten by an agent.\n");
  await page.keyboard.press("End");
  fs.writeFileSync(one.full, theirs);
  await type(page, "Written by me.\n");
  await expect(page.locator(".disk-notice")).toContainText("This file also changed on disk. Choose which version to keep before saving.");
  await expect(status(page)).toHaveText("Not saved");
  expect(one.disk()).toBe(theirs);
  // Done, more typing and time do not write over it.
  await act(page, "done").click();
  await expect(editor(page)).toHaveCount(1);
  await type(page, "And more.\n");
  await page.waitForTimeout(2500);
  expect(one.disk()).toBe(theirs);
  await act(page, "compare").click();
  await expect(dialog(page)).toContainText("Compare versions");
  await expect(dialog(page).getByRole("region", { name: "On disk" })).toContainText("Written by an agent.");
  await expect(dialog(page).getByRole("region", { name: "Your edits" })).toContainText("Written by me.");
  await page.keyboard.press("Escape");
  await expect(editor(page)).toHaveCount(1);
  await act(page, "compare").click();
  await dialog(page).getByRole("button", { name: "Use both" }).click();
  await expect(status(page)).toHaveText("Saved");
  expect(one.disk()).toBe(theirs + "Written by me.\nAnd more.\n");
  expect(sent.at(-1).expectedContentHash).toBe(hash(theirs));
  await expect(page.locator(".disk-notice")).toHaveCount(0);
});

test("Keep my edits and Reload from disk ask first; a third version is never written over", async ({ page }) => {
  allowed = [/409/];
  const one = doc(hub.others.Forma, "Glossary"), before = one.disk();
  await start(page, one);
  // The first letter goes first: an editor nobody has typed in closes when the file changes.
  await type(page, "M");
  fs.writeFileSync(one.full, before + "Agent 1.\n");
  await type(page, "ine.\n");
  await expect(page.locator(".disk-notice")).toBeVisible();
  // The version the human has seen is not the one on disk any more.
  await act(page, "mine").click();
  fs.writeFileSync(one.full, before + "Agent 2.\n");
  await dialog(page).getByRole("button", { name: "Keep my edits" }).click();
  await expect(page.locator(".disk-notice")).toBeVisible();
  await expect(status(page)).toHaveText("Not saved");
  expect(one.disk()).toBe(before + "Agent 2.\n");
  await act(page, "mine").click();
  await dialog(page).getByRole("button", { name: "Keep my edits" }).click();
  await expect(status(page)).toHaveText("Saved");
  expect(one.disk()).toBe(before + "Mine.\n");
  await type(page, "M");
  fs.writeFileSync(one.full, before + "Agent 3.\n");
  await type(page, "ine again.\n");
  await expect(page.locator(".disk-notice")).toBeVisible();
  await act(page, "reload").click();
  await dialog(page).getByRole("button", { name: "Reload from disk" }).click();
  await expect(editor(page)).toHaveValue(before + "Agent 3.\n");
  await expect(status(page)).toHaveText("Saved");
  expect(one.disk()).toBe(before + "Agent 3.\n");
});

test("nothing typed yet: a change on disk goes back to the reader", async ({ page }) => {
  const one = doc(hub.others.Forma, "Roadmap"), before = one.disk();
  await start(page, one);
  fs.writeFileSync(one.full, before + "An agent wrote this.\n");
  await socle(page, (m) => m.refreshHub());
  await expect(editor(page)).toHaveCount(0, { timeout: 45_000 });
  await expect(page.locator(".review-waiting-card")).toBeVisible({ timeout: 45_000 });
  await expect(page.locator("#docProse")).not.toContainText("An agent wrote this.");
});

test("two tabs on the same file: the second one is told, and loses nothing", async ({ page, context }) => {
  allowed = [/409/];
  const one = doc(hub.others.Harbor, "Welcome"), before = one.disk(), other = await context.newPage();
  watch(other);
  await start(page, one); await start(other, one);
  await type(page, "Tab one.\n");
  await type(other, "Tab two.\n");
  await expect(status(page)).toHaveText("Saved");
  await expect(other.locator(".disk-notice")).toBeVisible();
  expect(one.disk()).toBe(before + "Tab one.\n");
  await expect(editor(other)).toHaveValue(before + "Tab two.\n");
  await act(other, "compare").click();
  await dialog(other).locator("#compareMerged").fill(before + "Tab one.\nTab two.\n");
  await dialog(other).getByRole("button", { name: "Use both" }).click();
  await expect(status(other)).toHaveText("Saved");
  expect(one.disk()).toBe(before + "Tab one.\nTab two.\n");
  await other.close();
});

test("the Hub stops during a save, and comes back: the text is kept, then written once", async ({ page }) => {
  allowed = [/ERR_CONNECTION_REFUSED|ERR_EMPTY_RESPONSE|ERR_CONNECTION_RESET|ERR_INCOMPLETE|ERR_SOCKET|Could not connect|Connection terminated unexpectedly|network connection was lost|EventSource|403/];
  const one = doc(hub.others.Kite, "Welcome"), before = one.disk();
  await start(page, one);
  await type(page, "Typed while it stops.");
  await expect(status(page)).toHaveText("Saving…");
  await hub.stop();
  try {
    await expect(status(page)).toHaveText("Not saved · Retry", { timeout: 20_000 });
    await expect(status(page)).toHaveClass(/is-error/);
    await page.keyboard.type(" And after.");
    await act(page, "done").click();
    await expect(editor(page)).toHaveValue(before + "Typed while it stops. And after.");
    expect(one.disk()).toBe(before);
  } finally { await hub.start(); }
  // The page belongs to the Hub that stopped: it says so, and one click brings the text back in a new one.
  await expect(status(page)).toHaveText("Not saved · Reload", { timeout: 45_000 });
  expect(one.disk()).toBe(before);
  await act(page, "renew").click();
  await expect(editor(page)).toHaveValue(before + "Typed while it stops. And after.");
  await expect(status(page)).toHaveText("Saved");
  expect(one.disk()).toBe(before + "Typed while it stops. And after.");
});

test("a silence of the network is tried again without a click", async ({ page }) => {
  allowed = [/ERR_FAILED|ERR_CONNECTION|Failed to load resource|Load failed/];
  const one = doc(hub.others.Kite, "Glossary"), before = one.disk();
  await start(page, one);
  let cut = 2;
  await page.route("**/api/file/save-reviewed", (route) => cut-- > 0 ? route.abort("connectionfailed") : route.continue());
  await type(page, "Kept.");
  await expect(status(page)).toHaveText("Not saved · Retry");
  await expect(status(page)).toHaveText("Saved", { timeout: 20_000 });
  expect(one.disk()).toBe(before + "Kept.");
});

test("the answer of a save is lost: the text is ours, and it is not a conflict", async ({ page }) => {
  allowed = [/409|ERR_FAILED|ERR_CONNECTION|Failed to load resource|Load failed/];
  const one = doc(hub.others.Kite, "Roadmap"), before = one.disk(), sent = writes(page);
  await start(page, one);
  let lost = true;
  await page.route("**/api/file/save-reviewed", async (route) => {
    if (!lost) return route.continue();
    lost = false;
    await route.fetch();
    await route.abort("connectionfailed");
  });
  await type(page, "Written once.");
  await expect.poll(() => one.disk()).toBe(before + "Written once.");
  await page.keyboard.type(" Then more.");
  await expect(status(page)).toHaveText("Saved", { timeout: 20_000 });
  await expect(page.locator(".disk-notice")).toHaveCount(0);
  expect(one.disk()).toBe(before + "Written once. Then more.");
  expect(sent.length).toBeGreaterThan(1);
});

test("the server refuses: Not saved, Retry, and Done does not leave", async ({ page }) => {
  allowed = [/500/];
  const one = doc(hub.others.Kite, "Data model"), before = one.disk();
  await start(page, one);
  let refuse = true;
  await page.route("**/api/file/save-reviewed", (route) => refuse ? route.fulfill({ status: 500, json: { error: "The disk is full." } }) : route.continue());
  await type(page, "Refused.");
  await expect(status(page)).toHaveText("Not saved · Retry");
  await expect(page.locator(".toast")).toContainText("Not saved: The disk is full.");
  await page.keyboard.press("Escape");
  await expect(editor(page)).toHaveValue(before + "Refused.");
  refuse = false;
  await act(page, "retry").click();
  await expect(status(page)).toHaveText("Saved");
  expect(one.disk()).toBe(before + "Refused.");
});

test("another page opens at once: the last letters are written", async ({ page }) => {
  const one = doc(hub.others.Ledger, "Welcome"), before = one.disk();
  await start(page, one);
  await type(page, "Last letters.");
  await page.locator(".top-line .breadcrumb-link").nth(1).click();
  await expect(page.locator(".project-title")).toHaveText("Ledger");
  await expect.poll(() => one.disk()).toBe(before + "Last letters.");
  await page.goBack();
  await expect(page.locator("#docProse, #docHighlighter").filter({ visible: true })).toContainText("Last letters.");
});

test("a reload while the text waits for its save: the page that closes writes it", async ({ page }) => {
  const one = doc(hub.others["Sunday Studio"], "Glossary"), before = one.disk();
  await start(page, one);
  await type(page, "Not lost.");
  await expect(status(page)).toHaveText("Saving…");
  await page.reload();
  await expect.poll(() => one.disk()).toBe(before + "Not lost.");
  await expect(page.locator("#docProse, #docHighlighter").filter({ visible: true })).toContainText("Not lost.");
});

test("the tab closes while the text waits for its save: it is written", async ({ page, context }) => {
  const one = doc(hub.others["Sunday Studio"], "Glossary"), before = one.disk();
  await start(page, one);
  await type(page, "Closed tab.");
  await expect(status(page)).toHaveText("Saving…");
  await context.newPage();
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => one.disk()).toBe(before + "Closed tab.");
});

/** The last write of a page that closes does not leave: a machine that goes to sleep, a text too long for it. */
const noFarewell = (page) => page.addInitScript(() => { const send = window.fetch; window.fetch = (url, options) => options?.keepalive ? Promise.reject(new TypeError("Failed to fetch")) : send(url, options); });

test("a reload before the save: the text comes back, and is written", async ({ page }) => {
  await noFarewell(page);
  allowed = [/ERR_FAILED|ERR_CONNECTION|Failed to load resource|Load failed/];
  const one = doc(hub.others.Ledger, "Glossary"), before = one.disk();
  await start(page, one);
  await page.route("**/api/file/save-reviewed", (route) => route.abort("connectionfailed"));
  await type(page, "Not lost.");
  await expect(status(page)).toHaveText("Not saved · Retry");
  await page.reload();
  await expect(editor(page)).toHaveValue(before + "Not lost.");
  await expect(page.locator(".toast")).toContainText("Your unsaved text is back.");
  expect(one.disk()).toBe(before);
  await page.unroute("**/api/file/save-reviewed");
  await expect(status(page)).toHaveText("Saved");
  expect(one.disk()).toBe(before + "Not lost.");
});

test("a reload before the save, and the file changed meanwhile: the choice is asked", async ({ page }) => {
  allowed = [/409|ERR_FAILED|ERR_CONNECTION|Failed to load resource|Load failed/];
  const one = doc(hub.others.Ledger, "Roadmap"), before = one.disk();
  await start(page, one);
  await page.route("**/api/file/save-reviewed", (route) => route.abort("connectionfailed"));
  await type(page, "Mine.\n");
  await expect(status(page)).toHaveText("Not saved · Retry");
  fs.writeFileSync(one.full, before + "Theirs.\n");
  await page.reload();
  await expect(page.locator(".disk-notice")).toBeVisible();
  // Not before: the parts of the page are still on their way after the reload, and each one passes through the route.
  await page.unroute("**/api/file/save-reviewed");
  await expect(editor(page)).toHaveValue(before + "Mine.\n");
  expect(one.disk()).toBe(before + "Theirs.\n");
});

test("line ends of the file are kept", async ({ page }) => {
  const one = doc(hub.others.Pine, "Welcome"), text = one.disk().replace(/\n/g, "\r\n");
  fs.writeFileSync(one.full, text);
  // Accepted again by a save of the same text: the reader then opens it for writing.
  await read(page, one); // the page writes only once an answer has told it its project
  await socle(page, (m, { file, content, expectedContentHash, project }) => m.api("/api/file/save-reviewed", { method: "POST", body: { path: file, content, expectedContentHash }, project }), { file: one.file, content: text, expectedContentHash: hash(text), project: one.entry.id });
  await expect(async () => { await start(page, one); }).toPass({ timeout: 60_000 });
  await type(page, "Two\nlines");
  await expect(status(page)).toHaveText("Saved");
  expect(one.disk()).toBe(text + "Two\r\nlines");
});

test("a file that mixes two kinds of line ends: only the line that is written changes", async ({ page }) => {
  const one = doc(hub.others.Pine, "Welcome"), text = one.disk().replace(/\r\n/g, "\n").split("\n").map((line, i, all) => i === all.length - 1 ? line : line + (i % 2 ? "\n" : "\r\n")).join("");
  fs.writeFileSync(one.full, text);
  await read(page, one); // the page writes only once an answer has told it its project
  await socle(page, (m, { file, content, expectedContentHash, project }) => m.api("/api/file/save-reviewed", { method: "POST", body: { path: file, content, expectedContentHash }, project }), { file: one.file, content: text, expectedContentHash: hash(text), project: one.entry.id });
  await expect(async () => { await start(page, one); }).toPass({ timeout: 60_000 });
  await type(page, "Two\nlines");
  await expect(status(page)).toHaveText("Saved");
  expect(one.disk()).toBe(text + "Two\r\nlines");
});

test("what nobody may write here is not opened for writing", async ({ page }) => {
  for (const { entry, file } of [{ entry: hub.others.Orbit, file: "AGENTS.md" }, { entry: hub.atlas, file: "docs/engineering/offline-sync.md" }]) {
    await page.goto(hub.read(entry.id, file));
    const line = page.locator("#docProse p.markdown-line").first();
    await expect(line).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator('[data-act="edit"]')).toHaveCount(0);
    await line.click({ position: { x: 2, y: 8 } });
    await page.waitForTimeout(500);
    await expect(editor(page)).toHaveCount(0);
  }
});

test("between a phone and a wide window, Edit is in the menu", async ({ page }, info) => {
  desktopOnly(info);
  await page.setViewportSize({ width: 1000, height: 800 });
  const one = doc(hub.others.Meridian, "Glossary");
  await read(page, one);
  await expect(page.locator('[data-act="edit"]').filter({ visible: true })).toHaveCount(0);
  await more(page).click();
  await menuItem(page, "Edit document").click();
  await expect(editor(page)).toBeFocused();
  await expect(page.locator("#moreMenu")).toBeHidden();
  await act(page, "done").click();
  await expect(editor(page)).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await more(page).click();
  await expect(menuItem(page, "Context")).toBeVisible();
  await expect(menuItem(page, "Edit document")).toHaveCount(0);
});

test("the menu opened before the comparison is there offers Edit, and the editor opens when it comes", async ({ page }, info) => {
  desktopOnly(info);
  await page.setViewportSize({ width: 1000, height: 800 });
  const one = doc(hub.others.Meridian, "Glossary"), held = [];
  let open = false;
  await page.route("**/api/file/review-base**", (route) => { if (open) return route.continue(); held.push(route); });
  await read(page, one);
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await more(page).click();
  await menuItem(page, "Edit document").click();
  await expect(page.locator("#moreMenu")).toBeHidden();
  await expect(editor(page)).toHaveCount(0);
  open = true; for (const route of held.splice(0)) await route.continue().catch(() => {});
  await expect(editor(page)).toBeFocused();
  await expect(status(page)).toHaveText("Saved");
});

test("a link, a selection and a box are not a tap on the text", async ({ page }, info) => {
  desktopOnly(info);
  const one = { entry: hub.others.Orbit, file: "docs/engineering/reading-page.md" };
  await read(page, one);
  // Words are selected with the mouse, to copy them.
  const box = await page.locator("#docProse p.markdown-line", { hasText: "The reader keeps" }).first().boundingBox();
  await page.mouse.move(box.x + 4, box.y + 10); await page.mouse.down(); await page.mouse.move(box.x + 160, box.y + 10, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => String(getSelection()).length)).toBeGreaterThan(5);
  await expect(editor(page)).toHaveCount(0);
  await page.locator("#docProse a[href*='file=']").first().click({ timeout: 5000 });
  await expect.poll(() => new URL(page.url()).searchParams.get("file")).not.toBe(one.file);
  await page.waitForTimeout(600);
  await expect(editor(page)).toHaveCount(0);
});

test("Delete asks in a window, and deletes only the version on screen", async ({ page }) => {
  allowed = [/409/, /500/];
  // A scan of the project that runs in the Hub while the file goes away can fail on it; the page asks again. No other answer may fail.
  const failed = [];
  page.on("response", (response) => { if (response.status() === 500) failed.push(response.request().method() + " " + new URL(response.url()).pathname); });
  const one = doc(hub.others.Harbor, "Glossary"), before = one.disk();
  await read(page, one);
  await more(page).click(); await menuItem(page, /Delete/).click();
  await expect(dialog(page)).toContainText("Delete this file from disk?");
  await expect(dialog(page)).toContainText(one.file);
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  expect(one.disk()).toBe(before);
  await more(page).click(); await menuItem(page, /Delete/).click();
  await expect(dialog(page)).toBeVisible();
  fs.writeFileSync(one.full, before + "Changed meanwhile.\n");
  await dialog(page).getByRole("button", { name: "Delete file" }).click();
  await expect(dialog(page).locator(".ask-error")).not.toBeEmpty();
  expect(one.disk()).toBe(before + "Changed meanwhile.\n");
  await page.keyboard.press("Escape");
  fs.writeFileSync(one.full, before);
  await read(page, one);
  await more(page).click(); await menuItem(page, /Delete/).click();
  await dialog(page).getByRole("button", { name: "Delete file" }).click();
  await expect(page.locator(".toast")).toContainText("Deleted " + one.file);
  await expect(page.locator(".project-title")).toHaveText("Harbor");
  expect(fs.existsSync(one.full)).toBe(false);
  await expect(page.locator("#screen")).toContainText("Welcome", { timeout: 20_000 });
  await expect(page.locator("#screen")).not.toContainText("Glossary", { timeout: 20_000 });
  if (failed.length) console.log("scans failed while the file went away", failed);
  expect(failed.filter((one) => !/^GET \/api\/(docs\/navigation|context-hub(\/[\w-]+)?)$/.test(one))).toEqual([]);
});

const revert = async (page) => {
  await expect(async () => { await page.keyboard.press("Escape"); await more(page).click(); await expect(menuItem(page, "Changes since last commit")).toBeVisible({ timeout: 1000 }); }).toPass({ timeout: 20_000 });
  await menuItem(page, "Changes since last commit").click();
  await page.locator('[data-act="revert"]').filter({ visible: true }).click();
  await expect(dialog(page)).toContainText("Revert changes since last commit?");
  await dialog(page).getByRole("button", { name: "Revert", exact: true }).click();
};

test("Revert puts back the accepted version after a change by an agent", async ({ page }) => {
  const one = doc(hub.others.Northstar, "Welcome"), before = one.disk();
  fs.writeFileSync(one.full, before + "By an agent.\n");
  await page.goto(hub.read(one.entry.id, one.file));
  await revert(page);
  await expect(page.locator(".toast")).toHaveText("Reverted");
  await expect.poll(() => one.disk()).toBe(before);
});

test("Revert says so when there is nothing to put back", async ({ page }) => {
  const one = doc(hub.others.Northstar, "Glossary"), before = one.disk();
  await start(page, one);
  await type(page, "Not committed.");
  await act(page, "done").click();
  await expect(editor(page)).toHaveCount(0);
  await expect(page.locator("#docProse")).toContainText("Not committed.");
  // A save in Context Room is an acceptance: the server keeps this text, and the page does not claim the contrary.
  await revert(page);
  await expect(page.locator(".toast")).toHaveText("Nothing to revert: this text is the accepted version.");
  expect(one.disk()).toBe(before + "Not committed.");
});

test("touch and colours: large targets, no zoom on a field, readable", async ({ browser }, info) => {
  allowed = [/409/];
  const mobile = info.project.name === "chromium-mobile", one = doc(hub.others.Pine, "Glossary");
  for (const colorScheme of ["dark", "light"]) {
    const before = one.disk();
    const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1180, height: 820 }, hasTouch: true, isMobile: info.project.name !== "webkit-desktop", colorScheme }), page = await context.newPage();
    watch(page);
    await read(page, one);
    // Just after a save, the list of the Hub says for a moment that the document waits: no writing until it is known.
    await expect(page.locator(".review-waiting-card")).toHaveCount(0);
    await page.locator("#docProse .markdown-line", { hasText: "The step runs" }).tap();
    await expect(editor(page)).toBeFocused();
    const check = async (name) => {
      const small = await page.evaluate(() => [...document.querySelectorAll("a, button, input, textarea")].filter((node) => !node.closest(".markdown-line") && node.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((node) => {
        let { width, height } = node.getBoundingClientRect();
        for (const side of ["::before", "::after"]) { const s = getComputedStyle(node, side); if (s.position === "absolute" && s.content !== "none") { width = Math.max(width, parseFloat(s.width) || 0); height = Math.max(height, parseFloat(s.height) || 0); } }
        return { what: node.id || node.className, width: Math.round(width), height: Math.round(height), font: node.matches("input, textarea") ? parseFloat(getComputedStyle(node).fontSize) : 16 };
      }).filter((n) => n.width && (n.width < 40 || n.height < 40 || n.font < 16)));
      expect(small, name).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0);
      const { violations } = await new AxeBuilder({ page }).exclude({ fromShadowDom: [".cr-side", ".is-dimmed"] }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      expect(violations.map((v) => v.id + " " + v.nodes.map((n) => n.target).join(", ")), name + " " + colorScheme).toEqual([]);
    };
    await check("writing");
    fs.writeFileSync(one.full, before + "Agent " + colorScheme + ".\n");
    await type(page, "Mine.\n");
    await expect(page.locator(".disk-notice")).toBeVisible();
    await check("conflict");
    await act(page, "compare").tap();
    await expect(dialog(page)).toBeVisible();
    await page.waitForTimeout(300);
    await check("compare");
    await dialog(page).getByRole("button", { name: "Use mine" }).tap();
    await expect(status(page)).toHaveText("Saved");
    await context.close();
  }
});

test("text typed at once goes under the title, never in front of it", async ({ page }) => {
  const one = doc(hub.others.Tide, "Roadmap"), before = one.disk();
  await start(page, one);
  await page.keyboard.type("First words.");
  await expect.poll(() => one.disk(), { timeout: 15_000 }).toBe(before.replace(/^(# .*\n)/, "$1First words."));
  await expect(status(page)).toHaveText("Saved");
  await act(page, "done").click();
  await expect(page.locator(".doc-title, .md-h1, h1").filter({ visible: true }).first()).toHaveText("Roadmap");
});

test("@perf writing comes on demand, and stays small", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "measured once");
  const files = new Map(), weighing = [], one = doc(hub.others.Tide, "Welcome");
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (/\/ui\/app\.(mjs|css)$/.test(pathname)) files.set(pathname, Infinity);
    if (/\.(css|m?js)$/.test(pathname)) weighing.push(response.body().then((body) => files.set(pathname, zlib.brotliCompressSync(body).length)));
  });
  // Once the page is complete it loads the code of the other screens in advance, « Go to » first: that has its own limit (juice-vitesse).
  // It never begins here, so that everything that comes after the click is counted, and nothing else.
  await page.route("**/juice/goto.js*", () => {});
  await read(page, one);
  await page.waitForTimeout(500);
  await Promise.all(weighing);
  const reading = new Set(files.keys());
  expect([...reading].filter((name) => /edition|doc-editor|doc-save/.test(name))).toEqual([]);
  await page.locator('[data-act="edit"]').filter({ visible: true }).click();
  await expect(editor(page)).toBeFocused();
  await page.waitForTimeout(500);
  await Promise.all(weighing); // a file still being read is counted too
  // The click sound comes with the first button pressed on any screen: it is not part of writing.
  const added = [...files].filter(([name]) => !reading.has(name) && name !== "/assets/ui/sounds.mjs"), sum = (kind) => added.filter(([name]) => kind.test(name)).reduce((all, [, size]) => all + size, 0);
  console.log("juice writing sizes (brotli)", JSON.stringify(added));
  expect(sum(/\.css$/)).toBeLessThan(3_000);
  expect(sum(/js$/)).toBeLessThan(20_000);
});
