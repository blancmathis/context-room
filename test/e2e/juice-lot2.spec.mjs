import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { test, expect as quick } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { effectiveMemoryWebappSettings } from "../../src/context_room.mjs";
import { juiceHub } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });

// The start page and the full list of changes of the new page, with every decision they can take.
// Each decision is checked on the server or on the disk, then once more with a version that is no longer the right one.
let hub;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub({ decisions: true }); });
test.afterAll(async () => { await hub?.close(); });

let problems, conflicts;
const watch = (page) => {
  page.on("console", (message) => {
    if (!isFault(message)) return;
    // A refused decision writes a line, except in Firefox. WebKit writes the other one when a page leaves before a read ends.
    if (!/status of 409|due to access control checks/.test(message.text())) problems.push(message.text());
  });
  // The test says how many decisions it expects to be refused.
  page.on("response", (response) => { if (response.status() === 409) conflicts++; });
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("request", (request) => { if (!request.url().startsWith(hub.origin) && !/^(data|blob):/.test(request.url())) problems.push("outside: " + request.url()); });
};
test.beforeEach(({ page }) => { problems = []; conflicts = 0; watch(page); });
test.afterEach(() => { expect(problems).toEqual([]); });

const home = async (page) => { await page.goto(hub.origin + "/?hub=1"); await expect(page.locator("#fullReviewListLink")).toContainText("across"); };
const list = async (page) => { await page.goto(hub.list); await expect(page.locator("#selectBtn")).toBeVisible(); await expect(page.locator(".state-card, .waiting-card")).toHaveCount(0); };
const project = async (page, entry) => { await page.goto(hub.page(entry.id)); await expect(page.locator(".project-title")).toHaveText(entry.title); };
const row = (page, title) => page.locator(".review-item-row", { hasText: title }).first();
const group = (page, name) => page.locator(".review-group", { has: page.locator(".review-group-name", { hasText: name }) }).first();
const dialog = (page) => page.getByRole("dialog");
const ok = (page) => page.locator(".modal-backdrop [data-ok]");
const toast = (page) => page.locator("#toast");
const desktopOnly = (info) => test.skip(info.project.name === "chromium-mobile", "keyboard and mouse");
const file = (entry, doc) => path.join(entry.folder, hub.path(entry.title, doc));
/** What the server says, read again on each call. It follows a write by itself, or reads the projects again after thirty seconds. */
const FOLLOW = { timeout: 60_000 };
// On a busy machine the server takes more than twelve seconds for a decision.
const expect = quick.configure({ timeout: 30_000 });
const state = (page) => page.evaluate(async () => (await fetch("/api/context-hub")).json());
const waiting = async (page, entry) => (await state(page)).projects.find((p) => p.id === entry.id).localReviewCount;
const paths = async (page, entry) => (await state(page)).projects.find((p) => p.id === entry.id).localReviews.map((r) => r.path);
/** A decision taken elsewhere, then a click before this page knows it. */
const meanwhile = (page, url, body, selector) => page.evaluate(async ([url, body, selector]) => {
  const at = (await fetch("/api/context-hub/review-history?limit=20")).headers.get("x-context-room-project");
  const answer = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-context-room-project": at, "x-context-room-owner-nonce": window.state.ownerMutationNonce }, body: JSON.stringify(body) });
  if (selector) document.querySelector(selector).click();
  return answer.status;
}, [url, body, selector]);
const agree = (page) => dialog(page).getByRole("checkbox").click();
const refused = async (page, text) => {
  await ok(page).click();
  await expect(page.locator(".ask-error")).toContainText(text);
  await expect(ok(page)).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
};
const select = async (page, ...titles) => { await page.locator("#selectBtn").click(); for (const title of titles) await row(page, title).click(); await expect(page.locator(".select-count")).toHaveText(titles.length + " selected"); };

for (const [name, open] of [["start page", "/?hub=1"], ["full list", ""]]) test("a project that could not be read is named, and Check again reads it once more: " + name, async ({ page }) => {
  let broken = true, asked = 0;
  await page.route((url) => url.pathname === "/api/context-hub", async (route) => {
    const response = await route.fetch(), value = await response.json(), kite = value.projects.find((one) => one.id === hub.others.Kite.id);
    if (broken) Object.assign(kite, { localReviewCount: null, localReviewError: "The folder did not answer." });
    await route.fulfill({ response, json: value });
  });
  page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/api/context-hub/refresh")) asked++; });
  await page.goto(open ? hub.origin + open : hub.list);
  const notice = page.locator(".notice", { hasText: "This list may be incomplete" });
  await expect(notice).toContainText(hub.others.Kite.title + " could not be checked.");
  await notice.getByRole("button", { name: "Check again" }).click();
  await expect(toast(page)).toHaveText("Still not complete");
  broken = false;
  await notice.getByRole("button", { name: "Check again" }).click();
  await expect(toast(page)).toHaveText("The list is complete");
  await expect(notice).toHaveCount(0);
  expect(asked).toBe(2);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("the start page shows what waits, and leads to it", async ({ page }, info) => {
  await page.addInitScript((recent) => localStorage.setItem("context-room-goto-recent", JSON.stringify(recent)), [{ projectId: hub.atlas.id, path: "docs/gone.md", at: Date.now() }, { projectId: hub.atlas.id, path: hub.path("Atlas", "Glossary"), at: Date.now() - 3_600_000 }]);
  await home(page);
  await expect(page.locator(".resume-title")).toHaveText("Glossary");
  const last = new URL(await page.locator(".resume-card").getAttribute("href"), hub.origin).searchParams;
  expect([last.get("ui"), last.get("view"), last.get("file")]).toEqual([null, "file", hub.path("Atlas", "Glossary")]);
  await expect(page.locator(".proposal-row, .proposal-block .review-group > *")).not.toHaveCount(0);
  await expect(page.locator("#screen")).toContainText("Rewrite the sync guide");
  const north = group(page, "Northstar"), enter = new URL(await north.locator(".enter-review-btn").getAttribute("href"), hub.origin);
  expect([enter.searchParams.get("ui"), enter.searchParams.get("view"), enter.searchParams.get("review")]).toEqual([null, "file", "1"]);
  if (info.project.name === "chromium-mobile") {
    await expect(north.locator(".review-item-row")).toHaveCount(0);
    await north.locator("button.review-group-left").tap();
    await expect(page.locator(".mobile-projects-block")).toHaveCount(2);
    await page.getByRole("button", { name: /^Show all \d+ projects$/ }).tap();
    await expect(page.locator(".mobile-project-row", { hasText: "Ferry" })).toContainText(/identity to confirm/i);
  }
  await expect(north.locator(".review-item-row")).toHaveCount(3);
  await north.getByRole("button", { name: "Show all 6" }).click();
  await expect(north.locator(".review-item-row")).toHaveCount(6);
  await page.locator("#fullReviewListLink").click();
  await expect(page.locator(".queue-title")).toHaveText("Awaiting review");
  expect(new URL(page.url()).searchParams.get("view")).toBe("changes");
  await page.goBack();
  await expect(page.locator("#fullReviewListLink")).toBeVisible();
});

test("something changes on the disk: the start page keeps what it shows until the new lists are here", async ({ page }) => {
  await page.addInitScript((recent) => localStorage.setItem("context-room-goto-recent", JSON.stringify(recent)), [{ projectId: hub.atlas.id, path: "docs/gone.md", at: Date.now() }, { projectId: hub.atlas.id, path: hub.path("Atlas", "Glossary"), at: Date.now() - 3_600_000 }]);
  let reads = 0, events = 0, held = null, change, answer;
  const changed = new Promise((resolve) => { change = resolve; });
  await page.route("**/api/context-hub/project-docs?*", async (route) => { if (route.request().url().includes(hub.atlas.id)) { reads += 1; await held; } await route.continue(); });
  await page.route("**/api/runtime-events?*", async (route) => {
    if (events++) return;
    await changed;
    await route.fulfill({ contentType: "text/event-stream", body: 'event: ready\ndata: {"cursor":1,"instanceId":"one"}\n\nevent: runtime\ndata: {"cursor":2,"type":"files-changed"}\n\n' });
  });
  await home(page);
  await expect(page.locator(".resume-title")).toHaveText("Glossary");
  const card = await page.locator(".resume-card").getAttribute("href"), before = reads;
  held = new Promise((resolve) => { answer = resolve; });
  change();
  await expect.poll(() => reads).toBeGreaterThan(before);
  await expect(page.locator(".resume-card")).toHaveAttribute("href", card);
  answer();
  await expect(page.locator(".resume-card")).toHaveAttribute("href", card);
});

test("the list is worked with the keyboard", async ({ page }, info) => {
  desktopOnly(info);
  await list(page);
  await page.locator("#selectBtn").press("Enter");
  await expect(page.locator(".select-x")).toBeFocused();
  await expect(page.locator(".select-right button").last()).toBeDisabled();
  await row(page, "Data model").press("Space");
  await expect(row(page, "Data model")).toBeFocused();
  await expect(row(page, "Data model")).toHaveAttribute("aria-checked", "true");
  await expect(group(page, "Northstar").locator(".review-group-left")).toHaveAttribute("aria-checked", "mixed");
  await group(page, "Northstar").locator(".review-group-left").press("Space");
  await expect(page.locator(".select-count")).toHaveText("6 selected");
  await page.locator(".select-right button", { hasText: "Accept 6" }).press("Enter");
  await expect(dialog(page).getByRole("checkbox")).toBeFocused();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.locator("#searchInput")).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.locator(".select-right button", { hasText: "Accept 6" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#selectBtn")).toBeFocused();
  await expect(page.locator("#selectBar")).toHaveCount(0);
  await row(page, "Glossary").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Select" }).click();
  await expect(page.locator(".select-count")).toHaveText("1 selected");
  await page.keyboard.press("Escape");
  const fold = group(page, "Northstar").locator(".review-group-left");
  await fold.press("Enter");
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await fold.press("Enter");
});

test("accept a batch, then undo one acceptance", async ({ page }) => {
  await list(page);
  await page.locator("#selectBtn").click();
  await group(page, "Field Notes").locator(".review-group-left").click();
  await page.getByRole("button", { name: "Accept 2" }).click();
  await expect(ok(page)).toBeDisabled();
  await agree(page);
  await ok(page).click();
  await expect(toast(page)).toHaveText("2 changes accepted");
  await expect(group(page, "Field Notes")).toHaveCount(0);
  await expect.poll(() => waiting(page, hub.notes), FOLLOW).toBe(0);
  for (const again of [false, true]) {
    await page.locator("[data-act=options]").click();
    await page.getByRole("menuitem", { name: "Recent decisions" }).click();
    await dialog(page).getByRole("button", { name: "Undo: " + hub.path("Field Notes", again ? "Research consent" : "Interview guide") }).click();
    if (again) {
      const { receipts } = await page.evaluate(async () => (await fetch("/api/context-hub/review-history?limit=20")).json());
      const receipt = receipts.find((r) => r.path === hub.path("Field Notes", "Research consent") && r.undo.available);
      expect(await meanwhile(page, "/api/context-hub/review-undo", { projectId: receipt.projectId, receiptId: receipt.id, requestId: crypto.randomUUID() })).toBe(200);
      await ok(page).click();
      await expect(page.locator(".ask-error")).toContainText("can no longer be undone");
      await expect(ok(page)).toBeDisabled();
      expect(conflicts).toBe(1);
    } else {
      await ok(page).click();
      await expect(toast(page)).toContainText("is back in review");
      await expect.poll(() => paths(page, hub.notes), FOLLOW).toEqual([hub.path("Field Notes", "Interview guide")]);
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
    }
  }
});

test("a version that changed meanwhile is never accepted, rejected or snoozed", async ({ page }) => {
  test.setTimeout(240_000);
  const doc = "Retry rules", target = file(hub.atlas, doc);
  let version = 0;
  for (const [button, text] of [["Accept 1", "Nothing was accepted."], ["Reject 1", "Nothing was rejected."], ["Snooze…", "Nothing was snoozed."]]) {
    await list(page);
    await select(page, doc);
    await page.locator("#selectBar").getByRole("button", { name: button }).click();
    if (button !== "Snooze…") await agree(page);
    fs.appendFileSync(target, "\nVersion " + ++version + " written meanwhile.\n");
    await refused(page, text);
    expect(await paths(page, hub.atlas)).toContain(hub.path("Atlas", doc));
    expect(fs.readFileSync(target, "utf8")).toContain("Version " + version);
    await expect(row(page, doc)).toContainText("Changed since selected", FOLLOW);
    await expect(page.locator(".select-count")).toHaveText("0 selected");
  }
  expect(Object.keys((await state(page)).attention.snoozes)).toHaveLength(0);
  expect(conflicts).toBe(3);
  // Two changes: the server gives a challenge first, and it holds for these two versions only.
  await list(page);
  await select(page, doc, "Release checklist");
  await page.getByRole("button", { name: "Reject 2" }).click();
  await agree(page);
  fs.appendFileSync(target, "\nOne more.\n");
  await refused(page, /Nothing was rejected|select again/);
  expect(fs.readFileSync(file(hub.atlas, "Release checklist"), "utf8")).toContain("twice as long");
});

test("reject one change, then two together", async ({ page }) => {
  await list(page);
  await select(page, "How a change travels");
  await page.getByRole("button", { name: "Reject 1" }).click();
  await agree(page);
  await ok(page).click();
  await expect(toast(page)).toHaveText("1 change rejected");
  expect(fs.readFileSync(file(hub.atlas, "How a change travels"), "utf8")).not.toContain("twice as long");
  await select(page, "Release checklist", "How offline sync works");
  await page.getByRole("button", { name: "Reject 2" }).click();
  await agree(page);
  await ok(page).click();
  await expect(toast(page)).toHaveText("2 changes rejected");
  for (const doc of ["Release checklist", "How offline sync works"]) expect(fs.readFileSync(file(hub.atlas, doc), "utf8")).not.toContain("twice as long");
  await expect.poll(() => paths(page, hub.atlas), FOLLOW).toEqual([hub.path("Atlas", "Retry rules")]);
});

test("a proposal is never accepted from the list", async ({ page }) => {
  await list(page);
  await select(page, "Rewrite the sync guide");
  await page.getByRole("button", { name: "Accept 1" }).click();
  await expect(dialog(page)).toContainText("Open a proposal to accept it");
  await expect(ok(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("snooze until tomorrow, then return now", async ({ page }) => {
  await list(page);
  const glossary = group(page, "Compass").locator(".review-item-row", { hasText: "Glossary" });
  await page.locator("#selectBtn").click();
  await glossary.click();
  await page.getByRole("button", { name: "Snooze…" }).click();
  await expect(dialog(page).getByRole("radio", { name: "1 day" })).toBeFocused();
  await ok(page).click();
  await expect(toast(page)).toHaveText("1 change comes back tomorrow");
  await expect(glossary).toHaveCount(0);
  const { snoozes } = (await state(page)).attention, [id] = Object.keys(snoozes);
  expect(Object.keys(snoozes)).toHaveLength(1);
  expect(Math.abs(Date.parse(snoozes[id].until) - Date.now() - 86_400_000)).toBeLessThan(120_000);
  await page.locator("#snoozedLink").click();
  await expect(dialog(page)).toContainText("comes back tomorrow");
  // Another window changes the list first: this one says so, and nothing is lost.
  const key = await page.evaluate(async (id) => { const p = (await (await fetch("/api/context-hub")).json()).projects.find((x) => x.id === id); return p.projectKey || p.id; }, hub.others.Kite.id);
  expect(await meanwhile(page, "/api/context-hub/hidden-projects", { projectKeys: [key], hidden: true }, ".modal-backdrop [data-id]")).toBe(200);
  await expect(toast(page)).toContainText("changed in another window");
  expect(conflicts).toBe(1);
  expect(Object.keys((await state(page)).attention.snoozes)).toEqual([id]);
  await dialog(page).getByRole("button", { name: /Return now/ }).click();
  await expect(dialog(page)).toContainText("Nothing is snoozed.");
  expect((await state(page)).attention.snoozes).toEqual({});
  await page.keyboard.press("Escape");
  await expect(glossary).toBeVisible();
});

test("files removed together are confirmed together", async ({ page }) => {
  test.setTimeout(150_000);
  await list(page);
  const set = page.locator("[data-set]");
  await set.click();
  await expect(page.locator(".set-line")).toHaveCount(4);
  const guarded = page.locator(".set-line", { hasText: "system-prompt" });
  await expect(guarded).toContainText("Protected");
  await expect(guarded.getByRole("checkbox")).toHaveAttribute("aria-checked", "false");
  await page.locator("#confirmRemoved").click();
  await agree(page);
  const back = path.join(hub.quarry.folder, "docs/notes/old-budget.md");
  fs.writeFileSync(back, "# Old budget\n\nIt came back.\n");
  await refused(page, "Nothing was confirmed");
  expect(conflicts).toBe(1);
  fs.rmSync(back);
  await list(page);
  await page.locator("[data-set]").click();
  await expect(page.locator("#confirmRemoved")).toHaveText("Confirm 3 removals");
  await page.locator("#confirmRemoved").click();
  await agree(page);
  await ok(page).click();
  await expect(toast(page)).toHaveText("3 removals confirmed");
  await expect.poll(() => paths(page, hub.quarry), FOLLOW).toEqual(["docs/notes/system-prompt.md"]);
});

test("a path an agent took out of review is put back, or stays out", async ({ page }) => {
  await list(page);
  const notice = page.locator(".notice", { hasText: "meeting-notes.md" }), removals = async () => (await state(page)).projects.find((p) => p.id === hub.willow.id).worktrees.flatMap((tree) => tree.watchRemovals || []);
  await expect.poll(async () => (await removals()).length, FOLLOW).toBe(2);
  const [first, second] = await removals();
  await expect(notice).toContainText("1 change still waits.");
  const other = [first, second].find((r) => r.path.includes("reading-list"));
  expect(await meanwhile(page, "/api/context-hub/watch-removal", { projectId: hub.willow.id, id: other.id, action: "dismiss" }, "[data-key='keep " + other.id + "']")).toBe(200);
  await expect(toast(page)).toHaveText("Already decided in another window.");
  expect(conflicts).toBe(1);
  await project(page, hub.willow);
  await page.locator(".notice-card", { hasText: "Meeting notes" }).getByRole("button", { name: "Restore" }).click();
  await expect(toast(page)).toContainText("is under review again");
  await expect(page.locator(".notice-card")).toHaveCount(0);
  expect((await removals()).filter((r) => r.waiting !== false)).toHaveLength(0);
  const { watchAllow } = effectiveMemoryWebappSettings(hub.willow.folder, { readOnly: true });
  expect(watchAllow).toContain("docs/journal/meeting-notes.md");
  expect(watchAllow).not.toContain("docs/journal/reading-list.md");
});

test("trust reads its list on the click only, and can be undone", async ({ page }) => {
  const asked = [];
  page.on("request", (request) => { if (request.url().includes("trust-current")) asked.push(request.method()); });
  await project(page, hub.beacon);
  const button = page.locator("[data-act=trust]");
  await expect(button).toBeVisible();
  await page.waitForTimeout(800);
  expect(asked).toEqual([]);
  await button.click();
  await expect(dialog(page).locator(".trust-item")).toHaveCount(3);
  await agree(page);
  fs.appendFileSync(file(hub.beacon, "Range"), "\nChanged meanwhile.\n");
  await refused(page, "Nothing was trusted.");
  await expect.poll(() => waiting(page, hub.beacon), FOLLOW).toBe(3);
  await button.click();
  await agree(page);
  await ok(page).click();
  await expect(toast(page)).toHaveText("Trusted 3 files in Beacon");
  await expect.poll(() => waiting(page, hub.beacon), FOLLOW).toBe(0);
  await page.locator(".notice-card", { hasText: "Trusted 3 files." }).getByRole("button", { name: "Undo" }).click();
  await ok(page).click();
  await expect(toast(page)).toContainText("Trust undone");
  await expect(button).toBeVisible();
  await expect.poll(() => waiting(page, hub.beacon), FOLLOW).toBe(3);
  expect(conflicts).toBe(1);
});

test("only the owner says that a disk is the same one", async ({ page, context }) => {
  const other = await context.newPage();
  watch(other);
  for (const one of [other, page]) {
    await project(one, hub.ferry);
    await one.getByRole("button", { name: "Confirm location…" }).click();
    await expect(dialog(one)).toContainText(hub.ferry.folder);
    await agree(one);
  }
  await ok(page).click();
  await expect(toast(page)).toHaveText("Ferry location confirmed", FOLLOW);
  await expect(page.locator(".doc-row").first()).toBeVisible();
  expect((await state(page)).projects.find((p) => p.id === hub.ferry.id).available).toBe(true);
  await ok(other).click();
  await expect(other.locator(".ask-error")).not.toBeEmpty();
  await expect(ok(other)).toBeDisabled();
  expect(conflicts).toBe(1);
  await other.close();
});

test("a project whose folder is gone can be hidden, and put back", async ({ page }) => {
  const { folder, id } = hub.others.Pine, hidden = async () => { const { projects, attention } = await state(page), p = projects.find((x) => x.id === id); return (attention.hiddenProjects || []).includes(p.projectKey || p.id); };
  fs.renameSync(folder, folder + "-away");
  try {
    await page.goto(hub.page(id));
    await expect(page.locator(".notice-title")).toHaveText("Folder not found", FOLLOW);
    await page.getByRole("button", { name: "Hide project" }).click();
    await expect(toast(page)).toContainText("Pine is hidden from the Projects list");
    expect(await hidden()).toBe(true);
    await expect(page.getByRole("button", { name: "Hide project" })).toHaveCount(0);
  } finally { fs.renameSync(folder + "-away", folder); }
  await page.locator("[data-act=again]").click();
  await expect(page.locator(".doc-row").first()).toBeVisible();
  await page.locator("#manageBtn").click();
  await page.getByRole("menuitem", { name: "Put back in the Projects list" }).click();
  await expect(toast(page)).toContainText("is back in the Projects list");
  expect(await hidden()).toBe(false);
});

test("older changes are cleaned up after a look at the list", async ({ page, context }) => {
  const other = await context.newPage();
  watch(other);
  for (const one of [other, page]) {
    await list(one);
    await one.locator("[data-act=options]").click();
    await one.getByRole("menuitem", { name: /Clean up/ }).click();
    await expect(dialog(one)).toContainText("Prune the harvest page");
    await ok(one).click();
    await agree(one);
  }
  await ok(page).click();
  await expect(toast(page)).toHaveText("1 older change rejected");
  expect((await state(page)).items.filter((i) => i.title === "Prune the harvest page" && i.reviewStatus === "submitted")).toEqual([]);
  await ok(other).click();
  await expect(other.locator(".ask-error")).toContainText("not the same any more");
  await expect(ok(other)).toBeDisabled();
  // The server says 409 to an old revision of this list.
  expect(conflicts).toBe(1);
  await other.close();
  await expect(dialog(page)).toContainText("No change is that old.");
  const policy = () => page.evaluate(async () => (await (await fetch("/api/review-cleanup")).json()).policy);
  for (const enabled of [true, false]) {
    await dialog(page).getByRole("switch").click();
    await expect(dialog(page).getByRole("switch")).toHaveAttribute("aria-checked", String(enabled));
    expect((await policy()).enabled).toBe(enabled);
  }
});

test("a long project name keeps its place, and the buttons stay on the screen", async ({ page }, info) => {
  test.skip(info.project.name === "chromium-mobile", "windows of a computer and of a tablet");
  await project(page, hub.atlas);
  await expect(page.locator("#findBtn")).toBeVisible();
  const same = await page.locator(".project-header").boundingBox();
  for (const name of ["Refonte du site de la mairie 2026", "Refonte complète du site de la mairie, de ses archives et de tous les formulaires 2026", "Refonte".repeat(12)]) for (const width of [1440, 1100, 834]) {
    await page.setViewportSize({ width, height: 900 });
    const seen = await page.evaluate((name) => {
      document.querySelector(".project-title").textContent = name;
      document.querySelector("#findBtn .label-full").textContent = "Find in " + name;
      const box = (one) => document.querySelector(one).getBoundingClientRect(), title = box(".project-title"), header = box(".project-header"), actions = box(".header-actions");
      return { lines: Math.round(title.height / 33.6), inside: actions.right <= header.right + 1 && actions.left >= header.left - 1 && title.right <= header.right + 1, apart: actions.top >= title.bottom || actions.left >= title.right, wide: document.documentElement.scrollWidth <= innerWidth };
    }, name);
    expect(seen, name + " " + width).toMatchObject({ inside: true, apart: true, wide: true });
    expect(seen.lines, name + " " + width).toBeLessThanOrEqual(width === 834 ? 4 : 3);
  }
  // A short name keeps the one line of the design.
  await page.setViewportSize({ width: 1440, height: 900 });
  await project(page, hub.atlas);
  await expect.poll(async () => Math.round((await page.locator(".project-header").boundingBox())?.height)).toBe(Math.round(same.height));
});

test("both screens are readable in both colours", async ({ page }, info) => {
  desktopOnly(info);
  for (const colorScheme of ["light", "dark"]) for (const screen of [home, list, "select", "window"]) {
    await page.emulateMedia({ colorScheme });
    if (screen === "select") await page.locator("#selectBtn").click();
    else if (screen === "window") { await row(page, "Data model").click(); await page.getByRole("button", { name: "Accept 1" }).click(); }
    else await screen(page);
    // The change of colour is a transition of 150 ms: the colours are read once it is over.
    await page.waitForTimeout(300);
    const { violations } = await new AxeBuilder({ page }).exclude({ fromShadowDom: [".cr-side", ".is-dimmed"] }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
    // The approved dark drawing writes dates and counts in #666666: 3:1 on its background, not 4.5:1. Nothing may go lower.
    const approved = (id, node) => id === "color-contrast" && colorScheme === "dark" && node.any[0]?.data?.fgColor === "#666666" && node.any[0].data.contrastRatio >= 3;
    expect(violations.flatMap(({ id, nodes }) => nodes.filter((node) => !approved(id, node)).map((node) => id + " " + node.target.flat().join(" ") + " " + (node.any[0]?.data?.contrastRatio || ""))), colorScheme + " " + (screen.name || screen)).toEqual([]);
  }
});

test("touch: large targets, no zoom on a field, nothing wider than the screen", async ({ browser }, info) => {
  const viewport = info.project.name === "chromium-mobile" ? { width: 390, height: 844 } : { width: 1180, height: 820 };
  const context = await browser.newContext({ viewport, hasTouch: true, isMobile: true }), page = await context.newPage();
  watch(page);
  const check = async (what) => {
    expect(await page.evaluate(() => [...document.querySelectorAll("#main a, #main button, #main input, .modal-backdrop :is(a, button, input, select)")].filter((node) => node.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((node) => {
      let { width, height } = node.getBoundingClientRect();
      for (const side of ["::before", "::after"]) { const s = getComputedStyle(node, side); if (s.position === "absolute" && s.content !== "none") { width = Math.max(width, parseFloat(s.width) || 0); height = Math.max(height, parseFloat(s.height) || 0); } }
      return { what: node.id || node.className, width: Math.round(width), height: Math.round(height), font: /INPUT|SELECT/.test(node.tagName) ? parseFloat(getComputedStyle(node).fontSize) : 16 };
    }).filter((n) => n.width && (n.width < 40 || n.height < 40 || n.font < 16))), what).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), what).toBeLessThanOrEqual(0);
  };
  await home(page);
  await check("home");
  await list(page);
  await check("list");
  await page.locator("[data-act=options]").tap();
  await check("options");
  await page.getByRole("menuitem", { name: /Clean up/ }).tap();
  await expect(dialog(page)).toContainText(/No change is that old|older than/);
  await check("clean up");
  await dialog(page).getByRole("button", { name: "Close" }).last().tap();
  await page.locator("#selectBtn").tap();
  await row(page, "Data model").tap();
  await check("selection");
  await page.getByRole("button", { name: "Snooze…" }).tap();
  await check("snooze");
  await context.close();
});

test("@perf the two screens stay small", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "measured once");
  // The code of the other screens, loaded in advance, « Go to » first, has its own limit (juice-vitesse): it never begins here.
  await page.route("**/juice/goto.js*", () => {});
  for (const [name, open, css, js] of [["home", home, 14_000, 34_000], ["list", list, 14_000, 36_000]]) {
    const files = new Map(), weighing = [], seen = (response) => {
      const { pathname } = new URL(response.url()), kind = pathname.endsWith(".css") ? "css" : /\.m?js$/.test(pathname) ? "js" : "";
      if (kind) weighing.push(response.body().then((body) => files.set(pathname, { kind, size: zlib.brotliCompressSync(body).length })));
    };
    page.on("response", seen);
    await open(page);
    await page.waitForTimeout(500);
    page.off("response", seen);
    await Promise.all(weighing);
    const sizes = { css: 0, js: 0 };
    for (const { kind, size } of files.values()) sizes[kind] += size;
    console.log("juice " + name + " (brotli)", JSON.stringify(sizes));
    expect([...files.keys()].filter((name) => /\/ui\/app\.|actions\.js/.test(name))).toEqual([]);
    expect(sizes.css).toBeLessThan(css);
    expect(sizes.js).toBeLessThan(js);
  }
});
