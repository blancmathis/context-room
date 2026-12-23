import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { juiceHub } from "./juice-hub.mjs";
import { SECRET } from "./juice-agents.mjs";

// The new page (/?ui=juice), Agents: what Claude Code, Codex and OpenCode read, on real files of a temporary HOME.
let hub;
test.beforeAll(async () => { test.setTimeout(300_000); hub = await juiceHub({ agents: true }); });
test.afterAll(async () => { await hub?.close(); });

let problems;
const watch = (page) => {
  page.on("console", (message) => { if (["error", "warning"].includes(message.type())) problems.push(message.text()); });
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

test("an instruction file of a project shows its text; a global one says why it does not", async ({ page }) => {
  await open(page, hub.atlas.id, "&agent=claude-code");
  await row(page, "file CLAUDE.md").click();
  await expect(page.locator("#main .prose")).toContainText("Read docs/ first.");
  await expect(page.locator(".breadcrumb")).toContainText("Atlas");
  await open(page, "", "&agent=claude-code");
  await sec(page, "instructions").getByRole("link").first().click();
  await expect(page.locator(".doc-h1")).toHaveText("CLAUDE.md");
  await expect(page.locator(".breadcrumb")).toContainText("Global");
  await expect(page.locator(".breadcrumb")).not.toContainText("Atlas");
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
