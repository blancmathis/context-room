import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test, expect as quick } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { registerContextHubSharedRepository, withContextHubProjectSharedRegistration } from "../../src/context_hub.mjs";
import { connectSharedContext } from "../../src/shared_context.mjs";
import { juiceHub } from "./juice-hub.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });
// A route that still waits for the Hub when a test ends is not a fault of that test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {})); // a test can have closed its page

// The new page (/?ui=juice), the « create » windows: a document, a folder, a project, and what follows an add.
// Everything is written in a temporary HOME; each refusal is one the real server gives.
const expect = quick.configure({ timeout: 30_000 });
let hub, codexFile;
test.beforeAll(async () => {
  test.setTimeout(300_000);
  hub = await juiceHub({ decisions: true, settings: true, agents: true });
  codexFile = path.join(process.env.CODEX_HOME, ".codex-global-state.json");
  // Kite: the team's repository changed its address while the project was being connected. The Hub keeps that update aside.
  const mirror = path.join(hub.base, "handbook-mirror.git"), kite = hub.others.Kite;
  execFileSync("git", ["clone", "-q", "--bare", hub.shared[0], mirror], { stdio: "pipe" });
  try { withContextHubProjectSharedRegistration(kite.folder, { shared: { repository: hub.shared[0], projectId: "atlas" } }, () => connectSharedContext(kite.folder, { repository: mirror, projectId: "atlas", sync: false })); } catch (error) { if (error.code !== "context_hub_shared_transaction_conflict") throw error; }
});
test.afterAll(async () => { await hub?.close(); });

let problems, allowed;
const watch = (page) => {
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("request", (request) => { if (!request.url().startsWith(hub.origin) && !/^(data|blob):/.test(request.url())) problems.push("outside: " + request.url()); });
};
test.beforeEach(({ page }) => { problems = []; allowed = []; watch(page); });
// The browser writes a line for each refusal a test asks for: that test names it, and nothing else is let through.
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks/.test(text) && !allowed.some((one) => one.test(text)))).toEqual([]); });

const isPhone = (info) => info.project.name === "chromium-mobile";
const win = (page) => page.getByRole("dialog");
const el = (page, name) => page.locator('.is-create [name="' + name + '"]');
const send = (page) => page.locator(".is-create [type=submit]");
const said = (page) => page.locator(".is-create .win-error");
const line = (page) => page.locator(".is-create .save-as");
const toast = (page) => page.locator("#toast");
const editor = (page) => page.locator("#docEditor");
const project = async (page, entry) => { await page.goto(hub.page(entry.id)); await expect(page.locator(".project-title")).toHaveText(entry.title); };
const state = (page) => page.evaluate(async () => (await fetch("/api/context-hub")).json());
const socle = (page, work, value) => page.evaluate(async ({ body, value }) => { const { name } = performance.getEntriesByType("resource").find((one) => /\/juice\/socle\.js/.test(one.name)); return new Function("m", "value", "return (" + body + ")(m, value)")(await import(name), value); }, { body: String(work), value });
const posts = (page, route) => { const all = []; page.on("request", (request) => { if (request.method() === "POST" && new URL(request.url()).pathname === route) all.push(request.postDataJSON()); }); return all; };
const folderAt = (...parts) => path.join(hub.home, "Projects", ...parts);
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
/** The window of a new document, from the project page. */
const newDoc = async (page, entry) => { await project(page, entry); await page.locator("#addDocBtn").click(); await expect(win(page)).toHaveAccessibleName("New document"); await expect(page.locator(".is-create .choice-btn").nth(1)).toBeAttached(); };
/** One line of « Add project », in the sidebar (behind its button on a phone). */
const add = async (page, name, info) => {
  if (isPhone(info)) await page.locator("#mobileMenuBtn").click();
  await page.locator(".add-project-btn").click();
  await page.getByRole("menuitem", { name }).click();
};
const home = async (page) => { await page.goto(hub.page("")); await expect(page.locator("#fullReviewListLink")).toBeVisible(); };
const nothingRuns = async (page) => expect(await page.evaluate(() => window.hacked)).toBeUndefined();

test("a new document: folder, file, ID and « Saves as » follow the title, then it opens ready to write", async ({ page }) => {
  const loaded = [];
  page.on("request", (request) => { if (/\/creer\.(js|css)/.test(request.url())) loaded.push(request.url()); });
  await project(page, hub.notes);
  expect(loaded).toEqual([]);
  await page.locator("#addDocBtn").click();
  await expect(win(page)).toHaveAccessibleName("New document");
  await expect(el(page, "title")).toBeFocused();
  await expect(line(page)).toHaveText(/^Saves as .*new-document\.md$/);
  await expect(el(page, "id")).toBeHidden();
  await page.keyboard.type("Rock samples");
  await el(page, "folder").selectOption("docs/research");
  await expect(el(page, "file")).toHaveValue("rock-samples.md");
  await expect(line(page)).toHaveText("Saves as docs/research/rock-samples.md");
  await page.locator(".is-create summary").click();
  await expect(el(page, "id")).toHaveValue("research.rock-samples");
  await expect(page.locator(".choice-btn[aria-pressed=true]")).toHaveCount(1);
  await el(page, "deps").fill("research.interview-guide");
  await send(page).click();
  await expect(toast(page)).toHaveText("Created docs/research/rock-samples.md");
  await expect(editor(page)).toBeFocused();
  const file = path.join(hub.notes.folder, "docs/research/rock-samples.md"), text = fs.readFileSync(file, "utf8");
  expect(text).toContain("research.rock-samples");
  expect(text).toContain("research.interview-guide");
  expect(text).toContain("Rock samples");
  // What was made waits for review, like any other new file: nothing is accepted for the person.
  await expect.poll(async () => (await state(page)).projects.find((p) => p.id === hub.notes.id).localReviews.map((r) => r.path), { timeout: 60_000 }).toContain("docs/research/rock-samples.md");
  // Once: the same document read again opens for reading.
  await page.reload();
  await expect(page.locator("#docProse")).toBeVisible();
  await expect(editor(page)).toHaveCount(0);
});

test("what is typed right after « Create file » goes in the text, and the ID of the document stays", async ({ page }) => {
  await newDoc(page, hub.others.Orbit);
  await page.keyboard.type("Night notes");
  await expect(el(page, "file")).toHaveValue("night-notes.md");
  const name = (await line(page).textContent()).replace("Saves as ", "").trim(), file = path.join(hub.others.Orbit.folder, name);
  await send(page).click();
  await expect(editor(page)).toBeFocused();
  const made = fs.readFileSync(file, "utf8");
  await page.keyboard.type("First words.");
  await expect.poll(() => fs.readFileSync(file, "utf8")).toContain("First words.");
  const kept = fs.readFileSync(file, "utf8");
  expect(made).toMatch(/^---\n/);
  expect(kept.replace("First words.", "")).toBe(made);
  expect(kept.slice(0, kept.indexOf("First words."))).toMatch(/\n---\n\s*(# Night notes\n)?$/);
});

test("two titles without Latin letters: each document gets a free file name", async ({ page }) => {
  for (const [title, name] of [["会議メモ", "new-document.md"], ["Отчёт", "new-document-2.md"], ["🚀", "new-document-3.md"]]) {
    await newDoc(page, hub.others.Orbit);
    await el(page, "title").fill(title);
    await expect(el(page, "file")).toHaveValue(name);
    await send(page).click();
    await expect(toast(page)).toHaveText(new RegExp("^Created .*" + name.replace(".", "\\.") + "$"));
    await expect(editor(page)).toBeFocused();
    await expect(page.locator(".is-create")).toHaveCount(0);
  }
});

test("a document in a new folder, and a name that a person wrote is kept", async ({ page }) => {
  await newDoc(page, hub.others.Orbit);
  await el(page, "file").fill("plan.md");
  await el(page, "title").fill("Second plan");
  await expect(el(page, "file")).toHaveValue("plan.md");
  await el(page, "folder").selectOption("+");
  await expect(line(page)).toHaveText("Saves as docs/…/plan.md");
  await send(page).click();
  await expect(said(page)).toHaveText("Give the new folder a name.");
  await expect(el(page, "newFolder")).toBeFocused();
  await page.keyboard.type("Été 2027");
  await expect(line(page)).toHaveText("Saves as docs/ete-2027/plan.md");
  await send(page).click();
  await expect(editor(page)).toBeFocused();
  expect(fs.existsSync(path.join(hub.others.Orbit.folder, "docs/ete-2027/plan.md"))).toBe(true);
});

test("a new folder that is there under another case: the document goes under the name on the disk", async ({ page }) => {
  fs.mkdirSync(path.join(hub.others.Orbit.folder, "docs/Archive"), { recursive: true });
  const sent = posts(page, "/api/markdown/create");
  await newDoc(page, hub.others.Orbit);
  await expect(el(page, "folder").locator('option[value="docs/Archive"]')).toBeAttached();
  await el(page, "title").fill("Old rules " + Date.now());
  await el(page, "folder").selectOption("+");
  await el(page, "newFolder").fill("archive");
  await expect(line(page)).toHaveText(/^Saves as docs\/Archive\/old-rules-\d+\.md$/);
  await send(page).click();
  await expect(editor(page)).toBeFocused();
  expect(sent[0].path).toMatch(/^docs\/Archive\//);
});

test("a window closed by mistake opens again with what was typed, until the document exists", async ({ page }) => {
  const open = async () => { await page.locator("#addDocBtn").click(); await expect(win(page)).toHaveAccessibleName("New document"); await expect(page.locator(".is-create .choice-btn").nth(1)).toBeAttached(); };
  await newDoc(page, hub.others.Forma);
  await el(page, "title").fill("Kept words");
  await el(page, "folder").selectOption("+");
  await el(page, "newFolder").fill("Long notes");
  await page.locator(".is-create summary").click();
  await el(page, "deps").fill("research.interview-guide");
  await page.keyboard.press("Escape");
  await expect(win(page)).toHaveCount(0);
  await open();
  await expect(el(page, "title")).toHaveValue("Kept words");
  await expect(el(page, "title")).toBeFocused();
  await expect(el(page, "file")).toHaveValue("kept-words.md");
  await expect(el(page, "deps")).toHaveValue("research.interview-guide");
  await expect(line(page)).toHaveText("Saves as docs/long-notes/kept-words.md");
  // The file still follows the title: only what a person wrote is theirs.
  await el(page, "title").fill("Kept words two");
  await expect(line(page)).toHaveText("Saves as docs/long-notes/kept-words-two.md");
  await page.getByRole("button", { name: "Cancel" }).click();
  await open();
  await send(page).click();
  await expect(editor(page)).toBeFocused();
  await page.goBack();
  await open();
  await expect(el(page, "title")).toHaveValue("");
  await expect(el(page, "file")).toHaveValue("new-document.md");
});

test("the answer of the first press got lost: the second one opens what exists, and writes nothing twice", async ({ page }) => {
  allowed.push(/Failed to load resource|network connection was lost|status of 409/);
  const cut = (route) => route.fetch().then(() => route.abort());
  const sent = posts(page, "/api/markdown/create");
  await newDoc(page, hub.others.Forma);
  await el(page, "title").fill("Lost answer " + Date.now());
  const made = (await line(page).textContent()).replace("Saves as ", ""), file = path.join(hub.others.Forma.folder, made);
  await page.route("**/api/markdown/create", cut);
  await send(page).click();
  await expect(said(page)).toHaveText("Context Room does not answer. Check that it is running, then try again.");
  const text = fs.readFileSync(file, "utf8");
  await page.unroute("**/api/markdown/create");
  await send(page).click();
  await expect(toast(page)).toHaveText(made + " is there already");
  await expect(page.locator("#docProse")).toBeVisible();
  expect(sent).toHaveLength(2);
  expect(fs.readFileSync(file, "utf8")).toBe(text);
});

test("each refusal stays in the window, keeps the text and says what to do", async ({ page }) => {
  const { folder } = hub.others.Meridian, sent = posts(page, "/api/markdown/create");
  const outside = path.join(hub.base, "outside-docs");
  fs.mkdirSync(outside, { recursive: true });
  fs.symlinkSync(outside, path.join(folder, "docs/product/linked"), "dir");
  await newDoc(page, hub.others.Meridian);
  await send(page).click();
  await expect(said(page)).toHaveText("Give the document a title.");
  await expect(el(page, "title")).toBeFocused();
  await expect(el(page, "title")).toHaveAttribute("aria-invalid", "true");
  await expect(el(page, "title")).toHaveAccessibleDescription("Give the document a title.");
  await el(page, "title").fill("Glossary");
  await expect(said(page)).toBeHidden();
  await expect(el(page, "title")).not.toHaveAttribute("aria-invalid");
  await el(page, "folder").selectOption("docs/overview");
  await send(page).click();
  await expect(said(page)).toHaveText("docs/overview/glossary.md already exists. Choose another name.");
  await expect(el(page, "file")).toBeFocused();
  await el(page, "file").fill("glossary.txt");
  await send(page).click();
  await expect(said(page)).toHaveText("The file name must end with .md.");
  await el(page, "file").fill("../../glossary.md");
  await send(page).click();
  await expect(said(page)).toHaveText("One file name, without slashes. Choose the folder in the list.");
  await el(page, "file").fill("terms.md");
  await page.locator(".is-create summary").click();
  await el(page, "id").fill("Not An ID");
  await page.locator(".is-create summary").click();
  await send(page).click();
  await expect(said(page)).toContainText("Document ID must use lowercase");
  await expect(el(page, "id")).toBeFocused();
  await el(page, "id").fill("");
  expect(sent).toEqual([]);
  // A file that appeared since the list was read: the server refuses, and the file stays as it was.
  allowed.push(/status of (400|409)/);
  const file = put(path.join(folder, "docs/overview/terms.md"), "Written by someone else.\n");
  await send(page).click();
  await expect(said(page)).toHaveText("docs/overview/terms.md already exists. Choose another name.");
  expect(fs.readFileSync(file, "utf8")).toBe("Written by someone else.\n");
  await expect(el(page, "title")).toHaveValue("Glossary");
  // The folder became a link that leaves the project.
  fs.renameSync(path.join(folder, "docs/product"), path.join(folder, "docs/product-away"));
  fs.symlinkSync(outside, path.join(folder, "docs/product"), "dir");
  await el(page, "folder").selectOption("docs/product");
  await send(page).click();
  await expect(said(page)).toContainText("Choose another folder.");
  expect(fs.readdirSync(outside)).toEqual([]);
  fs.unlinkSync(path.join(folder, "docs/product"));
  fs.renameSync(path.join(folder, "docs/product-away"), path.join(folder, "docs/product"));
  await page.keyboard.press("Escape");
  await expect(win(page)).toHaveCount(0);
  await expect(page.locator("#addDocBtn")).toBeFocused();
});

test("the Hub stops: the window keeps everything, and the same press works when it is back", async ({ page }) => {
  allowed.push(/Could not connect to|Connection terminated unexpectedly|network connection was lost|ERR_CONNECTION_REFUSED|ERR_EMPTY_RESPONSE|ERR_INCOMPLETE_CHUNKED|ERR_CONNECTION_RESET|status of 503/);
  await newDoc(page, hub.others.Forma);
  await el(page, "title").fill("Offline plan");
  await hub.stop();
  try {
    await send(page).click();
    await expect(said(page)).toHaveText("Context Room does not answer. Check that it is running, then try again.");
    await expect(el(page, "title")).toHaveValue("Offline plan");
    await expect(send(page)).toBeEnabled();
  } finally { await hub.start(); }
  await send(page).click();
  // The Hub that comes back has a new key: the page takes it, or says why not. The text is there either way.
  if (await said(page).isVisible()) { await expect(el(page, "title")).toHaveValue("Offline plan"); await send(page).click(); }
  await expect(editor(page)).toBeFocused();
});

test("two presses, or two tabs, make one document", async ({ page, context }) => {
  allowed.push(/status of (400|409)/);
  const other = await context.newPage(), sent = posts(page, "/api/markdown/create");
  watch(other);
  for (const one of [page, other]) { await newDoc(one, hub.others.Ledger); await el(one, "title").fill("One only"); }
  const { folder } = hub.others.Ledger, file = path.join(folder, (await line(page).textContent()).replace("Saves as ", ""));
  await send(page).evaluate((button) => { button.click(); button.click(); button.form.requestSubmit(); });
  await expect(editor(page)).toBeFocused();
  expect(sent).toHaveLength(1);
  const text = fs.readFileSync(file, "utf8");
  await send(other).click();
  await expect(said(other)).toContainText("already exists. Choose another name.");
  await expect(el(other, "title")).toHaveValue("One only");
  expect(fs.readFileSync(file, "utf8")).toBe(text);
  await other.close();
});

test("a new folder shows in the list while it is empty", async ({ page }) => {
  allowed.push(/status of (400|409)/);
  await project(page, hub.empty);
  const open = async () => { await page.locator("#manageBtn").click(); await page.getByRole("menuitem", { name: "New folder…" }).click(); await expect(win(page)).toHaveAccessibleName("New folder"); };
  await open();
  await send(page).click();
  await expect(said(page)).toHaveText("Give the folder a name.");
  await el(page, "name").fill("???");
  await send(page).click();
  await expect(said(page)).toHaveText("The folder name needs Latin letters (a to z) or numbers.");
  await el(page, "name").fill("Field work");
  await expect(line(page)).toHaveText("Creates docs/field-work");
  await send(page).click();
  await expect(toast(page)).toHaveText("Created docs/field-work");
  expect(fs.statSync(path.join(hub.empty.folder, "docs/field-work")).isDirectory()).toBe(true);
  await expect(page.locator('.folder-head[data-folder="docs/field-work"] .folder-count')).toHaveText("0");
  await open();
  await el(page, "name").fill("Field work");
  await send(page).click();
  await expect(said(page)).toHaveText("docs/field-work already exists.");
  await page.keyboard.press("Escape");
  await expect(page.locator("#manageBtn")).toBeFocused();
  // A document can go there at once, from the empty page too.
  await page.locator('[data-key="new-doc-empty"]').click();
  await el(page, "folder").selectOption("docs/field-work");
  await expect(line(page)).toHaveText("Saves as docs/field-work/new-document.md");
  await page.getByRole("button", { name: "Cancel" }).click();
  // Removed on the disk: gone from the list.
  fs.rmdirSync(path.join(hub.empty.folder, "docs/field-work"));
  await page.reload();
  await expect(page.locator(".state-card, .empty-card, [data-key='new-doc-empty']").first()).toBeVisible();
  await expect(page.locator('.folder-head[data-folder="docs/field-work"]')).toHaveCount(0);
});

test("add a folder of this Mac: the project opens, then the files to trust, which only a person accepts", async ({ page }, info) => {
  const name = "wren-" + info.project.name, folder = folderAt(name), sent = posts(page, "/api/context-hub/projects"), trusted = posts(page, "/api/context-hub/trust-current");
  put(path.join(folder, "docs/welcome.md"), "# Welcome\n\nHello.\n");
  put(path.join(folder, "docs/rules.md"), "# Rules\n\nOne.\n");
  fs.mkdirSync(folderAt(".secret-" + name), { recursive: true });
  await home(page);
  await add(page, "Add a project…", info);
  await expect(win(page)).toHaveAccessibleName("Add a project");
  const dir = (text) => page.locator(".win-dirs [data-dir]").filter({ hasText: text });
  await expect(el(page, "path")).toHaveValue(hub.home);
  await expect(send(page)).toBeDisabled();
  await expect(page.locator(".win-up")).toBeDisabled();
  await dir("Projects").first().click();
  await expect(el(page, "path")).toHaveValue(folderAt());
  // A project that is here already comes last, and cannot be added again.
  await expect(page.locator('[data-dir="' + folderAt("orbit") + '"]')).toContainText("Already in your projects");
  await expect(dir(".secret-" + name)).toHaveCount(0);
  await page.getByText("Show hidden folders").click();
  await expect(dir(".secret-" + name)).toHaveCount(1);
  await page.locator('[data-dir="' + folderAt("orbit") + '"]').click();
  await expect(said(page)).toHaveText("Already in your projects.");
  await expect(send(page)).toBeDisabled();
  await page.locator(".win-up").click();
  await expect(el(page, "path")).toHaveValue(folderAt());
  await page.locator('[data-dir="' + folder + '"]').click();
  await expect(el(page, "name")).toHaveValue(new RegExp("^Wren "));
  await el(page, "name").fill("Wren " + info.project.name);
  await send(page).evaluate((button) => { button.click(); button.click(); });
  await expect(page.locator(".project-title")).toHaveText("Wren " + info.project.name);
  expect(sent).toEqual([{ existing: true, path: folder, title: "Wren " + info.project.name }]);
  // The window comes by itself; the decision does not.
  await expect(win(page).locator(".trust-item")).toHaveCount(2, { timeout: 60_000 });
  await expect(win(page).getByRole("checkbox")).not.toBeChecked();
  await expect(page.locator(".modal-backdrop [data-ok]")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(win(page)).toHaveCount(0);
  expect(trusted).toEqual([]);
  await expect(page.locator("[data-act=trust]")).toBeVisible();
  // Not asked again by itself on the next visit.
  await page.reload();
  await expect(page.locator("[data-act=trust]")).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(win(page)).toHaveCount(0);
});

test("a folder that cannot be read, or outside the allowed one, is refused in the window", async ({ page }, info) => {
  allowed.push(/status of (400|403|404|409)/);
  await home(page);
  await add(page, "Add a project…", info);
  await expect(el(page, "path")).toHaveValue(hub.home);
  for (const wrong of [folderAt("nowhere"), hub.base, "/"]) {
    await el(page, "path").fill(wrong);
    await expect(said(page)).toContainText("This folder cannot be read.");
    await expect(send(page)).toBeDisabled();
    await expect(el(page, "path")).toHaveValue(wrong);
  }
  // A link is not in the list, and its address typed by hand is refused.
  if (!fs.existsSync(folderAt("orbit-link"))) fs.symlinkSync(folderAt("orbit"), folderAt("orbit-link"), "dir");
  await el(page, "path").fill(folderAt());
  await expect(page.locator('[data-dir="' + folderAt("orbit") + '"]')).toBeVisible();
  await expect(page.locator('[data-dir="' + folderAt("orbit-link") + '"]')).toHaveCount(0);
  const kept = fs.readFileSync(path.join(process.env.CONTEXT_ROOM_HUB_HOME, "registry.json"), "utf8");
  await el(page, "path").fill(folderAt("orbit-link"));
  await expect(send(page)).toBeEnabled();
  await send(page).click();
  await expect(said(page)).toContainText("This path uses a symbolic link. Choose the real folder.");
  await expect(el(page, "path")).toHaveValue(folderAt("orbit-link"));
  expect(JSON.parse(fs.readFileSync(path.join(process.env.CONTEXT_ROOM_HUB_HOME, "registry.json"), "utf8")).projects.map((p) => p.id)).toEqual(JSON.parse(kept).projects.map((p) => p.id));
  await page.keyboard.press("Escape");
  await expect(win(page)).toHaveCount(0);
});

test("a project whose folder changed identity is never added again", async ({ page }, info) => {
  const registry = path.join(process.env.CONTEXT_ROOM_HUB_HOME, "registry.json"), entry = () => JSON.stringify(JSON.parse(fs.readFileSync(registry, "utf8")).projects.find((p) => p.id === hub.ferry.id));
  const before = entry(), sent = posts(page, "/api/context-hub/projects");
  await home(page);
  await add(page, "Add a project…", info);
  await expect(el(page, "path")).toHaveValue(hub.home);
  await el(page, "path").fill(hub.ferry.folder);
  await expect(said(page)).toHaveText("Already in your projects.");
  await expect(send(page)).toBeDisabled();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  expect(sent).toEqual([]);
  expect(entry()).toBe(before);
  // Its own window stays the way, and it waits for the person.
  await project(page, hub.ferry);
  const asked = posts(page, "/api/context-hub/confirm-location");
  await page.getByRole("button", { name: "Confirm location…" }).click();
  await expect(win(page)).toContainText(hub.ferry.folder);
  await page.keyboard.press("Escape");
  expect(asked).toEqual([]);
  expect(entry()).toBe(before);
});

test("create a project: its folder is made once, and never over another one", async ({ page }, info) => {
  allowed.push(/status of (400|409)/);
  const slug = "heron-" + info.project.name, file = put(folderAt(slug + "-old", "keep.txt"), "kept\n");
  await home(page);
  await add(page, "Add a project…", info);
  await expect(el(page, "path")).toHaveValue(hub.home);
  await el(page, "path").fill(folderAt());
  await expect(send(page)).toBeEnabled();
  await page.getByRole("button", { name: "Create a new folder instead" }).click();
  await expect(win(page)).toHaveAccessibleName("Create a project");
  await expect(el(page, "parent")).toHaveValue(folderAt());
  await el(page, "name").fill("Heron " + info.project.name + " old");
  await expect(line(page)).toHaveText("Creates " + folderAt(slug + "-old"));
  await send(page).click();
  await expect(said(page)).toHaveText(folderAt(slug + "-old") + " already exists.");
  expect(fs.readdirSync(path.dirname(file))).toEqual(["keep.txt"]);
  await el(page, "folder").fill("../" + slug);
  await send(page).click();
  await expect(said(page)).toHaveText("One new folder name, without slashes.");
  await el(page, "folder").fill(slug);
  await el(page, "parent").fill(folderAt("nowhere"));
  await send(page).click();
  await expect(said(page)).toHaveText("This parent folder cannot be read.");
  await el(page, "parent").fill(folderAt());
  await send(page).click();
  await expect(page.locator(".project-title")).toHaveText("Heron " + info.project.name + " old");
  expect(fs.existsSync(folderAt(slug, ".context-room"))).toBe(true);
  await page.waitForTimeout(1500);
  await expect(win(page)).toHaveCount(0);
});

test("a shared project starts as a proposal of the team's repository", async ({ page }, info) => {
  const id = "atlas-" + info.project.name.replace("chromium-", ""), sent = posts(page, "/api/context-hub/shared-projects");
  await home(page);
  await add(page, "New shared project", info);
  await expect(win(page)).toHaveAccessibleName("Create a shared project");
  await el(page, "name").fill("Atlas " + info.project.name.replace("chromium-", ""));
  await expect(el(page, "id")).toHaveValue(id);
  await send(page).click();
  await expect(said(page)).toHaveText("Say why your team needs this project.");
  await el(page, "why").fill("The phone has its own rules.");
  await el(page, "id").fill("Atlas Mobile");
  await send(page).click();
  await expect(said(page)).toHaveText("The ID takes lowercase letters, numbers, and hyphens.");
  await el(page, "id").fill(id);
  await el(page, "repo").selectOption(hub.shared[1]);
  expect(sent).toEqual([]);
  await send(page).click();
  await expect(toast(page)).toHaveText("Proposal created", { timeout: 60_000 });
  await expect(win(page)).toHaveCount(0);
  expect(sent).toHaveLength(1);
  // Nothing on main: the team reads it first.
  expect(execFileSync("git", ["-C", hub.shared[1], "show", "main:projects.json"], { encoding: "utf8" })).not.toContain(id);
});

test("a new document of a shared project without a local copy is a proposal too", async ({ page }) => {
  await home(page);
  // The Hub reads the shared repositories in its own time: ask for it.
  await socle(page, (m) => m.api("/api/context-hub/refresh", { method: "POST", body: {} }));
  const away = (await state(page)).projects.find((p) => p.mode === "shared" && p.shared?.projectId === "atlas");
  expect(away).toBeTruthy();
  await page.goto(hub.page(away.id));
  allowed.push(/status of (400|409)/);
  const sent = posts(page, "/api/context-hub/shared-documents"), title = "Shared rules " + Date.now(), file = "projects/atlas/docs/" + title.toLowerCase().replace(/ /g, "-") + ".md";
  await page.locator("#addDocBtn").click();
  await expect(win(page)).toContainText("Your team reviews the new file first.");
  await expect(el(page, "folder").locator("option")).toHaveCount(2);
  await el(page, "title").fill(title);
  await send(page).click();
  await expect(said(page)).toHaveText("Say why your team needs this document.");
  await el(page, "why").fill("Two teams ask the same thing.");
  // A document the team has already.
  await el(page, "file").fill("README.md");
  await send(page).click();
  await expect(said(page)).toHaveText("docs/README.md already exists. Choose another name.", { timeout: 60_000 });
  await el(page, "file").fill(path.basename(file));
  await send(page).click();
  await expect(toast(page)).toHaveText("Proposal created", { timeout: 60_000 });
  expect(sent).toHaveLength(2);
  // In the docs/ of the project, on one branch, and not on main.
  const git = (...args) => execFileSync("git", ["-C", hub.shared[0], ...args], { encoding: "utf8" }), holding = () => git("for-each-ref", "--format=%(refname)", "refs/heads/main", "refs/heads/proposal").split("\n").filter((ref) => ref && git("ls-tree", "-r", "--name-only", ref).split("\n").includes(file));
  expect(holding()).toHaveLength(1);
  expect(holding()).not.toContain("refs/heads/main");
  // The same document again, from another tab: the first proposal stays alone.
  await page.locator("#addDocBtn").click();
  await el(page, "title").fill(title);
  await el(page, "why").fill("Two teams ask the same thing.");
  await send(page).click();
  await expect(said(page)).toHaveText("A proposal already creates docs/" + path.basename(file) + ". Choose another name.", { timeout: 60_000 });
  expect(holding()).toHaveLength(1);
});

test("import from Codex: what is ready is ticked, a stale list is read again, nothing else is touched", async ({ page }, info) => {
  allowed.push(/status of 409/);
  const tag = info.project.name, ready = folderAt("codex-ready-" + tag), bare = folderAt("codex-<b>bare</b>-" + tag);
  put(path.join(ready, "README.md"), "# Ready\n"); put(path.join(bare, "README.md"), "# Bare\n");
  const list = (roots) => put(codexFile, JSON.stringify({ "local-projects": Object.fromEntries(roots.map((root, i) => ["p" + i, { id: "p" + i, name: path.basename(root), rootPaths: [root] }])), "project-order": roots.map((_, i) => "p" + i) }));
  list([ready, bare, hub.others.Orbit.folder, hub.ferry.folder, folderAt("gone")]);
  await home(page);
  await add(page, "Import from Codex", info);
  await expect(win(page)).toHaveAccessibleName("Import from Codex");
  const row = (root) => page.locator(".win-codex label").filter({ has: page.locator('input[value="' + root + '"]') });
  await expect(row(ready)).toContainText("Will create .context-room");
  await expect(row(hub.others.Orbit.folder)).toContainText("Already in Context Room");
  await expect(row(folderAt("gone"))).toContainText("Folder missing");
  await expect(row(hub.ferry.folder)).toContainText("Location to confirm");
  for (const root of [hub.others.Orbit.folder, hub.ferry.folder, folderAt("gone")]) await expect(row(root).getByRole("checkbox")).toBeDisabled();
  await expect(send(page)).toBeDisabled();
  await row(ready).click();
  await expect(send(page)).toHaveText("Import 1 project");
  await expect(line(page)).toHaveText("Adds 1 folder and creates .context-room in 1 of them. Nothing else in your folders changes.");
  // Codex changed its list meanwhile.
  list([ready, bare]);
  await send(page).click();
  await expect(said(page)).toHaveText("The list of Codex changed. Look at it again, then import.");
  await expect(page.locator(".win-codex label")).toHaveCount(2);
  await expect(row(ready).getByRole("checkbox")).toBeChecked();
  await expect(row(bare).getByRole("checkbox")).not.toBeChecked();
  await send(page).click();
  await expect(toast(page)).toHaveText("Imported 1 project", { timeout: 60_000 });
  expect(fs.existsSync(path.join(ready, ".context-room"))).toBe(true);
  expect(fs.existsSync(path.join(bare, ".context-room"))).toBe(false);
  await nothingRuns(page);
  fs.rmSync(codexFile);
  await add(page, "Import from Codex", info);
  await expect(page.locator(".win-codex")).toContainText("Codex Desktop has no project list on this Mac.");
  await expect(send(page)).toBeDisabled();
});

test("the entries of the page open these windows: empty start page, Agents, and never by ⌘K alone", async ({ page }, info) => {
  await page.route("**/api/context-hub", async (route) => { const answer = await route.fetch(), value = await answer.json(); await route.fulfill({ response: answer, json: { ...value, projects: [], localReviews: [], items: [] } }); });
  await page.goto(hub.page(""));
  await expect(page.locator(".first-launch-title")).toHaveText("Add your first project");
  await page.getByRole("button", { name: "Add a project…" }).filter({ visible: true }).click();
  await expect(win(page)).toHaveAccessibleName("Add a project");
  await expect(el(page, "path")).toHaveValue(hub.home);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-act=create]")).toBeFocused();
  await page.unrouteAll({ behavior: "wait" });
  if (isPhone(info)) return;
  // The keyboard alone: menu, arrow keys or Tab, Enter, Escape; focus comes back on the button.
  await home(page);
  await page.locator(".add-project-btn").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "New shared project" }).focus();
  await page.keyboard.press("Enter");
  await expect(el(page, "repo")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(el(page, "name")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(win(page)).toHaveCount(0);
  await expect(page.locator(".add-project-btn")).toBeFocused();
});

test("on a phone or a computer: names, contrast, sizes, nothing cut", async ({ page }, info) => {
  test.setTimeout(300_000);
  put(codexFile, JSON.stringify({ "local-projects": { a: { id: "a", name: "Swift", rootPaths: [put(folderAt("swift", "README.md"), "# Swift\n").replace("/README.md", "")] } }, "project-order": ["a"] }));
  const windows = [["New document", hub.atlas, () => page.locator("#addDocBtn").click()], ["New folder", hub.atlas, async () => { await page.locator("#manageBtn").click(); await page.getByRole("menuitem", { name: "New folder…" }).click(); }],
    ["Add a project", null, () => add(page, "Add a project…", info)], ["Create a project", null, async () => { await add(page, "Add a project…", info); await page.getByRole("button", { name: "Create a new folder instead" }).click(); }],
    ["Create a shared project", null, () => add(page, "New shared project", info)], ["Import from Codex", null, () => add(page, "Import from Codex", info)], ["Recovery of Kite is paused", hub.others.Kite, () => page.locator("[data-act=recovery]").click()]];
  for (const colorScheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme });
    for (const [name, entry, open] of windows) {
      if (entry) await project(page, entry); else await home(page);
      await open();
      await expect(win(page)).toHaveAccessibleName(name);
      await expect(win(page).locator("[role=status]").filter({ hasText: "Reading" })).toHaveCount(0);
      if (name === "New document") await page.locator(".is-create summary").click();
      const seen = await new AxeBuilder({ page }).include(".is-create").analyze();
      expect(seen.violations.map((v) => name + " " + colorScheme + ": " + v.id + " " + v.nodes.map((n) => n.target).join(", "))).toEqual([]);
      const wrong = await page.locator(".is-create .modal-window").evaluate((box, phone) => {
        const out = box.scrollWidth > box.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1 ? ["wide"] : [];
        for (const one of box.querySelectorAll("input:not([type=checkbox]), select, textarea, button, summary, label.win-check, label.trust-item")) {
          const { height } = one.getBoundingClientRect(), text = parseFloat(getComputedStyle(one).fontSize);
          if (!height) continue;
          if (phone && height < 40 && !one.closest(".trust-item .win-check")) out.push((one.name || one.className) + " " + height);
          if (phone && one.matches("input, select, textarea") && text < 16) out.push((one.name || one.className) + " text " + text);
        }
        return out;
      }, isPhone(info));
      expect(wrong, name).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(win(page)).toHaveCount(0);
    }
  }
  fs.rmSync(codexFile);
});

test("an update that stopped halfway: it is named, and only a person abandons it", async ({ page }) => {
  await home(page);
  const kite = hub.others.Kite, sent = posts(page, "/api/context-hub/shared-recovery/abandon");
  if (!(await state(page)).projects.find((p) => p.id === kite.id).sharedRecovery) test.skip(true, "abandoned in the run of the other browser");
  await project(page, kite);
  await expect(page.locator(".notice-title", { hasText: "Recovery required" })).toBeVisible();
  // The documents stay readable.
  await expect(page.locator(".doc-row").first()).toBeVisible();
  await expect(win(page)).toHaveCount(0);
  await page.locator("[data-act=recovery]").click();
  await expect(win(page)).toHaveAccessibleName("Recovery of Kite is paused");
  await expect(page.locator(".path-box")).toContainText(/Connect project · started today at \d\d:\d\d/);
  await page.getByRole("button", { name: "Keep it paused" }).click();
  await expect(win(page)).toHaveCount(0);
  expect(sent).toEqual([]);
  await page.locator("[data-act=recovery]").click();
  await send(page).click();
  await expect(toast(page)).toHaveText("Recovery archived. Connect Kite again in Settings.");
  await expect(page.locator("[data-act=recovery]")).toHaveCount(0);
  expect(sent).toHaveLength(1);
});
