import { execFileSync } from "node:child_process";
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
// The gesture that sends a part of a branch is played here, as its contract says it (teamServer); everything else is the real server.
const expect = quick.configure({ timeout: 40_000 });
const short = (title, more = "") => "# " + title + "\n\nThis page says how " + title.toLowerCase() + " works.\n" + more;
const at = (title) => "docs/" + slug(title) + ".md", by = (name) => "\nWritten again by " + name + ".\n";
const docs = (...titles) => Object.fromEntries(titles.map((title) => [at(title), short(title)]));
const written = (name, ...titles) => Object.fromEntries(titles.map((title) => [at(title), short(title, by(name))]));
const teams = { Aspen: docs("Alpha", "Bravo", "Charlie", "Delta"), Briar: docs("Alpha", "Bravo", "Charlie"), Clover: docs("Alpha", "Bravo", "Charlie"), Dahlia: docs("Alpha", "Bravo", "Charlie"), Elder: docs("Alpha", "Bravo"), Fern: docs("Alpha", "Bravo", "Charlie"), Heath: docs("Alpha", "Bravo", "Charlie") };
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

/** The end of a part of a branch, as its contract says: the paths are exactly the decided files; main gets the accepted ones; the branch goes on with the files that wait.
 * "available": what the server says of it, null for a server that does not know it. "answer": what becomes of the answer to an end, by branch. */
async function teamServer(page, entry, branches, { available = { available: true }, answer = {} } = {}) {
  const views = new Map(), lists = new Map(), over = new Map(), challenges = new Map(), roomOf = (url) => new URL(url).pathname.split("/api/shared-context/")[0];
  const git = (made, ...args) => String(execFileSync("git", ["-C", made.root, "-c", "user.name=Demo", "-c", "user.email=demo@example.invalid", ...args], { stdio: ["ignore", "pipe", "pipe"] })).trim();
  const fail = (route, status, code, details) => route.fulfill({ status, json: { error: "Refused: " + code, code, details } });
  await page.route((url) => url.pathname === "/api/context-hub/review", async (route) => {
    const response = await route.fetch({ maxRetries: 2 }), value = await response.json();
    if (value.review) views.set(new URL(value.url, hub.origin).pathname.replace(/\/$/, ""), value.review);
    await route.fulfill({ response, json: value });
  });
  await page.route(/\/api\/shared-context\/(review-files|accept-challenge|accept)(\?|$)/, async (route) => {
    const request = route.request(), room = roomOf(request.url()), name = new URL(request.url()).pathname.split("/").pop(), body = request.method() === "POST" ? request.postDataJSON() : null;
    if (name === "review-files") {
      if (over.has(room)) return body ? fail(route, 409, "shared_context_review_stale") : route.fulfill({ json: { files: [], accepted: over.get(room) } });
      const response = await route.fetch(body ? {} : { maxRetries: 2 }), value = await response.json(), list = body ? value.reviewFiles : value;
      if (list?.files) lists.set(room, list.files);
      if (!body && response.ok() && available) value.partialSend = available;
      return route.fulfill({ response, json: value });
    }
    const made = branches.find((one) => one.head === body.expectedProposalHead);
    if (name === "accept" && answer[made?.branch] === "refused") return fail(route, 409, "shared_context_main_moved");
    if (!body.paths) return route.continue();
    const decided = (lists.get(room) || []).filter((f) => f.decision).map((f) => f.path), short = (list) => list.map((one) => one.slice(entry.scope.length));
    if ([...body.paths].sort().join() !== decided.sort().join()) return fail(route, 409, "shared_context_partial_selection_changed", { decided });
    const files = lists.get(room), kept = short(files.filter((f) => f.decision === "accepted").map((f) => f.path)), refused = short(files.filter((f) => f.decision === "rejected").map((f) => f.path)), left = files.filter((f) => !f.decision).map((f) => f.path);
    if (!kept.length) return fail(route, 409, "shared_context_partial_nothing_to_send");
    const { authorityId, proposal, proposalHead, defaultBranch = "main" } = views.get(room);
    if (name === "accept-challenge") { const id = "partial-" + challenges.size; challenges.set(id, [...body.paths].join()); return route.fulfill({ json: { challengeId: id, action: "accept", proposalHead, authorityId } }); }
    if (challenges.get(body.challengeId) !== [...body.paths].join()) return fail(route, 409, "shared_context_challenge_invalid");
    challenges.delete(body.challengeId);
    entry.advance(Object.fromEntries(kept.map((file) => [file, git(made, "show", made.head + ":" + entry.scope + file) + "\n"])));
    const commit = String(execFileSync("git", ["-C", entry.remote, "rev-parse", "main"])).trim();
    git(made, "fetch", "-q", entry.remote, "main"); const words = git(made, "log", "-1", "--format=%B"); git(made, "merge", "-q", "-m", words, "FETCH_HEAD");
    if (refused.length) { git(made, "checkout", "-q", commit, "--", ...refused.map((file) => entry.scope + file)); git(made, "commit", "-q", "-m", words); }
    // The branch, and the one that says it is still open.
    const heads = Object.entries(entry.branches()).filter(([, head]) => head === made.head).map(([name]) => name);
    git(made, "push", "-q", entry.remote, ...heads.map((name) => "HEAD:refs/heads/" + name));
    made.head = git(made, "rev-parse", "HEAD");
    const partial = { sent: body.paths.filter((one) => kept.includes(one.slice(entry.scope.length))), rejected: refused.map((file) => entry.scope + file), remaining: left, head: made.head };
    over.set(room, { commit, partial });
    if (answer[made.branch] === "lost") return route.abort("failed");
    return route.fulfill({ json: { accepted: true, deliveryVerified: true, proposal, proposalHead, commit, verifiedRemoteHead: commit, defaultBranch, hubRefresh: { status: "pending" }, flashToken: "a".repeat(32), partial } });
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
  await known(page, made); await teamServer(page, entry, [made]);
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
  await known(page, made); await teamServer(page, entry, [made]);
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
  await known(page, one, two); await teamServer(page, entry, [one, two], { answer });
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
  await known(page, made); await teamServer(page, entry, [made], { answer: { [made.branch]: "lost" } });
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
  await known(page, made); await teamServer(page, entry, [made], { available });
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
    await page.goto(on(entry, one, "Alpha"));
    await expect(page.locator(".dep-notice").filter({ hasText: "Shared is offline. Review and navigation use cached accepted main @" })).toBeVisible({ timeout: 60_000 });
  } finally { fs.renameSync(entry.remote + ".away", entry.remote); }
});

for (const theme of ["light", "dark"]) test("drawing, targets and contrast, " + theme, async ({ page }, info) => {
  const entry = T.Clover, made = entry.propose(written(theme, "Alpha", "Bravo"), { title: "Billing words " + theme, name: "billing-" + theme }), other = entry.propose(written(theme + " again", "Bravo", "Charlie"), { title: "Support hours " + theme, name: "support-" + theme });
  await page.emulateMedia({ colorScheme: theme });
  subject(entry, "Style guide " + theme, { ["docs/style-" + theme + ".md"]: short("Style " + theme) });
  await known(page, made, other); await teamServer(page, entry, [made, other]);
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
