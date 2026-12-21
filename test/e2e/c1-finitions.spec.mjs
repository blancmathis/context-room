import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { lotHub } from "./lot-t-hub.mjs";

// T-c1, lot L6 (2026-12-10): finitions (P2-9, P2-12, P2-13, P2-17) and the « token » guard. Each test runs on its
// own temporary Hub; the real ~/.context-room is never read.
test.use({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });

const fileUrl = (hub, rel) => hub.origin + "/?hub=1&project=" + encodeURIComponent(hub.notes.id) + "&view=file&file=" + encodeURIComponent(rel);

test("@daily The design tokens of an HTML page are served; a token secret stays refused", async ({ page }) => {
  const hub = await lotHub();
  const failed = [];
  page.on("response", (response) => { if (response.status() >= 400) failed.push(response.status() + " " + new URL(response.url()).search); });
  try {
    const site = path.join(hub.notes.folder, "docs", "site");
    fs.writeFileSync(path.join(site, "tokens.css"), ":root { --ink: rgb(1, 2, 3); }\nh1 { color: var(--ink); }\n");
    fs.writeFileSync(path.join(site, "api-token.txt"), "not for agents\n");
    fs.writeFileSync(path.join(site, "styled.html"), '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="tokens.css"></head><body><h1>Styled</h1></body></html>\n');
    await page.goto(fileUrl(hub, "docs/site/styled.html"));
    await expect(page.frameLocator("iframe.html-preview-frame").locator("h1")).toHaveText("Styled", { timeout: 30_000 });
    const read = (rel) => page.evaluate(async (rel) => {
      try { return { ok: true, content: (await api("/api/file?path=" + encodeURIComponent(rel))).content }; } catch (error) { return { ok: false, message: String(error.message || error) }; }
    }, rel);
    expect(await read("docs/site/tokens.css")).toEqual({ ok: true, content: fs.readFileSync(path.join(site, "tokens.css"), "utf8") });
    const secret = await read("docs/site/api-token.txt");
    expect(secret.ok).toBe(false);
    expect(secret.message).toMatch(/not allowed/i);
    expect(failed.filter((line) => line.includes("tokens.css"))).toEqual([]);
  } finally { await hub.close(); }
});

test("@daily Finitions: one order row in the project menu, Go to says « N projects », signs have names, global files last", async ({ page }) => {
  const hub = await lotHub();
  try {
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=expanded");
    await expect(page.locator("#globalProjectList [data-global-project-menu]").first()).toBeVisible({ timeout: 30_000 });
    // P2-12: the order of the projects is one row of the menu; « Delete » says what it removes.
    await page.locator("#globalProjectList [data-global-project-menu]").first().click();
    const menu = page.locator("#explorerContextMenu");
    const order = menu.getByRole("group", { name: "Project order" });
    await expect(order).toBeVisible();
    for (const name of ["Move project to top", "Move project up", "Move project down", "Manage project priority…"]) await expect(order.getByRole("menuitem", { name, exact: true })).toBeVisible();
    const rowTops = await order.getByRole("menuitem").evaluateAll((items) => [...new Set(items.map((item) => Math.round(item.getBoundingClientRect().top)))]);
    expect(rowTops).toHaveLength(1);
    await expect(menu.getByRole("menuitem", { name: /^Delete$/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();

    // P2-13: « 1 project », not « 1 project matches »; the selected project says « current », not ✓.
    await page.keyboard.press("ControlOrMeta+k");
    await page.locator("#contextHubProjectPickerSearch").fill("field");
    const status = page.locator("#contextHubProjectPickerStatus");
    await expect(status).toContainText(/^1 project/);
    await expect(status).not.toContainText("match");
    await expect(page.locator("#contextHubProjectPicker")).not.toContainText("✓");
    await page.keyboard.press("Escape");

    // P2-9: in the project tree each sign has a name; « at root » is gone.
    await page.goto(hub.page(hub.notes.id));
    await expect(page.locator("#projectPageHead h2")).toHaveText("Field Notes", { timeout: 30_000 });
    await page.locator('[data-global-explorer-mode="project"]').click();
    const docs = page.locator('[data-global-project-folder="docs"]');
    await expect(docs).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/ at root$/)).toHaveCount(0);
    if ((await docs.getAttribute("aria-expanded")) !== "true") await docs.click();
    const guide = page.locator('[data-global-project-file="docs/guide.md"] > span').first();
    await expect(guide).toHaveAttribute("title", /^(New, to review|Changed, to review|Watched, nothing to review|Not watched)$/);

    // P2-17: on a project page, files outside the project (global skills) come last, under « Global ».
    const order17 = await page.evaluate(() => orderGlobalReviewsLast([
      { id: "skill", type: "local", localFile: "~/.codex/skills/imagegen/SKILL.md" },
      { id: "guide", type: "local", localFile: "docs/guide.md" },
      { id: "proposal", type: "shared" },
    ]).map((item) => item.id));
    expect(order17).toEqual(["guide", "proposal", "skill"]);
  } finally { await hub.close(); }
});
