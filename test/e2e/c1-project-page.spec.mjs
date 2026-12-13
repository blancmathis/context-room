import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { lotHub } from "./lot-t-hub.mjs";

// T-c1, lot L1 (2026-12-09): the project page shows the docs first, « To review » folded to five rows, one gutter,
// and a way back home at every width. A temporary Hub; the real ~/.context-room is never read.

const HEADINGS = ["#projectPageHead > :first-child", "#projectTrust", "#projectDocs h2", "#reviewQueueHeading", "#projectTilesHeading"];

async function openNotes(page, hub, width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(hub.page(hub.notes.id));
  await expect(page.locator("#projectPageHead h2")).toHaveText("Field Notes", { timeout: 30_000 });
}

test("@daily the project page lists the docs first, folds To review to five rows, and the back button and the brand lead home", async ({ page }) => {
  const hub = await lotHub();
  try {
    for (let index = 0; index < 4; index += 1) fs.writeFileSync(path.join(hub.notes.folder, "docs", "extra-" + index + ".md"), "# Extra " + index + "\n");
    const failed = [];
    page.on("response", (response) => { if (response.status() >= 400) failed.push(response.status() + " " + response.url()); });
    await openNotes(page, hub);

    // Docs first, then « To review » of the project, then the shortcuts.
    await expect(page.locator("#projectDocs h2")).toHaveText("All docs · 8", { timeout: 30_000 });
    const rows = page.locator("#reviewQueue > [data-context-room-review-entry]");
    await expect(rows).toHaveCount(5, { timeout: 30_000 });
    const order = await page.evaluate(() => ["#projectPageHead", "#projectTrust", "#projectDocs", "#reviewQueuePanel", "#projectTiles"].map((selector) => Math.round(document.querySelector(selector).getBoundingClientRect().top)));
    expect(order, JSON.stringify(order)).toEqual([...order].sort((a, b) => a - b));
    // One sentence in the Trust band; the filters are folded; no empty « Recent decisions »; no third list of the docs.
    await expect(page.locator("#projectTrust p")).toHaveText("No file is accepted yet, so agents get none.");
    expect(await page.locator("#reviewQueueTools").evaluate((node) => node.open)).toBe(false);
    await expect(page.locator("#reviewHistoryPanel")).toBeHidden();
    await expect(page.locator("#documentsMapPanel")).toBeHidden();
    await expect(page.locator(".review-status-unconfirmed")).toHaveCount(0);

    // The count in the header leads to the queue; « Show all N » unfolds it and the keyboard follows.
    const count = page.locator("#projectPageHead [data-pp-queue]");
    await expect(count).toHaveText("8 to review");
    await count.click();
    await expect(page.locator("#reviewQueueHeading")).toBeInViewport();
    await page.getByRole("button", { name: "Show all 8" }).click();
    await expect(rows).toHaveCount(8);
    await expect(page.locator("#contextRoomReviewLimit")).toBeHidden();

    // The back button shows at 1440 px too, and leads home.
    const back = page.locator("#projectPageHead [data-pp-home]");
    await expect(back).toBeVisible();
    await back.click();
    await expect(page.locator("#projectPageHead")).toBeHidden();
    await expect.poll(() => new URL(page.url()).searchParams.has("project")).toBe(false);

    // Back to the project (history), then the brand of the top bar leads home as well.
    await page.goBack();
    await expect(page.locator("#projectPageHead h2")).toHaveText("Field Notes", { timeout: 30_000 });
    // A new entry of the project folds the queue again.
    await expect(rows).toHaveCount(5, { timeout: 30_000 });
    await page.locator("#brandHome").click();
    await expect(page.locator("#projectPageHead")).toBeHidden();
    await expect.poll(() => new URL(page.url()).searchParams.has("project")).toBe(false);
    await expect(page.locator("#reviewQueueHeading")).toBeVisible();
    expect(failed).toEqual([]);
  } finally {
    await hub.close();
  }
});

test("@daily project search moves between results and opens a match without a mouse", async ({ page }) => {
  const hub = await lotHub();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=expanded");
    const search = page.locator("#globalProjectSearch");
    const projects = page.locator("#globalProjectList .global-project-row");
    await expect(projects).toHaveCount(2);
    await search.focus();
    await page.keyboard.press("ArrowDown");
    await expect(projects.first()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(projects.last()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(search).toBeFocused();
    await search.fill("trial");
    await search.press("Enter");
    await expect(page.locator("#projectPageHead h2")).toHaveText("Old Trial");
    await expect(page.locator("#projectDocsHeading")).toHaveText("All docs · 1");
  } finally { await hub.close(); }
});

test("@daily the Explorer count takes one press to reach reviews even when docs arrive later", async ({ page }) => {
  const hub = await lotHub();
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (let n = 0; n < 24; n++) fs.writeFileSync(path.join(hub.notes.folder, "docs", "extra-" + n + ".md"), "# Extra " + n);
    let release;
    const ready = new Promise((resolve) => { release = resolve; });
    await page.route("**/api/context-hub/project-docs?*", async (route) => { await ready; await route.continue(); });
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=expanded");
    const count = page.locator("#globalProjectList").getByRole("button", { name: "Field Notes · 28 to review" });
    try {
      await expect(count).toHaveText("28");
      await count.click();
      await expect(page.locator("#reviewQueueHeading")).toBeFocused();
    } finally { release(); }
    await expect(page.locator("#projectDocsHeading")).toHaveText("All docs · 28");
    await expect(page.locator("#projectPageHead h2")).toHaveText("Field Notes");
    await expect(page.locator("#reviewQueueHeading")).toBeInViewport();
    await expect(page.locator("#reviewQueue [data-context-room-review-entry]").first()).toBeInViewport();
    await expect(page.locator("#reviewQueue [data-context-room-review-entry]")).toHaveCount(5);
    await expect(page.locator("#reviewQueue .pp-group")).toHaveCount(0);
  } finally { await hub.close(); }
});

test("@daily a desktop project keeps the filter in view, distinguishes namesakes and navigates by keyboard", async ({ page }) => {
  const hub = await lotHub();
  try {
    for (const dir of ["design", "support", "team"]) {
      const folder = path.join(hub.notes.folder, "docs", dir);
      fs.mkdirSync(folder);
      fs.writeFileSync(path.join(folder, "brief.md"), "# Été <draft> & plans");
      for (let n = 0; n < 9; n++) fs.writeFileSync(path.join(folder, "file-" + n + ".md"), "# Doc " + n);
    }
    await openNotes(page, hub);
    const filter = page.locator("[data-pd-filter]");
    await expect(page.locator("#projectDocsHeading")).toHaveText("All docs · 34");
    const first = page.locator('[data-pd-open="docs/design/brief.md"]');
    const second = page.locator('[data-pd-open="docs/support/brief.md"]');
    await second.evaluate((row) => row.scrollIntoView({ block: "start" }));
    if (await page.evaluate(() => matchMedia("(pointer:fine)").matches)) await expect(filter).toBeInViewport();
    await page.keyboard.press("/");
    await expect(filter).toBeFocused();
    await page.keyboard.type("bri ete");
    await expect(page.locator("#projectDocsHeading")).toHaveText("3 matches of 34");
    await expect(first).toBeInViewport();
    await expect(first.locator("strong mark")).toHaveText("bri");
    await expect(second.locator("small mark")).toHaveText("Été");
    await expect(second.locator("small")).toContainText("<draft> & plans");
    await expect(second.locator(".pd-folder")).toHaveText("docs/support");
    await page.keyboard.press("ArrowDown");
    await expect(first).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(filter).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(second).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(filter).toBeFocused();
    await page.keyboard.type("docs/ brief");
    await expect(filter).toHaveValue("docs/ brief");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(second).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(() => new URL(page.url()).searchParams.get("file")).toBe("docs/support/brief.md");
    await page.locator("#workspaceTitle [data-crumb-project]").click();
    await expect(filter).toHaveValue("docs/ brief");
    await expect(second).toBeFocused();
    await expect(second).toBeInViewport();
  } finally { await hub.close(); }
});

test("@daily the project breadcrumb on a phone returns to the filtered document and keeps keyboard focus", async ({ page }) => {
  const hub = await lotHub();
  try {
    await openNotes(page, hub, 390);
    const filter = page.locator("#projectDocs [data-pd-filter]");
    await filter.fill("spring");
    const file = page.locator('[data-pd-open="docs/plan.md"]');
    await expect(file).toBeVisible();
    await file.click();
    const back = page.locator("#workspaceTitle [data-crumb-project]");
    await expect(back).toHaveText("Field Notes");
    await expect(back).toBeInViewport();
    await back.focus();
    await page.evaluate(() => updateActionBanner());
    await expect(back).toBeFocused();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const { w, h, overflow } = await back.evaluate((button) => {
        const dock = button.closest(".workspace-dock");
        return { w: button.offsetWidth, h: button.offsetHeight, overflow: dock.scrollWidth - dock.clientWidth };
      });
      expect(Math.min(w, h)).toBeGreaterThanOrEqual(44);
      expect(overflow).toBeLessThanOrEqual(1);
    }
    await back.press("Enter");
    await expect(filter).toHaveValue("spring");
    await expect(file).toBeFocused();
    await expect(file).toBeInViewport();
  } finally {
    await hub.close();
  }
});

test("@daily a reading order arriving during a click leaves the document under the pointer", async ({ page }) => {
  const hub = await lotHub();
  try {
    await openNotes(page, hub, 390);
    const file = page.locator('[data-pd-open="docs/guide.md"]');
    await expect(page.locator("#projectTrust")).toBeVisible();
    await file.hover();
    await page.mouse.down();
    await page.evaluate(async (id) => {
      state.docNavigation = { key: id + "|index", value: { index: true, sequence: [] } };
      syncProjectPage();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, hub.notes.id);
    await expect(page.locator("[data-pd-sort] option[value=order]")).toBeAttached();
    await page.mouse.up();
    await expect(page.locator("#docReader")).toContainText("Field guide");
  } finally {
    await hub.close();
  }
});

test("@daily a large project pages every review, and Select visible follows the page and the fold", async ({ page }) => {
  const hub = await lotHub();
  try {
    for (let i = 0; i < 80; i++) fs.writeFileSync(path.join(hub.notes.folder, "docs", "entry-" + i + ".md"), "# Entry " + i + "\n");
    await openNotes(page, hub);
    const rows = page.locator("#reviewQueue > [data-context-room-review-entry]");
    const visible = () => rows.evaluateAll((entries) => entries.map((entry) => entry.dataset.contextRoomReviewEntry));
    const selectable = () => page.evaluate(() => contextRoomVisibleSelectableReviews().map((item) => item.id));
    const pager = page.locator("#contextRoomReviewLimit");
    await expect(pager).toContainText("Show first 80 of 84", { timeout: 30_000 });
    expect(await selectable()).toEqual(await visible());
    await page.evaluate(() => toggleContextRoomReviewSelection(contextRoomVisibleSelectableReviews()[0]));
    const actions = page.locator("#contextRoomReviewSelection");
    const select = actions.locator("[data-context-room-select-visible]");
    await select.focus();
    await page.evaluate(() => renderContextRoomGlobalReviewQueue());
    await expect(select).toBeFocused();
    await select.click();
    await expect(actions).toContainText("5 selected");
    await pager.getByRole("button").click();
    await expect(rows).toHaveCount(80);
    await expect(rows.nth(5).locator("button")).toBeFocused();
    const first = await visible();
    expect(await selectable()).toEqual(first);
    await pager.getByRole("button", { name: "Next" }).click();
    await expect(pager).toContainText("81–84 of 84");
    await expect(actions).toContainText("5 outside this view");
    await expect(rows).toHaveCount(4);
    await expect(rows.first().locator("button")).toBeFocused();
    expect(new Set([...first, ...await visible()]).size).toBe(84);
    expect(await selectable()).toEqual(await visible());
    await pager.getByRole("button", { name: "Previous" }).click();
    await expect(rows).toHaveCount(80);
    expect(await visible()).toEqual(first);
    await actions.locator("[data-context-room-clear-selection]").click();
    await expect(actions).toBeHidden();
    await page.locator("[data-pp-home]").click();
    await expect(pager).toContainText("1–80 of 85");
    await pager.getByRole("button", { name: "Next" }).click();
    await expect(page.locator("#reviewQueue .pp-group strong")).toHaveText(["Field Notes · 84", "Old Trial · 1"]);
  } finally { await hub.close(); }
});

for (const [width, gutter] of [[1440, 24], [390, 16]]) {
  test("@layout at " + width + " px every block of the project page and of the home page starts on one gutter of " + gutter + " px", async ({ page }) => {
    const hub = await lotHub();
    try {
      await openNotes(page, hub, width);
      await expect(page.locator("#projectDocs h2")).toHaveText(/All docs · \d+/, { timeout: 30_000 });
      await expect(page.locator("#reviewQueue > [data-context-room-review-entry]").first()).toBeVisible({ timeout: 30_000 });
      const edges = (selectors) => page.evaluate((list) => {
        // The inner box of the page: a classic scrollbar (15 px on Linux) is not part of the gutter.
        const home = document.querySelector("#home");
        const left = home.getBoundingClientRect().left + home.clientLeft;
        return list.map((selector) => {
          const node = document.querySelector(selector);
          const box = node.getBoundingClientRect();
          return [selector, Math.round(box.left - left), Math.round(left + home.clientWidth - box.right)];
        });
      }, selectors);
      if (width === 1440) {
        const scope = page.locator(".global-explorer-modes");
        const metrics = await scope.evaluate((group) => {
          const sidebar = group.closest("aside");
          const tab = group.querySelector('[data-global-explorer-mode="project"]');
          const title = tab.textContent;
          try {
            tab.textContent = "Survey Handbook for a very long project name";
            const fixed = [...group.children].filter((button) => button !== tab);
            return {
              overflow: sidebar.scrollWidth - sidebar.clientWidth,
              tab: tab.clientWidth,
              labels: fixed.every((button) => button.scrollWidth <= button.clientWidth + 1),
              right: Math.round(sidebar.getBoundingClientRect().left + sidebar.clientWidth - group.getBoundingClientRect().right),
            };
          } finally { tab.textContent = title; }
        });
        expect(metrics.overflow).toBeLessThanOrEqual(1);
        expect(metrics.tab).toBeGreaterThanOrEqual(44);
        expect(metrics.labels).toBe(true);
        expect(metrics.right).toBe(12);
      }
      const project = await edges(HEADINGS);
      for (const [selector, left] of project) expect(left, selector + " " + JSON.stringify(project)).toBe(gutter);
      // The framed blocks keep the same gutter on the right; nothing touches the edge.
      const right = await edges(["#projectTrust", "#projectTiles .pp-grid"]);
      for (const [selector, , space] of right) expect(space, selector + " " + JSON.stringify(right)).toBe(gutter);

      // Home: the name of each project group starts on the same gutter as the heading.
      await page.goto(hub.origin + "/?hub=1&view=hub&explorer=collapsed");
      await expect(page.locator("#reviewQueue .pp-group strong").first()).toBeVisible({ timeout: 30_000 });
      const home = await edges(["#reviewQueueHeading", "#reviewQueue .pp-group strong", "#reviewQueueTools > summary"]);
      expect(home[0][1], JSON.stringify(home)).toBe(gutter);
      expect(home[1][1], JSON.stringify(home)).toBe(gutter);
    } finally {
      await hub.close();
    }
  });
}

// Shared projects without a local folder join every catalogue the Hub sends, so no later snapshot drops them.
async function addSharedOnly(page, count) {
  const extra = ["Agent Factory Shared Library", "Peerlab Site", "Prospection", "Studio Docs", "Team Notes"].slice(0, count).map((title, index) => ({ id: "c1-" + index, projectKey: "shared:c1:" + index, title, mode: "shared", sharedProposalCount: index === 1 ? 2 : 0, sharedStatus: { online: true } }));
  await page.route(/\/api\/context-hub/, async (route) => {
    try {
      const response = await route.fetch();
      const json = await response.json().catch(() => null);
      if (!Array.isArray(json?.projects)) return await route.fulfill({ response });
      return await route.fulfill({ response, json: { ...json, projects: [...json.projects, ...extra] } });
    } catch {
      // The test ended and its Hub closed while a read was on its way.
      await route.abort().catch(() => {});
    }
  });
  return extra;
}
const sharedGroup = (page) => page.evaluate(() => {
  const group = document.querySelector("#globalProjectList [data-global-project-group]");
  return group ? { open: group.open, summary: group.querySelector("summary").textContent, rows: group.querySelectorAll(".global-project-row").length } : null;
});

test("@layout the Projects list gives the row to the name, shows the count alone, and folds the Shared projects without a local folder", async ({ page }) => {
  const hub = await lotHub();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    const extra = await addSharedOnly(page, 5);
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=expanded");
    const list = page.locator("#globalProjectList");
    await expect(list.locator(".global-project-row").first()).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => sharedGroup(page), { timeout: 30_000 }).toEqual({ open: false, summary: "Shared, no local folder · 5", rows: 5 });
    // A local project: the whole name shows; on the right the count alone, and the state is read aloud and in the hover title.
    const row = list.locator(".global-project-row", { hasText: "Field Notes" });
    await expect(list.getByRole("button", { name: /^Field Notes · \d+ to review$/ })).toHaveText(/^\d+$/);
    await expect(row.locator(".global-project-row-side .sr-only")).toHaveText(/^\d+ to review$/);
    await expect(row).toHaveAttribute("title", /Field Notes · \d+ to review$/);
    await expect(row.locator(".context-hub-source")).toHaveCount(0);
    expect(await row.locator("strong").evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    // The group opens on a press and stays open through a redraw.
    await list.locator("[data-global-project-group] > summary").click();
    const shared = list.locator('[data-global-project-key="shared:c1:1"]');
    await expect(shared).toBeVisible();
    await expect(shared.locator("strong")).toHaveText("Peerlab Site");
    await expect(list.getByRole("button", { name: "Peerlab Site · 2 to review" })).toHaveText("2");
    // The list waits while the pointer is on it: move away, then redraw with a new count.
    await page.mouse.move(900, 500);
    await list.getByRole("button", { name: "Peerlab Site · 2 to review" }).focus();
    extra[1].sharedProposalCount = 3;
    await expect.poll(() => page.evaluate(() => {
      state.contextHub.projects.find((project) => project.projectKey === "shared:c1:1").sharedProposalCount = 3;
      renderGlobalProjectExplorer();
      const row = document.querySelector('#globalProjectList [data-global-project-key="shared:c1:1"]');
      return { count: row?.nextElementSibling?.textContent, open: row?.closest("details")?.open };
    })).toEqual({ count: "3", open: true });
    await expect(list.getByRole("button", { name: "Peerlab Site · 3 to review" })).toBeFocused();
    await expect(shared).toBeVisible();
  } finally {
    await hub.close();
  }
});

// Its own page: WebKit does not send a reload of the catalogue through the route above.
test("@layout a short group of Shared projects without a local folder (3 rows or fewer) is drawn open", async ({ page }) => {
  const hub = await lotHub();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await addSharedOnly(page, 2);
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=expanded");
    // A fold would hide two rows and save nothing.
    await expect.poll(() => sharedGroup(page), { timeout: 30_000 }).toEqual({ open: true, summary: "Shared, no local folder · 2", rows: 2 });
    await expect(page.locator('#globalProjectList [data-global-project-key="shared:c1:1"]')).toBeVisible();
  } finally {
    await hub.close();
  }
});
