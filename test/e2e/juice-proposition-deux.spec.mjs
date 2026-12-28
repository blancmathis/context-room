import fs from "node:fs";
import path from "node:path";
import { test, expect as quick } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createLocalDocumentationProposal, submitLocalDocumentationProposal } from "../../src/context_room.mjs";
import { juiceHub, slug } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });
test.describe.configure({ timeout: 240_000 });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {}));

// One project, one proposal: what the agents of this device ask for, and the branches of its team. Main and the branches are read in the bare repository of a temporary Hub.
// The real server answers, the sending of a part included; teamServer only loses or refuses an answer.
const expect = quick.configure({ timeout: 40_000 });
const short = (title, more = "") => "# " + title + "\n\nThis page says how " + title.toLowerCase() + " works.\n" + more;
const at = (title) => "docs/" + slug(title) + ".md", by = (name) => "\nWritten again by " + name + ".\n";
const docs = (...titles) => Object.fromEntries(titles.map((title) => [at(title), short(title)]));
const written = (name, ...titles) => Object.fromEntries(titles.map((title) => [at(title), short(title, by(name))]));
const teams = { Aspen: docs("Alpha", "Bravo", "Charlie", "Delta"), Briar: docs("Alpha", "Bravo", "Charlie"), Clover: docs("Alpha", "Bravo", "Charlie"), Dahlia: docs("Alpha", "Bravo", "Charlie"), Elder: docs("Alpha", "Bravo"), Fern: docs("Alpha", "Bravo", "Charlie"), Heath: docs("Alpha", "Bravo", "Charlie"), Juniper: docs("Alpha"), Larch: docs("Alpha", "Bravo", "Charlie"), Maple: docs("Alpha", "Bravo", "Charlie") };
let hub, T;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub({ teams }); T = hub.teams; });
test.afterAll(async () => { await hub?.close(); });

let problems, allowed;
test.beforeEach(async ({ page }) => {
  problems = []; allowed = [];
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text() + " " + (message.location().url || "")); });
  page.on("pageerror", (error) => problems.push(String(error)));
});
test.afterEach(() => { expect(problems.filter((one) => !/due to access control checks/.test(one) && !allowed.some((rule) => rule.test(one)))).toEqual([]); });

const phone = (info) => info.project.name === "chromium-mobile";
const press = (info, target) => phone(info) ? target.tap() : target.click();
const act = (page, name) => page.locator('[data-act="' + name + '"]').filter({ visible: true }).first();
const pos = (page) => page.locator(".pos-btn").filter({ visible: true });
const h1 = (page) => page.locator(".md-h1");
const end = (page) => page.locator(".finished-h1");
const dialog = (page) => page.locator(".modal-window").filter({ visible: true }).first();
const row = (page, name) => page.locator(".proposal-row").filter({ hasText: name });
const line = (page, name) => page.locator(".finished-row:not(.subject-label)").filter({ hasText: name });
const heading = (page, name) => page.locator(".finished-wrap h2").filter({ hasText: name });
/** What the page sends to the review rooms of the team. */
const sent = (page) => { const all = []; page.on("request", (request) => { const found = request.method() === "POST" && /shared-context\/([a-z-]+)$/.exec(new URL(request.url()).pathname); if (found) all.push([found[1], request.postDataJSON()]); }); return all; };
const ends = (all) => all.filter(([name]) => /^(accept|reject)/.test(name)).map(([name]) => name);
const rooms = (page) => { const all = []; page.on("request", (request) => { if (request.method() === "POST" && new URL(request.url()).pathname === "/api/context-hub/review") all.push(request.postDataJSON().proposal); }); return all; };
const items = async (page) => (await (await page.request.get(hub.origin + "/api/context-hub")).json()).items;
/** The lists of the Hub know these branches in these versions. */
async function known(page, ...made) {
  const here = async () => { const all = await items(page); return made.every((one) => all.some((item) => item.branch === one.branch && item.head === one.head)); };
  if (await here()) return;
  await page.goto(hub.origin + "/?hub=1"); await page.waitForFunction(() => window.state?.ownerMutationNonce);
  await page.evaluate(async () => {
    const project = (await fetch("/api/context-hub")).headers.get("x-context-room-project");
    await fetch("/api/context-hub/refresh", { method: "POST", headers: { "content-type": "application/json", "x-context-room-project": project, "x-context-room-owner-nonce": window.state.ownerMutationNonce }, body: "{}" });
  });
  await expect.poll(here, { timeout: 60_000 }).toBe(true);
}
/** An agent of this device sends a subject. */
function subject(entry, title, files) {
  const made = createLocalDocumentationProposal(entry.folder, { title, description: "Why: " + title + "." });
  for (const [file, body] of Object.entries(files)) { const full = path.join(made.editRoot, file); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, body); }
  submitLocalDocumentationProposal(entry.folder, made.id);
  return made;
}
const whole = (entry, more = "") => hub.origin + "/?hub=1&project=" + encodeURIComponent(entry.id) + "&view=proposal&proposal=project" + more;
const inBranch = (entry, made, title) => "@" + made.branch + ":/" + entry.scope + at(title);
const on = (entry, made, title) => whole(entry, "&file=" + encodeURIComponent(inBranch(entry, made, title)));
const old = (entry, made, repositoryId, title = "") => hub.origin + "/?hub=1&project=" + encodeURIComponent(entry.id) + "&view=proposal&proposal=" + encodeURIComponent(made.branch) + "&repositoryId=" + encodeURIComponent(repositoryId) + "&proposalHead=" + made.head + (title ? "&file=" + encodeURIComponent(entry.scope + at(title)) : "");
const decide = async (page, info, name, next) => { await expect(act(page, name)).toBeEnabled({ timeout: 90_000 }); await press(info, act(page, name)); if (next) await expect(h1(page)).toHaveText(next); };
const stop = async (page, info) => { await press(info, act(page, "stop")); await expect(end(page)).toBeVisible(); };
const confirm = async (page, info) => { const ok = dialog(page).getByRole("button", { name: "Put on main" }); await expect(ok).toBeEnabled(); await press(info, ok); };

/** Everything is the real server. "available": what it says of sending a part instead, null for a server that does not know it. "answer": what becomes of an end, by branch: "refused" before the server, "lost" after it. */
async function teamServer(page, branches, { available, answer = {} } = {}) {
  await page.route(/\/api\/shared-context\/(review-files|accept)(\?|$)/, async (route) => {
    const request = route.request(), body = request.method() === "POST" ? request.postDataJSON() : null;
    if (/review-files$/.test(new URL(request.url()).pathname)) {
      if (available === undefined) return route.continue();
      // The answer to a decision brings the list too.
      const response = await route.fetch(body ? { timeout: 120_000 } : { maxRetries: 2 }), value = await response.json(), files = body ? value.reviewFiles : value;
      if (response.ok() && files) { if (available) files.partialSend = available; else delete files.partialSend; }
      return route.fulfill({ response, json: value });
    }
    const what = answer[branches.find((one) => one.head === body.expectedProposalHead)?.branch];
    if (what === "refused") return route.fulfill({ status: 409, json: { error: "Refused: main moved", code: "shared_context_main_moved" } });
    if (what === "lost") { await route.fetch({ timeout: 120_000 }); return route.abort("failed"); }
    return route.continue();
  });
}

test("work of this device and branches of the team are one line on the start page, in the list, on the project and in the search", async ({ page }, info) => {
  const entry = T.Aspen, one = entry.propose(written("Ada", "Alpha", "Bravo"), { title: "Retry rules" }), two = entry.propose(written("Lin", "Charlie"), { title: "Release notes" });
  subject(entry, "Glossary", { "docs/glossary.md": short("Glossary") });
  await known(page, one, two);
  const address = /[?&]view=proposal&(.*&)?proposal=project(&|$)/, under = /^Glossary, (Retry rules|Release notes) \+ 1 · 4 files · From an agent · Shared$/;
  for (const url of [hub.page(""), hub.list]) {
    await page.goto(url);
    await expect(row(page, "Aspen")).toHaveCount(1, { timeout: 60_000 });
    await expect(row(page, "Aspen").locator(".proposal-sub")).toHaveText(under);
    await expect(page.locator(".proposal-row").filter({ hasText: /^(Retry rules|Release notes|Glossary)/ })).toHaveCount(0);
    for (const link of await row(page, "Aspen").locator("a").all()) await expect(link).toHaveAttribute("href", address);
  }
  if (!phone(info)) {
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("Release notes");
    const found = page.locator('[role="option"], .goto-row').filter({ hasText: "Release notes" }).filter({ hasText: "Shared" });
    await expect(found.first()).toContainText("Aspen");
    await page.keyboard.press("Escape");
  }
  await page.goto(hub.page(entry.id));
  const strip = page.locator(".review-strip").filter({ hasText: "Shared" });
  await expect(strip).toHaveCount(1, { timeout: 60_000 });
  await expect(strip.locator(".strip-sub")).toHaveText(/^Glossary, (Retry rules|Release notes) \+ 1 · From an agent · Shared$/);
  await press(info, strip.locator("a"));
  await expect(page).toHaveURL(address);
  await expect(pos(page)).toContainText("File 1 of 4");
});

test("each branch is a subject; its room opens when one of its files is read; an old address opens the same page at its file", async ({ page }, info) => {
  const entry = T.Briar, one = entry.propose(written("Ada", "Alpha", "Bravo"), { title: "Retry rules" }), two = entry.propose(written("Lin", "Charlie"), { title: "Release notes" }), opened = rooms(page);
  subject(entry, "Glossary", { "docs/glossary.md": short("Glossary") });
  await known(page, one, two);
  // The Hub prepares a review by itself, and calls it begun: here none is.
  await page.route((url) => url.pathname === "/api/context-hub", async (route) => { const response = await route.fetch(), value = await response.json(); for (const item of value.items || []) if (item.reviewStatus === "in_review") item.reviewStatus = "ready"; await route.fulfill({ response, json: value }); });
  await page.goto(whole(entry));
  await expect(h1(page)).toHaveText("Glossary");
  await press(info, pos(page));
  const menu = page.locator("#fileMenu");
  await expect(menu.locator(".subject-label")).toHaveCount(3);
  await expect(menu.locator(".file-menu-sub")).toContainText("3 subjects · From an agent · Shared");
  await expect(menu.locator(".subject-label").nth(0)).toContainText("Glossary");
  await expect(menu.locator(".subject-label").filter({ hasText: "Retry rules" })).toContainText("Shared");
  // The list comes from the Hub: nothing was opened for it.
  expect(opened).toEqual([]);
  await press(info, menu.locator(".menu-item").filter({ hasText: "Charlie" }).first());
  await expect(h1(page)).toHaveText("Charlie");
  await expect(act(page, "accept")).toBeEnabled({ timeout: 90_000 });
  await expect(page.locator("#reviewProse")).toContainText("Written again by Lin.");
  expect([...new Set(opened)]).toEqual([two.branch]);
  const item = (await items(page)).find((each) => each.branch === one.branch);
  await page.goto(old(entry, one, item.repositoryId, "Bravo"));
  await expect(page).toHaveURL(/[?&]proposal=project(&|$)/);
  await expect(h1(page)).toHaveText("Bravo");
  await expect(act(page, "accept")).toBeEnabled({ timeout: 90_000 });
  await expect(pos(page)).toContainText("of 4");
});

test("the accepted files of a branch go on main while the others wait: two destinations, the same page, nothing read again", async ({ page }, info) => {
  const entry = T.Clover, made = entry.propose(written("Ada", "Alpha", "Bravo", "Charlie"), { title: "Retry rules" }), all = sent(page);
  subject(entry, "Glossary", { "docs/glossary.md": short("Glossary") });
  await known(page, made); await teamServer(page, [made]);
  await page.goto(on(entry, made, "Alpha"));
  await decide(page, info, "accept", "Bravo");
  await decide(page, info, "reject", "Charlie");
  await page.evaluate(() => { window.same = true; });
  await stop(page, info);
  await expect(heading(page, "This project")).toBeVisible(); await expect(heading(page, "Shared")).toBeVisible();
  await expect(act(page, "acceptproposal")).toHaveText("Put 1 file on main");
  await expect(page.locator(".finished-wrap")).toContainText("What you accept can go now, the other files stay in this proposal.");
  await press(info, act(page, "acceptproposal"));
  for (const words of ["Put 1 file on main?", "Your team gets the file you accepted.", "The rejected file stays as it is on main and leaves this proposal.", "The file without a decision stays in this proposal.", "Decisions another person started on it are not kept."]) await expect(dialog(page)).toContainText(words);
  expect(ends(all)).toEqual(["accept-challenge"]);
  expect(entry.main(at("Alpha"))).toBe(short("Alpha"));
  await confirm(page, info);
  await expect(page.locator(".finished-wrap")).toContainText("“Retry rules”: 1 file is now on main.");
  expect([entry.main(at("Alpha")), entry.main(at("Bravo")), entry.main(at("Charlie"))]).toEqual([short("Alpha", by("Ada")), short("Bravo"), short("Charlie")]);
  await expect(line(page, "Alpha")).toHaveCount(0); await expect(line(page, "Bravo")).toHaveCount(0);
  await expect(line(page, "Charlie")).toContainText("Not decided"); await expect(line(page, "Glossary")).toContainText("Not decided");
  const paths = [entry.scope + at("Alpha"), entry.scope + at("Bravo")];
  expect(all.filter(([name]) => /^accept/.test(name)).map(([name, body]) => [name, [...body.paths].sort()])).toEqual([["accept-challenge", paths], ["accept", paths]]);
  // The new version is known, and the last file is decided in it.
  await press(info, page.locator(".finished-row a").filter({ hasText: "Charlie" }));
  await decide(page, info, "accept");
  await expect(line(page, "Charlie")).toContainText("Accepted");
  await press(info, act(page, "acceptproposal"));
  await expect(dialog(page)).toContainText("Your team gets every file change of this proposal.");
  await confirm(page, info);
  await expect(page.locator(".finished-wrap")).toContainText("“Retry rules” is now on main.");
  expect(entry.main(at("Charlie"))).toBe(short("Charlie", by("Ada")));
  await expect(line(page, "Glossary")).toContainText("Not decided");
  expect(await page.evaluate(() => window.same)).toBe(true);
  expect(ends(all)).toEqual(["accept-challenge", "accept", "accept-challenge", "accept"]);
});

test("the text on screen does not jump when a part of its branch goes on main from another tab", async ({ page, context }, info) => {
  const entry = T.Heath, made = entry.propose({ ...written("Ada", "Alpha", "Bravo"), [at("Charlie")]: short("Charlie", Array.from({ length: 90 }, (_, i) => "\nLine " + i + " of a long page.\n").join("")) }, { title: "Retry rules" });
  subject(entry, "Glossary", { "docs/glossary.md": short("Glossary") });
  await known(page, made); await teamServer(page, [made]);
  await page.goto(on(entry, made, "Alpha"));
  await decide(page, info, "accept", "Bravo");
  await stop(page, info);
  await press(info, page.locator(".finished-row a").filter({ hasText: "Charlie" }));
  await expect(page.locator("#reviewProse")).toContainText("Line 80 of a long page.");
  await expect(act(page, "accept")).toBeEnabled({ timeout: 90_000 });
  await stop(page, info);
  await press(info, act(page, "acceptproposal")); await confirm(page, info);
  await expect(page.locator(".finished-wrap")).toContainText("1 file is now on main.");
  await press(info, page.locator(".finished-row a").filter({ hasText: "Charlie" }));
  await expect(page.locator("#reviewProse")).toContainText("Line 80 of a long page.");
  const mark = page.getByText("Line 60 of a long page.");
  await mark.scrollIntoViewIfNeeded();
  const before = (await mark.boundingBox()).y;
  await expect(act(page, "accept")).toBeEnabled({ timeout: 90_000 });
  await page.waitForTimeout(1500);
  expect(Math.abs((await mark.boundingBox()).y - before)).toBeLessThanOrEqual(1);
  void context;
});

test("two branches leave one after the other; the first failure stops, and it is said what is on main; the same file is under each", async ({ page }, info) => {
  allowed = [/status of 409/];
  const entry = T.Dahlia, one = entry.propose(written("Ada", "Alpha", "Bravo"), { title: "Retry rules" }), two = entry.propose(written("Lin", "Bravo", "Charlie"), { title: "Release notes" }), all = sent(page), answer = { [two.branch]: "refused" };
  await known(page, one, two); await teamServer(page, [one, two], { answer });
  await page.goto(on(entry, one, "Bravo"));
  await expect(page.locator('[data-part="checks"]')).toContainText("Also in “Release notes”");
  await page.goto(on(entry, one, "Alpha")); await decide(page, info, "accept");
  await page.goto(on(entry, two, "Charlie")); await decide(page, info, "accept");
  await page.goto(whole(entry, "&review=end"));
  await expect(line(page, "Bravo")).toHaveCount(2);
  await expect(line(page, "Bravo").filter({ hasText: "Also in “Release notes”" })).toHaveCount(1); await expect(line(page, "Bravo").filter({ hasText: "Also in “Retry rules”" })).toHaveCount(1);
  await expect(act(page, "acceptproposal")).toHaveText("Put 2 files on main");
  await press(info, act(page, "acceptproposal"));
  await expect(dialog(page)).toContainText(/Your team gets 1 file of “(Retry rules|Release notes)”, then 1 file of “(Retry rules|Release notes)”\./);
  await confirm(page, info);
  await expect(dialog(page)).toContainText("“Release notes” is not: ");
  const first = /“Retry rules” is on main\./.test(await dialog(page).textContent());
  expect(entry.main(at("Charlie"))).toBe(short("Charlie"));
  expect(entry.main(at("Alpha"))).toBe(first ? short("Alpha", by("Ada")) : short("Alpha"));
  expect(ends(all)).toEqual(first ? ["accept-challenge", "accept", "accept-challenge", "accept"] : ["accept-challenge", "accept"]);
  await press(info, dialog(page).getByRole("button", { name: /Close|Cancel/ }).first());
  await expect(line(page, "Charlie")).toContainText("Accepted");
  // Only a new gesture sends the other one.
  answer[two.branch] = "";
  await press(info, act(page, "acceptproposal")); await confirm(page, info);
  await expect.poll(() => entry.main(at("Charlie"))).toBe(short("Charlie", by("Lin")));
  await expect.poll(() => entry.main(at("Alpha"))).toBe(short("Alpha", by("Ada")));
});

test("the answer of a part is lost: it is found again, and never sent twice", async ({ page }, info) => {
  allowed = [/ERR_FAILED|Load failed|Failed to load|network/i];
  const entry = T.Fern, made = entry.propose(written("Ada", "Alpha", "Bravo"), { title: "Retry rules" }), all = sent(page);
  subject(entry, "Glossary", { "docs/glossary.md": short("Glossary") });
  await known(page, made); await teamServer(page, [made], { answer: { [made.branch]: "lost" } });
  await page.goto(on(entry, made, "Alpha")); await decide(page, info, "accept", "Bravo");
  await stop(page, info);
  const commits = entry.commits();
  await press(info, act(page, "acceptproposal")); await confirm(page, info);
  await expect(page.locator(".finished-wrap")).toContainText("“Retry rules”: 1 file is now on main.");
  await expect(line(page, "Bravo")).toContainText("Not decided");
  expect(entry.commits()).toBe(commits + 1);
  expect(ends(all)).toEqual(["accept-challenge", "accept"]);
});

for (const [name, available, why] of [["a server that does not know it", null, ""], ["a server that says why it cannot", { available: false, reason: "This repository is hosted." }, "This repository is hosted."]]) test("a part cannot go, " + name + ": the whole proposal, when every file is decided", async ({ page }, info) => {
  const entry = T.Fern, title = available ? "Hosted" : "Older server", made = entry.propose(written(title, ...(available ? ["Alpha", "Charlie"] : ["Bravo", "Charlie"])), { title });
  await known(page, made); await teamServer(page, [made], { available });
  await page.goto(on(entry, made, available ? "Alpha" : "Bravo")); await decide(page, info, "accept", "Charlie");
  await stop(page, info);
  await expect(act(page, "acceptproposal")).toHaveCount(0);
  await expect(page.locator(".finished-wrap")).toContainText("The proposal stays in your list until you decide every file." + (why ? " " + why : ""));
  await press(info, line(page, "Charlie").first().locator("a"));
  // A branch of the team has no « Set aside »: refusing is enough.
  await expect(page.locator('[data-act="setaside"]')).toHaveCount(0);
});

test("the repository of the team does not answer: the page of two branches says it", async ({ page }) => {
  allowed = [/status of [45]\d\d/];
  const entry = T.Elder, one = entry.propose(written("Ada", "Alpha"), { title: "Far away" }), two = entry.propose(written("Lin", "Bravo"), { title: "Far too" });
  await known(page, one, two);
  // Its room is opened before: one that never was needs the repository.
  await page.goto(on(entry, one, "Alpha")); await expect(act(page, "accept")).toBeEnabled({ timeout: 90_000 });
  fs.renameSync(entry.remote, entry.remote + ".away");
  try {
    await page.goto(hub.origin + "/?hub=1"); await page.waitForFunction(() => window.state?.ownerMutationNonce);
    await page.evaluate(async () => {
      const project = (await fetch("/api/context-hub")).headers.get("x-context-room-project");
      await fetch("/api/context-hub/refresh", { method: "POST", headers: { "content-type": "application/json", "x-context-room-project": project, "x-context-room-owner-nonce": window.state.ownerMutationNonce }, body: "{}" });
    });
    await page.goto(hub.origin + "/?hub=1");
    await expect(page.locator(".proposal-block .section-meta")).toHaveText(/awaiting review · Offline · Seen at \d\d:\d\d$/, { timeout: 60_000 });
    await page.goto(on(entry, one, "Alpha"));
    await expect(page.locator(".dep-notice").filter({ hasText: "Shared is offline. Review and navigation use cached accepted main @" })).toBeVisible({ timeout: 60_000 });
  } finally { fs.renameSync(entry.remote + ".away", entry.remote); }
});

test("a list that was not confirmed just now says when it was seen, and nothing moves when it is confirmed", async ({ page }) => {
  const entry = T.Elder, one = entry.propose(written("Ada", "Alpha"), { title: "Seen before" }); await known(page, one);
  const at = new Date(); at.setHours(0, 7, 0, 0); let fresh = false;
  await page.route(/\/api\/context-hub(\?|$)/, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch(), value = await response.json(); value.freshness.fresh = fresh;
    for (const team of value.sharedRepositories) Object.assign(team.status, { online: true, syncedAt: at.toISOString() });
    return route.fulfill({ response, json: value });
  });
  const meta = page.locator(".proposal-block .section-meta"), first = page.locator(".proposal-row").first();
  await page.goto(hub.origin + "/?hub=1"); await expect(meta).toHaveText(/awaiting review · Seen at 00:07$/); const before = await first.boundingBox();
  fresh = true; await page.goto(hub.origin + "/?hub=1"); await expect(meta).toHaveText(/awaiting review$/); expect((await first.boundingBox()).y).toBe(before.y);
});

// ---------- Snooze, one branch at a time ----------
const attention = async (page) => (await (await page.request.get(hub.origin + "/api/context-hub")).json()).attention;
const snoozed = (page) => page.locator("#snoozedLink");
const reads = (page, title) => expect(page.locator("#reviewProse")).toContainText(title, { timeout: 90_000 });
/** The menu of the line of a project in the full list, then its window. */
async function openSnooze(page, name) {
  await page.goto(hub.list);
  await expect(row(page, name)).toHaveCount(1, { timeout: 60_000 });
  await page.locator("[data-item]").filter({ hasText: name }).click({ button: "right" });
  await page.locator("#changeMenu").getByRole("menuitem", { name: "Snooze…" }).click();
  await expect(dialog(page)).toContainText("Snooze “");
}
/** What the server writes down when this version of a branch is snoozed. */
async function putAway(page, made, until = new Date(Date.now() + 3_600_000).toISOString()) {
  const { id } = (await items(page)).find((one) => one.branch === made.branch);
  await page.goto(hub.origin + "/?hub=1"); await page.waitForFunction(() => window.state?.ownerMutationNonce);
  expect(await page.evaluate(async ({ id, revisionToken, until }) => {
    const answer = await fetch("/api/context-hub"), { attention } = await answer.json();
    return (await fetch("/api/context-hub/reviews/snooze", { method: "POST", headers: { "content-type": "application/json", "x-context-room-project": answer.headers.get("x-context-room-project"), "x-context-room-owner-nonce": window.state.ownerMutationNonce }, body: JSON.stringify({ until, items: [{ id, revisionToken }], expectedRevision: attention.revision }) })).status;
  }, { id, revisionToken: "shared:" + made.head, until })).toBe(200);
  return id;
}

test("the only branch of a project is snoozed from the list, and return now brings it back", async ({ page }, info) => {
  const entry = T.Juniper, made = entry.propose(written("Ada", "Alpha"), { title: "Lonely words" });
  await known(page, made);
  await openSnooze(page, "Lonely words");
  await expect(dialog(page).locator(".is-list")).toHaveCount(0);
  await press(info, page.locator(".modal-backdrop [data-ok]"));
  await expect(page.locator("#toast")).toHaveText("1 change comes back tomorrow");
  await expect(row(page, "Lonely words")).toHaveCount(0);
  expect(Object.values((await attention(page)).snoozes).map((one) => one.revisionToken)).toEqual(["shared:" + made.head]);
  await page.reload();
  await press(info, snoozed(page));
  await press(info, dialog(page).getByRole("button", { name: "Return now: Lonely words" }));
  await expect(dialog(page)).toContainText("Nothing is snoozed.");
  await page.keyboard.press("Escape");
  await expect(row(page, "Lonely words")).toHaveCount(1);
});

test("a snoozed branch leaves the proposal of its project while the others wait; its address opens it; it comes back by hand, or with a new version", async ({ page }, info) => {
  const entry = T.Larch, one = entry.propose(written("Ada", "Alpha"), { title: "Retry rules" }), two = entry.propose(written("Lin", "Bravo"), { title: "Release notes" }), away = entry.propose(written("Kim", "Charlie"), { title: "Winter plan" });
  await known(page, one, two, away);
  const { repositoryId } = (await items(page)).find((each) => each.branch === away.branch);
  // The page is open on the project when the branch is snoozed elsewhere.
  await page.goto(on(entry, away, "Charlie")); await reads(page, "Written again by Kim.");
  await expect(pos(page)).toContainText("of 3");
  const other = await page.context().newPage(), id = await putAway(other, away);
  await other.close();
  // The server does not announce a snooze: the page learns it when it reads the Hub again.
  await page.evaluate(async () => (await import(performance.getEntriesByType("resource").find((one) => /\/juice\/socle\.js/.test(one.name)).name)).refreshHub());
  await expect(pos(page)).toContainText("of 2", { timeout: 90_000 });
  await expect(h1(page)).not.toHaveText("Charlie");
  // The lists and their numbers.
  for (const url of [hub.page(""), hub.list]) {
    await page.goto(url);
    await expect(row(page, "Larch").locator(".proposal-sub")).toHaveText(/^(Retry rules, Release notes|Release notes, Retry rules) · 2 files · Shared$/, { timeout: 60_000 });
    await expect(page.getByText("Winter plan")).toHaveCount(0);
  }
  await page.goto(hub.page(entry.id));
  await expect(page.locator(".review-strip").filter({ hasText: "Shared" }).locator(".strip-sub")).toHaveText(/^(Retry rules, Release notes|Release notes, Retry rules) · Shared$/, { timeout: 60_000 });
  await page.goto(whole(entry));
  await expect(pos(page)).toContainText("File 1 of 2", { timeout: 60_000 });
  // Its own address opens it, alone.
  await page.goto(old(entry, away, repositoryId));
  await reads(page, "Written again by Kim.");
  await expect(pos(page)).toContainText("File 1 of 1");
  // The window names it, alone; Return now joins it again.
  await page.goto(hub.list);
  await expect(snoozed(page)).toHaveText("1 snoozed", { timeout: 60_000 });
  await press(info, snoozed(page));
  await expect(dialog(page).locator(".decision-row")).toHaveCount(1);
  await expect(dialog(page).locator(".decision-row")).toContainText("Winter plan · Larch · comes back");
  await press(info, dialog(page).getByRole("button", { name: "Return now: Winter plan" }));
  await expect(dialog(page)).toContainText("Nothing is snoozed.");
  await page.keyboard.press("Escape");
  await expect(row(page, "Larch").locator(".proposal-sub")).toContainText("+ 1 · 3 files · Shared");
  // Its head moves: it waits again.
  await putAway(page, away);
  await page.goto(hub.list);
  await expect(row(page, "Larch").locator(".proposal-sub")).toContainText("2 files", { timeout: 60_000 });
  away.again(written("Kim, twice", "Charlie"));
  await known(page, away);
  await page.goto(hub.list);
  await expect(row(page, "Larch").locator(".proposal-sub")).toContainText("3 files", { timeout: 60_000 });
  await expect(snoozed(page)).toHaveCount(0);
  // Everything is snoozed: the proposal stays whole, in the window and at its address.
  for (const made of [one, two, away]) await putAway(page, made);
  await page.goto(hub.list);
  await expect(snoozed(page)).toHaveText("1 snoozed", { timeout: 60_000 });
  await expect(row(page, "Larch")).toHaveCount(0);
  await page.goto(whole(entry));
  await expect(pos(page)).toContainText("of 3", { timeout: 60_000 });
  expect(Object.keys((await attention(page)).snoozes)).toContain(id);
  await page.goto(hub.list); await press(info, snoozed(page));
  await press(info, dialog(page).getByRole("button", { name: "Return now: Larch" }));
  await expect(dialog(page)).toContainText("Nothing is snoozed.");
});

test("one branch among several is snoozed from the page: the window asks which one", async ({ page }, info) => {
  const entry = T.Maple, one = entry.propose(written("Ada", "Alpha"), { title: "Autumn words" }), two = entry.propose(written("Lin", "Bravo"), { title: "Spring words" });
  subject(entry, "Glossary", { "docs/glossary.md": short("Glossary") });
  await known(page, one, two);
  await openSnooze(page, "Maple");
  const which = dialog(page).getByRole("radiogroup", { name: "What to snooze" });
  await expect(which.getByRole("radio")).toHaveCount(3);
  await expect(which.getByRole("radio", { name: "The whole proposal" })).toBeChecked();
  await press(info, which.getByRole("radio", { name: "Spring words" }));
  await expect(which.getByRole("radio", { name: "Spring words" })).toBeChecked();
  await press(info, page.locator(".modal-backdrop [data-ok]"));
  await expect(page.locator("#toast")).toHaveText("“Spring words” comes back tomorrow");
  await expect(row(page, "Maple").locator(".proposal-sub")).toHaveText("Glossary, Autumn words · 2 files · From an agent · Shared");
  expect(Object.values((await attention(page)).snoozes).map((each) => each.revisionToken)).toEqual(["shared:" + two.head]);
  await press(info, snoozed(page));
  await press(info, dialog(page).getByRole("button", { name: "Return now: Spring words" }));
  await expect(dialog(page)).toContainText("Nothing is snoozed.");
  await page.keyboard.press("Escape");
  await expect(row(page, "Maple").locator(".proposal-sub")).toContainText("3 files");
});

for (const theme of ["light", "dark"]) test("drawing, targets and contrast, " + theme, async ({ page }, info) => {
  const entry = T.Clover, made = entry.propose(written(theme, "Alpha", "Bravo"), { title: "Billing words " + theme, name: "billing-" + theme }), other = entry.propose(written(theme + " again", "Bravo", "Charlie"), { title: "Support hours " + theme, name: "support-" + theme });
  await page.emulateMedia({ colorScheme: theme });
  subject(entry, "Style guide " + theme, { ["docs/style-" + theme + ".md"]: short("Style " + theme) });
  await known(page, made, other); await teamServer(page, [made, other]);
  await page.goto(on(entry, made, "Alpha")); await decide(page, info, "accept");
  await expect(page.locator(".md-h1")).not.toHaveText("Alpha");
  await page.goto(on(entry, made, "Bravo"));
  await expect(act(page, "accept")).toBeEnabled({ timeout: 90_000 });
  const sizes = phone(info) ? [[390, 844]] : [[1440, 900], [820, 1180], [390, 844]];
  const look = async (name) => {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height }); await page.waitForTimeout(400);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      expect((await new AxeBuilder({ page }).include("#screen").analyze()).violations.map((one) => one.id + " " + one.nodes.map((node) => node.target).join(" | "))).toEqual([]);
      if (phone(info)) expect(await page.locator("#screen button, #screen .finished-wrap a").evaluateAll((all) => all.filter((node) => node.offsetParent && (node.offsetHeight < 44 || node.offsetWidth < 44)).map((node) => node.outerHTML.slice(0, 120)))).toEqual([]);
      await page.screenshot({ path: info.outputPath([name, width, theme].join("-") + ".png") });
    }
  };
  await look("file");
  await press(info, pos(page)); await look("menu"); await page.keyboard.press("Escape");
  await stop(page, info); await look("end");
  await press(info, act(page, "acceptproposal")); await expect(dialog(page)).toContainText("on main?"); await look("window");
  await page.keyboard.press("Escape");
  await expect(act(page, "acceptproposal")).toBeFocused();
});
