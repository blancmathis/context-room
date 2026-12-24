import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { inspectOwnerReviewScope } from "../../src/review_authority.mjs";
import { readMemoryWebappSettings, readReviewGateSettings } from "../../src/context_room.mjs";
import { juiceHub } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });
// A route that still waits for the Hub when a test ends is not a fault of that test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {})); // a test can have closed its page

// The new page (/?ui=juice), settings: each choice is applied at once, on real data.
let hub;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub({ settings: true }); });
test.afterAll(async () => { await hub?.close(); });

let problems;
const watch = (page) => {
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("request", (request) => { if (!request.url().startsWith(hub.origin) && !/^(data|blob):/.test(request.url())) problems.push("outside: " + request.url()); });
};
test.beforeEach(async ({ page }) => { problems = []; watch(page); });
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks/.test(text))).toEqual([]); });
/** The browser itself writes a line for each refusal a test asks for. */
const expected = (pattern) => { problems = problems.filter((text) => !pattern.test(text)); };

const KINDS = ["appearance", "devices", "projects", "repos", "review", "agents", "templates", "git", "shared"];
const PROJECT = "/api/context-hub/project-settings", PREFS = "/api/context-hub/preferences";
const desktopOnly = (info) => test.skip(info.project.name === "chromium-mobile", "keyboard and mouse");
const open = async (page, id, name, query) => { await page.goto(hub.settings(id, name, query)); await expect(page.locator(".settings-page .page-title")).toBeVisible(); await expect(page.locator(".settings-page .skeleton-row")).toHaveCount(0, { timeout: 30_000 }); };
const act = (page, key) => page.locator('[data-do="' + key + '"]');
const config = (entry) => JSON.parse(fs.readFileSync(entry.configPath, "utf8"));
const rewrite = (entry, change) => { const now = config(entry); change(now); fs.writeFileSync(entry.configPath, JSON.stringify(now, null, 2) + "\n"); };
const prefs = () => JSON.parse(fs.readFileSync(path.join(hub.base, "preferences.json"), "utf8"));
const saved = (page) => expect(page.locator(".save-indicator")).toHaveText("Saved");
const win = (page) => page.locator(".modal-backdrop.is-open[role=dialog]");
const back = (page) => page.evaluate(() => { window.dispatchEvent(new Event("focus")); });
const param = (page, name) => new URL(page.url()).searchParams.get(name);
const isWrite = (route) => route.request().method() !== "GET";

test("nine addresses, the old names, and the way back", async ({ page }, info) => {
  const phone = info.project.name === "chromium-mobile", id = hub.others.Meridian.id;
  for (const name of KINDS) {
    await open(page, id, name);
    expect(param(page, "settings")).toBe(name);
    if (!phone) await expect(page.locator(".sidebar .tree-item.is-active")).toHaveCount(1);
  }
  for (const [old, title] of [["preferences", "Appearance"], ["review-trust", "What to review"], ["agent-environment", "Agents"]]) {
    await open(page, id, old);
    await expect(page.locator(".settings-page .page-title")).toContainText(title);
  }
  // From the home of a project, the gear leads here and the way back returns there.
  await page.goto(hub.page(id));
  await expect(page.locator("#main h1, .main-scroll h1").first()).toBeVisible();
  const start = page.url();
  if (phone) await page.locator("#mobileMenuBtn").click();
  await page.locator(".cr-gear").click();
  await expect(page.locator(".settings-page")).toBeVisible();
  if (phone) {
    await expect(page.locator(".settings-page .page-title")).toHaveText("Settings");
    await page.locator('.settings-page [data-key="set git"]').click();
    await expect(page.locator(".settings-page .page-title")).toHaveText("Git protection");
    await page.locator(".mobile-only-back").click();
    await expect(page.locator(".settings-page .page-title")).toHaveText("Settings");
    await page.locator(".mobile-only-back").click();
  } else {
    await page.locator('[data-key="set git"]').click();
    await page.locator('[data-key="set templates"]').click();
    await expect(page.locator(".settings-page .page-title")).toHaveText("Templates");
    await page.keyboard.press("Escape");
  }
  await expect(page).toHaveURL(start);
  await expect(page.locator(".settings-page")).toHaveCount(0);
});

test("without a project the screen says so and lets one choose", async ({ page }) => {
  await open(page, "", "git");
  await expect(page.locator(".settings-page")).toContainText("These settings belong to one project. Choose it first.");
  await expect(page.locator(".settings-page [role=switch]")).toHaveCount(0);
  await page.locator(".settings-page").getByRole("link", { name: "Kite" }).click();
  await expect(page.locator(".page-subtitle")).toHaveText("Kite · this project only");
  expect(param(page, "project")).toBe(hub.others.Kite.id);
  expect(param(page, "settings")).toBe("git");
  await open(page, hub.others.Kite.id, "appearance");
  await expect(page.locator(".page-subtitle")).toHaveText("This Mac · every project");
});

test("colour, theme and sounds apply without a reload, and only what changed is sent", async ({ page }) => {
  await open(page, "", "appearance");
  await page.evaluate(() => { window.kept = true; });
  const sent = [];
  page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith(PREFS)) sent.push(request.postDataJSON()); });
  const html = page.locator("html");
  for (const mode of ["dark", "light"]) {
    await act(page, "mode " + mode).click();
    await expect(html).toHaveAttribute("data-theme", mode);
    await saved(page);
    await expect.poll(() => prefs().appearance.colorMode).toBe(mode);
  }
  await act(page, "theme dracula").click();
  await expect(act(page, "theme dracula")).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => prefs().appearance.fileTheme).toBe("dracula");
  const before = await act(page, "sounds").getAttribute("aria-checked") === "true";
  await act(page, "sounds").click();
  await expect(act(page, "sounds")).toHaveAttribute("aria-checked", String(!before));
  await expect.poll(() => prefs().sounds.enabled).toBe(!before);
  await page.locator("[data-pick=volume]").fill("40");
  await expect.poll(() => prefs().sounds.volume).toBe(0.4);
  expect(sent).toEqual([{ appearance: { colorMode: "dark" } }, { appearance: { colorMode: "light" } }, { appearance: { fileTheme: "dracula" } }, { sounds: { enabled: !before } }, { sounds: { volume: 0.4 } }]);
  expect(await page.evaluate(() => window.kept)).toBe(true);
  // The sound of a button follows the choice at once.
  await page.evaluate(() => { window.tones = 0; for (const name of ["AudioContext", "webkitAudioContext"]) if (window[name]) { const make = window[name].prototype.createOscillator; window[name].prototype.createOscillator = function (...args) { window.tones++; return make.apply(this, args); }; } });
  const on = await act(page, "sounds").getAttribute("aria-checked") === "true";
  if (!on) await act(page, "sounds").click();
  await expect.poll(() => prefs().sounds.enabled).toBe(true);
  await act(page, "cue all-clear").click();
  await expect.poll(() => page.evaluate(() => window.tones)).toBeGreaterThan(0);
  await act(page, "mode system").click();
  await expect.poll(() => prefs().appearance.colorMode).toBe("system");
});

test("two tabs change two settings: both stay", async ({ page, context }) => {
  const other = await context.newPage();
  watch(other);
  const entry = hub.others.Meridian;
  // A tab reads again when the Hub tells it to: here the second one keeps its first answer, so that it is late for sure.
  let first = null, late = true;
  await other.route((url) => url.pathname === "/api/context-hub/project-settings", async (route) => late && !isWrite(route) ? route.fulfill({ response: await (first ||= route.fetch()) }) : route.fallback());
  await open(page, entry.id, "git");
  await open(other, entry.id, "git");
  await act(page, "gate commit").click();
  await expect.poll(() => readReviewGateSettings(entry.folder).operations).toEqual(["commit"]);
  // The second tab still shows the old state; its write starts from the new one.
  await expect(act(other, "gate commit")).toHaveAttribute("aria-checked", "false");
  late = false;
  await act(other, "gate push").click();
  await expect.poll(() => readReviewGateSettings(entry.folder).operations.toSorted()).toEqual(["commit", "push"]);
  await expect(act(other, "gate commit")).toHaveAttribute("aria-checked", "true");
  await back(page);
  await expect(act(page, "gate push")).toHaveAttribute("aria-checked", "true");
  // The same for what belongs to this Mac.
  await open(page, "", "appearance");
  await open(other, "", "appearance");
  await act(page, "theme github-dark").click();
  await expect.poll(() => prefs().appearance.fileTheme).toBe("github-dark");
  await act(other, "hidden").click();
  await expect.poll(() => prefs().appearance.showHiddenFiles).toBe(false);
  expect(prefs().appearance.fileTheme).toBe("github-dark");
  await act(other, "hidden").click();
  await expect.poll(() => prefs().appearance.showHiddenFiles).toBe(true);
  await other.close();
});

test("a setting changed in the classic page is kept, and shown on return", async ({ page, context }, info) => {
  desktopOnly(info);
  await open(page, "", "appearance");
  const classic = await context.newPage();
  await classic.goto(hub.origin + "/?hub=1&view=settings&settings=preferences");
  await expect(classic.locator("#showHiddenFiles")).toBeAttached({ timeout: 30_000 });
  await classic.evaluate(() => { const box = document.querySelector("#showHiddenFiles"); box.closest("details")?.setAttribute("open", ""); box.click(); });
  await classic.locator("#saveSettings").click();
  await expect.poll(() => prefs().appearance.showHiddenFiles).toBe(false);
  // The new page still shows the old value; another choice there does not bring it back.
  await expect(act(page, "hidden")).toHaveAttribute("aria-checked", "true");
  await act(page, "theme vscode-dark").click();
  await expect.poll(() => prefs().appearance.fileTheme).toBe("vscode-dark");
  expect(prefs().appearance.showHiddenFiles).toBe(false);
  await back(page);
  await expect(act(page, "hidden")).toHaveAttribute("aria-checked", "false");
  await act(page, "hidden").click();
  await expect.poll(() => prefs().appearance.showHiddenFiles).toBe(true);
  await classic.close();
});

test("the Hub stops during a write: the old value comes back, with the reason and a retry", async ({ page }) => {
  const entry = hub.others.Forma, { server } = hub.runtime;
  await open(page, entry.id, "git");
  let down = false;
  const cut = (socket) => { if (down) socket.destroy(); };
  server.on("connection", cut);
  await page.route((url) => url.pathname === PROJECT, async (route) => {
    if (isWrite(route)) { down = true; server.closeAllConnections(); }
    await route.continue();
  });
  try {
    await act(page, "gate push").click();
    await expect(page.locator(".save-indicator")).toContainText("Not saved", { timeout: 30_000 });
    await expect(page.locator(".set-head .set-why")).not.toBeEmpty();
    await expect(act(page, "gate push")).toHaveAttribute("aria-checked", "false");
    expect(readReviewGateSettings(entry.folder).operations).toEqual([]);
    await page.unroute((url) => url.pathname === PROJECT);
    await page.unrouteAll();
    down = false;
    await act(page, "retry").click();
    await saved(page);
    await expect(act(page, "gate push")).toHaveAttribute("aria-checked", "true");
    expect(readReviewGateSettings(entry.folder).operations).toEqual(["push"]);
    await expect(page.locator(".set-head .set-why")).toHaveCount(0);
    // This folder has no Git: the section says that nothing can be stopped there.
    await expect(page.locator(".set-body .set-why")).toContainText("could not be installed");
  } finally { down = false; server.off("connection", cut); }
  expected(/Failed to load resource|ERR_|network connection was lost|Could not connect/);
});

test("somebody else writes in between: the choice is made again on the new state", async ({ page }) => {
  const entry = hub.others.Ledger, names = readMemoryWebappSettings(entry.folder).startupContext.fileNames;
  await open(page, entry.id, "git");
  let once = false;
  const seen = [];
  await page.route((url) => url.pathname === PROJECT, async (route) => {
    if (isWrite(route)) {
      seen.push(route.request().postDataJSON());
      if (!once) { once = true; rewrite(entry, (now) => { now.startupContext = { ...now.startupContext, enabled: true, fileNames: [...names, "ELSE.md"] }; }); }
    }
    await route.continue();
  });
  await act(page, "gate merge").click();
  await saved(page);
  expect(seen).toHaveLength(2);
  expect(seen[0].expectedRevision).not.toBe(seen[1].expectedRevision);
  expect(Object.keys(seen[1]).toSorted()).toEqual(["expectedRevision", "projectId", "reviewGate"]);
  expect(config(entry).startupContext.fileNames).toContain("ELSE.md");
  expect(readReviewGateSettings(entry.folder).operations).toEqual(["merge"]);
  expected(/409/);
});

test("Git protection: each action on and off, and the command to copy", async ({ page, context }, info) => {
  // Only Chromium lets a test read the clipboard.
  const reads = info.project.name.startsWith("chromium");
  if (reads) await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const entry = hub.others.Kite;
  await open(page, entry.id, "git");
  for (const gate of ["commit", "push", "pull-request", "merge"]) await act(page, "gate " + gate).click();
  await expect.poll(() => readReviewGateSettings(entry.folder).operations.toSorted()).toEqual(["commit", "merge", "pull-request", "push"]);
  await saved(page);
  await expect(page.locator(".code-copy-bar")).toHaveCount(2);
  await act(page, "copy pull-request").click();
  await expect(page.locator("#toast")).toHaveText("Copied guard command");
  if (reads) expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("context-room guard --operation pull-request --profile strict");
  await act(page, "gate commit").click();
  await act(page, "gate merge").click();
  await expect.poll(() => readReviewGateSettings(entry.folder).operations.toSorted()).toEqual(["pull-request", "push"]);
  await page.reload();
  await expect(act(page, "gate push")).toHaveAttribute("aria-checked", "true");
  await expect(act(page, "gate merge")).toHaveAttribute("aria-checked", "false");
});

test("less review: a question names the files; cancel keeps, confirm writes", async ({ page }) => {
  const entry = hub.others.Pine, id = entry.id, start = config(entry).watchAllow;
  await open(page, id, "review");
  const check = (file) => act(page, "check " + id + ":" + file), folder = "docs/overview";
  await expect(check(folder)).toHaveAttribute("aria-checked", "true", { timeout: 30_000 });
  const posts = [];
  page.on("request", (request) => { if (request.method() === "POST" && /project-(settings|explorer)/.test(request.url())) posts.push(request.url()); });
  await act(page, "open " + id + ":" + folder).click();
  await check(folder + "/roadmap.md").click();
  await expect(win(page)).toContainText("Stop reviewing roadmap.md?");
  await expect(win(page).locator(".lost-list li")).toHaveText(["docs/overview/roadmap.md"]);
  await win(page).locator("[data-close]").click();
  await expect(win(page)).toHaveCount(0);
  await expect(check(folder + "/roadmap.md")).toHaveAttribute("aria-checked", "true");
  expect(config(entry).watchAllow).toEqual(start);
  expect(posts).toEqual([]);
  // The whole folder: three names. Then yes.
  await check(folder).click();
  await expect(win(page).locator(".lost-list li")).toHaveText(["docs/overview/glossary.md", "docs/overview/roadmap.md", "docs/overview/welcome.md"]);
  await win(page).locator("[data-ok]").click();
  await expect(win(page)).toHaveCount(0);
  await expect(check(folder)).toHaveAttribute("aria-checked", "false");
  await expect(check("docs/engineering")).toHaveAttribute("aria-checked", "true");
  const left = readMemoryWebappSettings(entry.folder);
  expect(left.reviewScopeNotice || null).toBeNull();
  expect(left.watchAllow.some((line) => line.startsWith(folder))).toBe(false);
  // More review asks nothing.
  await check(folder).click();
  await expect(check(folder)).toHaveAttribute("aria-checked", "true");
  await saved(page);
  await expect(win(page)).toHaveCount(0);
});

test("less review through the list of a folder, and a file that joins meanwhile", async ({ page }) => {
  const entry = hub.others["Sunday Studio"], id = entry.id, folder = "docs/engineering", mode = page.locator('[data-pick="mode ' + id + ":" + folder + '"]');
  await open(page, id, "review");
  await expect(act(page, "check " + id + ":" + folder)).toBeVisible({ timeout: 30_000 });
  if (await act(page, "check " + id + ":" + folder).getAttribute("aria-checked") !== "true") await act(page, "check " + id + ":" + folder).click();
  await expect(mode).toHaveValue("recursive-live");
  const start = JSON.stringify(config(entry).watchAllow);
  await mode.selectOption("recursive-current");
  await expect(win(page)).toContainText("Review less of engineering?");
  await expect(win(page)).toContainText("Files added later will not be reviewed.");
  await page.keyboard.press("Escape");
  await expect(win(page)).toHaveCount(0);
  await expect(mode).toHaveValue("recursive-live");
  expect(JSON.stringify(config(entry).watchAllow)).toBe(start);
  await mode.selectOption("recursive-current");
  await win(page).locator("[data-ok]").click();
  await expect(win(page)).toHaveCount(0);
  await expect(mode).toHaveValue("recursive-current");
  // Wider again: no question.
  await mode.selectOption("recursive-live");
  await expect(mode).toHaveValue("recursive-live");
  await expect(win(page)).toHaveCount(0);
  await saved(page);
});

test("an agent took something out: the owner decides first, here only", async ({ page }) => {
  const entry = hub.others.Tide, id = entry.id;
  await open(page, id, "review");
  if (!config(entry).watchAllow.length) { await act(page, "check " + id + ":docs/engineering").click(); await saved(page); }
  const full = config(entry).watchAllow;
  const shrink = () => rewrite(entry, (now) => { now.watchAllow = []; });
  shrink();
  await back(page);
  const notice = page.locator(".decision-notice");
  await expect(notice).toBeVisible();
  await expect(page.locator(".settings-page [role=checkbox]:not([disabled])")).toHaveCount(0);
  await open(page, id, "git");
  await expect(notice).toContainText("Decide about it first");
  await expect(act(page, "gate push")).toBeDisabled();
  await notice.getByRole("link", { name: "Decide" }).click();
  await act(page, "notice keep").click();
  await expect(notice).toHaveCount(0);
  await expect.poll(() => config(entry).watchAllow.length).toBe(full.length);
  // Again, and this time the owner agrees with what left.
  shrink();
  await back(page);
  await expect(notice).toBeVisible();
  await act(page, "notice stop").click();
  // The Hub refuses it without the word of the owner.
  await expect(win(page).locator("[data-ok]")).toBeDisabled();
  await win(page).locator(".ask-check").click();
  await win(page).locator("[data-ok]").click();
  await expect(notice).toHaveCount(0);
  expect(config(entry).watchAllow).toEqual([]);
});

test("the owner's record is missing: nothing changes before a decision", async ({ page }) => {
  const entry = hub.others.Orbit, id = entry.id;
  await open(page, id, "review");
  if (!config(entry).watchAllow.length) { await act(page, "check " + id + ":docs/engineering").click(); await saved(page); }
  const { authorityPath } = inspectOwnerReviewScope(entry.folder, readMemoryWebappSettings(entry.folder));
  for (const file of [authorityPath, authorityPath + ".backup"]) fs.rmSync(file, { force: true });
  await back(page);
  const notice = page.locator(".decision-notice");
  await expect(notice).toBeVisible();
  await act(page, "notice confirm").click();
  // The Hub refuses it without the word of the owner.
  await expect(win(page).locator("[data-ok]")).toBeDisabled();
  await win(page).locator(".ask-check").click();
  await win(page).locator("[data-ok]").click();
  await expect(notice).toHaveCount(0);
  await expect(page.locator(".settings-page [role=checkbox]:not([disabled])").first()).toBeVisible();
});

test("a device: the real code, cancelled on close, and a question before it leaves", async ({ page }) => {
  await open(page, "", "preferences");
  await open(page, "", "devices");
  const answers = [];
  page.on("response", async (response) => { if (/\/api\/devices\/(pair-owner|cancel-pairing)$/.test(response.url())) answers.push({ url: response.url(), body: await response.json().catch(() => null) }); });
  const tickets = () => answers.filter((a) => a.url.endsWith("pair-owner"));
  /** The answer that the page had: this test reads it a little later than the page. */
  const ticketOf = async (n) => { await expect.poll(() => tickets().length).toBeGreaterThan(n); return tickets()[n].body; };
  // Counted by the Hub: a page that is gone hears no answer.
  let done = 0;
  const served = () => done, count = (request, response) => { if (request.url.startsWith("/api/devices/cancel-pairing")) response.once("finish", () => { done += 1; }); };
  hub.runtime.server.prependListener("request", count);
  const create = async (name) => {
    await act(page, "connect").click();
    await expect(win(page).locator("[data-ok]")).toBeDisabled();
    await win(page).locator("#pairName").fill(name);
    await win(page).locator(".ask-check").click();
    await win(page).locator("[data-ok]").click();
    await expect(win(page).locator(".pairing-qr")).toBeVisible();
  };
  await create("Work tablet");
  await expect(win(page)).toContainText("Connect Work tablet");
  await expect(win(page).locator("[role=timer]")).toHaveText(/Expires in [12]:\d\d/);
  await win(page).locator("[data-close]").click();
  await expect.poll(served).toBe(1);
  const ticket0 = await ticketOf(0);
  expect(() => hub.deviceService.authority.pair(ticket0)).toThrow(/expired or is invalid/);
  // Leaving the screen cancels it too.
  await create("Work tablet");
  await page.goBack();
  await page.waitForURL(/settings=preferences/);
  await expect.poll(served).toBe(2);
  const ticket1 = await ticketOf(1);
  expect(() => hub.deviceService.authority.pair(ticket1)).toThrow(/expired or is invalid/);
  // So does Escape.
  await open(page, "", "devices");
  await create("Work tablet");
  await page.keyboard.press("Escape");
  await expect.poll(served).toBe(3);
  const ticket2 = await ticketOf(2);
  expect(() => hub.deviceService.authority.pair(ticket2)).toThrow(/expired or is invalid/);
  await create("Work tablet");
  hub.deviceService.authority.pair(await ticketOf(3));
  await expect(page.locator("#toast")).toHaveText("Work tablet is connected.", { timeout: 15_000 });
  await expect(win(page)).toHaveCount(0);
  expect(served()).toBe(3);
  const live = () => hub.deviceService.authority.list().filter((d) => !d.revokedAt);
  expect(live()).toHaveLength(1);
  const leave = page.getByRole("button", { name: "Disconnect Work tablet" });
  await leave.click();
  await expect(win(page)).toContainText("Disconnect Work tablet?");
  await win(page).locator("[data-close]").click();
  expect(live()).toHaveLength(1);
  await leave.click();
  await win(page).locator("[data-ok]").click();
  await expect(leave).toHaveCount(0);
  expect(live()).toHaveLength(0);
});

test("a text: after a pause, never while it is wrong, and Escape puts it back", async ({ page }) => {
  await open(page, "", "projects");
  const field = page.locator("[data-field=root]"), root = prefs().explorer.computerRoot;
  await field.fill("no path");
  await page.waitForTimeout(1_200);
  expect(prefs().explorer.computerRoot).toBe(root);
  await field.blur();
  await expect(page.locator(".field-why").filter({ hasText: "Write a full path" })).toBeVisible();
  await expect(page.locator(".save-indicator")).toContainText("Not saved");
  expect(prefs().explorer.computerRoot).toBe(root);
  await field.focus();
  await page.keyboard.press("Escape");
  await expect(field).toHaveValue(root);
  await expect(page.locator(".settings-page")).toBeVisible();
  await expect(page.locator(".save-indicator")).not.toContainText("Not saved");
  // A folder that is not there is refused by the Hub, and the old one stays.
  await field.fill(root + "/not-there");
  await field.press("Enter");
  await expect(page.locator(".save-indicator")).toContainText("Not saved");
  await field.blur();
  await expect(field).toHaveValue(root);
  expect(prefs().explorer.computerRoot).toBe(root);
  await field.fill(root + "/Projects");
  await field.press("Enter");
  await expect.poll(() => prefs().explorer.computerRoot).toBe(root + "/Projects");
  await act(page, "browse").click();
  await expect(win(page).locator(".folder-list")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(win(page)).toHaveCount(0);
  await field.fill(root);
  await field.press("Enter");
  await expect.poll(() => prefs().explorer.computerRoot).toBe(root);
  expected(/40[0-9]|422/);
});

test("agents: turning off asks, a name added elsewhere stays", async ({ page }) => {
  const entry = hub.others.Meridian, id = entry.id, names = () => readMemoryWebappSettings(entry.folder).startupContext.fileNames;
  await open(page, id, "agents");
  if (await act(page, "a context").getAttribute("aria-checked") !== "true") { await act(page, "a context").click(); await saved(page); }
  await act(page, "a context").click();
  await expect(win(page)).toContainText("Turn off instruction files?");
  await win(page).locator("[data-close]").click();
  await expect(act(page, "a context")).toHaveAttribute("aria-checked", "true");
  await act(page, "a skills").click();
  await win(page).locator("[data-ok]").click();
  await expect(act(page, "a skills")).toHaveAttribute("aria-checked", "false");
  await expect.poll(() => readMemoryWebappSettings(entry.folder).startupSkills.enabled).toBe(false);
  await act(page, "a skills").click();
  await expect.poll(() => readMemoryWebappSettings(entry.folder).startupSkills.enabled).toBe(true);
  await act(page, "a hooks").click();
  await expect.poll(() => readMemoryWebappSettings(entry.folder).startupHooks.enabled).toBe(false);
  await act(page, "names").click();
  const field = page.locator('[data-field="' + id + 'startupContext"]'), start = names();
  // Somebody else adds a name while this one is being written.
  rewrite(entry, (now) => { now.startupContext = { ...now.startupContext, enabled: true, fileNames: [...start, "ELSE.md"] }; });
  await field.fill([...start, "MINE.md"].join(", "));
  await field.press("Enter");
  await expect.poll(() => names().toSorted()).toEqual([...start, "ELSE.md", "MINE.md"].toSorted());
  await saved(page);
  await field.blur();
  await expect(field).toHaveValue(/ELSE\.md/);
  await field.fill([...start, "ELSE.md"].join(", "));
  await field.press("Enter");
  await expect(win(page)).toContainText("Leave out MINE.md?");
  await win(page).locator("[data-close]").click();
  await expect(field).toHaveValue(/MINE\.md/);
  expect(names()).toContain("MINE.md");
});

test("templates: write, correct, delete, and leaving keeps what was typed", async ({ page }, info) => {
  const entry = hub.notes, id = entry.id;
  await open(page, id, "templates");
  await act(page, "new template").click();
  const title = page.locator('[data-field$="title"]'), content = page.locator('[data-field$="content"]');
  await title.fill("Weekly report");
  await expect.poll(() => (config(entry).markdownTemplates || []).some((t) => t.title === "Weekly report")).toBe(true);
  await title.fill("");
  await page.waitForTimeout(1_200);
  await title.blur();
  await expect(page.locator(".field-why").filter({ hasText: "needs a name" })).toBeVisible();
  expect(config(entry).markdownTemplates.some((t) => t.title === "Weekly report")).toBe(true);
  await title.fill("Weekly report");
  await content.fill("# Week\n\nWhat changed?\n");
  // Leaving at once: the text is written all the same.
  if (info.project.name === "chromium-mobile") await page.locator(".mobile-only-back").click(); else await page.locator('[data-key="set git"]').click();
  await expect.poll(() => config(entry).markdownTemplates.find((t) => t.title === "Weekly report")?.content).toContain("What changed?");
  await open(page, id, "templates");
  const { id: tid } = config(entry).markdownTemplates.find((t) => t.title === "Weekly report"), count = config(entry).markdownTemplates.length;
  await act(page, "template " + tid).click();
  await act(page, "offer").click();
  await expect.poll(() => config(entry).markdownTemplates.find((t) => t.id === tid).enabled).toBe(false);
  await act(page, "delete").click();
  await win(page).locator("[data-close]").click();
  expect(config(entry).markdownTemplates).toHaveLength(count);
  await act(page, "delete").click();
  await win(page).locator("[data-ok]").click();
  await expect.poll(() => config(entry).markdownTemplates.length).toBe(count - 1);
});

test("the order of the projects: buttons, the mouse, and automatic again", async ({ page }, info) => {
  await open(page, "", "projects");
  const names = () => page.locator("[data-drag] .row-name").allTextContents(), order = async () => (await (await page.request.get(hub.origin + "/api/context-hub/attention")).json()).projectOrder;
  await expect(page.locator("[data-drag]").first()).toBeVisible();
  // By their keys: a project and its shared copy have the same name. The Hub reads its list again after the other tests.
  const three = async () => (await page.locator("[data-drag]").evaluateAll((all) => all.map((item) => item.dataset.drag))).slice(0, 3);
  let last = "";
  await expect.poll(async () => { const now = (await names()).join(), same = now === last; last = now; return same; }, { timeout: 40_000, intervals: [4000] }).toBe(true);
  const [a, b, c] = await three();
  await expect(act(page, "auto")).toBeDisabled();
  await act(page, "up " + b).click();
  await expect.poll(three).toEqual([b, a, c]);
  await saved(page);
  expect((await order()).length).toBeGreaterThan(2);
  await act(page, "to the top " + c).click();
  await expect.poll(three).toEqual([c, b, a]);
  if (info.project.name !== "chromium-mobile") {
    await page.locator("[data-drag]").nth(2).dragTo(page.locator("[data-drag]").first(), { targetPosition: { x: 200, y: 4 } });
    await expect.poll(three).toEqual([a, c, b]);
  }
  await saved(page);
  await act(page, "auto").click();
  await expect.poll(async () => (await order()).length).toBe(0);
  await expect(act(page, "auto")).toBeDisabled();
  await expect.poll(async () => { const now = await three(); return now.indexOf(b) < 0 || now.indexOf(c) < 0 || now.indexOf(b) < now.indexOf(c); }).toBe(true);
});

test("shared repositories and shared docs: add, connect, disconnect, remove", async ({ page }) => {
  test.setTimeout(120_000);
  const [handbook, lab] = hub.shared, slow = { timeout: 40_000 };
  await open(page, "", "repos");
  await expect(page.locator(".settings-page")).toContainText("connected here", slow);
  await act(page, "repo menu " + handbook).click();
  await expect(act(page, "repo remove " + handbook)).toBeDisabled();
  await page.keyboard.press("Escape");
  await act(page, "repo menu " + lab).click();
  await act(page, "repo remove " + lab).click();
  await win(page).locator("[data-close]").click();
  await expect(act(page, "repo menu " + lab)).toBeVisible();
  await act(page, "repo menu " + lab).click();
  await act(page, "repo remove " + lab).click();
  await win(page).locator("[data-ok]").click();
  await expect(act(page, "repo menu " + lab)).toHaveCount(0, slow);
  await act(page, "add repo").click();
  await act(page, "repo add").click();
  await expect(page.locator("#repoWhy")).toHaveText("Write an address or a folder first.");
  await page.locator("#repoUrl").fill(lab);
  await page.locator("#repoUrl").press("Enter");
  await expect(act(page, "repo menu " + lab)).toBeVisible(slow);
  // One project joins the Handbook, then leaves it.
  await open(page, hub.atlas.id, "shared");
  await expect(page.locator("#sharedRepo")).toBeVisible(slow);
  await page.locator("#sharedRepo").selectOption(handbook);
  await page.locator("#sharedProject").selectOption("atlas");
  await act(page, "connect").click();
  await expect(act(page, "disconnect")).toBeVisible(slow);
  await expect(page.locator(".settings-page")).toContainText("Atlas is connected to Handbook / Atlas");
  await act(page, "disconnect").click();
  await expect(win(page)).toContainText("Local files stay on this Mac");
  await win(page).locator("[data-close]").click();
  await expect(act(page, "disconnect")).toBeVisible();
  await act(page, "disconnect").click();
  await win(page).locator("[data-ok]").click();
  await expect(page.locator("#sharedRepo")).toBeVisible(slow);
});

test("the keyboard alone: radios, switches, the shortcut, and Escape step by step", async ({ page }, info) => {
  desktopOnly(info);
  await open(page, "", "appearance");
  await act(page, "mode system").focus();
  await page.keyboard.press("ArrowRight");
  await expect(act(page, "mode light")).toBeFocused();
  await expect.poll(() => prefs().appearance.colorMode).toBe("light");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => prefs().appearance.colorMode).toBe("system");
  await act(page, "hidden").focus();
  await page.keyboard.press("Space");
  await expect.poll(() => prefs().appearance.showHiddenFiles).toBe(false);
  await expect(act(page, "hidden")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => prefs().appearance.showHiddenFiles).toBe(true);
  if (await act(page, "clear keys").count()) await act(page, "clear keys").press("Enter");
  await act(page, "record").press("Enter");
  await expect(page.locator("[data-recording]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-recording]")).toHaveCount(0);
  await expect(page.locator(".settings-page")).toBeVisible();
  await act(page, "record").press("Enter");
  await page.keyboard.press("Control+Shift+KeyY");
  await expect(act(page, "clear keys")).toBeVisible();
  await expect.poll(() => prefs().shortcuts.codexReference).toMatch(/y$/i);
  await page.keyboard.press("Escape");
  await expect(page.locator(".settings-page")).toHaveCount(0);
});

test("nine sections pass the accessibility check, light and dark", async ({ page }) => {
  test.setTimeout(180_000);
  const found = [];
  for (const colorScheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme });
    for (const name of KINDS) {
      await open(page, hub.atlas.id, name);
      // The sidebar fades between two screens.
      await page.waitForTimeout(400);
      const { violations } = await new AxeBuilder({ page }).exclude({ fromShadowDom: [".cr-side", ".is-dimmed"] }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
      // The approved dark drawing writes counts in #666666: 3:1 on its background. Nothing may go lower.
      const approved = (rule, node) => rule === "color-contrast" && colorScheme === "dark" && node.any[0]?.data?.fgColor === "#666666" && node.any[0].data.contrastRatio >= 3;
      found.push(...violations.flatMap((v) => v.nodes.filter((node) => !approved(v.id, node)).map((node) => [name, colorScheme, v.id, node.target.flat().join(" "), node.any[0]?.data?.contrastRatio || ""].join(" "))));
    }
  }
  expect(found).toEqual([]);
});

test("touch: large targets, no zoom on a field, nothing wider than the screen", async ({ browser }, info) => {
  test.skip(info.project.name === "webkit-desktop", "touch is measured in Chromium");
  test.setTimeout(120_000);
  const size = info.project.name === "chromium-mobile" ? { width: 390, height: 844 } : { width: 1180, height: 820 };
  const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true }), page = await context.newPage();
  watch(page);
  const bad = [];
  for (const name of ["", ...KINDS]) {
    await page.goto(hub.settings(hub.atlas.id, name));
    await expect(page.locator(".settings-page .page-title")).toBeVisible();
    await expect(page.locator(".settings-page .skeleton-row")).toHaveCount(0, { timeout: 30_000 });
    if (name === "review") await expect(page.locator(".tree-row").nth(2)).toBeVisible();
    if (name === "repos") await act(page, "add repo").tap();
    if (name === "templates") await page.locator('[data-do^="template "]').first().tap();
    bad.push(...await page.evaluate((where) => {
      const out = [];
      for (const node of document.querySelectorAll(".settings-page :is(button, a, select, input, textarea)")) {
        const box = node.getBoundingClientRect(), hit = getComputedStyle(node, "::before"), say = where + ": " + (node.dataset.do || node.dataset.key || node.textContent.trim() || node.id);
        if (!box.width || node.type === "range") continue;
        const tall = Math.max(box.height, hit.position === "absolute" ? parseFloat(hit.height) || 0 : 0, (() => { const mid = box.left + box.width / 2; let up = box.top, down = box.bottom; while (up > box.top - 24 && document.elementFromPoint(mid, up - 1)?.closest("button, a, label") === node) up--; while (down < box.bottom + 24 && document.elementFromPoint(mid, down + 1)?.closest("button, a, label") === node) down++; return down - up; })());
        if (tall < 40) out.push(say + " is " + Math.round(tall) + " px high");
        if (node.matches("input, textarea, select") && parseFloat(getComputedStyle(node).fontSize) < 16) out.push(say + " would zoom");
      }
      if (document.documentElement.scrollWidth > innerWidth || document.querySelector(".main-scroll").scrollWidth > document.querySelector(".main-scroll").clientWidth) out.push(where + " is wider than the screen");
      return out;
    }, name || "list"));
  }
  expect(bad).toEqual([]);
  await context.close();
});

test("@perf the settings stay small, and the classic page is not loaded", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "measured once");
  const files = new Map(), other = [];
  page.on("response", async (response) => {
    const { pathname } = new URL(response.url()), kind = pathname === "/" ? "html" : pathname.endsWith(".css") ? "css" : /\.m?js$/.test(pathname) ? "js" : "";
    if (/\/ui\/app\.(mjs|css)$|\/vendor\//.test(pathname)) other.push(pathname);
    if (kind && !files.has(pathname)) files.set(pathname, { kind, size: zlib.brotliCompressSync(await response.body()).length });
  });
  await open(page, hub.atlas.id, "review");
  await page.waitForLoadState("load");
  await page.waitForTimeout(500);
  const sizes = { html: 0, css: 0, js: 0 };
  for (const { kind, size } of files.values()) sizes[kind] += size;
  console.log("juice settings sizes (brotli)", JSON.stringify(sizes), JSON.stringify([...files].map(([name, { size }]) => [name, size])));
  expect(other).toEqual([]);
  expect(sizes.html).toBeLessThan(2_500);
  expect(sizes.css).toBeLessThan(14_000);
  expect(sizes.js).toBeLessThan(58_000);
});
