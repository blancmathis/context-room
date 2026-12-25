import fs from "node:fs";
import path from "node:path";
import { test, expect as quick } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createLocalDocumentationProposal, submitLocalDocumentationProposal } from "../../src/context_room.mjs";
import { juiceHub, slug } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });
// A route that still waits for the Hub when a test ends is not a fault of that test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {}));

// One project, one proposal: the subjects that several agents sent are one line and one review. Each decision is read again on the disk of a temporary Hub.
// Most tests play the routes that set a file aside and put it back, to show each state; one test uses those of the real server.
const expect = quick.configure({ timeout: 30_000 });
const short = (title, more = "") => "# " + title + "\n\nThis page says how " + title.toLowerCase() + " works.\n" + more;
const text = (name) => "\nWritten again by " + name + ".\n", at = (title) => "docs/" + slug(title) + ".md";
const docs = (...titles) => ({ before: Object.fromEntries(titles.map((title) => [at(title), short(title)])) });
const reviews = { Beech: docs("Alpha", "Bravo", "Charlie", "Delta"), Elm: docs("Alpha", "Bravo", "Charlie"), Ginkgo: docs("Alpha", "Bravo"), Hornbeam: docs("Alpha", "Bravo"), Ivy: docs("Alpha", "Bravo", "Charlie"), Jasmine: docs("Alpha", "Bravo"), Oak: docs("Alpha", "Bravo"), Lotus: docs("Alpha", "Bravo", "Charlie"), Nettle: docs("Alpha", "Bravo") };
let hub, R;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub({ reviews }); R = hub.reviews; });
test.afterAll(async () => { await hub?.close(); });

let problems, allowed;
test.beforeEach(async ({ page }) => {
  problems = []; allowed = [];
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
});
test.afterEach(() => { expect(problems.filter((one) => !/due to access control checks/.test(one) && !allowed.some((rule) => rule.test(one)))).toEqual([]); });

const put = (made, files) => { for (const [file, body] of Object.entries(files)) { const full = path.join(made.editRoot, file); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, body); } };
/** An agent sends one subject: its files are written again by the name of that agent. */
function subject(entry, title, titles, { by = title, why = "Why: " + title + "." } = {}) {
  const made = createLocalDocumentationProposal(entry.folder, { title, description: why }), send = (name) => { put(made, Object.fromEntries(titles.map((one) => [at(one), short(one, text(name))]))); submitLocalDocumentationProposal(entry.folder, made.id); };
  send(by);
  return { ...made, project: entry.id, again: send };
}
const phone = (info) => info.project.name === "chromium-mobile";
const press = (info, target) => phone(info) ? target.tap() : target.click();
const whole = (entry, file = "") => hub.origin + "/?hub=1&project=" + encodeURIComponent(entry.id) + "&view=proposal&proposal=project" + (file ? "&file=" + encodeURIComponent(file) : "");
const old = (made) => hub.origin + "/?hub=1&project=" + encodeURIComponent(made.project) + "&view=proposal&proposal=" + encodeURIComponent(made.id);
const act = (page, name) => page.locator('[data-act="' + name + '"]').filter({ visible: true }).first();
const status = (page) => page.locator(".review-status").filter({ visible: true });
const pos = (page) => page.locator(".pos-btn").filter({ visible: true });
const h1 = (page) => page.locator(".md-h1");
const checks = (page) => page.locator('[data-part="checks"]');
const dialog = (page) => page.locator(".modal-window").filter({ visible: true }).first();
const menu = (page) => page.locator("#fileMenu");
const passage = (page) => page.locator(".diff-passage").first();
const row = (page, name) => page.locator(".proposal-row").filter({ hasText: name });
const attention = (page) => page.evaluate(async () => (await (await fetch("/api/context-hub")).json()).attention);
const decisions = (page) => { const all = []; page.on("request", (request) => { if (request.method() === "POST" && request.url().endsWith("/local-proposal-decision")) all.push(request.postDataJSON()); }); return all; };
const open = async (page, url, place) => { await page.goto(url); await expect(act(page, "accept")).toBeEnabled(); if (place) await expect(pos(page)).toContainText(place); };

/** Played routes: what the server adds to its list, a file set aside, a file put back. */
async function later(page, { together = {}, aside = [], refuse = null } = {}) {
  const calls = [];
  await page.route((url) => url.pathname === "/api/docqa/local-proposals", async (route) => {
    const response = await route.fetch(), value = await response.json();
    const proposals = value.proposals.map((one) => ({ ...one, setAside: {}, assembled: together[one.id] || {}, changes: one.changes.filter((c) => !aside.some((o) => o.change === one.id && o.path === c.path)) })).filter((one) => one.changes.some((c) => !c.decision));
    await route.fulfill({ response, json: { ...value, proposals, setAside: aside } });
  });
  await page.route((url) => url.pathname === "/api/docqa/local-proposal-set-aside", async (route) => {
    const body = route.request().postDataJSON();
    calls.push(["aside", body]);
    for (const file of body.paths) aside.unshift({ change: body.proposal, title: calls.titles?.[body.proposal] || "", path: file, by: "human", reason: "set-aside", into: null, note: "", at: new Date().toISOString() });
    await route.fulfill({ json: { id: body.proposal } });
  });
  await page.route((url) => url.pathname === "/api/docqa/local-proposal-restore", async (route) => {
    const body = route.request().postDataJSON();
    calls.push(["back", body]);
    if (refuse) { await route.fulfill({ status: 409, json: refuse }); return; }
    aside.splice(aside.findIndex((o) => o.change === body.proposal && o.path === body.path), 1);
    await route.fulfill({ json: { id: body.proposal } });
  });
  return calls;
}

test("several subjects of a project are one line on the start page, in the list and on the project; it opens one review", async ({ page }, info) => {
  const entry = R.Beech;
  subject(entry, "Retry rules", ["Alpha"]); subject(entry, "Release notes", ["Bravo"]); subject(entry, "Glossary", ["Charlie"]); subject(entry, "Sync guide", ["Delta"]);
  const address = /[?&]view=proposal&(.*&)?proposal=project(&|$)/, under = /^[^,]+, [^,]+ \+ 2 · 4 files · From agents$/;
  await page.goto(hub.page(""));
  await expect(row(page, "Beech")).toHaveCount(1, { timeout: 60_000 });
  await expect(row(page, "Beech").locator(".review-group-name")).toHaveText("Beech");
  await expect(row(page, "Beech").locator(".proposal-sub")).toHaveText(under);
  await expect(row(page, "Beech").locator(".pending-count-pill")).toHaveText("4");
  for (const link of await row(page, "Beech").locator("a").all()) await expect(link).toHaveAttribute("href", address);
  await page.goto(hub.list);
  await expect(row(page, "Beech")).toHaveCount(1, { timeout: 60_000 });
  await expect(row(page, "Beech").locator(".proposal-sub")).toHaveText(under);
  await page.goto(hub.page(entry.id));
  const strip = page.locator(".review-strip").filter({ hasText: "From agents" });
  await expect(strip).toHaveCount(1, { timeout: 60_000 });
  await expect(strip.locator(".review-strip-text")).toHaveText("Beech");
  await expect(strip.locator(".strip-sub")).toHaveText(/^[^,]+, [^,]+ \+ 2 · From agents$/);
  await press(info, strip.locator("a"));
  await expect(page).toHaveURL(address);
  await expect(pos(page)).toContainText("File 1 of 4");
  await pos(page).click();
  await expect(menu(page).locator(".file-menu-title")).toHaveText("Beech");
  await expect(menu(page).locator(".file-menu-sub")).toContainText("4 subjects · From agents");
  await expect(menu(page).locator(".subject-label")).toHaveCount(4);
  if (!phone(info)) await expect(page.locator("#sidebar, .sidebar").first().locator(".sidebar-label").filter({ hasText: /Retry rules|Release notes|Glossary|Sync guide/ })).toHaveCount(4);
});

test("the old address of a subject opens the same review at its first file; each decision goes to the subject that holds the file", async ({ page }, info) => {
  const entry = R.Elm, first = subject(entry, "Retry rules", ["Alpha", "Bravo"]), second = subject(entry, "Release notes", ["Charlie"]), sent = decisions(page);
  await open(page, old(second), "File 3 of 3");
  await expect(h1(page)).toHaveText("Charlie");
  await expect(checks(page)).toContainText("Release notes");
  await expect(checks(page)).toContainText("Why: Release notes.");
  await press(info, act(page, "accept"));
  await expect(page.locator(".finished-h1")).toHaveText("2 files left");
  await press(info, page.getByRole("link", { name: "Continue" }));
  await expect(h1(page)).toHaveText("Alpha");
  await expect(checks(page)).toContainText("Why: Retry rules.");
  await expect(act(page, "accept")).toBeEnabled();
  await press(info, act(page, "reject"));
  await expect(h1(page)).toHaveText("Bravo");
  await expect(checks(page)).not.toContainText("Why: Retry rules.");
  await expect(act(page, "accept")).toBeEnabled();
  await press(info, act(page, "accept"));
  await expect(page.locator(".finished-h1")).toHaveText("Review finished");
  // Every subject is still listed with its results, those that left the list of the server too.
  await expect(page.locator(".finished-row.subject-label")).toHaveText(["Retry rules", "Release notes"]);
  await expect(page.locator(".finished-result")).toHaveText(["Rejected", "Accepted", "Accepted"]);
  expect(sent.map((one) => [one.proposal, one.path, one.decision])).toEqual([[second.id, at("Charlie"), "accepted"], [first.id, at("Alpha"), "rejected"], [first.id, at("Bravo"), "accepted"]]);
  expect(["Alpha", "Bravo", "Charlie"].map((one) => entry.disk(at(one)).includes("Written again by"))).toEqual([false, true, true]);
});

test("a file that two old subjects hold is shown once, in its newest version", async ({ page }, info) => {
  const entry = R.Ginkgo;
  const first = subject(entry, "First try", ["Alpha", "Bravo"]);
  // Sent before the server put files together: both subjects still hold the same file.
  const change = (values) => { const record = path.join(entry.folder, ".context-room/local-proposals/proposals", first.id + ".json"); fs.writeFileSync(record, JSON.stringify({ ...JSON.parse(fs.readFileSync(record, "utf8")), ...values }, null, 2)); };
  change({ status: "editing" });
  const second = subject(entry, "Second try", ["Alpha"]), sent = decisions(page);
  change({ status: "submitted", submittedAt: "2026-01-01T00:00:00.000Z" });
  await page.goto(hub.page(""));
  await expect(row(page, "Ginkgo").locator(".proposal-sub")).toContainText("2 files", { timeout: 60_000 });
  await open(page, whole(entry, at("Alpha")), "of 2");
  await expect(passage(page)).toContainText("Written again by Second try.");
  await pos(page).click();
  await expect(menu(page).locator('[data-act="pick"]')).toHaveCount(2);
  await page.keyboard.press("Escape");
  await press(info, act(page, "accept"));
  await expect.poll(() => entry.disk(at("Alpha"))).toBe(short("Alpha", text("Second try")));
  expect(sent.map((one) => [one.proposal, one.path])).toEqual([[second.id, at("Alpha")]]);
});

test("snooze takes every subject of the line away, and return now brings it back", async ({ page }, info) => {
  const entry = R.Hornbeam;
  subject(entry, "Retry rules", ["Alpha"]); subject(entry, "Release notes", ["Bravo"]);
  await page.goto(hub.list);
  await expect(row(page, "Hornbeam")).toHaveCount(1, { timeout: 60_000 });
  await press(info, page.locator("#selectBtn"));
  await press(info, page.locator('[role="checkbox"][data-item]').filter({ hasText: "Hornbeam" }));
  await expect(page.locator(".select-count")).toHaveText("1 selected");
  await press(info, page.getByRole("button", { name: "Snooze…" }));
  await expect(dialog(page)).toContainText("Hornbeam");
  await press(info, page.locator(".modal-backdrop [data-ok]"));
  await expect(page.locator("#toast")).toHaveText("1 change comes back tomorrow");
  await expect(page.locator("[data-item]").filter({ hasText: "Hornbeam" })).toHaveCount(0);
  expect(Object.keys((await attention(page)).snoozes)).toHaveLength(2);
  await press(info, page.locator("#snoozedLink"));
  await expect(dialog(page).locator(".decision-row")).toHaveCount(1);
  await press(info, dialog(page).getByRole("button", { name: "Return now: Hornbeam" }));
  await expect(dialog(page)).toContainText("Nothing is snoozed.");
  expect((await attention(page)).snoozes).toEqual({});
  await page.keyboard.press("Escape");
  await expect(row(page, "Hornbeam")).toHaveCount(1);
});

test("a newer version arrives during the reading: the text stays, the old one cannot be decided, and Show it opens the new one", async ({ page }, info) => {
  const entry = R.Ivy, made = subject(entry, "Retry rules", ["Alpha", "Bravo"], { by: "the first version" }), sent = decisions(page);
  subject(entry, "Release notes", ["Charlie"]);
  await open(page, whole(entry, at("Alpha")), "File 1 of 3");
  await expect(passage(page)).toContainText("the first version");
  made.again("the second version");
  await expect(status(page)).toContainText("A newer version is here.", { timeout: 60_000 });
  await expect(status(page)).toContainText("You cannot decide on this one.");
  // The whole sentence is readable, and the subject keeps its place in the list.
  expect(await status(page).evaluate((node) => node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight + 1)).toBe(true);
  await expect(act(page, "files")).toContainText("File 1 of 3");
  await expect(passage(page)).toContainText("the first version");
  await expect(act(page, "accept")).toBeDisabled();
  await expect(act(page, "reject")).toBeDisabled();
  await press(info, act(page, "shownewer"));
  await expect(passage(page)).toContainText("the second version");
  await expect(status(page)).not.toContainText("A newer version is here");
  expect(sent).toEqual([]);
  await expect(act(page, "accept")).toBeEnabled();
  await press(info, act(page, "accept"));
  await expect(h1(page)).toHaveText("Bravo");
  await expect(passage(page)).toContainText("the second version");
  expect(entry.disk(at("Alpha"))).toBe(short("Alpha", text("the second version")));
});

test("a file put together from two changes says so; a subject is set aside, and a file is put back", async ({ page }, info) => {
  const entry = R.Jasmine, one = subject(entry, "Retry rules", ["Alpha"]), two = subject(entry, "Release notes", ["Bravo"]), sent = decisions(page);
  const aside = [{ change: "local-11111111-1111-4111-8111-111111111111", title: "Retry limits", path: at("Alpha"), by: "agent", reason: "assembled", into: one.id, note: "", at: new Date(Date.now() - 60_000).toISOString() }];
  const calls = await later(page, { aside, together: { [one.id]: { [at("Alpha")]: [{ change: aside[0].change, title: "Retry limits" }] } } });
  calls.titles = { [two.id]: "Release notes" };
  await open(page, whole(entry), "File 1 of 2");
  await expect(checks(page)).toContainText("2 changes together · Retry limits, Retry rules");
  await pos(page).click();
  await expect(menu(page).locator(".aside-toggle")).toHaveText(/Set aside · 1/);
  await expect(menu(page).locator(".aside-row")).toHaveCount(0);
  // The gestures of a subject open under its title.
  await press(info, menu(page).locator(".subject-label").filter({ hasText: "Release notes" }));
  await press(info, menu(page).getByRole("menuitem", { name: "Set aside this subject…" }));
  await expect(dialog(page)).toContainText("Set aside “Release notes”?");
  await expect(dialog(page)).toContainText("Nothing changes in your project");
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  expect(calls).toHaveLength(0);
  await pos(page).click();
  if (!await menu(page).getByRole("menuitem", { name: "Set aside this subject…" }).isVisible()) await press(info, menu(page).locator(".subject-label").filter({ hasText: "Release notes" }));
  await press(info, menu(page).getByRole("menuitem", { name: "Set aside this subject…" }));
  await press(info, dialog(page).getByRole("button", { name: "Set aside" }));
  await expect(pos(page)).toContainText("File 1 of 1");
  await expect(h1(page)).toHaveText("Alpha");
  expect(calls.map(([name, body]) => [name, body.proposal, body.paths])).toEqual([["aside", two.id, [at("Bravo")]]]);
  expect(calls[0][1].expectedRevision).toBeTruthy();
  await pos(page).click();
  await press(info, menu(page).locator(".aside-toggle"));
  await expect(menu(page).locator(".aside-row")).toHaveCount(2);
  await expect(menu(page).locator(".aside-row").nth(0)).toContainText("Set aside by you");
  await expect(menu(page).locator(".aside-row").nth(1)).toContainText("Assembled into “Retry rules”");
  await press(info, menu(page).getByRole("menuitem", { name: "Put back Bravo" }));
  await expect(pos(page)).toContainText("of 2");
  expect(calls.at(-1)).toEqual(["back", { proposal: two.id, path: at("Bravo") }]);
  expect(sent).toEqual([]);
  expect(["Alpha", "Bravo"].map((name) => entry.disk(at(name)))).toEqual([short("Alpha"), short("Bravo")]);
});

test("the real server: two agents in one file, a subject set aside and put back, and the text of both is accepted", async ({ page }, info) => {
  const entry = R.Oak, file = at("Alpha"), base = short("Alpha"), top = base.replace("# Alpha\n", "# Alpha\n\nIn short: three tries.\n"), both = top + text("Retry rules");
  const send = (title, body) => { const made = createLocalDocumentationProposal(entry.folder, { title, description: "Why: " + title + "." }); put(made, body); return submitLocalDocumentationProposal(entry.folder, made.id); };
  const one = send("Retry limits", { [file]: top }), two = send("Retry rules", { [file]: base + text("Retry rules") }), three = send("Release notes", { [at("Bravo")]: short("Bravo", text("Release notes")) });
  await open(page, whole(entry), "File 1 of 2");
  await expect(checks(page)).toContainText("2 changes together · Retry limits, Retry rules");
  // Two subjects wait: for a person that is one proposal, beside the name of the project too.
  await pos(page).click();
  await press(info, menu(page).locator(".subject-label").filter({ hasText: "Release notes" }));
  await press(info, menu(page).getByRole("menuitem", { name: "Set aside this subject…" }));
  await press(info, dialog(page).getByRole("button", { name: "Set aside" }));
  await expect(pos(page)).toContainText("File 1 of 1");
  await pos(page).click();
  await press(info, menu(page).locator(".aside-toggle"));
  await expect(menu(page).locator(".aside-row")).toHaveCount(2);
  allowed.push(/409/);
  await press(info, menu(page).getByRole("menuitem", { name: "Put back Alpha" }));
  await expect(page.locator("#toast")).toContainText("Not put back · Alpha.");
  if (!await menu(page).isVisible()) await pos(page).click();
  if (!await menu(page).locator(".aside-row").first().isVisible()) await press(info, menu(page).locator(".aside-toggle"));
  await press(info, menu(page).getByRole("menuitem", { name: "Put back Bravo" }));
  await expect(pos(page)).toContainText("of 2");
  await page.keyboard.press("Escape");
  await page.goto(whole(entry, file));
  await press(info, act(page, "accept"));
  await expect.poll(() => entry.disk(file)).toBe(both);
  expect(entry.disk(at("Bravo"))).toBe(short("Bravo"));
  expect(new Set([one.id, two.id, three.id]).size).toBe(3);
  await page.goto(hub.page(""));
  await expect(row(page, "Oak")).toHaveCount(1, { timeout: 60_000 });
  await expect(row(page, "Oak")).toContainText("Release notes");
});

test("a file that cannot come back stays set aside, with the reason; the last subject set aside leaves an empty review", async ({ page }, info) => {
  const entry = R.Nettle, made = subject(entry, "Retry rules", ["Alpha"]);
  allowed.push(/409/);
  const refuse = { error: "Another change of this file waits already.", code: "local_proposal_pending_elsewhere", details: { path: at("Alpha") } };
  await later(page, { refuse });
  await open(page, whole(entry), "File 1 of 1");
  await pos(page).click();
  await press(info, menu(page).getByRole("menuitem", { name: "Set aside this subject…" }));
  await press(info, dialog(page).getByRole("button", { name: "Set aside" }));
  await expect(page.locator(".finished-h1")).toHaveText("Nothing waits here");
  await press(info, page.locator(".aside-toggle"));
  await press(info, page.getByRole("button", { name: "Put back Alpha" }));
  await expect(page.locator("#toast")).toContainText("Not put back · Alpha. " + refuse.error);
  await expect(page.locator(".aside-row")).toHaveCount(1);
  expect(entry.disk(at("Alpha"))).toBe(short("Alpha"));
  expect(made.id).toMatch(/^local-/);
});

for (const theme of ["dark", "light"]) test("one review of several subjects: drawing, targets, contrast and touch, " + theme, async ({ page }, info) => {
  const entry = R.Lotus;
  await page.emulateMedia({ colorScheme: theme });
  if (theme === "dark" || !(await (await page.request.get(hub.origin + "/api/context-hub")).json()).items.some((item) => item.projectId === entry.id)) { subject(entry, "Retry rules of the sync, with a title that is long enough to need two lines on a phone", ["Alpha", "Bravo"]); subject(entry, "Release notes", ["Charlie"]); }
  const aside = [{ change: "local-11111111-1111-4111-8111-111111111111", title: "Retry limits", path: at("Alpha"), by: "agent", reason: "same-version", into: null, note: "The same text.", at: new Date(Date.now() - 60_000).toISOString() }];
  await later(page, { aside });
  const clean = async () => { await page.waitForTimeout(400); expect((await new AxeBuilder({ page }).include("#screen").analyze()).violations.map((one) => one.id + " " + one.nodes.map((node) => node.target).join(" | "))).toEqual([]); };
  const targets = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (phone(info)) expect(await page.locator(".subject-label[data-act], .aside-toggle, .aside-row, #fileMenu .menu-item").evaluateAll((all) => all.filter((node) => node.offsetParent && node.offsetHeight < 44).map((node) => node.outerHTML.slice(0, 120)))).toEqual([]);
  };
  await open(page, whole(entry), "File 1 of 3");
  await clean(); await targets();
  await pos(page).click();
  await press(info, menu(page).locator(".aside-toggle"));
  await press(info, menu(page).locator(".subject-label").first());
  await expect(menu(page).locator(".aside-row")).toHaveCount(1);
  await expect(menu(page).getByRole("menuitem", { name: "Set aside this subject…" })).toBeVisible();
  await clean(); await targets();
  if (!phone(info)) {
    // By the keyboard only: the subject closes under the focus, and the focus stays on it.
    await menu(page).locator(".subject-label").first().focus();
    await page.keyboard.press("Enter");
    await expect(menu(page).locator(".subject-label").first()).toBeFocused();
    await expect(menu(page).getByRole("menuitem", { name: "Set aside this subject…" })).toHaveCount(0);
  }
  await page.keyboard.press("Escape");
  await act(page, "stop").click();
  await expect(page.locator(".finished-h1")).toHaveText("Review stopped");
  await expect(page.locator(".aside-row").filter({ visible: true })).toHaveCount(1);
  await clean(); await targets();
});

for (const device of [{ width: 1240, height: 930 }, { width: 930, height: 1240 }]) test("a tablet with a pen, " + (device.width > device.height ? "wide" : "tall") + ": the subjects and their gestures", async ({ browser }, info) => {
  test.skip(info.project.name === "firefox-desktop" || phone(info), "a touch screen is played in Chromium and WebKit");
  const entry = R.Lotus, context = await browser.newContext({ viewport: device, hasTouch: true, serviceWorkers: "block" }), page = await context.newPage();
  if (!(await (await page.request.get(hub.origin + "/api/context-hub")).json()).items.some((item) => item.projectId === entry.id)) { subject(entry, "Retry rules", ["Alpha", "Bravo"]); subject(entry, "Release notes", ["Charlie"]); }
  await later(page);
  await open(page, whole(entry), "File 1 of 3");
  await pos(page).tap();
  // A pen is a pointer like a finger: the same click arrives.
  const head = menu(page).locator(".subject-label").first();
  await head.dispatchEvent("pointerdown", { pointerType: "pen", bubbles: true, isPrimary: true }); await head.dispatchEvent("pointerup", { pointerType: "pen", bubbles: true, isPrimary: true });
  await head.tap();
  const leave = menu(page).getByRole("menuitem", { name: "Set aside this subject…" });
  await expect(leave).toBeInViewport();
  if (await page.evaluate(() => matchMedia("(pointer: coarse)").matches)) for (const one of [head, leave]) expect((await one.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await leave.tap();
  await expect(dialog(page)).toContainText("Set aside “");
  await dialog(page).getByRole("button", { name: "Cancel" }).tap();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await context.close();
});
