import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { lotHub } from "./lot-t-hub.mjs";

// T-c1, lot L5 (2026-12-10): « What agents load » and Settings › « Documents to review ». Each test runs on its own
// temporary Hub; the real ~/.context-room is never read.
test.use({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });

async function openNotes(page, hub) {
  await page.goto(hub.page(hub.notes.id));
  await expect(page.locator("#projectPageHead h2")).toHaveText("Field Notes", { timeout: 30_000 });
}

const projectConfig = (hub) => JSON.parse(fs.readFileSync(path.join(hub.notes.folder, ".context-room", "config.json"), "utf8"));

test("@daily « What agents load » turns the agent instructions on, shows three figures and folds the rest under Details", async ({ page }) => {
  const hub = await lotHub();
  const failed = [];
  page.on("response", (response) => { if (response.status() >= 400) failed.push(response.status() + " " + response.url()); });
  try {
    fs.writeFileSync(path.join(hub.notes.folder, "AGENTS.md"), "# Rules\n\n" + "Write short sentences. ".repeat(40) + "\n");
    await openNotes(page, hub);
    // The state of Mathis's projects: agent instructions off, saved by the owner route.
    await page.evaluate(async (id) => {
      const current = await api("/api/context-hub/project-settings?projectId=" + encodeURIComponent(id));
      await api("/api/context-hub/project-settings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: id, expectedRevision: current.revision, settings: { startupContext: { ...current.settings.startupContext, enabled: false } } }) });
    }, hub.notes.id);
    expect(projectConfig(hub).startupContext.enabled).toBe(false);
    const scopeBefore = projectConfig(hub).watchAllow;
    await page.reload();
    await expect(page.locator("#projectPageHead h2")).toHaveText("Field Notes", { timeout: 30_000 });

    await page.locator("#projectPageHead [data-pp-options]").click();
    await page.locator("#projectPageHead").getByRole("button", { name: "What agents load" }).click();
    const panel = page.locator("#contextHealthPanel");
    const levels = page.locator("#projectAgentLevels");
    // The notice offers the press itself; it does not send to Settings.
    const notice = levels.locator("[data-startup-context-off]");
    await expect(notice).toContainText("Agent instructions are off for this project.", { timeout: 30_000 });
    await expect(panel).not.toContainText("Settings ›");
    // Three figures, readable: at startup, on demand, total.
    await expect(levels.locator("[data-pp-figure] dt")).toHaveText(["At startup", "On demand", "Total"]);
    await expect(levels.locator('[data-pp-open="AGENTS.md"]')).toHaveCount(0);
    const offTotal = await levels.locator('[data-pp-figure="total"] dd').innerText();
    // The rest is folded: « coverage », « fresh », « effective » are not on screen.
    const details = panel.locator("[data-agents-details]");
    await expect(details).not.toHaveAttribute("open", "");
    await expect(panel.getByText("Agent environment")).toBeHidden();
    for (const word of ["coverage", "fresh", "effective", "proposal metadata"]) await expect(panel.getByText(word, { exact: false }).first()).toBeHidden();
    // Same left margin as the title.
    const left = (locator) => locator.evaluate((node) => Math.round(node.getBoundingClientRect().left));
    expect(await left(levels.locator(".pp-figures"))).toBe(await left(panel.locator("h2").first()));
    expect(await levels.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);

    await notice.getByRole("button", { name: "Turn on" }).click();
    await expect(page.locator("#status")).toHaveText("Agent instructions are on");
    await expect(notice).toHaveCount(0);
    await expect(levels.locator('[data-pp-level="root"] [data-pp-open="AGENTS.md"]')).toBeVisible();
    expect(projectConfig(hub).startupContext.enabled).toBe(true);
    // Only this setting changed: the documents to review are the same.
    expect(projectConfig(hub).watchAllow).toEqual(scopeBefore);
    await expect(levels.locator('[data-pp-figure="total"] dd')).not.toHaveText(offTotal);

    // Details opens the checks; a second press folds them again.
    await details.locator("> summary").click();
    await expect(panel.getByText("Agent environment")).toBeVisible();
    await expect(panel.locator(".context-cost")).toBeVisible({ timeout: 30_000 });
    await panel.locator("[data-agents-details] > summary").click();
    await expect(panel.getByText("Agent environment")).toBeHidden();
    expect(failed).toEqual([]);
  } finally { await hub.close(); }
});

test("@daily « What agents load » fills a phone screen and hides the project list", async ({ page }) => {
  const hub = await lotHub();
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await openNotes(page, hub);
    await page.locator("#projectPageHead [data-pp-options]").click();
    await page.locator("#projectPageHead").getByRole("button", { name: "What agents load" }).click();
    const panel = page.locator("#contextHealthPanel");
    await expect(panel.locator("[data-pp-figure]")).toHaveCount(3, { timeout: 30_000 });
    expect(await panel.evaluate((node) => { const box = node.getBoundingClientRect(); return [box.left, box.top, box.width, box.height].map(Math.round); })).toEqual([0, 0, 390, 844]);
    // Nothing of the page shows through: every probed point belongs to the panel.
    expect(await page.evaluate(() => [[20, 20], [195, 400], [370, 820], [20, 820]].every(([x, y]) => document.getElementById("contextHealthPanel").contains(document.elementFromPoint(x, y))))).toBe(true);
    await panel.locator("[data-pp-close]").click();
    await expect(panel).toBeHidden();
    await expect(page.locator("#projectPageHead h2")).toBeVisible();
  } finally { await hub.close(); }
});

test("@daily Settings › « Documents to review » is a checklist: a file inside a checked folder leaves alone, Save signs it, ‹ goes back", async ({ page }) => {
  const hub = await lotHub();
  const failed = [];
  page.on("response", (response) => { if (response.status() >= 400) failed.push(response.status() + " " + response.url()); });
  try {
    await openNotes(page, hub);
    await page.locator("#projectPageHead").locator("..").getByRole("button", { name: "Review settings" }).first().click();
    const picker = page.locator("#watchScopePicker");
    await expect(picker).toBeVisible({ timeout: 30_000 });
    await expect(picker).toBeFocused();
    // No raw text field, no 8 px badges in the tabs, no footer with nothing to save.
    await expect(page.locator("#watchAllow")).toBeHidden();
    await expect(page.locator(".settings-tab small")).toHaveCount(0);
    await expect(page.locator(".settings-footer")).toBeHidden();
    await expect(picker.locator('[data-sp="docs"]')).toBeChecked();
    await picker.getByRole("button", { name: "Open docs" }).click();
    // A click, not uncheck(): the list redraws after each change, and uncheck() keeps retrying on the old row.
    await expect(picker.locator('[data-sp="docs/plan.md"]')).toBeChecked();
    await picker.locator('[data-sp="docs/plan.md"]').click();
    await expect(picker.locator('[data-sp="docs/plan.md"]')).not.toBeChecked();
    // docs/ gives way to what lies beside plan.md; the folder shows as partly checked.
    await expect.poll(async () => (await page.locator("#watchAllow").inputValue()).split("\n").sort()).toEqual(["docs/guide.md", "docs/notes/", "docs/site/"]);
    expect(await picker.locator('[data-sp="docs"]').evaluate((input) => input.indeterminate)).toBe(true);
    await expect(page.locator(".settings-footer")).toBeVisible();
    await page.locator("#saveSettings").click();
    await expect(page.locator("#status")).toContainText("settings saved");
    expect([...projectConfig(hub).watchAllow].sort()).toEqual(["docs/guide.md", "docs/notes/", "docs/site/"]);
    await expect(page.locator(".settings-footer")).toBeHidden();
    await page.locator("#settingsBack").click();
    await expect(page.locator("#settingsPage")).toBeHidden();
    await expect(page.locator("#projectPageHead h2")).toHaveText("Field Notes");
    expect(failed).toEqual([]);
  } finally { await hub.close(); }
});

test("@daily An HTML page that its own scripts build says so instead of a blank", async ({ page }) => {
  const hub = await lotHub();
  try {
    // P1-1: the content comes from app.js, which cannot run in the preview.
    fs.writeFileSync(path.join(hub.notes.folder, "docs", "site", "shell.html"), '<!doctype html><html><head><link rel="stylesheet" href="tokens.css"></head><body><script src="app.js"></script><script>App.boot()</script></body></html>\n');
    await page.goto(hub.origin + "/?hub=1&project=" + encodeURIComponent(hub.notes.id) + "&view=file&file=" + encodeURIComponent("docs/site/shell.html"));
    const frame = page.frameLocator("iframe.html-preview-frame");
    await expect(frame.locator("[data-cr-blank]")).toHaveText(/preview is blank\. Its content comes from app\.js, an inline script\. Previews keep scripts off/, { timeout: 30_000 });
    // A page with its own text shows no such note.
    await page.goto(hub.origin + "/?hub=1&project=" + encodeURIComponent(hub.notes.id) + "&view=file&file=" + encodeURIComponent("docs/site/index.html"));
    await expect(frame.locator("h1")).toHaveText("Launch", { timeout: 30_000 });
    await expect(frame.locator("[data-cr-blank]")).toHaveCount(0);
  } finally { await hub.close(); }
});
