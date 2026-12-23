import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { juiceHub, slug } from "./juice-hub.mjs";

// The new page (/?ui=juice), review of a proposal of a team. The repository is a bare one on this disk: after each decision, its own branches are read.
const short = (title, more = "") => "# " + title + "\n\nThis page says how " + title.toLowerCase() + " works.\n" + more;
const NEW = "\nWritten again by an agent.\n", file = (title) => "docs/" + slug(title) + ".md";
const docs = (...titles) => Object.fromEntries(titles.map((title) => [file(title), short(title)]));
const rewrite = (...titles) => Object.fromEntries(titles.map((title) => [file(title), short(title, NEW)]));
const PLAN = (first, second) => "# Plan\n\nThe team ships every " + (first ? "single" : "second") + " week.\n\n## Steps\n\nFreeze the branch, then run the checks.\n\nThe build stays in the archive for " + (second ? "two years" : "a year") + ".\n\n## Contacts\n\nAsk the release desk.\n";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64");
const many = Array.from({ length: 45 }, (_, i) => "Page " + String(i + 1).padStart(2, "0"));
const teams = {
  Acacia: docs("Alpha", "Bravo", "Charlie"), Birch: { "docs/plan.md": PLAN() }, Cedar: docs("Alpha", "Bravo"), Elm: docs("Alpha", "Bravo"), Fir: docs("Alpha"), Gorse: docs("Alpha"), Hazel: docs("Alpha", "Bravo"),
  Iris: docs("Alpha"), Juniper: docs("Alpha"), Larch: { ...docs("Old", "Guide", "Zulu"), "docs/guide.md": "# Guide\n\nOne long line.\n\nTwo long lines.\n\nThree long lines.\n" }, Maple: docs(...many), Oak: docs("Alpha", "Bravo"), Poplar: docs("Alpha", "Bravo"), Rowan: docs("Alpha", "Bravo"), Spruce: docs("Alpha", "Bravo"), Tansy: docs("Alpha"),
};
// Each opening reads real Git repositories.
test.describe.configure({ timeout: 240_000 });
let hub, T;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub({ teams }); T = hub.teams; });
test.afterAll(async () => { await hub?.close(); });

let problems, allowed;
const watch = (page) => {
  page.on("console", (message) => { if (["error", "warning"].includes(message.type())) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
};
test.beforeEach(async ({ page }) => { problems = []; allowed = []; watch(page); });
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks/.test(text) && !allowed.some((one) => one.test(text)))).toEqual([]); });

const phone = (info) => info.project.name === "chromium-mobile";
const repositoryOf = async (page, entry, made) => (await (await page.request.get(hub.origin + "/api/context-hub")).json()).items.find((item) => item.type === "shared" && item.branch === made.branch);
/** What the button « Refresh » of the lists does: the repository of the team is read again. */
const reread = (page) => page.evaluate(async () => {
  const project = (await fetch("/api/context-hub")).headers.get("x-context-room-project");
  const answer = await fetch("/api/context-hub/refresh", { method: "POST", headers: { "content-type": "application/json", "x-context-room-project": project, "x-context-room-owner-nonce": window.state.ownerMutationNonce }, body: "{}" });
  if (!answer.ok) throw new Error(await answer.text());
});
const urlOf = (entry, made, repositoryId, at = "") => hub.origin + "/?ui=juice&hub=1&project=" + encodeURIComponent(entry.id) + "&view=proposal&proposal=" + encodeURIComponent(made.branch) + "&repositoryId=" + encodeURIComponent(repositoryId) + "&proposalHead=" + made.head + (at ? "&file=" + encodeURIComponent(entry.scope + at) : "");
const act = (page, name) => page.locator('[data-act="' + name + '"]').filter({ visible: true }).first();
const status = (page) => page.locator(".review-status").filter({ visible: true });
const dialog = (page) => page.locator(".modal-window").filter({ visible: true }).first();
const pos = (page) => page.locator(".pos-btn").filter({ visible: true });
const end = (page) => page.locator(".finished-h1");
const sub = (page) => page.locator(".finished-sub");
const results = (page) => page.locator(".finished-result");
/** The Hub knows the proposal. Its lists read the repository of the team only when someone refreshes them, so this does it when the news is late. */
const known = async (page, entry, made) => {
  let item; const here = async () => Boolean(item = await repositoryOf(page, entry, made));
  await expect.poll(here, { timeout: 15_000 }).toBe(true).catch(async () => {
    await page.goto(hub.origin + "/?ui=juice&hub=1"); await page.waitForFunction(() => window.state?.ownerMutationNonce);
    await reread(page); await expect.poll(here, { timeout: 60_000 }).toBe(true);
  });
  return item;
};
const open = async (page, entry, made, at = "", place = "") => {
  const item = await known(page, entry, made);
  await page.goto(urlOf(entry, made, item.repositoryId, at)); await expect(act(page, "accept")).toBeEnabled({ timeout: 90_000 });
  if (place) await expect(pos(page)).toContainText(place);
  return item;
};
const accept = async (page, next) => { await expect(act(page, "accept")).toBeEnabled(); await act(page, "accept").click(); await expect(next === "end" ? end(page) : pos(page)).toContainText(next === "end" ? "Every file is reviewed" : next); };
/** The gestures the page sends about the whole proposal. */
const sent = (page) => { const all = []; page.on("request", (request) => { const found = request.method() === "POST" && /shared-context\/([a-z-]+)$/.exec(new URL(request.url()).pathname); if (found) all.push(found[1]); }); return all; };
const confirm = async (page, name) => { const ok = dialog(page).getByRole("button", { name }); await expect(ok).toBeEnabled(); await ok.click(); };
const rejectedBranch = (entry, made) => Object.entries(entry.branches()).find(([name, commit]) => name.startsWith("rejected/") && commit === made.head)?.[0];

test("three files, one refused: nothing is on main before the last gesture, then main has exactly what was kept", async ({ page }) => {
  const entry = T.Acacia, made = entry.propose(rewrite("Alpha", "Bravo", "Charlie")), all = sent(page), commits = entry.commits();
  await open(page, entry, made, "", "File 1 of 3");
  await expect(page.locator(".md-eyebrow")).toHaveText("Shared proposal · Clarify the pricing page");
  await expect(page.locator(".md-path")).toHaveText("docs/alpha.md");
  await expect(status(page)).toContainText("Says clearly what a seat costs");
  expect(all).toEqual([]);
  await pos(page).click();
  await expect(page.locator("#fileMenu .file-menu-sub")).toContainText("Acacia · Shared · ");
  await expect(page.locator("#fileMenu .menu-item").first()).toContainText("Modified");
  await page.keyboard.press("Escape");
  await accept(page, "File 2 of 3");
  await expect(act(page, "reject")).toBeEnabled();
  await act(page, "reject").click();
  await expect(pos(page)).toContainText("File 3 of 3");
  await page.reload();
  await expect(pos(page)).toContainText("File 3 of 3");
  await accept(page, "end");
  await expect(results(page)).toHaveText(["Accepted", "Rejected", "Accepted"]);
  await expect(sub(page)).toHaveText("Clarify the pricing page · 2 accepted · 1 rejected. Nothing is on main yet.");
  expect(entry.main("docs/alpha.md")).toBe(short("Alpha"));
  expect(all.filter((name) => /accept|reject/.test(name))).toEqual([]);
  await act(page, "acceptproposal").click();
  await expect(dialog(page)).toContainText("Put this proposal on main?");
  await expect(dialog(page)).toContainText("The rejected file stays as it is on main.");
  expect(entry.commits()).toBe(commits);
  await confirm(page, "Put on main");
  await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
  await expect(sub(page)).toHaveText("Clarify the pricing page is now on main. Your team and their agents read this version.");
  expect([entry.main("docs/alpha.md"), entry.main("docs/bravo.md"), entry.main("docs/charlie.md")]).toEqual([short("Alpha", NEW), short("Bravo"), short("Charlie", NEW)]);
  expect(all.filter((name) => /accept|reject/.test(name))).toEqual(["accept-challenge", "accept"]);
  await page.reload();
  await expect(end(page)).toHaveText("On main");
  await page.getByRole("link", { name: "Back to Acacia" }).click();
  await expect(page).toHaveURL(/project=/);
  await expect(page.getByText("Clarify the pricing page")).toHaveCount(0);
});

test("one passage kept, one refused: main gets that text; a decision is taken back before", async ({ page }) => {
  const entry = T.Birch, made = entry.propose({ "docs/plan.md": PLAN(true, true) });
  await open(page, entry, made);
  const passages = page.locator(".diff-passage");
  await expect(passages).toHaveCount(2);
  await passages.nth(0).getByRole("button", { name: "Accept this change" }).click();
  await expect(passages).toHaveCount(1);
  await expect(act(page, "accept")).toBeEnabled();
  await passages.nth(0).getByRole("button", { name: "Reject this change" }).click();
  await expect(end(page)).toHaveText("Every file is reviewed");
  await page.getByRole("button", { name: "Unreview Plan" }).click();
  await expect(status(page)).toContainText(/is back in review|corrected this text/);
  await expect(act(page, "accept")).toBeEnabled();
  await expect(act(page, "accept")).toContainText("Save and accept");
  await accept(page, "end");
  await page.locator(".finished-title a").click();
  await expect(status(page)).toHaveText("You accepted this file.");
  await expect(page.locator("#reviewProse")).toContainText("every single week");
  await expect(page.locator("#reviewProse")).toContainText("for a year");
  await page.goBack();
  await act(page, "acceptproposal").click();
  await confirm(page, "Put on main");
  await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
  expect(entry.main("docs/plan.md")).toBe(PLAN(true, false));
});

test("the whole proposal is rejected: main does not move, the exact version is archived", async ({ page }) => {
  const entry = T.Cedar, made = entry.propose(rewrite("Alpha", "Bravo")), commits = entry.commits(), all = sent(page);
  await open(page, entry, made);
  await pos(page).click();
  await page.locator("#fileMenu .menu-item").filter({ hasText: "Reject the whole proposal" }).click();
  await expect(dialog(page)).toContainText("Reject this proposal?");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  expect(all.filter((name) => name === "reject")).toEqual([]);
  await pos(page).click();
  await page.locator("#fileMenu .menu-item").filter({ hasText: "Reject the whole proposal" }).click();
  await confirm(page, "Reject proposal");
  await expect(end(page)).toHaveText("Proposal rejected", { timeout: 60_000 });
  await expect(sub(page)).toHaveText("Nothing went on main. The exact version of Clarify the pricing page stays archived.");
  expect(entry.commits()).toBe(commits);
  expect(entry.main("docs/alpha.md")).toBe(short("Alpha"));
  expect(rejectedBranch(entry, made)).toBeTruthy();
});

test("every file refused: only the rejection is possible", async ({ page }) => {
  const entry = T.Fir, made = entry.propose(rewrite("Alpha"));
  await open(page, entry, made);
  await act(page, "reject").click();
  await expect(sub(page)).toContainText("No accepted change remains: reject the proposal to close it.");
  await expect(page.locator('[data-act="acceptproposal"]')).toHaveCount(0);
  await act(page, "rejectproposal").click();
  await confirm(page, "Reject proposal");
  await expect(end(page)).toHaveText("Proposal rejected", { timeout: 60_000 });
  expect(rejectedBranch(entry, made)).toBeTruthy();
});

test("a double tap sends one decision and confirms nothing by itself", async ({ page }) => {
  const entry = T.Elm, made = entry.propose(rewrite("Alpha", "Bravo")), all = sent(page), commits = entry.commits();
  await open(page, entry, made);
  await act(page, "accept").dblclick();
  await expect(pos(page)).toContainText("File 2 of 2");
  await accept(page, "end");
  await act(page, "acceptproposal").dblclick();
  await expect(dialog(page)).toContainText("Put this proposal on main?");
  await page.waitForTimeout(700);
  expect(entry.commits()).toBe(commits);
  expect(all.filter((name) => name === "accept")).toEqual([]);
  await dialog(page).getByRole("button", { name: "Put on main" }).dblclick();
  await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
  expect(all.filter((name) => name === "accept")).toHaveLength(1);
  expect(entry.commits()).toBe(commits + 1);
});

test("two tabs: the second one cannot decide what the first one put on main", async ({ page, context }) => {
  allowed = [/status of 4\d\d/];
  const entry = T.Gorse, made = entry.propose(rewrite("Alpha")), commits = entry.commits();
  await open(page, entry, made);
  await accept(page, "end");
  const other = await context.newPage(); watch(other);
  await other.goto(page.url());
  await expect(end(other)).toHaveText("Every file is reviewed", { timeout: 40_000 });
  await act(other, "acceptproposal").click();
  await expect(dialog(other)).toContainText("Put this proposal on main?");
  await act(page, "acceptproposal").click();
  await confirm(page, "Put on main");
  await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
  await dialog(other).getByRole("button", { name: "Put on main" }).click();
  await expect.poll(async () => await dialog(other).count() ? await dialog(other).innerText() : await end(other).innerText(), { timeout: 60_000 }).toMatch(/On main|Accepted|changed meanwhile|already|challenge|confirmation/i);
  expect(entry.commits()).toBe(commits + 1);
  expect(entry.main("docs/alpha.md")).toBe(short("Alpha", NEW));
});

test("a newer version arrives during the reading: the old one cannot be decided", async ({ page }) => {
  allowed = [/status of 4\d\d/];
  const entry = T.Hazel, made = entry.propose(rewrite("Alpha", "Bravo")), commits = entry.commits(), all = sent(page);
  await open(page, entry, made);
  await accept(page, "File 2 of 2");
  const old = made.head;
  made.again({ [file("Bravo")]: short("Bravo", NEW + "\nOnce more.\n") });
  await expect(act(page, "accept")).toBeEnabled();
  await act(page, "accept").click();
  await expect(sub(page)).toHaveText("This proposal has a newer version. You cannot decide on the old one.", { timeout: 60_000 });
  await expect(page.locator('[data-act="accept"], [data-act="acceptproposal"]').filter({ visible: true })).toHaveCount(0);
  await act(page, "refreshstatus").click();
  await expect(page).toHaveURL(new RegExp("proposalHead=" + made.head), { timeout: 40_000 });
  await expect(act(page, "accept")).toBeEnabled({ timeout: 40_000 });
  expect(made.head).not.toBe(old);
  await pos(page).click();
  await expect(page.locator("#fileMenu .pending-dot")).toHaveCount(2);
  expect(entry.commits()).toBe(commits);
  expect(all.filter((name) => /^(accept|reject)/.test(name))).toEqual([]);
});

test("the answer of « Put on main » is lost: it is verified, never sent again", async ({ page }) => {
  allowed = [/ERR_FAILED|Load failed|Failed to load|network/i];
  const entry = T.Iris, made = entry.propose(rewrite("Alpha")), commits = entry.commits(), all = sent(page);
  await open(page, entry, made);
  await accept(page, "end");
  await page.route(/shared-context\/accept$/, async (route) => { await route.fetch(); await route.abort(); });
  await act(page, "acceptproposal").click();
  await confirm(page, "Put on main");
  await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
  expect(all.filter((name) => name === "accept")).toHaveLength(1);
  expect(entry.commits()).toBe(commits + 1);
});

test("the gesture never reached the server: main is not said, and the person can try again", async ({ page }) => {
  allowed = [/ERR_FAILED|Load failed|Failed to load|network/i];
  const entry = T.Juniper, made = entry.propose(rewrite("Alpha")), commits = entry.commits(), all = sent(page);
  await open(page, entry, made);
  await accept(page, "end");
  await page.route(/shared-context\/accept$/, (route) => route.abort());
  await act(page, "acceptproposal").click();
  await confirm(page, "Put on main");
  await expect(dialog(page)).toContainText("Main is not confirmed.", { timeout: 60_000 });
  await expect(dialog(page).getByRole("button", { name: "Put on main" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(sub(page)).toContainText("main is not confirmed");
  await expect(page.locator('[data-act="acceptproposal"]')).toHaveCount(0);
  expect(entry.commits()).toBe(commits);
  await page.unroute(/shared-context\/accept$/);
  await act(page, "refreshstatus").click();
  await expect(sub(page)).toContainText("Nothing is on main yet.", { timeout: 60_000 });
  expect(all.filter((name) => name === "accept")).toHaveLength(1);
  await act(page, "acceptproposal").click();
  await confirm(page, "Put on main");
  await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
  expect(entry.commits()).toBe(commits + 1);
});

test("created, removed, renamed, and a picture that is decided whole", async ({ page }) => {
  const entry = T.Larch, made = entry.propose({ "docs/fresh.md": short("Fresh"), "docs/old.md": null, "docs/dot.png": PNG });
  made.rename("docs/guide.md", "docs/handbook.md");
  await open(page, entry, made, "", "File 1 of 4");
  await pos(page).click();
  await expect(page.locator("#fileMenu [data-act=pick]")).toHaveText([/Dot.*Created/i, /Fresh.*Created/, /Handbook.*Renamed/, /Old.*Deleted/]);
  await page.keyboard.press("Escape");
  await expect(page.locator(".md-h1")).toHaveText(/Dot/i);
  await expect(page.locator(".diff-passage")).toHaveCount(0);
  await expect(page.getByText("Draw in Context Room")).toHaveCount(0);
  await accept(page, "File 2 of 4");
  await accept(page, "File 3 of 4");
  await accept(page, "File 4 of 4");
  await expect(page.locator(".dep-notice")).toContainText("this file leaves the project when the proposal goes on main");
  await accept(page, "end");
  await act(page, "acceptproposal").click();
  await expect(dialog(page)).toContainText("Your team gets every file change of this proposal.");
  await confirm(page, "Put on main");
  await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
  expect([entry.main("docs/fresh.md"), entry.main("docs/old.md"), entry.main("docs/guide.md")]).toEqual([short("Fresh"), null, null]);
  expect(entry.main("docs/handbook.md")).toContain("Two long lines.");
  expect(entry.main("docs/dot.png")).not.toBeNull();
});

test("a long proposal: more files on demand, several decided together", async ({ page }) => {
  const entry = T.Maple, made = entry.propose(rewrite(...many));
  await open(page, entry, made, "", "File 1 of 45");
  await pos(page).click();
  const rows = page.locator("#fileMenu [data-act=pick]");
  await expect(rows).toHaveCount(40);
  await page.locator("#fileMenu").getByText("Load more files").click();
  await expect(rows).toHaveCount(45);
  await page.keyboard.press("Escape");
  await act(page, "stop").click();
  await expect(end(page)).toHaveText("Review stopped");
  await expect(sub(page)).toContainText("Nothing is on main yet. The proposal stays in your list until you decide every file.");
  await act(page, "select").click();
  await expect(act(page, "acceptselected")).toBeDisabled();
  const boxes = page.getByRole("checkbox");
  await expect(boxes).toHaveCount(45);
  await boxes.nth(0).click(); await boxes.nth(1).focus(); await page.keyboard.press("Space");
  await expect(boxes.nth(1)).toHaveAttribute("aria-checked", "true");
  await act(page, "acceptselected").click();
  await expect(dialog(page)).toContainText("Accept 2 selected files?");
  await confirm(page, "Accept");
  await expect(end(page)).toHaveText(/43 files left|Review stopped/);
  await expect(results(page).filter({ hasText: "Accepted" })).toHaveCount(2);
  await expect(sub(page)).toContainText("2 accepted · 43 not decided");
  await act(page, "select").click();
  await page.getByRole("checkbox").nth(0).click();
  await act(page, "rejectselected").click();
  await confirm(page, "Reject");
  await expect(results(page).filter({ hasText: "Rejected" })).toHaveCount(1);
  expect(entry.main("docs/page-01.md")).toBe(short("Page 01"));
});

test("main moved, then conflicts: it is said, and nothing can be decided", async ({ page }) => {
  allowed = [/status of 4\d\d/];
  const entry = T.Oak, made = entry.propose(rewrite("Alpha"));
  await open(page, entry, made);
  entry.advance({ "docs/bravo.md": short("Bravo", "\nSomebody else.\n") });
  await reread(page);
  await expect.poll(async () => (await repositoryOf(page, entry, made))?.mainAdvancedBy, { timeout: 45_000 }).toBe(1);
  await page.reload();
  await expect(page.locator(".dep-notice").first()).toContainText("Main advanced by 1 commit.");
  entry.advance({ "docs/alpha.md": short("Alpha", "\nAnother end.\n") });
  await reread(page);
  await expect.poll(async () => (await repositoryOf(page, entry, made))?.hasConflict, { timeout: 45_000 }).toBe(true);
  await page.reload();
  await expect(end(page)).toHaveText("Conflict", { timeout: 40_000 });
  await expect(sub(page)).toContainText("No review decision is available in this state.");
  await expect(page.locator('[data-act="accept"]').filter({ visible: true })).toHaveCount(0);
});

test("the lists of the page open this screen, and nothing is decided on the way", async ({ page }) => {
  const entry = T.Rowan, made = entry.propose(rewrite("Alpha", "Bravo"), { title: "Shorter pages" }), all = sent(page), commits = entry.commits();
  await known(page, entry, made);
  await page.goto(hub.page(entry.id));
  await page.locator("#screen").getByRole("link", { name: /Shorter pages/ }).first().click();
  await expect(page).toHaveURL(/ui=juice.*proposal=proposal%2Frowan/);
  await expect(act(page, "accept")).toBeEnabled({ timeout: 40_000 });
  await page.goto(hub.list);
  await page.locator('#screen a[href*="proposal%2Frowan"]').first().click();
  await expect(act(page, "accept")).toBeEnabled({ timeout: 40_000 });
  await page.goBack(); await page.goForward();
  await expect(act(page, "accept")).toBeEnabled({ timeout: 40_000 });
  expect(all).toEqual([]);
  expect(entry.commits()).toBe(commits);
});

test("keyboard: a whole review to main without a pointer; the windows give the focus back", async ({ page }, info) => {
  test.skip(phone(info), "a phone has no keyboard");
  const entry = T.Poplar, made = entry.propose(rewrite("Alpha", "Bravo"));
  await open(page, entry, made);
  await page.keyboard.press("a");
  await expect(pos(page)).toContainText("File 2 of 2");
  await expect(act(page, "reject")).toBeEnabled();
  await page.keyboard.press("r");
  await expect(end(page)).toHaveText("Every file is reviewed");
  await act(page, "acceptproposal").focus();
  await page.keyboard.press("Enter");
  await expect(dialog(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(act(page, "acceptproposal")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog(page).getByRole("button", { name: "Put on main" })).toBeEnabled();
  await dialog(page).getByRole("button", { name: "Put on main" }).focus();
  await page.keyboard.press("Enter");
  await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
  expect([entry.main("docs/alpha.md"), entry.main("docs/bravo.md")]).toEqual([short("Alpha", NEW), short("Bravo")]);
});

test("each state is clean for a screen reader, fits a phone, and its targets are large enough", async ({ page }, info) => {
  const entry = T.Spruce, made = entry.propose(rewrite("Alpha", "Bravo"));
  const clean = async () => {
    await page.waitForTimeout(400);
    expect((await new AxeBuilder({ page }).include("#screen").analyze()).violations.map((one) => one.id + " " + one.nodes.map((node) => node.target).join(" | "))).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    if (phone(info)) expect(await page.evaluate(() => [...document.querySelectorAll("#screen button")].filter((one) => one.offsetParent && one.getBoundingClientRect().height < 40).map((one) => one.dataset.act + " " + one.getBoundingClientRect().height))).toEqual([]);
  };
  await open(page, entry, made);
  await clean();
  await act(page, "more").click();
  await page.locator("#moreMenu").getByText("Git revision details").click();
  await expect(dialog(page)).toContainText(made.head);
  await expect(dialog(page)).toContainText("Demo");
  await page.keyboard.press("Escape");
  await act(page, "stop").click();
  await expect(end(page)).toHaveText("Review stopped");
  await clean();
  await act(page, "select").click();
  await clean();
  await act(page, "select").click();
  await page.locator("#continueReviewBtn").click();
  await accept(page, "File 2 of 2");
  await accept(page, "end");
  await clean();
  await page.getByRole("button", { name: "Unreview Bravo" }).click();
  await accept(page, "end");
  await act(page, "acceptproposal").click();
  await confirm(page, "Put on main");
  await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
  await clean();
  expect(entry.main("docs/bravo.md")).toBe(short("Bravo", NEW));
});

test("the Hub stops during a decision: it is said, nothing is invented", async ({ page }) => {
  allowed = [/ERR_|Failed to load|Load failed|network|EventSource|connect/i];
  const entry = T.Tansy, made = entry.propose(rewrite("Alpha")), commits = entry.commits();
  await open(page, entry, made);
  await hub.stop();
  try {
    await act(page, "accept").click();
    await expect(status(page)).toContainText("Not saved · Alpha.", { timeout: 40_000 });
  } finally { await hub.start(); }
  await page.reload();
  await expect(act(page, "accept")).toBeEnabled({ timeout: 40_000 });
  await accept(page, "end");
  expect(entry.commits()).toBe(commits);
});
