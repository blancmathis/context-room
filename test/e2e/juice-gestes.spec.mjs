import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { createLocalDocumentationProposal } from "../../src/context_room.mjs";
import { juiceHub } from "./juice-hub.mjs";
import { SECRET } from "./juice-agents.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });

// The new page, the gestures the classic page had: none of them opens the classic page. A temporary Hub and a temporary HOME.
let hub, draft;
test.beforeAll(async () => {
  test.setTimeout(300_000);
  hub = await juiceHub({ agents: true });
  const put = (file, text) => { const full = path.join(hub.atlas.folder, file); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, text); };
  put(".claude/settings.json", JSON.stringify({ hooks: { PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "node guard.mjs --key " + SECRET }] }] } }, null, 2) + "\n");
  // A draft that nobody has sent for review.
  draft = createLocalDocumentationProposal(hub.others.Harbor.folder, { title: "Shorter glossary", description: "" });
  fs.appendFileSync(path.join(draft.editRoot, hub.path("Harbor", "Glossary")), "\nWritten in a draft.\n");
});
test.afterAll(async () => { await hub?.close(); });

let problems, allowed;
const watch = (page) => {
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("request", (request) => { if (!request.url().startsWith(hub.origin) && !/^(data|blob):/.test(request.url())) problems.push("outside: " + request.url()); });
};
test.beforeEach(async ({ page }) => { problems = []; allowed = []; watch(page); });
// The browser itself writes a line for each refusal a test asks for: that test names it, and nothing else is let through.
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks/.test(text) && !allowed.some((one) => one.test(text)))).toEqual([]); });

const mod = process.platform === "darwin" ? "Meta" : "Control";
const phone = (info) => info.project.name === "chromium-mobile";
const desktopOnly = (info) => test.skip(phone(info), "keyboard and mouse");
const param = (page, name) => new URL(page.url()).searchParams.get(name);
const toast = (page) => page.locator("#toast");
const dialog = (page) => page.locator(".modal-backdrop.is-open .modal-window").filter({ visible: true }).first();
const item = (page, name) => page.locator(".menu-popover.is-open").getByRole("menuitem", { name });
const row = (page, title) => page.locator(".doc-row").filter({ has: page.locator('.doc-title[title="' + title + '"]') });
const folder = (page, name) => page.locator(".folder-line").filter({ has: page.locator('.folder-head[data-folder="' + name + '"]') });
const bar = (page) => page.getByRole("region", { name: "Request of the agent" });
const juice = async (page) => { expect(param(page, "ui")).toBeNull(); await expect(page.locator("#screen")).toBeAttached(); await expect(page.locator("#main")).toBeVisible(); };
const open = async (page, id) => { await page.goto(hub.page(id)); await expect(page.locator(".project-title")).toBeVisible(); await expect(page.locator(".doc-row").first()).toBeVisible({ timeout: 30_000 }); };
const read = async (page, entry, title) => { const file = hub.path(entry.title, title); await page.goto(hub.read(entry.id, file)); await expect(page.locator("#docProse .markdown-line:not(.blank)").last()).toBeVisible({ timeout: 30_000 }); return file; };
const scope = (entry) => JSON.stringify((({ watchAllow, watchRules }) => ({ watchAllow, watchRules }))(JSON.parse(fs.readFileSync(entry.configPath, "utf8"))));
const watched = async (page, entry, file) => { const answer = await page.request.get(hub.origin + "/api/context-hub/project-docs?projectId=" + entry.id); return (await answer.json()).files.find((one) => one.path === file).watched !== false; };
/** As in the other files: the approved drawing dims what is not watched, and writes dates and counts in #666666 on dark, 3:1 at least. */
const approved = (id, node) => id === "color-contrast" && node.any[0]?.data?.fgColor === "#666666" && node.any[0].data.contrastRatio >= 3;
const unmarked = async (page) => {
  const { violations } = await new AxeBuilder({ page }).exclude(".doc-row.is-unwatched").exclude({ fromShadowDom: [".cr-side", ".is-dimmed"] }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  return violations.flatMap(({ id, nodes }) => nodes.filter((node) => !approved(id, node)).map((node) => id + " " + node.target.flat().join(" ") + " " + (node.any[0]?.data?.contrastRatio || "")));
};
/** Buttons and fields under 40 px in a part of the page. */
const small = (locator) => locator.evaluate((part) => [...part.querySelectorAll("a, button, input, textarea")].filter((node) => node.getClientRects().length && node.getBoundingClientRect().height < 39.5).map((node) => (node.getAttribute("aria-label") || node.textContent).trim() + " " + node.getBoundingClientRect().height));
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

let asked = 0;
/** What « context-room agent open » sends to this window. */
const command = async (page, data) => {
  await expect.poll(() => param(page, "workspace")).toBeTruthy();
  const id = data.id || "gestes-" + ++asked, answer = await page.request.post(hub.origin + "/api/workspaces/" + param(page, "workspace") + "/command", { maxRetries: 1, data: { action: "navigate", ...data, id } });
  expect(answer.ok(), await answer.text()).toBe(true);
  return id;
};

/** The places the page showed. A place is marked for less than two seconds: a busy computer can look too late. */
const marks = async (page) => {
  await page.evaluate(() => { window.marked = []; new MutationObserver((all) => { for (const { target } of all) if (target.matches("#docProse .is-highlighted")) window.marked.push(target.textContent); }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"] }); });
  return (text) => expect.poll(() => page.evaluate(() => window.marked.join("\n")), { timeout: 20_000 }).toContain(text);
};

test("an agent opens a file, at its place, then the settings: always in this page, and once", async ({ page }) => {
  const file = hub.path("Atlas", "Known limits");
  await open(page, hub.atlas.id);
  const marked = await marks(page);
  const id = await command(page, { view: "file", projectId: hub.atlas.id, path: file, target: { type: "text", value: "runs again every 30" } });
  await expect.poll(() => param(page, "file")).toBe(file);
  await juice(page);
  await expect(toast(page)).toContainText("The agent opened");
  await marked("runs again every 30");
  // The same request again changes nothing, also after a reload.
  await page.goto(hub.page(hub.atlas.id));
  await expect(page.locator(".project-title")).toBeVisible();
  await command(page, { id, view: "file", projectId: hub.atlas.id, path: file });
  await page.waitForTimeout(1500);
  expect(param(page, "file")).toBeNull();
  await command(page, { view: "settings", settingsSection: "preferences" });
  await expect.poll(() => param(page, "view")).toBe("settings");
  expect(param(page, "settings")).toBe("appearance");
  await juice(page);
  // A place that is not in the text is said.
  await command(page, { view: "file", projectId: hub.atlas.id, path: file, target: { type: "heading", value: "No such title" } });
  await expect(toast(page)).toHaveText("The agent showed a place that is not in this text.", { timeout: 20_000 });
});

test("the place an agent asks for is shown, also when the reading page is slow to load", async ({ page }) => {
  const file = hub.path("Atlas", "Known limits");
  await page.route("**/juice/lecture.js*", async (route) => { await new Promise((done) => setTimeout(done, 1500)); await route.continue(); });
  await open(page, hub.atlas.id);
  const marked = await marks(page);
  await command(page, { view: "file", projectId: hub.atlas.id, path: file, target: { type: "text", value: "runs again every 30" } });
  await expect.poll(() => param(page, "file")).toBe(file);
  await marked("runs again every 30");
});

test("an agent never takes the page from someone who writes: Later, then Go, and the text is kept", async ({ page }, info) => {
  const one = hub.others.Meridian, file = await read(page, one, "Glossary"), full = path.join(one.folder, file), to = { view: "file", projectId: hub.atlas.id, path: hub.path("Atlas", "Glossary") };
  await page.locator("#docProse .markdown-line", { hasText: "The step runs" }).click({ position: { x: 2, y: 12 } });
  await expect(page.locator("#docEditor")).toBeFocused();
  await page.keyboard.type("Kept: ");
  await command(page, to);
  await expect(bar(page)).toContainText("You are writing here. Your text is kept.");
  await expect(bar(page)).toContainText(to.path);
  await expect(page.locator("#docEditor")).toBeFocused();
  expect(param(page, "file")).toBe(file);
  if (phone(info)) { expect(await small(bar(page))).toEqual([]); expect(await wide(page)).toBeLessThanOrEqual(0); }
  expect(await unmarked(page)).toEqual([]);
  await page.keyboard.type("more, ");
  await bar(page).getByRole("button", { name: "Later" }).click();
  await expect(bar(page)).toHaveCount(0);
  await expect(page.locator("#docEditor")).toHaveValue(/Kept: more, The step runs/);
  expect(param(page, "file")).toBe(file);
  await page.locator("#docEditor").focus();
  await command(page, to);
  await bar(page).getByRole("button", { name: "Go" }).click();
  await expect.poll(() => param(page, "file")).toBe(to.path);
  await juice(page);
  await expect.poll(() => fs.readFileSync(full, "utf8")).toContain("Kept: more, The step runs");
});

test("an agent does not leave a review without asking, and leaving decides nothing", async ({ page }) => {
  const file = hub.path("Field Notes", "Interview guide"), full = path.join(hub.notes.folder, file), before = fs.readFileSync(full, "utf8");
  await page.goto(hub.read(hub.notes.id, file, "&review=1"));
  await expect(page.locator('[data-act="accept"]').filter({ visible: true }).first()).toBeEnabled({ timeout: 30_000 });
  await command(page, { view: "hub" , projectId: hub.atlas.id });
  await expect(bar(page)).toContainText("You are in a review. Leaving it decides nothing.");
  expect(param(page, "file")).toBe(file);
  await bar(page).getByRole("button", { name: "Go" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".project-title")).toHaveText("Atlas");
  await juice(page);
  expect(fs.readFileSync(full, "utf8")).toBe(before);
  const { items } = await (await page.request.get(hub.origin + "/api/context-hub")).json();
  expect(items.filter((one) => one.projectId === hub.notes.id).flatMap((one) => (one.reviews || []).map((r) => r.path))).toContain(file);
});

test("two tabs with the name of one window: one of them plays the request", async ({ page, context }) => {
  await open(page, hub.atlas.id);
  await expect.poll(() => param(page, "workspace")).toBeTruthy();
  const second = await context.newPage();
  watch(second);
  await second.goto(page.url());
  await expect(second.locator(".project-title")).toBeVisible();
  const same = param(second, "workspace") === param(page, "workspace"), file = hub.path("Atlas", "Data model");
  await command(second, { view: "file", projectId: hub.atlas.id, path: file });
  await expect.poll(() => [page, second].filter((one) => param(one, "file") === file).length, { timeout: 15_000 }).toBe(1);
  await page.waitForTimeout(1500);
  expect([page, second].filter((one) => param(one, "file") === file), "same name: " + same).toHaveLength(1);
});

test("⌘K, « To review »: the file opens in its review", async ({ page }, info) => {
  desktopOnly(info);
  await open(page, hub.notes.id);
  await page.keyboard.press(mod + "+k");
  // The group shows the first files that wait: here, those of Atlas.
  const found = page.locator("#goto").locator("a", { hasText: "SKILL.md" }).first();
  await expect(found).toBeVisible();
  const to = new URL(await found.getAttribute("href"), hub.origin).searchParams;
  expect([to.get("ui"), to.get("project"), Boolean(to.get("review"))]).toEqual([null, hub.atlas.id, true]);
  await found.click();
  await expect.poll(() => param(page, "review")).toBeTruthy();
  expect(param(page, "file")).toBe(to.get("file"));
  await expect(page.locator('[data-act="accept"]').filter({ visible: true }).first()).toBeEnabled({ timeout: 30_000 });
  await juice(page);
});

test("menu of a document: watch it, stop with the list of what leaves, and the refusals", async ({ page }) => {
  const file = hub.path("Atlas", "Pricing notes"), before = scope(hub.atlas);
  await open(page, hub.atlas.id);
  const menu = async () => { await row(page, "Pricing notes").locator(".row-more-btn").click(); };
  await menu();
  await item(page, "Watch this file").click();
  await expect(toast(page)).toHaveText("Changes in Pricing notes now wait for you");
  expect(await watched(page, hub.atlas, file)).toBe(true);
  await expect(row(page, "Pricing notes")).not.toHaveClass(/is-unwatched/);
  const during = scope(hub.atlas);
  expect(during).not.toBe(before);
  await menu();
  await item(page, "Stop watching").click();
  await expect(dialog(page)).toContainText("Stop reviewing Pricing notes?");
  await expect(dialog(page).locator(".lost-list li")).toHaveText([file]);
  expect(await unmarked(page)).toEqual([]);
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  expect(scope(hub.atlas)).toBe(during);
  await menu();
  await item(page, "Stop watching").click();
  await dialog(page).getByRole("button", { name: "Stop reviewing" }).click();
  await expect(toast(page)).toHaveText("Saved");
  expect(await watched(page, hub.atlas, file)).toBe(false);
  await expect(row(page, "Pricing notes")).toHaveClass(/is-unwatched/);
  // An agent file is always reviewed: the same refusal as in the classic page.
  await page.goto(hub.read(hub.atlas.id, "AGENTS.md"));
  await page.locator("[data-act=more]").filter({ visible: true }).first().click();
  await item(page, "Stop watching").click();
  await expect(toast(page)).toHaveText("AGENTS.md files always stay in review.");
  await juice(page);
});

test("a file that comes while the question is open stays in review, and is named", async ({ page }) => {
  const entry = hub.others.Forma, dir = "docs/engineering", late = dir + "/arrived-late.md", before = scope(entry);
  await open(page, entry.id);
  const ask = async () => { await folder(page, dir).locator(".row-more-btn").dispatchEvent("click"); await item(page, "Stop watching").click(); await expect(dialog(page)).toContainText("Stop reviewing Engineering?"); };
  await ask();
  await expect(dialog(page).locator(".lost-list li")).toHaveText([dir + "/data-model.md", dir + "/system-overview.md"]);
  fs.writeFileSync(path.join(entry.folder, late), "# Arrived late\n");
  await dialog(page).getByRole("button", { name: "Stop reviewing" }).click();
  await expect(dialog(page).locator(".ask-error")).toContainText(late + " would leave review too. Close and start again.");
  expect(scope(entry)).toBe(before);
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await ask();
  await expect(dialog(page).locator(".lost-list li")).toHaveText([late, dir + "/data-model.md", dir + "/system-overview.md"]);
  await dialog(page).getByRole("button", { name: "Stop reviewing" }).click();
  await expect(toast(page)).toHaveText("Saved");
  expect(await watched(page, entry, late)).toBe(false);
});

test("the code of a menu comes late: it works on the document of the click, never on the page opened since", async ({ page }) => {
  let release, asked;
  const wait = new Promise((done) => { release = done; }), seen = new Promise((done) => { asked = done; });
  await page.route("**/ui/juice/portee.js*", async (route) => { asked(); await wait; await route.continue(); });
  const file = hub.path("Atlas", "Pricing notes"), others = [scope(hub.others.Kite), scope(hub.atlas)];
  expect(await watched(page, hub.atlas, file)).toBe(false);
  await open(page, hub.atlas.id);
  await row(page, "Pricing notes").locator(".row-more-btn").click();
  await item(page, "Watch this file").click();
  await seen;
  await page.evaluate((url) => { history.pushState(null, "", url); dispatchEvent(new PopStateEvent("popstate")); }, hub.page(hub.others.Kite.id));
  await expect(page.locator(".project-title")).toContainText("Kite");
  release();
  await expect(toast(page)).toHaveText("Changes in Pricing notes now wait for you");
  expect(await watched(page, hub.atlas, file)).toBe(true);
  expect(scope(hub.others.Kite)).toBe(others[0]);
  fs.writeFileSync(hub.atlas.configPath, JSON.stringify({ ...JSON.parse(fs.readFileSync(hub.atlas.configPath, "utf8")), ...JSON.parse(others[1]) }, null, 2) + "\n");
});

test("Delete…, from the list and from the page: a question first, then the file leaves the disk", async ({ page }) => {
  const kite = hub.others.Kite, listed = hub.path("Kite", "Roadmap"), shown = hub.path("Kite", "Glossary"), on = (file) => fs.existsSync(path.join(kite.folder, file));
  // A page that still reads the file it has just deleted gets « not found ».
  allowed.push(/status of 404/);
  await open(page, kite.id);
  await row(page, "Roadmap").locator(".row-more-btn").click();
  await item(page, "Delete…").click();
  await expect(dialog(page)).toContainText("Delete this file from disk?");
  await expect(dialog(page).locator(".file-path")).toHaveText(listed);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  expect(on(listed)).toBe(true);
  await row(page, "Roadmap").locator(".row-more-btn").click();
  await item(page, "Delete…").click();
  await dialog(page).getByRole("button", { name: "Delete file" }).click();
  await expect.poll(() => on(listed)).toBe(false);
  await expect(row(page, "Roadmap")).toHaveCount(0);
  await juice(page);
  await read(page, kite, "Glossary");
  await page.locator("[data-act=more]").filter({ visible: true }).first().click();
  await item(page, "Delete…").click();
  await dialog(page).getByRole("button", { name: "Delete file" }).click();
  await expect.poll(() => on(shown)).toBe(false);
  await expect.poll(() => param(page, "file")).toBeNull();
  await juice(page);
});

test("a folder: right click, new document there, what to watch, delete", async ({ page }, info) => {
  const pine = hub.others.Pine, dir = "docs/engineering", start = scope(pine);
  await open(page, pine.id);
  const menu = async () => { if (phone(info)) await folder(page, dir).locator(".row-more-btn").click(); else await folder(page, dir).locator(".folder-head").click({ button: "right" }); await expect(page.locator(".menu-popover.is-open")).toHaveAttribute("aria-label", "Folder options"); };
  await menu();
  if (phone(info)) expect(await small(page.locator(".menu-popover.is-open"))).toEqual([]);
  expect(await unmarked(page)).toEqual([]);
  await item(page, "New document…").click();
  await expect(dialog(page)).toContainText(dir);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await menu();
  await item(page, "Pin to project page").click();
  await expect(page.locator(".pinned-list")).toContainText("Engineering");
  // Less than today is a second question; Cancel leaves the scope as it was.
  await menu();
  await item(page, "Watch this folder…").click();
  await dialog(page).getByRole("radio", { name: "Files that exist today", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Watch" }).click();
  await expect(dialog(page)).toContainText("Review less of Engineering?");
  await expect(dialog(page)).toContainText("Files added later will not be reviewed.");
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  expect(scope(pine)).toBe(start);
  await menu();
  await item(page, "Stop watching").click();
  await expect(dialog(page).locator(".lost-list li")).toHaveText([dir + "/data-model.md", dir + "/system-overview.md"]);
  await dialog(page).getByRole("button", { name: "Stop reviewing" }).click();
  await expect(toast(page)).toHaveText("Saved");
  expect(await watched(page, pine, dir + "/data-model.md")).toBe(false);
  expect(await watched(page, pine, hub.path("Pine", "Welcome"))).toBe(true);
  await menu();
  await item(page, "Watch this folder…").click();
  await dialog(page).getByRole("radio", { name: "All files, and new ones", exact: true }).click();
  await dialog(page).getByRole("button", { name: "Watch" }).click();
  await expect(toast(page)).toHaveText("Changes in Engineering now wait for you");
  expect(await watched(page, pine, dir + "/data-model.md")).toBe(true);
  await menu();
  await item(page, "Delete…").click();
  await expect(dialog(page)).toContainText("files in it go too.");
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  expect(fs.existsSync(path.join(pine.folder, dir))).toBe(true);
  await menu();
  await item(page, "Delete…").click();
  await dialog(page).getByRole("button", { name: "Delete folder" }).click();
  await expect.poll(() => fs.existsSync(path.join(pine.folder, dir))).toBe(false);
  await expect(folder(page, dir)).toHaveCount(0);
  await juice(page);
});

test("Working drafts: the draft opens here, its text is saved, and nothing is sent without « Submit for review »", async ({ page }) => {
  const sent = [], file = path.join(draft.editRoot, hub.path("Harbor", "Glossary"));
  page.on("request", (request) => { if (/local-draft-submit/.test(request.url())) sent.push(request.url()); });
  await page.goto(hub.list);
  await page.locator("#draftsBtn").click({ timeout: 30_000 });
  await page.getByRole("button", { name: /Shorter glossary/ }).click();
  const editor = page.locator("dialog.local-draft-editor"), text = editor.locator("textarea");
  const pick = () => editor.getByRole("navigation", { name: "Draft files" }).getByRole("button", { name: /glossary\.md/ }).click();
  await pick();
  await expect(text).toHaveValue(/Written in a draft\./);
  await text.focus();
  await text.evaluate((area) => area.setSelectionRange(area.value.length, area.value.length));
  await page.keyboard.type("And one more line.");
  await editor.getByRole("button", { name: "Close" }).click();
  await expect(editor.getByRole("status")).toHaveText("Save the draft or undo unsaved edits before closing.");
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(editor.getByRole("status")).toContainText("Nothing submitted or accepted.");
  expect(fs.readFileSync(file, "utf8")).toContain("And one more line.");
  await editor.getByRole("button", { name: "Close" }).click();
  await expect(editor).toHaveCount(0);
  await juice(page);
  expect(sent).toEqual([]);
  await page.getByRole("button", { name: /Shorter glossary/ }).click();
  await pick();
  await expect(text).toHaveValue(/And one more line\./);
});

test("notes of an agent: seen, Go, Resolve, and a note that stays when the Hub refuses", async ({ page }, info) => {
  const one = hub.others.Orbit, file = "docs/engineering/reading-page.md", at = "/api/agent/annotations?path=" + encodeURIComponent(file), headers = { "x-context-room-target-project": one.id };
  await page.goto(hub.read(one.id, file));
  await expect(page.locator("#docProse .markdown-line:not(.blank)").last()).toBeAttached({ timeout: 30_000 });
  const heading = await page.locator("#docProse [data-heading-text]").last().getAttribute("data-heading-text");
  const made = await page.request.post(hub.origin + "/api/agent/annotations", { headers, data: { path: file, note: "Check <b>this</b> part.", target: heading, targetType: "heading" } });
  expect(made.ok(), await made.text()).toBe(true);
  await page.reload();
  const notes = page.getByRole("region", { name: "Notes of the agent" });
  await expect(notes).toContainText("Check <b>this</b> part.");
  await expect(notes).toContainText(heading);
  if (phone(info)) { expect(await small(notes)).toEqual([]); expect(await wide(page)).toBeLessThanOrEqual(0); }
  expect(await unmarked(page)).toEqual([]);
  await notes.getByRole("button", { name: "Go to " + heading }).click();
  await expect(page.locator("#docProse .is-highlighted")).toContainText(heading);
  await expect(page.locator("#docProse [data-heading-text]").last()).toBeInViewport();
  // A real refusal of the Hub: the notes of the project cannot be read for a moment.
  const store = path.join(one.folder, ".context-room/agent-annotations.json"), kept = fs.readFileSync(store, "utf8");
  fs.writeFileSync(store, "{ not readable");
  // What the page reads again in that moment fails too: the note stays.
  const unread = (url) => url.pathname === "/api/agent/annotations", failed = (route) => route.fulfill({ status: 500, json: { error: "Not readable" } });
  await page.route(unread, failed);
  allowed.push(/status of (400|409|500)/);
  await notes.getByRole("button", { name: /^Resolve/ }).click();
  await expect(toast(page)).toContainText("Not resolved");
  await expect(notes).toBeVisible();
  fs.writeFileSync(store, kept);
  await page.unroute(unread, failed);
  await notes.getByRole("button", { name: /^Resolve/ }).click();
  await expect(toast(page)).toHaveText("Note resolved");
  await expect(notes).toHaveCount(0);
  const { annotations } = await (await page.request.get(hub.origin + at, { headers })).json();
  expect(annotations.filter((note) => !note.resolved)).toEqual([]);
});

test("Agents: a hook opens on its own page, and the list never shows its command", async ({ page }) => {
  await page.goto(hub.agents(hub.atlas.id, "&agent=claude-code"));
  await expect(page.locator(".agents-page .tokens-line")).toContainText("tokens at the start of each session", { timeout: 30_000 });
  await page.locator('#main [data-act="fold hooks"]').click();
  const hook = page.locator("a.item-row", { hasText: "PostToolUse" });
  await expect(hook).toContainText(".claude/settings.json");
  expect(await page.content()).not.toContain(SECRET);
  await hook.click();
  await expect.poll(() => param(page, "section")).toBe("hook");
  await expect(page.locator("#main")).toContainText("guard.mjs", { timeout: 20_000 });
  await juice(page);
  expect(await unmarked(page)).toEqual([]);
  // A hook that is not in the list any more is said, never guessed.
  allowed.push(/404/);
  await page.goto(hub.agents(hub.atlas.id, "&section=hook&file=" + encodeURIComponent(".claude/none.json")));
  await expect(page.locator("#main")).toContainText("This hook is not in the list any more.", { timeout: 20_000 });
});

test("Agents: the environment of a folder, and a folder outside the project", async ({ page }) => {
  await open(page, hub.atlas.id);
  await folder(page, "docs/engineering").locator(".row-more-btn").click();
  await item(page, "Agent environment").click();
  await expect.poll(() => param(page, "section")).toBe("folder");
  await expect(page.locator(".agents-title")).toHaveText("docs/engineering");
  await expect(page.locator("#main")).toContainText("Agent instructions", { timeout: 30_000 });
  await expect(page.locator("#main")).toContainText("CLAUDE.md");
  expect(await page.content()).not.toContain(SECRET);
  expect(await unmarked(page)).toEqual([]);
  allowed.push(/500|400/);
  await page.goto(hub.agents(hub.atlas.id, "&section=folder&file=" + encodeURIComponent("../field-notes")));
  await expect(page.locator("#main")).toContainText("The environment of this folder could not be read.", { timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("Agents: the global instructions of one agent are deleted here, with a backup, after a question", async ({ page }) => {
  const full = path.join(hub.home, ".codex/AGENTS.md"), kite = hub.others.Kite, more = page.locator('#main [data-act="more"]').filter({ visible: true });
  // Everywhere else the Hub gives no door to delete it, as in the classic page: the menu does not offer it.
  await page.goto(hub.agents("", "&agent=codex"));
  await page.locator("#sec-instructions a.item-row", { hasText: "AGENTS.md" }).first().click({ timeout: 30_000 });
  await expect(page.locator("#main")).toContainText("Write in plain, direct English.", { timeout: 20_000 });
  await more.click();
  await expect(item(page, "Copy path")).toBeVisible();
  await expect(item(page, "Delete…")).toHaveCount(0);
  // A project whose settings read the instructions of every project.
  const own = JSON.parse(fs.readFileSync(kite.configPath, "utf8"));
  fs.writeFileSync(kite.configPath, JSON.stringify({ ...own, startupContext: { ...own.startupContext, enabled: true, projectOnly: false, globalPaths: ["~/.codex/AGENTS.md"] } }, null, 2) + "\n");
  await page.goto(hub.agents(kite.id, "&agent=codex&file=" + encodeURIComponent("~/.codex/AGENTS.md")));
  const ask = async () => { await more.click(); await item(page, "Delete…").click(); await expect(dialog(page)).toContainText("Context Room will back it up first."); };
  await expect(page.locator("#main")).toContainText("Write in plain, direct English.", { timeout: 20_000 });
  await ask();
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  expect(fs.existsSync(full)).toBe(true);
  await ask();
  // The page may be reading the file again at the very moment it goes.
  allowed.push(/404/);
  await dialog(page).getByRole("button", { name: "Delete file" }).click();
  await expect(toast(page)).toHaveText("Deleted AGENTS.md. A backup is kept.");
  expect(fs.existsSync(full)).toBe(false);
  await expect.poll(() => param(page, "file")).toBeNull();
  await juice(page);
});

test("First review: « Review settings » stays in this page", async ({ page }) => {
  await page.goto(hub.page(hub.fresh.id));
  await page.locator("#main").getByRole("link", { name: "Review settings" }).filter({ visible: true }).first().click({ timeout: 30_000 });
  await expect.poll(() => param(page, "settings")).toBe("review");
  await juice(page);
  await expect(page.locator("#main")).toContainText("Compass");
});

test("Settings: the guide of the agent command opens in a window", async ({ page }, info) => {
  await page.goto(hub.settings(hub.atlas.id, "agents"));
  await page.getByRole("button", { name: "Open Agent CLI guide" }).click({ timeout: 30_000 });
  await expect(dialog(page)).toContainText("Agent CLI guide");
  await expect(dialog(page).getByRole("button", { name: "Copy instructions" })).toBeVisible();
  if (phone(info)) { expect(await small(dialog(page))).toEqual([]); expect(await wide(page)).toBeLessThanOrEqual(0); }
  expect(await unmarked(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open Agent CLI guide" })).toBeFocused();
});

test("sounds: one file makes none, the end of the review has its own", async ({ page }) => {
  await page.route(/\/ui\/sounds\.mjs/, (route) => route.fulfill({ contentType: "text/javascript", body: "export function playCue(name) { (window.cues ||= []).push(name); }" }));
  const file = hub.path("Field Notes", "Research consent"), heard = () => page.evaluate(() => (window.cues || []).filter((name) => name !== "interaction"));
  const settings = async (enabled) => { const now = (await (await page.request.get(hub.origin + "/api/settings")).json()).settings; return page.route("**/api/settings", async (route) => { if (route.request().method() !== "GET") return route.continue(); return route.fulfill({ json: { settings: { ...now, sounds: { ...now.sounds, enabled, volume: 0.4 } } } }); }); };
  await settings(true);
  await page.goto(hub.read(hub.notes.id, file, "&review=1"));
  const accept = page.locator('[data-act="accept"]').filter({ visible: true }).first();
  await expect(accept).toBeEnabled({ timeout: 30_000 });
  await expect(page.locator(".review-pos").filter({ visible: true })).toHaveText(/ of 2$/, { timeout: 60_000 });
  expect(await heard()).toEqual([]);
  await accept.click();
  // One more file waits in this series: no sound for one file.
  await expect.poll(() => param(page, "file")).toBe(hub.path("Field Notes", "Interview guide"));
  await expect(accept).toBeEnabled({ timeout: 30_000 });
  expect(await heard()).toEqual([]);
  await accept.click();
  await expect.poll(heard, { timeout: 20_000 }).toEqual(["review-complete"]);
});

test("Find in project: the arrows go through the documents, Enter opens", async ({ page }, info) => {
  desktopOnly(info);
  await open(page, hub.others.Forma.id);
  await page.keyboard.press("/");
  const field = page.locator("#findInput"), shown = page.locator(".doc-row-main").filter({ visible: true });
  await expect(field).toBeFocused();
  await page.keyboard.type("o");
  await expect(shown.nth(1)).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(shown.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(shown.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(field).toBeFocused();
  await field.fill("no such document");
  await page.keyboard.press("Enter");
  expect(param(page, "file")).toBeNull();
  await field.fill("glossary");
  await page.keyboard.press("Enter");
  await expect.poll(() => param(page, "file")).toBe(hub.path("Forma", "Glossary"));
  await juice(page);
});

test("Context: search in the metadata, and nothing found is said", async ({ page }, info) => {
  const one = hub.others.Tide, file = hub.path("Tide", "Welcome"), full = path.join(one.folder, file);
  fs.writeFileSync(full, "---\ndocumentId: tide-welcome\nowner: Demo team\naudience: readers\n---\n\n" + fs.readFileSync(full, "utf8"));
  await read(page, one, "Welcome");
  await page.locator("[data-act=more]").filter({ visible: true }).first().click();
  await item(page, "Context").click();
  await page.locator('[data-fold="all"]').click();
  const search = page.getByRole("searchbox", { name: "Search metadata keys or values" }), body = page.locator("#metaSearch + .disclosure-body");
  await expect(body).toContainText("audience");
  await search.fill("demo TEAM");
  await expect(body).toContainText("owner");
  await expect(body).not.toContainText("audience");
  await search.fill("zzz");
  await expect(body).toHaveText("Nothing found.");
  if (phone(info)) { expect(await search.evaluate((node) => [parseFloat(getComputedStyle(node).fontSize) >= 16, node.getBoundingClientRect().height >= 40])).toEqual([true, true]); expect(await wide(page)).toBeLessThanOrEqual(0); }
  expect(await unmarked(page)).toEqual([]);
});

test("@perf the project page stays small: a gesture brings its own code", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "measured once");
  const files = new Map();
  page.on("response", async (response) => { const { pathname } = new URL(response.url()); if (/\.(m?js|css)$/.test(pathname) && !files.has(pathname)) files.set(pathname, zlib.brotliCompressSync(await response.body()).length); });
  await open(page, hub.atlas.id);
  await page.waitForTimeout(500);
  const names = [...files.keys()].map((name) => name.split("/").pop());
  for (const later of ["commande.js", "portee.js", "pointer.js", "agent-cli-guide.mjs", "local-draft-editor.mjs"]) expect(names).not.toContain(later);
  expect([...files.keys()].filter((name) => /\/ui\/app\.(mjs|css)$/.test(name))).toEqual([]);
  await command(page, { view: "file", projectId: hub.atlas.id, path: hub.path("Atlas", "Glossary") });
  await expect.poll(() => param(page, "file")).toBe(hub.path("Atlas", "Glossary"));
  await page.waitForTimeout(500);
  const size = (name) => [...files].find(([one]) => one.endsWith("/" + name))?.[1];
  console.log("juice gestures (brotli)", JSON.stringify([...files]));
  expect(size("commande.js")).toBeLessThan(4_500);
});
