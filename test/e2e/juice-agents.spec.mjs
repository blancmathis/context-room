import { test, expect } from "@playwright/test";
import fs from "node:fs";
import zlib from "node:zlib";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { juiceHub } from "./juice-hub.mjs";
import { SECRET } from "./juice-agents.mjs";
import { isFault } from "./juice-noise.mjs";

// WebKit answers what a service worker lets through without asking page.route.
test.use({ serviceWorkers: "block" });

// The new page, Agents: what Claude Code, Codex and OpenCode read, on real files of a temporary HOME.
let hub;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub({ agents: true }); });
test.afterAll(async () => { await hub?.close(); });

let problems;
const watch = (page) => {
  page.on("console", (message) => { if (isFault(message)) problems.push(message.text()); });
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("request", (request) => { if (!request.url().startsWith(hub.origin) && !/^(data|blob):/.test(request.url())) problems.push("outside: " + request.url()); });
};
test.beforeEach(async ({ page }) => { problems = []; watch(page); });
test.afterEach(() => { expect(problems.filter((text) => !/due to access control checks/.test(text))).toEqual([]); });

const isPhone = (info) => info.project.name === "chromium-mobile";
const param = (page, name) => new URL(page.url()).searchParams.get(name);
const act = (page, key) => page.locator('#main [data-act="' + key + '"]');
const row = (page, key) => page.locator('#main [data-key="' + key + '"]');
const sec = (page, id) => page.locator("#sec-" + id);
const open = async (page, id = "", query = "") => {
  await page.goto(hub.agents(id, query));
  await expect(page.locator(".agents-page .tokens-line")).toContainText("tokens at the start of each session", { timeout: 30_000 });
};
/** No command, no address and no key of a server or a hook, on screen or in the page. */
const nothingSecret = async (page) => {
  const html = await page.content();
  for (const word of [SECRET, "guard.mjs", "example.invalid", "server-github"]) expect(html).not.toContain(word);
};

test("Global: the three agents, their files, skills, servers and hooks, and nothing secret", async ({ page }) => {
  await open(page);
  await expect(page.locator(".agents-title")).toHaveText("Agents");
  await expect(page.locator(".agents-subtitle")).toHaveText("Global · every project on this Mac");
  await expect(sec(page, "instructions")).toContainText("CLAUDE.md");
  await expect(sec(page, "skills").locator(".section-count")).toHaveText("10");
  await expect(sec(page, "skills").locator(".item-row")).toHaveCount(8);
  await act(page, "every skills").click();
  await expect(sec(page, "skills").locator(".item-row")).toHaveCount(10);
  await expect(sec(page, "skills").locator(".item-row", { hasText: "sql-helper" })).toContainText("Off");
  await expect(sec(page, "mcp")).toContainText("github");
  await expect(sec(page, "mcp")).toContainText("calendar");
  await act(page, "fold hooks").click();
  await expect(page.locator(".footer-folds")).toContainText("PreToolUse");
  await act(page, "fold health").click();
  await nothingSecret(page);
  await act(page, "agent codex").click();
  await expect(sec(page, "instructions")).toContainText("AGENTS.md");
  await expect(sec(page, "skills").locator(".item-row", { hasText: "skill-creator" })).toContainText("Built in");
  expect(param(page, "agent")).toBe("codex");
  await nothingSecret(page);
  await act(page, "agent opencode").click();
  await expect(sec(page, "skills")).toContainText("diagram");
  await expect(sec(page, "mcp")).toContainText("github");
  await nothingSecret(page);
  // The choice is kept for the next visit.
  await page.goto(hub.agents());
  await expect(act(page, "agent opencode")).toHaveAttribute("aria-checked", "true");
});

test("Atlas: its own files on top of the global ones", async ({ page }) => {
  await open(page, hub.atlas.id, "&agent=claude-code");
  await expect(page.locator(".agents-subtitle")).toHaveText("Atlas · on top of Global");
  await expect(sec(page, "instructions")).toContainText("apps/web/");
  await expect(sec(page, "instructions")).toContainText("only when the agent works in this folder");
  await expect(sec(page, "skills").locator(".section-count")).toHaveText("4");
  await expect(sec(page, "skills").locator(".item-row", { hasText: "atlas-release" })).toContainText("3 files");
  await expect(sec(page, "skills").locator(".item-row", { hasText: "release-notes" })).toContainText("Duplicate name");
  await act(page, "fold skills").click();
  await expect(sec(page, "skills")).toContainText("pdf-report");
  await expect(sec(page, "mcp")).toContainText("atlas-db");
  await act(page, "fold health").click();
  await expect(page.locator(".footer-folds")).toContainText("Two skills are named release-notes");
  await nothingSecret(page);
});

test("the list of projects cannot be read: each Agents screen says it, and Try again reads it", async ({ page }) => {
  // The page asks again by itself when something changes: the list stays unreadable until the button is pressed.
  await page.addInitScript(() => addEventListener("click", (event) => { if (event.target.closest?.('[data-act="again"]')) window.pressedAgain = true; }, true));
  await page.route((url) => url.pathname === "/api/context-hub", async (route) => await page.evaluate(() => window.pressedAgain).catch(() => false) ? route.continue() : route.fulfill({ status: 500, json: { error: "The list is not ready." } }));
  for (const [query, ready] of [["", ".agents-page .tokens-line"], ["&section=folder&file=apps/web", ".agents-page .tokens-line"], ["&agent=claude-code&skill=root:atlas-release", ".doc-h1"]]) {
    await page.goto(hub.agents(hub.atlas.id, query));
    await expect(page.locator("#main .notice-strip")).toContainText("Context Room could not be read. The list is not ready.", { timeout: 30_000 });
    await expect(page.locator("#main .loading-note")).toHaveCount(0);
    await act(page, "again").click();
    await expect(page.locator(ready)).toHaveText(query.includes("skill") ? "atlas-release" : /tokens at the start of each session/, { timeout: 30_000 });
  }
  problems = problems.filter((text) => !/status of 500/.test(text));
});

test("something changes while the first answer is on its way: that answer is shown, then asked again", async ({ page }) => {
  const levels = (url) => url.pathname === "/api/context-hub/project-agents", held = [];
  let open = false;
  await page.route(levels, (route) => { if (open) return route.continue(); held.push(route); });
  await page.goto(hub.agents(hub.atlas.id));
  await expect(page.locator("#main .loading-note")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => held.length).toBeGreaterThan(0);
  // The sidebar and the page ask at the same moment: both questions are here before the change.
  await page.waitForTimeout(500);
  const first = held.splice(0);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  // The change is a new question: it never takes an answer that was asked before it.
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  await Promise.all(first.map((route) => route.continue()));
  await expect(page.locator(".agents-page .tokens-line")).toContainText("tokens at the start of each session", { timeout: 30_000 });
  await expect.poll(() => held.length).toBeGreaterThan(0);
  open = true;
  await Promise.all(held.map((route) => route.continue()));
  await expect(page.locator(".agents-page .tokens-line")).toContainText("tokens at the start of each session");
});

test("a skill opens as a small project, and the way back returns", async ({ page }, info) => {
  const phone = isPhone(info);
  await page.goto(hub.page(hub.atlas.id));
  await expect(page.locator("#main h1").first()).toBeVisible();
  const start = page.url();
  await open(page, hub.atlas.id, "&agent=claude-code");
  await row(page, "skill root:atlas-release").click();
  await expect(page.locator(".doc-h1")).toHaveText("atlas-release");
  await expect(page.locator("#main .prose")).toContainText("Verify offline sync tests pass");
  await expect(page.locator("#main .prose")).not.toContainText("description:");
  await expect(page.locator(".when-text")).toHaveText("Prepares and checks a release of Atlas");
  if (phone) await act(page, "fold phone files").click();
  const tree = page.locator(phone ? ".skill-files-phone" : ".sidebar");
  await expect(tree).toContainText("SKILL.md");
  await expect(tree).toContainText("Read first");
  const folder = tree.locator('[data-act^="folder "]', { hasText: "scripts" });
  if (await folder.getAttribute("aria-expanded") !== "true") await folder.click();
  await tree.getByRole("link", { name: "release.sh" }).click();
  await expect(page.locator(".doc-h1")).toHaveText("release.sh");
  await expect(page.locator(".code-view")).toContainText("npm test");
  expect(param(page, "file")).toBe("scripts/release.sh");
  // The address alone brings the same file back.
  await page.reload();
  await expect(page.locator(".code-view")).toContainText("set -eu");
  await page.goBack();
  await expect(page.locator(".doc-h1")).toHaveText("atlas-release");
  if (phone) await page.goBack(); else await page.keyboard.press("Escape");
  await expect(page.locator(".agents-title")).toBeVisible();
  if (!phone) { await expect(page.locator(".sidebar .skill-head")).toBeHidden(); await page.keyboard.press("Escape"); await expect(page.locator(".agents-page")).toHaveCount(0); }
  else { await page.goBack(); await expect(page).toHaveURL(start); }
});

test("nothing of a skill runs: a hostile SKILL.md and a page are shown as text, an image as an image", async ({ page }) => {
  const at = (skill, file = "") => hub.agents(hub.atlas.id, "&agent=claude-code&skill=root:" + skill + "&file=" + file);
  await page.goto(at("sync-test"));
  await expect(page.locator("#main .prose")).toContainText("Simulate offline edits");
  await expect(page.locator("#main .prose :is(script, img[src='x'])")).toHaveCount(0);
  await page.goto(at("docs-style", "templates/page.html"));
  await expect(page.locator(".code-view")).toContainText("window.hacked = 1");
  await page.goto(at("docs-style", "assets/cover.png"));
  await expect(page.locator(".image-view img")).toHaveJSProperty("complete", true);
  expect(await page.locator(".image-view img").evaluate((image) => image.naturalWidth)).toBe(1);
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test("an instruction file shows its text, in a project and for every project", async ({ page }) => {
  await open(page, hub.atlas.id, "&agent=claude-code");
  await row(page, "file CLAUDE.md").click();
  await expect(page.locator("#main .prose")).toContainText("Read docs/ first.");
  await expect(page.locator(".breadcrumb")).toContainText("Atlas");
  await open(page, "", "&agent=claude-code");
  await sec(page, "instructions").getByRole("link").first().click();
  await expect(page.locator(".doc-h1")).toHaveText("CLAUDE.md");
  await expect(page.locator(".breadcrumb")).toContainText("Global");
  await expect(page.locator(".breadcrumb")).not.toContainText("Atlas");
  await expect(page.locator("#main .prose")).toContainText("Write in plain, direct English.");
  await expect(page.locator(".doc-meta-line")).toContainText("in every project");
});

test("the rows « Agents » of the sidebar and of the home lead here", async ({ page }, info) => {
  if (isPhone(info)) {
    // On a phone the start page lists the global files.
    await page.goto(hub.page(""));
    await page.locator('#main a[href*="view=agents"]', { hasText: "Skills" }).click();
    await expect(page.locator(".agents-subtitle")).toContainText("Global");
    return;
  }
  await page.goto(hub.page(hub.atlas.id));
  await page.locator('.sidebar a[href*="view=agents"]').first().click();
  await expect(page.locator("#main .agents-page, #main .agents-doc")).toBeVisible();
});

test("keyboard, targets and contrast, in both colours", async ({ page }, info) => {
  const phone = isPhone(info);
  for (const colorScheme of ["dark", "light"]) {
    await page.emulateMedia({ colorScheme });
    await open(page, hub.atlas.id, "&agent=claude-code");
    for (const next of ["", "&skill=root:atlas-release"]) {
      if (next) { await page.goto(hub.agents(hub.atlas.id, "&agent=claude-code" + next)); await expect(page.locator("#main .prose")).toBeVisible(); }
      const { violations } = await new AxeBuilder({ page }).include("#main").analyze();
      expect(violations.map((v) => v.id + " " + v.nodes.map((n) => n.target).join(" "))).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      if (phone) expect(await page.evaluate(() => [...document.querySelectorAll("#main :is(a,button):not(.prose a)")].filter((e) => e.offsetParent && !e.closest(".menu-popover, .breadcrumb")).map((e) => [e.className, Math.round(e.getBoundingClientRect().height - 2 * Math.min(0, parseFloat(getComputedStyle(e, "::before").top) || 0))]).filter(([, h]) => h < 40))).toEqual([]);
    }
  }
  if (phone) return;
  await open(page, hub.atlas.id, "&agent=claude-code");
  await act(page, "agent claude-code").focus();
  await page.keyboard.press("ArrowRight");
  await expect(act(page, "agent codex")).toBeFocused();
  await expect(act(page, "agent codex")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(sec(page, "skills")).toContainText("docs-style");
  await row(page, "skill root:docs-style").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".doc-h1")).toHaveText("docs-style");
});

// ---------- Writing ----------
const editor = (page) => page.locator("#main .markdown-editor-input");
const dock = (page) => page.locator("#main .edit-doc-btn");
const skillAt = (skill, file = "", agent = "claude-code") => hub.agents(hub.atlas.id, "&agent=" + agent + "&section=skills&skill=root:" + skill + "&file=" + file);
const onDisk = (...parts) => path.join(hub.atlas.folder, ...parts);
const startWriting = async (page, url) => { await page.goto(url); await expect(dock(page)).toHaveText("Edit document"); await dock(page).click(); await expect(editor(page)).toBeVisible(); };

test("a skill and a CLAUDE.md are written with the editor of the documents; the text is on the disk", async ({ page }, info) => {
  const mark = "Written on " + info.project.name + ".";
  for (const [url, file] of [[skillAt("docs-style"), onDisk(".claude/skills/docs-style/SKILL.md")], [hub.agents(hub.atlas.id, "&agent=claude-code&file=CLAUDE.md"), onDisk("CLAUDE.md")], [hub.agents(hub.atlas.id, "&agent=codex&file=AGENTS.md"), onDisk("AGENTS.md")]]) {
    const before = fs.readFileSync(file, "utf8");
    await startWriting(page, url);
    await expect(editor(page)).toHaveValue(before);
    await editor(page).fill(before + "\n" + mark + "\n");
    await expect(dock(page)).toHaveText("Done editing");
    await dock(page).click();
    await expect(page.locator("#main .prose")).toContainText(mark);
    await expect(dock(page)).toHaveText("Edit document");
    expect(fs.readFileSync(file, "utf8")).toBe(before + "\n" + mark + "\n");
    fs.writeFileSync(file, before);
  }
});

test("a text that was not saved comes back; a file changed on the disk opens Compare", async ({ page, context }) => {
  const file = onDisk(".claude/skills/sync-test/SKILL.md"), before = fs.readFileSync(file, "utf8");
  await startWriting(page, skillAt("sync-test"));
  await context.route("**/api/startup-skills/file", (route) => route.request().method() === "POST" ? route.abort() : route.continue());
  await editor(page).fill(before + "\nMy own line.\n");
  await expect(page.locator("#main .save-status")).toContainText(/not saved/i, { timeout: 15_000 });
  problems = problems.filter((text) => !/ERR_FAILED/.test(text));
  // Somebody else writes the file; the page closes: nothing is replaced, and the text comes back.
  fs.writeFileSync(file, before + "\nA line of an agent.\n");
  page.on("dialog", (dialog) => dialog.accept());
  await page.reload();
  await expect(editor(page)).toHaveValue(before + "\nMy own line.\n");
  problems = problems.filter((text) => !/ERR_FAILED/.test(text));
  expect(fs.readFileSync(file, "utf8")).toBe(before + "\nA line of an agent.\n");
  await context.unroute("**/api/startup-skills/file");
  await editor(page).press("End");
  await editor(page).pressSequentially("x");
  await expect(page.getByRole("button", { name: "Compare" })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Compare" }).click();
  await expect(page.locator(".compare-grid")).toContainText("A line of an agent.");
  await expect(page.locator(".compare-grid")).toContainText("My own line.");
  expect(fs.readFileSync(file, "utf8")).toBe(before + "\nA line of an agent.\n");
  problems = problems.filter((text) => !/409|ERR_FAILED/.test(text));
  fs.writeFileSync(file, before);
});

test("New skill: a clean name, a preview of the folder, then the text to write; Delete names the folder and the files", async ({ page }) => {
  await open(page, hub.atlas.id, "&agent=codex");
  await act(page, "new skill").click();
  const win = page.getByRole("dialog", { name: "New skill" });
  await expect(win.locator("#newSkillName")).toBeFocused();
  await expect(win.getByRole("radio", { name: "Global" })).toBeDisabled();
  await win.getByRole("button", { name: "Create skill" }).click();
  await expect(win.getByRole("alert")).toHaveText("Enter a skill name using lowercase letters, numbers, or hyphens");
  await win.locator("#newSkillName").fill("sync-test");
  await win.locator("#newSkillName").press("Enter");
  await expect(win.getByRole("alert")).toHaveText("sync-test already exists here");
  await win.locator("#newSkillName").fill("Release Check!");
  await expect(win.locator("#newSkillFolder")).toHaveText(".agents/skills/release-check/SKILL.md");
  await win.locator("#newSkillName").press("Enter");
  await expect(page.locator(".doc-h1")).toHaveText("release-check");
  await expect(editor(page)).toBeVisible();
  expect(fs.existsSync(onDisk(".agents/skills/release-check/SKILL.md"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(editor(page)).toHaveCount(0);
  fs.mkdirSync(onDisk(".agents/skills/release-check/scripts"));
  fs.writeFileSync(onDisk(".agents/skills/release-check/scripts/run.sh"), "true\n");
  await act(page, "more").click();
  await act(page, "delete skill").click();
  const sure = page.getByRole("dialog", { name: "Delete release-check?" });
  await expect(sure).toContainText("/atlas/.agents/skills/release-check");
  await expect(sure).toContainText("Agents stop using it in Atlas. A copy of its 2 files is kept in the backups.");
  await sure.getByRole("button", { name: "Cancel" }).click();
  expect(fs.existsSync(onDisk(".agents/skills/release-check"))).toBe(true);
  await act(page, "more").click();
  await act(page, "delete skill").click();
  await sure.getByRole("button", { name: "Delete skill" }).click();
  await expect(page.locator(".agents-title")).toBeVisible();
  await expect(sec(page, "skills")).not.toContainText("release-check");
  expect(fs.existsSync(onDisk(".agents/skills/release-check"))).toBe(false);
});

test("a skill that is being deleted is not read again, even when the Hub says that the project changed before it answers", async ({ page }) => {
  const folder = onDisk(".agents/skills/short-lived");
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "SKILL.md"), "---\nname: short-lived\ndescription: A skill for one test.\n---\n\n# Short lived\n");
  await page.goto(hub.agents(hub.atlas.id, "&agent=codex&skill=" + encodeURIComponent("root:short-lived")));
  await expect(page.locator(".doc-h1")).toHaveText("short-lived");
  const asked = [];
  await page.route("**/api/startup-skills/delete**", async (route) => {
    const response = await route.fetch();
    page.on("request", (request) => { if (/\/api\/((startup-skills|agent-files)\/)?file\?/.test(request.url())) asked.push(request.url()); });
    // The page hears of the change here, as it does from the Hub, and the answer comes later.
    await page.evaluate(async () => { const { name } = performance.getEntriesByType("resource").find((entry) => /juice\/agents\.js/.test(entry.name)); (await import(name)).refresh(); });
    await page.waitForTimeout(1500);
    await route.fulfill({ response });
  });
  await act(page, "more").click();
  await act(page, "delete skill").click();
  await page.getByRole("dialog", { name: "Delete short-lived?" }).getByRole("button", { name: "Delete skill" }).click();
  await expect(page.locator(".agents-title")).toBeVisible();
  await expect(sec(page, "skills")).not.toContainText("short-lived");
  expect(asked).toEqual([]);
});

test("Create AGENTS.md and Turn on, in a project that has neither", async ({ page }) => {
  const tide = hub.others.Tide, file = path.join(tide.folder, "AGENTS.md");
  await page.goto(hub.agents(tide.id, "&agent=codex"));
  await expect(page.locator(".agents-title")).toBeVisible();
  await page.evaluate(async (projectId) => {
    const { api } = await import(performance.getEntriesByType("resource").find((entry) => /juice\/socle\.js/.test(entry.name)).name), url = "/api/context-hub/project-settings";
    const { revision, settings } = await api(url + "?projectId=" + projectId);
    await api(url, { method: "POST", body: { projectId, expectedRevision: revision, settings: { startupContext: { ...settings.startupContext, enabled: false } } } });
  }, tide.id);
  await page.reload();
  await act(page, "instructions on").click();
  await expect(act(page, "instructions on")).toHaveCount(0);
  await page.goto(hub.agents(tide.id, "&agent=codex"));
  await expect(page.locator(".agents-title")).toBeVisible();
  await act(page, "create file").click();
  await expect(editor(page)).toBeVisible();
  await expect(page.locator(".doc-h1")).toHaveText("AGENTS.md");
  await editor(page).fill("# Tide\n");
  await dock(page).click();
  await expect(page.locator("#main .markdown-editor-input")).toHaveCount(0);
  expect(fs.readFileSync(file, "utf8")).toBe("# Tide\n");
  fs.rmSync(file);
});

test("Changes since last commit, in the panel; Escape closes it first", async ({ page }) => {
  const file = onDisk("AGENTS.md"), before = fs.readFileSync(file, "utf8");
  fs.writeFileSync(file, before.replace("Read docs/ first.", "Read docs/ first. <b>Then</b> ask."));
  await page.goto(hub.agents(hub.atlas.id, "&agent=codex&file=AGENTS.md"));
  await expect(page.locator("#main .prose")).toContainText("Then");
  await act(page, "more").click();
  await act(page, "changes").click();
  const panel = page.locator(".agents-panel");
  await expect(panel.locator("h2")).toHaveText("Changes +1 −1");
  await expect(panel.locator(".is-add")).toHaveText("+ Read docs/ first. <b>Then</b> ask.");
  await expect(panel.locator(".is-del")).toHaveText("− Read docs/ first.");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page.locator(".doc-h1")).toHaveText("AGENTS.md");
  // A file outside the reviewed paths has no comparison: the menu does not offer it.
  await page.goto(hub.agents(hub.atlas.id, "&agent=claude-code&file=CLAUDE.md"));
  await expect(dock(page)).toBeVisible();
  await act(page, "more").click();
  await expect(act(page, "changes")).toHaveCount(0);
  fs.writeFileSync(file, before);
});

test("read only where the Hub has no door: a built-in skill, a script", async ({ page }) => {
  for (const [url, title] of [[hub.agents("", "&agent=codex&section=skills&skill=global:skill-creator"), "skill-creator"], [skillAt("atlas-release", "scripts/release.sh"), "release.sh"]]) {
    await page.goto(url);
    await expect(page.locator(".doc-h1")).toHaveText(title);
    await expect(page.locator('#main [data-part="body"]')).not.toBeEmpty();
    await expect(dock(page)).toHaveCount(0);
    await act(page, "more").click();
    await expect(page.getByRole("menuitem", { name: "Copy path" })).toBeVisible();
    await expect(act(page, "delete skill")).toHaveCount(0);
    await page.keyboard.press("Escape");
  }
});

// ---------- Global files ----------
const globalSkill = (skill, file = "", agent = "claude-code") => hub.agents("", "&agent=" + agent + "&section=skills&skill=global:" + skill + "&file=" + file);
const inHome = (...parts) => path.join(hub.home, ...parts);
/** One file as it was, whatever a test did to it. */
const keptFile = async (file, run) => { const before = fs.readFileSync(file, "utf8"); try { await run(before); } finally { fs.writeFileSync(file, before); } };

test("a global skill opens as a small project: its files, its links, nothing of the project behind it", async ({ page }, info) => keptFile(inHome(".claude/skills/pdf-report/SKILL.md"), async (before) => {
  // A link and a picture that a project could answer for: they stay words.
  fs.writeFileSync(inHome(".claude/skills/pdf-report/SKILL.md"), before + "\nSee [the readme](README.md) and docs/guide.md.\n\n![Cover](assets/cover.png)\n");
  const asked = [];
  page.on("request", (request) => { if (/\/api\/file\?/.test(request.url())) asked.push(request.url()); });
  await page.goto(globalSkill("pdf-report"));
  await expect(page.locator("#main .prose")).toContainText("Read the notes and keep their order.");
  await expect(page.locator("#main .prose")).toContainText("cover.png could not be shown");
  if (isPhone(info)) await act(page, "fold phone files").click();
  else await expect(page.locator(".sidebar .sidebar-project-meta")).toHaveText("7 files · Global");
  const tree = page.locator(isPhone(info) ? ".skill-files-phone" : ".sidebar .skill-tree");
  for (const name of ["SKILL.md", "page-layout.md", "writing-style.md", "make_pdf.py", "letter.html", "cover.png"]) await expect(tree.locator(".tree-doc-btn", { hasText: name })).toHaveCount(1);
  await expect(page.locator("#main .prose a")).toHaveText(["page-layout.md", "make_pdf.py"]);
  await page.locator("#main .prose").getByRole("link", { name: "page-layout.md" }).click();
  await expect(page.locator(".doc-h1")).toHaveText("page-layout.md");
  await expect(page.locator("#main .prose")).toContainText("Use A4, with a margin of 20 mm.");
  expect(param(page, "file")).toBe("references/page-layout.md");
  expect(param(page, "project")).toBeNull();
  await page.goto(globalSkill("pdf-report", "templates/letter/letter.html"));
  await expect(page.locator(".code-view")).toContainText("window.hacked = 1");
  await expect(dock(page)).toHaveCount(0);
  await page.goto(globalSkill("pdf-report", "assets/cover.png"));
  await expect(page.locator('#main [data-part="body"]')).toContainText("Context Room does not show an image of a global skill yet.");
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
  expect(asked).toEqual([]);
}));

test("a global file is written with the same editor, and the screen says that it changes every project", async ({ page }, info) => {
  const mark = "Written on " + info.project.name + ".";
  for (const [url, file] of [[hub.agents("", "&agent=claude-code&file=~/.claude/CLAUDE.md"), ".claude/CLAUDE.md"], [hub.agents("", "&agent=codex&file=~/.codex/AGENTS.md"), ".codex/AGENTS.md"], [globalSkill("diagram"), ".claude/skills/diagram/SKILL.md"], [globalSkill("pdf-report", "references/page-layout.md"), ".claude/skills/pdf-report/references/page-layout.md"]]) await keptFile(inHome(file), async (before) => {
    await startWriting(page, url);
    await expect(page.locator(".editor-warning")).toHaveText("This changes every project.");
    await expect(editor(page)).toHaveValue(before);
    await editor(page).fill(before + "\n" + mark + "\n");
    await dock(page).click();
    await expect(page.locator("#main .prose")).toContainText(mark);
    await expect(dock(page)).toHaveText("Edit document");
    expect(fs.readFileSync(inHome(file), "utf8")).toBe(before + "\n" + mark + "\n");
  });
});

test("a global file changed on the disk opens Compare, and nothing is replaced", async ({ page }) => keptFile(inHome(".claude/skills/pdf-report/references/writing-style.md"), async (before) => {
  const file = inHome(".claude/skills/pdf-report/references/writing-style.md");
  await startWriting(page, globalSkill("pdf-report", "references/writing-style.md"));
  fs.writeFileSync(file, before + "\nA line of an agent.\n");
  await editor(page).fill(before + "\nMy own line.\n");
  await expect(page.getByRole("button", { name: "Compare" })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Compare" }).click();
  await expect(page.locator(".compare-grid")).toContainText("A line of an agent.");
  await expect(page.locator(".compare-grid")).toContainText("My own line.");
  expect(fs.readFileSync(file, "utf8")).toBe(before + "\nA line of an agent.\n");
  problems = problems.filter((text) => !/409/.test(text));
}));

test("a project without a skill folder gets it with its first skill", async ({ page }) => {
  const entry = hub.others.Pine, file = path.join(entry.folder, ".claude/skills/first-check/SKILL.md");
  expect(fs.existsSync(path.join(entry.folder, ".claude"))).toBe(false);
  await open(page, entry.id, "&agent=claude-code");
  await act(page, "new skill").click();
  const win = page.getByRole("dialog", { name: "New skill" });
  await expect(win.locator("#newSkillName")).toBeFocused();
  await win.locator("#newSkillName").fill("Relire l’été");
  await expect(win.locator("#newSkillFolder")).toContainText(".claude/skills/relire-l-ete/SKILL.md");
  await win.locator("#newSkillName").fill("First check");
  await expect(win.locator("#newSkillFolder")).toHaveText(".claude/skills/first-check/SKILL.md · the folder is created too");
  await win.getByRole("button", { name: "Create skill" }).click();
  await expect(page.locator(".doc-h1")).toHaveText("first-check");
  await expect(editor(page)).toBeVisible();
  expect(fs.readFileSync(file, "utf8")).toContain("name: first-check");
  fs.rmSync(path.join(entry.folder, ".claude"), { recursive: true });
});

test("New skill and Delete stay closed for every project, and say it", async ({ page }) => {
  await open(page, "", "&agent=claude-code");
  await act(page, "new skill").click();
  const win = page.getByRole("dialog", { name: "New skill" });
  await expect(win.locator("#newSkillFolder")).toHaveText("Context Room does not create a global skill yet. Open a project, or ask your agent.");
  await expect(win.getByRole("button", { name: "Create skill" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await page.goto(globalSkill("diagram"));
  await expect(dock(page)).toHaveText("Edit document");
  await act(page, "more").click();
  const closed = page.getByRole("menuitem", { name: "Delete this skill…" });
  await expect(closed).toContainText("Context Room does not delete a global skill yet");
  await expect(closed).toHaveAttribute("aria-disabled", "true");
  await closed.click({ force: true });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(fs.existsSync(inHome(".claude/skills/diagram/SKILL.md"))).toBe(true);
});

test("only a person's gesture writes a global file; settings and hidden files have no door", async ({ page }) => keptFile(inHome(".claude/CLAUDE.md"), async (before) => {
  await open(page, "", "&agent=claude-code");
  const answers = await page.evaluate(async (id) => {
    const project = (await fetch("/api/context-hub")).headers.get("x-context-room-project") || "", headers = { "content-type": "application/json", "x-context-room-project": project, "x-context-room-target-project": id };
    const read = (at) => fetch("/api/agent-files/file?path=" + encodeURIComponent(at), { headers });
    const { contentHash } = await (await read("~/.claude/CLAUDE.md")).json(), body = JSON.stringify({ path: "~/.claude/CLAUDE.md", content: "# Mine\n", expectedContentHash: contentHash });
    const write = async (more) => (await fetch("/api/agent-files/file", { method: "POST", body, headers: { ...headers, ...more } })).status;
    return [Boolean(contentHash), await write({}), await write({ "x-context-room-owner-nonce": "wrong" }), ...await Promise.all(["~/.claude/settings.json", "~/.claude.json", "~/.codex/config.toml", "~/.claude/skills/pdf-report/../../settings.json"].map(async (at) => { const answer = await read(at); return answer.ok ? "open" : (await answer.text()).includes("sk-demo") ? "secret" : "closed"; }))];
  }, hub.atlas.id);
  expect(answers).toEqual([true, 403, 403, "closed", "closed", "closed", "closed"]);
  problems = problems.filter((text) => !/40[034]/.test(text));
  expect(fs.readFileSync(inHome(".claude/CLAUDE.md"), "utf8")).toBe(before);
}));

// ---------- Skill switches ----------
const flip = (page, name) => page.locator("#main").getByRole("switch", { name });
const setting = (file) => JSON.parse(fs.readFileSync(file, "utf8")).skillOverrides || {};
const homes = () => [".claude", ".claude-team2", ".claude-team3"].map((name) => path.join(hub.home, name, "settings.json"));
/** The settings files as they were, whatever a test did to them. */
const kept = async (run) => {
  const files = [...homes(), path.join(hub.home, ".claude-other/settings.json"), path.join(hub.home, ".codex/config.toml"), onDisk(".claude/settings.local.json")];
  const before = files.map((file) => fs.existsSync(file) ? fs.readFileSync(file) : null);
  try { await run(); } finally { files.forEach((file, i) => { if (before[i]) { if (fs.existsSync(file)) fs.chmodSync(file, 0o644); fs.writeFileSync(file, before[i]); } else fs.rmSync(file, { force: true }); }); }
};

test("a switch, for every project: the three folders that share the skills change, by click and by keyboard", async ({ page }, info) => kept(async () => {
  await open(page, "", "&agent=claude-code");
  await expect(sec(page, "skills")).toContainText("3 Claude Code folders share these skills: ~/.claude, ~/.claude-team2, ~/.claude-team3.");
  const one = flip(page, "diagram for Claude Code, in every project");
  await expect(one).toHaveAttribute("aria-checked", "true");
  if (isPhone(info)) await one.click(); else { await one.focus(); await page.keyboard.press("Space"); }
  await expect(page.locator("#toast")).toHaveText("diagram is off for Claude Code, in every project. From the next session.");
  await expect(one).toHaveAttribute("aria-checked", "false");
  if (!isPhone(info)) await expect(one).toBeFocused();
  for (const file of homes()) expect(setting(file)).toEqual({ "sql-helper": "off", diagram: "off" });
  expect(fs.readFileSync(path.join(hub.home, ".claude-other/settings.json"), "utf8")).toBe("{}\n");
  expect(JSON.parse(fs.readFileSync(homes()[0], "utf8")).hooks.PreToolUse).toHaveLength(1);
  await expect(sec(page, "skills").locator(".item-row", { hasText: "diagram" })).toContainText("Off");
  // The copies of these settings can hold keys: they stay with the Hub, for this person alone, and never go in the project.
  const all = (folder) => fs.existsSync(folder) ? fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && entry.name === "settings.json").map((entry) => path.join(entry.parentPath || entry.path, entry.name)) : [];
  const copies = all(path.join(process.env.CONTEXT_ROOM_HUB_HOME, "agent-settings-backups"));
  expect(copies.length).toBeGreaterThanOrEqual(3);
  for (const file of copies) expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  expect(all(onDisk(".context-room"))).toEqual([]);
  await nothingSecret(page);
  await one.click();
  await expect(one).toHaveAttribute("aria-checked", "true");
  for (const file of homes()) expect(setting(file)).toEqual({ "sql-helper": "off" });
}));

test("a switch, for one project: off here only, on here only; Codex says why it has none", async ({ page }) => kept(async () => {
  const local = onDisk(".claude/settings.local.json");
  await open(page, hub.atlas.id, "&agent=claude-code");
  await act(page, "fold skills").click();
  const off = flip(page, "diagram for Claude Code, in Atlas only");
  await off.click();
  await expect(page.locator("#toast")).toHaveText("diagram is off for Claude Code, in Atlas only. From the next session.");
  await expect(sec(page, "skills").locator(".item-row", { hasText: "diagram" })).toContainText("Off here only");
  await act(page, "every global skills").click();
  await flip(page, "sql-helper for Claude Code, in Atlas only").click();
  await expect(sec(page, "skills").locator(".item-row", { hasText: "sql-helper" })).toContainText("On here only");
  await expect(act(page, "fold skills")).toContainText("2 changed here");
  expect(setting(local)).toEqual({ diagram: "off", "sql-helper": "on" });
  expect(setting(homes()[0])).toEqual({ "sql-helper": "off" });
  // Global does not take the state of the project.
  await open(page, "", "&agent=claude-code");
  await expect(flip(page, "diagram for Claude Code, in every project")).toHaveAttribute("aria-checked", "true");
  await page.goto(hub.agents(hub.atlas.id, "&agent=claude-code&skill=global:diagram"));
  await expect(page.locator("#main")).toContainText("Claude Code: off here only. The other projects do not change.");
  await flip(page, "diagram for Claude Code, in Atlas only").click();
  await expect(flip(page, "diagram for Claude Code, in Atlas only")).toHaveAttribute("aria-checked", "true");
  expect(setting(local)).toEqual({ "sql-helper": "on" });
  await open(page, hub.atlas.id, "&agent=codex");
  await expect(sec(page, "skills")).toContainText("Codex has one switch for each skill, for every project.");
  await expect(flip(page, "sync-test for Codex, in Atlas only")).toBeDisabled();
}));

test("Codex, for every project: the rest of config.toml stays; OpenCode is closed", async ({ page }) => kept(async () => {
  const config = path.join(hub.home, ".codex/config.toml"), before = fs.readFileSync(config, "utf8");
  await open(page, "", "&agent=codex");
  await flip(page, "code-review for Codex, in every project").click();
  await expect(flip(page, "code-review for Codex, in every project")).toHaveAttribute("aria-checked", "false");
  const after = fs.readFileSync(config, "utf8");
  expect(after.startsWith(before)).toBe(true);
  expect(after.slice(before.length)).toMatch(/^\n\[\[skills\.config\]\]\npath = ".*\/code-review\/SKILL\.md"\nenabled = false\n$/);
  await expect(flip(page, "skill-creator for Codex, in every project")).toBeDisabled();
  await act(page, "agent opencode").click();
  await expect(sec(page, "skills")).toContainText("OpenCode skills cannot be switched here yet.");
  // OpenCode reads the folder of Claude Code too: two skills have this name.
  for (const one of await flip(page, "diagram for OpenCode, in every project").all()) await expect(one).toBeDisabled();
}));

test("settings changed on the disk, not valid, or read only: nothing is replaced, and the screen says why", async ({ page }) => kept(async () => {
  const [main, two] = homes(), one = () => flip(page, "diagram for Claude Code, in every project");
  await open(page, "", "&agent=claude-code");
  // Another program writes after the page read the settings: at the moment the request leaves, not before a read that may still come.
  const asked = /startup-skills\/switch/, late = (route) => { if (route.request().method() === "POST") fs.writeFileSync(main, '{"model":"other"}'); return route.continue(); };
  await page.route(asked, late);
  await one().click();
  await expect(sec(page, "skills").locator(".notice-strip")).toHaveText("diagram was not changed. The settings changed on the disk. Nothing was written.");
  await page.unroute(asked, late);
  problems = problems.filter((text) => !/409/.test(text));
  expect(fs.readFileSync(main, "utf8")).toBe('{"model":"other"}');
  expect(setting(two)).toEqual({ "sql-helper": "off" });
  // Read again: the folders do not agree on sql-helper, and the next gesture works, except where the file is read only.
  await act(page, "every skills").click();
  // An answer can draw the list again while the link is pressed: the click is not lost.
  const choose = sec(page, "skills").getByRole("link", { name: "Choose for sql-helper: the folders differ" });
  // The answers of the first seconds move the list: the place is taken once it holds still.
  let spot;
  await expect(async () => {
    await choose.scrollIntoViewIfNeeded({ timeout: 2000 });
    spot = await choose.boundingBox();
    await page.waitForTimeout(300);
    expect(await choose.boundingBox()).toEqual(spot);
  }).toPass();
  await page.mouse.move(spot.x + spot.width / 2, spot.y + spot.height / 2);
  await page.mouse.down();
  await page.evaluate(() => { const part = document.querySelector('#main [data-part="page"]'); part.innerHTML = part.innerHTML; });
  await page.mouse.up();
  await expect(page.locator("#main .notice-strip").filter({ hasText: "folders differ" })).toContainText("On in ~/.claude. Off in ~/.claude-team2, ~/.claude-team3.");
  fs.chmodSync(two, 0o444);
  await page.getByRole("button", { name: "Turn on in all 3" }).click();
  await expect(page.locator("#main")).toContainText("sql-helper is on, but not in ~/.claude-team2 (it is read only).");
  await expect(page.locator("#main")).toContainText("On in ~/.claude, ~/.claude-team3. Off in ~/.claude-team2.");
  fs.chmodSync(two, 0o644);
  await page.getByRole("button", { name: "Turn on in all 3" }).click();
  await expect(flip(page, "sql-helper for Claude Code, in every project")).toHaveAttribute("aria-checked", "true");
  expect(setting(two)).toEqual({});
  fs.writeFileSync(main, '{ "key": "' + SECRET + '", nope');
  await open(page, "", "&agent=claude-code");
  await expect(sec(page, "skills")).toContainText("~/.claude/settings.json is not valid JSON.");
  await expect(one()).toBeDisabled();
  await nothingSecret(page);
}));

test("only a person's gesture turns a switch: a call without the page's key is refused", async ({ page }) => kept(async () => {
  await open(page, "", "&agent=claude-code");
  const before = homes().map((file) => fs.readFileSync(file, "utf8"));
  const answers = await page.evaluate(async (id) => {
    const project = (await fetch("/api/context-hub")).headers.get("x-context-room-project") || "", headers = { "content-type": "application/json", "x-context-room-project": project, "x-context-room-target-project": id };
    const level = (await (await fetch("/api/startup-skills/switch", { headers })).json()).agents["claude-code"].global;
    const body = JSON.stringify({ agent: "claude-code", scope: "global", folder: "~/.claude/skills", skill: "diagram", state: "off", expected: level.files });
    const ask = async (more) => (await fetch("/api/startup-skills/switch", { method: "POST", body, headers: { ...headers, ...more } })).status;
    const other = async (what) => (await fetch("/api/startup-skills/" + what, { method: "POST", body: JSON.stringify({ folder: ".claude/skills", skill: "nobody" }), headers })).status;
    return [Object.keys(level.files).length, await ask({}), await ask({ "x-context-room-owner-nonce": "wrong" }), await other("create"), await other("delete")];
  }, hub.atlas.id);
  expect(answers).toEqual([3, 403, 403, 403, 403]);
  expect(fs.existsSync(onDisk(".claude/skills/nobody"))).toBe(false);
  problems = problems.filter((text) => !/403/.test(text));
  expect(homes().map((file) => fs.readFileSync(file, "utf8"))).toEqual(before);
}));

test("@perf the Agents screen stays small, and the classic page is not loaded", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-desktop", "measured once");
  const files = new Map(), other = [];
  page.on("response", async (response) => {
    const { pathname } = new URL(response.url()), kind = pathname === "/" ? "html" : pathname.endsWith(".css") ? "css" : /\.m?js$/.test(pathname) ? "js" : "";
    if (/\/ui\/app\.(mjs|css)$|\/vendor\//.test(pathname)) other.push(pathname);
    if (kind && !files.has(pathname)) files.set(pathname, { kind, size: zlib.brotliCompressSync(await response.body()).length });
  });
  await open(page, "", "&agent=claude-code");
  await page.waitForLoadState("load");
  await page.waitForTimeout(500);
  const sizes = { html: 0, css: 0, js: 0 };
  for (const { kind, size } of files.values()) sizes[kind] += size;
  console.log("juice agents sizes (brotli)", JSON.stringify(sizes), JSON.stringify([...files].map(([name, { size }]) => [name, size])));
  expect(other).toEqual([]);
  expect(sizes.html).toBeLessThan(2_500);
  // Measured: 14 432. The screen opens a file in place, so it also loads the styles of the reader and of the review bar.
  expect(sizes.css).toBeLessThan(15_000);
  expect(sizes.js).toBeLessThan(44_000);
});
