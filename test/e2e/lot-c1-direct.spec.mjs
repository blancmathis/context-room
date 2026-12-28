import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { lotHub } from "./lot-t-hub.mjs";

// T-c1 lot L4 (2026-12-09): the pages follow what agents do, by themselves. Each test runs on its own temporary Hub;
// ~/.context-room is never read.
test.use({ serviceWorkers: "block", viewport: { width: 1280, height: 800 } });

test("@daily F2: a file an agent writes, then a folder it takes out of review, reach the project page and the home without a reload", async ({ page }) => {
  const hub = await lotHub();
  try {
    await page.goto(hub.page(hub.notes.id));
    const head = page.locator("#projectPageHead");
    await expect(head.locator("h2")).toHaveText("Field Notes", { timeout: 30_000 });
    await expect(head).toContainText("4 to review", { timeout: 30_000 });
    // A reload would lose this mark.
    await page.evaluate(() => { window.sameLoad = true; });
    // The Hub is at rest (opening the project made it read again).
    await expect.poll(() => page.evaluate(async () => (await api("/api/context-hub")).freshness.fresh), { timeout: 15_000 }).toBe(true);
    fs.writeFileSync(path.join(hub.notes.folder, "docs", "live-audit.md"), "# Live audit\n\nWritten by an agent.\n");
    // While the Hub follows the write it still answers « fresh »: « refreshing » greys the Shared proposals out.
    const answers = await page.evaluate(async () => {
      const seen = [];
      const first = (await api("/api/context-hub")).freshness.generatedAt;
      for (let turn = 0; turn < 250; turn += 1) {
        const { freshness } = await api("/api/context-hub");
        seen.push(freshness.fresh === true && freshness.refreshing !== true || JSON.stringify(freshness));
        if (freshness.generatedAt !== first) return seen;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      return seen.concat("the Hub did not follow the write");
    });
    expect(answers.filter((answer) => answer !== true)).toEqual([]);
    await expect(head).toContainText("5 to review", { timeout: 10_000 });
    await expect(page.locator(".review-item", { hasText: "live-audit.md" }).first()).toBeVisible();

    // As an agent does it: the command line, in a process of its own (the Hub of this test lives in this process).
    execFileSync(process.execPath, ["bin/context-room.mjs", "agent", "unwatch", "--root", hub.notes.folder, "--path", "docs/"], { env: { ...process.env, CODEX_THREAD_ID: "lot-l4" }, stdio: "pipe" });
    await expect(page.locator("#projectWatchRemovals")).toContainText("docs/ left review · Codex", { timeout: 10_000 });
    expect(await page.evaluate(() => window.sameLoad)).toBe(true);

    // The home counts a project no page has opened yet.
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=collapsed");
    const projects = page.getByRole("region", { name: "Projects" });
    await expect(projects).toContainText(/Old Trial\s*Local\s*1 to review/, { timeout: 30_000 });
    await page.evaluate(() => { window.sameLoad = true; });
    // The folders of the Hub are watched one after the other, just after its first read.
    await page.waitForTimeout(1000);
    fs.writeFileSync(path.join(hub.trial.folder, "docs", "second.md"), "# Second\n");
    await expect(page.getByRole("button", { name: "Old Trial Second Docs · docs/second.md To review" })).toBeVisible({ timeout: 10_000 });
    await expect(projects).toContainText(/Old Trial\s*Local\s*2 to review/);
    expect(await page.evaluate(() => window.sameLoad)).toBe(true);
  } finally {
    await hub.close();
  }
});

test("@daily L4: a Hub refresh during a press on a « To review » row keeps the click, and a long press never freezes the list", async ({ page }) => {
  const hub = await lotHub();
  try {
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=collapsed");
    const row = page.locator("#reviewQueue .review-item").first();
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.focus();
    expect(await row.evaluate((node) => {
      renderContextRoomGlobalReviewQueue();
      return node.isConnected && document.activeElement === node;
    })).toBe(true);
    const press = async () => {
      // The list may be drawn again between two steps (a Hub refresh): ask for the row's box until it has one.
      let box = null;
      await expect.poll(async () => Boolean(box = await row.boundingBox()), { timeout: 15_000 }).toBe(true);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      // Exercise a refresh with changed content. An unchanged refresh preserves the nodes.
      await page.evaluate(() => {
        window.pressed = document.querySelector("#reviewQueue .review-item");
        state.contextHubSelection = state.contextHubSelection ? "" : window.pressed.dataset.contextRoomReview;
        renderContextRoomGlobalReviewQueue();
      });
      expect(await page.evaluate(() => window.pressed.isConnected), "the pressed row is still in the page").toBe(true);
    };
    // A press that stays: the redraw waits 1 s at most.
    await press();
    await expect.poll(() => page.evaluate(() => window.pressed.isConnected), { timeout: 5_000 }).toBe(false);
    await page.mouse.move(5, 5);
    await page.mouse.up();
    await expect(page).not.toHaveURL(/[?&]project=/);

    // A click: the release reaches the row that was pressed, and the file opens.
    await press();
    await page.mouse.up();
    await expect(page).toHaveURL(/[?&]project=/, { timeout: 30_000 });
  } finally {
    await hub.close();
  }
});

test("@daily L2 leftovers: after the last Accept the Trust offer leaves at once and nothing is « still pending »; after Trust the top bar stays quiet", async ({ page }) => {
  const hub = await lotHub();
  try {
    // Old Trial has one file and no accepted version; Field Notes keeps 4 files to review meanwhile.
    await page.goto(hub.page(hub.trial.id));
    const head = page.locator("#projectPageHead");
    await expect(head.locator("h2")).toHaveText("Old Trial", { timeout: 30_000 });
    const offer = page.locator("#projectTrust");
    await expect(offer).toContainText("No files are approved for agents yet.", { timeout: 30_000 });
    await page.locator(".review-item").first().click();
    await expect(page.locator('#reviewFlowBar [data-review-flow="accept"]')).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press("a");
    await expect(head).toContainText("Nothing to review", { timeout: 15_000 });
    // One file is accepted: the offer of a first Trust is over, before the Hub reads the project again.
    await expect(offer).toBeHidden({ timeout: 3_000 });
    const queue = page.locator("#reviewQueue");
    await expect(queue).not.toContainText("Review work is still pending");
    // The Hub snapshot that follows the decision must not bring the offer back.
    await page.waitForTimeout(4000);
    await expect(offer).toBeHidden();
    await expect(queue).not.toContainText("Review work is still pending");
    await page.reload();
    await expect(head.locator("h2")).toHaveText("Old Trial", { timeout: 30_000 });
    await expect(head).toContainText("Nothing to review", { timeout: 30_000 });
    await expect(queue).toContainText(/Everything (in this project )?is reviewed/, { timeout: 15_000 });
    await expect(queue).not.toContainText("Review work is still pending");
    await expect(offer).toBeHidden();

    // Trust on the other project: its banner says it in full, the top bar does not repeat it.
    await page.goto(hub.page(hub.notes.id));
    await expect(head.locator("h2")).toHaveText("Field Notes", { timeout: 30_000 });
    await offer.getByRole("button", { name: "Preview files to trust…" }).click();
    await page.getByRole("dialog", { name: "Trust the current versions?" }).getByRole("button", { name: "Trust 4 files" }).click();
    await expect(offer).toContainText("Trusted 4 current versions. Agents now get them.", { timeout: 30_000 });
    await expect(page.locator("#status")).toBeHidden();
  } finally {
    await hub.close();
  }
});

test("@daily F5: opening a project asks for its attention once", async ({ page }) => {
  const hub = await lotHub();
  try {
    // A slow answer keeps the first request in flight while the page selects the project a second time.
    let asked = 0;
    await page.route(/\/api\/context-hub\/attention\?projectId=/, async (route) => {
      asked += 1;
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue().catch(() => {});
    });
    await page.goto(hub.page(hub.notes.id));
    await expect(page.locator("#projectPageHead h2")).toHaveText("Field Notes", { timeout: 30_000 });
    await expect.poll(() => asked, { timeout: 15_000 }).toBe(1);
    await page.waitForTimeout(3000);
    expect(asked).toBe(1);
  } finally {
    await hub.close();
  }
});

test("P1-18: a project whose folder is gone gets one page that says so, with Hide project and Check again, and no failing request", async ({ page }) => {
  test.setTimeout(150_000);
  const hub = await lotHub();
  try {
    await page.goto(hub.page(hub.notes.id));
    const head = page.locator("#projectPageHead");
    const gone = page.locator("#projectGone");
    await expect(head).toContainText("4 to review", { timeout: 30_000 });
    // The first reads of the page end before the folder leaves.
    await page.waitForTimeout(3000);
    const moved = hub.notes.folder + " moved";
    fs.renameSync(hub.notes.folder, moved);
    // macOS names the watched folder in its event: the open page follows by itself. Elsewhere the first refused
    // request makes the Hub read its folders again.
    if (process.platform !== "darwin") await page.reload();
    await expect(gone).toContainText("Folder not found: " + hub.notes.folder, { timeout: 30_000 });

    const failed = [];
    page.on("response", (response) => { if (response.status() >= 400) failed.push(response.status() + " " + new URL(response.url()).pathname); });
    await page.reload();
    await expect(gone).toContainText("Folder not found: " + hub.notes.folder, { timeout: 30_000 });
    await expect(head).toHaveText("ProjectsField Notes");
    for (const id of ["projectTrust", "reviewQueuePanel", "projectTiles", "projectDocs"]) await expect(page.locator("#" + id)).toBeHidden();
    await expect(page.locator("#globalProjectList")).toContainText("Folder not found");
    // The timers of the page (15 s) pass: nothing is asked of the missing folder.
    await page.waitForTimeout(17_000);
    await expect(page.locator("#status")).not.toContainText("could not complete");
    expect(failed).toEqual([]);

    await gone.getByRole("button", { name: "Hide project" }).click();
    await expect(page.locator("#status")).toContainText("Field Notes is hidden from the Projects list");
    await expect(head).toBeHidden();

    // The hidden project still opens by its address; the folder comes back: « Check again » shows the project.
    await page.goto(hub.page(hub.notes.id));
    await expect(gone).toContainText("This project is hidden from the Projects list.", { timeout: 30_000 });
    await expect(gone.getByRole("button", { name: "Hide project" })).toHaveCount(0);
    fs.renameSync(moved, hub.notes.folder);
    await gone.getByRole("button", { name: "Check again" }).click();
    await expect(head).toContainText("4 to review", { timeout: 30_000 });
    await expect(gone).toBeHidden();
    await expect(page.locator("#reviewQueuePanel")).toBeVisible();
    expect(failed).toEqual([]);
  } finally {
    await hub.close();
  }
});

test("F10: the keyboard enters Settings and « What agents load », and Escape closes them", async ({ page }) => {
  const hub = await lotHub();
  try {
    await page.goto(hub.page(hub.notes.id));
    const head = page.locator("#projectPageHead");
    await expect(head).toContainText("4 to review", { timeout: 30_000 });

    await page.locator("#projectPageHead [data-pp-options]").click();
    await head.getByRole("button", { name: "What agents load" }).click();
    const panel = page.locator("#contextHealthPanel");
    await expect(panel).toBeVisible();
    await expect(panel.locator("h2")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(head.getByRole("button", { name: "What agents load" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(head.getByRole("button", { name: "Manage", exact: true })).toBeFocused();
    await expect(head.locator("[data-pp-agents]")).toBeHidden();

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    const settings = page.locator("#settingsPage");
    await expect(settings).toBeVisible();
    await expect(settings.locator("h2").first()).toBeFocused();
    await expect(page).toHaveURL(/view=settings/);
    // In a field the first press leaves the field; the second closes Settings.
    await page.locator("#settingsSearch").fill("watch");
    await page.keyboard.press("Escape");
    await expect(settings).toBeVisible();
    await expect(settings.locator("h2").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(settings).toBeHidden();
    await expect(page).not.toHaveURL(/view=settings/);
    await expect(head.locator("h2")).toHaveText("Field Notes");
    await expect(page.locator("#settingsButton")).toBeFocused();
  } finally {
    await hub.close();
  }
});

test("F16: a module that fails to load is asked for once more; after a second failure the page offers to reload", async ({ page }) => {
  const hub = await lotHub();
  try {
    // The first request for the module of ⋯ fails, as after a network change.
    let asked = 0;
    await page.route("**/assets/ui/project-more.mjs*", (route) => { asked += 1; return asked === 1 ? route.abort("failed") : route.continue(); });
    await page.goto(hub.page(hub.notes.id));
    const head = page.locator("#projectPageHead");
    await expect(head.getByRole("button", { name: "Project actions · Field Notes" })).toBeVisible({ timeout: 30_000 });
    expect(asked).toBe(2);
    await expect(page.locator("#uiModuleReload")).toHaveCount(0);

    // The module of « Skills & MCP » never comes: one notice, with Reload.
    let tools = 0;
    await page.route("**/assets/ui/skills-mcp.mjs*", (route) => { tools += 1; return route.abort("failed"); });
    await page.locator("#projectPageHead [data-pp-options]").click();
    await head.getByRole("button", { name: "Skills & MCP" }).click();
    const notice = page.locator("#uiModuleReload");
    await expect(notice).toContainText("A part of Context Room did not load.");
    expect(tools).toBe(2);
    await page.unroute("**/assets/ui/skills-mcp.mjs*");
    await notice.getByRole("button", { name: "Reload" }).click();
    await page.locator("#projectPageHead [data-pp-options]").click();
    await expect(head.getByRole("button", { name: "Skills & MCP" })).toBeVisible({ timeout: 30_000 });
    await expect(notice).toHaveCount(0);
  } finally {
    await hub.close();
  }
});
