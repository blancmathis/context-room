import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { readerAction } from "./workspace-actions.mjs";
import { lotHub } from "./lot-t-hub.mjs";

// T-c1, lot L1 (2026-12-09): the project page shows the docs first, « To review » folded to five rows, one gutter,
// and a way back home at every width. A temporary Hub; the real ~/.context-room is never read.

const HEADINGS = ["#projectPageHead h2", "#projectTrust", "#projectDocs [data-pd-key] > summary", "#reviewQueueHeading", "#projectTilesHeading"];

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
    await expect(page.locator("#projectTrust p")).toHaveText("First review No files are approved for agents yet. Review them one by one below or preview the list.");
    expect(await page.locator("#reviewQueueTools").evaluate((node) => node.open)).toBe(false);
    await expect(page.locator("#reviewHistoryPanel")).toBeHidden();
    await expect(page.locator("#documentsMapPanel")).toBeHidden();
    await expect(page.locator(".review-status-unconfirmed")).toHaveCount(0);

    // The count in the header leads to the queue; « Show all N » unfolds it and the keyboard follows.
    const count = page.locator("#projectPageHead [data-pp-queue]");
    await expect(count.locator(".pp-count")).toHaveText("8 to review");
    await count.click();
    await expect(page.locator("#reviewQueueHeading")).toBeInViewport();
    await page.getByRole("button", { name: "Show all 8" }).click();
    await expect(rows).toHaveCount(8);
    await expect(page.locator("#contextRoomReviewLimit")).toBeHidden();

    // On the wide layout the single back link sits above the document titles.
    const back = page.locator("[data-global-explorer-back]");
    await expect(back).toHaveText("All projects");
    await expect(page.locator("#projectPageHead [data-pp-home]")).toBeHidden();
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

test("@daily Home from a file opens all projects and promotes the same search", async ({ page }) => {
  const hub = await lotHub();
  try {
    await openNotes(page, hub);
    const search = page.locator(".workspace-dock [data-context-hub-project-goto]");
    const position = async () => Math.round((await search.boundingBox()).x);
    const link = page.locator('[data-pd-open="docs/guide.md"]');
    await expect(link).toBeVisible();
    const titles = page.getByRole("navigation", { name: "Project documents" });
    await expect(titles.getByRole("link", { name: /Field guide/ })).toBeVisible();
    await page.getByRole("button", { name: "Files", exact: true }).click();
    await expect(page.locator('[data-global-project-folder="docs"]')).toBeVisible();
    await page.getByRole("button", { name: "Documents", exact: true }).click();
    await expect(titles).toBeVisible();
    const x = await position();
    await titles.getByRole("link", { name: /Field guide/ }).click();
    const crumb = page.locator("#workspaceTitle [data-crumb-project]");
    await expect(crumb).toHaveText("Field Notes");
    expect(await position()).toBe(x);
    await page.locator("#brandHome").click();
    await expect(page.locator("#projectPageHead")).toBeHidden();
    await expect(page.locator("#reviewQueue .pp-group")).toHaveCount(2);
    await expect(page.locator('[data-global-explorer-mode="projects"]')).toHaveAttribute("aria-pressed", "true");
    await expect(search).toBeHidden();
    await expect(page.locator("#hubFind")).toBeInViewport();
    expect(new URL(page.url()).searchParams.has("project")).toBe(false);
    await page.goBack();
    await expect(crumb).toHaveText("Field Notes");
    await expect.poll(() => new URL(page.url()).searchParams.get("file")).toBe("docs/guide.md");
    await crumb.click();
    await expect(link).toBeFocused();
  } finally { await hub.close(); }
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

test("@daily Computer keeps focus when folders open and counts matches without their parents", async ({ page }) => {
  const hub = await lotHub();
  let release;
  const ready = new Promise((resolve) => { release = resolve; });
  try {
    await openNotes(page, hub);
    await page.locator('[data-global-explorer-mode="computer"]').click();
    const count = page.locator("#globalProjectCount");
    const folder = (name) => page.locator('[data-computer-explorer-folder$="/' + name + '"]');
    const search = page.locator("#globalProjectSearch");
    await expect(count).toHaveText("1 item");
    await search.press("ArrowDown");
    await expect(folder("work")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(count).toHaveText("3 items");
    await expect(folder("work")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(folder("Field Notes")).toBeFocused();
    await page.route("**/api/context-hub/computer-explorer?*", async (route) => { await ready; await route.continue(); });
    await page.keyboard.press("Enter");
    await expect(page.locator(".computer-explorer-loading")).toBeVisible();
    await expect(folder("Field Notes")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(folder("Old Trial")).toBeFocused();
    release();
    await expect(folder("docs")).toBeVisible();
    await expect(folder("Old Trial")).toBeFocused();
    await folder("docs").press("Enter");
    await expect(page.locator('[data-computer-explorer-file$="/guide.md"]')).toBeVisible();
    await expect(folder("docs")).toBeFocused();
    const rows = page.locator(".computer-explorer-tree .global-project-tree-entry");
    await expect(count).toHaveText((await rows.count()) + " items");
    await page.keyboard.press("Escape");
    await expect(search).toBeFocused();
    await search.fill("guide");
    await expect(count).toHaveText("1 result");
    await expect(folder("docs")).toBeVisible();
    await search.fill("missing doc");
    await expect(count).toHaveText("0 results");
    await search.clear();
    await folder("work").press("Enter");
    await expect(count).toHaveText("1 item");
    await expect(folder("work")).toBeFocused();
  } finally { release(); await hub.close(); }
});

test("@daily the project tree counts open folders and keeps its filter and keyboard position", async ({ page }) => {
  const hub = await lotHub();
  try {
    await openNotes(page, hub);
    await expect(page.locator('.library [data-global-project-file="docs/guide.md"]')).toHaveText("Field guide");
    await page.locator('[data-global-explorer-mode="project"]').click();
    const count = page.locator(".global-project-folder-head > span");
    const filter = page.getByRole("combobox", { name: "Filter files by watch status" });
    const search = page.locator("#globalProjectSearch");
    const folder = page.locator('[data-global-project-folder="docs"]');
    await expect(count).toHaveText("1 item");
    await search.press("ArrowDown");
    await expect(folder).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(count).toHaveText("5 items");
    await expect(folder).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.locator('[data-global-project-folder="docs/notes"]')).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(search).toBeFocused();
    await filter.focus();
    await filter.selectOption("unwatched");
    await expect(filter).toBeFocused();
    await expect(filter).toHaveValue("unwatched");
    await expect(page.locator('[data-global-project-file="docs/guide.md"]')).toHaveCount(0);
    await filter.selectOption("watched");
    await expect(count).toHaveText("5 items");
    fs.writeFileSync(path.join(hub.notes.folder, "docs/notes/guide.md"), "# Meeting guide");
    await search.fill("guide");
    await expect(count).toHaveText("2 results");
    await expect(page.locator(".global-project-tree-name small")).toHaveText(["docs/", "docs/notes/"]);
    await search.fill("docs/guide");
    await expect(count).toHaveText("1 result");
    await search.press("ArrowDown");
    await expect(page.locator('[data-global-project-file="docs/guide.md"]')).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(url => url.searchParams.get("file") === "docs/guide.md");
    const location = page.locator('[data-explorer-document-view="location"]');
    const related = page.locator('[data-explorer-document-view="related"]');
    await location.focus();
    const top = (await location.boundingBox()).y;
    await page.keyboard.press("ArrowRight");
    await expect(page.locator(".explorer-related-empty")).toHaveText("No related files for this document.");
    await expect(page.locator(".explorer-related-section")).toHaveCount(0);
    await expect(related).toBeFocused();
    expect((await related.boundingBox()).y).toBe(top);
    await page.keyboard.press("ArrowLeft");
    await expect(location).toHaveAttribute("aria-selected", "true");
    await expect(location).toBeFocused();
    await expect(filter).toHaveValue("watched");
  } finally { await hub.close(); }
});

test("@layout a narrow Explorer keeps names readable even fourteen folders deep", async ({ page }) => {
  const hub = await lotHub();
  try {
    const parts = ["docs", ...Array.from({ length: 13 }, (_, index) => "Documentation folder " + index)];
    const leaf = "guide-reference-for-onboarding.md";
    fs.mkdirSync(path.join(hub.notes.folder, ...parts), { recursive: true });
    fs.writeFileSync(path.join(hub.notes.folder, ...parts, leaf), "# Reference");
    await openNotes(page, hub);
    await page.locator('[data-global-explorer-mode="project"]').click();
    const resizer = page.locator("#sidebarResizer");
    await resizer.press("Home");
    await expect(resizer).toHaveAttribute("aria-valuenow", "220");
    const scope = page.locator("#globalExplorerScope code");
    await expect(scope).toHaveAttribute("title", hub.notes.folder);
    await expect(scope.locator("bdi")).toHaveText(hub.notes.folder);
    for (let i = 1; i <= parts.length; i++) {
      await page.locator('[data-global-project-folder="' + parts.slice(0, i).join("/") + '"]').press("Enter");
    }
    const name = page.locator('[data-global-project-file$="/' + leaf + '"] .global-project-tree-name');
    await expect(name).toHaveAttribute("title", [...parts, leaf].join("/"));
    // The final folder read can replace the tree between resolving the row and
    // measuring it. Require the displayed row to have the full minimum width.
    await expect.poll(() => name.evaluate((node) => node.clientWidth)).toBeGreaterThanOrEqual(72);
    expect(await page.locator("#globalProjectList").evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  } finally { await hub.close(); }
});

test("@daily Related counts filtered links, keeps missing references visible and skips empty groups", async ({ page }) => {
  const hub = await lotHub();
  try {
    await page.route("**/api/context-hub/document-graph?*", async (route) => {
      if (new URL(route.request().url()).searchParams.get("path") !== "docs/guide.md") return route.continue();
      await route.fulfill({ json: {
        centerId: "guide",
        nodes: [
          { id: "guide", path: "docs/guide.md", label: "Field guide", truthState: "unverified" },
          { id: "plan", path: "docs/plan.md", label: "Spring plan", truthState: "discovered" },
          { id: "missing", path: "docs/archive/draft.md", label: "Draft", missing: true },
        ],
        edges: [{ from: "guide", to: "plan", type: "references" }, { from: "guide", to: "missing", type: "depends-on" }],
      } });
    });
    await openNotes(page, hub);
    await page.locator('[data-pd-open="docs/guide.md"]').click();
    await page.locator('[data-global-explorer-mode="project"]').click();
    await page.locator('[data-explorer-document-view="related"]').click();
    const total = page.locator(".explorer-related-total");
    const groups = page.locator(".explorer-related-section h3");
    const search = page.locator("#globalProjectSearch");
    await expect(total).toHaveText("2 relations");
    await expect(groups).toHaveText(["References", "Unresolved"]);
    await expect(page.locator(".explorer-related-row.missing")).toContainText("docs/archive/draft.md");
    await search.fill("spring");
    await expect(total).toHaveText("1 result");
    await expect(groups).toHaveText(["References"]);
    await search.press("ArrowDown");
    await expect(page.locator('[data-global-related-file="docs/plan.md"]')).toBeFocused();
    await page.keyboard.press("Escape");
    await search.fill("autumn");
    await expect(page.locator(".explorer-related-empty")).toHaveText("No related files match this search.");
    await expect(total).toHaveCount(0);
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

test("@daily a deep document and its URL are ready while the project update, tree and Git are still pending", async ({ page }) => {
  const hub = await lotHub();
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  try {
    const file = "docs/team/archive/notes/brief.md";
    fs.mkdirSync(path.dirname(path.join(hub.notes.folder, file)), { recursive: true });
    fs.writeFileSync(path.join(hub.notes.folder, file), "# A very deep brief");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(hub.origin + "/?hub=1&view=hub&explorer=expanded");
    const waiting = new Set();
    const folders = [];
    await page.route((url) => ["/api/context-hub/project", "/api/context-hub/project-explorer",
      "/api/file/diff", "/api/file/review-base"].includes(url.pathname), async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.has("file")) return route.continue();
      if (url.pathname.endsWith("/project-explorer")) folders.push(url.searchParams.get("path"));
      waiting.add(url.pathname.split("/").pop());
      await held;
      await route.continue();
    });
    await page.locator("a.global-project-row", { hasText: "Field Notes" }).first().click();
    await page.locator('[data-pd-open="' + file + '"]').click();
    await expect(page.locator("#docReader")).toContainText("A very deep brief");
    await expect.poll(() => new URL(page.url()).searchParams.get("file")).toBe(file);
    await expect.poll(() => [...waiting].sort()).toEqual(["diff", "project", "project-explorer", "review-base"]);
    expect(folders).toEqual([null]);
    await page.locator("[data-crumb-project]").click();
    await expect(page.locator('[data-pd-open="' + file + '"]')).toBeFocused();
    expect(await page.evaluate(() => state.fileReads.signal.aborted)).toBe(true);
    release();
    await expect.poll(() => page.evaluate(() => state.contextHubBusy)).toBe(false);
    await expect(page.locator("#projectPageHead h2")).toHaveText("Field Notes");
    expect(new URL(page.url()).searchParams.has("file")).toBe(false);
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
    await hub.close();
  }
});

test("@daily switching in Explorer and using history reads the right project even for identical paths", async ({ page }) => {
  const hub = await lotHub();
  try {
    fs.writeFileSync(path.join(hub.trial.folder, "docs/guide.md"), "# The trial guide");
    await openNotes(page, hub);
    const open = async (text) => {
      await page.locator('[data-global-explorer-mode="project"]').click();
      const folder = page.locator('[data-global-project-folder="docs"]');
      if (await folder.getAttribute("aria-expanded") !== "true") await folder.click();
      await page.locator('[data-global-project-file="docs/guide.md"]').click();
      await expect(page.locator("#viewer:visible")).toContainText(text);
    };
    await open("How the team works");
    await page.locator('[data-global-explorer-mode="projects"]').click();
    await page.locator("a.global-project-row", { hasText: "Old Trial" }).first().click();
    await expect(page.locator("#projectPageHead h2")).toHaveText("Old Trial");
    await expect(page.locator("#viewer")).toBeHidden();
    await open("The trial guide");
    await readerAction(page, "Previous file");
    await expect(page.locator("#viewer:visible")).toContainText("How the team works");
    await expect(page.locator("#globalExplorerScope strong")).toHaveText("Field Notes");
    await readerAction(page, "Next file");
    await expect(page.locator("#viewer:visible")).toContainText("The trial guide");
    await expect(page.locator("#globalExplorerScope strong")).toHaveText("Old Trial");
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
    await expect(filter).toBeHidden();
    await page.locator("[data-pp-find]").click();
    await expect(filter).toBeFocused();
    // A long project starts with just the first folder open on touch screens.
    if (!await second.isVisible()) await page.locator('[data-pd-key="docs/support"] > summary').click();
    await second.focus();
    await expect(second).toBeFocused();
    await second.evaluate((row) => row.scrollIntoView({ block: "start" }));
    if (await page.evaluate(() => matchMedia("(pointer:fine)").matches)) await expect(filter).toBeInViewport();
    await page.keyboard.press("/");
    await expect(filter).toBeFocused();
    await page.keyboard.type("bri ete");
    await expect(page.locator("#projectDocsHeading")).toHaveText("3 matches of 34");
    await expect(first).toBeInViewport();
    await expect(first.locator("small mark")).toHaveText("bri");
    await expect(second.locator("strong mark")).toHaveText("Été");
    await expect(second.locator("strong")).toContainText("<draft> & plans");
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
    await page.locator("[data-pp-find]").click();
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
    // Field Notes starts without an accepted baseline. A fast review lookup
    // can mount the new-file comparison before the normal reader ever paints.
    await expect.poll(() => new URL(page.url()).searchParams.get("file")).toBe("docs/guide.md");
    await expect(page.locator("#viewer :is(#docReader, .external-review-doc)")).toContainText("Field guide");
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
    await page.locator("[data-pp-home]:visible, [data-global-explorer-back]:visible").first().click();
    await expect(pager).toBeHidden();
    const groups = page.locator("#reviewQueue > .pp-group");
    await expect(groups.locator("h3 strong")).toHaveText(["Field Notes", "Old Trial"]);
    await expect(groups.locator("h3 span")).toHaveText(["84 files", "1 file"]);
    await expect(groups.last()).toBeInViewport();
    await expect(rows).toHaveCount(3);
    const previews = await visible();
    expect(await selectable()).toEqual(previews);
    expect(await page.evaluate(() => reviewFlowCandidates().length)).toBe(85);
    await page.evaluate(() => toggleContextRoomReviewSelection(contextRoomVisibleSelectableReviews()[0]));
    await select.click();
    await expect(actions).toContainText("3 selected");
    await actions.locator("[data-context-room-clear-selection]").click();

    const expand = groups.first().getByRole("button", { name: "Show all for Field Notes" });
    await expand.press("Enter");
    const pages = page.locator("#reviewQueue [data-review-pages]");
    await expect(pages).toContainText("1–80 of 84");
    await expect(rows).toHaveCount(81);
    expect((await visible()).slice(0, -1)).toEqual(first);
    await pages.getByRole("button", { name: "Next" }).press("Enter");
    await expect(pages).toContainText("81–84 of 84");
    await expect(rows).toHaveCount(5);
    await expect(rows.first().locator("button")).toBeFocused();
    await expect(rows.first()).toBeInViewport();
    await expect(groups.first()).toBeInViewport();
    expect(await selectable()).toEqual(await visible());
    await pages.getByRole("button", { name: "Previous" }).click();
    await expect(rows.first().locator("button")).toBeFocused();
    const collapse = groups.first().getByRole("button", { name: "Show less for Field Notes" });
    await collapse.click();
    await expect(expand).toBeFocused();
    expect(await visible()).toEqual(previews);
    await expect(groups.last()).toBeInViewport();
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
        const home = document.querySelector("#home .docqa-grid");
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
              right: Math.round(sidebar.getBoundingClientRect().left + sidebar.clientWidth - group.closest("#roomUtilities").getBoundingClientRect().right),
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

      // Home: each project group, including its new count, starts on the heading gutter.
      await page.goto(hub.origin + "/?hub=1&view=hub&explorer=collapsed");
      await expect(page.locator("#reviewQueue .pp-group strong").first()).toBeVisible({ timeout: 30_000 });
      const [queue, heading, group, projects, title] = await edges(["#reviewQueuePanel", "#reviewQueueHeading", "#reviewQueue .pp-group", "#contextHubProjectsPanel", "#contextHubProjectsHeading"]);
      // On a wide home the two columns use the same local gutter.
      expect(heading[1] - queue[1]).toBe(gutter);
      expect(group[1] - queue[1]).toBe(gutter);
      expect(title[1] - projects[1]).toBe(gutter);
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
    // Two Shared branches of one project are one proposal.
    await expect(list.getByRole("button", { name: "Peerlab Site · 1 to review" })).toHaveText("1");
    // The list waits while the pointer is on it: move away, then redraw with a new count.
    await page.mouse.move(900, 500);
    await list.getByRole("button", { name: "Peerlab Site · 1 to review" }).focus();
    extra[1].localReviewCount = 2;
    await expect.poll(() => page.evaluate(() => {
      state.contextHub.projects.find((project) => project.projectKey === "shared:c1:1").localReviewCount = 2;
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
