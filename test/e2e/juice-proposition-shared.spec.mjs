import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { proposeSharedProject } from "../../src/shared_context.mjs";
import { HOSTILE, juiceHub, slug } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";

// The service worker of the app hides its requests from page.route in WebKit.
test.use({ serviceWorkers: "block" });

// The new page, review of a proposal of a team. The repository is a bare one on this disk: after each decision, its own branches are read.
const short = (title, more = "") => "# " + title + "\n\nThis page says how " + title.toLowerCase() + " works.\n" + more;
const NEW = "\nWritten again by an agent.\n", file = (title) => "docs/" + slug(title) + ".md";
const docs = (...titles) => Object.fromEntries(titles.map((title) => [file(title), short(title)]));
const rewrite = (...titles) => Object.fromEntries(titles.map((title) => [file(title), short(title, NEW)]));
const PLAN = (first, second) => "# Plan\n\nThe team ships every " + (first ? "single" : "second") + " week.\n\n## Steps\n\nFreeze the branch, then run the checks.\n\nThe build stays in the archive for " + (second ? "two years" : "a year") + ".\n\n## Contacts\n\nAsk the release desk.\n";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFElEQVR42mNI2VLxnxjMMKqQvgoBoaD/3Wq9qyAAAAAASUVORK5CYII=", "base64");
const many = Array.from({ length: 45 }, (_, i) => "Page " + String(i + 1).padStart(2, "0"));
const GUIDE = "# Guide\n\nOne long line.\n\nTwo long lines.\n\nThree long lines.\n";
const SERVERS = (one, two = one) => JSON.stringify({ mcpServers: { first: { command: one }, second: { command: two, env: { API_KEY: "sk-very-secret-value-1234567890" } } } }, null, 2) + "\n";
const teams = {
  Acacia: docs("Alpha", "Bravo", "Charlie"), Birch: { "docs/plan.md": PLAN() }, Cedar: docs("Alpha", "Bravo"), Elm: docs("Alpha", "Bravo"), Fir: docs("Alpha"), Gorse: docs("Alpha"), Hazel: docs("Alpha", "Bravo"),
  Iris: docs("Alpha"), Juniper: docs("Alpha"), Larch: { ...docs("Old", "Guide", "Zulu"), "docs/guide.md": GUIDE }, Maple: docs(...many), Oak: { ...docs("Bravo"), "docs/plan.md": PLAN() }, Poplar: docs("Alpha", "Bravo"), Rowan: docs("Alpha", "Bravo"), Spruce: docs("Alpha", "Bravo"), Tansy: docs("Alpha"),
  Alder: docs("Alpha", "Bravo", "Charlie"), Aspen: docs("Alpha", "Bravo"), Beech: docs("Alpha", "Bravo"), Clover: docs("Alpha", "Bravo"),
  Hawthorn: { ...docs("Bravo"), "docs/plan.md": PLAN() }, Linden: docs("Alpha", "Bravo", "Charlie"),
  Sorrel: docs("Alpha", "Bravo"), Willow: docs("Alpha", "Bravo"),
  Myrtle: docs("Charlie"), Nettle: docs("Alpha"), Osier: { "docs/.mcp.json": SERVERS("old") }, Quince: docs("Bravo"), Rush: docs("Alpha"), Sedge: docs("Alpha"), Tulip: docs("Alpha", "Bravo"), Umber: { ...docs("Alpha", "Bravo", "Charlie"), "docs/.mcp.json": SERVERS("old") }, Violet: { "docs/guide.md": GUIDE }, Yarrow: docs("Alpha"), Zinnia: docs("Alpha", "Bravo"),
};
// Each opening reads real Git repositories.
test.describe.configure({ timeout: 240_000 });
let hub, T;
/** One Hub for these teams: it reads the repositories of all its teams each time someone refreshes the lists. */
const hubOf = (...names) => {
  test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub({ teams: Object.fromEntries(names.map((name) => [name, teams[name]])) }); T = hub.teams; });
  test.afterAll(async () => { await hub?.close(); hub = null; });
};

let problems, allowed;
const watch = (page) => {
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text() + (message.location().url ? " " + message.location().url : "")); });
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
const urlOf = (entry, made, repositoryId, at = "") => hub.origin + "/?hub=1&project=" + encodeURIComponent(entry.id) + "&view=proposal&proposal=" + encodeURIComponent(made.branch) + "&repositoryId=" + encodeURIComponent(repositoryId) + "&proposalHead=" + made.head + (at ? "&file=" + encodeURIComponent(entry.scope + at) : "");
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
    await page.goto(hub.origin + "/?hub=1"); await page.waitForFunction(() => window.state?.ownerMutationNonce);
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

test.describe(() => {
  hubOf("Acacia", "Birch", "Cedar", "Elm", "Fir", "Gorse");
  test("three files, one refused: nothing is on main before the last gesture, then main has exactly what was kept", async ({ page }) => {
    const entry = T.Acacia, made = entry.propose(rewrite("Alpha", "Bravo", "Charlie")), all = sent(page), commits = entry.commits();
    await open(page, entry, made, "", "File 1 of 3");
    await expect(page.locator(".md-eyebrow")).toHaveText("Shared proposal · Clarify the pricing page");
    await expect(page.locator(".md-path")).toHaveText("docs/alpha.md");
    await expect(status(page)).toContainText("Says clearly what a seat costs");
    expect(all).toEqual([]);
    await pos(page).click();
    await expect(page.locator("#fileMenu .file-menu-sub")).toContainText("Acacia · Shared · ");
    await expect(page.locator("#fileMenu .menu-item").first()).toHaveText("Alpha"); // a changed file is the usual case: only the others say what they are
    await page.keyboard.press("Escape");
    await accept(page, "File 2 of 3");
    await expect(act(page, "reject")).toBeEnabled();
    await act(page, "reject").click();
    await expect(pos(page)).toContainText("File 3 of 3");
    const drawings = [];
    page.on("request", (request) => { const name = /(proposition|relecture)\.css/.exec(request.url())?.[0]; if (name) drawings.push(name); });
    await page.reload();
    await expect(pos(page)).toContainText("File 3 of 3");
    // Read once: a second reading would show the page without its drawing meanwhile.
    expect(drawings.sort()).toEqual(["proposition.css", "relecture.css"]);
    // An opening reads the Hub and its repositories again.
    await expect(act(page, "accept")).toBeEnabled({ timeout: 60_000 });
    await accept(page, "end");
    await expect(results(page)).toHaveText(["Accepted", "Rejected", "Accepted"]);
    await expect(sub(page)).toHaveText("Clarify the pricing page · 2 accepted · 1 rejected. None of these files is on main yet.");
    expect(entry.main("docs/alpha.md")).toBe(short("Alpha"));
    expect(all.filter((name) => /accept|reject/.test(name))).toEqual([]);
    await act(page, "acceptproposal").click();
    await expect(dialog(page)).toContainText("Put this proposal on main?");
    await expect(dialog(page)).toContainText("The rejected file stays as it is on main.");
    expect(entry.commits()).toBe(commits);
    await confirm(page, "Put on main");
    await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
    await expect(sub(page)).toHaveText("Clarify the pricing page is now on main. Your team and their agents read this version.");
    // It left the lists at once, before the Hub read the repository again.
    expect(await page.locator("nav a, nav button").filter({ hasText: "Clarify the pricing page" }).count()).toBe(0);
    expect([entry.main("docs/alpha.md"), entry.main("docs/bravo.md"), entry.main("docs/charlie.md")]).toEqual([short("Alpha", NEW), short("Bravo"), short("Charlie", NEW)]);
    expect(all.filter((name) => /accept|reject/.test(name))).toEqual(["accept-challenge", "accept"]);
    await page.reload();
    await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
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
});

test.describe(() => {
  hubOf("Hazel", "Iris", "Juniper", "Larch", "Maple");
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
    // The agent did not touch the first file: what the person decided on it stays.
    await expect(page.locator("#fileMenu .pending-dot")).toHaveCount(1);
    await expect(page.locator("#fileMenu .menu-item-side.is-accepted")).toHaveCount(1);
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
    await expect(page.locator('[data-act="acceptproposal"], [data-act="unreview"]')).toHaveCount(0);
    await page.locator(".finished-title a").click();
    await expect(page.locator("#reviewProse")).toBeVisible();
    await expect(page.locator('[data-act="unreview"]')).toHaveCount(0);
    await page.goBack();
    await expect(sub(page)).toContainText("main is not confirmed");
    expect(entry.commits()).toBe(commits);
    await page.unroute(/shared-context\/accept$/);
    await act(page, "refreshstatus").click();
    await expect(sub(page)).toContainText("None of these files is on main yet.", { timeout: 60_000 });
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
    await expect(page.locator(".dep-notice")).toContainText("Renamed from docs/guide.md. If you accept, that path leaves main with this proposal.");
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
    await expect(sub(page)).toContainText("None of these files is on main yet. What you accept can go now, the other files stay in this proposal.");
    await expect(page.locator('[data-act="acceptproposal"]')).toHaveCount(0); // nothing is accepted yet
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
});

test.describe(() => {
  hubOf("Oak", "Poplar", "Rowan", "Spruce", "Tansy");
  test("main moved, then conflicts: it is said, and nothing can be decided", async ({ page }) => {
    allowed = [/status of 4\d\d/];
    const entry = T.Oak, made = entry.propose({ "docs/plan.md": PLAN(true) });
    await open(page, entry, made);
    await accept(page, "end");
    entry.advance({ "docs/plan.md": PLAN(false, true) });
    await reread(page);
    await expect.poll(async () => (await repositoryOf(page, entry, made))?.mainAdvancedBy, { timeout: 45_000 }).toBe(1);
    await page.reload();
    await expect(page.locator(".dep-notice").first()).toHaveText("Main advanced by 1 commit.", { timeout: 60_000 });
    // What was decided on the older main is asked again: the end stays the end, and says that a file is left.
    await expect(end(page)).toHaveText("1 file left");
    await expect(act(page, "unreview")).toHaveCount(0);
    await page.getByRole("link", { name: "Continue", exact: true }).click();
    await expect(act(page, "accept")).toBeEnabled({ timeout: 90_000 });
    // The text somebody else put on main is in the proposed version, and is not a change of the proposal.
    await expect(page.locator(".diff-passage")).toHaveCount(1);
    await expect(page.locator(".md-body, .doc-body, #screen").first()).toContainText("two years");
    entry.advance({ "docs/plan.md": PLAN(false, true).replace("every second week", "every third week") });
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
    await expect(page).toHaveURL(/\/\?hub=1.*proposal=proposal%2Frowan/);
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
    allowed = [/ERR_|Failed to load|Load(ing)? failed|network|EventSource|connect/i];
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
});

/** Changes what the page hears of this proposal in the list of the Hub. The states that need a broken repository are said this way. */
const hearing = new WeakMap();
const heard = async (page, made, patch) => {
  // One route for the whole test: taking it away while the Hub answers lets that answer go through as it is.
  const here = hearing.has(page); hearing.set(page, patch);
  if (!here) await page.route(isHub, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const headers = { ...route.request().headers() }; delete headers["if-none-match"];
    const answer = await route.fetch({ headers }), value = await answer.json();
    for (const item of value.items || []) if (item.branch === made.branch) Object.assign(item, hearing.get(page));
    await route.fulfill({ response: answer, json: value });
  });
};
const isHub = (url) => url.pathname === "/api/context-hub";
/** The review room of this version, on this disk. */
const roomOf = (made) => path.dirname(path.dirname(String(execFileSync("grep", ["-rl", "--include=shared-review.json", made.head, hub.base])).trim().split("\n")[0]));
const undecidable = async (page) => { await expect(page.locator('[data-act="accept"], [data-act="reject"], [data-act="acceptproposal"], [data-act="rejectproposal"], [data-act="unreview"]').filter({ visible: true })).toHaveCount(0); };

// The same file with another title: main moves, and the change of the agent still applies.
const retitled = (title, more = "") => short(title, more).replace("# " + title, "# " + title + " guide");
const moved = async (page, entry, made, changes) => { entry.advance(changes); await reread(page); await expect.poll(async () => (await repositoryOf(page, entry, made))?.mainAdvancedBy, { timeout: 45_000 }).toBe(1); };
test.describe(() => {
  hubOf("Alder", "Aspen", "Beech", "Clover");
  test("main moves during the review: only the file it changed is asked again, and a file it already has is closed", async ({ page }) => {
    const entry = T.Alder, made = entry.propose(rewrite("Alpha", "Bravo", "Charlie"));
    await open(page, entry, made, "", "File 1 of 3");
    await accept(page, "File 2 of 3");
    await accept(page, "File 3 of 3");
    await moved(page, entry, made, { [file("Alpha")]: retitled("Alpha"), [file("Charlie")]: short("Charlie", NEW) });
    // The file on screen: nothing is left to decide in it, and nobody touched the page.
    await expect(page.locator("#screen")).toContainText("Closed without a decision", { timeout: 60_000 });
    await expect(page.locator("#screen")).toContainText("docs/charlie.md: already in the project.");
    await expect(page.locator('[data-act="accept"], [data-act="reject"]').filter({ visible: true })).toHaveCount(0);
    await act(page, "stop").click();
    await expect(results(page)).toHaveText(["Not decided", "Accepted", "Closed"]);
    await page.getByRole("link", { name: "Continue", exact: true }).click();
    await expect(page.locator(".dep-notice").filter({ hasText: "since your decision" })).toHaveText("Main changed this file since your decision.", { timeout: 60_000 });
    // The same file, when neither main nor the agent is the reason. Its list arrives after its text: the line is drawn all the same.
    await page.route(/shared-context\/review-files(\?|$)/, async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const answer = await route.fetch(), value = await answer.json();
      for (const one of value.files || []) if (one.again) one.again = "other";
      await new Promise((done) => setTimeout(done, 2_000));
      await route.fulfill({ response: answer, json: value });
    });
    await page.reload();
    await expect(page.locator(".dep-notice").filter({ hasText: "Look at this file again" })).toHaveText("Your decision could not be kept. Look at this file again.", { timeout: 60_000 });
    await page.unroute(/shared-context\/review-files(\?|$)/);
    // Before is main as it is now.
    await expect(page.locator("#screen")).toContainText("Alpha guide");
    await expect(page.locator(".diff-passage")).toHaveCount(1);
    await accept(page, "end");
    await expect(results(page)).toHaveText(["Accepted", "Accepted", "Closed"]);
    await act(page, "acceptproposal").click();
    await confirm(page, "Put on main");
    await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
    expect([entry.main(file("Alpha")), entry.main(file("Bravo")), entry.main(file("Charlie"))]).toEqual([retitled("Alpha", NEW), short("Bravo", NEW), short("Charlie", NEW)]);
  });

  test("main already has every change: the page says it, and one gesture closes the proposal", async ({ page }) => {
    const entry = T.Aspen, made = entry.propose(rewrite("Alpha", "Bravo")), all = sent(page);
    await open(page, entry, made, "", "File 1 of 2");
    await moved(page, entry, made, { [file("Alpha")]: retitled("Alpha", NEW), [file("Bravo")]: retitled("Bravo", NEW) });
    const commits = entry.commits();
    await expect(page.locator("#screen")).toContainText("Closed without a decision", { timeout: 60_000 });
    await act(page, "stop").click();
    await expect(end(page)).toHaveText("Nothing to decide");
    await expect(sub(page)).toContainText("Main already has every change of this proposal. Reject the proposal to close it.");
    await expect(results(page)).toHaveText(["Closed", "Closed"]);
    await expect(act(page, "acceptproposal")).toHaveCount(0);
    expect(all.filter((name) => /^(accept|reject)/.test(name)), "it never closes by itself").toEqual([]);
    await page.reload();
    await expect(end(page)).toHaveText("Nothing to decide", { timeout: 60_000 });
    await act(page, "rejectproposal").click();
    await confirm(page, "Reject proposal");
    await expect(end(page)).toHaveText("Proposal rejected", { timeout: 60_000 });
    expect(entry.commits()).toBe(commits);
    expect(rejectedBranch(entry, made)).toBeTruthy();
  });

  test("two branches in the proposal of a project: the one main already has is closed, the other one waits", async ({ page }) => {
    const entry = T.Beech, made = entry.propose(rewrite("Alpha")), other = entry.propose(rewrite("Bravo"), { title: "Second change", name: "second" });
    await known(page, entry, other);
    await open(page, entry, made);
    await expect(page).toHaveURL(/proposal=project/);
    await moved(page, entry, made, { [file("Alpha")]: retitled("Alpha", NEW) });
    await expect(page.locator("#screen")).toContainText("Closed without a decision", { timeout: 60_000 });
    await expect(page.locator("#screen strong").first()).toHaveText("docs/alpha.md");
    await act(page, "stop").click();
    await expect(results(page)).toHaveText(["Not decided", "Closed"]); // the newest branch first
    await act(page, "rejectproposal").click();
    await expect(dialog(page)).toContainText("Reject “Clarify the pricing page”?");
    await confirm(page, "Reject proposal");
    await expect(results(page)).toHaveText(["Not decided"], { timeout: 60_000 });
    expect(rejectedBranch(entry, made)).toBeTruthy();
    expect(entry.branches()[other.branch]).toBe(other.head);
  });

  test("main moves while the decision leaves: a text that was not on screen is never decided", async ({ page }) => {
    allowed = [/status of 4\d\d/];
    const entry = T.Clover, made = entry.propose(rewrite("Alpha", "Bravo"));
    let free, gate = null;
    const lists = []; page.on("request", (request) => { const at = new URL(request.url()).pathname; if (/shared-context\/review-files$/.test(at)) lists.push(at); });
    await page.route(/shared-context\/review-file\?/, async (route) => { await gate; await route.continue().catch(() => {}); });
    await open(page, entry, made, "", "File 1 of 2");
    await expect(page.locator(".diff-passage")).toHaveCount(1);
    gate = new Promise((done) => { free = done; });
    // The list of the review made with the new main, not a late answer of the one on screen: before it, this decision is about the texts on screen.
    const older = lists.at(-1);
    const again = page.waitForResponse((answer) => { const at = new URL(answer.url()).pathname; return /shared-context\/review-files$/.test(at) && at !== older; }, { timeout: 90_000 });
    await moved(page, entry, made, { [file("Alpha")]: retitled("Alpha") });
    await (await again).finished();
    // The older text is still on screen.
    await expect(page.locator("#screen")).not.toContainText("Alpha guide");
    await act(page, "accept").click();
    free(); gate = null;
    await expect(page.getByText("This file changed meanwhile. Look at it again.").first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("#screen")).toContainText("Alpha guide", { timeout: 60_000 });
    await expect(pos(page)).toContainText("File 1 of 2");
    await accept(page, "File 2 of 2");
  });
});

test.describe(() => {
  hubOf("Hawthorn", "Linden");
  test("main took the text of the agent where the person had corrected it: the page says it once, and gives the text back", async ({ page }) => {
    const entry = T.Hawthorn, made = entry.propose({ ...rewrite("Bravo"), "docs/plan.md": PLAN(true, true) }), all = sent(page);
    const told = page.locator(".dep-notice").filter({ hasText: "Your corrected text" }), given = page.getByRole("button", { name: /Your corrected text was not used/ });
    await open(page, entry, made, "docs/plan.md");
    await page.locator(".diff-passage").nth(0).getByRole("button", { name: "Accept this change" }).click();
    await expect(page.locator(".diff-passage")).toHaveCount(1);
    await expect(act(page, "accept")).toBeEnabled();
    await page.locator(".diff-passage").nth(0).getByRole("button", { name: "Reject this change" }).click();
    await expect(end(page)).toHaveText("1 file left", { timeout: 60_000 });
    await page.getByRole("link", { name: "Continue", exact: true }).click();
    await expect(act(page, "accept")).toBeEnabled({ timeout: 60_000 });
    await expect(told).toHaveCount(0);
    const before = all.length;
    await moved(page, entry, made, { "docs/plan.md": PLAN(true, true) });
    await expect(told).toHaveText("Your corrected text of Plan is not on main. Open that file to see it.", { timeout: 60_000 });
    await act(page, "stop").click();
    await expect(told).toHaveCount(1);
    await expect(results(page)).toHaveText(["Not decided", "Closed"]);
    // Another tab knows it too: it is not only in the memory of this one.
    await page.evaluate(() => sessionStorage.clear());
    await page.goto(urlOf(entry, made, (await repositoryOf(page, entry, made)).repositoryId, "docs/plan.md"));
    await expect(page.locator("#screen")).toContainText("Closed without a decision", { timeout: 60_000 });
    await given.click();
    await expect(page.locator("#screen pre")).toHaveText(PLAN(true, false));
    await expect(page.locator('[data-act="accept"], [data-act="reject"]').filter({ visible: true })).toHaveCount(0);
    await act(page, "discard").click();
    await expect(given).toHaveCount(0);
    await page.reload();
    await expect(page.locator("#screen")).toContainText("Closed without a decision", { timeout: 60_000 });
    await act(page, "stop").click();
    await expect(results(page)).toHaveText(["Not decided", "Closed"]);
    await expect(told).toHaveCount(0);
    await expect(given).toHaveCount(0);
    expect(all.slice(before).filter((name) => /^(accept|reject|review-file)/.test(name)), "nothing is decided or sent alone").toEqual([]);
    expect(entry.main("docs/plan.md")).toBe(PLAN(true, true));
  });

  test("a branch that nobody opened: what main already has is closed in the proposal of the project", async ({ page }) => {
    const entry = T.Linden, made = entry.propose(rewrite("Alpha", "Bravo")), other = entry.propose(rewrite("Charlie"), { title: "Second change", name: "second" });
    await known(page, entry, made); await known(page, entry, other);
    // The Hub opens the reviews ahead, one after the other: the page is held in the time before this one.
    await page.route(/\/api\/context-hub(\?|$)/, async (route) => {
      const answer = await route.fetch(), value = await answer.json();
      for (const item of value.items || []) if (item.branch === made.branch) item.reviewStatus = "ready";
      await route.fulfill({ response: answer, json: value });
    });
    await page.goto(hub.origin + "/?hub=1"); await page.waitForFunction(() => window.state?.ownerMutationNonce);
    await moved(page, entry, made, { [file("Alpha")]: retitled("Alpha", NEW) });
    const asked = []; page.on("request", (request) => { if (request.method() === "POST" && new URL(request.url()).pathname === "/api/context-hub/review") asked.push(request.postDataJSON().proposal); });
    await open(page, entry, other);
    await expect(page).toHaveURL(/proposal=project/);
    await act(page, "stop").click();
    await expect(results(page)).toHaveText(["Not decided", "Closed", "Not decided"]); // alpha is the closed one
    expect([...new Set(asked)], "the page opened the other one only").toEqual([other.branch]);
  });
});

/** Somebody put on main the very texts of a proposal: its branch is still there, and no decision here says how main got them. */
test.describe(() => {
  hubOf("Sorrel", "Willow");
  const taken = async (page, entry, made, changes) => { entry.advance(changes); await reread(page); await expect.poll(async () => Boolean(await repositoryOf(page, entry, made)), { timeout: 60_000 }).toBe(false); };
  const ALREADY = "Main already has every change of this proposal.";
  test("main has the very texts of a proposal: no list asks for it any more, and its address says why", async ({ page }) => {
    allowed = [/status of 4\d\d/];
    const entry = T.Sorrel, made = entry.propose(rewrite("Alpha", "Bravo"), { title: "Same texts" }), all = sent(page), lists = [hub.origin + "/?hub=1", hub.origin + "/?hub=1&project=" + encodeURIComponent(entry.id)];
    const { repositoryId } = await known(page, entry, made);
    for (const list of lists) { await page.goto(list); await expect(page.getByText("Same texts").filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 }); }
    await open(page, entry, made, "", "File 1 of 2");
    const commits = entry.commits() + 1;
    await taken(page, entry, made, rewrite("Alpha", "Bravo"));
    // The page was open while it happened. A gesture that comes too late decides nothing.
    await act(page, "accept").click({ timeout: 5_000 }).catch(() => {});
    await expect(end(page)).toHaveText("Already on main", { timeout: 60_000 });
    await expect(sub(page)).toContainText(ALREADY);
    await undecidable(page);
    for (const at of [urlOf(entry, made, repositoryId), urlOf(entry, made, repositoryId, file("Alpha"))]) {
      await page.goto(at);
      await expect(end(page)).toHaveText("Already on main", { timeout: 60_000 });
      await expect(sub(page)).toContainText(ALREADY);
      await undecidable(page);
      await act(page, "refreshstatus").click();
      await expect(act(page, "refreshstatus")).toBeEnabled({ timeout: 60_000 });
      await expect(end(page)).toHaveText("Already on main");
    }
    // The proposal of the project, then the lists: no subject is left that can be neither opened nor closed.
    await page.goto(lists[1] + "&view=proposal&proposal=project");
    await expect(page.locator("#screen")).toContainText("This proposal is closed", { timeout: 60_000 });
    await undecidable(page);
    for (const [i, list] of lists.entries()) { await page.goto(list); await page.waitForLoadState("networkidle"); await expect(page.locator("#screen")).toContainText(["Awaiting review", "Sorrel"][i], { timeout: 60_000 }); await expect(page.getByText("Same texts")).toHaveCount(0); }
    expect([entry.commits(), entry.branches()[made.branch], rejectedBranch(entry, made)]).toEqual([commits, made.head, undefined]);
    expect(all.filter((name) => /^(accept|reject)/.test(name))).toEqual([]);
  });

  test("two branches, main has the very texts of one: it says so, the other one is decided", async ({ page }) => {
    allowed = [/status of 4\d\d/];
    const entry = T.Willow, made = entry.propose(rewrite("Alpha"), { title: "Same texts" }), other = entry.propose(rewrite("Bravo"), { title: "Second change", name: "second" });
    await known(page, entry, other);
    await open(page, entry, made);
    await expect(page).toHaveURL(/proposal=project/);
    await taken(page, entry, made, rewrite("Alpha"));
    await expect(page.locator("#screen")).toContainText(ALREADY, { timeout: 60_000 });
    await page.reload();
    await expect(pos(page)).toContainText("File 1 of 1", { timeout: 60_000 });
    await expect(page.locator("#screen")).not.toContainText("Same texts");
    await accept(page, "end");
    await expect(results(page)).toHaveText(["Accepted"]);
  });
});

test.describe(() => {
  hubOf("Myrtle", "Nettle", "Osier", "Quince", "Rush", "Sedge", "Tulip", "Umber", "Violet", "Yarrow", "Zinnia");
  test("closed, to be recovered, unavailable, accepted without proof: said in words, and nothing can be decided", async ({ page }) => {
    const entry = T.Umber, made = entry.propose(rewrite("Alpha"), { title: "States" }), all = sent(page), item = await known(page, entry, made);
    for (const [patch, title, words] of [
      [{ reviewStatus: "merged" }, "Closed", "This exact proposal is already merged and cannot be reviewed again."],
      [{ reviewStatus: "rejected" }, "Closed", "This exact proposal is already rejected and cannot be reviewed again."],
      [{ reviewStatus: "accepted" }, "Acceptance recorded · main unconfirmed", "Acceptance is already recorded for this exact proposal."],
      [{ reviewStatus: "acceptance_recovery_required" }, "Recovery required", "its owner decision receipt must be recovered before review."],
      [{ reviewStatus: "externally_deleted", authorityMessage: "Look at " + HOSTILE }, "Recovery required", "Look at " + HOSTILE],
      [{ available: false, authorityMessage: "" }, "Unavailable", "This exact proposal revision is not currently available."],
    ]) {
      await heard(page, made, patch);
      await page.goto(urlOf(entry, made, item.repositoryId));
      await expect(end(page)).toHaveText(title, { timeout: 40_000 });
      await expect(sub(page)).toContainText(words);
      await expect(sub(page)).toContainText("No review decision is available in this state.");
      await expect(act(page, "refreshstatus")).toBeEnabled();
      await undecidable(page);
    }
    expect(await page.evaluate(() => window.hacked)).toBeUndefined();
    expect(all).toEqual([]);
  });

  test("the branch of the proposal is deleted by somebody else: this version cannot be decided", async ({ page }) => {
    allowed = [/status of 4\d\d/];
    const entry = T.Quince, made = entry.propose(rewrite("Bravo"), { title: "Gone" }), commits = entry.commits();
    await open(page, entry, made);
    execFileSync("git", ["update-ref", "-d", "refs/heads/" + made.branch], { cwd: entry.remote });
    await reread(page);
    await page.reload();
    await expect(end(page)).toHaveText(/^(Recovery required|Unavailable|Could not open)$/, { timeout: 60_000 });
    await undecidable(page);
    expect(entry.commits()).toBe(commits);
  });

  test("the repository of the team does not answer: it is said, files can be read, main is never said to have it", async ({ page }) => {
    allowed = [/status of [45]\d\d/];
    const entry = T.Myrtle, made = entry.propose(rewrite("Charlie"), { title: "Offline" }), away = entry.remote + ".away";
    await open(page, entry, made);
    const commits = entry.commits();
    fs.renameSync(entry.remote, away);
    try {
      await reread(page);
      await page.reload();
      await expect(page.locator(".dep-notice").first()).toHaveText(/^Shared is offline\. Review and navigation use cached accepted main @[0-9a-f]{7}\.$/, { timeout: 60_000 });
      await expect(page.locator("#reviewProse")).toContainText("Written again by an agent.");
      await accept(page, "end");
      await expect(page.locator(".dep-notice").first()).toContainText("Shared is offline.");
      await act(page, "acceptproposal").click();
      // The permission is refused at once, or the end is: both ways main is not said to have it.
      const ok = dialog(page).getByRole("button", { name: "Put on main" });
      if (await ok.waitFor({ timeout: 15_000 }).then(() => true, () => false)) { await expect(ok).toBeEnabled(); await ok.click(); await expect(dialog(page)).toContainText(/\w/); await page.waitForTimeout(1500); await page.keyboard.press("Escape"); }
      await expect(end(page)).not.toHaveText("On main");
    } finally { fs.renameSync(away, entry.remote); }
    expect(entry.commits()).toBe(commits);
    expect(entry.main("docs/charlie.md")).toBe(short("Charlie"));
  });

  test("a file that did not change but relies on another one: Dependency review, accepted only", async ({ page }) => {
    const entry = T.Tulip, made = entry.propose(rewrite("Alpha", "Bravo"), { title: "Dependency" }), bravo = entry.scope + "docs/bravo.md";
    await page.route(/shared-context\/review-files?(\?|$)/, async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const answer = await route.fetch(), value = await answer.json();
      for (const one of value.files || [value]) if (one.path === bravo) Object.assign(one, { reviewKind: "dependency-review" });
      await route.fulfill({ response: answer, json: value });
    });
    await open(page, entry, made, "docs/bravo.md");
    await expect(page.locator(".dep-notice").filter({ hasText: "Dependency review." })).toContainText("Dependency review. This file did not change; another file of this proposal changes what it relies on.");
    await expect(act(page, "reject")).toBeDisabled();
    await pos(page).click();
    await expect(page.locator("#fileMenu [data-act=pick]")).toHaveText([/^Alpha$/, /Bravo.*Dependency review/]);
    await page.keyboard.press("Escape");
    await act(page, "stop").click();
    await act(page, "select").click();
    await page.getByRole("checkbox", { name: "Alpha" }).click();
    await expect(act(page, "rejectselected")).toBeEnabled();
    await page.getByRole("checkbox", { name: "Bravo" }).click();
    await expect(act(page, "rejectselected")).toBeDisabled();
    await expect(act(page, "acceptselected")).toBeEnabled();
  });

  test("hostile names and messages are only text", async ({ page }) => {
    allowed = [/status of 4\d\d/];
    const entry = T.Rush, name = "docs/<img src=x onerror=window.hacked=1>.md", made = entry.propose({ [name]: "# " + HOSTILE + "\n\n<img src=x onerror=window.hacked=1>\n" }, { title: HOSTILE, name: "hostile", description: HOSTILE });
    const calm = async () => { await page.waitForTimeout(200); expect(await page.evaluate(() => [window.hacked, document.querySelectorAll('img[src="x"], [onerror]').length])).toEqual([undefined, 0]); };
    await open(page, entry, made);
    await expect(page.locator(".md-eyebrow")).toHaveText("Shared proposal · " + HOSTILE);
    await expect(page.locator(".md-path")).toHaveText(name);
    await expect(status(page)).toContainText(HOSTILE);
    await calm();
    await pos(page).click();
    await expect(page.locator("#fileMenu [data-act=pick]")).toContainText("onerror");
    await calm();
    await page.keyboard.press("Escape");
    await page.route(/shared-context\/review-files$/, (route) => route.request().method() === "POST" ? route.fulfill({ status: 409, json: { error: "Refused: " + HOSTILE, code: "shared_context_review_batch_stale" } }) : route.continue());
    await act(page, "accept").click();
    await expect(status(page)).toContainText("Not saved", { timeout: 40_000 });
    expect(await status(page).getAttribute("title")).toContain("Refused: " + HOSTILE);
    await calm();
    await page.unroute(/shared-context\/review-files$/);
    await expect(act(page, "accept")).toBeEnabled();
    await accept(page, "end");
    await calm();
    await act(page, "acceptproposal").click();
    await expect(dialog(page)).toContainText("Put this proposal on main?");
    await calm();
    await page.keyboard.press("Escape");
  });

  test("a file with masked values is decided as a whole; the values are never shown", async ({ page }) => {
    const entry = T.Osier, made = entry.propose({ "docs/.mcp.json": SERVERS("new") }, { title: "Servers" });
    await open(page, entry, made);
    await expect(page.locator(".dep-notice")).toContainText("This file holds masked values. It is accepted or rejected as a whole.");
    await expect(page.getByRole("button", { name: /^(Accept|Reject) this change$/ })).toHaveCount(0);
    expect(await page.content()).not.toContain("very-secret");
    await accept(page, "end");
    expect(fs.readFileSync(path.join(roomOf(made), entry.scope, "docs/.mcp.json"), "utf8")).toBe(SERVERS("new"));
  });

  test("a renamed file that is refused: main keeps the old path, and only it", async ({ page }) => {
    const entry = T.Violet, made = entry.propose({ "docs/fresh.md": short("Fresh") });
    made.rename("docs/guide.md", "docs/handbook.md");
    await open(page, entry, made, "", "File 1 of 2");
    await accept(page, "File 2 of 2");
    await expect(act(page, "reject")).toBeEnabled();
    await act(page, "reject").click();
    await expect(end(page)).toHaveText("Every file is reviewed");
    await expect(page.locator(".finished-title").nth(1)).toContainText("Renamed from docs/guide.md");
    await page.locator(".finished-title a").nth(1).click();
    await expect(page.locator(".dep-notice")).toContainText("Renamed from docs/guide.md. That path stays on main.");
    await page.goBack();
    await act(page, "acceptproposal").click();
    await confirm(page, "Put on main");
    await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
    expect([entry.main("docs/guide.md"), entry.main("docs/handbook.md"), entry.main("docs/fresh.md")]).toEqual([GUIDE, null, short("Fresh")]);
  });

  test("something else changes a decided file: it is said, a person puts the proposed version back, then decides", async ({ page }) => {
    const entry = T.Zinnia, made = entry.propose(rewrite("Alpha", "Bravo")), all = sent(page);
    await open(page, entry, made, "", "File 1 of 2");
    await accept(page, "File 2 of 2");
    await accept(page, "end");
    const alpha = path.join(roomOf(made), entry.scope, "docs/alpha.md"), bravo = path.join(roomOf(made), entry.scope, "docs/bravo.md");
    fs.writeFileSync(alpha, "# Alpha\n\nSomething else wrote this.\n");
    await page.reload();
    await expect(end(page)).toHaveText("1 file left", { timeout: 40_000 });
    await expect(results(page)).toHaveText(["Changed since your decision", "Accepted"]);
    // The accepted file could go alone, but not while something else holds a file of this review: it is said, and no button offers it.
    await expect(sub(page)).toContainText("Nothing is on main yet. The proposal stays in your list until you decide every file. Something else changed a file here. Put the proposed version back first.");
    await expect(page.locator('[data-act="acceptproposal"]')).toHaveCount(0);
    const before = all.length;
    await page.locator(".finished-title a").first().click();
    await expect(status(page)).toContainText("Changed since your decision.");
    await expect(page.locator(".dep-notice")).toContainText("Something else changed this file on this device. That version cannot go on main.");
    await expect(page.locator('[data-act="accept"]:enabled, [data-act="reject"]:enabled').filter({ visible: true })).toHaveCount(0);
    await page.keyboard.press("a");
    await page.waitForTimeout(300);
    expect(all.length).toBe(before);
    expect(fs.readFileSync(alpha, "utf8")).toContain("Something else wrote this.");
    const back = page.locator(".dep-notice").getByRole("button", { name: "Put the proposed version back" });
    await expect(back).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await back.click();
    await expect(act(page, "accept")).toBeEnabled({ timeout: 40_000 });
    expect(fs.readFileSync(alpha, "utf8")).toBe(short("Alpha", NEW));
    expect(fs.readFileSync(bravo, "utf8")).toBe(short("Bravo", NEW));
    await accept(page, "end");
    await act(page, "acceptproposal").click();
    await confirm(page, "Put on main");
    await expect(end(page)).toHaveText("On main", { timeout: 60_000 });
    expect(entry.main("docs/alpha.md")).toBe(short("Alpha", NEW));
  });

  test("the answer is lost while the gesture is still on its way: main is said only when it has it, once", async ({ page }) => {
    allowed = [/ERR_FAILED|Load failed|Failed to load|network/i];
    const entry = T.Yarrow, made = entry.propose(rewrite("Alpha")), commits = entry.commits(), all = sent(page);
    await open(page, entry, made);
    await accept(page, "end");
    let late;
    await page.route(/shared-context\/accept$/, async (route) => {
      const request = route.request(), headers = await request.allHeaders(), data = request.postData();
      late = () => page.request.fetch(request.url(), { method: "POST", headers: Object.fromEntries(Object.entries(headers).filter(([name]) => !name.startsWith(":") && name !== "content-length")), data });
      await route.abort();
    });
    await act(page, "acceptproposal").click();
    await confirm(page, "Put on main");
    await expect(dialog(page)).toContainText("Main is not confirmed. The answer did not arrive. Nothing is sent again before it is verified.", { timeout: 60_000 });
    await page.keyboard.press("Escape");
    await expect(sub(page)).toContainText("main is not confirmed");
    await undecidable(page);
    expect(entry.commits()).toBe(commits);
    // The server receives it now, and the person asks what became of it at the same time.
    const arrived = late(); await page.waitForTimeout(50);
    await act(page, "refreshstatus").click();
    expect((await arrived).status()).toBe(200);
    await expect(async () => { if (await act(page, "refreshstatus").count()) await act(page, "refreshstatus").click(); await expect(end(page)).toHaveText("On main", { timeout: 5_000 }); }).toPass({ timeout: 60_000 });
    expect(all.filter((name) => name === "accept")).toHaveLength(1);
    expect(entry.commits()).toBe(commits + 1);
    expect(entry.main("docs/alpha.md")).toBe(short("Alpha", NEW));
  });

  test("two hundred files at a time: the screen says it, one gesture sends them, and the answer brings the list", async ({ page }) => {
    const entry = T.Nettle, made = entry.propose(Object.fromEntries(Array.from({ length: 205 }, (_, i) => ["docs/more/page-" + String(i).padStart(3, "0") + ".md", "# Page " + i + "\n\nNew.\n"])));
    const traffic = []; page.on("request", (request) => { if (/shared-context\/review-files$/.test(new URL(request.url()).pathname)) traffic.push(request.method()); });
    await open(page, entry, made, "", "File 1 of 205");
    await act(page, "stop").click();
    await act(page, "select").click();
    await expect(page.locator(".dep-notice")).toContainText("You can choose 200 files at a time.");
    await expect(page.getByRole("checkbox")).toHaveCount(205);
    await page.evaluate(() => { for (let i = 0; i < 203; i++) document.querySelectorAll('[role="checkbox"]')[i].click(); });
    await expect(page.locator('[role="checkbox"][aria-checked="true"]')).toHaveCount(200);
    await expect(page.locator('[role="checkbox"]:disabled')).toHaveCount(5);
    // The second tap of a double tap, as soon as the window is there: it confirms nothing.
    // The Hub says once that this review began, and the list is read again: that is over first.
    await expect(async () => { const n = traffic.length; await page.waitForTimeout(1500); expect(traffic.length).toBe(n); }).toPass({ timeout: 60_000 });
    traffic.length = 0;
    await act(page, "acceptselected").evaluate(async (button) => {
      button.click();
      for (let i = 0; i < 20; i++) { document.querySelector(".modal-window [data-ok]")?.click(); await new Promise(requestAnimationFrame); if (document.querySelector(".modal-window [data-ok]") && i > 5) break; }
    });
    await expect(dialog(page)).toContainText("Accept 200 selected files?");
    await page.waitForTimeout(600);
    expect(traffic).toEqual([]);
    await confirm(page, "Accept");
    await expect(results(page).filter({ hasText: "Accepted" })).toHaveCount(200, { timeout: 60_000 });
    await expect(sub(page)).toContainText("200 accepted · 5 not decided");
    // The news of this decision comes back from the Hub a little later: it asks for nothing more.
    await page.waitForTimeout(3000);
    expect(traffic, "the list is in the answer of the decision").toEqual(["POST"]);
  });

  test("the news of my own decision hides nothing: what another window decides is shown, right after it and when my news never came", async ({ page }) => {
    const entry = T.Sedge, made = entry.propose(Object.fromEntries(["a", "b", "c", "d"].map((name) => ["docs/window/" + name + ".md", "# Window " + name + "\n\nNew.\n"])));
    // One news of a decision is lost on its way, when the test asks for it.
    await page.addInitScript(() => { const Real = window.EventSource; window.EventSource = class extends Real { addEventListener(type, heard, ...rest) { super.addEventListener(type, type !== "runtime" ? heard : (event) => { if (window.lose && /review-files/.test(event.data)) window.lose = false; else heard(event); }, ...rest); } }; });
    await open(page, entry, made, "", "File 1 of 4");
    const mine = page.waitForRequest((request) => request.method() === "POST" && /shared-context\/review-files$/.test(new URL(request.url()).pathname));
    await accept(page, "File 2 of 4");
    const request = await mine, headers = Object.fromEntries(Object.entries(await request.allHeaders()).filter(([name]) => !name.startsWith(":") && name !== "content-length")), body = request.postDataJSON();
    const other = async (name) => { const answer = await page.request.post(request.url(), { headers, data: { ...body, files: [body.files[0].replace(/a\.md$/, name + ".md")] } }); expect(answer.status()).toBe(200); };
    await other("b");
    await act(page, "stop").click();
    await expect(results(page)).toHaveText(["Accepted", "Accepted", "Not decided", "Not decided"], { timeout: 20_000 });
    await page.evaluate(() => { window.lose = true; });
    await page.locator(".finished-title a").nth(2).click();
    await accept(page, "File 4 of 4");
    await act(page, "stop").click();
    await expect.poll(() => page.evaluate(() => window.lose)).toBe(false);
    // Long enough for a news that does not come any more.
    await page.waitForTimeout(11_000);
    await other("d");
    await expect(results(page)).toHaveText(["Accepted", "Accepted", "Accepted", "Accepted"], { timeout: 20_000 });
  });

  test("a new project is decided, and taken back, as a whole", async ({ page }) => {
    const entry = T.Umber, { proposal } = proposeSharedProject(entry.remote, { projectId: "orbit", title: "Orbit", path: "README.md", description: "Create the Orbit space." }), made = { branch: proposal.branch, head: proposal.head }, commits = entry.commits();
    // One file alone cannot be accepted here, so the screen is not awaited as in open().
    const item = await known(page, entry, made);
    await page.goto(urlOf(entry, made, item.repositoryId));
    await expect(pos(page)).toContainText("File 1 of 2", { timeout: 90_000 });
    await expect(page.locator(".dep-notice").first()).toContainText("This proposal creates a project: its files are decided together.");
    await page.locator(".dep-notice").getByRole("button", { name: "Select files" }).click();
    await expect(page.locator('[role="checkbox"][aria-checked="true"]')).toHaveCount(2);
    await act(page, "acceptselected").click();
    await confirm(page, "Accept");
    await expect(results(page)).toHaveText(["Accepted", "Accepted"]);
    await page.getByRole("button", { name: /^Unreview / }).first().click();
    await expect(act(page, "accept")).toBeVisible({ timeout: 40_000 });
    await act(page, "stop").click();
    await expect(results(page)).toHaveText(["Not decided", "Not decided"]);
    expect(entry.commits()).toBe(commits);
  });
});
