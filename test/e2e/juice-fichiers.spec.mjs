import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { recordAcceptedDocumentAsset } from "../../src/document_assets.mjs";
import { juiceHub } from "./juice-hub.mjs";
import { htmlFiles, png } from "./juice-html-pages.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });
// A route that still waits for the Hub when a test ends is not a fault of that test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {})); // a test can have closed its page

// The new page (/?ui=juice), every kind of file: a text is read and written, a picture, a PDF or a file without a preview is reviewed.
const PNG = png(10, 10);
const made = htmlFiles(""), WIDE = made["docs/pages/picture.png"], PDF = made["docs/pages/report.pdf"];
/** The same document, other bytes: a reader ignores what follows its end. */
const more = (bytes, n = 1) => Buffer.concat([bytes, Buffer.alloc(n, 10)]);
const DOCX = Buffer.from("PK\u0003\u0004 not a real document", "latin1"), SVG = (colour) => '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40" onload="top.hacked=1"><script>top.hacked = 1</script><rect width="80" height="40" fill="' + colour + '"/></svg>\n';
const NOTES = "Notes of the week\n\n\tone tab\tthen another\n<img src=x onerror=\"window.hacked=1\"> stays a text\n# not a title\n";
const LONG = "First line\n" + "word ".repeat(4000) + "\nLast line\n";
const BIG = Array.from({ length: 12_000 }, (_, i) => "Row " + (i + 1) + " of the export, with its value " + i * 7).join("\n") + "\n";
const TABS = "all:\r\n\tnode build.mjs\r\n\tnode test.mjs\r\n", JSON_TEXT = "{\n  \"name\": \"atlas\",\n  \"retries\": 3\n}\n", OLD = "Le café est prêt.\n";
const text = (files) => ({ before: files }), none = { before: {} };
const reviews = {
  Basil: { ...text({
    "docs/notes.txt": NOTES, "docs/data.json": JSON_TEXT, "docs/config.yaml": "name: atlas\nsteps:\n  - build\n", "docs/tool.js": "window.hacked = 1;\nexport const half = (n) => n / 2;\n", "docs/run.sh": "#!/bin/sh\necho ready\n",
    "docs/Makefile": "all:\n\techo done\n", "docs/long.txt": LONG, "docs/big.txt": BIG, "docs/flow.mmd": "flowchart LR\n  Draft --> Review\n  Review --> Done\n", "docs/broken.mmd": "flowchart LR\n  Draft --> --> ((\n", "docs/empty.txt": "", "docs/guide.md": "# Guide\n\nOne line.\n",
  }) },
  Thyme: { ...text({ "docs/notes.txt": NOTES, "docs/Makefile": TABS, "docs/data.json": JSON_TEXT, "docs/tool.js": "const one = 1;\n", "docs/big.txt": BIG, "docs/locked.txt": "Not here.\n", "docs/old.txt": Buffer.from(OLD, "latin1"), "docs/script.sh": "echo one\n" }), readOnly: ["docs/locked.txt"] },
  Clover: none, Fennel: none, Dill: none, Chive: none, Lovage: none, Anise: none, Borage: none, Sumac: none, Sesame: none, Savory: none, Caraway: none, Nutmeg: none, Mint: none,
  Yucca: { before: { "docs/start.md": "", "docs/other.md": "", "docs/full.md": "# Full\n" } },
};
let hub, R;
/** Accepted, then changed; "after" is null when the file is removed, "before" is null when it is new. */
const asset = (entry, file, before, after) => {
  if (before) { entry.put(file, before); recordAcceptedDocumentAsset(entry.folder, file, before); }
  if (after) entry.put(file, after); else fs.rmSync(entry.full(file));
};
test.beforeAll(async () => {
  test.setTimeout(300_000);
  hub = await juiceHub({ reviews }); R = hub.reviews;
  R.Basil.put("docs/pack.zip", Buffer.from("PK\u0005\u0006" + "\0".repeat(1996), "latin1"));
  R.Basil.put("docs/letters.woff2", made["docs/pages/look/plate one.woff2"]);
  R.Basil.put("docs/huge.txt", "x".repeat(760_000));
  asset(R.Basil, "docs/report.docx", DOCX, DOCX);
  asset(R.Clover, "docs/picture.png", WIDE, more(WIDE));
  asset(R.Fennel, "docs/picture.png", WIDE, PNG);
  asset(R.Dill, "docs/picture.png", WIDE, more(WIDE)); asset(R.Dill, "docs/report.pdf", PDF, more(PDF));
  asset(R.Chive, "docs/kept.png", WIDE, null); asset(R.Chive, "docs/picture.png", WIDE, null);
  asset(R.Lovage, "docs/picture.png", null, PNG); asset(R.Lovage, "docs/plan.pdf", null, PDF);
  asset(R.Anise, "docs/picture.png", WIDE, more(WIDE));
  asset(R.Borage, "docs/picture.png", WIDE, more(WIDE));
  asset(R.Sumac, "docs/report.docx", DOCX, more(DOCX)); asset(R.Sumac, "docs/broken.png", WIDE, Buffer.from("not a picture"));
  asset(R.Sesame, "docs/mark.svg", Buffer.from(SVG("teal")), Buffer.from(SVG("navy")));
  asset(R.Savory, "docs/picture.png", WIDE, more(WIDE)); R.Savory.put("docs/page.md", "# Page\n\nAn agent wrote it.\n");
  asset(R.Caraway, "docs/picture.png", WIDE, more(WIDE));
  asset(R.Nutmeg, "docs/picture.png", WIDE, more(WIDE)); asset(R.Nutmeg, "docs/report.pdf", PDF, more(PDF));
  asset(R.Mint, "docs/picture.png", WIDE, WIDE); fs.chmodSync(R.Mint.full("docs/picture.png"), 0o755);
  fs.symlinkSync("notes.txt", R.Thyme.full("docs/link.txt"));
});
test.afterAll(async () => { await hub?.close(); });

let problems, allowed;
const watch = (page) => {
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
};
test.beforeEach(async ({ page }) => { problems = []; allowed = []; watch(page); });
// The browser itself writes a line for each refusal a test asks for: that test names it, and nothing else is let through.
test.afterEach(async ({ page }) => {
  expect(problems.filter((line) => !/due to access control checks/.test(line) && !allowed.some((one) => one.test(line)))).toEqual([]);
  expect(await page.evaluate(() => window.hacked).catch(() => undefined)).toBeUndefined();
});

const mod = process.platform === "darwin" ? "Meta" : "Control";
const phone = (info) => info.project.name === "chromium-mobile";
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const bytesOf = (entry, file) => fs.readFileSync(entry.full(file));
const editor = (page) => page.locator("#docEditor");
const saved = (page) => page.locator(".save-status").filter({ visible: true });
const edits = (page, name) => page.locator('[data-act="edit-' + name + '"]').filter({ visible: true });
const act = (page, name) => page.locator('[data-act="' + name + '"]').filter({ visible: true }).first();
const status = (page) => page.locator(".review-status").filter({ visible: true });
const dialog = (page) => page.locator(".modal-window").filter({ visible: true }).first();
const boxes = (page) => page.locator(".diff-box");
const meta = (page) => page.locator(".doc-meta");
const plain = (page) => page.locator("#docProse .plain-text");
const read = async (page, entry, file) => { await page.goto(hub.read(entry.id, file)); await expect(page.locator(".doc-title, .missing-title, #screen h1").first()).toBeVisible({ timeout: 30_000 }); };
const review = async (page, entry, file) => { await page.goto(hub.read(entry.id, file, "&review=1")); await expect(act(page, "accept")).toBeEnabled({ timeout: 60_000 }); };
const write = async (page, entry, file) => {
  await read(page, entry, file);
  await act(page, "edit").click();
  await expect(editor(page)).toBeFocused();
  await expect(saved(page)).toHaveText("Saved");
};
const toEnd = (page) => editor(page).evaluate((area) => { area.focus({ preventScroll: true }); area.setSelectionRange(area.value.length, area.value.length); });
/** What the Hub says still waits. */
const waiting = async (page, entry) => { const { items = [] } = await (await page.request.get(hub.origin + "/api/context-hub")).json(); return items.filter((item) => item.projectId === entry.id && item.type === "local-asset").map((item) => item.assetPath).sort(); };
const waits = (page, entry, files) => expect.poll(() => waiting(page, entry), { timeout: 60_000 }).toEqual(files);
const decisions = (page) => { const all = []; page.on("request", (request) => { const name = new URL(request.url()).pathname; if (request.method() === "POST" && /save-reviewed|review-baseline|docqa\/|file\/revert/.test(name)) all.push({ name: name.split("/").pop(), ...request.postDataJSON() }); }); return all; };
const shot = async (page, info, name) => { if (process.env.CR_SHOTS && info.project.name !== "webkit-desktop") await page.screenshot({ path: path.join(process.env.CR_SHOTS, name + (phone(info) ? "-390" : "") + ".png") }); };
/** Large targets, no sideways scroll, and no fault for a screen reader. */
const sound = async (page, name, touch) => {
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0);
  if (touch) expect(await page.locator("#screen :is(a, button, input, textarea)").evaluateAll((all) => all.filter((node) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((node) => {
    let { width, height } = node.getBoundingClientRect();
    for (const side of ["::before", "::after"]) { const s = getComputedStyle(node, side); if (s.position === "absolute" && s.content !== "none") { width = Math.max(width, parseFloat(s.width) || 0); height = Math.max(height, parseFloat(s.height) || 0); } }
    return { what: node.outerHTML.slice(0, 90), width: Math.round(width), height: Math.round(height), font: node.matches("input, textarea") ? parseFloat(getComputedStyle(node).fontSize) : 16 };
  }).filter((n) => n.width && (n.width < 40 || n.height < 40 || n.font < 16))), name).toEqual([]);
  const { violations } = await new AxeBuilder({ page }).include("#screen").withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(violations.map((one) => one.id + " " + one.nodes.map((node) => node.target).join(" | ")), name).toEqual([]);
};

// ---------- Read ----------
for (const [file, words] of Object.entries({ "docs/notes.txt": "# not a title", "docs/data.json": '"retries": 3', "docs/config.yaml": "  - build", "docs/tool.js": "window.hacked = 1;", "docs/run.sh": "echo ready", "docs/Makefile": "\techo done" })) test("read " + file.slice(5) + ": the text as it is written", async ({ page }, info) => {
  await read(page, R.Basil, file);
  await expect(plain(page)).toContainText(words);
  expect(await plain(page).evaluate((node) => [...node.querySelectorAll(".plain-part")].map((part) => part.textContent).join("\n"))).toBe(R.Basil.disk(file).replace(/\n$/, ""));
  await expect(meta(page)).toContainText("Text");
  // Nothing in it becomes an element of the page.
  await expect(plain(page).locator(":not(.plain-part)")).toHaveCount(0);
  await expect(act(page, "edit")).toBeVisible();
  if (file.endsWith("notes.txt")) await shot(page, info, "lire-texte");
});

test("a very long line wraps, and a long file goes to its last line", async ({ page }) => {
  await read(page, R.Basil, "docs/long.txt");
  await expect(plain(page)).toContainText("Last line");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(await plain(page).evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await read(page, R.Basil, "docs/big.txt");
  await expect(page.locator(".plain-part")).toHaveCount(60);
  await page.locator(".plain-part").last().scrollIntoViewIfNeeded();
  await expect(page.locator(".plain-part").last()).toContainText("Row 12000 of the export");
});

test("a word is found in a text file", async ({ page }, info) => {
  test.skip(phone(info), "keyboard");
  await read(page, R.Basil, "docs/config.yaml");
  await expect(plain(page)).toBeVisible();
  await page.keyboard.press("/");
  await expect(page.locator("#findInput")).toBeFocused();
  await page.keyboard.type("build");
  await expect(page.locator(".find-count")).toHaveText("1 of 1");
});

test("an empty text file says so", async ({ page }) => {
  await read(page, R.Basil, "docs/empty.txt");
  await expect(page.locator(".doc-empty")).toHaveText("This file is empty.");
  await expect(page.locator(".template-row")).toHaveCount(0);
});

test("a diagram is drawn, and its source is one click away", async ({ page }, info) => {
  await read(page, R.Basil, "docs/flow.mmd");
  await expect(meta(page)).toContainText("Diagram");
  await expect(page.locator("#docProse .mermaid-render svg").first()).toBeVisible({ timeout: 30_000 });
  await shot(page, info, "lire-schema");
  await page.locator('.standalone [data-mermaid-view="split"]').click();
  await expect(page.locator(".standalone .mermaid-source")).toBeVisible();
  await expect(page.locator(".standalone .mermaid-source")).toContainText("Draft --> Review");
});

test("a diagram that cannot be drawn keeps its source", async ({ page }) => {
  allowed.push(/parse|syntax|mermaid/i);
  await read(page, R.Basil, "docs/broken.mmd");
  await expect(page.locator("#docProse")).toContainText("Draft --> -->", { timeout: 30_000 });
});

for (const [file, title, size] of [["docs/pack.zip", "No preview for this file", "2 KB"], ["docs/letters.woff2", "No preview for this file", "KB"], ["docs/report.docx", "No preview for this file", DOCX.length + " bytes"], ["docs/huge.txt", "This file is too big to open here", "760 KB"]]) test("no preview: " + file.slice(5) + " gives its size and its path", async ({ page, context, browserName }, info) => {
  allowed.push(/40[03]|413/);
  if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await read(page, R.Basil, file);
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  await expect(page.locator("#screen")).toContainText(size + ". Open it with its own app on your computer.");
  await expect(act(page, "edit")).toHaveCount(0);
  await act(page, "copy-full").click();
  if (browserName === "chromium") { await expect(page.locator("#toast, .toast").first()).toContainText("Path copied"); expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(R.Basil.full(file)); }
  // It waits for review as any new file: that screen says why it is not shown.
  if (file.endsWith("huge.txt")) { await page.goto(hub.read(R.Basil.id, file, "&review=1")); await expect(page.locator("#screen")).toContainText(/too large/i, { timeout: 30_000 }); }
  if (file.endsWith("docx")) { await shot(page, info, "sans-apercu"); await sound(page, "no preview", phone(info)); }
});

// ---------- Write ----------
test("write in a text: tabs, line ends and the last line stay as they are", async ({ page }, info) => {
  const file = "docs/Makefile", sent = decisions(page);
  await write(page, R.Thyme, file);
  await shot(page, info, "modifier-texte");
  expect(await editor(page).evaluate((area) => getComputedStyle(area).fontFamily)).toMatch(/mono/i);
  await toEnd(page);
  await page.keyboard.type("clean:");
  await page.keyboard.press("Enter");
  await expect(saved(page)).toHaveText("Saving…");
  await expect(saved(page)).toHaveText("Saved", { timeout: 15_000 });
  expect(R.Thyme.disk(file)).toBe(TABS + "clean:\r\n");
  expect(sent.find((one) => one.name === "save-reviewed")).toMatchObject({ path: file, expectedContentHash: hash(TABS) });
  await edits(page, "done").click();
  await expect(plain(page)).toContainText("clean:");
});

test("the letters under the eye are the letters that are written, in a long file too", async ({ page }) => {
  const file = "docs/big.txt";
  await write(page, R.Thyme, file);
  const layer = page.locator("#docHighlighter .markdown-line");
  await expect(layer).toHaveCount(12_001);
  await editor(page).evaluate((area) => { const at = area.value.indexOf("Row 6000 "); area.setSelectionRange(at, at); });
  await page.keyboard.type("New ");
  await page.keyboard.press("Enter");
  await expect(layer).toHaveCount(12_002);
  expect(await page.evaluate(() => { const area = document.querySelector("#docEditor"), lines = [...document.querySelectorAll("#docHighlighter .markdown-line")]; return lines.map((line) => line.textContent).join("\n") === area.value && lines.every((line, i) => Number(line.dataset.lineIndex) === i); })).toBe(true);
  await expect(saved(page)).toHaveText("Saved", { timeout: 20_000 });
  expect(R.Thyme.disk(file)).toBe(BIG.replace("Row 6000 ", "New \nRow 6000 "));
});

test("the keyboard alone: open, write, undo, save, leave", async ({ page }, info) => {
  test.skip(phone(info), "keyboard");
  const file = "docs/tool.js";
  await read(page, R.Thyme, file);
  await act(page, "edit").focus();
  await page.keyboard.press("Enter");
  await expect(editor(page)).toBeFocused();
  await toEnd(page);
  await page.keyboard.type("const two = 2;");
  await page.keyboard.press(mod + "+z");
  await expect(editor(page)).not.toHaveValue(/two = 2;/);
  await page.keyboard.press(mod + "+Shift+z");
  await expect(editor(page)).toHaveValue("const one = 1;\nconst two = 2;");
  await page.keyboard.press(mod + "+s");
  await expect(saved(page)).toHaveText("Saved");
  expect(R.Thyme.disk(file)).toBe("const one = 1;\nconst two = 2;");
  await page.keyboard.press("Escape");
  await expect(editor(page)).toHaveCount(0);
});

test("a text changed on disk while someone writes is not written over", async ({ page }) => {
  allowed.push(/409/);
  const file = "docs/script.sh";
  await write(page, R.Thyme, file);
  // Someone else writes the file just before the first save arrives.
  await page.route(/save-reviewed/, async (route) => { R.Thyme.put(file, "echo zero\necho one\n"); await route.continue(); }, { times: 1 });
  await toEnd(page);
  await page.keyboard.type("echo two\n");
  await expect(page.locator(".disk-notice")).toContainText("This file also changed on disk.", { timeout: 20_000 });
  expect(R.Thyme.disk(file)).toBe("echo zero\necho one\n");
  await edits(page, "compare").click();
  await dialog(page).getByRole("button", { name: "Use both" }).click();
  await expect(saved(page)).toHaveText("Saved");
  expect(R.Thyme.disk(file)).toBe("echo zero\necho one\necho two\n");
});

test("a JSON that is not finished waits, and nothing typed is lost", async ({ page }) => {
  allowed.push(/4\d\d/);
  const file = "docs/data.json";
  await write(page, R.Thyme, file);
  await editor(page).fill(JSON_TEXT.replace("3", "4"));
  await expect(saved(page)).toHaveText("Saved", { timeout: 15_000 });
  await expect.poll(() => R.Thyme.disk(file)).toBe(JSON_TEXT.replace("3", "4"));
});

test("read only, or in an old encoding: no writing, and the page says why", async ({ page }) => {
  await read(page, R.Thyme, "docs/locked.txt");
  await expect(meta(page)).toContainText("Read only");
  await expect(act(page, "edit")).toHaveCount(0);
  await plain(page).click();
  await expect(editor(page)).toHaveCount(0);
  await read(page, R.Thyme, "docs/old.txt");
  await expect(meta(page)).toContainText("Read only: some letters are in an old encoding");
  await expect(act(page, "edit")).toHaveCount(0);
  await plain(page).click();
  await expect(editor(page)).toHaveCount(0);
  expect(bytesOf(R.Thyme, "docs/old.txt").equals(Buffer.from(OLD, "latin1"))).toBe(true);
  await read(page, R.Thyme, "docs/link.txt");
  await expect(plain(page)).toContainText("# not a title");
  await expect(meta(page)).toContainText("Read only: this file is a link to another one");
  await expect(act(page, "edit")).toHaveCount(0);
});

// ---------- Review ----------
test("a picture is accepted, then Undo puts it back in review", async ({ page }, info) => {
  const entry = R.Clover, file = "docs/picture.png", sent = decisions(page);
  await waits(page, entry, [file]);
  await review(page, entry, file);
  await expect(boxes(page)).toHaveCount(2);
  await expect(boxes(page).first()).toContainText("Accepted");
  await expect(boxes(page).last()).toContainText("Proposed");
  await expect(boxes(page).locator("img")).toHaveCount(2);
  if (!phone(info)) await expect(page.locator(".change-count").filter({ visible: true }).first()).toHaveText("This file changed");
  await shot(page, info, "relire-image");
  await act(page, "accept").click();
  await expect(status(page)).toHaveText("You accepted this file.", { timeout: 20_000 });
  expect(sent.map((one) => one.name)).toEqual(["asset-decision"]);
  expect(sent[0]).toMatchObject({ path: file, decision: "accepted" });
  await waits(page, entry, []);
  await act(page, "undo").click();
  await dialog(page).getByRole("button", { name: "Undo acceptance" }).click();
  await expect(act(page, "accept")).toBeEnabled({ timeout: 30_000 });
  await expect(boxes(page)).toHaveCount(2);
  await expect(act(page, "undo")).toHaveCount(0);
  expect(bytesOf(entry, file).equals(more(WIDE))).toBe(true);
  await waits(page, entry, [file]);
});

test("a rejected picture goes back to its accepted version", async ({ page }) => {
  const entry = R.Fennel, file = "docs/picture.png";
  await review(page, entry, file);
  await act(page, "reject").click();
  await expect(status(page)).toHaveText("You rejected this file.", { timeout: 20_000 });
  expect(bytesOf(entry, file).equals(WIDE)).toBe(true);
  await expect(act(page, "undo")).toHaveCount(0);
  await waits(page, entry, []);
});

test("only the permissions changed: the page says it, and Reject gives them back", async ({ page }) => {
  const entry = R.Mint, file = "docs/picture.png", mode = () => fs.statSync(entry.full(file)).mode & 0o777;
  await review(page, entry, file);
  await expect(page.locator("#screen .diff-note")).toHaveText("Only the permissions of this file changed: 644 → 755.");
  await act(page, "reject").click();
  await expect(status(page)).toHaveText("You rejected this file.", { timeout: 20_000 });
  await waits(page, entry, []);
  expect(mode()).toBe(0o644);
});

test("Later keeps a picture in the queue, and the PDF after it is accepted", async ({ page }, info) => {
  const entry = R.Dill, sent = decisions(page);
  await waits(page, entry, ["docs/picture.png", "docs/report.pdf"]);
  await review(page, entry, "docs/picture.png");
  await expect(page.locator(".review-pos").filter({ visible: true }).first()).toHaveText("File 1 of 2", { timeout: 60_000 });
  await act(page, "later").click();
  await expect(page.locator(".md-path")).toContainText("report.pdf");
  await expect(boxes(page).locator("canvas").first()).toBeVisible({ timeout: 30_000 });
  await expect(boxes(page)).toHaveCount(2);
  await expect(act(page, "accept")).toBeEnabled({ timeout: 30_000 });
  await shot(page, info, "relire-pdf");
  await act(page, "accept").click();
  await expect(page.locator(".finished-h1")).toBeVisible({ timeout: 30_000 });
  expect(sent.map((one) => one.path)).toEqual(["docs/report.pdf"]);
  await waits(page, entry, ["docs/picture.png"]);
  expect(bytesOf(entry, "docs/picture.png").equals(more(WIDE))).toBe(true);
});

test("a removed picture: its removal is accepted, or it comes back", async ({ page }) => {
  const entry = R.Chive;
  await review(page, entry, "docs/kept.png");
  await expect(boxes(page).last()).toContainText("Document removed");
  await expect(boxes(page).first().locator("img")).toHaveCount(1);
  await act(page, "reject").click();
  await expect.poll(() => fs.existsSync(entry.full("docs/kept.png")), { timeout: 20_000 }).toBe(true);
  expect(bytesOf(entry, "docs/kept.png").equals(WIDE)).toBe(true);
  await review(page, entry, "docs/picture.png");
  await act(page, "accept").click();
  await waits(page, entry, []);
  expect(fs.existsSync(entry.full("docs/picture.png"))).toBe(false);
});

test("a new file: Reject asks first, and Accept keeps it", async ({ page }, info) => {
  // WebKit: pdf.js says it when the reader is closed while its worker starts. Nothing is lost.
  allowed.push(/Setting up fake worker/);
  const entry = R.Lovage, file = "docs/picture.png", sent = decisions(page);
  await review(page, entry, file);
  await expect(boxes(page).first()).toContainText("New document");
  await act(page, "reject").click();
  await expect(dialog(page)).toContainText("Reject removes it from the project.");
  await shot(page, info, "refuser-nouveau");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  expect(sent).toEqual([]);
  expect(fs.existsSync(entry.full(file))).toBe(true);
  await act(page, "reject").click();
  await dialog(page).getByRole("button", { name: "Remove file" }).click();
  await expect.poll(() => fs.existsSync(entry.full(file)), { timeout: 20_000 }).toBe(false);
  await review(page, entry, "docs/plan.pdf");
  await act(page, "accept").click();
  await waits(page, entry, []);
  expect(bytesOf(entry, "docs/plan.pdf").equals(PDF)).toBe(true);
});

test("the file changes while it is read: the decision is refused, and the new version is shown", async ({ page }) => {
  allowed.push(/409/);
  const entry = R.Anise, file = "docs/picture.png";
  // The page must learn it from the refusal, not from its own watch.
  await review(page, entry, file);
  await page.route(/asset-decision/, async (route) => { entry.put(file, PNG); await route.continue(); }, { times: 1 });
  await act(page, "accept").click();
  await expect(status(page)).toContainText("Not saved", { timeout: 20_000 });
  expect(bytesOf(entry, file).equals(PNG)).toBe(true);
  await expect.poll(() => boxes(page).last().locator("img").evaluate((image) => image.naturalWidth).catch(() => 0), { timeout: 30_000 }).toBe(10);
  await waits(page, entry, [file]);
  await expect(act(page, "accept")).toBeEnabled({ timeout: 30_000 });
  await act(page, "accept").click();
  await expect(status(page)).toHaveText("You accepted this file.", { timeout: 20_000 });
  await waits(page, entry, []);
});

test("two tabs: the second decision does not undo the first", async ({ page, context }) => {
  allowed.push(/409/);
  const entry = R.Borage, file = "docs/picture.png", other = await context.newPage();
  watch(other);
  await review(page, entry, file);
  await review(other, entry, file);
  await act(page, "accept").click();
  await expect(status(page)).toHaveText("You accepted this file.", { timeout: 20_000 });
  if (await act(other, "reject").isEnabled().catch(() => false)) await act(other, "reject").click({ timeout: 2000 }).catch(() => {});
  await other.waitForTimeout(1500);
  expect(bytesOf(entry, file).equals(more(WIDE))).toBe(true);
  await waits(page, entry, []);
  await other.close();
});

test("a file without a preview, and a picture that cannot be read, are decided by their size", async ({ page }, info) => {
  const entry = R.Sumac;
  await review(page, entry, "docs/report.docx");
  await expect(boxes(page).first()).toContainText(DOCX.length + " bytes. Integrated preview is not available for this format yet.");
  await expect(boxes(page).last()).toContainText(DOCX.length + 1 + " bytes.");
  await shot(page, info, "relire-sans-apercu");
  await act(page, "accept").click();
  await waits(page, entry, ["docs/broken.png"]);
  await review(page, entry, "docs/broken.png");
  await expect(boxes(page).last()).toContainText("13 bytes. This picture cannot be shown here.");
  await act(page, "reject").click();
  await waits(page, entry, []);
  expect(bytesOf(entry, "docs/broken.png").equals(WIDE)).toBe(true);
});

test("an SVG is only a picture: nothing in it runs", async ({ page }) => {
  const entry = R.Sesame, file = "docs/mark.svg";
  await review(page, entry, file);
  await expect(boxes(page).locator("img")).toHaveCount(2);
  await expect(boxes(page).locator("svg, script, iframe, object, embed")).toHaveCount(0);
  await act(page, "accept").click();
  await expect(status(page)).toHaveText("You accepted this file.", { timeout: 20_000 });
  expect(bytesOf(entry, file).toString()).toBe(SVG("navy"));
});

test("one series holds a picture and a text, from the project page, with the keys", async ({ page }, info) => {
  test.skip(phone(info), "keyboard");
  const entry = R.Savory;
  await waits(page, entry, ["docs/picture.png"]);
  await page.goto(hub.read(entry.id, "docs/picture.png"));
  await expect(page.locator(".review-bar")).toContainText("1 proposed change awaiting your review", { timeout: 60_000 });
  await page.getByRole("link", { name: "Enter review" }).filter({ visible: true }).first().click();
  const pos = page.locator(".review-pos").filter({ visible: true }).first();
  await expect(pos).toContainText("of 2", { timeout: 60_000 });
  for (let n = 0; n < 2; n++) {
    await expect(act(page, "accept")).toBeEnabled({ timeout: 30_000 });
    const at = await page.locator(".md-path").innerText();
    await page.locator("#main").focus();
    await page.keyboard.press("a");
    await expect.poll(async () => (await page.locator(".finished-h1").count()) || (await page.locator(".md-path").innerText().catch(() => at)) !== at, { timeout: 30_000 }).toBeTruthy();
  }
  await expect(page.locator(".finished-h1")).toHaveText("Review finished", { timeout: 30_000 });
  await waits(page, entry, []);
});

for (const theme of ["dark", "light"]) test("touch, contrast and names, " + theme, async ({ browser }, info) => {
  const context = await browser.newContext({ viewport: phone(info) ? { width: 390, height: 844 } : { width: 1180, height: 820 }, hasTouch: true, isMobile: info.project.name !== "webkit-desktop", colorScheme: theme }), page = await context.newPage();
  watch(page);
  await read(page, R.Basil, "docs/notes.txt");
  await expect(plain(page)).toBeVisible();
  await sound(page, "text", true);
  await write(page, R.Basil, "docs/config.yaml");
  await sound(page, "writing", true);
  await shot(page, info, "tactile-modifier-" + theme);
  await review(page, R.Nutmeg, "docs/picture.png");
  if (phone(info)) await expect(page.locator(".mobile-decision-bar")).toBeInViewport();
  await sound(page, "picture", true);
  await shot(page, info, "tactile-relire-" + theme);
  await review(page, R.Nutmeg, "docs/report.pdf");
  // The two versions are open at the same time.
  await expect(boxes(page).locator(".dv-canvas")).toHaveCount(2, { timeout: 30_000 });
  await expect(boxes(page).locator(".dv-error")).toHaveCount(0);
  await sound(page, "PDF", true);
  await shot(page, info, "tactile-relire-pdf-" + theme);
  await read(page, R.Yucca, "docs/other.md");
  await expect(page.locator(".template-row button").first()).toBeVisible({ timeout: 30_000 });
  await sound(page, "template", true);
  await context.close();
});

// ---------- Templates, and projects that cannot be read ----------
test("a template opens in the editor, and is saved as any text written there", async ({ page }, info) => {
  const entry = R.Yucca, file = "docs/start.md";
  await read(page, entry, file);
  await expect(page.locator(".doc-empty")).toHaveText("This document is empty.");
  const choices = page.getByRole("group", { name: "Template" }).getByRole("button");
  await expect(choices.first()).toBeVisible({ timeout: 30_000 });
  await expect(choices.filter({ hasText: "Blank" })).toHaveCount(0);
  await shot(page, info, "template");
  await page.getByRole("button", { name: "Agent instructions" }).click();
  await expect(page.locator("#docEditor")).toHaveValue(/^---\n[\s\S]*?\n---\n\n# Start\n[\s\S]*Summary/, { timeout: 20_000 });
  expect(entry.disk(file)).toBe("");
  await shot(page, info, "template-ouvert");
  await page.getByRole("button", { name: "Done" }).filter({ visible: true }).click();
  await expect(page.locator("#docProse")).toContainText("Summary", { timeout: 20_000 });
  expect(entry.disk(file)).toContain("# Start");
  await expect(page.locator(".template-row")).toHaveCount(0);
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.locator("#docProse")).toContainText("Summary");
  await expect(page.locator(".review-waiting-card, .review-bar")).toHaveCount(0);
  await read(page, entry, "docs/full.md");
  await expect(page.locator(".template-row")).toHaveCount(0);
});

test("a document that is no longer empty is not covered by a template", async ({ page }) => {
  allowed.push(/4\d\d|500/);
  const entry = R.Yucca, file = "docs/other.md";
  await read(page, entry, file);
  await expect(page.getByRole("button", { name: "Agent instructions" })).toBeVisible({ timeout: 30_000 });
  await page.route(/apply-template/, async (route) => { entry.put(file, "# Written by an agent\n"); await route.continue(); }, { times: 1 });
  await page.getByRole("button", { name: "Agent instructions" }).click();
  // The text of the agent is a change that waits: it is not replaced, and not accepted either.
  await expect(page.locator(".review-waiting-card")).toBeVisible({ timeout: 45_000 });
  await expect(page.locator(".template-row")).toHaveCount(0);
  expect(entry.disk(file)).toBe("# Written by an agent\n");
  entry.put(file, "");
});

/** The state of the Hub, with one project in a state that this machine does not have. */
const told = (page, id, change) => page.route(/\/api\/context-hub(\?|$)/, async (route) => {
  const answer = await route.fetch(), value = await answer.json(), project = value.projects?.find((one) => one.id === id);
  if (project) { Object.assign(project, change); for (const tree of project.worktrees || []) Object.assign(tree, change); }
  await route.fulfill({ response: answer, json: value });
});
test("a project that lives only in Shared says where its files are read", async ({ page }) => {
  const { id } = R.Caraway;
  await told(page, id, { mode: "shared", root: "" });
  await page.goto(hub.page(id));
  await expect(page.locator("#screen")).toContainText("This project is shared-only. Browse its files inside a proposal.", { timeout: 30_000 });
});
test("a file of a project that lives only in Shared is not looked for on this device", async ({ page }) => {
  const { id } = R.Caraway;
  await told(page, id, { mode: "shared", root: "" });
  await page.goto(hub.read(id, "docs/picture.png"));
  await expect(page.getByRole("heading", { name: "This project is shared-only" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#screen")).toContainText("Its files are read inside a proposal.");
});

test("a folder that cannot be read says what to do, and is never asked for", async ({ page }) => {
  const { id } = R.Caraway, asked = [];
  page.on("request", (request) => { if (/project-docs|\/api\/file/.test(request.url()) && request.url().includes(id)) asked.push(request.url()); });
  await told(page, id, { available: false, unavailableReason: "permission denied" });
  await page.goto(hub.page(id));
  await expect(page.locator(".notice-title")).toHaveText("Permission denied", { timeout: 30_000 });
  await expect(page.locator("#screen")).toContainText("Restore access to the project folder, then check again.");
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
  expect(asked).toEqual([]);
});

test("@perf a picture in review adds little, and the classic page is not loaded", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "measured once");
  const sizes = new Map(), other = [];
  page.on("response", async (response) => {
    const { pathname } = new URL(response.url());
    if (/\/ui\/app\.(mjs|css)$|\/vendor\//.test(pathname)) other.push(pathname);
    if (/\.(m?js|css)$/.test(pathname) && !sizes.has(pathname)) { const body = await response.body().catch(() => null); if (body) sizes.set(pathname, zlib.brotliCompressSync(body).length); }
  });
  await review(page, R.Nutmeg, "docs/picture.png");
  await page.waitForTimeout(500);
  const total = (kind) => [...sizes].filter(([name]) => kind.test(name)).reduce((sum, [, size]) => sum + size, 0);
  console.log("juice file sizes (brotli)", total(/js$/), total(/css$/), JSON.stringify([...sizes]));
  expect(other).toEqual([]);
  expect(total(/js$/)).toBeLessThan(85_000);
  expect(total(/css$/)).toBeLessThan(18_000);
});
